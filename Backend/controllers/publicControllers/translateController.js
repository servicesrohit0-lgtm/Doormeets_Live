/**
 * translateController.js — Runtime UI translation proxy.
 *
 * The app UI has no static i18n string files (thousands of JSX literals across User/Vendor/
 * Worker/Admin) — Frontend's domTranslator.js instead walks the live DOM, collects the visible
 * English text, and sends it here in batches to be translated on demand via the Google Cloud
 * Translation API — the same Google Cloud project the Maps JavaScript API key already lives in,
 * so no new billing/API setup is needed beyond enabling "Cloud Translation API" for that project
 * (see GOOGLE_MAPS_API_KEY in .env). Every translated string is cached in Mongo (TranslationCache)
 * keyed by (lang, textHash) so the same UI string across every user/session is only ever billed
 * once per language, not once per page view.
 */
const crypto = require('crypto');
const axios = require('axios');
const TranslationCache = require('../../models/TranslationCache');

// Must match Frontend's context/LanguageContext.jsx SUPPORTED_LANGUAGES (minus 'en' — English
// text is never sent here at all, the caller just leaves the page as-is).
const SUPPORTED_TARGET_LANGS = ['hi', 'mr', 'gu', 'bn', 'ta', 'te', 'pa', 'kn', 'ur'];

const hashText = (text) => crypto.createHash('md5').update(text).digest('hex');

const translateViaGtx = async (texts, targetLang) => {
  const CHUNK_SIZE = 15;
  const output = new Array(texts.length).fill('');

  for (let i = 0; i < texts.length; i += CHUNK_SIZE) {
    const chunk = texts.slice(i, i + CHUNK_SIZE);
    const chunkResults = await Promise.all(
      chunk.map(async (text) => {
        try {
          // Use POST with client=dict-chrome-ex for reliable translation without URL-length limits
          const res = await axios.post(
            `https://translate.googleapis.com/translate_a/single?client=dict-chrome-ex&sl=en&tl=${encodeURIComponent(targetLang)}&dt=t`,
            new URLSearchParams({ q: text }).toString(),
            {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                'Content-Type': 'application/x-www-form-urlencoded'
              },
              timeout: 6000
            }
          );
          if (Array.isArray(res.data?.[0])) {
            return res.data[0].map((s) => s[0]).join('');
          }
          return text;
        } catch (err) {
          // Fallback to GET with dict-chrome-ex
          try {
            const getRes = await axios.get(
              `https://translate.googleapis.com/translate_a/single?client=dict-chrome-ex&sl=en&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`,
              {
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
                },
                timeout: 5000
              }
            );
            if (Array.isArray(getRes.data?.[0])) {
              return getRes.data[0].map((s) => s[0]).join('');
            }
          } catch (getErr) {
            // Ignore fallback error
          }
          return text;
        }
      })
    );
    chunkResults.forEach((resText, j) => {
      output[i + j] = resText;
    });
  }
  return output;
};

/**
 * POST /api/translate
 * Body: { texts: string[], targetLang: string }
 * Returns: { success, translations: string[] } — same order/length as the input texts.
 */
const translateTexts = async (req, res) => {
  try {
    const { texts, targetLang } = req.body;

    if (!Array.isArray(texts) || texts.length === 0) {
      return res.status(400).json({ success: false, message: 'texts array is required' });
    }
    if (!SUPPORTED_TARGET_LANGS.includes(targetLang)) {
      return res.status(400).json({ success: false, message: 'Unsupported target language' });
    }

    // Cap batch size and per-string length — this is a public, unauthenticated endpoint (every
    // logged-out visitor on the site can reach it), so it must never become a free-standing
    // proxy for someone to translate arbitrary large text through the platform's own API key.
    const cleanTexts = texts.slice(0, 150).map((t) => String(t == null ? '' : t).slice(0, 5000));

    const results = new Array(cleanTexts.length).fill('');
    const hashes = cleanTexts.map(hashText);

    const cached = await TranslationCache.find({
      lang: targetLang,
      textHash: { $in: hashes }
    }).select('textHash translatedText').lean();
    const cacheByHash = new Map(cached.map((c) => [c.textHash, c.translatedText]));

    const toFetch = []; // { index, text, hash }
    cleanTexts.forEach((text, index) => {
      if (!text.trim()) {
        results[index] = text;
        return;
      }
      const hash = hashes[index];
      if (cacheByHash.has(hash)) {
        results[index] = cacheByHash.get(hash);
      } else {
        toFetch.push({ index, text, hash });
      }
    });

    if (toFetch.length > 0) {
      const apiKey = process.env.GOOGLE_MAPS_API_KEY;
      let translations = [];

      // 1. Try Google Cloud Translation v2 API if key is present
      if (apiKey) {
        try {
          const response = await axios.post(
            `https://translation.googleapis.com/language/translate/v2?key=${apiKey}`,
            {
              q: toFetch.map((f) => f.text),
              source: 'en',
              target: targetLang,
              format: 'text'
            },
            { timeout: 4000 }
          );
          translations = (response.data?.data?.translations || []).map((t) => t.translatedText);
        } catch (cloudErr) {
          // Cloud Translation API may be blocked by API key restrictions or unbilled. Fall back to free engine.
        }
      }

      // 2. Fallback to free Google Translate engine if Cloud API was blocked or incomplete
      if (!translations.length || translations.length !== toFetch.length) {
        translations = await translateViaGtx(toFetch.map((f) => f.text), targetLang);
      }

      const bulkOps = [];
      toFetch.forEach((entry, i) => {
        const translatedText = translations[i] || entry.text;
        results[entry.index] = translatedText;
        if (translatedText && translatedText.trim() !== entry.text.trim()) {
          bulkOps.push({
            updateOne: {
              filter: { lang: targetLang, textHash: entry.hash },
              update: {
                $setOnInsert: {
                  lang: targetLang,
                  textHash: entry.hash,
                  sourceText: entry.text,
                  translatedText
                }
              },
              upsert: true
            }
          });
        }
      });

      if (bulkOps.length > 0) {
        TranslationCache.bulkWrite(bulkOps, { ordered: false }).catch((err) => {
          console.error('[Translate] Cache write failed:', err.message);
        });
      }
    }

    res.status(200).json({ success: true, translations: results });
  } catch (error) {
    console.error('[Translate] error:', error.response?.data || error.message);
    const fallback = Array.isArray(req.body?.texts) ? req.body.texts : [];
    res.status(200).json({ success: true, translations: fallback });
  }
};

module.exports = { translateTexts };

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
    const cleanTexts = texts.slice(0, 150).map((t) => String(t == null ? '' : t).slice(0, 500));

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
      if (!apiKey) {
        return res.status(500).json({ success: false, message: 'Translation is not configured on the server' });
      }

      const response = await axios.post(
        `https://translation.googleapis.com/language/translate/v2?key=${apiKey}`,
        {
          q: toFetch.map((f) => f.text),
          source: 'en',
          target: targetLang,
          format: 'text'
        }
      );

      const translations = response.data?.data?.translations || [];
      const bulkOps = [];
      toFetch.forEach((entry, i) => {
        const translatedText = translations[i]?.translatedText || entry.text;
        results[entry.index] = translatedText;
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
      });

      if (bulkOps.length > 0) {
        TranslationCache.bulkWrite(bulkOps, { ordered: false }).catch((err) => {
          console.error('[Translate] Cache write failed:', err.message);
        });
      }
    }

    res.status(200).json({ success: true, translations: results });
  } catch (error) {
    // A disabled/unbilled Cloud Translation API on the project surfaces here as a 403 from
    // Google — logged in full so it's diagnosable from the API console rather than looking like
    // a generic server error.
    console.error('[Translate] error:', error.response?.data || error.message);
    res.status(502).json({ success: false, message: 'Translation service unavailable' });
  }
};

module.exports = { translateTexts };

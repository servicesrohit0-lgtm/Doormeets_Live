/**
 * domTranslator.js — runtime UI translation for the live DOM.
 *
 * The app has no static i18n string catalog (thousands of JSX text literals across the User/
 * Vendor/Worker/Admin modules), so a per-string translation key system isn't realistic here.
 * Instead this walks the rendered DOM for visible English text, batches it through the backend's
 * /api/public/translate proxy (Google Cloud Translation API, cached server-side per string+lang
 * — see Backend's translateController.js), and writes the result straight into each text node.
 *
 * This replaces the previous approach of embedding Google's classic "Website Translator" widget
 * (translate.google.com/translate_a/element.js) — that free widget was discontinued for new
 * sites some years ago and silently does nothing on most domains today, which is why language
 * switching looked broken. This uses the same Google Cloud project as the Maps API key instead
 * (GOOGLE_MAPS_API_KEY on the backend), a real paid/working API rather than the deprecated widget.
 *
 * Because translation happens by mutating already-rendered DOM text nodes rather than through
 * React's own render, a later React re-render of that same element (a parent re-rendering with
 * the same English prop) resets the node back to English — the MutationObserver below is what
 * catches that and re-translates it, the same reconciliation strategy the old widget used.
 *
 * KEY OPTIMIZATION (flickering fix): translations are now applied in two phases —
 *   Phase 1 (synchronous): apply all cached translations immediately, zero delay.
 *   Phase 2 (async):       fetch uncached strings from the API, apply when they arrive.
 * This means navigating between pages with previously-seen text is instant.
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5001/api').replace(/\/$/, '');
const TRANSLATE_ENDPOINT = `${API_BASE}/public/translate`;

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE', 'IFRAME']);
const HAS_LETTER = /[a-zA-Z]/;

// Node.prototype.removeChild/insertBefore errors aren't a risk here the way they were for
// Google's widget — that widget restructured the DOM (wrapping text in <font> tags etc.), which
// is what caused React/foreign-mutation conflicts. This only ever changes .nodeValue and
// [placeholder], never the element tree, so no monkeypatch is needed.

let observer = null;
let debounceTimer = null;
// Values (post-translation strings) this session has produced for the current language — lets a
// node whose live text already equals one of these be recognized as "already translated" rather
// than mistaken for a fresh English string that happens to match a translation.
let translatedValues = new Set();
// Text node -> the original English string it started as, captured the first time we translate
// it. Re-translating into a different language (or re-applying after a React reset) always
// starts from this, never from a previously-applied translation.
const originalTextByNode = new WeakMap();

// ---------- Session-level in-memory cache (avoids JSON.parse on every hit) ----------
let memoryCache = {};
let memoryCacheLang = null;

const getCache = (lang) => {
  // Return the fast in-memory cache if it's for the right language
  if (memoryCacheLang === lang) return memoryCache;
  try {
    memoryCache = JSON.parse(localStorage.getItem(`i18nCache_${lang}`) || '{}');
  } catch {
    memoryCache = {};
  }
  memoryCacheLang = lang;
  return memoryCache;
};

const saveCache = (lang, cache) => {
  // Always keep the in-memory cache in sync
  if (memoryCacheLang === lang) memoryCache = cache;
  try {
    localStorage.setItem(`i18nCache_${lang}`, JSON.stringify(cache));
  } catch {
    // localStorage full/unavailable — translations still applied this session, just not cached
  }
};

const fetchTranslations = async (texts, lang) => {
  const res = await fetch(TRANSLATE_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texts, targetLang: lang })
  });
  if (!res.ok) throw new Error(`Translate request failed (${res.status})`);
  const data = await res.json();
  return Array.isArray(data.translations) ? data.translations : [];
};

const isEligibleTextNode = (node) => {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) return false;
  const text = node.nodeValue;
  if (!text || !text.trim() || !HAS_LETTER.test(text)) return false;
  const parent = node.parentElement;
  if (!parent || SKIP_TAGS.has(parent.tagName)) return false;
  if (parent.closest('[data-no-translate]') || parent.closest('.notranslate') || parent.closest('[translate="no"]')) return false;
  return true;
};

const collectTextNodes = (root) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (isEligibleTextNode(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)
  });
  const nodes = [];
  let n = walker.nextNode();
  while (n) {
    nodes.push(n);
    n = walker.nextNode();
  }
  return nodes;
};

const collectPlaceholderEls = (root) => {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) return [];
  return Array.from(root.querySelectorAll('input[placeholder], textarea[placeholder]')).filter((el) => {
    const val = el.dataset.i18nOriginalPlaceholder || el.getAttribute('placeholder') || '';
    return (
      val.trim() &&
      HAS_LETTER.test(val) &&
      !el.closest('[data-no-translate]') &&
      !el.closest('.notranslate') &&
      !el.closest('[translate="no"]')
    );
  });
};

const resolveTextNodeSource = (node) => {
  let source = originalTextByNode.get(node);
  const live = node.nodeValue;

  if (source === undefined) {
    // Never seen this node before. If its current text already IS one of our own translations
    // (e.g. a sibling node cloned by React from an already-translated one), there's no real
    // English source to recover — skip it rather than "translating" already-translated text.
    if (translatedValues.has(live)) return null;
    originalTextByNode.set(node, live);
    return live;
  }

  if (live === source || translatedValues.has(live)) {
    // Untouched, or still showing our last translation — source is still valid as-is.
    return source;
  }

  // Live text differs from both the recorded original and every known translation — a React
  // re-render handed this node fresh English content. That's the new original going forward.
  originalTextByNode.set(node, live);
  return live;
};

/**
 * Two-phase translation batch:
 *   Phase 1 — apply all CACHED translations synchronously (instant, no flicker).
 *   Phase 2 — fetch uncached strings from the API, apply them when ready.
 */
const translateBatch = async (nodes, placeholderEls, lang) => {
  const cache = getCache(lang);
  const nodeSource = new Map();
  const toTranslate = new Set();

  nodes.forEach((node) => {
    const source = resolveTextNodeSource(node);
    if (!source) return;
    nodeSource.set(node, source);
    if (!cache[source]) toTranslate.add(source);
  });

  const placeholderSource = new Map();
  placeholderEls.forEach((el) => {
    const source = el.dataset.i18nOriginalPlaceholder || el.getAttribute('placeholder');
    if (!source) return;
    if (!el.dataset.i18nOriginalPlaceholder) el.dataset.i18nOriginalPlaceholder = source;
    placeholderSource.set(el, source);
    if (!cache[source]) toTranslate.add(source);
  });

  // ── Phase 1: apply everything we already have cached — IMMEDIATELY ──
  nodeSource.forEach((source, node) => {
    const translated = cache[source];
    if (translated && node.nodeValue !== translated) {
      node.nodeValue = translated;
      translatedValues.add(translated);
    }
  });
  placeholderSource.forEach((source, el) => {
    const translated = cache[source];
    if (translated) el.setAttribute('placeholder', translated);
  });

  // ── Phase 2: fetch anything not yet cached, then apply ──
  if (toTranslate.size > 0) {
    const list = Array.from(toTranslate);
    const chunks = [];
    for (let i = 0; i < list.length; i += 100) chunks.push(list.slice(i, i + 100));

    await Promise.all(
      chunks.map((chunk) =>
        fetchTranslations(chunk, lang)
          .then((translations) => {
            chunk.forEach((text, i) => {
              cache[text] = translations[i] || text;
            });
          })
          .catch((err) => console.error('[domTranslator] batch failed:', err))
      )
    );
    saveCache(lang, cache);

    // Apply the freshly fetched translations to any nodes that were waiting
    nodeSource.forEach((source, node) => {
      const translated = cache[source];
      if (translated && node.nodeValue !== translated) {
        node.nodeValue = translated;
        translatedValues.add(translated);
      }
    });
    placeholderSource.forEach((source, el) => {
      const translated = cache[source];
      if (translated) el.setAttribute('placeholder', translated);
    });
  }
};

/**
 * Translate everything currently rendered. Safe to call repeatedly (e.g. from the mutation
 * observer below) — already-translated content is skipped, only new/reset English text costs
 * an API round trip, and even that's cached per-string on the backend.
 */
export const translatePage = (lang) => {
  if (typeof document === 'undefined') return Promise.resolve();
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) return Promise.resolve();
  const nodes = collectTextNodes(document.body);
  const placeholderEls = collectPlaceholderEls(document.body);
  return translateBatch(nodes, placeholderEls, lang);
};

/**
 * Keep translating as React renders new content (route changes, async data, modals). Pass a
 * function returning the current language so this always re-reads the live value rather than
 * closing over a stale one.
 *
 * Debounce reduced to 60ms (from 350ms) — cached translations apply instantly inside
 * translateBatch anyway, so the debounce only gates the DOM-walk + cache-lookup, which is cheap.
 * This makes the English flash imperceptible on route changes.
 */
export const startObserving = (getLang) => {
  stopObserving();
  if (typeof document === 'undefined') return;
  observer = new MutationObserver(() => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) return;
      const lang = getLang();
      if (!lang || lang === 'en') return;
      translatePage(lang);
    }, 60);
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
};

export const stopObserving = () => {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
};

/** Call when switching to a different non-English language so stale translated-value bookkeeping from the previous language doesn't suppress re-translation. */
export const resetTranslationState = () => {
  translatedValues = new Set();
  // Also invalidate in-memory cache so it reloads for the new language
  memoryCacheLang = null;
  memoryCache = {};
};

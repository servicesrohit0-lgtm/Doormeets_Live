/**
 * Writes a page's SEO (title, description, canonical, robots, Open Graph / Twitter, JSON-LD) into the document head.
 * Used by SeoRouter on every route change. The first load of a public page already carries the same tags in its HTML
 * (see scripts/seo-prerender.mjs), so crawlers that do not run JavaScript see them too.
 */
const SITE_URL = (import.meta.env?.VITE_SITE_URL || 'https://doormeets.com').replace(/\/+$/, '');
const DEFAULT_IMAGE = `${SITE_URL}/doormeets-logo.png`;
const SITE_NAME = 'Doormeets';

const head = () => document.head;
const meta = (attr, key) => {
  let el = head().querySelector(`meta[${attr}="${key}"]`);
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); head().appendChild(el); }
  return el;
};
const setMeta = (attr, key, value) => { if (value !== undefined && value !== null) meta(attr, key).setAttribute('content', value); };
const setCanonical = (href) => {
  let el = head().querySelector('link[rel="canonical"]');
  if (!href) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('link'); el.setAttribute('rel', 'canonical'); head().appendChild(el); }
  el.setAttribute('href', href);
};
const setJsonLd = (items) => {
  head().querySelectorAll('script[data-seo-ld]').forEach((n) => n.remove());
  (items || []).filter(Boolean).forEach((obj) => {
    const el = document.createElement('script');
    el.type = 'application/ld+json';
    el.setAttribute('data-seo-ld', '1');
    el.textContent = JSON.stringify(obj);
    head().appendChild(el);
  });
};

/** @param {{title?: string, description?: string, canonical?: string|null, image?: string, robots?: string, type?: string, ld?: Array<object>}} m */
export const applySeo = (m) => {
  if (typeof document === 'undefined' || !m) return;
  const title = m.title || `${SITE_NAME} – Your Home. Our Responsibility.`;
  document.title = title;
  setMeta('name', 'description', m.description || '');
  setMeta('name', 'robots', m.robots || 'index,follow');
  setCanonical(m.robots && /noindex/.test(m.robots) ? null : (m.canonical || `${SITE_URL}${window.location.pathname}`));
  setMeta('property', 'og:type', m.type || 'website');
  setMeta('property', 'og:site_name', SITE_NAME);
  setMeta('property', 'og:title', title);
  setMeta('property', 'og:description', m.description || '');
  setMeta('property', 'og:url', m.canonical || `${SITE_URL}${window.location.pathname}`);
  setMeta('property', 'og:image', m.image || DEFAULT_IMAGE);
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', title);
  setMeta('name', 'twitter:description', m.description || '');
  setMeta('name', 'twitter:image', m.image || DEFAULT_IMAGE);
  setJsonLd(m.ld);
};

/** Pages that must never be indexed: the apps (admin / vendor / worker / shop), accounts, carts and bookings. */
export const noindexMeta = (title) => ({ title: title || `${SITE_NAME}`, description: '', robots: 'noindex,nofollow', ld: [] });

const normalizePath = (path) => String(path || '/').replace(/\/+$/, '') || '/';

const PRIVATE_PREFIXES = ['/admin', '/vendor', '/worker', '/shop'];
const PRIVATE_USER = /^\/user\/(account|cart|checkout|my-|booking|reschedule-booking|wallet|settings|notifications|manage-|support-tickets|help-support|update-profile|rewards|painting|native|welcome|login|signup|select-location|interior)/;
export const isPrivatePath = (path) => {
  const clean = normalizePath(path);
  return PRIVATE_PREFIXES.some((p) => clean === p || clean.startsWith(`${p}/`)) || PRIVATE_USER.test(clean);
};
/** Public pages that have SEO from the backend (home, categories, services, brands, about, contact, policies, support). */
export const isPublicSeoPath = (path) => {
  const clean = normalizePath(path);
  return clean === '/' || clean === '/user' || clean === '/user/home' || /^\/user\/(categories|about|contact|about-cleaning-expert|privacy-policy|terms-and-conditions|cancellation-policy|support|category\/[^/]+|service\/[^/]+|brand\/[^/]+)$/.test(clean);
};
// the home page is "/" for search engines (/user and /user/home are where the app lands)
export const seoPathOf = (path) => {
  const clean = normalizePath(path);
  return clean === '/user/home' || clean === '/user' ? '/' : clean;
};

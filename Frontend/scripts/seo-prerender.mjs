/**
 * Run after `vite build` (npm run build does it): gives every public page its own real HTML head.
 *
 * The app is a single-page app, so every URL used to be served the same index.html — the home page's title, description
 * and link preview — until JavaScript ran. Search engines that do not run JS, and WhatsApp / Facebook / LinkedIn link
 * previews, only ever saw that. This script asks the backend for the SEO of every indexable page
 * (GET /api/public/seo/pages) and writes dist/<path>/index.html for each, with that page's <title>, description,
 * canonical URL, robots, Open Graph / Twitter tags and JSON-LD already in it. It also saves the current sitemap.xml.
 *
 * The page body is still the React app (it hydrates as before); only the <head> differs.
 * If the API cannot be reached the build is left as it was (nothing breaks) and a warning is printed.
 *
 *   SEO_API_URL=https://doormeets.com/api node scripts/seo-prerender.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const API = (process.env.SEO_API_URL || process.env.VITE_API_BASE_URL || 'https://doormeets.com/api').replace(/\/+$/, '');

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const getJson = async (url) => { const r = await fetch(url, { headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); };

const setTag = (html, re, tag) => (re.test(html) ? html.replace(re, tag) : html.replace('</head>', `  ${tag}\n</head>`));
const withSeo = (base, p) => {
  let h = base;
  h = h.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(p.title)}</title>`);
  h = setTag(h, /<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${esc(p.description)}" />`);
  h = setTag(h, /<meta\s+name="robots"[^>]*>/i, `<meta name="robots" content="${esc(p.robots || 'index,follow')}" />`);
  h = h.replace(/\s*<link\s+rel="canonical"[^>]*>/i, '');
  h = h.replace('</head>', `  <link rel="canonical" href="${esc(p.canonical)}" />\n</head>`);
  const og = { 'og:type': p.type || 'website', 'og:title': p.title, 'og:description': p.description, 'og:url': p.canonical, 'og:image': p.image };
  Object.entries(og).forEach(([k, v]) => { h = setTag(h, new RegExp(`<meta\\s+property="${k}"[^>]*>`, 'i'), `<meta property="${k}" content="${esc(v)}" />`); });
  const tw = { 'twitter:title': p.title, 'twitter:description': p.description, 'twitter:image': p.image };
  Object.entries(tw).forEach(([k, v]) => { h = setTag(h, new RegExp(`<meta\\s+name="${k}"[^>]*>`, 'i'), `<meta name="${k}" content="${esc(v)}" />`); });
  const ld = (p.ld || []).map((o) => `  <script type="application/ld+json" data-seo-ld="1">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n');
  if (ld) h = h.replace('</head>', `${ld}\n</head>`);
  return h;
};

// Real, readable content inside #root for crawlers (and for the moment before JavaScript loads). React's createRoot replaces
// it as soon as the app starts, so users see no difference. Without it Google sees an empty page and reports "Soft 404".
const bodyFor = (p, pages) => {
  const h1 = String(p.title || '').replace(/\s*[|–-]\s*Doormeets.*$/i, '').trim() || 'Doormeets';
  const links = pages.filter((x) => /^\/user\/(categories|about|contact|about-cleaning-expert)$/.test(x.path) || x.path === '/')
    .map((x) => `<li><a href="${esc(x.path)}">${esc(String(x.title || x.path).replace(/\s*[|–-]\s*Doormeets.*$/i, ''))}</a></li>`).join('');
  return `<main style="max-width:720px;margin:0 auto;padding:24px 16px;font-family:Inter,system-ui,sans-serif;color:#222"><h1>${esc(h1)}</h1><p>${esc(p.description)}</p><nav><ul>${links}</ul></nav></main>`;
};
const withBody = (html, p, pages) => html.replace(/(<div id="root"[^>]*>)\s*(<\/div>)/i, `$1${bodyFor(p, pages)}$2`);

const main = async () => {
  const indexFile = path.join(dist, 'index.html');
  if (!fs.existsSync(indexFile)) { console.warn('[seo] dist/index.html not found - run vite build first.'); return; }
  const base = fs.readFileSync(indexFile, 'utf8');

  let data;
  try { data = await getJson(`${API}/public/seo/pages`); } catch (e) { console.warn(`[seo] could not reach ${API} (${e.message}). Build left as it is.`); return; }
  const pages = data.pages || [];

  let written = 0;
  for (const p of pages) {
    const html = withBody(withSeo(base, p), p, pages);
    // the home page goes to home.html (nginx serves it for "/"); index.html stays the generic fallback for every other URL,
    // so an unknown / app URL never carries the home page's canonical
    const file = p.path === '/' ? path.join(dist, 'home.html') : path.join(dist, p.path.replace(/^\/+/, ''), 'index.html');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, html);
    written += 1;
  }
  // /user/home is where the app lands: same head as the home page
  const home = pages.find((p) => p.path === '/');
  if (home) { const f = path.join(dist, 'user', 'home', 'index.html'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, withBody(withSeo(base, home), home, pages)); }

  try {
    const xml = await (await fetch(`${API}/public/sitemap.xml`)).text();
    if (/<urlset/.test(xml)) { fs.writeFileSync(path.join(dist, 'sitemap.xml'), xml); console.log(`[seo] sitemap.xml written (${(xml.match(/<loc>/g) || []).length} URLs)`); }
  } catch (e) { console.warn(`[seo] sitemap not refreshed: ${e.message}`); }

  console.log(`[seo] ${written} pages now have their own head (title, description, canonical, social preview, JSON-LD).`);
};

main().catch((e) => { console.warn('[seo] prerender skipped:', e.message); });

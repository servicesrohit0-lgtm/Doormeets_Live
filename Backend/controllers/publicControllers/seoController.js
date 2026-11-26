const Category = require('../../models/Category');
const Service = require('../../models/Service');
const Brand = require('../../models/Brand');

/**
 * SEO for the public website, from one place: what the page title / description / canonical / social image / structured
 * data of every public page is, a JSON list of all of them (used at build time to write real HTML heads for crawlers and
 * link previews), and the XML sitemap (always current: new categories and services appear in it by themselves).
 *
 *   GET /api/public/seo/meta?path=/user/service/ceiling-fan-repair   one page
 *   GET /api/public/seo/pages                                        every indexable page
 *   GET /api/public/sitemap.xml  (and /sitemap.xml)                  the sitemap
 */
const SITE_URL = (process.env.PUBLIC_SITE_URL || 'https://doormeets.com').replace(/\/+$/, '');
const SITE_NAME = 'Doormeets';
const DEFAULT_IMAGE = `${SITE_URL}/doormeets-logo.png`;
const CITIES = ['Nagpur', 'Raipur', 'Gondia'];

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const plain = (v) => String(v || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const clip = (v, n) => { const t = plain(v); return t.length <= n ? t : `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…`; };
const absolute = (u) => {
  if (!u) return DEFAULT_IMAGE;
  if (/^https?:\/\//i.test(u)) return u;
  return `${SITE_URL}${String(u).startsWith('/') ? '' : '/'}${u}`;
};
const canonicalOf = (path) => `${SITE_URL}${path === '/' ? '/' : path.replace(/\/+$/, '')}`;

// ── the site-wide structured data ──
const ORGANIZATION = {
  '@context': 'https://schema.org', '@type': 'Organization', '@id': `${SITE_URL}/#organization`, name: SITE_NAME, url: SITE_URL,
  logo: DEFAULT_IMAGE, description: 'Doormeets is a home services platform: book verified electricians, plumbers, cleaners, painters, AC and appliance repair at your doorstep.'
};
const breadcrumb = (items) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: canonicalOf(it.path) }))
});
const serviceLd = ({ name, description, path, image, rating, reviewCount }) => ({
  '@context': 'https://schema.org', '@type': 'Service', name, description, url: canonicalOf(path), image,
  serviceType: name, provider: { '@type': 'LocalBusiness', name: SITE_NAME, url: SITE_URL, image: DEFAULT_IMAGE, areaServed: CITIES.map((c) => ({ '@type': 'City', name: c })) },
  areaServed: CITIES.map((c) => ({ '@type': 'City', name: c })),
  ...(Number(rating) > 0 && Number(reviewCount) >= 1 ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(rating).toFixed(1), reviewCount: Number(reviewCount) } } : {})
});

// ── static pages ──
const STATIC = {
  '/': { title: 'Doormeets – Home Services at Your Doorstep | Electrician, Plumber, Cleaning, AC Repair', description: 'Book trusted electricians, plumbers, home cleaning, painters, AC and appliance repair with Doormeets. Verified professionals, upfront pricing and on-time service.', changefreq: 'daily', priority: '1.0',
    ld: [] }, // the Organization + WebSite data of the home page is in index.html itself
  '/user/categories': { title: 'All Home Services – Repairs, Cleaning, Painting & More | Doormeets', description: 'Browse every home service on Doormeets: electrician, plumber, carpenter, cleaning, painting, AC service, appliance repair and more. Book online in minutes.', changefreq: 'weekly', priority: '0.9' },
  '/user/about': { title: 'About Doormeets – Your Home. Our Responsibility.', description: 'Learn how Doormeets connects households with verified service professionals for repairs, cleaning and maintenance.', changefreq: 'monthly', priority: '0.5' },
  '/user/contact': { title: 'Contact Doormeets – Support & Help', description: 'Contact Doormeets for booking help and partner enquiries. Call +91 77739 39400 or email support@doormeets.com. Serving Nagpur, Raipur and Gondia.', changefreq: 'monthly', priority: '0.5' },
  '/user/about-cleaning-expert': { title: 'About Cleaning Expert | Doormeets', description: 'Know more about Cleaning Expert, the professional cleaning service on Doormeets.', changefreq: 'monthly', priority: '0.4' },
  '/user/privacy-policy': { title: 'Privacy Policy | Doormeets', description: 'How Doormeets collects, uses and protects your personal information.', changefreq: 'yearly', priority: '0.3' },
  '/user/terms-and-conditions': { title: 'Terms & Conditions | Doormeets', description: 'The terms that apply when you use Doormeets to book home services.', changefreq: 'yearly', priority: '0.3' },
  '/user/cancellation-policy': { title: 'Cancellation & Refund Policy | Doormeets', description: 'Doormeets cancellation and refund policy for bookings.', changefreq: 'yearly', priority: '0.3' },
  '/user/support': { title: 'Help & Support | Doormeets', description: 'Need help with a booking? Reach Doormeets support.', changefreq: 'monthly', priority: '0.4' }
};

const isLive = { status: 'active' };
const categoryMeta = (c) => {
  const path = `/user/category/${c.slug}`;
  const title = c.metaTitle || `${c.title} at Home – Book Verified Professionals | ${SITE_NAME}`;
  const description = clip(c.metaDescription || c.description || `Book ${c.title} services at home with ${SITE_NAME}. Verified professionals, upfront prices, on-time service and support in ${CITIES.join(', ')}.`, 158);
  const image = absolute(c.bannerImage || c.imageUrl || c.homeIconUrl);
  return { path, title, description, image, canonical: canonicalOf(path), type: 'website', robots: 'index,follow', lastmod: c.updatedAt,
    ld: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'Services', path: '/user/categories' }, { name: c.title, path }]), serviceLd({ name: c.title, description, path, image, rating: c.rating, reviewCount: c.ratingCount })] };
};
const serviceMeta = (s, cat) => {
  const path = `/user/service/${s.slug}`;
  const title = `${s.title} – Book Online at Home | ${SITE_NAME}`;
  const description = clip(s.description || `Book ${s.title}${cat ? ` (${cat.title})` : ''} with ${SITE_NAME}: verified professionals, transparent pricing and on-time service.`, 158);
  const image = absolute(s.iconUrl);
  const crumbs = [{ name: 'Home', path: '/' }, { name: 'Services', path: '/user/categories' }, ...(cat ? [{ name: cat.title, path: `/user/category/${cat.slug}` }] : []), { name: s.title, path }];
  return { path, title, description, image, canonical: canonicalOf(path), type: 'website', robots: 'index,follow', lastmod: s.updatedAt,
    ld: [breadcrumb(crumbs), serviceLd({ name: s.title, description, path, image, rating: s.rating, reviewCount: s.reviewCount })] };
};
const brandMeta = (b) => {
  const path = `/user/brand/${b.slug}`;
  const title = `${b.title} Services at Home | ${SITE_NAME}`;
  const description = clip(`Book ${b.title} services at home with ${SITE_NAME}. Verified professionals, upfront pricing and on-time service.`, 158);
  const image = absolute(b.iconUrl);
  return { path, title, description, image, canonical: canonicalOf(path), type: 'website', robots: 'index,follow', lastmod: b.updatedAt,
    ld: [breadcrumb([{ name: 'Home', path: '/' }, { name: b.title, path }])] };
};
const staticMeta = (path) => {
  const s = STATIC[path];
  return s ? { path, title: s.title, description: s.description, image: DEFAULT_IMAGE, canonical: canonicalOf(path), type: 'website', robots: 'index,follow', ld: s.ld || [breadcrumb([{ name: 'Home', path: '/' }, { name: s.title.split(' | ')[0].split(' – ')[0], path }])], changefreq: s.changefreq, priority: s.priority } : null;
};

// test / group boxes are not pages people search for
const sellableCategory = (c) => c.slug && c.isGroupCategory !== true && !/(^|-)box$/.test(c.slug) && !/^(bb|category)$|^(test|qa-test)/.test(c.slug);

const loadPages = async () => {
  const [cats, services, brands] = await Promise.all([
    Category.find(isLive).select('title slug description metaTitle metaDescription bannerImage imageUrl homeIconUrl rating ratingCount isGroupCategory updatedAt').lean(),
    Service.find(isLive).select('title slug description iconUrl rating reviewCount categoryId updatedAt').lean(),
    Brand.find(isLive).select('title slug iconUrl updatedAt').lean()
  ]);
  const goodCats = cats.filter(sellableCategory);
  const catById = new Map(goodCats.map((c) => [String(c._id), c]));
  const pages = [
    ...Object.keys(STATIC).map(staticMeta),
    ...goodCats.map(categoryMeta),
    // a service of a hidden / test category is not listed either
    ...services.filter((s) => s.slug && catById.has(String(s.categoryId))).map((s) => serviceMeta(s, catById.get(String(s.categoryId)))),
    ...brands.filter((b) => b.slug && !/^test/.test(b.slug)).map(brandMeta)
  ];
  return pages;
};

/** GET /api/public/seo/meta?path= */
exports.getSeoMeta = async (req, res) => {
  try {
    const path = `/${String(req.query.path || '/').replace(/^\/+/, '').replace(/\/+$/, '')}`;
    res.set('Cache-Control', 'public, max-age=300');
    if (STATIC[path]) return res.json({ success: true, data: staticMeta(path) });
    let m;
    if ((m = path.match(/^\/user\/category\/([^/]+)$/))) {
      const c = await Category.findOne({ slug: m[1], ...isLive }).lean();
      if (c && sellableCategory(c)) return res.json({ success: true, data: categoryMeta(c) });
    } else if ((m = path.match(/^\/user\/service\/([^/]+)$/))) {
      const s = await Service.findOne({ slug: m[1], ...isLive }).lean();
      if (s) {
        const cat = s.categoryId ? await Category.findById(s.categoryId).select('title slug').lean() : null;
        return res.json({ success: true, data: serviceMeta(s, cat) });
      }
    } else if ((m = path.match(/^\/user\/brand\/([^/]+)$/))) {
      const b = await Brand.findOne({ slug: m[1], ...isLive }).lean();
      if (b) return res.json({ success: true, data: brandMeta(b) });
    }
    return res.json({ success: true, data: { path, title: `${SITE_NAME} – Your Home. Our Responsibility.`, description: STATIC['/'].description, image: DEFAULT_IMAGE, canonical: canonicalOf(path), robots: 'noindex,follow', ld: [] } });
  } catch (error) {
    console.error('[SEO] meta failed:', error.message);
    res.status(500).json({ success: false, message: 'Could not load the page SEO' });
  }
};

/** GET /api/public/seo/pages */
exports.getSeoPages = async (req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=300');
    const pages = await loadPages();
    res.json({ success: true, siteUrl: SITE_URL, count: pages.length, pages });
  } catch (error) {
    console.error('[SEO] pages failed:', error.message);
    res.status(500).json({ success: false, message: 'Could not load the SEO pages' });
  }
};

/** GET /sitemap.xml */
exports.getSitemapXml = async (req, res) => {
  try {
    const pages = await loadPages();
    const day = (d) => (d ? new Date(d) : new Date()).toISOString().slice(0, 10);
    const body = pages.map((p) => `  <url>\n    <loc>${esc(p.canonical)}</loc>\n    <lastmod>${day(p.lastmod)}</lastmod>\n    <changefreq>${p.changefreq || (p.path.startsWith('/user/service/') ? 'weekly' : 'weekly')}</changefreq>\n    <priority>${p.priority || (p.path.startsWith('/user/category/') ? '0.8' : p.path.startsWith('/user/service/') ? '0.7' : '0.6')}</priority>\n  </url>`).join('\n');
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=3600');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`);
  } catch (error) {
    console.error('[SEO] sitemap failed:', error.message);
    res.status(500).type('text/plain').send('Sitemap unavailable');
  }
};

exports._internals = { categoryMeta, serviceMeta, brandMeta, staticMeta, sellableCategory, clip, absolute, canonicalOf };

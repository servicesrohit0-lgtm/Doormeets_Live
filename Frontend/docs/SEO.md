# SEO — how it works and what to do next

## How it works
- Backend `controllers/publicControllers/seoController.js` is the single source of every public page's title, description,
  canonical URL, social image and JSON-LD. Endpoints: `/api/public/seo/meta?path=`, `/api/public/seo/pages`,
  `/api/public/sitemap.xml` (and `/sitemap.xml`). Categories can override with `metaTitle` / `metaDescription` (admin).
- Frontend `src/seo/SeoRouter.jsx` (mounted in `App.jsx`) sets the head on every route change; admin / vendor / worker /
  shop / cart / bookings / login are `noindex`.
- `npm run build` runs `scripts/seo-prerender.mjs` after Vite: it writes `dist/<path>/index.html` for every page with its
  own head, and refreshes `dist/sitemap.xml`. Set `SEO_API_URL=https://doormeets.com/api` on the build machine.
- nginx must serve them: `location = / { try_files /home.html /index.html; }` and `location / { try_files $uri $uri/index.html /index.html; }`
  (and optionally `location = /sitemap.xml { proxy_pass http://127.0.0.1:5000/sitemap.xml; }` so it is always current).

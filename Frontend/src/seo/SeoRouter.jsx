import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../services/api';
import { applySeo, noindexMeta, isPrivatePath, isPublicSeoPath, seoPathOf } from './seoDom';

/**
 * Keeps the document head right on every route change:
 *   - the apps and the private pages (admin, vendor, cart, bookings ...) are marked noindex,
 *   - every public page (home, a category, a service, a brand, about, policies ...) gets its own title, description,
 *     canonical URL, social preview and structured data, which the backend works out (GET /api/public/seo/meta),
 *   - anything else falls back to a noindex default so a wrong URL is never indexed under the home page.
 * Mount it once, inside the router.
 */
const cache = new Map();

const SeoRouter = () => {
  const { pathname } = useLocation();

  useEffect(() => {
    let alive = true;
    if (isPrivatePath(pathname)) { applySeo(noindexMeta()); return undefined; }
    if (!isPublicSeoPath(pathname)) { applySeo(noindexMeta()); return undefined; }

    const path = seoPathOf(pathname);
    if (cache.has(path)) { applySeo(cache.get(path)); return undefined; }
    api.get('/public/seo/meta', { params: { path } })
      .then((res) => {
        const data = res.data?.data;
        if (data) cache.set(path, data);
        if (alive && data) applySeo(data);
      })
      .catch(() => { /* the HTML already carries the page's tags; keep them */ });
    return () => { alive = false; };
  }, [pathname]);

  return null;
};

export default SeoRouter;

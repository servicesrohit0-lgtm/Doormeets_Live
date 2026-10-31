/**
 * Safety net for Roles & Permissions: every admin API must be covered by exactly one rule in
 * utils/adminAccess/routeRules.js, and every rule must point at real pages/actions in the catalog.
 *
 *   node scripts/checkAdminRouteRules.js        (exit code 1 when something is wrong)
 *
 * Run it after adding or changing an admin route.
 */
process.env.SKIP_DB = process.env.SKIP_DB || '1';
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { RULES, SHARED, SUPER, findRule } = require('../utils/adminAccess/routeRules');
const { PAGE_BY_ID, ACTION_IDS } = require('../utils/adminAccess/catalog');

const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
const mountRe = /app\.use\(\s*'([^']+)'\s*,\s*(?:[a-zA-Z_]+\s*,\s*)*require\('(\.\/routes\/[^']+)'\)/g;
const isAdminPath = (p) => p.startsWith('/api/admin') || /^\/api\/(commissions\/admin|notifications\/admin|stock\/admin)/.test(p);

const routes = [];
let m;
while ((m = mountRe.exec(src))) {
  const [, prefix, file] = m;
  const router = require(path.join(ROOT, file));
  const walk = (stack) => (stack || []).forEach((layer) => {
    if (layer.route) {
      Object.keys(layer.route.methods).filter((k) => layer.route.methods[k]).forEach((meth) => {
        const full = (prefix + layer.route.path).replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
        if (isAdminPath(full)) routes.push({ method: meth.toUpperCase(), path: full, file });
      });
    } else if (layer.handle && layer.handle.stack) walk(layer.handle.stack);
  });
  walk(router.stack);
}

const problems = [];
const used = new Set();
routes.forEach((r) => {
  // a concrete path for matching: params become a sample segment
  const sample = r.path.replace(/:[A-Za-z]+/g, 'x1');
  const rule = findRule(r.method, sample);
  if (!rule) problems.push(`NO RULE      ${r.method} ${r.path}   (${r.file})`);
  else used.add(`${rule.method} ${rule.path}`);
});

RULES.forEach(([method, p, pages, action]) => {
  if (pages === SHARED || pages === SUPER) return;
  (Array.isArray(pages) ? pages : [pages]).forEach((id) => {
    const page = PAGE_BY_ID.get(id);
    if (!page) return problems.push(`BAD PAGE     ${method} ${p} -> ${id}`);
    if (action === 'SETTINGS') return;
    if (!ACTION_IDS.includes(action)) problems.push(`BAD ACTION   ${method} ${p} -> ${action}`);
  });
  // the action must exist on at least one of the listed pages, otherwise no role can ever pass
  if (action !== 'SETTINGS') {
    const list = Array.isArray(pages) ? pages : [pages];
    if (!list.some((id) => PAGE_BY_ID.get(id)?.actions.includes(action))) problems.push(`UNREACHABLE  ${method} ${p} needs "${action}" which none of [${list.join(', ')}] offers`);
  }
});

const unused = RULES.filter(([method, p]) => !used.has(`${method} ${p}`) && !p.startsWith('/api/admin/roles'));
console.log(`admin routes: ${routes.length}, rules: ${RULES.length}, problems: ${problems.length}, unused rules: ${unused.length}`);
problems.forEach((p) => console.log('  ' + p));
unused.forEach(([method, p]) => console.log('  UNUSED RULE  ' + method + ' ' + p));
process.exit(problems.length ? 1 : 0);

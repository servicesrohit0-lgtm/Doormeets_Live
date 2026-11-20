const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const seo = require('../controllers/publicControllers/seoController');
const Category = require('../models/Category');
const Service = require('../models/Service');

let mongod;
const res = () => { const o = { headers: {} }; o.set = (k, v) => { o.headers[k] = v; return o; }; o.json = (b) => { o.body = b; return o; }; o.send = (t) => { o.text = t; return o; }; o.status = () => o; o.type = () => o; return o; };
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri(), { dbName: 'seo-test' }); });
test.after(async () => { await mongoose.disconnect(); if (mongod) await mongod.stop(); });

test('SEO: every public page gets its own title, canonical and structured data; test data and drafts stay out', async () => {
  const cat = await Category.create({ title: 'Electrician', slug: 'electrician', status: 'active', description: 'Wiring and repairs', categoryType: 'service' }).catch(async () => Category.collection.insertOne({ title: 'Electrician', slug: 'electrician', status: 'active', description: 'Wiring and repairs' }).then((r) => ({ _id: r.insertedId })));
  const catId = cat._id;
  await Category.collection.insertMany([
    { title: 'Test', slug: 'test', status: 'active' },
    { title: 'Draft', slug: 'draft-cat', status: 'inactive' },
    { title: 'Box', slug: 'plumber-box', status: 'active' }
  ]);
  await Service.collection.insertMany([
    { title: 'Ceiling fan repair', slug: 'ceiling-fan-repair', status: 'active', categoryId: catId, description: '<p>Fan repair &amp; service</p>', rating: 4.6, reviewCount: 12 },
    { title: 'Hidden', slug: 'hidden', status: 'inactive', categoryId: catId }
  ]);

  const pages = res();
  await seo.getSeoPages({}, pages);
  const paths = pages.body.pages.map((p) => p.path);
  assert.ok(paths.includes('/') && paths.includes('/user/category/electrician') && paths.includes('/user/service/ceiling-fan-repair'));
  assert.ok(!paths.some((p) => /test|draft-cat|plumber-box|hidden/.test(p)), 'test, draft, group-box and inactive pages are not listed');

  const one = res();
  await seo.getSeoMeta({ query: { path: '/user/service/ceiling-fan-repair' } }, one);
  const m = one.body.data;
  assert.strictEqual(m.canonical, 'https://doormeets.com/user/service/ceiling-fan-repair', 'its own canonical, not the home page');
  assert.match(m.title, /Ceiling fan repair/);
  assert.ok(!/[<>]/.test(m.description) && /Fan repair & service/.test(m.description), 'the description is plain text');
  const types = m.ld.map((x) => x['@type']);
  assert.ok(types.includes('BreadcrumbList') && types.includes('Service'));
  assert.strictEqual(m.ld.find((x) => x['@type'] === 'Service').aggregateRating.reviewCount, 12, 'a real rating is passed on');
  assert.notStrictEqual(m.title, pages.body.pages.find((p) => p.path === '/').title);

  const missing = res();
  await seo.getSeoMeta({ query: { path: '/user/service/nope' } }, missing);
  assert.strictEqual(missing.body.data.robots, 'noindex,follow', 'an unknown URL is never indexed as a page');

  const xml = res();
  await seo.getSitemapXml({}, xml);
  assert.match(xml.text, /<loc>https:\/\/doormeets\.com\/user\/service\/ceiling-fan-repair<\/loc>/);
  assert.ok(!/plumber-box|draft-cat/.test(xml.text));
});

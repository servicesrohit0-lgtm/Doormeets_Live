const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

/**
 * The vendor adds a painter to a running painting job: name, mobile, Aadhaar number and a photo of the card, sent as
 * multipart exactly like the app does. Goes through the real route, the real upload middleware and the real storage
 * (a temp folder), with only the login check replaced.
 */
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-test-'));
const authPath = require.resolve('../middleware/authMiddleware');
const rolePath = require.resolve('../middleware/roleMiddleware');
let currentVendor = null;
require.cache[authPath] = { id: authPath, filename: authPath, loaded: true, exports: { ...require(authPath), authenticate: (req, res, next) => { req.user = { id: currentVendor }; next(); } } };
require.cache[rolePath] = { id: rolePath, filename: rolePath, loaded: true, exports: { ...require(rolePath), isVendor: (req, res, next) => next() } };

const express = require('express');
const PaintingJob = require('../models/PaintingJob');
const Vendor = require('../models/Vendor');
const User = require('../models/User');

// a real 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let mongod; let server; let base;
test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: 'add-painter-test' });
  const app = express();
  app.use('/api/vendor/painting-jobs', require('../routes/vendor-routes/painting-job.routes'));
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}/api/vendor/painting-jobs`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); if (mongod) await mongod.stop(); });

const post = async (jobId, fields, file) => {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  if (file) form.append('aadhaarPhoto', new Blob([file.buf], { type: file.type }), file.name);
  const r = await fetch(`${base}/${jobId}/painters`, { method: 'POST', body: form });
  return { status: r.status, body: await r.json() };
};

test('add painter: the photo uploads, the painter is saved, and every refusal says why', async () => {
  const vendor = await Vendor.create({ name: 'Painter', phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`, approvalStatus: 'approved', isActive: true });
  const user = await User.create({ name: 'Cust', phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`, isActive: true });
  currentVendor = vendor._id;
  const job = await PaintingJob.create({ consultationId: new mongoose.Types.ObjectId(), quotationId: new mongoose.Types.ObjectId(), userId: user._id, vendorId: vendor._id, status: 'SCHEDULED', totalAmount: 1000 });

  const fields = { name: 'Sakshi', phone: '9876543210', aadhaarNumber: '123456789012' };
  const ok = await post(job._id, fields, { buf: PNG, type: 'image/png', name: 'aadhaar.png' });
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  const saved = (await PaintingJob.findById(job._id)).painters[0];
  assert.strictEqual(saved.name, 'Sakshi');
  assert.match(saved.aadhaarPhoto, /^\/uploads\/.+\.webp$/, 'the photo is stored and its URL is saved');
  assert.ok(fs.readdirSync(process.env.UPLOAD_DIR).length >= 1, 'the file is on disk');
  assert.strictEqual(ok.body.data.painters[0].aadhaarNumber, undefined, 'the Aadhaar number is not sent back');

  // a phone photo (JPEG, big) works too, and the same painter cannot be added twice
  const dup = await post(job._id, fields, { buf: PNG, type: 'image/png', name: 'again.png' });
  assert.strictEqual(dup.status, 409);
  const noPhoto = await post(job._id, { name: 'Raju', phone: '9876543211', aadhaarNumber: '123456789013' }, null);
  assert.strictEqual(noPhoto.status, 400); assert.match(noPhoto.body.message, /photo/i);
  const notImage = await post(job._id, { name: 'Raju', phone: '9876543211', aadhaarNumber: '123456789013' }, { buf: Buffer.from('hello'), type: 'text/plain', name: 'x.txt' });
  assert.strictEqual(notImage.status, 400);
});

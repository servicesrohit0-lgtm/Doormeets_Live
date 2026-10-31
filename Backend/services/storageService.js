const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const Settings = require('../models/Settings');
const cloudinaryProvider = require('./storage/cloudinaryProvider');

/**
 * One place every upload goes through.
 *
 *  - Images are always re-encoded to WebP with sharp (auto-rotate, EXIF stripped, capped size) no matter
 *    which provider stores them.
 *  - Where the bytes end up is the admin's choice (Settings.storageProvider):
 *      'local'      -> ONE flat folder, no sub-folders:
 *                        development : <Backend>/uploads
 *                        production  : /var/www/uploads   (nginx serves /uploads/ from it)
 *                      override with UPLOAD_DIR. Stored URL is  /uploads/<file>  (or UPLOADS_PUBLIC_URL + that).
 *      'cloudinary' -> Cloudinary, as before.
 *  - PDFs, Word files and videos are stored untouched (type is checked from the file's own bytes, not its name).
 *
 * Callers keep using uploadFile(file, { folder, ... }) -> { success, url, public_id, format, width, height, bytes }.
 */

const MAX_DIMENSION = Number(process.env.IMAGE_MAX_DIMENSION) || 2000;
const WEBP_QUALITY = Number(process.env.WEBP_QUALITY) || 80;
const MAX_REMOTE_BYTES = 25 * 1024 * 1024;

// ─── provider choice (admin setting, cached briefly) ─────────────────────────
const DEFAULT_PROVIDER = process.env.STORAGE_PROVIDER === 'cloudinary' ? 'cloudinary' : 'local';
let providerCache = { value: null, at: 0 };

const invalidateProviderCache = () => { providerCache = { value: null, at: 0 }; };

const getProvider = async () => {
  if (providerCache.value && Date.now() - providerCache.at < 10000) return providerCache.value;
  let chosen = null;
  try {
    const s = await Settings.findOne({ type: 'global' }).select('storageProvider').lean();
    chosen = s && s.storageProvider;
  } catch (e) {
    console.error('[storage] could not read storageProvider setting:', e.message);
  }
  const value = chosen === 'cloudinary' || chosen === 'local' ? chosen : DEFAULT_PROVIDER;
  providerCache = { value, at: Date.now() };
  return value;
};

// ─── local folder ────────────────────────────────────────────────────────────
const getUploadDir = () => process.env.UPLOAD_DIR
  || (process.env.NODE_ENV === 'production' ? '/var/www/uploads' : path.join(__dirname, '..', 'uploads'));

const publicUrl = (name) => `${(process.env.UPLOADS_PUBLIC_URL || '').replace(/\/+$/, '')}/uploads/${name}`;

const hintFrom = (options) => {
  const raw = options.public_id || (options.folder ? String(options.folder).split('/').filter(Boolean).pop() : '') || '';
  return String(raw).split('/').pop().replace(/\.[A-Za-z0-9]+$/, '').replace(/[^A-Za-z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 40);
};

const saveLocal = async (buffer, ext, options) => {
  const dir = getUploadDir();
  await fs.promises.mkdir(dir, { recursive: true });
  const hint = hintFrom(options);
  const name = `${hint ? hint + '-' : ''}${Date.now()}-${crypto.randomBytes(5).toString('hex')}.${ext}`;
  await fs.promises.writeFile(path.join(dir, name), buffer, { flag: 'wx' });
  return name;
};

// ─── turning whatever the caller passed into bytes ───────────────────────────
const toBuffer = async (file) => {
  if (Buffer.isBuffer(file)) return file;
  if (typeof file !== 'string' || !file.trim()) throw new Error('No file data received');
  const str = file.trim();

  const data = str.match(/^data:([^;,]*)(;base64)?,([\s\S]*)$/);
  if (data) return data[2] ? Buffer.from(data[3], 'base64') : Buffer.from(decodeURIComponent(data[3]));

  if (/^https?:\/\//i.test(str)) {
    const r = await fetch(str);
    if (!r.ok) throw new Error(`Could not fetch image (${r.status})`);
    const len = Number(r.headers.get('content-length') || 0);
    if (len > MAX_REMOTE_BYTES) throw new Error('Remote file is too large');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_REMOTE_BYTES) throw new Error('Remote file is too large');
    return buf;
  }

  const buf = Buffer.from(str, 'base64'); // bare base64
  if (!buf.length) throw new Error('Empty file');
  return buf;
};

// ─── type checks from the bytes themselves ───────────────────────────────────
const sniffNonImage = (b) => {
  if (b.length < 12) return null;
  if (b.slice(0, 4).toString('latin1') === '%PDF') return { kind: 'raw', ext: 'pdf', mime: 'application/pdf' };
  if (b.slice(4, 8).toString('latin1') === 'ftyp') {
    return b.slice(8, 10).toString('latin1') === 'qt'
      ? { kind: 'video', ext: 'mov', mime: 'video/quicktime' }
      : { kind: 'video', ext: 'mp4', mime: 'video/mp4' };
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: 'video', ext: 'webm', mime: 'video/webm' };
  if (b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'AVI ') return { kind: 'video', ext: 'avi', mime: 'video/x-msvideo' };
  if (b.slice(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex'))) return { kind: 'raw', ext: 'doc', mime: 'application/msword' };
  if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return { kind: 'raw', ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  return null;
};

// ─── image -> WebP ───────────────────────────────────────────────────────────
const toWebp = async (buffer, options = {}) => {
  const probe = await sharp(buffer, { animated: true, failOn: 'none' }).metadata();
  if (!probe.format) throw new Error('Not an image');

  const animated = (probe.pages || 1) > 1;
  let pipeline = sharp(buffer, {
    animated,
    failOn: 'none',
    limitInputPixels: 268402689,
    ...(probe.format === 'svg' ? { density: 192 } : {})
  });
  if (!animated) pipeline = pipeline.rotate(); // honour the phone's EXIF orientation, then drop the EXIF

  const maxDim = Number(options.maxDimension) || MAX_DIMENSION;
  const webp = { quality: Number(options.quality) || WEBP_QUALITY, effort: 4, smartSubsample: true, alphaQuality: 90 };
  // small transparent PNGs (icons, logos) stay crisp with near-lossless
  if (probe.format === 'png' && probe.hasAlpha && Math.max(probe.width || 0, probe.height || 0) <= 512) {
    webp.nearLossless = true;
    webp.quality = 90;
  }

  const { data, info } = await pipeline
    .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
    .webp(webp)
    .toBuffer({ resolveWithObject: true });

  return { buffer: data, width: info.width, height: info.pageHeight || info.height, bytes: info.size };
};

// ─── public API ──────────────────────────────────────────────────────────────
/**
 * @param {Buffer|string} file  Buffer, data URI, bare base64, or http(s) URL
 * @param {Object} options      { folder, public_id, maxDimension, quality, provider }
 */
const uploadFile = async (file, options = {}) => {
  try {
    const original = await toBuffer(file);
    const provider = options.provider || (await getProvider());

    let payload;
    let ext;
    let mime;
    let kind;
    let width = null;
    let height = null;

    try {
      const out = await toWebp(original, options);
      payload = out.buffer; ext = 'webp'; mime = 'image/webp'; kind = 'image';
      width = out.width; height = out.height;
    } catch (imageErr) {
      const other = sniffNonImage(original);
      if (!other) return { success: false, error: 'Unsupported file. Upload an image, PDF, Word file or video.' };
      payload = original; ext = other.ext; mime = other.mime; kind = other.kind;
    }

    if (provider === 'cloudinary') {
      const res = await cloudinaryProvider.uploadFile(payload, {
        ...options,
        mimeType: mime,
        resource_type: kind === 'image' ? 'image' : (kind === 'video' ? 'video' : 'auto')
      });
      if (!res.success) return res;
      return { ...res, secure_url: res.url, path: res.url, resource_type: kind };
    }

    const name = await saveLocal(payload, ext, options);
    const url = publicUrl(name);
    return {
      success: true,
      url,
      secure_url: url,
      path: url,
      public_id: name,
      format: ext,
      resource_type: kind,
      width,
      height,
      bytes: payload.length
    };
  } catch (error) {
    console.error('[storage] upload error:', error);
    return { success: false, error: error.message || String(error) };
  }
};

/**
 * Deletes by what we stored: a local file name or /uploads/<file> URL is removed from the uploads folder,
 * anything else is treated as a Cloudinary public_id.
 */
const deleteFile = async (idOrUrl) => {
  const value = String(idOrUrl || '').trim();
  if (!value) return { success: false, error: 'No public ID provided' };

  const local = value.match(/\/uploads\/([^/?#]+)$/) || (/^[^/\\]+\.[A-Za-z0-9]+$/.test(value) ? [null, value] : null);
  if (!local && value.includes('/uploads/')) return { success: false, error: 'Invalid file name' };
  if (local) {
    const dir = path.resolve(getUploadDir());
    const target = path.resolve(dir, path.basename(local[1]));
    if (path.dirname(target) !== dir) return { success: false, error: 'Invalid file name' };
    try {
      await fs.promises.unlink(target);
      return { success: true, result: 'ok' };
    } catch (e) {
      return e.code === 'ENOENT' ? { success: true, result: 'not found' } : { success: false, error: e.message };
    }
  }
  return cloudinaryProvider.deleteFile(value);
};

module.exports = {
  uploadFile,
  deleteFile,
  getProvider,
  invalidateProviderCache,
  getUploadDir,
  publicUrl
};

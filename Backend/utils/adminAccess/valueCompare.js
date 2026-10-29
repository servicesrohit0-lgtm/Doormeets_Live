// Loose equality for a value saved in Mongo vs the same value sent back by a form ("5" vs 5, ids vs strings).
const normalise = (v) => {
  if (v === undefined || v === null || v === '') return null;
  if (Array.isArray(v)) return v.map(normalise);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if (typeof v.toHexString === 'function') return v.toHexString();
    return Object.keys(v).filter((k) => k !== '_id').sort().reduce((o, k) => { o[k] = normalise(v[k]); return o; }, {});
  }
  if (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)))) return Number(v);
  return v;
};
const sameValue = (a, b) => JSON.stringify(normalise(a)) === JSON.stringify(normalise(b));

module.exports = { normalise, sameValue };

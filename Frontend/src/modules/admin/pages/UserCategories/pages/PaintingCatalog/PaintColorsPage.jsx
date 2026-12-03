import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import {
  FiPlus, FiEdit2, FiTrash2, FiX, FiSearch, FiUpload, FiImage, FiSave, FiList,
  FiDownload, FiUploadCloud, FiFile, FiAlertTriangle, FiCheckCircle, FiLoader
} from 'react-icons/fi';
import * as paintingService from '../../../../services/paintingService';
import uploadToCloudinary from '../../../../../../utils/cloudinaryUpload';

/**
 * Catalog > Painting > Colours. The shades a vendor can pick for a wall or ceiling, per brand:
 * name, colour code, a swatch colour and / or a photo, and an extra ₹ per sq ft for special shades
 * (0 for ordinary ones — it is added to the quotation as its own line).
 */

const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const empty = (brandId = '') => ({ _id: null, brandId, name: '', code: '', hex: '', image: '', ratePerSqft: '', status: true });
const swatchStyle = (c) => (c.image ? { backgroundImage: `url(${c.image})`, backgroundSize: 'cover', backgroundPosition: 'center' } : { background: c.hex || '#e5e7eb' });

const ColorForm = ({ form, brands, onClose, onSaved }) => {
  const [f, setF] = useState(form);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const upload = async (file) => {
    if (!file) return;
    try {
      setUploading(true);
      const url = await uploadToCloudinary(file, 'painting_colors');
      setF((x) => ({ ...x, image: url }));
    } catch {
      toast.error('Could not upload the image');
    } finally {
      setUploading(false);
    }
  };

  const save = async (e) => {
    e.preventDefault();
    if (!f.brandId) return toast.error('Pick the brand');
    if (!f.name.trim()) return toast.error('Enter the colour name');
    if (!f.code.trim()) return toast.error('Enter the colour code');
    const payload = { brandId: f.brandId, name: f.name.trim(), code: f.code.trim(), hex: f.hex.trim(), image: f.image, ratePerSqft: f.ratePerSqft === '' ? 0 : Number(f.ratePerSqft), status: f.status };
    try {
      setSaving(true);
      const res = f._id ? await paintingService.updatePaintColor(f._id, payload) : await paintingService.createPaintColor(payload);
      if (res.success) { toast.success(res.message || 'Saved'); onSaved(); }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const FIELD = 'w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-blue-500';
  const LABEL = 'block text-[11px] font-bold text-gray-500 mb-1';
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <form onSubmit={save} className="bg-white rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-gray-900">{f._id ? 'Edit colour' : 'Add colour'}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400"><FiX /></button>
        </div>

        <label className="block"><span className={LABEL}>Brand *</span>
          <select className={FIELD} value={f.brandId} onChange={set('brandId')}>
            <option value="">Pick a brand</option>
            {brands.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className={LABEL}>Colour name *</span><input className={FIELD} value={f.name} onChange={set('name')} placeholder="Desert Sand" maxLength={80} /></label>
          <label className="block"><span className={LABEL}>Colour code *</span><input className={FIELD} value={f.code} onChange={set('code')} placeholder="L123 or #D7C4B0" maxLength={40} /></label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className={LABEL}>Swatch colour</span>
            <div className="flex items-center gap-2">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(f.hex) ? f.hex : '#cccccc'} onChange={(e) => setF((x) => ({ ...x, hex: e.target.value }))} className="w-11 h-11 rounded-lg border border-gray-200 p-1 bg-white cursor-pointer" />
              <input className={FIELD} value={f.hex} onChange={set('hex')} placeholder="#D7C4B0" maxLength={9} />
            </div>
          </div>
          <label className="block"><span className={LABEL}>Extra ₹ per sq ft</span>
            <div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₹</span>
              <input type="number" min="0" step="0.5" className={`${FIELD} pl-7`} value={f.ratePerSqft} onChange={set('ratePerSqft')} placeholder="0" /></div>
            <span className="block text-[10px] text-gray-400 mt-1">0 for an ordinary shade</span>
          </label>
        </div>

        <div>
          <span className={LABEL}>Colour image (optional)</span>
          <label className="flex items-center gap-3 border-2 border-dashed border-gray-200 rounded-xl p-3 cursor-pointer hover:border-blue-400">
            <span className="w-16 h-16 rounded-lg border border-gray-200 flex items-center justify-center text-gray-300 shrink-0" style={swatchStyle(f)}>{!f.image && !f.hex && <FiImage />}</span>
            <span className="text-sm font-semibold text-gray-600 flex items-center gap-1.5"><FiUpload /> {uploading ? 'Uploading…' : f.image ? 'Change image' : 'Upload image'}</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          </label>
          {f.image && <button type="button" onClick={() => setF((x) => ({ ...x, image: '' }))} className="mt-1.5 text-[11px] font-bold text-red-500">Remove image</button>}
        </div>

        <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 cursor-pointer">
          <input type="checkbox" className="w-4 h-4 accent-blue-600" checked={f.status} onChange={(e) => setF((x) => ({ ...x, status: e.target.checked }))} /> Show to vendors
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600">Cancel</button>
          <button type="submit" disabled={saving || uploading} className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold disabled:opacity-60"><FiSave /> {saving ? 'Saving…' : 'Save colour'}</button>
        </div>
      </form>
    </div>
  );
};

const ACTION = {
  create: { label: 'Add', cls: 'bg-green-100 text-green-700' },
  update: { label: 'Update', cls: 'bg-blue-100 text-blue-700' },
  skip: { label: 'Skip', cls: 'bg-red-100 text-red-700' }
};

const Stat = ({ n, title, cls }) => (
  <div className={`rounded-xl border px-3 py-2 ${cls}`}>
    <p className="text-2xl font-bold leading-tight">{n}</p>
    <p className="text-xs font-semibold uppercase tracking-wide opacity-80">{title}</p>
  </div>
);

/**
 * Bulk upload for Paint Colours, from an Excel / CSV sheet — same two-step pattern as the
 * Users bulk upload: the file is read once as a preview (nothing is saved), and only saved
 * once the admin presses the button.
 */
const BulkColorImportModal = ({ onClose, onDone }) => {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [dragging, setDragging] = useState(false);
  const picker = useRef(null);

  const pick = async (chosen) => {
    if (!chosen) return;
    if (!/\.(xlsx|xlsm|csv)$/i.test(chosen.name)) return toast.error('Choose an .xlsx or .csv file.');
    setFile(chosen);
    setPreview(null);
    setResult(null);
    try {
      setBusy('preview');
      const res = await paintingService.importPaintColors(chosen, 'preview');
      if (res.success) setPreview(res.data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not read the file');
      setFile(null);
    } finally {
      setBusy('');
    }
  };

  const commit = async () => {
    try {
      setBusy('commit');
      const res = await paintingService.importPaintColors(file, 'commit');
      if (res.success) {
        setResult(res.data);
        toast.success(res.message);
        onDone();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save the file');
    } finally {
      setBusy('');
    }
  };

  const template = async () => {
    try { await paintingService.downloadPaintColorTemplate(); }
    catch { toast.error('Could not download the sample'); }
  };

  const s = result?.summary || preview?.summary;
  const problems = result?.problemRows || preview?.problemRows || [];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 bg-black/50">
      <div className="bg-white rounded-2xl w-full max-w-3xl my-6 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h3 className="text-lg font-bold text-gray-900">Bulk upload colours</h3>
            <p className="text-sm text-gray-500">Upload an Excel sheet of brand + colour name + code.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><FiX className="w-4 h-4" /></button>
        </div>

        <div className="p-5 space-y-4">
          {!result && (
            <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3 flex items-start justify-between gap-3">
              <div className="text-sm text-gray-700 leading-relaxed">
                <p className="font-bold text-gray-900 text-sm">First time? Start with the sample file.</p>
                <p>It already has the right headings, plus a sheet listing your brand and exterior paint names.</p>
                <p className="text-gray-500 mt-0.5">Type (Interior/Exterior), Brand, Colour Name and Colour Code are needed. Everything else is optional.</p>
              </div>
              <button type="button" onClick={template}
                className="shrink-0 flex items-center gap-2 px-4 py-2.5 bg-white border border-blue-200 text-blue-700 rounded-lg text-sm font-bold hover:bg-blue-50">
                <FiDownload className="w-4 h-4" /> Sample file
              </button>
            </div>
          )}

          {!result && (
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0]); }}
              onClick={() => picker.current?.click()}
              className={`rounded-xl border-2 border-dashed px-4 py-8 text-center cursor-pointer transition-colors ${dragging ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-blue-400 hover:bg-gray-50'}`}>
              <input ref={picker} type="file" accept=".xlsx,.xlsm,.csv" className="hidden"
                onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
              {busy === 'preview' ? (
                <p className="flex items-center justify-center gap-2 text-sm text-gray-600"><FiLoader className="w-4 h-4 animate-spin" /> Reading the file…</p>
              ) : file ? (
                <p className="flex items-center justify-center gap-2 text-sm font-semibold text-gray-800"><FiFile className="w-4 h-4 text-blue-600" /> {file.name}
                  <span className="font-normal text-gray-400">· click to choose another</span></p>
              ) : (
                <>
                  <FiUploadCloud className="w-7 h-7 mx-auto text-gray-400" />
                  <p className="mt-2 text-base font-semibold text-gray-700">Drop the Excel file here, or click to choose</p>
                  <p className="text-xs text-gray-400 mt-0.5">.xlsx or .csv · up to 8 MB · 2000 rows</p>
                </>
              )}
            </div>
          )}

          {s && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Stat n={s.rows} title="Rows read" cls="border-gray-200 text-gray-700" />
                <Stat n={result ? s.created : s.create} title={result ? 'Added' : 'Will be added'} cls="border-green-200 bg-green-50 text-green-800" />
                <Stat n={result ? s.updated : s.update} title={result ? 'Updated' : 'Will be updated'} cls="border-blue-200 bg-blue-50 text-blue-800" />
                <Stat n={result ? (s.skip + (s.failed || 0)) : s.skip} title="Skipped" cls="border-red-200 bg-red-50 text-red-800" />
              </div>

              {s.truncated && (
                <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5">
                  Only the first 2000 rows were read. Split the file and upload the rest after.
                </p>
              )}
              {s.ignoredColumns?.length > 0 && (
                <p className="text-sm text-gray-500">Columns not used: {s.ignoredColumns.join(', ')}</p>
              )}

              {!result && preview?.preview?.length > 0 && (
                <div className="border border-gray-200 rounded-xl overflow-hidden">
                  <p className="px-3 py-2.5 bg-gray-50 text-xs font-bold uppercase tracking-wide text-gray-500">
                    First {preview.preview.length} rows
                  </p>
                  <div className="max-h-56 overflow-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-white sticky top-0">
                        <tr className="text-left text-gray-500">
                          <th className="px-3 py-2 font-semibold">Line</th>
                          <th className="px-3 py-2 font-semibold">Type</th>
                          <th className="px-3 py-2 font-semibold">Brand</th>
                          <th className="px-3 py-2 font-semibold">Name</th>
                          <th className="px-3 py-2 font-semibold">Code</th>
                          <th className="px-3 py-2 font-semibold">What happens</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {preview.preview.map((r) => (
                          <tr key={r.line} className="hover:bg-gray-50/70">
                            <td className="px-3 py-2 text-gray-400">{r.line}</td>
                            <td className="px-3 py-2 text-gray-600 capitalize">{r.type || '—'}</td>
                            <td className="px-3 py-2 text-gray-600">{r.brand || <span className="text-red-500 italic">—</span>}</td>
                            <td className="px-3 py-2 font-medium text-gray-800">{r.name || <span className="text-red-500 italic">missing</span>}</td>
                            <td className="px-3 py-2 font-mono text-gray-600">{r.code || <span className="text-red-500 italic">—</span>}</td>
                            <td className="px-3 py-1.5">
                              <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${ACTION[r.action].cls}`}>{ACTION[r.action].label}</span>
                              {r.problems?.length > 0 && <span className="ml-1 text-red-600">{r.problems[0]}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {problems.length > 0 && (
                <details className="border border-red-200 rounded-xl bg-red-50/50" open={!!result}>
                  <summary className="px-3 py-2.5 text-sm font-bold text-red-700 cursor-pointer flex items-center gap-1.5">
                    <FiAlertTriangle className="w-3.5 h-3.5" /> {problems.length} row{problems.length === 1 ? '' : 's'} could not be used
                  </summary>
                  <div className="max-h-44 overflow-auto px-3 pb-2 space-y-1">
                    {problems.map((p, i) => (
                      <p key={i} className="text-xs text-gray-700">
                        <b>Line {p.line}</b> {p.name || p.code ? `(${[p.name, p.code].filter(Boolean).join(' · ')})` : ''} — {p.problems.join('; ')}
                      </p>
                    ))}
                  </div>
                </details>
              )}

              {result && (
                <p className="flex items-center gap-2 text-sm font-semibold text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                  <FiCheckCircle className="w-4 h-4" /> Done. The list behind this window is already updated.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100">
          <button type="button" onClick={onClose} className="px-4 py-2 border border-gray-200 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50">
            {result ? 'Close' : 'Cancel'}
          </button>
          {!result && (
            <button type="button" onClick={commit} disabled={!preview || busy === 'commit' || (preview.summary.create + preview.summary.update) === 0}
              className="px-5 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 disabled:opacity-50">
              {busy === 'commit' ? 'Saving…' : preview ? `Save ${preview.summary.create + preview.summary.update} row(s)` : 'Choose a file first'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

const PaintColorsPage = () => {
  const [brands, setBrands] = useState([]);
  const [colors, setColors] = useState([]);
  const [brandId, setBrandId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [bulkOpen, setBulkOpen] = useState(false);

  useEffect(() => {
    paintingService.getBrands({ limit: 200 }).then((r) => setBrands(r.data || r.brands || [])).catch(() => { });
  }, []);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await paintingService.getPaintColors({ brandId: brandId || undefined, search: search.trim() || undefined });
      if (res.success) setColors(res.data || []);
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not load colours');
    } finally {
      setLoading(false);
    }
  }, [brandId, search]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const remove = async (c) => {
    if (!window.confirm(`Remove "${c.name}"? Quotations that already used it keep it.`)) return;
    try { const r = await paintingService.deletePaintColor(c._id); if (r.success) { toast.success(r.message); load(); } }
    catch (e) { toast.error(e?.response?.data?.message || 'Could not remove'); }
  };
  const toggle = async (c) => {
    try { await paintingService.updatePaintColor(c._id, { status: !c.status }); load(); }
    catch (e) { toast.error(e?.response?.data?.message || 'Could not update'); }
  };

  const grouped = useMemo(() => {
    const m = new Map();
    colors.forEach((c) => { const k = c.brandId?._id || 'x'; if (!m.has(k)) m.set(k, { name: c.brandId?.name || 'Brand', items: [] }); m.get(k).items.push(c); });
    return [...m.values()];
  }, [colors]);

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-lg font-bold text-slate-900 tracking-tight">Paint Colours</h3>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200/80 tabular-nums">
                {colors.length}
              </span>
            </div>
            <p className="text-[13px] text-slate-500 mt-0.5">
              The shades a vendor can pick for each wall, per brand. The extra rate (if any) is added to the quotation.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-[13px] font-semibold transition-all cursor-pointer"
            >
              <FiList className="w-4 h-4" /> Bulk upload
            </button>
            <button
              type="button"
              onClick={() => setForm(empty(brandId))}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[13px] font-semibold shadow-xs hover:shadow-sm transition-all cursor-pointer"
            >
              <FiPlus className="w-4 h-4" /> Add colour
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 mt-4 pt-4 border-t border-slate-100">
          <select
            value={brandId}
            onChange={(e) => setBrandId(e.target.value)}
            className="bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl px-3.5 py-2 text-[13px] font-medium text-slate-700 outline-none focus:border-slate-400 transition-colors"
          >
            <option value="">All brands</option>
            {brands.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
          </select>

          <div className="relative">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or code..."
              className="pl-9 pr-8 py-2 w-60 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800 placeholder:text-slate-400 outline-none focus:border-slate-400 transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <FiX className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {loading && colors.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs py-20 flex items-center justify-center">
          <div className="w-9 h-9 border-[3px] border-slate-300 border-t-slate-800 rounded-full animate-spin" />
        </div>
      ) : colors.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs py-16 px-4 text-center">
          <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <FiImage className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-slate-700">No colours yet</p>
          <p className="text-xs text-slate-400 mt-1">Click &quot;Add colour&quot; — name, code and a swatch or photo.</p>
        </div>
      ) : grouped.map((g) => (
        <div key={g.name} className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5">
          <div className="flex items-center gap-2 mb-4">
            <h4 className="text-sm font-bold text-slate-900">{g.name}</h4>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 tabular-nums">
              {g.items.length}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
            {g.items.map((c) => (
              <div
                key={c._id}
                className={`rounded-xl border bg-white overflow-hidden transition-all hover:shadow-md ${c.status ? 'border-slate-200/90 hover:border-slate-300' : 'border-slate-200/60 opacity-65'
                  }`}
              >
                <div className="h-24 relative border-b border-slate-100" style={swatchStyle(c)}>
                  {c.hex && !c.image && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-white/85 backdrop-blur-xs text-[10px] font-mono font-medium text-slate-700 shadow-2xs">
                      {c.hex.toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="p-3.5">
                  <p className="text-[13px] font-semibold text-slate-900 truncate">{c.name}</p>
                  <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">{c.code}</p>
                  <p className={`text-[11px] mt-1.5 font-medium ${Number(c.ratePerSqft) > 0 ? 'text-slate-800 font-semibold' : 'text-slate-400'}`}>
                    {Number(c.ratePerSqft) > 0 ? `+${inr(c.ratePerSqft)} / sq ft` : 'No extra charge'}
                  </p>
                  <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => toggle(c)}
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border cursor-pointer transition-colors ${c.status
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                        : 'bg-slate-100 text-slate-500 border-slate-200/80'
                        }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${c.status ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                      {c.status ? 'Shown' : 'Hidden'}
                    </button>
                    <span className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => setForm({ ...empty(), ...c, brandId: c.brandId?._id || c.brandId, ratePerSqft: c.ratePerSqft ?? '' })}
                        title="Edit colour"
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
                      >
                        <FiEdit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(c)}
                        title="Remove colour"
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                      >
                        <FiTrash2 className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}

      {form && <ColorForm form={form} brands={brands} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />}
      {bulkOpen && <BulkColorImportModal onClose={() => setBulkOpen(false)} onDone={load} />}
    </div>
  );
};

export default PaintColorsPage;

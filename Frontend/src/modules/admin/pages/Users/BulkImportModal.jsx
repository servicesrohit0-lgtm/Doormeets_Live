import React, { useRef, useState } from 'react';
import { FiX, FiDownload, FiUploadCloud, FiFile, FiAlertTriangle, FiCheckCircle, FiLoader } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import adminCrmService from '../../../../services/adminCrmService';

/**
 * Bulk upload for the support list (Admin > Users > Bulk upload).
 * The file is read twice: first only to show what would happen, then to save it. Nothing is written
 * until the admin has seen the preview, so a wrong file costs nothing.
 */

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

const BulkImportModal = ({ onClose, onDone }) => {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState('');
  const [createMissingTags, setCreateMissingTags] = useState(true);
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
      const res = await adminCrmService.import(chosen, { mode: 'preview' });
      if (res.success) setPreview(res.data);
    } catch (err) {
      toast.error(err.message || 'Could not read the file');
      setFile(null);
    } finally {
      setBusy('');
    }
  };

  const commit = async () => {
    try {
      setBusy('commit');
      const res = await adminCrmService.import(file, { mode: 'commit', createMissingTags });
      if (res.success) {
        setResult(res.data);
        toast.success(res.message);
        onDone();
      }
    } catch (err) {
      toast.error(err.message || 'Could not save the file');
    } finally {
      setBusy('');
    }
  };

  const template = async () => {
    try { await adminCrmService.downloadTemplate(); }
    catch (err) { toast.error(err.message || 'Could not download the sample'); }
  };

  const s = result?.summary || preview?.summary;
  const problems = result?.problemRows || preview?.problemRows || [];

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 bg-black/50">
      <div className="bg-white rounded-2xl w-full max-w-3xl my-6 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h3 className="text-lg font-bold text-gray-900">Bulk upload users</h3>
            <p className="text-sm text-gray-500">Upload a list of people for support to call.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><FiX className="w-4 h-4" /></button>
        </div>

        <div className="p-5 space-y-4">
          {!result && (
            <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3 flex items-start justify-between gap-3">
              <div className="text-sm text-gray-700 leading-relaxed">
                <p className="font-bold text-gray-900 text-sm">First time? Start with the sample file.</p>
                <p>It already has the right headings, plus a sheet listing your zone and service names.</p>
                <p className="text-gray-500 mt-0.5">Name and Phone are needed. Everything else is optional.</p>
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
              className={`rounded-xl border-2 border-dashed px-4 py-8 text-center cursor-pointer transition-colors ${dragging ? 'border-green-500 bg-green-50' : 'border-gray-200 hover:border-green-400 hover:bg-gray-50'}`}>
              <input ref={picker} type="file" accept=".xlsx,.xlsm,.csv" className="hidden"
                onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
              {busy === 'preview' ? (
                <p className="flex items-center justify-center gap-2 text-sm text-gray-600"><FiLoader className="w-4 h-4 animate-spin" /> Reading the file…</p>
              ) : file ? (
                <p className="flex items-center justify-center gap-2 text-sm font-semibold text-gray-800"><FiFile className="w-4 h-4 text-green-600" /> {file.name}
                  <span className="font-normal text-gray-400">· click to choose another</span></p>
              ) : (
                <>
                  <FiUploadCloud className="w-7 h-7 mx-auto text-gray-400" />
                  <p className="mt-2 text-base font-semibold text-gray-700">Drop the Excel file here, or click to choose</p>
                  <p className="text-xs text-gray-400 mt-0.5">.xlsx or .csv · up to 8 MB · 5000 rows</p>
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
                  Only the first 5000 rows were read. Split the file and upload the rest after.
                </p>
              )}
              {s.ignoredColumns?.length > 0 && (
                <p className="text-sm text-gray-500">Columns not used: {s.ignoredColumns.join(', ')}</p>
              )}

              {!result && (s.newTags?.length > 0 || s.newPriorities?.length > 0) && (
                <label className="flex items-start gap-2.5 text-sm text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2.5 cursor-pointer">
                  <input type="checkbox" className="mt-0.5 w-4 h-4 accent-green-600" checked={createMissingTags} onChange={(e) => setCreateMissingTags(e.target.checked)} />
                  <span>
                    Create the labels the file uses but you do not have yet:{' '}
                    <b>{[...(s.newTags || []), ...(s.newPriorities || [])].join(', ')}</b>.
                    <span className="block text-gray-500">Untick to leave those cells out instead.</span>
                  </span>
                </label>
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
                          <th className="px-3 py-2 font-semibold">Name</th>
                          <th className="px-3 py-2 font-semibold">Phone</th>
                          <th className="px-3 py-2 font-semibold">Zone</th>
                          <th className="px-3 py-2 font-semibold">What happens</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {preview.preview.map((r) => (
                          <tr key={r.line} className="hover:bg-gray-50/70">
                            <td className="px-3 py-2 text-gray-400">{r.line}</td>
                            <td className="px-3 py-2 font-medium text-gray-800">{r.name || <span className="text-red-500 italic">missing</span>}</td>
                            <td className="px-3 py-2 text-gray-600">{r.phone || <span className="text-red-500 italic">—</span>}</td>
                            <td className="px-3 py-2 text-gray-600">{r.zone || '—'}</td>
                            <td className="px-3 py-1.5">
                              <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${ACTION[r.action].cls}`}>{ACTION[r.action].label}</span>
                              {r.action === 'update' && r.existingName && <span className="ml-1 text-gray-400">{r.existingName}</span>}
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
                        <b>Line {p.line}</b> {p.name || p.phone ? `(${[p.name, p.phone].filter(Boolean).join(' · ')})` : ''} — {p.problems.join('; ')}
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
              className="px-5 py-2 bg-green-600 text-white text-sm font-semibold rounded-lg hover:bg-green-700 disabled:opacity-50">
              {busy === 'commit' ? 'Saving…' : preview ? `Save ${preview.summary.create + preview.summary.update} row(s)` : 'Choose a file first'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default BulkImportModal;

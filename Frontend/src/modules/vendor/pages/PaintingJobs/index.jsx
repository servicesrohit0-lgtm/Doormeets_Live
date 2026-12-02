import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import {
  FiArrowLeft, FiCalendar, FiCheck, FiCheckCircle, FiChevronRight, FiClock, FiCamera, FiMapPin, FiPhone,
  FiPlus, FiTrash2, FiUsers, FiX, FiLoader, FiLock, FiHome, FiImage
} from 'react-icons/fi';
import BottomNav from '../../components/layout/BottomNav';
import MaterialList from '../../../../components/painting/MaterialList';
import compressImage from '../../utils/compressImage';
import getSiteFix from '../../../../utils/siteFix';
import {
  listPaintingJobs, getPaintingJob, acceptPaintingJob, declinePaintingJob, addPainter, removePainter,
  reportWork, requestCompletion, verifyCompletion, collectBalanceCash
} from '../../services/paintingJobService';

/**
 * Painting Jobs (vendor): the painting work admin gave this vendor after the customer accepted a
 * quotation. No journey here — on each visit day the vendor taps "Today's work done", ticks what was
 * done (putty, primer, coats …) and where (room / wall from the quotation), and adds photos.
 */

const RED = '#B33A35';
const money = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const day = (d, long) => (d ? new Date(d).toLocaleDateString('en-IN', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' }) : '');

const STATUS = {
  OFFERED: { label: 'New offer', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  SCHEDULED: { label: 'Scheduled', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  IN_PROGRESS: { label: 'In progress', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  COMPLETION_PENDING: { label: 'Awaiting customer code', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  COMPLETED: { label: 'Completed', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
};
const Badge = ({ status }) => {
  const s = STATUS[status] || { label: status, cls: 'bg-gray-50 text-gray-600 border-gray-200' };
  return <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${s.cls}`}>{s.label}</span>;
};

const Sheet = ({ title, subtitle, onClose, children, footer, error }) => {
  // above the app's bottom bar (the button used to sit under it), and the page behind does not scroll
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  return createPortal(
    <div className="fixed inset-0 z-[2000] bg-black/50 flex items-end sm:items-center justify-center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col">
        <div className="px-5 pt-4 pb-3 border-b border-gray-100 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-gray-900">{title}</h3>
            {subtitle && <p className="text-[11px] text-gray-500 mt-0.5">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full bg-gray-100 text-gray-500"><FiX /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {error && <p className="mx-5 mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</p>}
        {footer && <div className="px-5 py-3 border-t border-gray-100" style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}>{footer}</div>}
      </div>
    </div>,
    document.body
  );
};

const Field = ({ label, children }) => (
  <label className="block">
    <span className="block text-[11px] font-bold text-gray-500 mb-1">{label}</span>
    {children}
  </label>
);
const INPUT = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-semibold text-gray-900 focus:outline-none focus:border-[#B33A35] focus:ring-1 focus:ring-[#B33A35]/20';

// ─── Add painter ──────────────────────────────────────────────────────────────
const AddPainterSheet = ({ jobId, onClose, onSaved }) => {
  const [f, setF] = useState({ name: '', phone: '', aadhaarNumber: '' });
  const [photo, setPhoto] = useState(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [bad, setBad] = useState(''); // the field that needs attention
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : ''), [photo]);
  const fail = (field, msg) => { setBad(field); setErr(msg); };

  const save = async () => {
    const aadhaar = f.aadhaarNumber.replace(/\D/g, '');
    setErr(''); setBad('');
    if (!f.name.trim()) return fail('name', 'Enter the painter\'s name.');
    if (!/^[6-9]\d{9}$/.test(f.phone.replace(/\D/g, '').slice(-10))) return fail('phone', 'Enter a valid 10-digit mobile number.');
    if (aadhaar.length !== 12) return fail('aadhaar', 'Enter the 12-digit Aadhaar number.');
    if (!photo) return fail('photo', 'Add a photo of the Aadhaar card.');
    const form = new FormData();
    form.append('name', f.name.trim());
    form.append('phone', f.phone);
    form.append('aadhaarNumber', aadhaar);
    form.append('aadhaarPhoto', photo);
    try {
      setSaving(true);
      const res = await addPainter(jobId, form);
      if (res.success) { toast.success(res.message || 'Painter added'); onSaved(res.data); }
    } catch (e) {
      setErr(e?.response?.status === 413 ? 'The photo is too big. Take it again or pick a smaller one.' : (e?.response?.data?.message || 'Could not add the painter. Check your internet and try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title="Add painter" subtitle="Admin sees who is going to the customer's home." onClose={onClose} error={err}
      footer={<button type="button" onClick={save} disabled={saving} className="w-full py-3 rounded-xl text-white text-sm font-bold disabled:opacity-50" style={{ background: RED }}>{saving ? 'Saving…' : 'Add painter'}</button>}>
      <div className="space-y-3">
        <Field label="Full name *"><input className={`${INPUT} ${bad === 'name' ? '!border-red-400' : ''}`} value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="As on Aadhaar" /></Field>
        <Field label="Mobile number *"><input className={`${INPUT} ${bad === 'phone' ? '!border-red-400' : ''}`} value={f.phone} inputMode="numeric" maxLength={14} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="10-digit mobile" /></Field>
        <Field label="Aadhaar number *">
          <input className={`${INPUT} ${bad === 'aadhaar' ? '!border-red-400' : ''}`} value={f.aadhaarNumber} inputMode="numeric" maxLength={14}
            onChange={(e) => setF({ ...f, aadhaarNumber: e.target.value.replace(/\D/g, '').slice(0, 12).replace(/(\d{4})(?=\d)/g, '$1 ') })} placeholder="1234 5678 9012" />
        </Field>
        <div>
          <span className="block text-[11px] font-bold text-gray-500 mb-1">Aadhaar card photo *</span>
          <label className={`flex items-center gap-3 border-2 border-dashed rounded-xl p-3 cursor-pointer hover:border-[#B33A35] ${bad === 'photo' ? 'border-red-400' : 'border-gray-200'}`}>
            {preview ? <img src={preview} alt="Aadhaar" className="w-20 h-14 object-cover rounded-lg" /> : <span className="w-20 h-14 rounded-lg bg-gray-50 flex items-center justify-center text-gray-400"><FiCamera /></span>}
            <span className="text-xs font-semibold text-gray-600">{photo ? 'Change photo' : 'Take / choose photo'}</span>
            <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; setErr(''); setBad(''); setPhoto(await compressImage(file)); }} />
          </label>
        </div>
        <p className="text-[10px] text-gray-400 flex items-center gap-1"><FiLock className="w-3 h-3" /> The Aadhaar number is shown masked and never to the customer.</p>
      </div>
    </Sheet>
  );
};

// ─── Today's work done ─────────────────────────────────────────────────────────
const WorkReportSheet = ({ job, visit, tasks, onClose, onSaved }) => {
  const prev = visit.status === 'done' ? visit.report || {} : {};
  const [picked, setPicked] = useState(prev.tasks || []);
  const [areas, setAreas] = useState(() => new Set((prev.areas || []).map((a) => `${a.room}|${a.wall || ''}`)));
  const [progress, setProgress] = useState(prev.progressPercent ?? job.progress?.percent ?? 0);
  const [present, setPresent] = useState(prev.paintersPresent || job.painters?.length || job.paintersPlanned || 1);
  const [note, setNote] = useState(prev.note || '');
  const [photos, setPhotos] = useState([]);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [err, setErr] = useState('');
  const previews = useMemo(() => photos.map((p) => URL.createObjectURL(p)), [photos]);

  const toggleTask = (t) => setPicked((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]));
  const toggleArea = (key) => setAreas((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const toggleRoom = (room, walls) => setAreas((s) => {
    const n = new Set(s);
    const keys = walls.length ? walls.map((w) => `${room}|${w}`) : [`${room}|`];
    const all = keys.every((k) => n.has(k));
    keys.forEach((k) => (all ? n.delete(k) : n.add(k)));
    return n;
  });

  const save = async () => {
    setErr('');
    if (!picked.length) return setErr('Tick the work done today.');
    if (!areas.size) return setErr('Tick the rooms / walls worked on.');
    if (!photos.length && !(prev.photos || []).length) return setErr('Add at least one photo of today\'s work.');
    const form = new FormData();
    form.append('tasks', JSON.stringify(picked));
    form.append('areas', JSON.stringify([...areas].map((k) => { const [room, wall] = k.split('|'); return { room, wall }; })));
    form.append('progressPercent', String(progress));
    form.append('paintersPresent', String(present));
    form.append('note', note.trim());
    photos.forEach((p) => form.append('photos', p));
    try {
      setSaving(true);
      if (job.locationCheck) {
        // where the report is sent from is compared with the confirmed site
        setLocating(true);
        try {
          const fix = await getSiteFix();
          form.append('geoLat', String(fix.lat));
          form.append('geoLng', String(fix.lng));
          if (fix.accuracy !== null) form.append('geoAccuracy', String(fix.accuracy));
        } catch (locationError) {
          // a day already accepted keeps its location, so editing it needs none
          const needed = visit.status !== 'done' || prev.locationFlag;
          if (needed && !window.confirm(`${locationError.message}\n\nSend the report without your location? Admin will have to check it, and your advance stays on hold until then.`)) return;
        } finally {
          setLocating(false);
        }
      }
      const res = await reportWork(job._id, visit._id, form);
      if (res.success) {
        if (res.locationFlag) toast(res.message, { icon: '⚠️', duration: 7000 });
        else toast.success('Today\'s work saved');
        onSaved(res.data);
      }
    } catch (e) {
      setErr(e?.response?.status === 413 ? 'The photos are too big. Use fewer or smaller photos.' : (e?.response?.data?.message || 'Could not save the work. Check your internet and try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title="Today's work done" subtitle={`${day(visit.date, true)} · ${job.jobNumber}`} onClose={onClose} error={err}
      footer={<button type="button" onClick={save} disabled={saving} className="w-full py-3 rounded-xl text-white text-sm font-bold disabled:opacity-50 flex items-center justify-center gap-2" style={{ background: RED }}>{saving ? <><FiLoader className="animate-spin" /> {locating ? 'Getting your location…' : 'Uploading…'}</> : 'Save today\'s work'}</button>}>
      <div className="space-y-5">
        {job.locationCheck && <p className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs font-semibold text-sky-800"><FiMapPin className="mt-0.5 shrink-0" /> Send this from the customer&apos;s home. Your location is checked when you save.</p>}
        <section>
          <p className="text-xs font-bold text-gray-900 mb-2">What was done today? *</p>
          <div className="flex flex-wrap gap-2">
            {tasks.map((t) => {
              const on = picked.includes(t);
              return (
                <button key={t} type="button" onClick={() => toggleTask(t)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border flex items-center gap-1 ${on ? 'text-white border-transparent' : 'bg-white text-gray-600 border-gray-200'}`}
                  style={on ? { background: RED } : undefined}>
                  {on && <FiCheck className="w-3 h-3" />}{t}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <p className="text-xs font-bold text-gray-900 mb-2">Where? (from the quotation) *</p>
          <div className="space-y-2">
            {(job.workAreas || []).map((r) => {
              const keys = r.walls.length ? r.walls.map((w) => `${r.room}|${w}`) : [`${r.room}|`];
              const all = keys.every((k) => areas.has(k));
              return (
                <div key={r.room} className="rounded-xl border border-gray-100 bg-gray-50/60 p-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={all} onChange={() => toggleRoom(r.room, r.walls)} className="w-4 h-4 accent-[#B33A35]" />
                    <span className="text-xs font-bold text-gray-900">{r.room}</span>
                    {r.area > 0 && <span className="text-[10px] text-gray-400">{r.area} sq ft</span>}
                  </label>
                  {r.walls.length > 0 && (
                    <div className="mt-2 ml-6 flex flex-wrap gap-1.5">
                      {r.walls.map((w) => {
                        const k = `${r.room}|${w}`;
                        const on = areas.has(k);
                        return (
                          <button key={k} type="button" onClick={() => toggleArea(k)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${on ? 'bg-[#FBEEED] border-[#B33A35] text-[#B33A35]' : 'bg-white border-gray-200 text-gray-500'}`}>
                            {on && '✓ '}{w}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {!(job.workAreas || []).length && <p className="text-xs text-gray-400">No rooms on the quotation.</p>}
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3">
          <Field label={`Overall job done: ${progress}%`}>
            <input type="range" min="0" max="100" step="5" value={progress} onChange={(e) => setProgress(Number(e.target.value))} className="w-full accent-[#B33A35] mt-2" />
          </Field>
          <Field label="Painters present today">
            <input type="number" min="0" max="100" className={INPUT} value={present} onChange={(e) => setPresent(Math.max(0, Number(e.target.value) || 0))} />
          </Field>
        </section>

        <Field label="Note (optional)">
          <textarea rows={2} maxLength={1000} className={`${INPUT} resize-none`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Second putty coat done in bedroom, primer tomorrow" />
        </Field>

        <section>
          <p className="text-xs font-bold text-gray-900 mb-2">Photos * <span className="font-medium text-gray-400">(up to 10)</span></p>
          <div className="flex flex-wrap gap-2">
            {(prev.photos || []).map((src) => <img key={src} src={src} alt="Earlier" className="w-16 h-16 rounded-lg object-cover border border-gray-200 opacity-70" />)}
            {previews.map((src, i) => (
              <div key={src} className="relative">
                <img src={src} alt="New" className="w-16 h-16 rounded-lg object-cover border border-gray-200" />
                <button type="button" onClick={() => setPhotos((l) => l.filter((_, j) => j !== i))} className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center"><FiX className="w-3 h-3" /></button>
              </div>
            ))}
            {photos.length < 10 && (
              <label className="w-16 h-16 rounded-lg border-2 border-dashed border-gray-300 flex flex-col items-center justify-center text-gray-400 cursor-pointer hover:border-[#B33A35]">
                <FiCamera />
                <span className="text-[9px] font-bold">Add</span>
                <input type="file" accept="image/*" multiple className="hidden" onChange={async (e) => { const files = Array.from(e.target.files || []); e.target.value = ''; setErr(''); const small = await Promise.all(files.map((f) => compressImage(f))); setPhotos((l) => [...l, ...small].slice(0, 10)); }} />
              </label>
            )}
          </div>
        </section>
      </div>
    </Sheet>
  );
};

// ─── Job detail ───────────────────────────────────────────────────────────────
const JobDetail = ({ id, onBack }) => {
  const [job, setJob] = useState(null);
  const [today, setToday] = useState('');
  const [tasks, setTasks] = useState([]);
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState(''); // red toasts are switched off in this app, so a refused action is written on the page
  const [sheet, setSheet] = useState(null); // 'painter' | { visit }
  const [otp, setOtp] = useState('');
  const [zoom, setZoom] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await getPaintingJob(id);
      if (res.success) { setJob(res.data); setToday(res.today); setTasks(res.tasks || []); }
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not load the job');
      onBack();
    }
  }, [id, onBack]);
  useEffect(() => { load(); }, [load]);

  const run = async (key, fn, after) => {
    try {
      setBusy(key);
      setActionError('');
      const res = await fn();
      if (res.success) { toast.success(res.message || 'Done'); if (after) after(res); else await load(); }
      else setActionError(res.message || 'Could not do that.');
    } catch (e) {
      setActionError(e?.response?.data?.message || 'Something went wrong. Check your internet and try again.');
    } finally {
      setBusy('');
    }
  };

  if (!job) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-50"><FiLoader className="w-7 h-7 animate-spin" style={{ color: RED }} /></div>;
  }

  const offer = job.status === 'OFFERED';
  const running = ['SCHEDULED', 'IN_PROGRESS'].includes(job.status);
  const visits = job.visits || [];
  const todayVisit = visits.find((v) => v.dayKey === today);
  const missed = visits.filter((v) => v.dayKey < today && v.status !== 'done');
  const address = job.address?.fullAddress || [job.address?.street, job.address?.city].filter(Boolean).join(', ');

  return (
    <div className="min-h-screen bg-gray-50 pb-40">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-30">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <button type="button" onClick={onBack} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-600"><FiArrowLeft /></button>
          <div className="min-w-0 flex-1">
            <h1 className="text-base font-bold text-gray-900 leading-tight">Painting job</h1>
            <p className="text-[11px] text-gray-400">{job.jobNumber} · {job.propertyType}</p>
          </div>
          <Badge status={job.status} />
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-4">
        {/* customer */}
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-bold text-gray-900"><FiHome style={{ color: RED }} /> {job.customerName || 'Customer'}</div>
          {job.customerPhone && <a href={`tel:${job.customerPhone}`} className="flex items-center gap-2 text-xs text-gray-600"><FiPhone className="text-gray-400" /> {job.customerPhone}</a>}
          {address && <div className="flex items-start gap-2 text-xs text-gray-500"><FiMapPin className="text-gray-400 mt-0.5 shrink-0" /> <span>{address}</span></div>}
          {job.customerNote && <p className="text-[11px] text-gray-600 bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-1.5 mt-1">Customer: “{job.customerNote}”</p>}
        </section>

        {/* plan */}
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[['Days', visits.length], ['Painters', job.paintersPlanned || '—'], ['Done', `${job.progress?.percent || 0}%`]].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-gray-50 py-2.5">
                <p className="text-lg font-bold text-gray-900">{v}</p>
                <p className="text-[10px] font-bold text-gray-400 uppercase">{k}</p>
              </div>
            ))}
          </div>
          {job.progress?.percent > 0 && <div className="mt-3 h-1.5 rounded-full bg-gray-100 overflow-hidden"><div className="h-full" style={{ width: `${job.progress.percent}%`, background: RED }} /></div>}
        </section>

        {offer && (
          <section className="rounded-2xl border-2 p-4 space-y-3" style={{ borderColor: RED, background: '#FBEEED' }}>
            <p className="text-sm font-bold text-gray-900">New painting job for you</p>
            <p className="text-xs text-gray-700">{visits.length} day(s) from <b>{day(job.startDate, true)}</b> with {job.paintersPlanned} painter(s). Accept it to see the customer's number.</p>
            <div className="flex gap-2">
              <button type="button" disabled={!!busy} onClick={() => run('decline', () => declinePaintingJob(job._id), onBack)} className="flex-1 py-2.5 rounded-xl border border-gray-300 bg-white text-gray-700 text-sm font-bold disabled:opacity-50">Decline</button>
              <button type="button" disabled={!!busy} onClick={() => run('accept', () => acceptPaintingJob(job._id))} className="flex-[2] py-2.5 rounded-xl text-white text-sm font-bold disabled:opacity-50" style={{ background: RED }}>{busy === 'accept' ? 'Accepting…' : 'Accept job'}</button>
            </div>
          </section>
        )}

        {/* today */}
        {running && todayVisit && (
          <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <p className="text-[11px] font-bold text-gray-400 uppercase">Today · {day(todayVisit.date, true)}</p>
            {todayVisit.status === 'done' ? (
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-emerald-700 flex items-center gap-1.5"><FiCheckCircle /> Today's work saved</span>
                <button type="button" onClick={() => setSheet({ visit: todayVisit })} className="text-xs font-bold" style={{ color: RED }}>Edit</button>
              </div>
            ) : (
              <button type="button" onClick={() => setSheet({ visit: todayVisit })} disabled={!job.painters?.length}
                className="mt-2 w-full py-3.5 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-40" style={{ background: RED }}>
                <FiCheckCircle /> Today's Work Done
              </button>
            )}
            {!job.painters?.length && <p className="mt-2 text-[11px] text-amber-700">Add your painters below first.</p>}
          </section>
        )}
        {running && missed.length > 0 && (
          <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">{missed.length} earlier day(s) not reported — tap a day below to add its work.</p>
        )}

        {/* painters */}
        {!offer && (
          <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-bold text-gray-900 flex items-center gap-1.5"><FiUsers /> Painters ({(job.painters || []).length}{job.paintersPlanned ? `/${job.paintersPlanned}` : ''})</h2>
              {running && <button type="button" onClick={() => setSheet('painter')} className="text-xs font-bold flex items-center gap-1" style={{ color: RED }}><FiPlus /> Add painter</button>}
            </div>
            {(job.painters || []).length === 0 ? (
              <p className="text-xs text-gray-400">Add every painter going to the customer's home — name, mobile and Aadhaar.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {job.painters.map((p) => (
                  <li key={p._id} className="py-2.5 flex items-center gap-3">
                    {p.aadhaarPhoto
                      ? <button type="button" onClick={() => setZoom(p.aadhaarPhoto)}><img src={p.aadhaarPhoto} alt="Aadhaar" className="w-11 h-8 rounded object-cover border border-gray-200" /></button>
                      : <span className="w-11 h-8 rounded bg-gray-100" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-gray-900 truncate">{p.name}</p>
                      <p className="text-[11px] text-gray-500">{p.phone} · Aadhaar {p.aadhaarMasked}</p>
                    </div>
                    {running && (
                      <button type="button" onClick={() => run(`rm${p._id}`, () => removePainter(job._id, p._id))} className="p-2 text-gray-300 hover:text-red-500"><FiTrash2 className="w-4 h-4" /></button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* schedule */}
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
          <h2 className="text-sm font-bold text-gray-900 flex items-center gap-1.5 mb-2"><FiCalendar /> Visit days</h2>
          <ul className="space-y-2">
            {visits.map((v) => {
              const isToday = v.dayKey === today;
              const canReport = running && v.dayKey <= today && job.painters?.length;
              return (
                <li key={v._id} className={`rounded-xl border p-3 ${isToday ? 'border-[#B33A35] bg-[#FBEEED]/40' : 'border-gray-100'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-gray-900">{day(v.date)}{isToday && <span className="ml-1.5 text-[10px] font-bold" style={{ color: RED }}>TODAY</span>}</span>
                    {v.status === 'done'
                      ? <span className="text-[10px] font-bold text-emerald-700 flex items-center gap-1"><FiCheck /> Done</span>
                      : v.dayKey < today ? <span className="text-[10px] font-bold text-amber-600">Not reported</span>
                        : <span className="text-[10px] font-bold text-gray-400 flex items-center gap-1"><FiClock /> Planned</span>}
                  </div>
                  {v.status === 'done' && (
                    <div className="mt-1.5 space-y-1">
                      <p className="text-[11px] text-gray-700">{(v.report?.tasks || []).join(' · ')}</p>
                      {v.report?.locationFlag && <p className="flex items-center gap-1 text-[11px] font-bold text-amber-700"><FiMapPin /> Location not matched — admin is checking</p>}
                      <p className="text-[11px] text-gray-500">{(v.report?.areas || []).map((a) => (a.wall ? `${a.room} – ${a.wall}` : a.room)).join(', ')}</p>
                      {(v.report?.photos || []).length > 0 && (
                        <div className="flex gap-1.5 overflow-x-auto pt-0.5">
                          {v.report.photos.map((src) => <button key={src} type="button" onClick={() => setZoom(src)}><img src={src} alt="" className="w-12 h-12 rounded-lg object-cover border border-gray-200" /></button>)}
                        </div>
                      )}
                    </div>
                  )}
                  {canReport && !isToday && (
                    <button type="button" onClick={() => setSheet({ visit: v })} className="mt-2 text-[11px] font-bold" style={{ color: RED }}>{v.status === 'done' ? 'Edit work' : 'Add work for this day'}</button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {actionError && <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-semibold text-red-700">{actionError}</p>}

        {/* the list to give the shop, and the money for it */}
        {job.status !== 'OFFERED' && (job.materialAmount > 0 || job.quotationId?.materialList?.rows?.length > 0) && (
          <section className="space-y-2">
            {job.materialAmount > 0 && (
              <div className="bg-sky-50 border border-sky-200 rounded-2xl p-4">
                <p className="flex justify-between text-sm font-bold text-sky-900"><span>Material money for the shop</span><span>{money(job.materialAmount)}</span></p>
                {job.materialGiven > 0 && <p className="mt-1 flex justify-between text-xs font-semibold text-sky-900"><span>Already added to your wallet</span><span>{money(job.materialGiven)}</span></p>}
                <p className="mt-1 text-[11px] text-sky-800">This is not your earning; give it to the shop with the material list. {job.materialGiven >= job.materialAmount ? 'It is already in your wallet.' : job.materialGiven > 0 ? 'The rest comes with your payout.' : 'It comes with your payout, or earlier once the customer pays the advance if admin has set that.'} Door &amp; window paint and crack seal are not part of this amount: admin handles those.</p>
              </div>
            )}
            <MaterialList materialList={job.quotationId?.materialList} fileName={`material-list-${job.jobNumber}`} meta={{ customer: job.customerName }} />
          </section>
        )}

        {job.advanceHeld && !job.payout?.settled && job.status !== 'CANCELLED' && (
          <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
            A work report was not sent from the customer&apos;s home. Admin is checking it{job.vendorAdvancePercent > 0 && !(job.advanceGiven > 0) ? ', and your advance is on hold until then' : ''}. If you are at the site now, open that day and save it again.
          </p>
        )}

        {!job.advanceHeld && !['OFFERED', 'CANCELLED'].includes(job.status) && !job.payout?.settled && (job.advanceGiven > 0 || (job.status === 'SCHEDULED' && job.vendorAdvancePercent > 0)) && (
          <p className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
            {job.advanceGiven > 0
              ? `Advance ${money(job.advanceGiven)} is in your wallet. The rest of your earning comes after the work is complete.`
              : `${job.vendorAdvancePercent}% of your earning is added as an advance after your first day's work report, once the customer's advance has reached admin.`}
          </p>
        )}

        {/* completion */}
        {job.status === 'IN_PROGRESS' && (() => {
          const left = (job.visits || []).filter((v) => v.status !== 'done').length;
          return (
            <div className="space-y-1.5">
              <button type="button" disabled={!!busy || left > 0} onClick={() => run('complete', () => requestCompletion(job._id))}
                className="w-full py-3 rounded-xl border-2 text-sm font-bold disabled:opacity-40" style={{ borderColor: '#059669', color: '#059669' }}>
                {busy === 'complete' ? 'Please wait…' : 'Whole work complete'}
              </button>
              <p className="text-[11px] text-center text-gray-500">
                {left > 0 ? `${left} visit day${left === 1 ? '' : 's'} still to be done. After the last visit you can mark the work complete, and your payout is added once the customer has paid.` : 'All visits are done. Mark the work complete to get your payout.'}
              </p>
            </div>
          );
        })()}
        {job.status === 'COMPLETION_PENDING' && (
          <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
            <p className="text-sm font-bold text-gray-900">Customer's completion code</p>
            <p className="text-xs text-gray-500">The customer sees a 4-digit code in their app. Enter it once they have checked the work.</p>
            <div className="flex gap-2">
              <input className={`${INPUT} text-center tracking-[0.5em] text-lg`} inputMode="numeric" maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} placeholder="••••" />
              <button type="button" disabled={otp.length !== 4 || !!busy} onClick={() => run('verify', () => verifyCompletion(job._id, otp))} className="px-5 rounded-xl text-white text-sm font-bold disabled:opacity-40" style={{ background: '#059669' }}>Confirm</button>
            </div>
            <button type="button" disabled={!!busy} onClick={() => run('resend', () => requestCompletion(job._id))} className="text-[11px] font-bold text-gray-500 underline">Send a new code</button>
          </section>
        )}
        {job.status === 'COMPLETED' && (
          <section className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2">
            <p className="text-sm font-bold text-emerald-800 flex items-center gap-1.5"><FiCheckCircle /> Job completed</p>
            {job.balance?.status === 'pending' ? (
              <>
                <p className="text-xs text-emerald-800">Balance <b>{money(job.balance.amount)}</b> — the customer can pay in the app, or collect it in cash.</p>
                <button type="button" disabled={!!busy} onClick={() => run('cash', () => collectBalanceCash(job._id))} className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold disabled:opacity-50">Collected {money(job.balance.amount)} in cash</button>
              </>
            ) : (
              <p className="text-xs text-emerald-800">Payment received{job.balance?.method ? ` (${job.balance.method})` : ''}.</p>
            )}
            {job.payout?.settled ? (
              <div className="rounded-xl bg-white border border-emerald-200 p-3 text-xs text-gray-700 space-y-1">
                <p className="text-sm font-bold text-emerald-800">Your payout</p>
                {job.payout.vendorLabourPercent != null && (
                  <>
                    <p className="flex justify-between"><span>Your share ({job.payout.vendorLabourPercent}% of labour {money(job.payout.labour)})</span><b>{money(job.payout.vendorShare)}</b></p>
                    {[
                      ['SGST + CGST', (job.payout.vendorSgst || 0) + (job.payout.vendorCgst || 0)],
                      ['Platform commission', job.payout.vendorPlatformCommission],
                      ['Level commission', job.payout.vendorLevelCommission],
                      ['TDS', job.payout.vendorTds]
                    ].filter(([, amount]) => amount > 0).map(([label, amount]) => (
                      <p key={label} className="flex justify-between text-gray-500"><span>{label}</span><span>− {money(amount)}</span></p>
                    ))}
                  </>
                )}
                <p className="flex justify-between font-bold"><span>Your earning</span><span>{money(job.payout.vendorNet)}</span></p>
                {job.payout.earningEarly > 0 && <p className="flex justify-between text-gray-500"><span>Of it, already given as advance</span><span>{money(job.payout.earningEarly)}</span></p>}
                {job.payout.materialAmount > 0 && <p className="flex justify-between text-sky-800"><span>Material money (pay the shop)</span><span>{money(job.payout.materialAmount)}</span></p>}
                {job.payout.creditedToWallet > 0 && <p className="flex justify-between text-emerald-700"><span>Added to your wallet</span><b>{money(job.payout.creditedToWallet)}</b></p>}
                {job.payout.cashKept > 0 && <p className="flex justify-between"><span>Collected in cash (kept by you)</span><b>{money(job.payout.cashKept)}</b></p>}
                {job.payout.adminDue > 0 && <p className="flex justify-between text-amber-700"><span>Cash to deposit with admin</span><b>{money(job.payout.adminDue)}</b></p>}
              </div>
            ) : (
              <p className="text-[11px] text-emerald-700">Your payout is added as soon as the customer has paid the full amount.</p>
            )}
          </section>
        )}
      </main>

      {/* the saved copy has no populated quotation: keep the one on screen (it carries the material list) */}
      {sheet === 'painter' && <AddPainterSheet jobId={job._id} onClose={() => setSheet(null)} onSaved={(data) => { setSheet(null); setJob({ ...job, ...data, workAreas: job.workAreas, quotationId: job.quotationId, materialAmount: job.materialAmount }); }} />}
      {sheet?.visit && <WorkReportSheet job={job} visit={sheet.visit} tasks={tasks} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load(); }} />}
      {zoom && <div className="fixed inset-0 z-[90] bg-black/85 flex items-center justify-center p-4" onClick={() => setZoom('')}><img src={zoom} alt="" className="max-w-full max-h-full rounded-lg" /></div>}
      <BottomNav />
    </div>
  );
};

// ─── List ─────────────────────────────────────────────────────────────────────
const TABS = [
  { id: 'offers', label: 'Offers', match: (j) => j.status === 'OFFERED' },
  { id: 'active', label: 'Active', match: (j) => ['SCHEDULED', 'IN_PROGRESS', 'COMPLETION_PENDING'].includes(j.status) },
  { id: 'done', label: 'Completed', match: (j) => j.status === 'COMPLETED' }
];

const PaintingJobs = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const openId = params.get('id');
  const [jobs, setJobs] = useState([]);
  const [today, setToday] = useState('');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('active');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await listPaintingJobs();
      if (res.success) {
        setJobs(res.data || []);
        setToday(res.today);
        if ((res.data || []).some((j) => j.status === 'OFFERED') && !(res.data || []).some((j) => ['SCHEDULED', 'IN_PROGRESS', 'COMPLETION_PENDING'].includes(j.status))) setTab('offers');
      }
    } catch {
      toast.error('Could not load painting jobs');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { if (!openId) load(); }, [openId, load]);

  const back = useCallback(() => setParams({}), [setParams]);
  if (openId) return <JobDetail id={openId} onBack={back} />;

  const shown = jobs.filter(TABS.find((t) => t.id === tab).match);

  return (
    <div className="min-h-screen bg-gray-50 pb-28">
      <header className="bg-white border-b border-gray-100 sticky top-0 z-30">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <button type="button" onClick={() => navigate(-1)} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-600"><FiArrowLeft /></button>
          <h1 className="text-base font-bold text-gray-900">Painting Jobs</h1>
        </div>
        <div className="max-w-2xl mx-auto px-4 pb-3 flex gap-2">
          {TABS.map((t) => {
            const n = jobs.filter(t.match).length;
            const on = tab === t.id;
            return (
              <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`px-3.5 py-1.5 rounded-full text-xs font-bold border ${on ? 'text-white border-transparent' : 'bg-white text-gray-600 border-gray-200'}`} style={on ? { background: RED } : undefined}>
                {t.label}{n ? ` (${n})` : ''}
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-3">
        {loading ? (
          <div className="py-16 flex justify-center"><FiLoader className="w-6 h-6 animate-spin" style={{ color: RED }} /></div>
        ) : shown.length === 0 ? (
          <div className="py-16 text-center">
            <FiImage className="w-8 h-8 mx-auto text-gray-300" />
            <p className="mt-2 text-sm font-semibold text-gray-500">{tab === 'offers' ? 'No new painting offers.' : tab === 'active' ? 'No running painting job.' : 'No completed job yet.'}</p>
          </div>
        ) : shown.map((j) => {
          const todayVisit = (j.visits || []).find((v) => v.dayKey === today);
          return (
            <button key={j._id} type="button" onClick={() => setParams({ id: j._id })} className="w-full text-left bg-white rounded-2xl border border-gray-100 shadow-sm p-4 active:scale-[0.99] transition">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-gray-900 truncate">{j.customerName || 'Customer'} · {j.propertyType}</p>
                  <p className="text-[11px] text-gray-500 truncate">{j.address?.city || j.address?.fullAddress || ''} · {j.jobNumber}</p>
                </div>
                <Badge status={j.status} />
              </div>
              <div className="mt-3 flex items-center justify-between text-[11px] text-gray-600">
                <span className="flex items-center gap-1"><FiCalendar className="w-3 h-3" /> {(j.visits || []).length} day(s) from {day(j.startDate)}</span>
                <span className="flex items-center gap-1"><FiUsers className="w-3 h-3" /> {j.paintersPlanned || '—'}</span>
                <FiChevronRight className="text-gray-300" />
              </div>
              {todayVisit && todayVisit.status !== 'done' && ['SCHEDULED', 'IN_PROGRESS'].includes(j.status) && (
                <p className="mt-2 text-[11px] font-bold rounded-lg px-2.5 py-1.5" style={{ background: '#FBEEED', color: RED }}>Work today — tap to add today's work</p>
              )}
            </button>
          );
        })}
      </main>
      <BottomNav />
    </div>
  );
};

export default PaintingJobs;

import React, { useEffect, useMemo, useState } from 'react';
import { FiX, FiPhone, FiMapPin, FiTool, FiInfo, FiStar, FiMessageSquare, FiCheckSquare, FiClock, FiSave, FiChevronDown, FiCornerUpLeft, FiLoader, FiRotateCcw } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import adminCrmService from '../../../../services/adminCrmService';

/**
 * Customer Follow-up (opened from Today's Calls): who the customer is, what they last bought, what was
 * said before, and a form to write down this call and when to ring them next.
 * Saves through the same endpoint as the old "Call details" form (adminCrmService.update).
 */

const OUTCOMES = [
  { value: 'connected', label: 'Call connected' },
  { value: 'not_answered', label: 'Call not answered' },
  { value: 'busy', label: 'Busy' },
  { value: 'switched_off', label: 'Switched off' },
  { value: 'interested', label: 'Interested' },
  { value: 'not_interested', label: 'Not interested' },
  { value: 'follow_up', label: 'Follow-up required' },
  { value: 'wrong_number', label: 'Wrong number' }
];
// outcomes that need the next call date
const NEEDS_DATE = new Set(['follow_up', 'interested', 'busy', 'not_answered']);

const SECTION = 'rounded-xl border border-gray-200 bg-white p-4';
const HEAD = 'flex items-center gap-2 text-sm font-bold text-gray-900';
const FIELD = 'w-full px-3 py-2.5 bg-white border border-gray-200 rounded-lg text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500';
const SMALL = 'block text-[11px] font-bold text-gray-700 mb-1';

const pad = (n) => String(n).padStart(2, '0');
const fmtDay = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const fmtDateTime = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const initialOf = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();

const CustomerFollowUpModal = ({ person, zoneNames = [], labels, callStartedAt = null, onClose, onSaved }) => {
  const [services, setServices] = useState([]);
  const [loadingServices, setLoadingServices] = useState(true);
  const [history, setHistory] = useState([]);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [lastBooking, setLastBooking] = useState(null);
  const [saving, setSaving] = useState(false);

  // starts empty every time: what was said before is in the history on this same window
  const [form, setForm] = useState({
    serviceRequirements: [],
    otherOn: false,
    otherService: '',
    note: '',
    nextAction: '',
    priority: '',
    callOutcome: '',
    followDate: '',
    followTime: '11:00'
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    let alive = true;
    adminCrmService.zoneServices('')
      .then((r) => alive && setServices(r.data || []))
      .catch(() => alive && setServices([]))
      .finally(() => alive && setLoadingServices(false));
    adminCrmService.history(person._id)
      .then((r) => alive && setHistory(r.data || []))
      .catch(() => {});
    adminCrmService.searchDetails(String(person.phone || '').replace(/\D/g, '').slice(-10))
      .then((r) => {
        const rec = (r.data || []).find((x) => x.type === 'user');
        if (alive && rec?.bookings?.length) setLastBooking(rec.bookings[0]);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [person._id, person.phone]);

  const noteOf = (row) => (row.changes || []).find((c) => c.field === 'crm.note' && c.to)?.to || '';
  const summary = useMemo(() => history.map(noteOf).find(Boolean) || '', [history]);
  const shownHistory = showAllHistory ? history : history.slice(0, 3);

  const toggleService = (id) => setForm((f) => ({
    ...f,
    serviceRequirements: f.serviceRequirements.includes(id) ? f.serviceRequirements.filter((x) => x !== id) : [...f.serviceRequirements, id]
  }));

  const customerId = `DM-${String(person.phone || '').replace(/\D/g, '').slice(-10).slice(1, 7)}`;
  const priorities = labels?.priorities || [];
  const zoneText = (zoneNames || []).join(', ');
  const phoneShown = String(person.phone || '');
  const bookingAmount = lastBooking ? (lastBooking.finalAmount ?? lastBooking.totalAmount) : null;

  const submit = async (e) => {
    e.preventDefault();
    if (!form.note.trim()) return toast.error('Write what was discussed on this call.');
    if (NEEDS_DATE.has(form.callOutcome) && !form.followDate) return toast.error('Choose the next call date for this outcome.');
    if (form.otherOn && !form.otherService.trim()) return toast.error('Enter the name of the other service, or untick Other.');

    let followUpDate = null;
    if (form.followDate) {
      const when = new Date(`${form.followDate}T${form.followTime || '11:00'}`);
      if (Number.isNaN(when.getTime())) return toast.error('The next call date is not valid.');
      followUpDate = when.toISOString();
    }
    try {
      setSaving(true);
      const res = await adminCrmService.update(person._id, {
        serviceRequirements: form.serviceRequirements,
        subServiceRequirements: [],
        otherService: form.otherOn ? form.otherService.trim() : '',
        note: form.note.trim(),
        nextAction: form.nextAction.trim(),
        callOutcome: form.callOutcome,
        priority: form.priority || null,
        followUpDate,
        // the call time is the moment the number was tapped (captured automatically)
        lastContactedAt: callStartedAt || new Date().toISOString()
      });
      if (res.success) { toast.success(res.message || 'Saved'); onSaved({ callDone: true }); }
    } catch (err) {
      toast.error(err.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-3 bg-black/50">
      <form onSubmit={submit} className="bg-white rounded-2xl w-full max-w-6xl my-4 shadow-2xl">
        {/* header */}
        <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4 border-b border-gray-100">
          <div>
            <p className="text-[11px] font-extrabold tracking-wider text-blue-700 uppercase">DoorMeets CRM · Customer Relationship</p>
            <h3 className="text-2xl font-extrabold text-gray-900 leading-tight">Customer Follow-up</h3>
            <p className="text-xs text-gray-500">Update the conversation, service interest and next action.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-green-200 bg-green-50 text-xs font-bold text-green-700">
              <span className="w-1.5 h-1.5 rounded-full bg-green-600" />{callStartedAt ? 'Call Initiated' : 'Follow-up'}
            </span>
            <div className="relative">
              <select value={form.priority} onChange={set('priority')} aria-label="Priority"
                className="appearance-none pl-3 pr-8 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-xs font-bold text-amber-800 focus:outline-none focus:ring-2 focus:ring-amber-400/30 cursor-pointer">
                <option value="">No Priority</option>
                {priorities.map((p) => <option key={p._id} value={String(p._id)}>{p.name} Priority</option>)}
              </select>
              <FiChevronDown className="w-3.5 h-3.5 text-amber-800 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50"><FiX className="w-4 h-4" /></button>
          </div>
        </div>

        <div className="p-5 space-y-4 bg-gray-50/50">
          {/* customer + last service */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={`${SECTION} flex items-center gap-4`}>
              <span className="w-14 h-14 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-2xl font-extrabold shrink-0">{initialOf(person.name)}</span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-extrabold text-gray-900">{person.name || '—'}</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-bold">Customer ID: {customerId}</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
                  <span className="inline-flex items-center gap-1.5"><FiPhone className="w-3.5 h-3.5" />{phoneShown}</span>
                  {zoneText && <span className="inline-flex items-center gap-1.5 border-l border-gray-200 pl-3"><FiMapPin className="w-3.5 h-3.5" />{zoneText}</span>}
                </div>
              </div>
            </div>
            <div className="rounded-xl bg-blue-50/70 border border-blue-100 p-4 flex items-center gap-3">
              <FiTool className="w-6 h-6 text-gray-400 shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold tracking-wider text-gray-500 uppercase">Last service details</p>
                {lastBooking ? (
                  <>
                    <p className="text-base font-extrabold text-gray-900 truncate">{lastBooking.serviceName || lastBooking.serviceCategory || 'Service'}</p>
                    <p className="text-xs text-gray-600">{fmtDay(lastBooking.scheduledDate || lastBooking.createdAt)}{bookingAmount ? ` • ₹${Number(bookingAmount).toLocaleString('en-IN')}` : ''}</p>
                  </>
                ) : <p className="text-sm text-gray-500">No previous service</p>}
              </div>
            </div>
          </div>

          {/* previous interaction summary */}
          {summary && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-gray-800">
              <p className="flex items-center gap-1.5 font-bold text-gray-900"><FiInfo className="w-3.5 h-3.5" />Previous Interaction Summary</p>
              <p className="text-xs text-gray-700 mt-0.5 whitespace-pre-wrap">{summary}</p>
            </div>
          )}

          {/* service interest + discussion */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className={SECTION}>
              <div className="flex items-center justify-between gap-2">
                <p className={HEAD}><FiStar className="w-3.5 h-3.5" />Customer Service Interest</p>
                <span className="text-[11px] text-gray-400">Select all services customer discussed</span>
              </div>
              {loadingServices ? (
                <p className="text-sm text-gray-400 py-4 inline-flex items-center gap-2"><FiLoader className="w-4 h-4 animate-spin" />Loading services…</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {services.map((s) => {
                    const id = String(s._id);
                    const on = form.serviceRequirements.includes(id);
                    return (
                      <label key={id} className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer ${on ? 'border-blue-400 bg-blue-50 text-blue-800' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}>
                        <input type="checkbox" className="w-3.5 h-3.5 accent-blue-600" checked={on} onChange={() => toggleService(id)} />{s.title}
                      </label>
                    );
                  })}
                  <label className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium cursor-pointer ${form.otherOn ? 'border-blue-400 bg-blue-50 text-blue-800' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'}`}>
                    <input type="checkbox" className="w-3.5 h-3.5 accent-blue-600" checked={form.otherOn} onChange={(e) => setForm((f) => ({ ...f, otherOn: e.target.checked }))} />Other
                    <input value={form.otherService} onChange={set('otherService')} maxLength={120} placeholder="Enter service name"
                      onFocus={() => setForm((f) => (f.otherOn ? f : { ...f, otherOn: true }))}
                      className="w-32 px-2 py-0.5 rounded-full border border-gray-200 bg-white text-xs text-gray-700 focus:outline-none focus:border-blue-500" />
                  </label>
                  {services.length === 0 && <span className="text-sm text-gray-400 italic">No active services.</span>}
                </div>
              )}
            </section>

            <div className="space-y-4">
              <section className={SECTION}>
                <p className={HEAD}><FiMessageSquare className="w-3.5 h-3.5" />Current Call Discussion <span className="text-red-500">*</span></p>
                <textarea rows={3} maxLength={500} value={form.note} onChange={set('note')}
                  placeholder="What did the customer say? Capture requirements, questions, price discussion…" className={`${FIELD} mt-2 resize-y`} />
                <p className="text-right text-[11px] text-gray-400">{form.note.length} / 500</p>
              </section>
              <section className={SECTION}>
                <p className={HEAD}><FiCheckSquare className="w-3.5 h-3.5" />Next Action Plan</p>
                <textarea rows={3} maxLength={500} value={form.nextAction} onChange={set('nextAction')}
                  placeholder="What should the agent do next? e.g. Share quotation and confirm preferred date." className={`${FIELD} mt-2 resize-y`} />
                <p className="text-right text-[11px] text-gray-400">{form.nextAction.length} / 500</p>
              </section>
            </div>
          </div>

          {/* history + schedule */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className={SECTION}>
              <div className="flex items-center justify-between gap-2">
                <p className={HEAD}><FiRotateCcw className="w-3.5 h-3.5" />Previous Conversation History <span className="text-[11px] font-medium text-gray-400">(Recent {Math.min(3, history.length)})</span></p>
                {history.length > 3 && (
                  <button type="button" onClick={() => setShowAllHistory((v) => !v)} className="text-[11px] font-bold text-blue-700 hover:underline">{showAllHistory ? 'Show less' : 'View All →'}</button>
                )}
              </div>
              <ul className="mt-3 space-y-2 max-h-40 overflow-y-auto">
                {shownHistory.length === 0 && <li className="text-sm text-gray-400 italic">No earlier conversations.</li>}
                {shownHistory.map((h) => {
                  const call = h.kind === 'call';
                  return (
                    <li key={h._id} className="flex items-center gap-3 rounded-lg border border-gray-100 px-3 py-2 text-xs">
                      <span className="w-1 h-1 rounded-full bg-blue-600 shrink-0" />
                      <span className="text-gray-600 whitespace-nowrap">{fmtDateTime(h.calledAt || h.at)}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${call ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'}`}>{call ? 'Call Connected' : 'Updated'}</span>
                      <span className="text-gray-700 truncate">{noteOf(h) || (h.changes || []).map((c) => c.label).join(', ') || '—'}</span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className={SECTION}>
              <div className="flex items-center justify-between gap-2">
                <p className={HEAD}><FiClock className="w-3.5 h-3.5" />Next Follow-up Schedule</p>
                <span className="text-[11px] text-gray-400">Set a reminder when another call is needed</span>
              </div>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <span className={SMALL}>Call outcome</span>
                  <select className={FIELD} value={form.callOutcome} onChange={set('callOutcome')}>
                    <option value="">Select call outcome</option>
                    {OUTCOMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div>
                  <span className={SMALL}>Next call date</span>
                  <input type="date" className={FIELD} value={form.followDate} onChange={set('followDate')} min={`${new Date().getFullYear()}-${pad(new Date().getMonth() + 1)}-${pad(new Date().getDate())}`} />
                </div>
                <div>
                  <span className={SMALL}>Preferred time</span>
                  <input type="time" className={FIELD} value={form.followTime} onChange={set('followTime')} />
                </div>
              </div>
              <p className="mt-2 text-[11px] text-gray-500">For outcomes like Follow-up required, Interested, Busy or Call not answered, choose the next call date.</p>
            </section>
          </div>
        </div>

        {/* footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-t border-gray-100">
          <button type="button" onClick={onClose} className="inline-flex items-center gap-2 px-4 py-2 border border-gray-200 text-gray-700 text-sm font-semibold rounded-lg hover:bg-gray-50">
            <FiCornerUpLeft className="w-3.5 h-3.5" />Cancel
          </button>
          <p className="text-[11px] text-gray-400">Call time and assigned agent are captured automatically</p>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1e2a5a] text-white text-sm font-bold rounded-lg hover:bg-[#162048] disabled:opacity-60">
            {saving ? <FiLoader className="w-4 h-4 animate-spin" /> : <FiSave className="w-4 h-4" />}Save Follow-up
          </button>
        </div>
      </form>
    </div>
  );
};

export default CustomerFollowUpModal;

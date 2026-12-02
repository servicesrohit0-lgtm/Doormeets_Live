import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import {
  FiSearch, FiRefreshCw, FiX, FiUser, FiPhone, FiMapPin, FiCalendar, FiUsers, FiCheckCircle, FiClock,
  FiSend, FiRadio, FiTrash2, FiPlus, FiLock, FiAlertCircle, FiActivity
} from 'react-icons/fi';
import * as svc from '../../../../services/paintingService';
import PaintingSplit, { SRow, SBlock } from '../../../../components/painting/PaintingSplit';
import SiteLocationCard from '../../../../components/painting/SiteLocationCard';

/**
 * Painting Jobs (admin): the painting WORK after the customer accepted a quotation.
 *
 *   customer accepts (+ start date) -> admin approves the quote (Quotations tab) and sets the advance
 *   -> customer pays -> admin assigns one vendor or broadcasts to the zone, with the visit days and
 *   number of painters -> the vendor accepts, adds painters (Aadhaar) and reports each day's work with
 *   photos -> the customer confirms completion with a code -> balance collected.
 */

const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const aadhaarSpaced = (n) => String(n || '').replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');
const day = (d, opts) => (d ? new Date(d).toLocaleDateString('en-IN', opts || { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const when = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const todayKey = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

const STATUS = {
  AWAITING_APPROVAL: { label: 'Review & set advance', cls: 'bg-amber-50 text-amber-700 border-amber-200', dot: '#d97706' },
  ADVANCE_PENDING: { label: 'Advance pending', cls: 'bg-orange-50 text-orange-700 border-orange-200', dot: '#ea580c' },
  READY_TO_ASSIGN: { label: 'Ready to assign', cls: 'bg-blue-50 text-blue-700 border-blue-200', dot: '#2563eb' },
  OFFERED: { label: 'Waiting for vendor', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200', dot: '#4f46e5' },
  SCHEDULED: { label: 'Scheduled', cls: 'bg-sky-50 text-sky-700 border-sky-200', dot: '#0284c7' },
  IN_PROGRESS: { label: 'In progress', cls: 'bg-violet-50 text-violet-700 border-violet-200', dot: '#7c3aed' },
  COMPLETION_PENDING: { label: 'Awaiting customer OK', cls: 'bg-purple-50 text-purple-700 border-purple-200', dot: '#9333ea' },
  COMPLETED: { label: 'Completed', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: '#059669' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-gray-100 text-gray-600 border-gray-200', dot: '#6b7280' }
};
const Badge = ({ status }) => {
  const s = STATUS[status] || STATUS.CANCELLED;
  return <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold whitespace-nowrap ${s.cls}`}><span className="w-1.5 h-1.5 rounded-full" style={{ background: s.dot }} />{s.label}</span>;
};

const Card = ({ title, icon: Icon, right, children }) => (
  <section className="bg-white rounded-xl border border-gray-200 p-4">
    <div className="flex items-center justify-between gap-2 mb-3">
      <h4 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">{Icon && <Icon className="w-4 h-4 text-gray-400" />}{title}</h4>
      {right}
    </div>
    {children}
  </section>
);
const INPUT = 'w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500';
const BTN = 'inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed';

/** Visit days the same way the server builds them: start + N days (optionally skipping Sundays), or picked dates. */
const previewDays = ({ planMode, startDate, numberOfVisits, skipSundays, picked }) => {
  if (planMode === 'pick') return [...new Set(picked)].sort();
  const out = [];
  if (!startDate || !(numberOfVisits > 0)) return out;
  let d = new Date(`${startDate}T12:00:00Z`);
  while (out.length < Math.min(120, numberOfVisits)) {
    const key = d.toISOString().slice(0, 10);
    if (!(skipSundays && d.getUTCDay() === 0)) out.push(key);
    d = new Date(d.getTime() + 86400000);
  }
  return out;
};



/**
 * Who got what on a painting job: what the customer paid and who is holding it, the GST in the
 * bill, the platform's commission (with its GST) and profit, the vendor's SGST / CGST and net
 * payout, and the cash that has to move between them.
 */
const LEDGER_LABEL = { payment: 'Customer paid (online)', earnings_credit: 'Vendor earning', material_money: 'Material money (for the shop)', cash_collection: 'Admin due from vendor (cash)' };

export const JobSettlement = ({ settlement: st, jobStatus, ledger = [] }) => {
  if (!st) return null;
  const owes = st.vendorOwesPlatform;
  const given = (st.materialGiven || 0) + (st.advanceGiven || 0); // already in the vendor's wallet
  return (
    <div className="space-y-3">
      {st.settled ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <p className="font-bold">Vendor payout settled{st.settled.at ? ` · ${new Date(st.settled.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}</p>
          <p className="mt-1">
            Vendor earning <b>{inr(st.vendor.netPayout)}</b> ({st.vendor.labourPercent}% of the labour {inr(st.vendor.labour)}, less tax and deductions).{st.material > 0 && <> Material money for the shop: <b>{inr(st.material)}</b>.</>}{' '}
            {st.settled.creditedToWallet > 0 && <>Added to the vendor wallet: <b>{inr(st.settled.creditedToWallet)}</b>. </>}
            {st.settled.cashKept > 0 && <>Kept in cash by the vendor: <b>{inr(st.settled.cashKept)}</b>. </>}
            {st.settled.adminDue > 0 && <>Due from the vendor to admin: <b>{inr(st.settled.adminDue)}</b> (added to the vendor's dues).</>}
          </p>
          <p className="mt-1 text-[11px] opacity-70">These figures are locked: changing a labour rate, the vendor %, or a tax or commission rate later does not change this job.</p>
        </div>
      ) : jobStatus === 'COMPLETED' ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">The work is complete. The vendor is paid as soon as the customer has paid everything (advance and balance).</div>
      ) : null}

      <SBlock title="Customer payment">
        <SRow label="Job total" hint={`incl. GST ${st.billGst.percentage}% = ${inr(st.billGst.amount)}`} value={inr(st.total)} strong />
        <SRow label="Advance" value={inr(st.customerPaid.advance)} />
        <SRow label="Balance" value={inr(st.customerPaid.balance)} />
        <SRow label="Total paid" value={inr(st.customerPaid.total)} strong />
        {st.customerPaid.pending > 0 && <SRow label="Still to pay" value={inr(st.customerPaid.pending)} tone="red" />}
        <SRow label="Held by admin" hint="paid in the app, or received by admin" value={inr(st.heldBy.platform)} />
        <SRow label="Held by vendor" hint="received by the vendor" value={inr(st.heldBy.vendor)} />
      </SBlock>

      {st.materialGiven > 0 && (
        jobStatus === 'CANCELLED'
          ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><b>{inr(st.materialGiven)}</b> material money was added to the vendor wallet before this job was cancelled. It is not taken back automatically: settle it with the vendor.</p>
          : <p className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">Material money given with the advance: <b>{inr(st.materialGiven)}</b> of {inr(st.material)} (in the vendor wallet).</p>
      )}

      {st.advanceGiven > 0 && <p className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">Vendor advance given: <b>{inr(st.advanceGiven)}</b> of the earning {inr(st.vendor.netPayout)} (in the vendor wallet).</p>}
      {st.advanceRecovered && <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">The job was cancelled, so the vendor advance was added to the vendor&apos;s dues.</p>}

      <PaintingSplit split={st} />
      {!st.settled && (
        <p className="text-[11px] text-gray-500">Worked out with the current vendor % (Painting Settings) and the current rates in Commission and Financial Info.{st.vendor.assumed ? ' No vendor yet, so an unregistered Level 3 vendor is assumed.' : ''}</p>
      )}

      {(st.heldBy.vendor > 0 || st.heldBy.platform > 0) && (
        <div className={`rounded-lg border px-4 py-3 text-sm ${owes > 0 ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>
          {owes > 0
            ? <>Vendor holds <b>{inr(st.heldBy.vendor)}</b> in cash and is due <b>{inr(st.vendorReceives)}</b> (earning {inr(st.vendor.netPayout)} + material {inr(st.material)}){!st.settled && given > 0 ? `, of which ${inr(given)} is already in their wallet` : ''} — admin collects <b>{inr(owes)}</b> from the vendor.</>
            : owes < 0
              ? <>Platform pays the vendor <b>{inr(Math.abs(owes))}</b> (earning {inr(st.vendor.netPayout)} + material {inr(st.material)}{!st.settled && given > 0 ? ` − ${inr(given)} already given` : ''}{st.heldBy.vendor > 0 ? ` − ${inr(st.heldBy.vendor)} already held in cash` : ''}).</>
              : <>{st.settled ? 'Vendor payout is already settled.' : 'Nothing has to move between the vendor and admin.'}</>}
          {!st.complete && jobStatus !== 'COMPLETED' && <span className="block text-[11px] opacity-70 mt-1">Preview — the balance is still to come, so these figures change until the work is complete and fully paid.</span>}
        </div>
      )}

      {ledger.length > 0 && (
        <SBlock title="Money record">
          <ul className="divide-y divide-gray-100">
            {ledger.map((t) => (
              <li key={t._id} className="flex items-start justify-between gap-3 py-2 text-sm">
                <span className="min-w-0">
                  <span className="block font-semibold text-gray-800">{LEDGER_LABEL[t.type] || t.type}</span>
                  <span className="block text-[11px] text-gray-500">{t.description}</span>
                  <span className="block text-[10px] text-gray-400">{new Date(t.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                </span>
                <span className="shrink-0 font-bold text-gray-900">{inr(t.amount)}</span>
              </li>
            ))}
          </ul>
        </SBlock>
      )}
    </div>
  );
};

/**
 * "Mark received offline" for money the customer paid outside the app: it first asks who got it, as that
 * decides whether admin owes the vendor or the vendor owes admin.
 */
const MarkReceived = ({ amount, vendor, busy, onPick }) => {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" disabled={busy} onClick={() => setAsking(true)} className="text-xs font-bold text-orange-800 underline">Mark received offline</button>;
  }
  const choose = 'rounded-lg px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50';
  return (
    <div className="w-full border-t border-orange-200 pt-2">
      <p className="text-xs font-bold text-orange-900">Who received {inr(amount)}?</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={() => onPick('admin')} className={`${choose} bg-blue-600 hover:bg-blue-700`}>Admin</button>
        <button type="button" disabled={busy || !vendor} onClick={() => onPick('vendor')} className={`${choose} bg-emerald-600 hover:bg-emerald-700`}>
          Vendor{vendor ? ` (${vendor.businessName || vendor.name})` : ''}
        </button>
        <button type="button" disabled={busy} onClick={() => setAsking(false)} className="text-xs font-bold text-gray-500 underline">Cancel</button>
      </div>
      {!vendor && <p className="mt-1 text-[11px] text-orange-800">No vendor is on this job yet, so only admin can have received it.</p>}
    </div>
  );
};

/** Statuses in which the work can be assigned (before the advance only with a confirmation). */
const ASSIGNABLE = ['AWAITING_APPROVAL', 'ADVANCE_PENDING', 'READY_TO_ASSIGN', 'OFFERED'];

/**
 * Assign the painting work to one vendor, or broadcast it to the zone, with the painters per day and
 * the visit days. Used in the job window and on the booking (All Bookings).
 */
export const AssignWorkCard = ({ job, onDone }) => {
  const [busy, setBusy] = useState('');
  // red toasts are hidden in this app, so a refused assign has to be shown here, in the card
  const [err, setErr] = useState('');
  const [vendors, setVendors] = useState([]);
  const [plan, setPlan] = useState(() => ({
    mode: 'assign', vendorId: '', paintersPlanned: job.paintersPlanned || 2, planMode: 'daily',
    startDate: job.expectedStartDate ? new Date(new Date(job.expectedStartDate).getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10) : todayKey(),
    numberOfVisits: job.quotationId?.painterDays || 3, skipSundays: true, picked: [], pickInput: ''
  }));
  useEffect(() => {
    svc.getPaintingJobVendors(job._id).then((r) => setVendors(r.data || [])).catch(() => {});
  }, [job._id]);
  const days = useMemo(() => previewDays(plan), [plan]);
  const [vendorQuery, setVendorQuery] = useState('');
  const picked = vendors.find((v) => String(v._id) === String(plan.vendorId)) || null;
  const shownVendors = useMemo(() => {
    const t = vendorQuery.trim().toLowerCase();
    const digits = t.replace(/\D/g, '');
    return vendors.filter((v) => !t
      || `${v.businessName || ''} ${v.name || ''}`.toLowerCase().includes(t)
      || (digits && String(v.phone || '').includes(digits)));
  }, [vendors, vendorQuery]);
  const q = job.quotationId || {};
  const quoteApproved = q.status === 'ADMIN_APPROVED';
  const advanceUnpaid = ['AWAITING_APPROVAL', 'ADVANCE_PENDING'].includes(job.status);

  const run = async (key, fn) => {
    try {
      setBusy(key);
      setErr('');
      const res = await fn();
      if (res.success) { toast.success(res.message || 'Saved'); await onDone?.(); }
      else setErr(res.message || 'Could not do that.');
    } catch (e) {
      setErr(e?.response?.data?.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const dispatch = () => {
    setErr('');
    if (!quoteApproved) return setErr('Approve the quotation first (use the "Approve quotation" button above). Then the work can be assigned.');
    if (plan.mode === 'assign' && !plan.vendorId) return setErr('Pick the vendor to assign.');
    if (!days.length) return setErr('Set the visit days (a start date and number of visits).');
    if (!(Number(plan.paintersPlanned) > 0)) return setErr('Enter how many painters will work.');
    if (advanceUnpaid && !window.confirm(`The advance${job.advance?.amount ? ` of ₹${job.advance.amount}` : ''} is not paid yet. Assign the work anyway? The customer can still pay it later.`)) return;
    run('dispatch', () => svc.dispatchPaintingJob(job._id, {
      mode: plan.mode,
      vendorId: plan.mode === 'assign' ? plan.vendorId : undefined,
      paintersPlanned: Number(plan.paintersPlanned) || 0,
      visitDates: days,
      assignBeforeAdvance: advanceUnpaid
    }));
  };

  return (
    <Card title={job.status === 'OFFERED' ? '2 · Offer sent — change or withdraw' : '2 · Assign the work'} icon={FiSend}
              right={job.status === 'OFFERED' && <button type="button" disabled={!!busy} onClick={() => run('wd', () => svc.withdrawPaintingJob(job._id))} className="text-xs font-bold text-red-600 hover:underline">Withdraw offer</button>}>
              {!quoteApproved && (
                <p className="mb-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5 flex items-start gap-2">
                  <FiAlertCircle className="mt-0.5 shrink-0" />
                  <span className="flex-1">The quotation is not approved yet (status: {String(q.status || '—').replace(/_/g, ' ').toLowerCase()}). The work can be assigned only after you approve it.{' '}
                    <a href={`/admin/user-categories/templates/PAINTING/manage?tab=quotations&quotation=${q._id || job.quotationId}`} className="font-bold underline">Open quotation</a>
                  </span>
                  <button type="button" disabled={!!busy} onClick={() => run('approve', () => svc.approveQuotation(q._id || job.quotationId, {}))}
                    className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                    {busy === 'approve' ? 'Approving…' : 'Approve quotation'}
                  </button>
                </p>
              )}
              {advanceUnpaid && quoteApproved && (
                <p className="mb-3 text-xs text-orange-800 bg-orange-50 border border-orange-200 rounded-lg px-3 py-2">
                  {job.advance?.amount > 0 ? `Advance ₹${job.advance.amount} is not paid yet.` : 'No advance is set.'} You can still assign now — the customer can pay the advance later.
                </p>
              )}
              {job.status === 'OFFERED' && (
                <p className="mb-3 text-xs text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-2">
                  {job.assignMode === 'broadcast' ? `Broadcast to ${job.offeredVendorIds?.length || 0} vendor(s) — the first to accept gets it.` : `Sent to ${(job.offeredVendorIds || []).map((v) => v.businessName || v.name).join(', ')} — waiting for them to accept.`}
                  {' '}Sending again replaces the offer.
                </p>
              )}
              <div className="grid grid-cols-2 gap-2 mb-4">
                {[['assign', 'Assign a vendor', 'You pick one vendor; they accept.', FiUser], ['broadcast', 'Broadcast', `Every active vendor of ${job.zoneId?.name || 'the zone'}; first to accept gets it.`, FiRadio]].map(([m, label, hint, Icon]) => (
                  <button key={m} type="button" onClick={() => setPlan({ ...plan, mode: m })}
                    className={`text-left rounded-xl border-2 p-3 transition ${plan.mode === m ? 'border-blue-600 bg-blue-50/50' : 'border-gray-200 bg-white hover:border-gray-300'}`}>
                    <p className="text-sm font-bold text-gray-900 flex items-center gap-1.5"><Icon className="w-4 h-4" />{label}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">{hint}</p>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {plan.mode === 'assign' && (
                  <div className="sm:col-span-2">
                    <span className="block text-[11px] font-bold text-gray-500 mb-1">Vendor * <span className="font-medium text-gray-400">({vendors.length} in this zone)</span></span>
                    {picked ? (
                      <div className="flex items-center justify-between gap-2 rounded-lg border-2 border-blue-600 bg-blue-50/50 px-3 py-2">
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-gray-900 truncate">{picked.businessName || picked.name}</span>
                          <span className="block text-[11px] text-gray-500">{picked.phone}</span>
                        </span>
                        <button type="button" onClick={() => { setPlan({ ...plan, vendorId: '' }); setVendorQuery(''); }} className="text-xs font-bold text-blue-700 hover:underline">Change</button>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-gray-200 bg-white">
                        <div className="relative border-b border-gray-100">
                          <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                          <input autoFocus={false} value={vendorQuery} onChange={(e) => setVendorQuery(e.target.value)} placeholder="Search vendor by name or phone"
                            className="w-full pl-9 pr-3 py-2.5 text-sm rounded-t-lg focus:outline-none" />
                        </div>
                        <ul className="max-h-56 overflow-y-auto divide-y divide-gray-50">
                          {shownVendors.map((v) => (
                            <li key={v._id}>
                              <button type="button" onClick={() => setPlan({ ...plan, vendorId: v._id })} className="w-full text-left px-3 py-2 hover:bg-blue-50 flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-gray-800 truncate">{v.businessName || v.name}</span>
                                <span className="text-[11px] text-gray-500 shrink-0">{v.phone}</span>
                              </button>
                            </li>
                          ))}
                          {!shownVendors.length && <li className="px-3 py-3 text-xs text-gray-400">No vendor matches “{vendorQuery}”.</li>}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                <label className="block">
                  <span className="block text-[11px] font-bold text-gray-500 mb-1">Painters per day *</span>
                  <input type="number" min="1" className={INPUT} value={plan.paintersPlanned} onChange={(e) => setPlan({ ...plan, paintersPlanned: e.target.value })} />
                </label>
                <div>
                  <span className="block text-[11px] font-bold text-gray-500 mb-1">Visit days</span>
                  <div className="flex rounded-lg border border-gray-200 overflow-hidden">
                    {[['daily', 'Daily from a date'], ['pick', 'Pick dates']].map(([m, l]) => (
                      <button key={m} type="button" onClick={() => setPlan({ ...plan, planMode: m })} className={`flex-1 py-2 text-xs font-bold ${plan.planMode === m ? 'bg-blue-600 text-white' : 'bg-white text-gray-600'}`}>{l}</button>
                    ))}
                  </div>
                </div>
              </div>

              {plan.planMode === 'daily' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
                  <label className="block"><span className="block text-[11px] font-bold text-gray-500 mb-1">Start date</span>
                    <input type="date" min={todayKey()} className={INPUT} value={plan.startDate} onChange={(e) => setPlan({ ...plan, startDate: e.target.value })} /></label>
                  <label className="block"><span className="block text-[11px] font-bold text-gray-500 mb-1">Number of visits</span>
                    <input type="number" min="1" max="120" className={INPUT} value={plan.numberOfVisits} onChange={(e) => setPlan({ ...plan, numberOfVisits: Number(e.target.value) || 0 })} /></label>
                  <label className="flex items-center gap-2 text-sm font-semibold text-gray-700 mt-5 cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 accent-blue-600" checked={plan.skipSundays} onChange={(e) => setPlan({ ...plan, skipSundays: e.target.checked })} /> Skip Sundays
                  </label>
                </div>
              ) : (
                <div className="flex gap-2 mt-3">
                  <input type="date" min={todayKey()} className={INPUT} value={plan.pickInput} onChange={(e) => setPlan({ ...plan, pickInput: e.target.value })} />
                  <button type="button" onClick={() => plan.pickInput && setPlan({ ...plan, picked: [...plan.picked, plan.pickInput], pickInput: '' })} className={`${BTN} bg-gray-900 text-white`}><FiPlus /> Add</button>
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-1.5">
                {days.map((k) => (
                  <span key={k} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-semibold">
                    {day(`${k}T12:00:00Z`, { weekday: 'short', day: 'numeric', month: 'short' })}
                    {plan.planMode === 'pick' && <button type="button" onClick={() => setPlan({ ...plan, picked: plan.picked.filter((x) => x !== k) })}><FiX className="w-3 h-3" /></button>}
                  </span>
                ))}
                {!days.length && <span className="text-xs text-gray-400">No days yet.</span>}
              </div>

              {err && (
                <p className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-700">
                  <FiAlertCircle className="mt-0.5 shrink-0" /> <span>{err}</span>
                </p>
              )}

              <div className="flex justify-end mt-4">
                <button type="button" disabled={busy === 'dispatch'} onClick={dispatch} className={`${BTN} bg-blue-600 text-white hover:bg-blue-700`}>
                  {plan.mode === 'broadcast' ? <FiRadio /> : <FiSend />}
                  {busy === 'dispatch' ? 'Sending…' : plan.mode === 'broadcast' ? `Broadcast · ${days.length} day(s)` : `Assign · ${days.length} day(s)`}
                </button>
              </div>
    </Card>

  );
};

// ─── Detail ────────────────────────────────────────────────────────────────────
export const JobDrawer = ({ id, onClose, onChanged = () => {} }) => {
  const [job, setJob] = useState(null);
  const [busy, setBusy] = useState('');
  const [advance, setAdvance] = useState('');
  const [edit, setEdit] = useState(null); // reschedule: { dates: [], add: '' }
  const [zoom, setZoom] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await svc.getPaintingJob(id);
      if (res.success) {
        const j = res.data;
        setJob(j);
        setAdvance(j.advance?.amount ? String(j.advance.amount) : '');
      }
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not load the job');
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const canAssign = job && ASSIGNABLE.includes(job.status);

  const run = async (key, fn) => {
    try {
      setBusy(key);
      const res = await fn();
      if (res.success) { toast.success(res.message || 'Saved'); await load(); onChanged(); }
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Something went wrong');
    } finally {
      setBusy('');
    }
  };

  if (!job) {
    return (
      <div className="fixed inset-0 z-50 bg-black/40 flex justify-end"><div className="w-full max-w-3xl bg-gray-50 flex items-center justify-center"><FiRefreshCw className="w-6 h-6 animate-spin text-blue-600" /></div></div>
    );
  }

  const q = job.quotationId || {};
  const quoteApproved = q.status === 'ADMIN_APPROVED';
  const total = q.summary?.grandTotal || q.calculation?.grandTotal || job.totalAmount;
  const addr = job.address?.fullAddress || [job.address?.street, job.address?.city].filter(Boolean).join(', ');
  const visits = job.visits || [];

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex justify-end" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-3xl h-full bg-gray-50 flex flex-col shadow-2xl">
        {/* header */}
        <div className="bg-white border-b border-gray-200 px-5 py-4 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="h-6 px-2.5 rounded-md bg-slate-900 text-white font-mono text-[11px] font-bold inline-flex items-center">{job.jobNumber}</span>
                <Badge status={job.status} />
                {job.zoneId?.name && <span className="h-6 px-2.5 rounded-md border border-slate-200 bg-slate-50 text-slate-600 text-[11px] font-semibold inline-flex items-center gap-1"><FiMapPin className="w-3 h-3" />{job.zoneId.name}</span>}
              </div>
              <h3 className="text-xl font-extrabold text-gray-900 mt-2">{job.customerName || 'Customer'} · {job.propertyType}</h3>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-xs text-gray-600">
                {job.customerPhone && <span className="flex items-center gap-1"><FiPhone className="w-3 h-3" />{job.customerPhone}</span>}
                {addr && <span className="flex items-center gap-1"><FiMapPin className="w-3 h-3" />{addr}</span>}
              </div>
            </div>
            <button type="button" onClick={onClose} className="p-2 rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50"><FiX /></button>
          </div>
          <div className="grid grid-cols-4 gap-2 mt-4">
            {[
              ['Total', inr(total)],
              ['Advance', job.advance?.amount ? `${inr(job.advance.amount)}${job.advance.status === 'paid' ? ' ✓' : ''}` : '—'],
              ['Balance', job.balance?.amount ? `${inr(job.balance.amount)}${job.balance.status === 'paid' ? ' ✓' : ''}` : '—'],
              ['Progress', `${job.progress?.percent || 0}% · ${job.progress?.visitsDone || 0}/${job.progress?.visitsTotal || 0} days`]
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-gray-50 border border-gray-100 px-3 py-2">
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">{k}</p>
                <p className="text-sm font-bold text-gray-900 truncate">{v}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* customer request */}
          <Card title="Customer's request" icon={FiCalendar}>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><p className="text-[11px] text-gray-400 font-semibold">Wants work to start on</p><p className="font-bold text-gray-900">{day(job.expectedStartDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
              <div><p className="text-[11px] text-gray-400 font-semibold">Quotation</p><p className="font-bold text-gray-900">{inr(total)} · {q.painterDays ? `${q.painterDays} painter-days (vendor's estimate)` : 'no day estimate'}</p></div>
            </div>
            {job.customerNote && <p className="mt-3 text-xs text-gray-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">“{job.customerNote}”</p>}
            {job.surveyVendorId && <p className="mt-2 text-[11px] text-gray-500">Quotation made by {job.surveyVendorId.businessName || job.surveyVendorId.name} (their part is complete).</p>}
          </Card>

          {/* step 1: advance */}
          {['AWAITING_APPROVAL', 'ADVANCE_PENDING'].includes(job.status) && (
            <Card title="1 · Advance payment" icon={FiLock}>
              {(
                <div className="space-y-3">
                  <p className="text-xs text-gray-500">How much the customer pays in the app before the work is assigned. 0 = no advance. The default % is set in Settings → Painting Settings.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-44">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">₹</span>
                      <input type="number" min="0" className={`${INPUT} pl-7`} value={advance} onChange={(e) => setAdvance(e.target.value)} placeholder="Amount" />
                    </div>
                    {[20, 30, 50].map((p) => (
                      <button key={p} type="button" onClick={() => setAdvance(String(Math.round((total * p) / 100)))} className="h-9 px-3 rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:border-blue-400">{p}%</button>
                    ))}
                    <button type="button" disabled={busy === 'adv' || advance === ''} onClick={() => run('adv', () => svc.setPaintingJobAdvance(job._id, Number(advance)))} className={`${BTN} bg-blue-600 text-white hover:bg-blue-700`}>
                      {job.status === 'ADVANCE_PENDING' ? 'Update advance' : 'Set advance'}
                    </button>
                  </div>
                  {job.status === 'ADVANCE_PENDING' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-orange-50 border border-orange-200 px-3 py-2.5">
                      <p className="text-xs text-orange-800">Waiting for the customer to pay <b>{inr(job.advance.amount)}</b> in the app.</p>
                      <MarkReceived amount={job.advance.amount} vendor={job.vendorId} busy={!!busy} onPick={(receivedBy) => run('advpaid', () => svc.markPaintingJobPaid(job._id, 'advance', { method: 'offline', receivedBy, note: 'Received outside the app' }))} />
                    </div>
                  )}
                </div>
              )}
            </Card>
          )}

          {/* step 2: assign / broadcast */}
          {canAssign && <AssignWorkCard job={job} onDone={async () => { await load(); onChanged(); }} />}

          {/* vendor & painters */}
          {job.vendorId && (
            <Card title="Vendor & painters" icon={FiUsers}>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 border border-gray-100 px-3 py-2.5">
                <div>
                  <p className="text-sm font-bold text-gray-900">{job.vendorId.businessName || job.vendorId.name}</p>
                  <p className="text-[11px] text-gray-500">{job.vendorId.phone} · accepted {when(job.acceptedAt)} · {job.paintersPlanned} painter(s) planned per day</p>
                </div>
              </div>
              {(job.painters || []).length === 0 ? (
                <p className="mt-3 text-xs text-amber-700">The vendor has not added the painters yet.</p>
              ) : (
                <table className="w-full mt-3 text-sm">
                  <thead><tr className="text-left text-[11px] uppercase tracking-wide text-gray-400"><th className="py-1.5 font-bold">Painter</th><th className="font-bold">Mobile</th><th className="font-bold">Aadhaar</th><th className="font-bold text-right">Card</th></tr></thead>
                  <tbody className="divide-y divide-gray-100">
                    {job.painters.map((p) => (
                      <tr key={p._id}>
                        <td className="py-2 font-semibold text-gray-900">{p.name}</td>
                        <td className="text-gray-600">{p.phone}</td>
                        <td className="font-mono text-xs font-semibold text-gray-700">{aadhaarSpaced(p.aadhaarNumber) || p.aadhaarMasked}</td>
                        <td className="text-right">{p.aadhaarPhoto ? <button type="button" onClick={() => setZoom(p.aadhaarPhoto)}><img src={p.aadhaarPhoto} alt="Aadhaar" className="inline-block w-12 h-8 object-cover rounded border border-gray-200" /></button> : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}

          <SiteLocationCard consultationId={job.consultationId} refresh={job.updatedAt} onChanged={async () => { await load(); onChanged(); }} />

          {/* schedule + daily reports */}
          {visits.length > 0 && (
            <Card title="Visit days & daily work" icon={FiActivity}
              right={['OFFERED', 'SCHEDULED', 'IN_PROGRESS'].includes(job.status) && !edit && (
                <button type="button" onClick={() => setEdit({ dates: visits.filter((v) => v.status !== 'done').map((v) => v.dayKey), add: '' })} className="text-xs font-bold text-blue-600 hover:underline">Change days</button>
              )}>
              {edit && (
                <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/50 p-3 space-y-2">
                  <p className="text-[11px] font-bold text-blue-900">Days still to come (finished days stay as they are)</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[...edit.dates].sort().map((k) => (
                      <span key={k} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-white border border-blue-200 text-blue-800 text-[11px] font-semibold">
                        {day(`${k}T12:00:00Z`, { weekday: 'short', day: 'numeric', month: 'short' })}
                        <button type="button" onClick={() => setEdit({ ...edit, dates: edit.dates.filter((x) => x !== k) })}><FiX className="w-3 h-3" /></button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input type="date" min={todayKey()} className={INPUT} value={edit.add} onChange={(e) => setEdit({ ...edit, add: e.target.value })} />
                    <button type="button" onClick={() => edit.add && setEdit({ ...edit, dates: [...new Set([...edit.dates, edit.add])], add: '' })} className={`${BTN} bg-white border border-gray-200 text-gray-700`}><FiPlus /> Add</button>
                    <button type="button" onClick={() => setEdit(null)} className={`${BTN} bg-white border border-gray-200 text-gray-700`}>Cancel</button>
                    <button type="button" disabled={busy === 'resched'} onClick={() => run('resched', async () => {
                      const res = await svc.reschedulePaintingJob(job._id, { visitDates: [...visits.filter((v) => v.status === 'done').map((v) => v.dayKey), ...edit.dates] });
                      if (res.success) setEdit(null);
                      return res;
                    })} className={`${BTN} bg-blue-600 text-white`}>Save days</button>
                  </div>
                </div>
              )}
              <ol className="space-y-2">
                {visits.map((v) => {
                  const r = v.report || {};
                  const past = v.dayKey < todayKey();
                  return (
                    <li key={v._id} className={`rounded-lg border p-3 ${v.status === 'done' ? 'border-emerald-200 bg-emerald-50/30' : past ? 'border-amber-200 bg-amber-50/40' : 'border-gray-200 bg-white'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-gray-900">{day(v.date, { weekday: 'long', day: 'numeric', month: 'short' })}</span>
                        {v.status === 'done'
                          ? <span className="text-[11px] font-bold text-emerald-700 flex items-center gap-1"><FiCheckCircle /> Reported {when(r.submittedAt)}</span>
                          : past ? <span className="text-[11px] font-bold text-amber-700">Not reported</span>
                            : <span className="text-[11px] font-bold text-gray-400 flex items-center gap-1"><FiClock /> Planned</span>}
                      </div>
                      {v.status === 'done' && (
                        <div className="mt-2 grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3">
                          <div className="space-y-1 text-xs text-gray-700">
                            <p><b className="text-gray-500">Work:</b> {(r.tasks || []).join(' · ')}</p>
                            <p><b className="text-gray-500">Where:</b> {(r.areas || []).map((a) => (a.wall ? `${a.room} – ${a.wall}` : a.room)).join(', ')}</p>
                            <p><b className="text-gray-500">Job done:</b> {r.progressPercent || 0}% · <b className="text-gray-500">Painters present:</b> {r.paintersPresent || 0}</p>
                            {r.note && <p className="italic text-gray-600">“{r.note}”</p>}
                          </div>
                          <div className="flex flex-wrap gap-1.5 md:max-w-[220px]">
                            {(r.photos || []).map((src) => <button key={src} type="button" onClick={() => setZoom(src)}><img src={src} alt="" className="w-14 h-14 rounded-md object-cover border border-gray-200 hover:opacity-90" /></button>)}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </Card>
          )}

          {/* an advance still unpaid after the job was given to a vendor */}
          {job.advance?.status === 'pending' && job.advance.amount > 0 && !['AWAITING_APPROVAL', 'ADVANCE_PENDING', 'CANCELLED'].includes(job.status) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-orange-50 border border-orange-200 px-3 py-2.5">
              <p className="text-xs text-orange-800">Advance <b>{inr(job.advance.amount)}</b> not paid yet.</p>
              <MarkReceived amount={job.advance.amount} vendor={job.vendorId} busy={!!busy} onPick={(receivedBy) => run('advpaid', () => svc.markPaintingJobPaid(job._id, 'advance', { method: 'offline', receivedBy, note: 'Received outside the app' }))} />
            </div>
          )}

          {/* completion & balance */}
          {['COMPLETION_PENDING', 'COMPLETED'].includes(job.status) && (
            <Card title="Completion & balance" icon={FiCheckCircle}>
              {job.status === 'COMPLETION_PENDING' ? (
                <p className="text-sm text-purple-800">The vendor marked the work complete {when(job.completion?.requestedAt)}. Waiting for the customer to give them the code.</p>
              ) : (
                <div className="space-y-2 text-sm">
                  <p className="text-emerald-800">Completed {when(job.completion?.completedAt)}.</p>
                  {job.balance?.status === 'pending' ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-orange-50 border border-orange-200 px-3 py-2.5">
                      <p className="text-xs text-orange-800">Balance <b>{inr(job.balance.amount)}</b> not paid yet.</p>
                      <MarkReceived amount={job.balance.amount} vendor={job.vendorId} busy={!!busy} onPick={(receivedBy) => run('balpaid', () => svc.markPaintingJobPaid(job._id, 'balance', { method: 'offline', receivedBy }))} />
                    </div>
                  ) : (
                    <p className="text-xs text-gray-600">Balance {inr(job.balance?.amount)} received{job.balance?.method ? ` (${job.balance.method}${job.balance.markedBy ? ` · by ${job.balance.markedBy}` : ''}${job.balance.receivedBy ? ` · money with ${job.balance.receivedBy}` : ''})` : ''}.</p>
                  )}
                </div>
              )}
            </Card>
          )}

          {job.settlement && (job.vendorId || job.advance?.status === 'paid' || job.balance?.status === 'paid') && (
            <Card title="Payment & settlement" icon={FiLock}><JobSettlement settlement={job.settlement} jobStatus={job.status} ledger={job.ledger} /></Card>
          )}

          {/* timeline */}
          <Card title="Timeline" icon={FiClock}>
            <ol className="relative border-l border-gray-200 ml-1.5 space-y-3">
              {[...(job.timeline || [])].reverse().map((t, i) => (
                <li key={i} className="ml-4">
                  <span className="absolute -left-1.5 w-3 h-3 rounded-full bg-white border-2 border-blue-500" />
                  <p className="text-sm font-semibold text-gray-900">{t.action}</p>
                  <p className="text-[11px] text-gray-500">{when(t.at)} · {t.byType === 'ADMIN' ? (t.byName || 'Admin') : t.byType === 'USER' ? 'Customer' : t.byType === 'VENDOR' ? 'Vendor' : 'System'}{t.note ? ` · ${t.note}` : ''}</p>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
      {zoom && <div className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-6" onClick={() => setZoom('')}><img src={zoom} alt="" className="max-w-full max-h-full rounded-lg" /></div>}
    </div>
  );
};

// ─── List ─────────────────────────────────────────────────────────────────────
const FILTERS = ['all', 'AWAITING_APPROVAL', 'ADVANCE_PENDING', 'READY_TO_ASSIGN', 'OFFERED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETION_PENDING', 'COMPLETED'];

const PaintingJobsPage = () => {
  const [jobs, setJobs] = useState([]);
  const [counts, setCounts] = useState({});
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await svc.getPaintingJobs({ status, search: search.trim() || undefined });
      if (res.success) { setJobs(res.data || []); setCounts(res.counts || {}); }
    } catch (e) {
      toast.error(e?.response?.data?.message || 'Could not load painting jobs');
    } finally {
      setLoading(false);
    }
  }, [status, search]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const totalCount = Object.values(counts).reduce((s, n) => s + n, 0);

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-lg font-bold text-slate-900 tracking-tight">Painting Jobs</h3>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200/80 tabular-nums">
                {totalCount}
              </span>
            </div>
            <p className="text-[13px] text-slate-500 mt-0.5">
              The work after a customer accepts a quotation: advance, assigning the vendor, visit days, painters and daily progress.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative">
              <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Job #, customer, phone..."
                className="pl-9 pr-8 py-2 w-60 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl text-[13px] font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 transition-colors"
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
            <button
              type="button"
              onClick={load}
              className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
              title="Refresh"
            >
              <FiRefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 mt-4 pt-4 border-t border-slate-100">
          {FILTERS.map((f) => {
            const n = f === 'all' ? totalCount : counts[f] || 0;
            const on = status === f;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setStatus(f)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all cursor-pointer ${
                  on
                    ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                    : 'bg-slate-50/80 text-slate-600 border-slate-200/80 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span>{f === 'all' ? 'All' : STATUS[f].label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums leading-none ${
                    on ? 'bg-white/20 text-white' : 'bg-white text-slate-500 border border-slate-200/60'
                  }`}
                >
                  {n}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading && jobs.length === 0 ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-9 h-9 border-[3px] border-slate-300 border-t-slate-800 rounded-full animate-spin" />
          </div>
        ) : jobs.length === 0 ? (
          <div className="text-center py-16 px-4">
            <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
              <FiActivity className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-slate-700">No painting jobs found</p>
            <p className="text-xs text-slate-400 mt-1">
              {status !== 'all' || search ? 'Try clearing your search or status filter.' : 'A job appears when a customer accepts a quotation.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/80">
                  <th className="px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Job</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Customer</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Wants Start</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Amount</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Vendor</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Progress</th>
                  <th className="px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {jobs.map((j) => {
                  const vendorName = j.vendorId ? (j.vendorId.businessName || j.vendorId.name) : '';
                  return (
                    <tr key={j._id} onClick={() => setOpenId(j._id)} className="hover:bg-slate-50/70 transition-colors cursor-pointer">
                      <td className="px-5 py-3.5">
                        <p className="font-mono text-[13px] font-semibold text-slate-900">{j.jobNumber}</p>
                        <p className="text-[11px] text-slate-500 font-medium mt-0.5">{j.zoneId?.name || '—'} · {j.propertyType}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{j.customerName || '—'}</p>
                        <p className="text-xs text-slate-500 tabular-nums mt-0.5">{j.customerPhone}</p>
                      </td>
                      <td className="px-5 py-3.5 text-slate-600 font-medium tabular-nums">
                        {day(j.expectedStartDate, { day: 'numeric', month: 'short' })}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900 tabular-nums">{inr(j.totalAmount)}</p>
                        {j.advance?.amount > 0 && (
                          <p className="text-[11px] text-slate-500 font-medium tabular-nums mt-0.5">
                            Adv {inr(j.advance.amount)}{' '}
                            <span className={j.advance.status === 'paid' ? 'text-emerald-600 font-semibold' : 'text-amber-600'}>
                              {j.advance.status === 'paid' ? '✓ Paid' : '(due)'}
                            </span>
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {j.vendorId ? (
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-slate-100 border border-slate-200/80 text-[11px] font-semibold text-slate-600 flex items-center justify-center shrink-0">
                              {vendorName.charAt(0).toUpperCase()}
                            </span>
                            <div>
                              <p className="font-medium text-slate-800 leading-tight">{vendorName}</p>
                              <p className="text-[11px] text-slate-500">{j.paintersCount || 0} painter(s)</p>
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {j.progress?.visitsTotal ? (
                          <div className="w-28">
                            <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${j.progress.percent || 0}%` }} />
                            </div>
                            <p className="text-[11px] text-slate-500 font-medium tabular-nums mt-1">
                              {j.progress.percent || 0}% · {j.progress.visitsDone}/{j.progress.visitsTotal} days
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400 text-xs">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Badge status={j.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {openId && <JobDrawer id={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
};

export default PaintingJobsPage;

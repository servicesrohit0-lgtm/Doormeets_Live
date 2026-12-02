import React, { useCallback, useEffect, useState } from 'react';
import { FiFileText, FiSend, FiArrowRight, FiClock } from 'react-icons/fi';
import { getPaintingJobForBooking, getPaintingJob } from '../../services/paintingService';
import SiteLocationCard from '../../components/painting/SiteLocationCard';
import { JobDrawer, AssignWorkCard, JobSettlement } from '../UserCategories/pages/PaintingCatalog/PaintingJobsPage';

/**
 * All Bookings → a painting survey booking: where its quotation stands, and (once the customer has
 * accepted) the painting job itself — set the advance, assign / broadcast the work, follow the days.
 * Opens the same job window as Catalog → Painting → Painting Jobs.
 */

const QUOTE_TEXT = {
  DRAFT: 'The vendor is still making the quotation.',
  SENT_TO_CUSTOMER: 'Quotation sent — waiting for the customer to accept it.',
  SUBMITTED_TO_ADMIN: 'The customer accepted — approve the quotation.',
  UNDER_REVIEW: 'The customer accepted — approve the quotation.',
  ADMIN_APPROVED: 'Quotation approved.',
  ADMIN_REJECTED: 'Quotation rejected — back with the vendor.',
  REVISION_REQUESTED: 'Revision requested from the vendor.',
  CUSTOMER_REJECTED: 'The customer declined the quotation.'
};
const JOB_TEXT = {
  AWAITING_APPROVAL: 'Set the advance',
  ADVANCE_PENDING: 'Waiting for the advance',
  READY_TO_ASSIGN: 'Ready — assign the work',
  OFFERED: 'Waiting for a vendor to accept',
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'Painting in progress',
  COMPLETION_PENDING: 'Waiting for the customer to confirm',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled'
};

const aadhaarSpaced = (n) => String(n || '').replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');
const ASSIGNABLE = ['AWAITING_APPROVAL', 'ADVANCE_PENDING', 'READY_TO_ASSIGN', 'OFFERED'];

const PaintingJobPanel = ({ bookingId }) => {
  const [info, setInfo] = useState(null);
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(null); // the whole job: assign form, painters, daily work
  const [zoom, setZoom] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await getPaintingJobForBooking(bookingId);
      if (!r.success) return;
      setInfo(r);
      if (r.data?._id) {
        const j = await getPaintingJob(r.data._id);
        setFull(j.success ? j.data : null);
      } else {
        setFull(null);
      }
    } catch {
      setInfo(null);
    }
  }, [bookingId]);
  useEffect(() => { load(); }, [load]);

  if (!info?.consultation) return null;
  const { data: job, consultation: c } = info;
  const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN')}`;

  return (
    <div className="bg-white rounded-xl p-5 shadow-sm border border-blue-100 space-y-3">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-3">
        <div>
          <h3 className="text-sm font-bold text-gray-800">Painting work</h3>
          <p className="text-[11px] text-gray-500 mt-0.5">Quotation → advance → assign / broadcast → daily work → completion</p>
        </div>
        {job && <span className="font-mono text-[11px] font-bold bg-slate-900 text-white px-2 py-0.5 rounded">{job.jobNumber}</span>}
      </div>

      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex items-center gap-2 text-gray-700"><FiFileText className="text-gray-400" />{QUOTE_TEXT[c.quoteStatus] || (c.quoteStatus ? c.quoteStatus : 'No quotation yet.')}</span>
        {c.total > 0 && <span className="font-bold text-gray-900">{inr(c.total)}</span>}
      </div>
      {c.quotationId && (
        <a href={`/admin/user-categories/templates/PAINTING/manage?tab=quotations&quotation=${c.quotationId}`} className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline">
          Open quotation <FiArrowRight className="w-3 h-3" />
        </a>
      )}

      {job ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-blue-50 border border-blue-100 px-3 py-2.5">
          <span className="text-sm font-semibold text-blue-900 flex items-center gap-1.5"><FiClock className="w-3.5 h-3.5" />{JOB_TEXT[job.status] || job.status}</span>
          <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold">
            <FiSend className="w-3.5 h-3.5" /> Open full job
          </button>
        </div>
      ) : (
        <p className="text-xs text-gray-500 bg-gray-50 border border-gray-100 rounded-lg px-3 py-2">The vendor can be assigned once the customer accepts the quotation.</p>
      )}

      <SiteLocationCard consultationId={c._id} refresh={full?.updatedAt} onChanged={load} />

      {/* assign to a vendor / broadcast, right here on the booking */}
      {full && ASSIGNABLE.includes(full.status) && <AssignWorkCard key={`${full._id}-${full.status}`} job={full} onDone={load} />}

      {/* the vendor who took the job, the painters they added (Aadhaar) and each day's work */}
      {full?.vendorId && (
        <div className="space-y-3">
          <div className="rounded-lg bg-gray-50 border border-gray-100 px-3 py-2.5">
            <p className="text-sm font-bold text-gray-900">{full.vendorId.businessName || full.vendorId.name}</p>
            <p className="text-[11px] text-gray-500">{full.vendorId.phone} · {full.paintersPlanned} painter(s) planned per day</p>
          </div>

          <div>
            <p className="text-xs font-bold text-gray-700 mb-2">Painters ({(full.painters || []).length}{full.paintersPlanned ? `/${full.paintersPlanned}` : ''})</p>
            {(full.painters || []).length === 0 ? (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">The vendor has not added the painters yet.</p>
            ) : (
              <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
                {full.painters.map((p) => (
                  <li key={p._id} className="flex items-center gap-3 px-3 py-2.5">
                    {p.aadhaarPhoto
                      ? <button type="button" onClick={() => setZoom(p.aadhaarPhoto)} title="View Aadhaar card"><img src={p.aadhaarPhoto} alt="Aadhaar" className="w-14 h-10 rounded object-cover border border-gray-200" /></button>
                      : <span className="w-14 h-10 rounded bg-gray-100" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-900 truncate">{p.name}</p>
                      <p className="text-[11px] text-gray-500">{p.phone} · Aadhaar <span className="font-mono font-semibold text-gray-700">{aadhaarSpaced(p.aadhaarNumber) || p.aadhaarMasked}</span></p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {(full.visits || []).length > 0 && (
            <div>
              <p className="text-xs font-bold text-gray-700 mb-2">Daily work · {full.progress?.visitsDone || 0}/{full.progress?.visitsTotal || 0} days{full.progress?.percent ? ` · ${full.progress.percent}% done` : ''}</p>
              <ol className="space-y-2">
                {full.visits.map((v) => {
                  const r = v.report || {};
                  return (
                    <li key={v._id} className={`rounded-lg border p-3 ${v.status === 'done' ? 'border-emerald-200 bg-emerald-50/30' : 'border-gray-200'}`}>
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="font-bold text-gray-900">{new Date(v.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                        <span className={`text-[11px] font-bold ${v.status === 'done' ? 'text-emerald-700' : 'text-gray-400'}`}>{v.status === 'done' ? 'Work reported' : 'Planned'}</span>
                      </div>
                      {v.status === 'done' && (
                        <div className="mt-2 space-y-1 text-xs text-gray-700">
                          <p><b className="text-gray-500">Work:</b> {(r.tasks || []).join(' · ')}</p>
                          <p><b className="text-gray-500">Where:</b> {(r.areas || []).map((a) => (a.wall ? `${a.room} – ${a.wall}` : a.room)).join(', ')}</p>
                          <p><b className="text-gray-500">Job done:</b> {r.progressPercent || 0}% · <b className="text-gray-500">Painters present:</b> {r.paintersPresent || 0}</p>
                          {r.note && <p className="italic text-gray-600">“{r.note}”</p>}
                          {(r.photos || []).length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {r.photos.map((src) => <button key={src} type="button" onClick={() => setZoom(src)}><img src={src} alt="" className="w-14 h-14 rounded-md object-cover border border-gray-200" /></button>)}
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>
      )}

      {full?.settlement && (full.vendorId || full.advance?.status === 'paid' || full.balance?.status === 'paid') && (
        <div>
          <p className="text-xs font-bold text-gray-700 mb-2">Payment & settlement</p>
          <JobSettlement settlement={full.settlement} jobStatus={full.status} ledger={full.ledger} />
        </div>
      )}

      {zoom && <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-6" onClick={() => setZoom('')}><img src={zoom} alt="" className="max-w-full max-h-full rounded-lg" /></div>}

      {open && job && <JobDrawer id={job._id} onClose={() => { setOpen(false); load(); }} onChanged={load} />}
    </div>
  );
};

export default PaintingJobPanel;

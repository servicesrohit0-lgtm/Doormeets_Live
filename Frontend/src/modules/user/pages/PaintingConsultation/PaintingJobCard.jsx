import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiCalendar, FiCheck, FiClock, FiImage, FiUsers, FiLock, FiChevronDown, FiChevronUp } from 'react-icons/fi';
import { createPaintingJobOrder, verifyPaintingJobPayment } from '../../services/paintingConsultationService';
import { money, Row } from './quoteParts';

/**
 * The customer's painting work after they accepted the quotation: what stage it is at, the advance
 * to pay, the visit days, what was done each day (with photos), the completion code and the balance.
 */

const STEPS = [
  { key: 'review', label: 'Review' },
  { key: 'advance', label: 'Advance' },
  { key: 'assign', label: 'Painters' },
  { key: 'work', label: 'Work' },
  { key: 'done', label: 'Done' }
];
const stepOf = (status) => ({
  AWAITING_APPROVAL: 0, ADVANCE_PENDING: 1, READY_TO_ASSIGN: 2, OFFERED: 2, SCHEDULED: 3, IN_PROGRESS: 3, COMPLETION_PENDING: 3, COMPLETED: 4
}[status] ?? 0);

const STATUS_TEXT = {
  AWAITING_APPROVAL: ['We are reviewing your quotation', 'You will be asked to pay an advance next.'],
  ADVANCE_PENDING: ['Pay the advance to book your painting', 'Your work is scheduled once the advance is paid.'],
  READY_TO_ASSIGN: ['Advance received — assigning painters', 'We will share the painting days shortly.'],
  OFFERED: ['Assigning painters', 'We will share the painting days shortly.'],
  SCHEDULED: ['Painters assigned', 'See the painting days below.'],
  IN_PROGRESS: ['Painting in progress', 'Daily updates from your painters are below.'],
  COMPLETION_PENDING: ['Is the work complete?', 'Check the work. If you are happy, give the painter the code below.'],
  COMPLETED: ['Painting completed', 'Thank you for choosing DoorMeets.'],
  CANCELLED: ['Cancelled', '']
};

const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '');

const PaintingJobCard = ({ job, onChanged }) => {
  const [paying, setPaying] = useState('');
  const [open, setOpen] = useState(['IN_PROGRESS', 'COMPLETION_PENDING', 'SCHEDULED'].includes(job.status));
  const [zoom, setZoom] = useState('');
  const step = stepOf(job.status);
  const [title, sub] = STATUS_TEXT[job.status] || ['', ''];
  const vendor = job.vendorId || null;
  const visits = job.visits || [];
  const done = visits.filter((v) => v.status === 'done');
  const advanceDue = job.advance?.amount > 0 && job.advance?.status !== 'paid' && !['COMPLETED', 'CANCELLED'].includes(job.status);
  const balanceDue = job.status === 'COMPLETED' && job.balance?.status === 'pending' && job.balance?.amount > 0;

  const pay = async (kind) => {
    if (!window.Razorpay) { toast.error('Online payment is not available right now. Please try again.'); return; }
    try {
      setPaying(kind);
      const res = await createPaintingJobOrder(job._id, kind);
      if (!res.success) throw new Error(res.message);
      const p = res.data;
      const rzp = new window.Razorpay({
        key: p.key || import.meta.env.VITE_RAZORPAY_KEY_ID,
        amount: Math.round(Number(p.amount) * 100),
        currency: p.currency || 'INR',
        order_id: p.orderId,
        name: 'DoorMeets',
        description: kind === 'advance' ? `Painting advance · ${job.jobNumber}` : `Painting balance · ${job.jobNumber}`,
        handler: async (r) => {
          try {
            const v = await verifyPaintingJobPayment(job._id, kind, {
              razorpay_order_id: r.razorpay_order_id,
              razorpay_payment_id: r.razorpay_payment_id,
              razorpay_signature: r.razorpay_signature
            });
            if (v.success) { toast.success('Payment successful'); onChanged?.(); }
          } catch (e) {
            toast.error(e?.response?.data?.message || 'Payment could not be verified');
          }
        },
        modal: { ondismiss: () => setPaying('') },
        theme: { color: '#0F2444' }
      });
      rzp.open();
    } catch (e) {
      toast.error(e?.response?.data?.message || e.message || 'Could not start the payment');
    } finally {
      setPaying('');
    }
  };

  return (
    <section className="bg-card-bg rounded-md shadow-xs border border-border-color overflow-hidden">
      <div className="px-4 py-3 border-b border-border-color flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-bold text-sm text-dark-text">{title}</h3>
          <p className="text-[11px] text-gray-500">{sub}</p>
        </div>
        <span className="text-[10px] font-bold text-gray-500 bg-white border border-border-color px-2 py-0.5 rounded-full whitespace-nowrap">{job.jobNumber}</span>
      </div>

      <div className="p-4 space-y-4">
        {/* progress steps */}
        <ol className="flex items-center">
          {STEPS.map((s, i) => (
            <li key={s.key} className={`flex items-center ${i < STEPS.length - 1 ? 'flex-1' : ''}`}>
              <div className="flex flex-col items-center">
                <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold ${i < step || job.status === 'COMPLETED' ? 'bg-emerald-500 text-white' : i === step ? 'bg-brand text-white' : 'bg-gray-200 text-gray-500'}`}>
                  {i < step || job.status === 'COMPLETED' ? <FiCheck className="w-3 h-3" /> : i + 1}
                </span>
                <span className="text-[9px] font-semibold text-gray-500 mt-1">{s.label}</span>
              </div>
              {i < STEPS.length - 1 && <span className={`flex-1 h-0.5 mx-1 -mt-3 ${i < step ? 'bg-emerald-500' : 'bg-gray-200'}`} />}
            </li>
          ))}
        </ol>

        {/* money */}
        <div className="bg-white rounded-md border border-border-color p-3 space-y-1.5">
          <Row label="Total" value={money(job.totalAmount)} strong />
          {job.advance?.amount > 0 && (
            <Row label={`Advance${job.advance.status === 'paid' ? ' (paid)' : ''}`} value={money(job.advance.amount)} />
          )}
          {job.advance?.amount > 0 && <Row label={`Balance after the work${job.balance?.status === 'paid' ? ' (paid)' : ''}`} value={money(job.balance?.amount)} />}
          {job.expectedStartDate && <Row label="You asked to start on" value={day(job.expectedStartDate)} />}
        </div>

        {advanceDue && (
          <button onClick={() => pay('advance')} disabled={!!paying} className="w-full py-2.5 bg-brand text-white rounded-md font-bold text-xs shadow-xs disabled:opacity-60">
            {paying === 'advance' ? 'Opening payment…' : `Pay Advance ${money(job.advance.amount)}`}
          </button>
        )}

        {/* completion code */}
        {job.status === 'COMPLETION_PENDING' && job.completion?.otp && (
          <div className="rounded-md border-2 border-dashed border-emerald-300 bg-emerald-50 p-3 text-center">
            <p className="text-[11px] font-semibold text-emerald-800 flex items-center justify-center gap-1"><FiLock className="w-3 h-3" /> Work completion code</p>
            <p className="text-3xl font-black tracking-[0.4em] text-emerald-700 mt-1">{job.completion.otp}</p>
            <p className="text-[10px] text-emerald-700 mt-1">Share it with the painter only when you are happy with the work.</p>
          </div>
        )}

        {balanceDue && (
          <button onClick={() => pay('balance')} disabled={!!paying} className="w-full py-2.5 bg-brand text-white rounded-md font-bold text-xs shadow-xs disabled:opacity-60">
            {paying === 'balance' ? 'Opening payment…' : `Pay Balance ${money(job.balance.amount)}`}
          </button>
        )}

        {/* painters + schedule + daily updates */}
        {vendor && (
          <div className="bg-white rounded-md border border-border-color p-3 space-y-1">
            <p className="text-xs font-bold text-dark-text">{vendor.businessName || vendor.name}</p>
            <p className="text-[11px] text-gray-500 flex items-center gap-1"><FiUsers className="w-3 h-3" />
              {(job.painters || []).length ? (job.painters || []).map((p) => p.name).join(', ') : `${job.paintersPlanned || '—'} painter(s) planned`}
            </p>
          </div>
        )}

        {visits.length > 0 && (
          <div>
            <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between text-xs font-bold text-dark-text">
              <span className="flex items-center gap-1.5"><FiCalendar className="w-3.5 h-3.5" /> Painting days · {done.length}/{visits.length} done{job.progress?.percent ? ` · ${job.progress.percent}% complete` : ''}</span>
              {open ? <FiChevronUp /> : <FiChevronDown />}
            </button>
            {job.progress?.percent > 0 && (
              <div className="mt-2 h-1.5 rounded-full bg-gray-200 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${job.progress.percent}%` }} /></div>
            )}
            {open && (
              <ul className="mt-3 space-y-2">
                {visits.map((v) => (
                  <li key={v._id} className="bg-white rounded-md border border-border-color p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-dark-text">{day(v.date)}</span>
                      {v.status === 'done'
                        ? <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">Work done</span>
                        : <span className="text-[10px] font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full flex items-center gap-1"><FiClock className="w-2.5 h-2.5" />Planned</span>}
                    </div>
                    {v.status === 'done' && (
                      <div className="mt-2 space-y-1.5">
                        <p className="text-[11px] text-gray-700">{(v.report?.tasks || []).join(' · ')}</p>
                        {(v.report?.areas || []).length > 0 && (
                          <p className="text-[11px] text-gray-500">{(v.report.areas || []).map((a) => (a.wall ? `${a.room} – ${a.wall}` : a.room)).join(', ')}</p>
                        )}
                        {v.report?.note && <p className="text-[11px] text-gray-600 italic">"{v.report.note}"</p>}
                        {(v.report?.photos || []).length > 0 && (
                          <div className="flex gap-1.5 overflow-x-auto pt-1">
                            {v.report.photos.map((src) => (
                              <button key={src} type="button" onClick={() => setZoom(src)} className="shrink-0">
                                <img src={src} alt="Work" className="w-16 h-16 object-cover rounded-md border border-border-color" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {!visits.length && ['READY_TO_ASSIGN', 'OFFERED'].includes(job.status) && (
          <p className="text-[11px] text-gray-500 flex items-center gap-1"><FiImage className="w-3 h-3" /> Daily photos of the work will appear here.</p>
        )}
      </div>

      {zoom && (
        <div className="fixed inset-0 z-[90] bg-black/80 flex items-center justify-center p-4" onClick={() => setZoom('')}>
          <img src={zoom} alt="Work" className="max-w-full max-h-full rounded-lg" />
        </div>
      )}
    </section>
  );
};

export default PaintingJobCard;

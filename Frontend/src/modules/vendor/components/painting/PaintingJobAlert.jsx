import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { FiBell, FiCalendar, FiCheck, FiMapPin, FiMinimize2, FiShield, FiUser, FiUsers, FiX, FiRadio } from 'react-icons/fi';
import { FaRupeeSign, FaPaintRoller } from 'react-icons/fa';
import useAppNotifications from '../../../../hooks/useAppNotifications';
import { playAlertRing, stopAlertRing } from '../../../../utils/notificationSound';
import { firstNameOnly } from '../../../../utils/customerName';
import { listPaintingJobs, acceptPaintingJob, declinePaintingJob } from '../../services/paintingJobService';

/**
 * Incoming painting-job popup — the same look and behaviour as the booking request popup
 * (BookingAlertModal): dark blurred backdrop, rings until the vendor accepts or declines, decline
 * asks to confirm, several offers swipe side by side. Opens when admin assigns / broadcasts a
 * painting job to this vendor (live socket event), and on app open / every 30 s for offers still
 * waiting (in case the live event was missed). Minimise hides it for this session; the offer stays
 * under Painting Jobs.
 */

const SEEN_KEY = 'paintingJobOffersMinimised';
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
const money = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const readMinimised = () => {
  try { return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) || '[]')); } catch { return new Set(); }
};

const PaintingJobCard = ({ job, onAccept, onDecline }) => {
  const [loading, setLoading] = useState('');
  const [confirmDecline, setConfirmDecline] = useState(false);
  const visits = job.visits || [];
  const total = job.quotationId?.summary?.grandTotal || job.totalAmount;
  const broadcast = job.assignMode === 'broadcast';
  const address = job.address?.fullAddress || [job.address?.street, job.address?.city].filter(Boolean).join(', ');

  const act = async (kind, fn) => {
    setLoading(kind);
    try { await fn(job); } finally { setLoading(''); }
  };

  return (
    <div className="bg-white w-[calc(100vw-4rem)] sm:w-[320px] flex-none rounded-[2rem] overflow-y-auto max-h-[82dvh] shadow-[0_20px_40px_-10px_rgba(0,0,0,0.5)] relative scrollbar-hide snap-center">
      {/* Header */}
      <div className={`relative pt-4 pb-6 px-5 flex items-center gap-3 ${broadcast ? 'bg-gradient-to-br from-slate-800 to-slate-900' : 'bg-gradient-to-br from-blue-700 to-indigo-800'}`}>
        <div className="absolute inset-0 opacity-10 pointer-events-none overflow-hidden">
          <motion.div animate={{ scale: [1, 1.2, 1], opacity: [0.1, 0.2, 0.1] }} transition={{ duration: 4, repeat: Infinity }} className="absolute -top-10 -right-10 w-32 h-32 bg-white rounded-full" />
        </div>
        <div className="w-10 h-10 bg-emerald-500 rounded-full flex items-center justify-center shadow-md relative z-10 shrink-0">
          <FiBell className="w-4.5 h-4.5 text-white animate-bounce" />
        </div>
        <div className="relative z-10 min-w-0">
          <h2 className="text-white text-lg font-bold  leading-none">{broadcast ? 'New Painting Job!' : 'Admin Assigned!'}</h2>
          <p className="text-[11px] font-semibold text-white/60 mt-1">{broadcast ? 'First partner to accept gets it' : 'Painting job assigned to you'}</p>
        </div>
      </div>

      {/* Body */}
      <div className="px-5 py-3">
        {/* centre badge (where the booking popup shows its timer) */}
        <div className="flex flex-col items-center -mt-8 mb-3 relative z-20">
          <div className="relative w-16 h-16 bg-white rounded-full flex items-center justify-center shadow-xl">
            <span className="absolute inset-1 rounded-full border-4 border-emerald-500/80" />
            <div className="text-center leading-none">
              <span className="block text-lg font-bold text-emerald-600">{visits.length || '—'}</span>
              <span className="block text-[8px] font-bold text-gray-400 uppercase">{visits.length === 1 ? 'day' : 'days'}</span>
            </div>
          </div>
          <span className="text-[9px] font-bold text-gray-400 uppercase tracking-widest mt-1">Painting work</span>
        </div>

        <div className={`mb-3 border p-2.5 rounded-2xl ${broadcast ? 'bg-amber-50 border-amber-100' : 'bg-blue-50 border-blue-100'}`}>
          <p className={`text-[10px] font-bold uppercase tracking-widest text-center flex items-center justify-center gap-1.5 ${broadcast ? 'text-amber-700' : 'text-blue-700'}`}>
            {broadcast ? <><FiRadio className="w-3 h-3" /> Broadcast to partners near you</> : '🛡️ Assigned by Admin'}
          </p>
        </div>

        <div className="mb-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-slate-900 px-2.5 py-1.5 rounded-xl min-w-0">
              <span className="w-4 h-4 rounded-full bg-white/15 flex items-center justify-center shrink-0"><FaPaintRoller className="w-2.5 h-2.5 text-white" /></span>
              <p className="text-[11px] font-bold text-white truncate leading-none">Painting</p>
            </div>
            <div className="flex items-center gap-1 text-[10px] font-bold text-emerald-600 uppercase bg-emerald-50 px-2.5 py-1.5 rounded-xl border border-emerald-100 shrink-0">
              <FiMapPin className="w-3 h-3" /> {job.address?.city || 'Nearby'}
            </div>
          </div>

          <div className="bg-white rounded-[1.2rem] p-3.5 border border-gray-100 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500" />
            <div className="flex items-start gap-2.5">
              <span className="w-8 h-8 rounded-full bg-indigo-50 flex items-center justify-center shrink-0 border border-gray-100">
                <FaPaintRoller className="w-3.5 h-3.5 text-indigo-500" />
              </span>
              <div className="min-w-0 flex-1">
                <h4 className="text-[15px] font-bold text-gray-900 leading-tight">Home Painting · {job.propertyType || 'Property'}</h4>
                <p className="text-[10px] font-bold text-gray-400 mt-0.5">{job.jobNumber}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 mt-2.5 pt-2.5 border-t border-gray-100">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-full bg-gray-50 flex items-center justify-center shrink-0"><FiUser className="w-3.5 h-3.5 text-gray-400" /></span>
                <div className="min-w-0">
                  <span className="text-[9px] font-bold text-gray-400 block leading-none">Customer</span>
                  <span className="text-[11px] font-bold text-gray-800 truncate block mt-0.5">{firstNameOnly(job.customerName) || 'Customer'}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-full bg-gray-50 flex items-center justify-center shrink-0"><FiUsers className="w-3.5 h-3.5 text-gray-400" /></span>
                <div className="min-w-0">
                  <span className="text-[9px] font-bold text-gray-400 block leading-none">Painters / day</span>
                  <span className="text-[11px] font-bold text-gray-800 block mt-0.5">{job.paintersPlanned || '—'}</span>
                </div>
              </div>
            </div>

            {total > 0 && (
              <div className="flex items-center gap-2 mt-2.5 bg-emerald-50 p-2.5 rounded-xl border border-emerald-100">
                <FaRupeeSign className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="text-[10px] font-bold text-emerald-700 flex-1">Job value</span>
                <span className="text-[12px] font-bold text-emerald-700">{money(total)}</span>
              </div>
            )}
          </div>
        </div>

        <div className="bg-gray-50 rounded-2xl p-3.5 border border-gray-100 mb-2.5 text-xs space-y-2">
          <div className="flex items-start gap-2 min-w-0">
            <FiMapPin className="text-gray-400 w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">Location</p>
              <p className="font-bold text-gray-800 leading-snug line-clamp-2">{address || 'Address N/A'}</p>
            </div>
          </div>
          <div className="flex items-start gap-2 pt-1.5 border-t border-gray-200/60">
            <FiCalendar className="text-gray-400 w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <p className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">Visit days</p>
              <p className="font-bold text-gray-800">{day(job.startDate)}{visits.length > 1 ? ` → ${day(visits[visits.length - 1].date)}` : ''}</p>
              {visits.length > 1 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {visits.slice(0, 6).map((v) => (
                    <span key={v._id || v.dayKey} className="px-1.5 py-0.5 rounded-md bg-white border border-gray-200 text-[10px] font-bold text-gray-600">{day(v.date)}</span>
                  ))}
                  {visits.length > 6 && <span className="px-1.5 py-0.5 rounded-md bg-white border border-gray-200 text-[10px] font-bold text-gray-400">+{visits.length - 6}</span>}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2 mb-3">
          <FiShield className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <p className="text-[10px] font-bold text-emerald-800 leading-none">Advance-backed job · Safe. Verified. Trusted.</p>
        </div>

        <div className="flex gap-2">
          <button
            disabled={!!loading}
            onClick={() => setConfirmDecline(true)}
            className="flex-1 py-3 rounded-xl bg-white hover:bg-red-50 border-2 border-red-200 text-red-500 font-bold text-[10px] uppercase tracking-widest active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            {loading === 'decline' ? '...' : (<><FiX className="w-3.5 h-3.5" /> Decline</>)}
          </button>
          <button
            disabled={!!loading}
            onClick={() => act('accept', onAccept)}
            className="flex-1 py-3 rounded-xl text-white font-bold text-[10px] uppercase tracking-widest shadow-lg active:scale-95 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 bg-slate-900 shadow-slate-300"
          >
            {loading === 'accept' ? 'Processing...' : (<><FiCheck className="w-3.5 h-3.5" /> Accept Job</>)}
          </button>
        </div>
      </div>

      {/* Decline confirmation */}
      {confirmDecline && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-white/95 backdrop-blur-sm rounded-[2rem] px-6 py-8">
          <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mb-4"><FiX className="w-7 h-7 text-red-500" /></div>
          <h3 className="text-lg font-bold text-gray-900 mb-1.5 text-center">Decline this job?</h3>
          <p className="text-xs text-gray-500 text-center mb-6 leading-relaxed">It goes back to admin to give to another partner. You won't be able to undo this.</p>
          <div className="w-full space-y-2.5">
            <button
              disabled={!!loading}
              onClick={() => { setConfirmDecline(false); act('decline', onDecline); }}
              className="w-full py-3 bg-red-500 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all active:scale-95 disabled:opacity-60"
            >
              Yes, Decline
            </button>
            <button onClick={() => setConfirmDecline(false)} className="w-full py-3 bg-gray-50 text-gray-700 rounded-xl font-bold text-xs uppercase tracking-widest transition-all active:scale-95">
              Keep Job
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default function PaintingJobAlert() {
  const socket = useAppNotifications();
  const navigate = useNavigate();
  const [offers, setOffers] = useState([]);
  const minimised = useRef(readMinimised());

  const sync = useCallback(async () => {
    try {
      const res = await listPaintingJobs();
      if (!res?.success) return;
      setOffers((res.data || []).filter((j) => j.status === 'OFFERED' && !minimised.current.has(String(j._id))));
    } catch { /* not a vendor session / offline */ }
  }, []);

  useEffect(() => {
    sync();
    const t = setInterval(sync, 30000);
    return () => clearInterval(t);
  }, [sync]);

  useEffect(() => {
    if (!socket) return undefined;
    const onOffer = () => sync();
    const onTaken = ({ jobId }) => setOffers((list) => list.filter((j) => String(j._id) !== String(jobId)));
    socket.on('painting_job_offered', onOffer);
    socket.on('painting_job_taken', onTaken);
    return () => { socket.off('painting_job_offered', onOffer); socket.off('painting_job_taken', onTaken); };
  }, [socket, sync]);

  useEffect(() => {
    if (offers.length) playAlertRing(true);
    else stopAlertRing();
  }, [offers.length]);
  useEffect(() => () => stopAlertRing(), []);

  const drop = (id) => setOffers((list) => list.filter((j) => String(j._id) !== String(id)));

  const minimise = () => {
    offers.forEach((j) => minimised.current.add(String(j._id)));
    try { sessionStorage.setItem(SEEN_KEY, JSON.stringify([...minimised.current])); } catch { /* ignore */ }
    stopAlertRing();
    setOffers([]);
    toast('Find it under Painting Jobs', { icon: '🎨' });
  };

  const accept = async (job) => {
    try {
      const res = await acceptPaintingJob(job._id);
      if (res.success) {
        toast.success('Painting job accepted!');
        drop(job._id);
        window.dispatchEvent(new Event('vendorJobsUpdated'));
        navigate(`/vendor/painting-jobs?id=${job._id}`);
      }
    } catch (e) {
      toast.error(e?.response?.data?.message || 'This job was just taken by another partner.', { icon: '⚡' });
      drop(job._id);
    }
  };

  const decline = async (job) => {
    try {
      await declinePaintingJob(job._id);
      toast('Job declined', { icon: '👋' });
    } catch { /* already gone */ } finally {
      drop(job._id);
    }
  };

  return (
    <AnimatePresence>
      {offers.length > 0 && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="pj-ui fixed inset-0 z-[200] flex flex-col items-center justify-center bg-black/80 backdrop-blur-md">
          <button onClick={minimise} className="absolute top-6 right-6 z-50 p-2.5 bg-white/10 hover:bg-white/20 backdrop-blur-xl rounded-full text-white transition-all active:scale-95 border border-white/20" title="Minimise">
            <FiMinimize2 className="w-5 h-5" />
          </button>
          {offers.length > 1 ? (
            <div className="w-full overflow-x-auto snap-x snap-mandatory scrollbar-hide flex gap-4 px-8 items-center h-full">
              <div className="flex gap-4 m-auto">
                {offers.map((j) => <PaintingJobCard key={j._id} job={j} onAccept={accept} onDecline={decline} />)}
              </div>
            </div>
          ) : (
            <div className="w-full flex items-center justify-center h-full px-8">
              <PaintingJobCard key={offers[0]._id} job={offers[0]} onAccept={accept} onDecline={decline} />
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

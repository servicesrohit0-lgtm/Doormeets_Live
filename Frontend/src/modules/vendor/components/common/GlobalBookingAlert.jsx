import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { BookingAlertModal } from '../bookings';
import { acceptBooking, rejectBooking, assignWorker } from '../../services/bookingService';
import { getWorkers } from '../../services/workerService';
import { playAlertRing, stopAlertRing } from '../../../../utils/notificationSound';
import { FiMapPin, FiClock, FiCreditCard } from 'react-icons/fi';
import useAppNotifications from '../../../../hooks/useAppNotifications';

// A plain toast.error(message) for the wallet-balance-too-low case rendered as a wall of red
// text with no visual hierarchy — the amount needed and the "what to do next" action were both
// buried in one sentence. This renders the same info (amount, credits, why) with an icon, clear
// hierarchy, and a direct "Recharge Now" action instead.
const showWalletRechargeToast = (errData, navigate) => {
  toast.custom(
    (t) => (
      <div
        className={`max-w-sm w-full bg-white shadow-xl rounded-2xl pointer-events-auto border border-amber-100 overflow-hidden transition-all ${t.visible ? 'animate-in fade-in slide-in-from-top-2' : 'opacity-0'}`}
      >
        <div className="flex items-start gap-3 p-4">
          <div className="shrink-0 w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center">
            <FiCreditCard className="w-5 h-5 text-amber-600" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-gray-900">Low Wallet Balance</p>
            <p className="text-xs text-gray-500 mt-0.5 leading-snug">
              This category needs at least <span className="font-bold text-gray-700">₹{errData.requiredAmount}</span> ({errData.requiredCredits ? Number(errData.requiredCredits).toFixed(2) : ''} credits) in your wallet to accept bookings.
            </p>
            <div className="flex items-center gap-2 mt-3">
              <button
                onClick={() => {
                  toast.dismiss(t.id);
                  navigate('/vendor/wallet/credit-purchase');
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition-colors"
              >
                Recharge Now
              </button>
              <button
                onClick={() => toast.dismiss(t.id)}
                className="px-3 py-1.5 rounded-lg text-gray-500 hover:bg-gray-50 text-xs font-semibold transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      </div>
    ),
    { duration: 8000 }
  );
};

export default function GlobalBookingAlert() {
  const [activeAlertBookings, setActiveAlertBookings] = useState([]);
  const [activeWorkerAlerts, setActiveWorkerAlerts] = useState([]);
  const [activeRescheduleAlerts, setActiveRescheduleAlerts] = useState([]);
  const [activeConsultationAlerts, setActiveConsultationAlerts] = useState([]);
  const ignoredBookingIds = useRef(new Set());
  const navigate = useNavigate();
  const location = useLocation();
  // Read inside the heartbeat's setInterval callback below (which only ever runs the one closure
  // captured on mount) so it always sees the CURRENT route without re-creating the interval on
  // every navigation.
  const pathRef = useRef(location.pathname);
  const socket = useAppNotifications();

  const [maxSearchTime, setMaxSearchTime] = useState(1);
  // "Assign" only makes sense when there's an active worker to assign the job TO — a vendor with
  // no registered workers self-performs every job, so their incoming-request popup should offer
  // only Accept/Reject. Checked once per session; a vendor adding their first worker mid-session
  // will see Assign appear from their next incoming request.
  const [hasActiveWorkers, setHasActiveWorkers] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await getWorkers();
        const list = res?.workers || res?.data || (Array.isArray(res) ? res : []);
        const activeCount = Array.isArray(list) ? list.filter((w) => w.isActive !== false).length : 0;
        if (!cancelled) setHasActiveWorkers(activeCount > 0);
      } catch {
        // No workers endpoint access / request failed — default to no Assign option rather than
        // risk offering it to a vendor who turns out to have nobody to assign to.
        if (!cancelled) setHasActiveWorkers(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    pathRef.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    // 1. Logic to sync with localStorage and Server (always polls now — see note below)
    const syncAlerts = async () => {
      try {
        const now = Date.now();
        let pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');

        // Sync with Server API on every heartbeat to catch any booking the socket missed (page
        // just loaded, brief reconnect, backgrounded tab, etc). This used to only poll ~20% of
        // ticks (Math.random() > 0.8), so within one 60s booking wave there was roughly a 1-in-4
        // chance NONE of the polls fired at all — a missed socket event could go completely
        // undetected until the wave moved on, which is exactly the "pop-up sometimes doesn't
        // show up" glitch. Polling every 5s (see heartbeat interval below) is cheap enough to run
        // unconditionally and guarantees detection well within the wave window.
        const token = localStorage.getItem('vendorAccessToken') || sessionStorage.getItem('vendorAccessToken');
        const vendorData = JSON.parse(localStorage.getItem('vendorData') || '{}');
        const isApproved = vendorData.approvalStatus?.toLowerCase() === 'approved';
        if (token && isApproved) {
          try {
            const { getBookings } = await import('../../services/bookingService');
            const response = await getBookings();
            if (response.success && response.data) {
              const vId = String(vendorData._id || vendorData.id);

              const serverJobs = response.data
                .filter(b => {
                  const status = b.status?.toLowerCase();
                  if (status !== 'searching' && status !== 'requested') return false;
                  if (b.vendorId && String(b.vendorId?._id || b.vendorId) === vId) return true;
                  const inNotified = Array.isArray(b.notifiedVendors)
                    && b.notifiedVendors.some(id => String(id) === vId);
                  const inPotential = Array.isArray(b.potentialVendors)
                    && b.potentialVendors.some(pv => String(pv.vendorId?._id || pv.vendorId) === vId);
                  return inNotified || inPotential;
                })
                .map(b => ({
                  ...b,
                  id: b._id || b.id,
                  serviceType: b.serviceName || b.serviceId?.title,
                  customerName: b.userId?.name || 'Customer',
                  assignedByAdmin: b.assignedByAdmin || false,
                  expiresAt: b.expiresAt,
                  createdAt: b.createdAt
                }));

              const existingIds = new Set(pendingJobs.map(j => String(j.id || j._id)));
              let updated = false;
              serverJobs.forEach(sj => {
                // A booking this vendor already declined stays 'searching' on the server —
                // correctly, so it can still reach other vendors — but that meant this same
                // poll kept re-adding it straight back into THIS vendor's own popup every 5s,
                // since declining only cleared it from pendingJobs, which this loop is the one
                // repopulating. ignoredBookingIds is the vendor's own explicit "I'm done with
                // this one" list (set in handleRemoveBooking) and must be checked here too.
                if (!existingIds.has(String(sj.id)) && !ignoredBookingIds.current.has(String(sj.id))) {
                  pendingJobs.unshift(sj);
                  updated = true;
                }
              });

              // Prune the other direction too: a pendingJob whose booking is no longer in this
              // fresh, authoritative serverJobs list (cancelled by the user/admin, taken by
              // another vendor, or otherwise no longer searching/requested for this vendor) has
              // to come down even if the live 'removeVendorBooking' socket event that should have
              // done this was missed (brief disconnect, backgrounded tab, reconnect gap — the
              // exact scenarios the comment above already accounts for on the ADD side). Without
              // this, a cancelled booking's popup just sat there until its own local countdown
              // ran out, up to a full wave duration later, looking like cancelling did nothing.
              const serverJobIds = new Set(serverJobs.map(sj => String(sj.id)));
              const beforePrune = pendingJobs.length;
              pendingJobs = pendingJobs.filter((job) => {
                const jid = String(job.id || job._id);
                if (serverJobIds.has(jid)) return true;
                // Only prune a job old enough that it should already have been picked up by a
                // prior poll if it were still active — never race a job added by THIS SAME
                // request (e.g. an admin-assigned one whose 'requested' status briefly lags on
                // the read replica) or one just added by the live socket path a moment ago.
                const started = new Date(job.createdAt || job.assignedAt || now).getTime();
                return (now - started) < 4000;
              });
              if (pendingJobs.length !== beforePrune) {
                updated = true;
              }

              if (updated) localStorage.setItem('vendorPendingJobs', JSON.stringify(pendingJobs));
            }
          } catch (e) { console.error("Server sync error:", e); }
        }

        const validJobs = pendingJobs.filter(job => {
          // This tick's `pendingJobs` was read from localStorage before the `await` above — if a
          // 'booking_taken'/removeVendorBooking socket event landed and cleared this same booking
          // out of ignoredBookingIds/state WHILE that await was in flight, this stale snapshot
          // still has it. Without this check, the unconditional setActiveAlertBookings(validJobs)
          // below would stomp the just-cleared state and resurrect a dismissed popup + ring.
          if (ignoredBookingIds.current.has(String(job.id || job._id))) return false;
          if (job.expiresAt) return new Date(job.expiresAt).getTime() > now;
          const started = new Date(job.createdAt || job.assignedAt || now).getTime();
          return (now - started) < (maxSearchTime * 60 * 1000);
        });

        setActiveAlertBookings(validJobs);
        if (validJobs.length !== pendingJobs.length) {
          localStorage.setItem('vendorPendingJobs', JSON.stringify(validJobs));
        }

      } catch (err) {
        console.error('syncAlerts error:', err);
      }
    };

    // 2. Foreground Sync: Sync immediately when vendor resumes app
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncAlerts();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Fetch global config for accurate timer
    const fetchConfig = async () => {
      const token = localStorage.getItem('vendorAccessToken') || sessionStorage.getItem('vendorAccessToken');
      const vendorData = JSON.parse(localStorage.getItem('vendorData') || '{}');
      const isApproved = vendorData.approvalStatus?.toLowerCase() === 'approved';
      if (!token || !isApproved) return;

      const cachedMaxSearchTime = sessionStorage.getItem('vendor_max_search_time');
      if (cachedMaxSearchTime) {
        setMaxSearchTime(Number(cachedMaxSearchTime) || 1);
        return;
      }

      try {
        const { vendorDashboardService } = await import('../../services/dashboardService');
        const response = await vendorDashboardService.getDashboardStats();
        if (response.success && response.data.config) {
          const maxTime = response.data.config.maxSearchTime || 1;
          setMaxSearchTime(maxTime);
          sessionStorage.setItem('vendor_max_search_time', String(maxTime));
        }
      } catch (error) {
        console.error('Failed to fetch config for GlobalAlert:', error);
      }
    };

    syncAlerts();
    fetchConfig();

    // 3. Heartbeat: Periodic sync (with tab visibility check to save network and CPU). 5s keeps
    // the worst-case detection latency for a missed socket event well inside the 60s wave window.
    // While the vendor is actually on a specific booking's detail page (mid-job — reaching,
    // uploading work-done photos, collecting payment) this same full-list request was firing
    // every 5s alongside that page's own booking/bill/save calls, competing for the same backend
    // capacity and making an already-slow action feel even slower. Throttled to every ~20s there
    // instead — still well inside the 60s wave window for catching a missed new-offer socket
    // event, just not fighting for bandwidth during an in-progress job's own critical requests.
    let tick = 0;
    const heartbeat = setInterval(() => {
      tick += 1;
      const onBookingDetailPage = /^\/(vendor|worker)\/booking\/[^/]+$/.test(pathRef.current || '');
      if (onBookingDetailPage && tick % 4 !== 0) return;
      syncAlerts();
    }, 5000);

    // Listen for custom dashboard events from SocketContext
    const handleShowAlert = (e) => {
      if (e.detail) {
        setActiveAlertBookings(prev => {
          const bId = String(e.detail.id || e.detail._id);
          if (prev.find(b => String(b.id || b._id) === bId)) return prev;
          return [e.detail, ...prev];
        });
      }
    };

    const handleRemoveBooking = (e) => {
      if (e.detail?.id) {
        const idToRemove = String(e.detail.id);
        ignoredBookingIds.current.add(idToRemove);
        setActiveAlertBookings(prev => prev.filter(b => String(b.id || b._id) !== idToRemove));
      }
    };

    // Painting consultation real-time listener
    const handlePaintingConsultationAlert = (e) => {
      if (e.detail) {
        setActiveConsultationAlerts(prev => {
          const cId = String(e.detail.consultationId);
          if (prev.find(c => String(c.consultationId) === cId)) return prev;
          return [e.detail, ...prev];
        });
      }
    };

    const handleWorkerAlert = (e) => {
      if (e.detail) {
        setActiveWorkerAlerts(prev => {
          const wId = String(e.detail.id || e.detail._id);
          if (prev.find(w => String(w.id || w._id) === wId)) return prev;
          return [e.detail, ...prev];
        });
      }
    };

    window.addEventListener('showDashboardBookingAlert', handleShowAlert);
    window.addEventListener('removeVendorBooking', handleRemoveBooking);
    window.addEventListener('showPaintingConsultationAlert', handlePaintingConsultationAlert);
    window.addEventListener('showWorkerJobAlert', handleWorkerAlert);

    return () => {
      window.removeEventListener('showDashboardBookingAlert', handleShowAlert);
      window.removeEventListener('removeVendorBooking', handleRemoveBooking);
      window.removeEventListener('showPaintingConsultationAlert', handlePaintingConsultationAlert);
      window.removeEventListener('showWorkerJobAlert', handleWorkerAlert);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(heartbeat);
    };
  }, []);

  useEffect(() => {
    if (!socket) return;
    const handleRescheduleRequest = (data) => {
      setActiveRescheduleAlerts(prev => {
        const bId = String(data.bookingId);
        if (prev.find(b => String(b.bookingId) === bId)) return prev;
        return [data, ...prev];
      });
    };
    socket.on('reschedule_request', handleRescheduleRequest);
    return () => socket.off('reschedule_request', handleRescheduleRequest);
  }, [socket]);

  // Effect to manage sound based on pending bookings
  useEffect(() => {
    const hasActiveAlerts =
      activeAlertBookings.length > 0 ||
      activeConsultationAlerts.length > 0 ||
      activeWorkerAlerts.length > 0 ||
      activeRescheduleAlerts.length > 0;

    if (hasActiveAlerts) {
      playAlertRing(true); // Always loop for vendor/worker until actioned
    } else {
      stopAlertRing();
    }
  }, [activeAlertBookings.length, activeConsultationAlerts.length, activeWorkerAlerts.length, activeRescheduleAlerts.length]);

  // Clean up sound on component unmount
  useEffect(() => {
    return () => {
      stopAlertRing();
    };
  }, []);

  const handleAcceptConsultation = async (id) => {
    try {
      const { acceptConsultation } = await import('../../services/paintingConsultationService');
      await acceptConsultation(id);
      toast.success('Consultation Request Accepted!');
      setActiveConsultationAlerts(prev => prev.filter(c => String(c.consultationId) !== String(id)));
      navigate('/vendor/painting-consultations');
    } catch (err) {
      toast.error('Failed to accept consultation');
    }
  };

  const handleDeclineConsultation = async (id) => {
    try {
      const { declineConsultation } = await import('../../services/paintingConsultationService');
      await declineConsultation(id);
      toast.success('Consultation Request Declined');
    } catch (err) {
      console.error(err);
    } finally {
      setActiveConsultationAlerts(prev => prev.filter(c => String(c.consultationId) !== String(id)));
    }
  };

  // Was missing activeWorkerAlerts/activeRescheduleAlerts — a worker who only had a job-assignment
  // alert (no vendor booking/consultation alert queued) hit this early return every time, so the
  // component rendered nothing at all even though the alert sound (SocketContext, independent of
  // this component) was already playing and activeWorkerAlerts was correctly populated below.
  if (activeAlertBookings.length === 0 && activeConsultationAlerts.length === 0 && activeWorkerAlerts.length === 0 && activeRescheduleAlerts.length === 0) return null;

  // A vendor whose popup for a booking someone else just accepted didn't get removed in time
  // (the live 'booking_taken' socket event was missed — brief disconnect, backgrounded app,
  // reconnect gap — or simply lost the race with this tap by a fraction of a second) hits the
  // acceptBooking/assignWorker call below and gets this 409/400 back from the server, which
  // — being the actual source of truth — now KNOWS for certain the job is gone. Previously this
  // just showed an error toast and left the popup sitting there, so the vendor could tap Accept
  // again and again on a job they could never get, with no visible way to make it go away. This
  // treats that specific rejection exactly like the real-time 'booking_taken' event: dismiss it.
  const dismissTakenBooking = (id) => {
    const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
    const updated = pendingJobs.filter(b => String(b.id || b._id) !== String(id));
    localStorage.setItem('vendorPendingJobs', JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('removeVendorBooking', { detail: { id } }));
    setActiveAlertBookings(prev => prev.filter(b => String(b.id || b._id) !== String(id)));
    window.dispatchEvent(new Event('vendorJobsUpdated'));
    window.dispatchEvent(new Event('vendorStatsUpdated'));
  };

  return (
    <>
      {activeAlertBookings.length > 0 && (
        <BookingAlertModal
          isOpen={activeAlertBookings.length > 0}
          bookings={activeAlertBookings}
          maxSearchTimeMins={maxSearchTime}
          onAccept={async (id, price, note) => {
            try {
              if (price) {
                const { submitBid } = await import('../../services/bookingService');
                await submitBid(id, price, note);
                toast.success('Quote sent successfully!');
              } else {
                await acceptBooking(id);
                toast.success('Job accepted successfully!');
                navigate(`/vendor/booking/${id}`);
              }

              // Remove from local storage
              const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
              const updated = pendingJobs.filter(b => String(b.id || b._id) !== String(id));
              localStorage.setItem('vendorPendingJobs', JSON.stringify(updated));

              // Dispatch remove event
              window.dispatchEvent(new CustomEvent('removeVendorBooking', { detail: { id } }));
              setActiveAlertBookings(prev => prev.filter(b => String(b.id || b._id) !== String(id)));

              window.dispatchEvent(new Event('vendorJobsUpdated'));
              window.dispatchEvent(new Event('vendorStatsUpdated'));
            } catch (e) {
              if (e.response?.data?.code === 'WALLET_RECHARGE_REQUIRED') {
                showWalletRechargeToast(e.response.data, navigate);
              } else if (e.response?.data?.code === 'BOOKING_ALREADY_TAKEN' || e.response?.status === 409) {
                toast.error(e.response?.data?.message || 'This job was just taken by another vendor.', { icon: '⚡' });
                dismissTakenBooking(id);
              } else {
                toast.error(e.response?.data?.message || 'Failed to claim job');
              }
            }
          }}
          // Undefined (not just a no-op) when the vendor has nobody to assign to — BookingAlertModal
          // only renders the Assign button at all when this prop is present, so a vendor with no
          // active workers gets the plain Accept/Reject popup this request calls for.
          onAssign={!hasActiveWorkers ? undefined : async (id) => {
            try {
              await acceptBooking(id);

              // Remove from local storage
              const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
              const updated = pendingJobs.filter(b => String(b.id || b._id) !== String(id));
              localStorage.setItem('vendorPendingJobs', JSON.stringify(updated));

              // Dispatch remove event
              window.dispatchEvent(new CustomEvent('removeVendorBooking', { detail: { id } }));
              setActiveAlertBookings(prev => prev.filter(b => String(b.id || b._id) !== String(id)));

              window.dispatchEvent(new Event('vendorJobsUpdated'));
              window.dispatchEvent(new Event('vendorStatsUpdated'));
              toast.success('Job claimed! Redirecting to assign...');
              navigate(`/vendor/booking/${id}/assign-worker`);
            } catch (e) {
              if (e.response?.data?.code === 'WALLET_RECHARGE_REQUIRED') {
                showWalletRechargeToast(e.response.data, navigate);
              } else if (e.response?.data?.code === 'BOOKING_ALREADY_TAKEN' || e.response?.status === 409) {
                toast.error(e.response?.data?.message || 'This job was just taken by another vendor.', { icon: '⚡' });
                dismissTakenBooking(id);
              } else {
                toast.error(e.response?.data?.message || 'Failed to claim job');
              }
            }
          }}
          onReject={async (id) => {
            try {
              // Reject is often silent or via reject api
              await rejectBooking(id);
            } catch (error) {
              console.error("Failed to reject job via API, removing locally");
            } finally {
              const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
              const updated = pendingJobs.filter(b => String(b.id || b._id) !== String(id));
              localStorage.setItem('vendorPendingJobs', JSON.stringify(updated));

              window.dispatchEvent(new CustomEvent('removeVendorBooking', { detail: { id } }));
              setActiveAlertBookings(prev => prev.filter(b => String(b.id || b._id) !== String(id)));

              window.dispatchEvent(new Event('vendorJobsUpdated'));
            }
          }}
        />
      )}

      {/* Painting Consultation Live Alert Modal Overlay */}
      {activeConsultationAlerts.map((consultation) => (
        <div key={consultation.consultationId} className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border-2 border-orange-500 animate-bounce-short">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 bg-orange-100 rounded-full flex items-center justify-center text-orange-600">
                <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"/>
                  <path d="M12 6v12M6 12h12"/>
                </svg>
              </div>
              <div>
                <span className="bg-orange-100 text-orange-700 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full">New Consultation Request</span>
                <h3 className="text-lg font-bold text-gray-900 mt-1 flex items-center gap-1.5">
                  <svg className="w-5 h-5 text-orange-500 animate-pulse" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                    <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
                  </svg>
                  Painting Inquiry
                </h3>
              </div>
            </div>

            <div className="bg-gray-50 rounded-xl p-4 space-y-3 mb-6 border border-gray-100 text-sm">
              <div className="flex justify-between items-center">
                <span className="text-gray-400 font-medium">BHK Type</span>
                <span className="font-bold text-gray-800">{consultation.propertyType}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-400 font-medium">Customer</span>
                <span className="font-bold text-gray-800">{consultation.customerName}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-400 font-medium">Location</span>
                <span className="font-bold text-gray-800 flex items-center gap-1">
                  <FiMapPin className="text-sm text-orange-500" />
                  {consultation.city}
                </span>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => handleAcceptConsultation(consultation.consultationId)}
                className="flex-1 py-3 bg-orange-500 hover:bg-orange-600 active:scale-95 text-white font-bold rounded-xl transition-all shadow-md shadow-orange-200"
              >
                Accept Request
              </button>
              <button
                onClick={() => handleDeclineConsultation(consultation.consultationId)}
                className="px-4 py-3 border-2 border-gray-200 text-gray-500 font-semibold rounded-xl hover:bg-gray-50 active:scale-95 transition-all"
              >
                Decline
              </button>
            </div>
          </div>
        </div>
      ))}

      {/* Worker Job Live Alert Modal Overlay */}
      {activeWorkerAlerts.map((job) => (
        <div key={job.id || job._id} className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border-2 border-indigo-500 animate-bounce-short">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 bg-indigo-100 rounded-full flex items-center justify-center text-indigo-600">
                <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"/>
                  <path d="M12 6v12M6 12h12"/>
                </svg>
              </div>
              <div>
                <span className="bg-indigo-100 text-indigo-700 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full">New Job Assigned!</span>
                <h3 className="text-lg font-bold text-gray-900 mt-1 flex items-center gap-1.5">
                  Action Required
                </h3>
              </div>
            </div>

            <div className="bg-gray-50 rounded-xl p-4 space-y-3 mb-6 border border-gray-100 text-sm">
              <div className="flex justify-between items-center">
                <span className="text-gray-400 font-medium">Service</span>
                <span className="font-bold text-gray-800">{job.serviceType}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-400 font-medium">Customer</span>
                <span className="font-bold text-gray-800">{job.customerName}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-400 font-medium">Address</span>
                <span className="font-bold text-gray-800 truncate max-w-[180px]">{job.location?.address}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-400 font-medium">Amount</span>
                <span className="font-bold text-green-600">₹{job.price}</span>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => {
                  stopAlertRing();
                  setActiveWorkerAlerts(prev => prev.filter(w => String(w.id || w._id) !== String(job.id || job._id)));
                  navigate(`/worker/booking/${job.id || job._id}`);
                }}
                className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-bold rounded-xl transition-all shadow-md shadow-indigo-200"
              >
                View Details
              </button>
              <button
                onClick={() => {
                  stopAlertRing();
                  setActiveWorkerAlerts(prev => prev.filter(w => String(w.id || w._id) !== String(job.id || job._id)));
                }}
                className="px-4 py-3 border-2 border-gray-200 text-gray-500 font-semibold rounded-xl hover:bg-gray-50 active:scale-95 transition-all"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      ))}

      {/* Reschedule Alert Modal Overlay */}
      {activeRescheduleAlerts.map((reschedule) => (
        <div key={reschedule.bookingId} className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border-2 border-brand animate-bounce-short">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 bg-brand/10 rounded-full flex items-center justify-center text-brand">
                <FiClock className="w-6 h-6" />
              </div>
              <div>
                <span className="bg-brand/10 text-brand text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full">Reschedule Request</span>
                <h3 className="text-lg font-bold text-gray-900 mt-1 flex items-center gap-1.5">
                  Action Required
                </h3>
              </div>
            </div>

            <div className="bg-gray-50 rounded-xl p-4 space-y-3 mb-6 border border-gray-100 text-sm">
              <div className="text-center text-gray-600 font-medium">
                {reschedule.message}
              </div>
              <div className="flex justify-between items-center border-t border-gray-200 pt-2">
                <span className="text-gray-400 font-medium">Old Time</span>
                <span className="font-bold text-red-500 line-through">{reschedule.oldScheduledTime}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-gray-400 font-medium">New Time</span>
                <span className="font-bold text-green-600">{reschedule.newScheduledTime}</span>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={async () => {
                  try {
                    const api = (await import('../../../../services/api')).default;
                    await api.post(`/vendors/bookings/${reschedule.bookingId}/reschedule/accept`);
                    toast.success('Reschedule accepted!');
                    setActiveRescheduleAlerts(prev => prev.filter(a => String(a.bookingId) !== String(reschedule.bookingId)));
                    window.dispatchEvent(new Event('vendorJobsUpdated'));
                  } catch (e) {
                    toast.error('Failed to accept reschedule');
                  }
                }}
                className="flex-1 py-3 bg-brand hover:bg-brand-light active:scale-95 text-white font-bold rounded-xl transition-all shadow-md"
              >
                Accept New Time
              </button>
              <button
                onClick={async () => {
                  try {
                    const api = (await import('../../../../services/api')).default;
                    await api.post(`/vendors/bookings/${reschedule.bookingId}/reschedule/reject`);
                    toast.success('Reschedule rejected. Job unassigned.');
                    setActiveRescheduleAlerts(prev => prev.filter(a => String(a.bookingId) !== String(reschedule.bookingId)));
                    window.dispatchEvent(new Event('vendorJobsUpdated'));
                  } catch (e) {
                    toast.error('Failed to reject reschedule');
                  }
                }}
                className="px-4 py-3 border-2 border-gray-200 text-gray-500 font-semibold rounded-xl hover:bg-gray-50 active:scale-95 transition-all"
              >
                Reject & Unassign
              </button>
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

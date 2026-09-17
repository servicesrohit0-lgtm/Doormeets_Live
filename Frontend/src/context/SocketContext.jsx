import React, { createContext, useContext, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import { motion, useMotionValue, useTransform } from 'framer-motion';
import { toast } from 'react-hot-toast';
import { playNotificationSound, isSoundEnabled, playAlertRing } from '../utils/notificationSound';
import { registerFCMToken } from '../services/pushNotificationService';
import api from '../services/api';

const SwipeableNotification = ({ t, data, onClick }) => {
  const x = useMotionValue(0);
  const opacity = useTransform(x, [-200, 0, 200], [0, 1, 0]);

  return (
    <motion.div
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      style={{ x, opacity }}
      onDragEnd={(e, { offset, velocity }) => {
        const swipe = Math.abs(offset.x) * velocity.x;
        if (Math.abs(offset.x) > 80) { // Threshold
          toast.dismiss(t.id);
        }
      }}
      initial={{ opacity: 0, y: -20, scale: 0.9 }}
      animate={{
        opacity: t.visible ? 1 : 0,
        y: t.visible ? 0 : -20,
        scale: t.visible ? 1 : 0.95
      }}
      transition={{ type: "spring", stiffness: 400, damping: 25 }}
      whileTap={{ scale: 0.98 }}
      className="max-w-md w-full bg-white/95 backdrop-blur-sm shadow-2xl rounded-2xl pointer-events-auto flex ring-1 ring-gray-900/5 cursor-pointer dark:bg-gray-800 dark:ring-gray-700"
      onClick={onClick}
    >
      <div className="flex-1 w-0 p-4">
        <div className="flex items-start">
          <div className="flex-shrink-0 pt-0.5">
            <div className="h-10 w-10 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center text-white shadow-md">
              <span className="text-lg">🔔</span>
            </div>
          </div>
          <div className="ml-3 flex-1">
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              {data.title}
            </p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400 line-clamp-2">
              {data.message}
            </p>
          </div>
        </div>
      </div>
      <div className="flex border-l border-gray-200 dark:border-gray-700">
        <button
          onClick={(e) => {
            e.stopPropagation();
            toast.dismiss(t.id);
          }}
          className="w-full border border-transparent rounded-none rounded-r-2xl p-4 flex items-center justify-center text-sm font-medium text-gray-400 hover:text-gray-500 focus:outline-none"
        >
          ✕
        </button>
      </div>
    </motion.div>
  );
};

const SocketContext = createContext(null);

const SOCKET_URL = import.meta.env.VITE_API_BASE_URL?.replace(/\/api$/, '') || 'http://localhost:5000';

export const SocketProvider = ({ children }) => {
  const [socket, setSocket] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();

  // Determine user type based on path
  const getUserType = (path) => {
    if (path.startsWith('/vendor')) return 'vendor';
    if (path.startsWith('/worker')) return 'worker';
    if (path.startsWith('/admin')) return 'admin';
    if (path.startsWith('/user')) return 'user';
    return null;
  };

  const userType = getUserType(location.pathname);

  useEffect(() => {
    if (!userType) {
      if (socket) {
        socket.disconnect();
        setSocket(null);
      }
      return;
    }

    let tokenKey = 'accessToken';
    switch (userType) {
      case 'vendor':
        tokenKey = 'vendorAccessToken';
        break;
      case 'worker':
        tokenKey = localStorage.getItem('workerAccessToken') ? 'workerAccessToken' : 'vendorAccessToken';
        break;
      case 'admin':
        tokenKey = 'adminAccessToken';
        break;
      case 'user':
      default:
        tokenKey = 'accessToken';
        break;
    }

    const token = localStorage.getItem(tokenKey);
    // If no token, we don't connect
    if (!token) {
      if (socket) {
        socket.disconnect();
        setSocket(null);
      }
      return;
    }

    // Reuse existing socket if userType hasn't changed (effectively) is handled by React deps
    // But basic useEffect will re-run if dependencies change.
    // userType changes -> re-run.

    // Disconnect previous if any
    if (socket) {
      // Optimization: if we are already connected with same token/auth, maybe don't reconnect?
      // But determining that is hard. Simpler to reconnect.
      socket.disconnect();
    }

    // Use HTTP URL for socket.io client - it handles WS upgrade automatically
    const socketBaseUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\/api$/, '') || 'http://localhost:5000';

    const newSocket = io(socketBaseUrl, {
      auth: {
        token: token
      },
      transports: ['polling', 'websocket'], // Try polling first for reliability
      path: '/socket.io/',
      secure: socketBaseUrl.startsWith('https'),
      rejectUnauthorized: false,
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
      autoConnect: true
    });

    setSocket(newSocket);

    // Only force-refresh the FCM token on this socket's FIRST connect — every subsequent
    // 'connect' (i.e. every auto-reconnect after a network blip) hits the cheap localStorage-
    // cached path instead. 'connect' fires on every reconnect, not just the initial one, and
    // forceUpdate=true previously ran the full chain (service-worker update fetch + Firebase
    // getToken + a backend POST) on EVERY one of them — on a flaky mobile connection that cycled
    // roughly every 2.5-7.5s (the socket.io backoff window), this was real un-debounced main-
    // thread work repeating often enough to look like the page "blinking".
    let hasForcedFcmRefresh = false;

    newSocket.on('connect', () => {
      // console.log(`✅ ${userType.toUpperCase()} App Socket connected`);

      // Register FCM token for push notifications (on page load/refresh)
      if (userType && token) {
        // console.log(`[SocketContext] Registering FCM token for ${userType}...`);
        const shouldForce = !hasForcedFcmRefresh;
        hasForcedFcmRefresh = true; // set synchronously, before the async call, so two rapid
        // reconnects in a row (before the first registerFCMToken call even resolves) can't both
        // see shouldForce=true and double up the expensive path.
        registerFCMToken(userType, shouldForce).then((fcmToken) => {
          if (fcmToken) {
            // console.log(`[SocketContext] ✅ FCM token registered for ${userType}`);
          } else {
            // console.log(`[SocketContext] ⚠️ FCM token registration returned null for ${userType}`);
          }
        }).catch((err) => {
          // console.error(`[SocketContext] ❌ FCM token registration failed for ${userType}:`, err);
        });
      }

      // Join appropriate socket room
      if (userType === 'vendor' || userType === 'worker') {
        let profileData = {};
        const isWorker = userType === 'worker';
        const storageKey = isWorker ? 'workerData' : 'vendorData';
        try { profileData = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch (e) { /* corrupted */ }
        const profileId = profileData.id || profileData._id;
        if (profileId) {
          newSocket.emit(isWorker ? 'join_worker_room' : 'join_vendor_room', profileId);
        }
      } else if (userType === 'admin') {
        let adminData = {};
        try { adminData = JSON.parse(localStorage.getItem('adminData') || '{}') || {}; } catch (e) { /* corrupted */ }
        const adminId = adminData.id || adminData._id;
        if (adminId) {
          newSocket.emit('join_admin_room', adminId);
        }
      }
    });

    newSocket.on('disconnect', () => {
      // console.log(`❌ ${userType.toUpperCase()} App Socket disconnected`);
    });

    newSocket.on('connect_error', (err) => {
      // Silently handle typical connection errors to avoid spam, or log only critical ones
      // console.error(`Socket connection error (${userType}):`, err);
    });

    // Listen for generic notifications
    newSocket.on('notification', (data) => {
      // Skip the generic toast only for the two notifications that already have their own
      // dedicated in-app popup (user: worker_assigned; worker: their "New Job Assigned" job
      // alert modal — see GlobalBookingAlert's showWorkerJobAlert) — a toast on top would just
      // duplicate that. This used to be `data.title?.includes('Assigned')`, a substring match
      // broad enough to also silently eat completely unrelated notifications whose title happens
      // to contain the word "Assigned" — e.g. admin's "📚 Retraining Assigned" (Training →
      // Vendor Attempts → Retrain Zone) and painting's "🎨 Vendor Assigned!", neither of which has
      // any other UI surfacing them, so vendors never saw those at all while online in the app.
      const SUPPRESSED_EXACT_TITLES = new Set(['Service Provider Assigned', 'New Job Assigned']);
      if (data.type === 'worker_assigned' || SUPPRESSED_EXACT_TITLES.has(data.title)) {
        return;
      }

      if (isSoundEnabled(userType)) {
        playNotificationSound();
      }

      // Police verification notifications — use unique ID so they are not overwritten
      const isVerificationNotif = data.type === 'police_verification_approved' || data.type === 'police_verification_rejected';
      const toastId = isVerificationNotif
        ? `verif-notif-${Date.now()}`
        : 'socket-notification';

      // Show custom toast for all notifications
      toast.custom((t) => (
        <SwipeableNotification
          t={t}
          data={data}
          onClick={() => {
            toast.dismiss(t.id);
            // For verification notifications, don't navigate to booking
            if (!isVerificationNotif && data.relatedId) {
              if (userType === 'vendor') navigate(`/vendor/booking/${data.relatedId}`);
              // Worker routes are mounted as /worker/booking/:id (WorkerRoutes.jsx) — there is no
              // /worker/job/:id route, so this tap used to land on a blank screen.
              else if (userType === 'worker') navigate(`/worker/booking/${data.relatedId}`);
              else navigate(`/user/booking/${data.relatedId}`);
            }
          }}
        />
      ), {
        id: toastId,
        duration: isVerificationNotif ? 8000 : 3500,
        position: 'top-right'
      });

      // Dispatch update events to refresh UI components
      if (userType === 'worker') {
        window.dispatchEvent(new Event('workerJobsUpdated'));
        window.dispatchEvent(new Event('workerNotificationsUpdated'));
      }
      if (userType === 'vendor') {
        window.dispatchEvent(new Event('vendorJobsUpdated'));
        window.dispatchEvent(new Event('vendorNotificationsUpdated'));
        window.dispatchEvent(new Event('vendorStatsUpdated'));
      }
      if (userType === 'user') {
        window.dispatchEvent(new Event('userBookingsUpdated'));
      }
    });

    // Listen for real-time booking updates
    newSocket.on('booking_updated', (data) => {
      // console.log('Booking Updated:', data);
      if (userType === 'user') window.dispatchEvent(new Event('userBookingsUpdated'));
      if (userType === 'vendor') window.dispatchEvent(new Event('vendorJobsUpdated'));
      if (userType === 'worker') window.dispatchEvent(new Event('workerJobsUpdated'));
    });


    // Listen for special Vendor Booking Requests
    if (userType === 'vendor') {
      newSocket.on('new_booking_request', (data) => {
        // console.log('🚨 New Booking Request Alert:', data);

        // Play urgent alert ring (loop continuously until actioned or expired)
        playAlertRing(true);

        // Save to localStorage for the Alert screen and Dashboard to read
        // Note: Even though we are moving to backend, keeping this for immediate UI responsiveness before potential refresh lag
        const newJob = {
          id: data.bookingId,
          serviceType: data.serviceName,
          customerName: data.customerName,
          customerPhone: data.customerPhone,
          location: {
            address: data.address?.addressLine1 || 'Location shared',
            distance: data.distance ? `${data.distance.toFixed(1)} km` : 'Near you'
          },
          price: data.price,
          vendorEarnings: data.vendorEarnings,
          deductionAmount: data.deductionAmount,
          requiredCredits: data.requiredCredits,
          bookedItems: data.bookedItems || [],
          serviceCategory: data.serviceCategory,
          brandName: data.brandName,
          brandIcon: data.brandIcon,
          categoryIcon: data.categoryIcon,
          scheduledDate: data.scheduledDate,
          scheduledTime: data.scheduledTime,
          timeSlot: {
            date: new Date(data.scheduledDate).toLocaleDateString(),
            time: data.scheduledTime
          },
          status: 'requested',
          bookingStatus: data.status,
          assignedByAdmin: data.assignedByAdmin || false,
          createdAt: data.createdAt || new Date().toISOString(),
          expiresAt: data.expiresAt
        };

        const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
        if (!pendingJobs.find(job => job.id === newJob.id)) {
          pendingJobs.unshift(newJob);
          localStorage.setItem('vendorPendingJobs', JSON.stringify(pendingJobs));

          // Update stats
          const stats = JSON.parse(localStorage.getItem('vendorStats') || '{}');
          stats.pendingAlerts = (stats.pendingAlerts || 0) + 1;
          localStorage.setItem('vendorStats', JSON.stringify(stats));
        }

        // Notify app components to refresh
        window.dispatchEvent(new Event('vendorJobsUpdated'));
        window.dispatchEvent(new Event('vendorStatsUpdated'));
        window.dispatchEvent(new Event('vendorNotificationsUpdated'));

        // Always show the global alert instead of navigating
        const event = new CustomEvent('showDashboardBookingAlert', { detail: newJob });
        window.dispatchEvent(event);

        try {
          newSocket.emit('booking_alert_received', { bookingId: data.bookingId });
        } catch (ackErr) {
          console.warn('booking_alert_received emit failed:', ackErr);
        }
      });

      // Listen for booking_taken - when another vendor accepts a job
      newSocket.on('booking_taken', (data) => {
        // console.log('⚡ Booking taken by another vendor:', data);
        const takenBookingId = String(data.bookingId);

        // Remove from localStorage
        const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
        const updatedPending = pendingJobs.filter(job => {
          const jobId = String(job.id || job._id);
          return jobId !== takenBookingId;
        });
        localStorage.setItem('vendorPendingJobs', JSON.stringify(updatedPending));

        // Update stats
        const stats = JSON.parse(localStorage.getItem('vendorStats') || '{}');
        if (stats.pendingAlerts > 0) {
          stats.pendingAlerts = Math.max(0, (stats.pendingAlerts || 0) - 1);
          localStorage.setItem('vendorStats', JSON.stringify(stats));
        }

        // Show toast notification
        toast.error(data.message || 'Job taken by another vendor', { icon: '⚡' });

        // Dispatch specific remove event for instant UI update
        window.dispatchEvent(new CustomEvent('removeVendorBooking', { detail: { id: takenBookingId } }));

        // Notify app components to refresh
        window.dispatchEvent(new Event('vendorJobsUpdated'));
        window.dispatchEvent(new Event('vendorStatsUpdated'));
      });

      // Listen for removeVendorBooking - generic removal (timeout, cancellation, etc.)
      newSocket.on('removeVendorBooking', (data) => {
        const bookingId = String(data.bookingId || data.id);

        // Remove from localStorage
        const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
        const updatedPending = pendingJobs.filter(job => String(job.id || job._id) !== bookingId);
        localStorage.setItem('vendorPendingJobs', JSON.stringify(updatedPending));

        // Update stats
        const stats = JSON.parse(localStorage.getItem('vendorStats') || '{}');
        if (stats.pendingAlerts > 0) {
          stats.pendingAlerts = Math.max(0, (stats.pendingAlerts || 0) - 1);
          localStorage.setItem('vendorStats', JSON.stringify(stats));
        }

        // Dispatch specific remove event for instant UI update
        window.dispatchEvent(new CustomEvent('removeVendorBooking', { detail: { id: bookingId } }));
        window.dispatchEvent(new Event('vendorJobsUpdated'));
        window.dispatchEvent(new Event('vendorStatsUpdated'));
      });

      // Listen for booking_cancelled global event
      newSocket.on('booking_cancelled', (data) => {
        const bookingId = String(data.bookingId || data.id);

        // Remove from localStorage
        const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
        const updatedPending = pendingJobs.filter(job => String(job.id || job._id) !== bookingId);
        localStorage.setItem('vendorPendingJobs', JSON.stringify(updatedPending));

        // Update stats
        const stats = JSON.parse(localStorage.getItem('vendorStats') || '{}');
        if (stats.pendingAlerts > 0) {
          stats.pendingAlerts = Math.max(0, (stats.pendingAlerts || 0) - 1);
          localStorage.setItem('vendorStats', JSON.stringify(stats));
        }

        // Dispatch specific remove event for instant UI update
        window.dispatchEvent(new CustomEvent('removeVendorBooking', { detail: { id: bookingId } }));
        window.dispatchEvent(new Event('vendorJobsUpdated'));
        window.dispatchEvent(new Event('vendorStatsUpdated'));
      });

      // Listen for user_waiting - when user clicks "Wait" on a quote
      newSocket.on('user_waiting', (data) => {
        // console.log('⏳ User is waiting for more quotes:', data);
        if (isSoundEnabled('vendor')) playNotificationSound();
        window.dispatchEvent(new CustomEvent('vendorUserWaiting', { detail: data }));
      });

      // Listen for new_painting_consultation real-time alerts
      newSocket.on('new_painting_consultation', (data) => {
        console.log('[Socket] New Painting Consultation Request:', data);
        if (isSoundEnabled('vendor')) {
          playNotificationSound();
        }
        // Save to pending jobs/local notifications list if needed, and dispatch global window event
        window.dispatchEvent(new CustomEvent('showPaintingConsultationAlert', { detail: data }));
      });
    }
    // Listen for New Bid Received (User Side)
    if (userType === 'user') {
      newSocket.on('new_bid_received', (data) => {
        // console.log('🎁 New Bid Received:', data);
        
        // Play notification sound
        if (isSoundEnabled('user')) playNotificationSound();

        // Show global event for Bid Alert
        const event = new CustomEvent('showUserBidAlert', { detail: data });
        window.dispatchEvent(event);
      });
    }
     // Listen for special Worker Job Assignments
     if (userType === 'worker') {
      newSocket.on('new_job_assigned', (data) => {
        // Play urgent alert ring (loop continuously until actioned or expired)
        playAlertRing(true);

        const newJob = {
          id: data.bookingId,
          _id: data.bookingId,
          serviceType: data.serviceName || 'Service',
          customerName: data.customerName,
          customerPhone: data.customerPhone,
          location: {
            address: data.address?.addressLine1 || 'Location shared',
          },
          price: data.price,
          scheduledDate: data.scheduledDate,
          scheduledTime: data.scheduledTime,
          timeSlot: {
            date: new Date(data.scheduledDate).toLocaleDateString(),
            time: data.scheduledTime
          },
          status: 'ASSIGNED',
          createdAt: new Date().toISOString()
        };

        const pendingJobs = JSON.parse(localStorage.getItem('workerPendingJobs') || '[]');
        if (!pendingJobs.find(job => String(job.id || job._id) === String(newJob.id))) {
          pendingJobs.unshift(newJob);
          localStorage.setItem('workerPendingJobs', JSON.stringify(pendingJobs));
        }

        // Notify app components to refresh
        window.dispatchEvent(new Event('workerJobsUpdated'));

        // Always show the global alert 
        const event = new CustomEvent('showWorkerJobAlert', { detail: newJob });
        window.dispatchEvent(event);
      });

      // Listen for booking_cancelled on worker side
      newSocket.on('booking_cancelled', (data) => {
        const bookingId = String(data.bookingId || data.id);
        const pendingJobs = JSON.parse(localStorage.getItem('workerPendingJobs') || '[]');
        const updatedPending = pendingJobs.filter(job => String(job.id || job._id) !== bookingId);
        localStorage.setItem('workerPendingJobs', JSON.stringify(updatedPending));

        toast.error(data.message || 'Job has been cancelled by the customer.', { icon: '🚫' });

        window.dispatchEvent(new Event('workerJobsUpdated'));
      });
    }

    return () => {
      newSocket.disconnect();
    };
  }, [userType]); // Only re-run if userType changes. Navigate is stable.

  return (
    <SocketContext.Provider value={socket}>
      {children}
    </SocketContext.Provider>
  );
};

export const useSocket = () => useContext(SocketContext);

import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, memo, useRef, lazy, Suspense } from 'react';
import { firstNameOnly } from '../../../../utils/customerName';import { useNavigate, useLocation } from 'react-router-dom';
import { FiBriefcase, FiUsers, FiBell, FiArrowRight, FiUser, FiClock, FiMapPin, FiCheckCircle, FiTrendingUp, FiChevronRight, FiBox, FiPlayCircle, FiX, FiAlertTriangle, FiTarget } from 'react-icons/fi';
import { FaWallet } from 'react-icons/fa';
import { motion, AnimatePresence } from 'framer-motion';
import { vendorTheme as themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import PaintingJobsBanner from '../../components/painting/PaintingJobsBanner';
import BottomNav from '../../components/layout/BottomNav';
import { vendorDashboardService } from '../../services/dashboardService';
import { acceptBooking, rejectBooking, assignWorker } from '../../services/bookingService';
// Booking alert handled globally
import { toast } from 'react-hot-toast';
import { io } from 'socket.io-client';
import { configService } from '../../../../services/configService';

import { registerFCMToken } from '../../../../services/pushNotificationService';
import LogoLoader from '../../../../components/common/LogoLoader';

const StatsCards = lazy(() => import('./components/StatsCards'));
const PendingBookings = lazy(() => import('./components/PendingBookings'));

// This dashboard is shared by both the vendor and worker apps. The instant-render cache key
// MUST be scoped per-account — it was previously a single shared 'vendor_dashboard_cache' key,
// so switching accounts on the same browser/tab (e.g. an admin checking a vendor's first login
// right after creating them) rendered the PREVIOUS account's cached stats for one frame before
// the real fetch corrected it — same class of bug fixed in Wallet/index.jsx's own cache key.
const getDashboardCacheKey = () => {
  try {
    const isWorker = localStorage.getItem('role') === 'worker'
      || !!(localStorage.getItem('workerAccessToken') || sessionStorage.getItem('workerAccessToken'))
      || window.location.pathname.startsWith('/worker');
    const data = JSON.parse(localStorage.getItem(isWorker ? 'workerData' : 'vendorData') || '{}');
    const id = data.id || data._id;
    return id ? `vendor_dashboard_cache_${id}` : null;
  } catch {
    return null;
  }
};

const DashboardSkeleton = () => (
  <div className="px-4 py-4 space-y-6 animate-pulse">
    {/* Stats Cards Skeleton */}
    <div className="grid grid-cols-2 gap-3 mt-4">
      <div className="h-24 bg-white/20 rounded-2xl"></div>
      <div className="h-24 bg-white/20 rounded-2xl"></div>
      <div className="h-24 bg-white/20 rounded-2xl"></div>
      <div className="h-24 bg-white/20 rounded-2xl"></div>
    </div>
    {/* Pending Bookings Skeleton */}
    <div className="h-32 bg-white/20 rounded-2xl"></div>
    {/* Performance Metrics Skeleton */}
    <div className="grid grid-cols-2 gap-2.5">
      <div className="h-24 bg-white/20 rounded-md"></div>
      <div className="h-24 bg-white/20 rounded-md"></div>
    </div>
  </div>
);

const WorkerDashboardSkeleton = () => (
  <div className="px-4 py-4 space-y-6 animate-pulse">
    <div className="h-20 bg-white/20 rounded-2xl"></div>
    <div className="grid grid-cols-2 gap-3">
      <div className="h-24 bg-white/20 rounded-2xl"></div>
      <div className="h-24 bg-white/20 rounded-2xl"></div>
    </div>
    <div className="space-y-3 mt-4">
      <div className="h-28 bg-white/20 rounded-2xl"></div>
      <div className="h-28 bg-white/20 rounded-2xl"></div>
    </div>
  </div>
);


const SOCKET_URL = import.meta.env.VITE_API_BASE_URL?.replace(/\/api$/, '') || 'http://localhost:5000';

const Dashboard = memo(() => {
  const navigate = useNavigate();
  const location = useLocation();

  // Helper function to convert hex to rgba
  const hexToRgba = (hex, alpha) => {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  const [stats, setStats] = useState({
    todayEarnings: 0,
    creditRate: 10,
    activeJobs: 0,
    pendingAlerts: 0,
    workersOnline: 0,
    totalEarnings: 0,
    completedJobs: 0,
    rating: 0,
    level: 3,
    currentLevel: 'L3',
    performanceScore: 100,
    commissionRate: 15,
    isSubscriptionActive: false,
    subscriptionEndDate: null,
    trainingStatus: 'not_started',
    hasNewTrainingVideo: false
  });
  const [isOnline, setIsOnline] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [vendorProfile, setVendorProfile] = useState({
    name: 'Vendor Name',
    businessName: 'Business Name',
    phone: '',
    photo: null,
    service: []
  });
  const [recentJobs, setRecentJobs] = useState([]);
  const [pendingBookings, setPendingBookings] = useState([]);
  const handledOpenBookingId = useRef(null);
  const [banners, setBanners] = useState([]);
  const [selectedVideo, setSelectedVideo] = useState(null); // For video preview modal
  const [playingVideoId, setPlayingVideoId] = useState(null); // For inline video playback
  const [loading, setLoading] = useState(() => {
    const key = getDashboardCacheKey();
    return !(key && sessionStorage.getItem(key));
  });
  const [error, setError] = useState('');
  const [globalConfig, setGlobalConfig] = useState({ maxSearchTime: 5, waveDuration: 60 });
  const [levelConfig, setLevelConfig] = useState(null);

  const [currentBannerIndex, setCurrentBannerIndex] = useState(0);
  const bannerContainerRef = useRef(null);

  // Shown once per session while an existing subscription has actually EXPIRED (not just "never
  // subscribed" — that case is already fully covered by the Subscription tile itself). Dismissed
  // per-session, not permanently, so it resurfaces on the vendor's next app open while still expired.
  const [showSubExpiredPopup, setShowSubExpiredPopup] = useState(false);
  useEffect(() => {
    const isExpired = !stats.isSubscriptionActive && stats.subscriptionEndDate && new Date(stats.subscriptionEndDate) < new Date();
    if (isExpired && !sessionStorage.getItem('vendor_sub_expired_dismissed')) {
      setShowSubExpiredPopup(true);
    }
  }, [stats.isSubscriptionActive, stats.subscriptionEndDate]);
  const dismissSubExpiredPopup = () => {
    sessionStorage.setItem('vendor_sub_expired_dismissed', '1');
    setShowSubExpiredPopup(false);
  };

  useEffect(() => {
    if (banners.length <= 1) return;
    const interval = setInterval(() => {
      setCurrentBannerIndex((prev) => (prev + 1) % banners.length);
    }, 4000); // Auto-slide every 4 seconds
    return () => clearInterval(interval);
  }, [banners]);

  useEffect(() => {
    if (bannerContainerRef.current && banners.length > 0) {
      const container = bannerContainerRef.current;
      const child = container.children[currentBannerIndex];
      if (child) {
        container.scrollTo({
          left: child.offsetLeft,
          behavior: 'smooth'
        });
      }
    }
  }, [currentBannerIndex, banners.length]);

  const ignoredBookingIds = useRef(new Set());

  // Set background gradient
  useLayoutEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const root = document.getElementById('root');
    const bgStyle = themeColors.backgroundGradient;

    if (html) html.style.background = bgStyle;
    if (body) body.style.background = bgStyle;
    if (root) root.style.background = bgStyle;

    return () => {
      if (html) html.style.background = '';
      if (body) body.style.background = '';
      if (root) root.style.background = '';

    };
  }, []);



  // Process API response - extracted to avoid duplication
  const processApiResponse = useCallback((response) => {
    if (!response.success) return;

    const { stats: apiStats, recentBookings, config } = response.data;
    if (config) setGlobalConfig(config);

    // Separate requested/searching bookings from other bookings
    const requestedBookings = (recentBookings || []).filter(booking => {
      const status = booking.status?.toLowerCase();
      return status === 'requested' || status === 'searching' || status === 'bidding';
    });
    const otherBookings = (recentBookings || []).filter(booking => {
      const status = booking.status?.toLowerCase();
      return status !== 'requested' && status !== 'searching';
    });

    // Build pending bookings map
    const mergedMap = new Map();
    let vendorData = {};
    const isWorker = localStorage.getItem('role') === 'worker';
    const storageKey = isWorker ? 'workerData' : 'vendorData';
    try { vendorData = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch (e) { /* corrupted data */ }
    const vendorId = vendorData._id || vendorData.id;

    requestedBookings.forEach(b => {
      const id = String(b._id || b.id);

      // Find distance for this vendor if available
      let distance = 'N/A';
      if (b.potentialVendors && vendorId) {
        const potentialVendor = b.potentialVendors.find(pv =>
          String(pv.vendorId?._id || pv.vendorId) === String(vendorId)
        );
        if (potentialVendor && potentialVendor.distance) {
          distance = `${potentialVendor.distance.toFixed(1)} km`;
        }
      }

      mergedMap.set(id, {
        ...b, // Spread first!
        id,
        serviceName: b.serviceName || b.serviceId?.title || 'New Booking Request',
        serviceCategory: b.serviceCategory || b.serviceId?.categoryId?.title || 'General Service',
        customerName: firstNameOnly(b.userId?.name),
        location: {
          address: b.address?.addressLine1 || 'Address not available',
          distance: distance
        },
        // Prioritize vendorEarnings, fallback to 90% of finalAmount if it's not a free plan (finalAmount > 0)
        price: (b.vendorEarnings > 0 ? b.vendorEarnings : (b.finalAmount > 0 ? b.finalAmount * 0.9 : 0)).toFixed(2),
        vendorEarnings: b.vendorEarnings, // Ensure it's explicitly passed
        timeSlot: {
          date: new Date(b.scheduledDate).toLocaleDateString(),
          time: b.scheduledTime || 'Time not set'
        },
        status: b.status,
        expiresAt: b.expiresAt || (b.createdAt && config ? new Date(new Date(b.createdAt).getTime() + (config.maxSearchTime || 5) * 60000).toISOString() : null)
      });
    });

    // Filter out locally ignored and already expired bookings from API response
    const finalMap = new Map();
    mergedMap.forEach((value, key) => {
      if (!ignoredBookingIds.current.has(key)) {
        const createdAt = value.createdAt ? new Date(value.createdAt).getTime() : Date.now();
        const expiresAt = value.expiresAt || (value.createdAt && config ? new Date(createdAt + (config.maxSearchTime || 5) * 60000).toISOString() : null);
        const isExpired = (expiresAt && new Date(expiresAt) <= new Date()) || (Date.now() - createdAt > (config?.maxSearchTime || 5) * 60000);
        if (!isExpired) {
          finalMap.set(key, { ...value, expiresAt });
        }
      }
    });

    // Merge with local storage to avoid losing real-time updates that haven't hit API yet
    const localPending = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
    const apiPending = Array.from(finalMap.values());
    const mergedPending = [...apiPending];

    localPending.forEach(localJob => {
      const id = String(localJob.id || localJob._id);
      if (!mergedPending.find(job => String(job.id || job._id) === id) && !ignoredBookingIds.current.has(id)) {

        const createdAt = localJob.createdAt ? new Date(localJob.createdAt).getTime() : Date.now();
        const expiresAt = localJob.expiresAt || (localJob.createdAt && config ? new Date(createdAt + (config.maxSearchTime || 5) * 60000).toISOString() : null);
        const isExpired = (expiresAt && new Date(expiresAt) <= new Date()) || (Date.now() - createdAt > 300000);

        const lowerStatus = String(localJob.status || '').toLowerCase();

        if (!isExpired && (lowerStatus === 'requested' || lowerStatus === 'searching' || lowerStatus === 'bidding')) {
          mergedPending.push({
            ...localJob,
            id,
            serviceName: localJob.serviceName || localJob.serviceId?.title || 'New Booking Request',
            serviceCategory: localJob.serviceCategory || localJob.serviceId?.categoryId?.title || 'General Service',
            customerName: firstNameOnly(localJob.customerName || localJob.userId?.name),
            expiresAt
          });
        }
      }
    });

    setPendingBookings(mergedPending);
    localStorage.setItem('vendorPendingJobs', JSON.stringify(mergedPending));

    // Update stats
    setStats({
      // Was reusing vendorEarnings (the vendor's LIFETIME total, no date filter at all) under a
      // "Today's Earnings" label — showed the same all-time figure every day, and had nothing to
      // do with why it also disagreed with the Wallet page's number (that one is the vendor's
      // current withdrawable wallet balance, a different concept entirely — see
      // vendorWalletController.js#getWallet). Backend now computes this genuinely scoped to
      // today (see getDashboardStats).
      todayEarnings: apiStats.todayEarnings || 0,
      walletBalance: apiStats.walletBalance || 0,
      walletDues: apiStats.walletDues || 0,
      walletCredits: apiStats.walletCredits || 0,
      creditRate: apiStats.creditRate || 10,
      isWorkerRole: !!apiStats.isWorkerRole,
      activeJobs: apiStats.inProgressBookings || 0,
      pendingAlerts: mergedPending.length,
      workersOnline: apiStats.workersOnline || 0,
      totalEarnings: apiStats.vendorEarnings || 0,
      completedJobs: apiStats.completedBookings || 0,
      rating: apiStats.rating || 0,
      performanceScore: apiStats.performanceScore || 0,
      level: apiStats.level || 3,
      currentLevel: apiStats.currentLevel || 'L3',
      commissionRate: apiStats.commissionRate || 15,
      isSubscriptionActive: !!apiStats.isSubscriptionActive,
      subscriptionEndDate: apiStats.subscriptionEndDate || null,
      trainingStatus: apiStats.trainingStatus || 'not_started',
      hasNewTrainingVideo: !!apiStats.hasNewTrainingVideo
    });

    // Set online status from API
    if (apiStats.isOnline !== undefined) {
      setIsOnline(apiStats.isOnline);
    }

    // Update vendorData in localStorage to keep subscription status and other fields in sync
    // If we reached here, the subscription is active (otherwise middleware would have blocked it)
    try {
      let currentVendorData = {};
      try { currentVendorData = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch (e) { /* corrupted data */ }
      if (currentVendorData.id || currentVendorData._id) {
        const resolvedIsOnline = apiStats.isOnline ?? currentVendorData.isOnline;
        localStorage.setItem(storageKey, JSON.stringify({
          ...currentVendorData,
          isSubscriptionActive: apiStats.isSubscriptionActive ?? true,
          isOnline: resolvedIsOnline
        }));
        // The dashboard API auto-corrects isOnline server-side on every load (see
        // ensureVendorOnlineIfAllowed — brings a vendor back online here the moment no
        // offline/leave window is active), and localStorage above is updated to match. But
        // Header.jsx's own toggle only ever reads localStorage once on its own mount and
        // otherwise only reacts to this 'vendorStatusChanged' event — so without firing it here,
        // a vendor whose PREVIOUS session ended offline (stale isOnline:false cached at login)
        // saw the toggle stuck showing Offline even though this page's own banner (driven by
        // this component's local isOnline state, correctly set two lines above) already said
        // "You're online" and the vendor was, in fact, online server-side.
        if (currentVendorData.isOnline !== resolvedIsOnline) {
          window.dispatchEvent(new CustomEvent('vendorStatusChanged', { detail: { isOnline: resolvedIsOnline } }));
        }
      }
    } catch (e) {
      console.warn('Failed to sync vendorData in localStorage:', e);
    }

    // Recent jobs (non-requested)
    const recentJobsData = otherBookings.slice(0, 3).map(booking => ({
      id: booking._id,
      serviceType: booking.serviceId?.title || 'Service',
      customerName: booking.userId?.name || 'Customer',
      location: booking.address?.addressLine1 || 'Address not available',
      price: (booking.vendorEarnings > 0 ? booking.vendorEarnings : (booking.finalAmount ? booking.finalAmount * 0.9 : 0)).toFixed(2),
      vendorEarnings: booking.vendorEarnings,
      timeSlot: {
        date: new Date(booking.scheduledDate).toLocaleDateString(),
        time: booking.scheduledTime || 'Time not set'
      },
      status: booking.status,
      assignedTo: booking.workerId ? { name: booking.workerId.name } : null,
    }));
    setRecentJobs(recentJobsData);

    // Load vendor profile from localStorage (once)
    let profile = {};
    try { profile = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch (e) { /* corrupted data */ }
    setVendorProfile({
      name: profile.name || 'Vendor Name',
      businessName: profile.businessName || 'Business Name',
      phone: profile.phone || profile.phoneNumber || profile.mobile || profile.mobileNumber || '',
      photo: profile.profilePhoto || null,
      service: profile.service || []
    });
  }, []);

  // Load initial data from cache if available for instant 0ms rendering
  useEffect(() => {
    try {
      const key = getDashboardCacheKey();
      const cached = key && sessionStorage.getItem(key);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed.statsRes) processApiResponse(parsed.statsRes);
        if (parsed.banners) {
          const sortedCached = [...parsed.banners].sort((a, b) => {
            const orderA = a.order !== undefined && a.order !== null ? Number(a.order) : 999;
            const orderB = b.order !== undefined && b.order !== null ? Number(b.order) : 999;
            return orderA - orderB;
          });
          setBanners(sortedCached);
        }
        setLoading(false);
      }
    } catch (e) {}
  }, [processApiResponse]);

  // Main data loader - useCallback to prevent recreation
  const loadDashboardData = useCallback(async (showSpinner = true) => {
    try {
      const cacheKey = getDashboardCacheKey();
      const hasCache = !!(cacheKey && sessionStorage.getItem(cacheKey));
      if (showSpinner && !hasCache) setLoading(true);
      setError(null);

      const [statsRes, bannersRes] = await Promise.all([
        vendorDashboardService.getDashboardStats(),
        vendorDashboardService.getDashboardBanners().catch(() => ({ success: false, data: [] }))
      ]);

      processApiResponse(statsRes);
      let sortedBanners = [];
      if (bannersRes.success && Array.isArray(bannersRes.data)) {
        sortedBanners = [...bannersRes.data].sort((a, b) => {
          const orderA = a.order !== undefined && a.order !== null ? Number(a.order) : 999;
          const orderB = b.order !== undefined && b.order !== null ? Number(b.order) : 999;
          return orderA - orderB;
        });
      }
      setBanners(sortedBanners);

      // Save to cache for instant 0ms subsequent loads
      if (cacheKey) {
        sessionStorage.setItem(cacheKey, JSON.stringify({
          statsRes,
          banners: sortedBanners
        }));
      }
    } catch (err) {
      console.error('Error loading dashboard data:', err);
      setError(String(err.message || 'Failed to load dashboard data'));
    } finally {
      setLoading(false);
    }
  }, [processApiResponse]);

  useEffect(() => {
    // loadDashboardData handles the subscription check implicitly via API call
    loadDashboardData(false);
    // Load dynamic level config from admin
    configService.getSettings().then(res => {
      if (res?.success && res?.settings?.levelConfig) {
        setLevelConfig(res.settings.levelConfig);
      }
    }).catch(() => {});
  }, [loadDashboardData]);

  // Check for redirected state (to open a specific alert modal)
  useEffect(() => {
    if (location.state?.openBookingId && pendingBookings.length > 0) {
      const bId = String(location.state.openBookingId);
      if (handledOpenBookingId.current === bId) return;
      const booking = pendingBookings.find(b => String(b.id || b._id) === bId);
      if (booking) {
        handledOpenBookingId.current = bId;
        // Same channel PendingBookings uses to raise an alert (see setActiveAlertBooking below).
        window.dispatchEvent(new CustomEvent('showDashboardBookingAlert', { detail: booking }));
        // Clear state to avoid reopening on refresh
        navigate(location.pathname, { replace: true, state: {} });
      }
    }
  }, [location.state, pendingBookings, navigate]);

  // Listen for real-time updates via window events (dispatched by useAppNotifications)
  useEffect(() => {
    const handleUpdate = () => {
      loadDashboardData(false); // false = don't show spinner for background refresh
    };

    // Ask for notification permission and register FCM
    registerFCMToken('vendor', true).catch(err => console.error('FCM registration failed:', err));

    // Listen for custom dashboard events from SocketContext
    const handleStatusUpdate = (e) => {
      if (e.detail?.isOnline !== undefined) {
        setIsOnline(e.detail.isOnline);
      }
    };

    window.addEventListener('vendorStatusChanged', handleStatusUpdate);

    const handleShowAlert = (e) => {
      // e.detail contains the new booking job
      if (e.detail) {
        // Also add to pending if not present
        setPendingBookings(prev => {
          if (prev.find(b => b.id === e.detail.id)) return prev;
          return [e.detail, ...prev];
        });
      }
    };

    const handleRemoveBooking = (e) => {
      if (e.detail?.id) {
        const idToRemove = String(e.detail.id);

        // Add to ignored list so it doesn't come back on next fetch
        ignoredBookingIds.current.add(idToRemove);

        // Remove from pending bookings state immediately
        setPendingBookings(prev => prev.filter(b => String(b.id || b._id) !== idToRemove));

        // Remove from recent jobs state
        setRecentJobs(prev => prev.filter(b => String(b.id || b._id) !== idToRemove));

        // Remove from localStorage
        const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
        localStorage.setItem('vendorPendingJobs', JSON.stringify(pendingJobs.filter(b => String(b.id || b._id) !== idToRemove)));
      }
    };

    window.addEventListener('vendorUpdate', handleUpdate);
    window.addEventListener('showVendorAlert', handleShowAlert);
    window.addEventListener('removeVendorBooking', handleRemoveBooking);

    return () => {
      window.removeEventListener('vendorUpdate', handleUpdate);
      window.removeEventListener('showVendorAlert', handleShowAlert);
      window.removeEventListener('removeVendorBooking', handleRemoveBooking);
      window.removeEventListener('vendorStatusChanged', handleStatusUpdate);
    };
  }, [loadDashboardData]);


  // Alert Action Handlers
  const handleAcceptAlert = async (bookingId) => {
    try {
      const response = await acceptBooking(bookingId);
      if (response.success) {
        toast.success('Booking accepted successfully!');
        setPendingBookings(prev => prev.filter(b => String(b.id || b._id) !== String(bookingId)));

        // Sync localStorage
        const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
        const updated = pendingJobs.filter(b => String(b.id || b._id) !== String(bookingId));
        localStorage.setItem('vendorPendingJobs', JSON.stringify(updated));

        window.dispatchEvent(new CustomEvent('removeVendorBooking', { detail: { id: bookingId } }));
        window.dispatchEvent(new Event('vendorStatsUpdated'));
      }
    } catch (error) {
      console.error('Error accepting:', error);
      toast.error('Failed to accept booking');
    }
  };

  const handleRejectAlert = async (bookingId) => {
    try {
      const response = await rejectBooking(bookingId);
      if (response.success) {
        toast.success('Booking rejected');
        setPendingBookings(prev => prev.filter(b => String(b.id || b._id) !== String(bookingId)));

        // Sync localStorage
        const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
        const updated = pendingJobs.filter(b => String(b.id || b._id) !== String(bookingId));
        localStorage.setItem('vendorPendingJobs', JSON.stringify(updated));

        window.dispatchEvent(new CustomEvent('removeVendorBooking', { detail: { id: bookingId } }));
      }
    } catch (error) {
      console.error('Error rejecting:', error);
      toast.error('Failed to reject booking');
    }
  };

  const handleBannerClick = (item) => {
    if (item.mediaType === 'video') {
      setPlayingVideoId(item._id);
      return;
    }
    
    if (item.linkType === 'category' && item.targetCategoryId) {
      navigate(`/vendor/categories/${item.targetCategoryId}`);
    } else if (item.linkType === 'subcategory' && item.targetSubCategoryId) {
      navigate(`/vendor/categories/${item.targetSubCategoryId}`);
    } else if (item.linkType === 'url' && item.linkUrl) {
      if (item.linkUrl.startsWith('http')) {
        window.open(item.linkUrl, '_blank');
      } else {
        navigate(item.linkUrl);
      }
    }
  };

  const handleAssignAlert = async (bookingId) => {
    navigate('/vendor/workers', { state: { bookingId } });
  };

  const handleToggleOnline = async () => {
    const isWorker = localStorage.getItem('role') === 'worker';

    if (!isWorker && isOnline) {
      navigate('/vendor/offline-schedule');
      return;
    }

    try {
      setIsToggling(true);
      const newStatus = !isOnline;
      const response = isWorker
        ? await vendorDashboardService.updateStatus(newStatus)
        : await vendorDashboardService.updateStatus(true);

      if (response.success) {
        // Backend can refuse to actually flip a vendor online (e.g. subscription/training
        // not complete) while still returning success:true — trust its isOnline, not our intent.
        const resolvedOnline = isWorker ? newStatus : !!response.isOnline;
        setIsOnline(resolvedOnline);
        if (!isWorker && !resolvedOnline) {
          toast.error(response.message || 'You cannot go online yet');
        } else {
          toast.success(`You are now ${resolvedOnline ? 'Online' : 'Offline'}`);
        }

        setStats(prev => ({ ...prev, isOnline: resolvedOnline }));

        let vendorData = {};
        const storageKey = isWorker ? 'workerData' : 'vendorData';
        try { vendorData = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch (e) { /* corrupted */ }
        vendorData.isOnline = resolvedOnline;
        localStorage.setItem(storageKey, JSON.stringify(vendorData));

        window.dispatchEvent(new CustomEvent('vendorStatusChanged', { detail: { isOnline: resolvedOnline } }));
      }
    } catch (error) {
      const code = error.response?.data?.code;
      if (code === 'OFFLINE_WINDOW_ACTIVE') {
        toast.error(error.response?.data?.message || 'You are in a scheduled offline window');
        navigate('/vendor/offline-schedule');
      } else if (code === 'ACCOUNT_INACTIVE') {
        toast.error(error.response?.data?.message || 'Your account is inactive. Contact support.');
        setIsOnline(false);
      } else if (code === 'SUBSCRIPTION_REQUIRED') {
        toast.error(error.response?.data?.message || 'Please complete your subscription to go online.');
        setIsOnline(false);
      } else if (code === 'TRAINING_REQUIRED' || code === 'TRAINING_COOLDOWN') {
        toast.error(error.response?.data?.message || 'Please complete your training to go online.');
        setIsOnline(false);
      } else {
        console.error('Failed to toggle status:', error);
        toast.error(error.response?.data?.message || 'Failed to update status');
      }
    } finally {
      setIsToggling(false);
    }
  };

  // Memoize quickActions to prevent recreation on every render
  const quickActions = useMemo(() => [
    {
      title: 'Active Jobs',
      icon: FiBriefcase,
      color: '#00a6a6',
      path: '/vendor/jobs',
      count: stats.activeJobs,
      subtitle: `${stats.activeJobs} running`,
    },
    {
      title: 'Categories',
      icon: FiBox,
      color: '#0ea5e9',
      path: '/vendor/categories',
      subtitle: 'Browse & Request',
    },
    {
      title: 'Workers',
      icon: FiUser,
      color: '#8B5CF6',
      path: '/vendor/workers',
      subtitle: 'Manage Team',
    },
  ], [stats.activeJobs]);

  const getStatusColor = (status) => {
    const s = String(status).toLowerCase();
    const statusColors = {
      'accepted': '#3B82F6',
      'confirmed': '#10B981',
      'assigned': '#8B5CF6',
      'journey_started': '#F59E0B',
      'visited': '#F59E0B',
      'in_progress': '#F59E0B',
      'work_done': '#10B981',
      'completed': '#10B981',
      'worker_paid': '#06B6D4',
      'settlement_pending': '#F97316',
    };
    return statusColors[s] || '#6B7280';
  };

  const getStatusLabel = (status) => {
    const s = String(status).toLowerCase();
    const labels = {
      'requested': 'Requested',
      'searching': 'Searching',
      'accepted': 'Accepted',
      'confirmed': 'Confirmed',
      'assigned': 'Assigned',
      'journey_started': 'On the way',
      'visited': 'Visited',
      'in_progress': 'In Progress',
      'work_done': 'Work Done',
      'completed': 'Completed',
      'worker_paid': 'Payment Done',
      'settlement_pending': 'Settlement',
      'cancelled': 'Cancelled',
      'rejected': 'Rejected'
    };
    return labels[s] || status;
  };

  // Removed blocking loading state to show layout instantly

  // Show error state
  if (error) {
    return (
      <div className="min-h-screen pb-20 flex items-center justify-center" style={{ background: themeColors.backgroundGradient }}>
        <div className="text-center px-6">
          <div className="text-red-400 text-6xl mb-4">⚠️</div>
          <h2 className="text-white text-xl font-semibold mb-2">Failed to Load Dashboard</h2>
          <p className="text-gray-300 mb-6">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="bg-white text-gray-900 px-6 py-3 rounded-lg font-medium hover:bg-gray-100 transition-colors"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  // Show error state
  if (error && error.length > 0 && !loading) {
    return (
      <div className="min-h-screen pb-20 flex items-center justify-center" style={{ background: themeColors.backgroundGradient }}>
        <div className="text-center px-6">
          <div className="text-red-400 text-6xl mb-4">⚠️</div>
          <h2 className="text-white text-xl font-semibold mb-2">Failed to Load Dashboard</h2>
          <p className="text-gray-300 mb-6">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="bg-white text-gray-900 px-6 py-3 rounded-lg font-medium hover:bg-gray-100 transition-colors"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  const isWorker = localStorage.getItem('role') === 'worker';

  if (isWorker) {
    return (
      <div className="min-h-screen pb-20" style={{ background: themeColors.backgroundGradient }}>
        <Header title="Xpert Dashboard" showBack={false} />

        <main className="pt-4 px-4 space-y-6">
          {loading ? (
            <WorkerDashboardSkeleton />
          ) : (
            <>
              {/* Welcome Card */}
          <div
            className="rounded-2xl p-5 shadow-lg relative overflow-hidden border border-white/10"
            style={{
              background: 'linear-gradient(135deg, #1e1b4b 0%, #0f172a 100%)',
            }}
          >
            <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="flex items-center gap-4 relative z-10">
              <div
                className="w-12 h-12 rounded-full flex items-center justify-center font-black text-lg border-2 border-indigo-500/30 text-white"
                style={{
                  background: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)'
                }}
              >
                {vendorProfile.name.charAt(0).toUpperCase()}
              </div>
              <div>
                <h2 className="text-base font-black text-white leading-tight">
                  Hello, {vendorProfile.name}!
                </h2>
                <p className="text-xs font-semibold text-indigo-300/80 uppercase tracking-wider mt-1">
                  Assigned Professional
                </p>
              </div>
            </div>
          </div>

          {/* Quick Stats Grid */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col justify-between">
              <span className="text-2xl font-black text-indigo-600">{stats.activeJobs}</span>
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider mt-1">Active Jobs</span>
            </div>
            <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col justify-between">
              <span className="text-2xl font-black text-green-600">{stats.completedJobs}</span>
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider mt-1">Completed</span>
            </div>
          </div>

          {/* Jobs List */}
          <div>
            <h3 className="text-base font-black text-gray-800 mb-3 px-1">Your Assigned Jobs</h3>
            {recentJobs.length > 0 ? (
              <div className="space-y-3">
                {recentJobs.map((job, index) => {
                  const accentColor = index % 2 === 0 ? '#B33A35' : '#D56C67';
                  return (
                    <div
                      key={job.id}
                      onClick={() => navigate(isWorker ? `/worker/booking/${job.id}` : `/vendor/booking/${job.id}`)}
                      className="bg-white rounded-2xl shadow-md cursor-pointer active:scale-98 transition-all duration-200 relative overflow-hidden"
                      style={{
                        border: '1px solid rgba(0, 0, 0, 0.05)',
                      }}
                    >
                      <div
                        className="absolute left-0 top-0 bottom-0 w-1.5 rounded-l-2xl"
                        style={{
                          background: `linear-gradient(180deg, ${accentColor} 0%, ${accentColor}dd 100%)`,
                        }}
                      />
                      <div className="px-4 py-3.5 flex items-center justify-between">
                        <div className="flex-1 min-w-0 pr-3">
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className="text-sm font-bold text-gray-800 truncate">{job.customerName}</span>
                            <span
                              className="text-[10px] font-bold px-2 py-0.5 rounded-md text-white"
                              style={{ background: accentColor }}
                            >
                              {job.serviceType}
                            </span>
                          </div>
                          <p className="text-xs text-gray-500 truncate mb-2">📍 {job.location}</p>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-semibold text-gray-600">⏱ {job.timeSlot?.date} {job.timeSlot?.time}</span>
                            <span
                              className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                              style={{
                                background: `${accentColor}15`,
                                color: accentColor,
                              }}
                            >
                              {getStatusLabel(job.status)}
                            </span>
                          </div>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(isWorker ? `/worker/booking/${job.id}` : `/vendor/booking/${job.id}`);
                          }}
                          className="p-3 bg-gray-50 hover:bg-gray-100 rounded-xl text-gray-700 transition-colors"
                        >
                          <FiArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white rounded-2xl p-8 shadow-sm text-center border border-gray-100">
                <FiBriefcase className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                <p className="text-sm text-gray-600 mb-1">No assigned jobs today</p>
                <p className="text-xs text-gray-400">New assignments will appear here</p>
              </div>
            )}
          </div>
            </>
          )}
        </main>
        <BottomNav />
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-20" style={{ background: themeColors.backgroundGradient }}>
      <Header title="Dashboard" showBack={false} notificationCount={stats.pendingAlerts} />

      <main className="pt-0">
        {loading ? (
          <DashboardSkeleton />
        ) : (
          <>
            <div className="px-4 pt-3">
              <PaintingJobsBanner />
            </div>
            {/* Incomplete Profile Prompt */}
        {(!vendorProfile.service || vendorProfile.service.length === 0) && (
          <div className="px-4 pt-2 -mb-2">
            <div
              onClick={() => navigate(isWorker ? '/worker/profile' : '/vendor/profile')}
              className="p-4 rounded-2xl shadow-lg shadow-purple-500/10 cursor-pointer hover:opacity-95 transition-all duration-300 border border-white/50"
              style={{ background: 'linear-gradient(90deg, rgba(213, 181, 235, 1) 0%, rgba(240, 203, 242, 1) 90%)' }}
            >
              <div className="flex items-center">
                <div className="flex-shrink-0">
                  <div className="p-2 bg-white/40 rounded-xl">
                    <FiClock className="h-5 w-5 text-purple-700" />
                  </div>
                </div>
                <div className="ml-3">
                  <p className="text-sm font-black text-purple-900">Profile Incomplete</p>
                  <p className="text-[11px] font-bold text-purple-800/80 uppercase tracking-tight">
                    Add services to your profile to start receiving bookings.
                  </p>
                </div>
                <div className="ml-auto">
                  <div className="p-2 bg-white/40 rounded-full">
                    <FiArrowRight className="h-4 w-4 text-purple-700" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Online Status Banner */}
        <div className="px-4 pt-4">
          <div
            onClick={() => navigate('/vendor/jobs')}
            className="p-4 rounded-xl relative overflow-hidden cursor-pointer shadow-sm transition-all duration-300 hover:shadow-md border border-white/10"
            style={{
              background: '#041f44', // Sharp deep navy blue matching screenshot
            }}
          >
            {/* Detailed Background Briefcase & Tools SVG */}
            <svg className="absolute right-0 bottom-0 top-0 h-full w-[55%] pointer-events-none select-none overflow-visible" viewBox="0 0 200 120" fill="none" xmlns="http://www.w3.org/2000/svg">
              {/* Dotted paths in background */}
              <path d="M30,95 C55,85 75,100 95,95" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" strokeWidth="1" />
              <path d="M120,25 C135,38 145,55 145,72" stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" strokeWidth="1" />

              {/* Background Wrench (Left) */}
              <g transform="translate(15, 60) rotate(-65)" stroke="rgba(255,255,255,0.12)" strokeWidth="1.2">
                <path d="M2,15 L6,15 L6,40 L2,40 Z" />
                <path d="M4,15 C1.5,12 1.5,8 4,5 C6.5,2 10.5,2 13,5 C15.5,8 15.5,12 13,15" />
                <path d="M4,40 C1.5,43 1.5,47 4,50 C6.5,53 10.5,53 13,50 C15.5,47 15.5,43 13,40" />
              </g>

              {/* Background Wrench 2 (Top Left) */}
              <g transform="translate(68, 10) rotate(25)" stroke="rgba(255,255,255,0.12)" strokeWidth="1.2">
                <path d="M2,10 L5,10 L5,30 L2,30 Z" />
                <path d="M3.5,10 C1.5,8 1.5,5 3.5,3 C5.5,1 8.5,1 10.5,3 C12.5,5 12.5,8 10.5,10" />
              </g>

              {/* Background Screwdriver (Top Left-Center) */}
              <g transform="translate(100, 10) rotate(45)" stroke="rgba(255,255,255,0.12)" strokeWidth="1.2">
                <path d="M2,5 L5,5 L5,25 L2,25 Z" />
                <path d="M0,25 L7,25 L5,35 L2,35 Z" fill="rgba(255,255,255,0.02)" />
              </g>

              {/* Background Gear (Top Right) */}
              <g transform="translate(132, 12)" stroke="rgba(255,255,255,0.12)" strokeWidth="1.2" fill="none">
                <circle cx="10" cy="10" r="6" />
                <path d="M10,1 L10,3 M10,17 L10,19 M1,10 L3,10 M17,10 L19,10 M3.5,3.5 L5,5 M15,15 L16.5,16.5 M3.5,16.5 L5,15 M15,3.5 L16.5,5" />
              </g>

              {/* Background Gear 2 (Far Right) */}
              <g transform="translate(162, 32)" stroke="rgba(255,255,255,0.12)" strokeWidth="1.2" fill="none">
                <circle cx="8" cy="8" r="5" />
                <path d="M8,1 L8,3 M8,13 L8,15 M1,8 L3,8 M13,8 L15,8" />
              </g>

              {/* Briefcase (Foreground, centered in the right container portion) */}
              <g transform="translate(95, 48)">
                {/* Shadow behind briefcase */}
                <rect x="-2" y="8" width="94" height="60" rx="10" fill="rgba(0,0,0,0.35)" filter="blur(4px)" />

                {/* Briefcase Main Body */}
                <rect x="0" y="10" width="90" height="56" rx="8" fill="#031f44" stroke="#dc2626" strokeWidth="2.2" />

                {/* Flap/Top opening cover */}
                <path d="M0,10 L0,24 C0,24 18,36 45,36 C72,36 90,24 90,24 L90,10 Z" fill="#042654" stroke="#dc2626" strokeWidth="2.2" />

                {/* Handle at the top */}
                <path d="M28,10 L28,3 C28,1.5 29.5,0 31,0 L59,0 C60.5,0 62,1.5 62,3 L62,10" stroke="#dc2626" strokeWidth="2.2" strokeLinecap="round" />

                {/* Left Strap Lock */}
                <rect x="20" y="22" width="10" height="18" rx="2" fill="#031f44" stroke="#dc2626" strokeWidth="2" />
                
                {/* Right Strap Lock */}
                <rect x="60" y="22" width="10" height="18" rx="2" fill="#031f44" stroke="#dc2626" strokeWidth="2" />
              </g>
            </svg>

            <div className="relative z-10 flex flex-col justify-between h-full">
              <div>
                <div className="flex items-center gap-1.5 mb-1">
                  <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-[#22c55e]' : 'bg-red-500'} shadow-sm`} />
                  <h3 className="text-sm font-bold text-white tracking-wide">
                    {isOnline ? "You're online" : "You're offline"}
                  </h3>
                </div>
                <p className="text-[10px] text-blue-100/90 font-semibold">
                  {isOnline ? "Ready to receive new jobs" : "Go online to start receiving new jobs"}
                </p>
              </div>

              <div className="mt-3.5">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate('/vendor/jobs');
                  }}
                  className="px-3.5 py-1.5 rounded-full text-[10px] font-bold text-white flex items-center gap-1.5 active:scale-95 transition-all duration-200"
                  style={{
                    background: '#dc2626', // Sharp red matching request
                  }}
                >
                  View Available Jobs
                  <FiChevronRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Stats Cards - Optimized Component */}
        <Suspense fallback={<div className="h-32 bg-white/10 rounded-2xl mx-4 animate-pulse"></div>}>
          <StatsCards stats={stats} hideSubscriptionCard={
            !stats.isWorkerRole && String(vendorProfile.phone).replace(/\D/g, '').slice(-10) === '7879363299'
          } />
        </Suspense>

        {/* Content Section (below gradient) */}
        <div className="px-4 py-4 space-y-4">
          {/* Pending Booking Alerts - Optimized Component */}
          <Suspense fallback={<div className="h-32 bg-white/10 rounded-2xl animate-pulse"></div>}>
            <PendingBookings
              bookings={pendingBookings}
              maxSearchTimeMins={globalConfig.maxSearchTime}
              setPendingBookings={setPendingBookings}
              setActiveAlertBooking={(booking) => {
                // Dispatch to global alert via CustomEvent
                window.dispatchEvent(new CustomEvent('showDashboardBookingAlert', { detail: booking }));
              }}
            />
          </Suspense>

          {/* Performance Metrics */}
          <div>
            <div className="flex items-center justify-between mb-2.5 px-1">
              <h2 className="text-base font-black" style={{ color: '#01245d' }}>Your Performance</h2>
            </div>
            
            {/* Redesigned Performance Card (Single Card, 2 Sections) */}
            <div className="bg-white border border-gray-100 rounded-lg p-4 shadow-sm flex items-stretch divide-x divide-gray-100 mb-4">
              {/* Left Column: Completed Jobs */}
              <div className="flex-1 flex items-center gap-3 pr-2">
                <div className="w-11 h-11 rounded-full bg-[#01245d] flex items-center justify-center text-white shrink-0 shadow-sm">
                  <FiCheckCircle className="w-5.5 h-5.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 font-semibold leading-tight">Completed Jobs</p>
                  <p className="text-lg font-bold mt-1 leading-none" style={{ color: '#01245d' }}>
                    {stats.completedJobs}
                  </p>
                  <p className="text-[9px] text-gray-400 mt-1 leading-none">Last 30 days</p>
                </div>
              </div>

              {/* Right Column: Average Rating */}
              <div className="flex-1 flex items-center gap-3 pl-4">
                <div className="w-11 h-11 rounded-full bg-[#01245d] flex items-center justify-center text-white shrink-0 shadow-sm">
                  <svg className="w-5 h-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 font-semibold leading-tight">Average Rating</p>
                  <p className="text-lg font-bold mt-1 leading-none" style={{ color: '#01245d' }}>
                    {stats.rating > 0 ? stats.rating.toFixed(1) : 'N/A'}
                  </p>
                  {/* Star Rating Underneath */}
                  <div className="flex items-center gap-0.5 mt-1">
                    {[...Array(5)].map((_, i) => (
                      <span
                        key={i}
                        className={`text-[10px] leading-none ${i < Math.round(stats.rating || 0) ? 'text-[#B33A35]' : 'text-gray-200'}`}
                      >
                        ★
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Banners Media Carousel */}
            {banners.length > 0 && (
              <div className="mb-4">
                <div
                  ref={bannerContainerRef}
                  className="flex gap-3 overflow-x-auto scrollbar-none snap-x snap-mandatory py-1"
                >
                  {banners.map((b) => (
                    <div
                      key={b._id}
                      onClick={b.mediaType === 'video' ? undefined : () => handleBannerClick(b)}
                      className="w-full flex-shrink-0 h-36 md:h-64 rounded-2xl overflow-hidden shadow-sm snap-start cursor-pointer border border-gray-100 hover:shadow-md transition-shadow relative"
                      style={{ backgroundColor: b.bgColor || '#1e293b' }}
                    >
                      {b.mediaType === 'video' ? (
                        <div className="w-full h-full relative bg-black" onClick={(e) => e.stopPropagation()}>
                          {b.videoSource === 'youtube' ? (
                            <iframe
                              className="w-full h-full border-0 pointer-events-none"
                              src={`https://www.youtube.com/embed/${b.videoUrl.replace('https://www.youtube.com/watch?v=', '').replace('https://youtu.be/', '').split('?')[0]}?autoplay=1&mute=1&loop=1&playlist=${b.videoUrl.replace('https://www.youtube.com/watch?v=', '').replace('https://youtu.be/', '').split('?')[0]}&controls=0&showinfo=0&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1`}
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                              title={b.title}
                            />
                          ) : (
                            <video
                              src={b.videoUrl}
                              className="w-full h-full object-cover"
                              autoPlay
                              loop
                              muted
                              playsInline
                            />
                          )}
                        </div>
                      ) : (
                        <div className="w-full h-full relative">
                          {b.imageUrl ? (
                            <img src={b.imageUrl} alt={b.title} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white/50 text-xs">Banner Image</div>
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex flex-col justify-end p-4">
                            <p className="font-bold text-sm text-white leading-tight">{b.title}</p>
                            <p className="text-[10px] text-gray-300 leading-tight mt-0.5">{b.subtitle}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Monthly Target Progress */}
            <div className="bg-white border border-gray-100 rounded-lg p-4 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-blue-50/50 flex items-center justify-center text-[#01245d] shrink-0 border border-blue-100/50">
                    <FiTarget className="w-4.5 h-4.5" />
                  </div>
                  <div>
                    <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-tight">Monthly Target</h3>
                    <p className="text-xs font-bold mt-0.5" style={{ color: '#01245d' }}>
                      {stats.completedJobs} of 20 jobs
                    </p>
                  </div>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-[#01245d] border border-blue-100">
                  {Math.min(100, Math.round((stats.completedJobs / 20) * 100))}%
                </span>
              </div>
              <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, (stats.completedJobs / 20) * 100)}%`,
                    backgroundColor: '#01245d'
                  }}
                />
            </div>
          </div>
        </div>

        </div>
          </>
        )}
      </main>

      {/* Video Player Modal */}
      <AnimatePresence>
        {selectedVideo && (
          <div className="fixed inset-0 bg-black/80 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-gray-900 w-full max-w-2xl rounded-2xl overflow-hidden shadow-2xl relative flex flex-col border border-white/10"
            >
              <div className="flex justify-between items-center p-4 border-b border-white/5 bg-gray-950">
                <span className="text-sm font-bold text-white truncate pr-4">{selectedVideo.title}</span>
                <button
                  onClick={() => setSelectedVideo(null)}
                  className="p-1.5 rounded-lg bg-white/5 text-gray-400 hover:text-white transition-colors"
                >
                  <FiX className="w-5 h-5" />
                </button>
              </div>
              <div className="aspect-video w-full bg-black relative flex items-center justify-center">
                {selectedVideo.videoSource === 'youtube' ? (
                  <iframe
                    className="w-full h-full"
                    src={`https://www.youtube.com/embed/${selectedVideo.videoUrl.replace('https://www.youtube.com/watch?v=', '').replace('https://youtu.be/', '')}`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    title={selectedVideo.title}
                  />
                ) : (
                  <video src={selectedVideo.videoUrl} className="w-full h-full" controls autoPlay />
                )}
              </div>
              {selectedVideo.subtitle && (
                <div className="p-4 bg-gray-950 text-xs text-gray-300 leading-normal border-t border-white/5">
                  {selectedVideo.subtitle}
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {showSubExpiredPopup && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full text-center shadow-2xl">
            <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-4">
              <FiAlertTriangle className="w-6 h-6 text-red-600" />
            </div>
            <h3 className="text-lg font-bold text-gray-900 mb-1">Subscription Expired</h3>
            <p className="text-sm text-gray-500 mb-5">
              Your subscription has expired — renew now to keep receiving new bookings.
            </p>
            <div className="space-y-2">
              <button
                onClick={() => { dismissSubExpiredPopup(); navigate('/vendor/subscription'); }}
                className="w-full py-3 rounded-xl font-bold text-white transition-all active:scale-95"
                style={{ background: themeColors.button || '#00a6a6' }}
              >
                Renew Now
              </button>
              <button
                onClick={dismissSubExpiredPopup}
                className="w-full py-3 rounded-xl font-semibold text-gray-500 hover:bg-gray-50 transition-colors"
              >
                Maybe Later
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export default Dashboard;

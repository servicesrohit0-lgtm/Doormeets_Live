import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { themeColors } from '../../../../theme';
import { userAuthService } from '../../../../services/authService';
import api from '../../../../services/api';
import { apiCache } from '../../../../utils/apiCache';
import { getPlans } from '../../services/planService';
import bookingService from '../../../../services/bookingService';
import { walletService } from '../../../../services/walletService';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import { motion } from 'framer-motion';
import { useTheme } from '../../../../context/ThemeContext';
import { useCart } from '../../../../context/CartContext';
import {
  FiArrowLeft,
  FiUser,
  FiEdit3,
  FiClipboard,
  FiHeadphones,
  FiFileText,
  FiStar,
  FiMapPin,
  FiCreditCard,
  FiSettings,
  FiChevronRight,
  FiBell,
  FiShoppingBag,
  FiLogOut,
  FiGift,
  FiShield,
  FiMessageCircle,
  FiZap,
  FiCheckCircle,
  FiMoon,
  FiSun,
  FiSmartphone,
  FiCheck
} from 'react-icons/fi';
import { MdAccountBalanceWallet } from 'react-icons/md';
import NotificationBell from '../../components/common/NotificationBell';
import Logo from '../../../../components/common/Logo';

const PROFILE_CACHE_KEY = 'user:profile';

const Account = () => {
  const navigate = useNavigate();
  const { resetCart } = useCart();
  const { themeMode, setThemeMode, isDark } = useTheme();
  const [showAppearanceModal, setShowAppearanceModal] = useState(false);

  // Initialize instantly from localStorage (no loader on first render)
  const [userProfile, setUserProfile] = useState(() => {
    // 1. Check apiCache first (fastest)
    const cached = apiCache.getStale(PROFILE_CACHE_KEY);
    if (cached) return cached;
    // 2. Fallback to localStorage (always available)
    try {
      const stored = localStorage.getItem('userData');
      if (stored) {
        const u = JSON.parse(stored);
        return {
          name: u.name || 'Verified Customer',
          phone: u.phone || '',
          email: u.email || '',
          isPhoneVerified: u.isPhoneVerified || false,
          isEmailVerified: u.isEmailVerified || false,
          profilePhoto: u.profilePhoto || '',
          walletBalance: u.wallet?.balance ?? 0,
          plans: u.plans || null,
          hasPasscode: Boolean(u.hasPasscode)
        };
      }
    } catch {}
    return { name: 'Verified Customer', phone: '', email: '', isPhoneVerified: false, isEmailVerified: false, walletBalance: 0, plans: null, hasPasscode: false };
  });

  // Never show full-screen loader — data always available from localStorage/cache
  const [isLoading, setIsLoading] = useState(false);

  // Fetch user profile from database
  useEffect(() => {
    const fetchProfile = async () => {
      try {
        // SWR: if cache is still valid, skip the API call
        const cached = apiCache.get(PROFILE_CACHE_KEY);
        if (cached) {
          setUserProfile(cached);
          return;
        }

        // Fetch fresh data from API (background — no loader shown)
        const response = await userAuthService.getProfile();
        if (response.success && response.user) {
          const freshProfile = {
            id: response.user.id || response.user._id,
            name: response.user.name || 'Verified Customer',
            phone: response.user.phone || '',
            email: response.user.email || '',
            isPhoneVerified: response.user.isPhoneVerified || false,
            isEmailVerified: response.user.isEmailVerified || false,
            profilePhoto: response.user.profilePhoto || '',
            walletBalance: response.user.wallet?.balance ?? 0,
            plans: response.user.plans,
            addresses: response.user.addresses || [],
            hasPasscode: Boolean(response.user.hasPasscode)
          };
          apiCache.set(PROFILE_CACHE_KEY, freshProfile, 60); // Cache 60 seconds
          setUserProfile(freshProfile);
          // Update localStorage too for next visit
          try { localStorage.setItem('userData', JSON.stringify(response.user)); } catch {}
        }
      } catch (error) {
        // Silently fail — localStorage data already shown
      }
    };

    fetchProfile();
  }, []);

  // Pre-fetch sub-page data so they load instantly when user navigates
  useEffect(() => {
    const prefetchSubPages = () => {
      // 1. My Ratings — prefetch page 1 if not cached
      if (!apiCache.getStale('user:ratings:page1')) {
        bookingService.getRatings({ page: 1, limit: 10 })
          .then(res => { if (res.success) apiCache.set('user:ratings:page1', res, 60); })
          .catch(() => {});
      }

      // 2. My Plans — prefetch plans list if not cached
      if (!apiCache.getStale('public:plans')) {
        getPlans().catch(() => {});
      }

      // 3. My Bookings — prefetch if not cached
      if (!apiCache.getStale('user:bookings:')) {
        bookingService.getUserBookings({}).catch(() => {});
      }

      // 4. Wallet Transactions — prefetch if not cached
      if (!apiCache.getStale('user:wallet:transactions')) {
        walletService.getTransactions()
          .then(res => { if (res.success) apiCache.set('user:wallet:transactions', res.data || [], 30); })
          .catch(() => {});
      }
    };

    // Small delay so profile fetch takes priority
    const timer = setTimeout(prefetchSubPages, 500);
    return () => clearTimeout(timer);
  }, []);

  // Format phone number for display
  const formatPhoneNumber = (phone) => {
    if (!phone) return '';
    if (phone.startsWith('+91')) return phone;
    if (phone.length === 10) return `+91 ${phone}`;
    return phone;
  };

  // Get initials for avatar
  const getInitials = () => {
    if (userProfile.name && userProfile.name !== 'Verified Customer') {
      const names = userProfile.name.split(' ');
      if (names.length >= 2) {
        return (names[0][0] + names[1][0]).toUpperCase();
      }
      return names[0][0].toUpperCase();
    }
    if (userProfile.phone) {
      return userProfile.phone.slice(-2);
    }
    return 'VC';
  };

  const handleLogout = async () => {
    try {
      await userAuthService.logout();
      // CartContext's cartItems are only ever fetched once, on the app's first mount — without
      // clearing them (and the shared apiCache, which isn't scoped per account either) here, the
      // NEXT account to log in on this same device/tab kept seeing this account's cart/cached
      // data until a full page reload happened to re-run everything from scratch.
      resetCart();
      apiCache.clear();
      toast.success('Logged out successfully');
      navigate('/user/login');
    } catch (error) {
      localStorage.removeItem('accessToken');
      localStorage.removeItem('refreshToken');
      localStorage.removeItem('userData');
      toast.success('Logged out successfully');
      navigate('/user/login');
    }
  };

  const [sosTriggering, setSosTriggering] = useState(false);
  const [showSOSModal, setShowSOSModal] = useState(false);

  const handleSOSClick = () => {
    setShowSOSModal(true);
  };

  const executeSOSAlert = () => {
    setShowSOSModal(false);
    setSosTriggering(true);
    const loadingToast = toast.loading('Activating SOS Alert...');

    const sendAlert = async (lat = null, lng = null) => {
      try {
        const res = await api.post('/users/sos', { lat, lng });
        toast.dismiss(loadingToast);
        if (res.data.success) {
          toast.error('🚨 SOS Alert Triggered! Help is on the way. Our team will contact you shortly.', { duration: 30000 });
        } else {
          toast.error(res.data.message || 'Failed to trigger SOS');
        }
      } catch (err) {
        toast.dismiss(loadingToast);
        toast.error('Failed to contact emergency support. Please call emergency services directly.');
      } finally {
        setSosTriggering(false);
      }
    };

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          sendAlert(position.coords.latitude, position.coords.longitude);
        },
        (error) => {
          console.warn('Geolocation failed, triggering SOS without coordinates:', error.message);
          sendAlert();
        },
        { enableHighAccuracy: true, timeout: 5000 }
      );
    } else {
      sendAlert();
    }
  };

  const MenuItem = ({ icon: Icon, label, onClick, color = "text-dark-text", badge, isLast = false }) => (
    <motion.button
      whileTap={{ scale: 0.98 }}
      onClick={onClick}
      className={`w-full flex items-center justify-between px-3 py-2 bg-card-bg hover:bg-gray-50/50 dark:hover:bg-zinc-800/40 transition-colors group cursor-pointer text-left ${!isLast ? 'border-b border-border-color' : ''}`}
    >
      <div className="flex items-center gap-2.5">
        <div className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors shrink-0`}
          style={{
            backgroundColor: color === 'text-red-500' ? '#FEF2F2' : 'var(--divider)',
            color: color === 'text-red-500' ? '#EF4444' : 'var(--primary)'
          }}
        >
          <Icon className={`w-3.5 h-3.5 ${color === 'text-red-500' ? 'text-red-500' : ''}`} />
        </div>
        <span className={`font-semibold text-xs sm:text-sm ${color}`}>{label}</span>
      </div>
      <div className="flex items-center gap-2">
        {badge && (
          <span className="px-2 py-0.5 bg-red-100 text-red-600 text-[10px] font-bold rounded-full">
            {badge}
          </span>
        )}
        <FiChevronRight className="w-3.5 h-3.5 text-gray-400 group-hover:text-teal-500 transition-colors" />
      </div>
    </motion.button>
  );

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { staggerChildren: 0.05 }
    }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 10 },
    visible: { opacity: 1, y: 0 }
  };

  // Never block render with full-screen spinner — data available from cache/localStorage

  return (
    <div className="pb-20 relative bg-transparent">
      {/* Clean Theme Background */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <div className="absolute inset-0"
          style={{
            background: 'var(--background)'
          }}
        />
      </div>

      <div className="relative z-10">
        <header className="fixed top-0 left-0 right-0 z-40 backdrop-blur-xl bg-transparent border-b border-border-color px-4 py-4 w-full">
          <div className="max-w-[1360px] mx-auto px-0 md:px-4 lg:px-8 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <motion.button
                whileTap={{ scale: 0.9 }}
                onClick={() => navigate(-1)}
                className="w-9 h-9 md:w-10 md:h-10 bg-card-bg rounded-md flex items-center justify-center shadow-sm border border-border-color"
              >
                <FiArrowLeft className="w-5 h-5 text-dark-text" />
              </motion.button>
              <h1 className="text-xl md:text-2xl font-bold text-dark-text tracking-tight">Account</h1>
            </div>
            <div className="flex items-center gap-3">
              <motion.button
                whileTap={{ scale: 0.9 }}
                onClick={handleSOSClick}
                className="w-9 h-9 md:w-10 md:h-10 bg-red-500/10 hover:bg-red-500/20 rounded-full flex items-center justify-center border border-red-500/30 cursor-pointer transition-colors"
                title="SOS Emergency Alert"
              >
                <FiShield className="w-5 h-5 text-red-500" style={{ color: '#ef4444' }} />
              </motion.button>
              <NotificationBell />
            </div>
          </div>
        </header>

        <motion.main
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="px-4 md:px-8 lg:px-12 pt-[72px] max-w-[1360px] mx-auto w-full pb-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 md:gap-8 lg:gap-10 items-start">
            {/* Left Column: Profile Card, Active Plan, Quick Actions */}
            <div className="md:col-span-5 lg:col-span-5 space-y-2.5 md:sticky md:top-[96px]">
              {/* Elevated Profile Card */}
              <motion.div
                variants={itemVariants}
                className="bg-card-bg rounded-lg p-3 md:p-4 shadow-sm relative overflow-hidden border border-border-color"
              >
                {/* Subtle blob decorations */}
                <div className="absolute top-0 right-0 w-32 h-32 rounded-full -mr-12 -mt-12 blur-3xl opacity-[0.15]"
                  style={{ backgroundColor: themeColors.brand.yellow }}
                ></div>
                <div className="absolute bottom-0 left-0 w-32 h-32 rounded-full -ml-14 -mb-14 blur-3xl opacity-[0.15]"
                  style={{ backgroundColor: themeColors.brand.teal }}
                ></div>

                <div className="flex items-center gap-3 relative z-10">
                  {/* Circular Avatar */}
                  <div className="relative shrink-0">
                    <div className="w-13 h-13 md:w-16 md:h-16 rounded-full overflow-hidden ring-2 ring-border-color shadow-sm">
                      {userProfile.profilePhoto ? (
                        <img
                          src={userProfile.profilePhoto}
                          alt={userProfile.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div
                          className="w-full h-full flex items-center justify-center text-white font-black text-xl md:text-2xl"
                          style={{ background: `linear-gradient(135deg, #B33A35, #8B1E1A)` }}
                        >
                          {(userProfile.name || 'U').slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </div>
                    {/* Edit pencil badge */}
                    <button
                      onClick={() => navigate('/user/update-profile')}
                      className="absolute -bottom-0.5 -right-0.5 w-6 h-6 bg-gray-800 text-white rounded-full flex items-center justify-center border-2 border-card-bg shadow-sm active:scale-95 transition-transform"
                    >
                      <FiEdit3 className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <h2 className="text-sm font-bold text-dark-text truncate leading-tight">
                      {userProfile.name}
                    </h2>
                    <p className="text-[10px] text-secondary-text font-medium mt-0.5">
                      {userProfile.phone || 'No phone linked'}
                    </p>
                    {(userProfile.isPhoneVerified || userProfile.isEmailVerified) && (
                      <div className="flex items-center gap-1 mt-1">
                        <FiCheckCircle className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
                        <span className="text-[9px] font-semibold text-emerald-600">Verified</span>
                      </div>
                    )}
                    <button
                      onClick={() => navigate('/user/update-profile')}
                      className="mt-1.5 flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-border-color text-[9px] md:text-[10px] font-semibold text-secondary-text hover:bg-light-bg transition-colors"
                    >
                      <FiEdit3 className="w-2.5 h-2.5" />
                      Edit Profile
                    </button>
                  </div>
                </div>
              </motion.div>

              {/* Designer Active Plan Card */}
              {/* Plans are switched off for now: active plan card hidden (temporarily) */}
              {false && userProfile.plans && userProfile.plans.isActive && (
                <motion.div
                  variants={itemVariants}
                  onClick={() => navigate('/user/my-plan')}
                  className="relative overflow-hidden rounded-lg p-5 text-white cursor-pointer group transition-all"
                  style={{
                    background: `linear-gradient(135deg, ${themeColors.brand.teal} -10%, ${themeColors.brand.orange} 120%)`,
                    boxShadow: `0 20px 40px -12px ${themeColors.brand.teal}40`
                  }}
                >
                  {/* Decorative elements */}
                  <div className="absolute -right-6 -top-6 w-32 h-32 bg-white/10 rounded-full blur-2xl group-hover:scale-125 transition-transform duration-700"></div>
                  <div className="absolute -left-10 -bottom-10 w-40 h-40 bg-black/10 rounded-full blur-3xl group-hover:scale-110 transition-transform duration-500"></div>

                  <div className="relative z-10 flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <FiShield className="w-4 h-4 text-white/80" />
                        <span className="text-[10px] md:text-xs font-bold uppercase tracking-[0.2em] text-white/70">Membership Status</span>
                      </div>
                      <h3 className="text-xl md:text-2xl font-bold mb-1">{userProfile.plans.name}</h3>
                      <div className="flex items-center gap-1.5 px-2.5 py-0.5 bg-white/10 backdrop-blur-md rounded-full w-fit mt-2 border border-white/10">
                        <div className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse"></div>
                        <span className="text-[10px] md:text-xs font-bold uppercase tracking-wider">Expires: {new Date(userProfile.plans.expiry).toLocaleDateString()}</span>
                      </div>
                    </div>

                    <div className="w-12 h-12 md:w-14 md:h-14 bg-white/20 backdrop-blur-md rounded-md flex items-center justify-center border border-white/20 shadow-inner group-hover:rotate-12 transition-transform duration-500">
                      <FiZap className="w-6 h-6 md:w-7 md:h-7 fill-white text-white drop-shadow-lg" />
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/10 flex justify-between items-center relative z-10">
                    <span className="text-xs md:text-sm font-bold text-white/80">Manage Benefits</span>
                    <FiChevronRight className="w-4 h-4 md:w-5 md:h-5 opacity-70 group-hover:translate-x-1 transition-transform" />
                  </div>
                </motion.div>
              )}

              {/* Quick Actions Grid */}
              <motion.div variants={itemVariants} className="grid grid-cols-2 gap-2.5">
                {/* Wallet Balance Card */}
                <button
                  onClick={() => navigate('/user/wallet')}
                  className="bg-card-bg p-3 rounded-lg border border-border-color shadow-sm hover:shadow-md transition-all text-left group flex flex-col justify-between"
                >
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                      style={{ backgroundColor: '#B33A3515', color: '#B33A35' }}
                    >
                      <MdAccountBalanceWallet className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[9px] text-secondary-text font-semibold uppercase tracking-wider block leading-tight">Wallet Balance</span>
                      <p className={`text-sm font-bold leading-tight ${userProfile.walletBalance < 0 ? 'text-red-500' : 'text-dark-text'}`}>
                        ₹{Math.abs(userProfile.walletBalance || 0).toLocaleString('en-IN')}
                        {userProfile.walletBalance < 0 && <span className="text-[8px] font-normal ml-1">(Penalty)</span>}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between mt-2" style={{ color: '#B33A35' }}>
                    <span className="text-[10px] font-bold">View Wallet</span>
                    <FiChevronRight className="w-3 h-3" />
                  </div>
                </button>

                {/* Rewards Card */}
                <button
                  onClick={() => navigate('/user/rewards')}
                  className="bg-card-bg p-3 rounded-lg border border-border-color shadow-sm hover:shadow-md transition-all text-left group flex flex-col justify-between"
                >
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                      style={{ backgroundColor: '#B33A3515', color: '#B33A35' }}
                    >
                      <FiGift className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="text-[9px] text-secondary-text font-semibold uppercase tracking-wider block leading-tight">Rewards</span>
                      <p className="text-sm font-bold text-dark-text leading-tight">Refer & Earn</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between mt-2" style={{ color: '#B33A35' }}>
                    <span className="text-[10px] font-bold">Invite</span>
                    <FiChevronRight className="w-3 h-3" />
                  </div>
                </button>
              </motion.div>

              {/* Desktop / Tablet Log Out Button */}
              <div className="hidden md:block pt-1">
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={handleLogout}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-red-500 hover:bg-red-600 active:bg-red-700 text-white text-xs md:text-sm font-bold uppercase tracking-wider rounded-md shadow-md transition-all"
                >
                  <FiLogOut className="w-3.5 h-3.5 md:w-4 md:h-4" />
                  <span>Log out</span>
                </motion.button>
              </div>
            </div>

            {/* Right Column: Menu Groups (Activity, Preferences, Support & More) */}
            <div className="md:col-span-7 lg:col-span-7 space-y-2.5">
              {/* Activity */}
              <motion.div variants={itemVariants}>
                <h3 className="text-xs md:text-sm font-bold text-gray-400 uppercase tracking-widest mb-1.5 pl-1">Activity</h3>
                <div className="bg-card-bg rounded-lg border border-border-color shadow-sm overflow-hidden">
                  <MenuItem
                    icon={FiClipboard}
                    label="My Bookings"
                    onClick={() => navigate('/user/my-bookings')}
                  />
                  {/* Plans are switched off for now (temporarily commented out)
                  <MenuItem
                    icon={FiFileText}
                    label="My Plans"
                    onClick={() => navigate('/user/my-plan')}
                  />
                  */}
                  <MenuItem
                    icon={FiStar}
                    label="My Ratings"
                    onClick={() => navigate('/user/my-rating')}
                    isLast={true}
                  />
                </div>
              </motion.div>

              {/* Preferences */}
              <motion.div variants={itemVariants}>
                <h3 className="text-xs md:text-sm font-bold text-gray-400 uppercase tracking-widest mb-2.5 pl-1">Preferences</h3>
                <div className="bg-card-bg rounded-lg border border-border-color shadow-sm overflow-hidden">
                  <MenuItem
                    icon={isDark ? FiMoon : FiSun}
                    label="Appearance"
                    badge={themeMode === 'system' ? 'System' : (isDark ? 'Dark' : 'Light')}
                    onClick={() => setShowAppearanceModal(true)}
                  />
                  <MenuItem
                    icon={FiMapPin}
                    label="Manage Addresses"
                    onClick={() => navigate('/user/manage-addresses')}
                  />
                  <MenuItem
                    icon={FiSettings}
                    label="Settings"
                    onClick={() => navigate('/user/settings')}
                    isLast={true}
                  />
                </div>
              </motion.div>

              {/* Support & Legal */}
              <motion.div variants={itemVariants}>
                <h3 className="text-xs md:text-sm font-bold text-gray-400 uppercase tracking-widest mb-2.5 pl-1">Support & More</h3>
                <div className="bg-card-bg rounded-lg border border-border-color shadow-sm overflow-hidden">
                  <MenuItem
                    icon={FiHeadphones}
                    label="Help Center"
                    onClick={() => navigate('/user/help-support')}
                  />
                  <MenuItem
                    icon={FiMessageCircle}
                    label="Support Tickets"
                    onClick={() => navigate('/user/support-tickets')}
                  />

                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    onClick={() => navigate('/user/about-cleaning-expert')}
                    className="w-full flex items-center justify-between px-3 py-2.5 md:px-4 md:py-3.5 bg-card-bg hover:bg-gray-50/50 dark:hover:bg-zinc-800/40 transition-colors group cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-2.5 md:gap-3.5">
                      <div className="w-7.5 h-7.5 md:w-9 md:h-9 rounded-md flex items-center justify-center bg-gray-500/10 transition-colors group-hover:bg-opacity-80 shrink-0">
                        <Logo className="w-6 h-6 md:w-7 md:h-7" iconOnly={true} />
                      </div>
                      <span className="font-semibold text-xs sm:text-sm md:text-base text-dark-text">About Doormeets</span>
                    </div>
                    <FiChevronRight className="w-4 h-4 md:w-5 md:h-5 text-gray-400 group-hover:text-teal-500 transition-colors" />
                  </motion.button>
                </div>
              </motion.div>



              <motion.div variants={itemVariants} className="text-center md:text-left pt-2 pb-4">
                <p className="text-xs md:text-sm font-medium text-gray-400">Version 7.6.27 R547</p>
              </motion.div>
            </div>
          </div>
        </motion.main>
      </div>

      {/* Appearance Selection Bottom Sheet Modal */}
      {showAppearanceModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm animate-fadeIn p-0 md:p-4 md:items-center">
          <div
            className="w-full max-w-md rounded-t-3xl md:rounded-3xl p-5 shadow-2xl border animate-slideUp space-y-3"
            style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  Appearance
                </h3>
                <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Customize how Doormeets looks on your device
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAppearanceModal(false)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold cursor-pointer hover:opacity-80 active:scale-95 transition-all"
                style={{ backgroundColor: 'var(--background)', color: 'var(--text-primary)' }}
              >
                ✕
              </button>
            </div>

            {/* 3 Option Cards - Compact */}
            <div className="space-y-2 pt-1">
              {[
                {
                  id: 'system',
                  title: 'System Default',
                  description: 'Follow your device settings.',
                  icon: FiSmartphone,
                  iconBg: 'bg-blue-500/10 text-blue-500 dark:bg-blue-400/10 dark:text-blue-400'
                },
                {
                  id: 'light',
                  title: 'Light Mode',
                  description: 'Always use light appearance.',
                  icon: FiSun,
                  iconBg: 'bg-amber-500/10 text-amber-500 dark:bg-amber-400/10 dark:text-amber-400'
                },
                {
                  id: 'dark',
                  title: 'Dark Mode',
                  description: 'Always use dark appearance.',
                  icon: FiMoon,
                  iconBg: 'bg-purple-500/10 text-purple-500 dark:bg-purple-400/10 dark:text-purple-400'
                }
              ].map((option) => {
                const Icon = option.icon;
                const isSelected = themeMode === option.id;

                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      setThemeMode(option.id);
                      setTimeout(() => setShowAppearanceModal(false), 180);
                    }}
                    className={`w-full rounded-xl py-2.5 px-3 flex items-center justify-between transition-all duration-300 cursor-pointer text-left border ${
                      isSelected
                        ? 'border-[#B33A35] ring-1 ring-[#B33A35]/30'
                        : 'border-border-color'
                    }`}
                    style={{ backgroundColor: 'var(--card-bg)' }}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${option.iconBg}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-xs font-semibold block leading-tight" style={{ color: 'var(--text-primary)' }}>
                          {option.title}
                        </span>
                        <span className="text-[11px] mt-0.5 block font-normal leading-tight" style={{ color: 'var(--text-secondary)' }}>
                          {option.description}
                        </span>
                      </div>
                    </div>

                    <div
                      className={`w-4.5 h-4.5 rounded-full flex items-center justify-center transition-all ${
                        isSelected
                          ? 'bg-[#B33A35] text-white shadow-xs scale-100'
                          : 'border-2 border-gray-300 dark:border-zinc-700 bg-transparent'
                      }`}
                    >
                      {isSelected && <FiCheck className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Custom Transparent SOS Modal */}
      {showSOSModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="w-full max-w-xs bg-card-bg/90 border border-red-500/20 backdrop-blur-md rounded-2xl p-5 shadow-2xl space-y-4 text-center"
          >
            <div className="w-12 h-12 bg-red-500/10 rounded-full flex items-center justify-center mx-auto border border-red-500/30">
              <FiShield className="w-6 h-6 text-red-500 animate-pulse" style={{ color: '#ef4444' }} />
            </div>
            
            <div className="space-y-1">
              <h3 className="text-sm font-extrabold text-red-500 tracking-tight" style={{ fontFamily: "'Outfit', sans-serif" }}>
                EMERGENCY SOS ALERT
              </h3>
              <p className="text-[11px] text-dark-text leading-relaxed font-semibold">
                Are you in danger? Triggering SOS will immediately alert our emergency response team and dispatch assistance with coordinates.
              </p>
            </div>

            <div className="space-y-3 pt-2">
              {/* Drag-to-confirm Slider */}
              <div className="relative w-full h-11 bg-red-500/10 border border-red-500/20 rounded-full flex items-center justify-start p-1 overflow-hidden select-none">
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-red-500 animate-pulse">
                    Slide to Confirm
                  </span>
                </div>

                <motion.div
                  drag="x"
                  dragConstraints={{ left: 0, right: 190 }}
                  dragElastic={0.1}
                  dragSnapToOrigin={true}
                  onDragEnd={(event, info) => {
                    if (info.offset.x >= 170) {
                      executeSOSAlert();
                    }
                  }}
                  className="w-9 h-9 bg-red-500 rounded-full flex items-center justify-center shadow-md cursor-grab active:cursor-grabbing z-10"
                >
                  <FiShield className="w-4.5 h-4.5 text-white" />
                </motion.div>
              </div>

              {/* Cancel Button */}
              <button
                onClick={() => setShowSOSModal(false)}
                className="w-full py-2 rounded-xl hover:bg-gray-50/50 dark:hover:bg-zinc-800/40 text-[10px] font-black uppercase tracking-wider text-secondary-text transition-colors cursor-pointer"
              >
                Go Back
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
};

export default Account;

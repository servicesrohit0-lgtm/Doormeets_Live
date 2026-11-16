import React, { useState, useEffect, memo, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { FiHome, FiBriefcase, FiTarget, FiAward, FiUser } from 'react-icons/fi';
import { HiHome, HiBriefcase, HiUser } from 'react-icons/hi';
import { FaWallet } from 'react-icons/fa';
import { vendorTheme as themeColors } from '../../../../theme';

const BottomNav = memo(() => {
  const navigate = useNavigate();
  const location = useLocation();
  const [pendingJobsCount, setPendingJobsCount] = useState(0);

  // Load pending jobs count from localStorage
  useEffect(() => {
    const updatePendingCount = () => {
      try {
        // Count active jobs (PENDING only) to show new requests
        const acceptedBookings = JSON.parse(localStorage.getItem('vendorAcceptedBookings') || '[]');
        const activeJobs = acceptedBookings.filter(job => job.status === 'PENDING');
        setPendingJobsCount(activeJobs.length);
      } catch (error) {
        console.error('Error reading pending jobs:', error);
      }
    };

    updatePendingCount();
    window.addEventListener('storage', updatePendingCount);
    window.addEventListener('vendorJobsUpdated', updatePendingCount);

    return () => {
      window.removeEventListener('storage', updatePendingCount);
      window.removeEventListener('vendorJobsUpdated', updatePendingCount);
    };
  }, []);

  const navItems = useMemo(() => {
    const badgeCount = pendingJobsCount;
    const isWorker = localStorage.getItem('role') === 'worker' || location.pathname.startsWith('/worker');

    if (isWorker) {
      return [
        { path: '/worker/dashboard', icon: FiHome, activeIcon: HiHome, label: 'Home' },
        { path: '/worker/jobs', icon: FiBriefcase, activeIcon: HiBriefcase, label: 'Active Jobs', badge: badgeCount },
        { path: '/worker/profile', icon: FiUser, activeIcon: HiUser || FiUser, label: 'Profile' },
      ];
    }

    return [
      { path: '/vendor/dashboard', icon: FiHome, activeIcon: HiHome, label: 'Home' },
      { path: '/vendor/jobs', icon: FiBriefcase, activeIcon: HiBriefcase, label: 'Active Jobs', badge: badgeCount },
      { path: '/vendor/wallet', icon: FaWallet, activeIcon: FaWallet, label: 'Wallet' },
      { path: '/vendor/targets', icon: FiTarget, activeIcon: FiTarget, label: 'Target' },
    ];
  }, [pendingJobsCount, location.pathname]);

  const handleNavClick = (path) => {
    if (location.pathname !== path) {
      navigate(path);
    }
  };

  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  // Detect mobile keyboard opening/closing via visualViewport or focus events
  useEffect(() => {
    const handleFocus = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
        setIsKeyboardVisible(true);
      }
    };
    const handleBlur = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
        // Small timeout to check if focus moved to another input
        setTimeout(() => {
          const activeTag = document.activeElement ? document.activeElement.tagName : '';
          if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) {
            setIsKeyboardVisible(false);
          }
        }, 100);
      }
    };

    const isEditableFocused = () => {
      const active = document.activeElement;
      return !!active && (
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) || active.isContentEditable
      );
    };

    const handleResize = () => {
      const keyboardOpen = !!window.visualViewport
        && window.visualViewport.height < window.innerHeight * 0.85
        && isEditableFocused();
      // Always recalculate in both directions. On iOS the keyboard can close while the
      // viewport event arrives after focusout; leaving this true would keep the nav hidden.
      setIsKeyboardVisible(keyboardOpen);
    };

    // Initial check in case focused on mount
    if (isEditableFocused()) {
      setIsKeyboardVisible(true);
    }

    window.addEventListener('focusin', handleFocus);
    window.addEventListener('focusout', handleBlur);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleResize);
    }

    return () => {
      window.removeEventListener('focusin', handleFocus);
      window.removeEventListener('focusout', handleBlur);
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', handleResize);
      }
    };
  }, []);

  // Hide nav when specific routes are active (booking alerts, maps)
  // Worker booking/map/alert screens share this same BottomNav (WorkerRoutes.jsx renders it
  // unconditionally) — this used to only list /vendor/... prefixes, so the nav bar never hid
  // itself on a worker's own /worker/booking/:id/map or /worker/booking-alert/:id screens,
  // overlapping content it correctly stays out of the way of for vendors.
  const hideNavRoutes = [
    '/vendor/booking-alert/',
    '/vendor/booking/',
    '/worker/booking-alert/',
    '/worker/booking/',
  ];

  const shouldHideNav = isKeyboardVisible || hideNavRoutes.some(route =>
    location.pathname.includes(route) &&
    (location.pathname.includes('/map') || location.pathname.includes('/alert/'))
  );

  if (shouldHideNav) {
    return null;
  }

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 bg-white dark:bg-zinc-900 border-t border-gray-200 dark:border-zinc-800"
      style={{
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        width: '100%',
        zIndex: 40,
        willChange: 'transform',
        transform: 'translateZ(0)',
        boxShadow: '0 -4px 16px rgba(0, 0, 0, 0.06)',
        paddingBottom: 'max(4px, env(safe-area-inset-bottom, 4px))',
      }}
    >
      <div className="flex items-center justify-around px-1 py-1 max-w-lg mx-auto">
        {navItems.map((item) => {
          const prefix = localStorage.getItem('role') === 'worker' ? '/worker' : '/vendor';
          const isActive = location.pathname === item.path ||
            (item.path === `${prefix}/dashboard` && (location.pathname === '/vendor' || location.pathname === '/worker'));
          const IconComponent = isActive ? item.activeIcon : item.icon;

          return (
            <button
              key={item.path}
              onClick={() => handleNavClick(item.path)}
              className="flex-1 max-w-[80px] flex flex-col items-center justify-center relative h-11 md:h-12 rounded-md transition-all duration-200 group active:scale-95"
            >
              {/* Active Indicator Bar - Top Accent */}
              {isActive && (
                <div
                  className="absolute -top-1 w-10 h-[3px] rounded-b-full z-20"
                  style={{
                    backgroundColor: themeColors.button,
                    boxShadow: `0 2px 6px ${themeColors.button}66`,
                  }}
                />
              )}

              {/* Active Background - Very Subtle Tint */}
              {isActive && (
                <div
                  className="absolute inset-0 rounded-md"
                  style={{ backgroundColor: `${themeColors.button}14` }}
                />
              )}

              <div className="relative z-10 flex flex-col items-center justify-center py-0.5">
                <div className="relative">
                  <IconComponent
                    className={`w-5 h-5 transition-all duration-200 ${isActive ? 'scale-105' : 'text-gray-400 group-hover:text-gray-600'}`}
                    style={{
                      color: isActive ? themeColors.button : '#9CA3AF',
                    }}
                  />
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className="absolute bg-gradient-to-br from-red-500 to-red-600 text-white font-bold rounded-full flex items-center justify-center z-50"
                      style={{
                        top: '-5px',
                        right: '-7px',
                        minWidth: '15px',
                        height: '15px',
                        padding: '0 3px',
                        fontSize: '9px',
                        lineHeight: '15px',
                        border: '1.5px solid white',
                        boxShadow: '0 2px 4px rgba(239, 68, 68, 0.4)',
                      }}
                    >
                      {item.badge > 9 ? '9+' : item.badge}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[9px] md:text-[10px] tracking-tight mt-0.5 transition-colors duration-200 ${isActive ? 'font-bold' : 'font-medium text-gray-500'}`}
                  style={{
                    color: isActive ? themeColors.button : '#6B7280',
                  }}
                >
                  {item.label}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </nav>
  );
});

BottomNav.displayName = 'BottomNav';
export default BottomNav;



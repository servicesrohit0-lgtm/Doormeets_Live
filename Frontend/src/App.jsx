import SeoRouter from './seo/SeoRouter';
import React, { useEffect } from 'react'; // Updated index to .jsx
import { BrowserRouter, useLocation, useNavigationType } from 'react-router-dom';
import { Toaster, toast } from 'react-hot-toast';

// App-wide: no red error toasts anywhere (user/vendor/admin/worker) — every call site still runs
// its own error handling (state, redirects, etc.), this only silences the toast.error() popup
// itself. Patched once here since every module imports the same 'react-hot-toast' singleton.
toast.error = () => ''; 
import AppRoutes from './routes';
import { SocketProvider } from './context/SocketContext';
import { CartProvider } from './context/CartContext';
import { CityProvider } from './context/CityContext';
import { LanguageProvider } from './context/LanguageContext';
import { LocationPermissionChecker } from './components/common';
import BidAlertModal from './modules/user/components/booking/BidAlertModal';
import { initializePushNotifications, setupForegroundNotificationHandler } from './services/pushNotificationService';

// pathname+search -> last known scrollY, kept for the life of the tab (module scope, not
// component state, so it survives this component's own re-mounts).
const scrollPositions = new Map();

// Handles both directions of scroll on route change: jump to top on a genuine forward
// navigation (clicking into a new page), and restore the exact prior position on a POP
// (browser/in-app Back or Forward).
//
// The browser's OWN native scroll restoration (history.scrollRestoration, default 'auto') does
// NOT reliably do this for an SPA route change — no real document navigation happens, so there's
// nothing for the browser to restore against, and simply not fighting it (as this used to do)
// left every Back press dumping the user at the top regardless. So the position is tracked and
// restored by hand instead: saved continuously while scrolling on the page being left, and
// re-applied a few times after landing back on it, since that page may still be fetching its
// own data and not be tall enough to scroll to the saved offset on the very first attempt.
const ScrollToTop = () => {
  const location = useLocation();
  const navigationType = useNavigationType();
  const key = `${location.pathname}${location.search}`;

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 0) {
        scrollPositions.set(key, window.scrollY);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [key]);

  useEffect(() => {
    if (navigationType === 'POP' && scrollPositions.has(key)) {
      const savedY = scrollPositions.get(key);
      if (savedY > 0) {
        let attempts = 0;
        const tryRestore = () => {
          window.scrollTo(0, savedY);
          attempts += 1;
          if (attempts < 15 && Math.abs(window.scrollY - savedY) > 20) {
            setTimeout(tryRestore, 80);
          }
        };
        tryRestore();
      }
    } else {
      window.scrollTo(0, 0);
    }
  }, [location.pathname, location.search, navigationType]);

  return null;
};

// Route helper to force light theme on vendor/worker panels
const ThemeRouteManager = () => {
  const location = useLocation();

  useEffect(() => {
    const isDashboardOrPanel = location.pathname.startsWith('/admin') || location.pathname.startsWith('/vendor') || location.pathname.startsWith('/worker');
    if (isDashboardOrPanel) {
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.classList.remove('dark');
    } else {
      const savedTheme = localStorage.getItem('theme') || 'light';
      if (savedTheme === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.removeAttribute('data-theme');
        document.documentElement.classList.remove('dark');
      }
    }
  }, [location.pathname]);

  return null;
};

function App() {
  // Initialize push notifications and AudioContext unlock on app load
  useEffect(() => {
    initializePushNotifications();

    const unlockAudio = () => {
      import('./utils/notificationSound').then((module) => {
        module.unlockAudioContext();
      }).catch(err => console.error('Failed to load notificationSound:', err));
      window.removeEventListener('click', unlockAudio);
      window.removeEventListener('touchstart', unlockAudio);
    };
    window.addEventListener('click', unlockAudio);
    window.addEventListener('touchstart', unlockAudio);

    // Setup foreground notification handler
    setupForegroundNotificationHandler((payload) => {
      // console.log('📬 Notification received:', payload);

      // Dispatch update events for listening components to refresh UI
      window.dispatchEvent(new Event('vendorJobsUpdated'));
      window.dispatchEvent(new Event('vendorStatsUpdated'));
      window.dispatchEvent(new Event('workerJobsUpdated'));
      window.dispatchEvent(new Event('userBookingsUpdated'));

      // Also dispatch generic one if needed
      window.dispatchEvent(new Event('appNotificationReceived'));
    });
  }, []);

  return (
    <BrowserRouter>
      <ScrollToTop />
      <SeoRouter />
      <ThemeRouteManager />
      <LanguageProvider>
        <SocketProvider>
          <CityProvider>
            <CartProvider>
              <div className="App">
                <AppRoutes />
                <LocationPermissionChecker />
                <BidAlertModal />
                <Toaster
                  position="top-center"
                  reverseOrder={false}
                  containerStyle={{ zIndex: 999999 }}
                  toastOptions={{
                    duration: 2000,
                    style: {
                      background: '#333',
                      color: '#fff',
                      borderRadius: '10px',
                      padding: '12px 20px',
                      zIndex: 999999,
                    },
                    success: {
                      duration: 1000,
                      style: {
                        zIndex: 999999,
                      },
                    },
                  }}
                />
              </div>
            </CartProvider>
          </CityProvider>
        </SocketProvider>
      </LanguageProvider>
    </BrowserRouter>
  );
}

export default App;

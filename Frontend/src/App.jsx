import React, { useEffect } from 'react'; // Updated index to .jsx
import { BrowserRouter, useLocation, useNavigationType } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import AppRoutes from './routes';
import { SocketProvider } from './context/SocketContext';
import { CartProvider } from './context/CartContext';
import { CityProvider } from './context/CityContext';
import { LocationPermissionChecker } from './components/common';
import BidAlertModal from './modules/user/components/booking/BidAlertModal';
import { initializePushNotifications, setupForegroundNotificationHandler } from './services/pushNotificationService';

// Component to handle scroll to top on route change
const ScrollToTop = () => {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();

  useEffect(() => {
    // Only force scroll-to-top on a genuine forward navigation (clicking into a new page).
    // A POP — browser/in-app Back (or Forward) — used to hit this same effect and get yanked
    // back to (0,0) regardless, wiping out exactly the scroll position (e.g. next to the
    // variant a user just booked) they were returning to. The browser's own scroll restoration
    // (history.scrollRestoration defaults to 'auto', never overridden here) already puts them
    // back where they were on a POP — this just has to stop fighting it.
    if (navigationType !== 'POP') {
      window.scrollTo(0, 0);
    }
  }, [pathname, navigationType]);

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
      <ThemeRouteManager />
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
                  error: {
                    duration: 3000,
                    style: {
                      background: '#EF4444',
                      color: '#fff',
                      zIndex: 999999,
                    },
                  },
                }}
              />
            </div>
          </CartProvider>
        </CityProvider>
      </SocketProvider>
    </BrowserRouter>
  );
}

export default App;

import React, { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import PageTransition from '../components/common/PageTransition';
import BottomNav from '../components/layout/BottomNav';
import ErrorBoundary from '../components/common/ErrorBoundary';
import ProtectedRoute from '../../../components/auth/ProtectedRoute';
import PublicRoute from '../../../components/auth/PublicRoute';
import CashLimitModal from '../components/common/CashLimitModal'; // Import
import GlobalBookingAlert from '../components/common/GlobalBookingAlert';
import LogoLoader from '../../../components/common/LogoLoader';
// Loaded eagerly (not lazy) — a vendor tapping a training video used to see the Suspense
// fallback (LogoLoader, a full logo/spinner screen) flash for a frame while this page's chunk
// downloaded, before the actual video list/player ever appeared. Bundled into the main chunk
// instead so the training page renders immediately, same as every other non-lazy import here.
import Training from '../pages/Training';
// import useAppNotifications from '../../../hooks/useAppNotifications.jsx'; // Handled globally

// Lazy load wrapper with error handling (same as user app)
const lazyLoad = (importFunc) => {
  return lazy(() => {
    return Promise.resolve(importFunc()).catch((error) => {
      console.error('Failed to load vendor page:', error);

      // Auto-reload once if dynamic import fails due to new deployment or missing chunk
      const isChunkError = /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i.test(error?.message || '');
      const hasReloaded = sessionStorage.getItem('chunk_reload_done');

      if (isChunkError && !hasReloaded) {
        sessionStorage.setItem('chunk_reload_done', 'true');
        window.location.reload();
        return new Promise(() => {});
      }

      // Return a fallback component wrapped in a Promise
      return Promise.resolve({
        default: () => (
          <div className="flex items-center justify-center min-h-screen bg-white">
            <div className="text-center p-6">
              <h2 className="text-xl font-bold text-gray-800 mb-2">Failed to load page</h2>
              <p className="text-gray-600 mb-4">Please refresh the page or try again later.</p>
              <button
                onClick={() => window.location.reload()}
                className="px-6 py-3 rounded-xl text-white font-semibold transition-all duration-300 hover:opacity-90"
                style={{ backgroundColor: '#347989' }}
              >
                Refresh Page
              </button>
            </div>
          </div>
        ),
      });
    });
  });
};

// Lazy load vendor pages for code splitting
const Login = lazyLoad(() => import('../pages/login'));
const Signup = lazyLoad(() => import('../pages/signup'));
const PendingApproval = lazyLoad(() => import('../pages/PendingApproval'));
const SubscriptionSelection = lazyLoad(() => import('../pages/Subscription/SubscriptionSelection'));
const VerificationGate = lazyLoad(() => import('../pages/VerificationGate'));
const PartnerRegistration = lazyLoad(() => import('../pages/PartnerRegistration'));
const PrivacyPolicyConsent = lazyLoad(() => import('../pages/PrivacyPolicyConsent'));
const Dashboard = lazyLoad(() => import('../pages/Dashboard'));
const BookingAlert = lazyLoad(() => import('../pages/BookingAlert'));
const BookingAlerts = lazyLoad(() => import('../pages/BookingAlerts'));
const BookingDetails = lazyLoad(() => import('../pages/BookingDetails'));
const FinalBill = lazyLoad(() => import('../pages/FinalBill'));
const BookingTimeline = lazyLoad(() => import('../pages/BookingTimeline'));
const ActiveJobs = lazyLoad(() => import('../pages/ActiveJobs'));
const WorkersList = lazyLoad(() => import('../pages/WorkersList'));
const AddEditWorker = lazyLoad(() => import('../pages/AddEditWorker'));
const AssignWorker = lazyLoad(() => import('../pages/AssignWorker'));
const Earnings = lazyLoad(() => import('../pages/Earnings'));
const Wallet = lazyLoad(() => import('../pages/Wallet'));
const CreditHistory = lazyLoad(() => import('../pages/Wallet/CreditHistory'));
const CreditPurchase = lazyLoad(() => import('../pages/Wallet/CreditPurchase'));
const WithdrawalRequest = lazyLoad(() => import('../pages/WithdrawalRequest'));
const Profile = lazyLoad(() => import('../pages/Profile'));
const ProfileDetails = lazyLoad(() => import('../pages/Profile/ProfileDetails'));
const EditProfile = lazyLoad(() => import('../pages/Profile/EditProfile'));
const BookingMap = lazyLoad(() => import('../pages/BookingMap'));
const Settings = lazyLoad(() => import('../pages/Settings'));
const AddressManagement = lazyLoad(() => import('../pages/AddressManagement'));
const Notifications = lazyLoad(() => import('../pages/Notifications'));
const SettlementRequest = lazyLoad(() => import('../pages/Wallet/SettlementRequest'));
const SettlementHistory = lazyLoad(() => import('../pages/Wallet/SettlementHistory'));
const MyRatings = lazyLoad(() => import('../pages/MyRatings'));
const AboutCleaningExpert = lazyLoad(() => import('../pages/AboutCleaningExpert'));
const MyLevel = lazyLoad(() => import('../pages/MyLevel'));

// Training module lazy loading (Training itself is imported eagerly above, not lazy)
const MCQTest = lazyLoad(() => import('../pages/Training/MCQTest'));
const TrainingResult = lazyLoad(() => import('../pages/Training/TrainingResult'));

const SupportList = lazyLoad(() => import('../pages/Support/index'));
const TicketDetails = lazyLoad(() => import('../pages/Support/TicketDetails'));
const MyServices = lazyLoad(() => import('../pages/MyServices'));
const Categories = lazyLoad(() => import('../pages/Categories'));
const Products = lazyLoad(() => import('../pages/Products'));
const CategoryDetail = lazyLoad(() => import('../pages/Categories/CategoryDetail'));
const PaintingConsultations = lazyLoad(() => import('../pages/PaintingConsultation'));
const PaintingJobs = lazyLoad(() => import('../pages/PaintingJobs'));
import PaintingJobAlert from '../components/painting/PaintingJobAlert';
const OfflineSchedule = lazyLoad(() => import('../pages/OfflineSchedule'));
const PrivacyPolicy = lazyLoad(() => import('../../user/pages/PrivacyPolicy'));
const PublicSupport = lazyLoad(() => import('../../../components/common/PublicSupport'));
const TermsAndConditions = lazyLoad(() => import('../../user/pages/TermsAndConditions'));

// Loading fallback component
const LoadingFallback = () => (
  <LogoLoader />
);

// The pages a vendor moves between most are fetched quietly once the app is idle, so tapping a tab opens
// instantly instead of showing the loading logo while its file downloads. Skipped on data saver / 2G.
const prefetchMainPages = () => {
  const conn = typeof navigator !== 'undefined' ? navigator.connection : null;
  if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return;
  [
    () => import('../pages/Dashboard'),
    () => import('../pages/ActiveJobs'),
    () => import('../pages/BookingDetails'),
    () => import('../pages/Wallet'),
    () => import('../pages/Profile'),
    () => import('../pages/Notifications'),
    () => import('../pages/Earnings')
  ].forEach((load, i) => setTimeout(() => { load().catch(() => {}); }, i * 400));
};

// /vendor/support shows the ticket list for a logged-in vendor, but a visitor who is not logged in
// should land on the public contact page instead of being bounced to /vendor/login.
const hasVendorToken = () => !!(sessionStorage.getItem('vendorAccessToken') || localStorage.getItem('vendorAccessToken'));

const VendorRoutes = () => {
  const location = useLocation();

  useEffect(() => {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
    const handle = idle(prefetchMainPages);
    return () => { if (window.cancelIdleCallback && typeof handle === 'number') window.cancelIdleCallback(handle); };
  }, []);

  // Check if current route should hide bottom nav (auth routes or map)
  const shouldHideBottomNav = location.pathname === '/vendor/login' ||
    location.pathname === '/vendor/signup' ||
    location.pathname === '/vendor/register' ||
    location.pathname === '/vendor/contact-support' ||
    location.pathname === '/vendor/privacy-policy' ||
    location.pathname === '/vendor/terms-and-conditions' ||
    (location.pathname === '/vendor/support' && !hasVendorToken()) ||
    location.pathname === '/vendor/verification' ||
    location.pathname === '/vendor/policy-consent' ||
    location.pathname === '/vendor/pending-approval' ||
    location.pathname === '/vendor/subscription' ||
    location.pathname.endsWith('/map') ||
    location.pathname.includes('/booking-alert/');

  const shouldShowBottomNav = !shouldHideBottomNav;

  return (
    <ErrorBoundary>
      {/* Main content area - leaves space for bottom nav when needed */}
      <div className={shouldShowBottomNav ? "pb-14 md:pb-16" : ""}>
        <Suspense fallback={<LoadingFallback />}>
          <PageTransition>
            <Routes>
              {/* Public routes */}
              <Route path="/login" element={<PublicRoute userType="vendor"><Login /></PublicRoute>} />
              <Route path="/signup" element={<PublicRoute userType="vendor"><PartnerRegistration key="public" mode="public" /></PublicRoute>} />
              <Route path="/register" element={<ProtectedRoute userType="vendor"><PartnerRegistration key="authed" mode="authed" /></ProtectedRoute>} />
              <Route path="/contact-support" element={<PublicSupport app="vendor" />} />
              <Route path="pending-approval" element={<PendingApproval />} />
              <Route path="subscription" element={<SubscriptionSelection />} />
              <Route path="policy-consent" element={<PrivacyPolicyConsent />} />
              <Route path="verification" element={<ProtectedRoute userType="vendor"><VerificationGate /></ProtectedRoute>} />

              {/* Protected routes (auth required) */}
              <Route path="/" element={<ProtectedRoute userType="vendor"><Navigate to="dashboard" replace /></ProtectedRoute>} />
              <Route path="/dashboard" element={<ProtectedRoute userType="vendor"><Dashboard /></ProtectedRoute>} />
              <Route path="/booking-alerts" element={<ProtectedRoute userType="vendor"><BookingAlerts /></ProtectedRoute>} />
              <Route path="/booking-alert/:id" element={<ProtectedRoute userType="vendor"><BookingAlert /></ProtectedRoute>} />
              <Route path="/booking/:id" element={<ProtectedRoute userType="vendor"><BookingDetails /></ProtectedRoute>} />
              <Route path="/booking/:id/final-bill" element={<ProtectedRoute userType="vendor"><FinalBill /></ProtectedRoute>} />
              <Route path="/booking/:id/map" element={<ProtectedRoute userType="vendor"><BookingMap /></ProtectedRoute>} />
              <Route path="/booking/:id/timeline" element={<ProtectedRoute userType="vendor"><BookingTimeline /></ProtectedRoute>} />
              <Route path="/jobs" element={<ProtectedRoute userType="vendor"><ActiveJobs /></ProtectedRoute>} />
              <Route path="/workers" element={<ProtectedRoute userType="vendor"><WorkersList /></ProtectedRoute>} />
              <Route path="/workers/add" element={<ProtectedRoute userType="vendor"><AddEditWorker /></ProtectedRoute>} />
              <Route path="/workers/:id/edit" element={<ProtectedRoute userType="vendor"><AddEditWorker /></ProtectedRoute>} />
              <Route path="/booking/:id/assign-worker" element={<ProtectedRoute userType="vendor"><AssignWorker /></ProtectedRoute>} />
              <Route path="/earnings" element={<ProtectedRoute userType="vendor"><Earnings /></ProtectedRoute>} />
              <Route path="/wallet" element={<ProtectedRoute userType="vendor"><Wallet /></ProtectedRoute>} />
              <Route path="/wallet/credit-history" element={<ProtectedRoute userType="vendor"><CreditHistory /></ProtectedRoute>} />
              <Route path="/wallet/credit-purchase" element={<ProtectedRoute userType="vendor"><CreditPurchase /></ProtectedRoute>} />
              <Route path="/wallet/withdraw" element={<ProtectedRoute userType="vendor"><WithdrawalRequest /></ProtectedRoute>} />
              <Route path="/wallet/settle" element={<ProtectedRoute userType="vendor"><SettlementRequest /></ProtectedRoute>} />
              <Route path="/wallet/settlements" element={<ProtectedRoute userType="vendor"><SettlementHistory /></ProtectedRoute>} />
              <Route path="/profile" element={<ProtectedRoute userType="vendor"><Profile /></ProtectedRoute>} />
              <Route path="/profile/details" element={<ProtectedRoute userType="vendor"><ProfileDetails /></ProtectedRoute>} />
              <Route path="/profile/edit" element={<ProtectedRoute userType="vendor"><EditProfile /></ProtectedRoute>} />
              <Route path="/settings" element={<ProtectedRoute userType="vendor"><Settings /></ProtectedRoute>} />
              <Route path="/offline-schedule" element={<ProtectedRoute userType="vendor"><OfflineSchedule /></ProtectedRoute>} />
              <Route path="/address-management" element={<ProtectedRoute userType="vendor"><AddressManagement /></ProtectedRoute>} />
              <Route path="/notifications" element={<ProtectedRoute userType="vendor"><Notifications /></ProtectedRoute>} />
              <Route path="/my-ratings" element={<ProtectedRoute userType="vendor"><MyRatings /></ProtectedRoute>} />
              <Route path="/about-cleaning-expert" element={<ProtectedRoute userType="vendor"><AboutCleaningExpert /></ProtectedRoute>} />
              <Route path="/my-services" element={<ProtectedRoute userType="vendor"><MyServices /></ProtectedRoute>} />
              <Route path="/my-level" element={<ProtectedRoute userType="vendor"><MyLevel /></ProtectedRoute>} />
              <Route path="/targets" element={<ProtectedRoute userType="vendor"><MyLevel /></ProtectedRoute>} />
              <Route path="/categories" element={<ProtectedRoute userType="vendor"><Categories /></ProtectedRoute>} />
              <Route path="/categories/:categoryId" element={<ProtectedRoute userType="vendor"><CategoryDetail /></ProtectedRoute>} />
              <Route path="/products" element={<ProtectedRoute userType="vendor"><Categories /></ProtectedRoute>} />
              <Route path="/support" element={hasVendorToken() ? <ProtectedRoute userType="vendor"><SupportList /></ProtectedRoute> : <PublicSupport app="vendor" />} />
              <Route path="/support/:id" element={<ProtectedRoute userType="vendor"><TicketDetails /></ProtectedRoute>} />
              <Route path="/painting-consultations" element={<ProtectedRoute userType="vendor"><PaintingConsultations /></ProtectedRoute>} />
              <Route path="/painting-jobs" element={<ProtectedRoute userType="vendor"><PaintingJobs /></ProtectedRoute>} />

              {/* Training Routes */}
              <Route path="/training" element={<ProtectedRoute userType="vendor"><Training /></ProtectedRoute>} />
              <Route path="/training/test" element={<ProtectedRoute userType="vendor"><MCQTest /></ProtectedRoute>} />
              <Route path="/training/result" element={<ProtectedRoute userType="vendor"><TrainingResult /></ProtectedRoute>} />
              <Route path="/privacy-policy" element={<PrivacyPolicy />} />
              <Route path="/terms-and-conditions" element={<TermsAndConditions />} />
            </Routes>
          </PageTransition>
        </Suspense>
      </div>

      {/* BottomNav is OUTSIDE Suspense so it persists during page loads */}
      {shouldShowBottomNav && <BottomNav />}

      {/* Global Alert for Cash Limit */}
      {!shouldHideBottomNav && <CashLimitModal />}

      {/* Global New Booking Alert Modal */}
      <GlobalBookingAlert />

      {/* Painting job assigned / broadcast by admin: same ringing popup as a booking request */}
      {hasVendorToken() && <PaintingJobAlert />}
    </ErrorBoundary>
  );
};

export default VendorRoutes;


import React, { useState, useEffect, useLayoutEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { FiBell, FiCheck, FiX, FiFilter, FiTrash2, FiChevronRight, FiBriefcase } from 'react-icons/fi';
import { FaWallet } from 'react-icons/fa';
import { toast } from 'react-hot-toast';
import { vendorTheme as themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';
import { apiCache } from '../../../../utils/apiCache';
import {
  getNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  deleteAllNotifications
} from '../../services/notificationService';

// Shared by the vendor and worker apps — the initial-render cache/localStorage reads below must
// match whichever role's data notificationService.js actually fetched and stored, or a worker
// briefly (and on a cold cache, permanently until the fetch resolves) reads the vendor's cache
// keys and sees nothing.
const isWorkerAccount = () => localStorage.getItem('role') === 'worker' || window.location.pathname.startsWith('/worker');
const cachedNotifsKey = () => (isWorkerAccount() ? 'worker_cached_notifications' : 'vendor_cached_notifications');
const notifsCacheKey = () => `${isWorkerAccount() ? 'worker' : 'vendor'}:notifications:{}`;

const Notifications = () => {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState(() => {
    const cached = apiCache.getStale(notifsCacheKey());
    if (cached && Array.isArray(cached) && cached.length > 0) return cached;
    try {
      const stored = localStorage.getItem(cachedNotifsKey());
      if (stored) return JSON.parse(stored);
    } catch {}
    return [];
  });
  const [loading, setLoading] = useState(() => {
    const cached = apiCache.getStale(notifsCacheKey());
    if (cached && Array.isArray(cached) && cached.length > 0) return false;
    try {
      const stored = localStorage.getItem(cachedNotifsKey());
      if (stored && JSON.parse(stored).length > 0) return false;
    } catch {}
    return true;
  });
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [selectedNotif, setSelectedNotif] = useState(null);
  const [filter, setFilter] = useState('all'); // all, alerts, jobs, payments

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

  const fetchNotifications = async (isBackground = false) => {
    try {
      if (!isBackground && notifications.length === 0) {
        setLoading(true);
      }
      const data = await getNotifications();
      if (Array.isArray(data)) {
        setNotifications(data);
      }
    } catch (error) {
      console.error('Error fetching notifications:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications(notifications.length > 0);

    // Listen for real-time updates — SocketContext only ever dispatched the vendor event, so a
    // worker viewing this page never refreshed on a live "notification" socket event.
    const handleUpdate = () => fetchNotifications(true);
    const updateEvent = isWorkerAccount() ? 'workerNotificationsUpdated' : 'vendorNotificationsUpdated';
    window.addEventListener(updateEvent, handleUpdate);

    return () => {
      window.removeEventListener(updateEvent, handleUpdate);
    };
  }, []);

  const handleMarkAsRead = async (id) => {
    try {
      // Optimistically update local state immediately
      setNotifications(prev =>
        prev.map(n => n.id === id ? { ...n, read: true } : n)
      );
      await markAsRead(id);
    } catch (error) {
      console.error('Failed to mark as read', error);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      setNotifications(prev => prev.map(n => ({ ...n, read: true })));
      await markAllAsRead();
      toast.success('All marked as read');
    } catch (error) {
      console.error('Failed to mark all as read', error);
      toast.error('Failed to mark all as read');
    }
  };

  const handleDelete = async (e, id) => {
    e.stopPropagation();
    try {
      setNotifications(prev => prev.filter(n => n.id !== id));
      await deleteNotification(id);
      toast.success('Notification removed');
    } catch (error) {
      console.error('Failed to delete notification', error);
      toast.error('Failed to delete');
    }
  };

  const handleClearAll = () => {
    setShowClearConfirm(true);
  };

  const confirmClearAll = async () => {
    try {
      setNotifications([]);
      await deleteAllNotifications();
      toast.success('All notifications cleared');
      setShowClearConfirm(false);
    } catch (error) {
      console.error('Failed to clear notifications', error);
      toast.error('Failed to clear');
      setShowClearConfirm(false);
    }
  };

  /**
   * Helper to extract Booking ID / Reference Number from notification
   */
  const extractBookingRef = (notif) => {
    if (!notif) return null;
    if (notif.bookingId) return String(notif.bookingId);
    if (notif.data?.bookingId) return String(notif.data.bookingId);
    if (notif.data?.bookingNumber) return String(notif.data.bookingNumber);
    if (notif.data?.id) return String(notif.data.id);
    if (notif.data?._id) return String(notif.data._id);
    if (notif.relatedType === 'booking' && notif.relatedId) return String(notif.relatedId);

    // Extract #BK... or BK... from title or message
    const combinedText = `${notif.title || ''} ${notif.message || ''}`;
    const bkMatch = combinedText.match(/\bBK[A-Z0-9]{6,}\b/i) || combinedText.match(/#([A-Z0-9]{6,})/i);
    if (bkMatch) {
      return bkMatch[0].replace(/^#/, '');
    }
    return null;
  };

  /**
   * Check if notification is a New Booking Request / Service Request
   */
  const isNewBookingRequest = (notif) => {
    const type = (notif.type || '').toLowerCase();
    const title = (notif.title || '').toLowerCase();
    const message = (notif.message || '').toLowerCase();

    return (
      type.includes('new_booking') ||
      type.includes('booking_request') ||
      type.includes('new_service') ||
      title.includes('new booking request') ||
      title.includes('new service request') ||
      title.includes('new booking alert') ||
      title.includes('new job request') ||
      message.includes('new service request for')
    );
  };

  /**
   * Smart Redirection Router for all Notification Types
   */
  const handleNotificationClick = (notif) => {
    if (!notif) return;

    // 1. Mark as read immediately
    if (!notif.read) {
      handleMarkAsRead(notif.id || notif._id);
    }

    // 2. FOR NEW BOOKING REQUEST: Do NOT open/redirect to other page, stay right here!
    if (isNewBookingRequest(notif)) {
      setSelectedNotif(notif);
      return;
    }

    const isWorker = window.location.pathname.startsWith('/worker');
    const basePrefix = isWorker ? '/worker' : '/vendor';

    // 3. Direct actionUrl / link if specified
    const directUrl = notif.actionUrl || notif.url || notif.link || notif.data?.actionUrl || notif.data?.url || notif.data?.link;
    if (directUrl && typeof directUrl === 'string') {
      if (directUrl.startsWith('http://') || directUrl.startsWith('https://')) {
        window.open(directUrl, '_blank');
        return;
      }
      if (directUrl.startsWith('/')) {
        navigate(directUrl);
        return;
      }
    }

    const type = (notif.type || '').toLowerCase();
    const title = (notif.title || '').toLowerCase();
    const message = (notif.message || '').toLowerCase();
    const relatedType = (notif.relatedType || '').toLowerCase();

    const bookingRef = extractBookingRef(notif);
    const consultationId = notif.data?.consultationId || (relatedType === 'painting' || relatedType === 'consultation' ? notif.relatedId : null);

    // 4. Painting Consultation
    if (consultationId || notif.data?.isPainting || type.includes('painting') || title.includes('painting')) {
      if (!isWorker) {
        const cId = consultationId || (bookingRef && bookingRef.length > 5 ? bookingRef : '');
        navigate(`/vendor/painting-consultations${cId ? `?consultationId=${cId}` : ''}`);
        return;
      }
    }

    // 5. Booking Cancelled / Reassigned / Status updates
    if (type.includes('cancel') || title.includes('cancelled') || message.includes('cancelled')) {
      if (bookingRef) {
        navigate(`${basePrefix}/booking/${bookingRef}`);
      } else {
        navigate(`${basePrefix}/jobs`);
      }
      return;
    }

    // 6. Visit / Today's Schedule / Worker Assigned / Active Jobs
    if (
      type.includes('visit') ||
      type.includes('schedule') ||
      type.includes('journey') ||
      type.includes('assign') ||
      type.includes('work_done') ||
      type.includes('completed') ||
      title.includes('visit') ||
      title.includes('scheduled') ||
      message.includes('visit') ||
      message.includes('scheduled today')
    ) {
      if (bookingRef) {
        navigate(`${basePrefix}/booking/${bookingRef}`);
      } else {
        navigate(`${basePrefix}/jobs`);
      }
      return;
    }

    // 7. General Booking details (if bookingRef found)
    if (bookingRef && (relatedType === 'booking' || notif.action === 'view_booking' || ['booking', 'job', 'work', 'service'].some(t => type.includes(t) || title.includes(t)))) {
      navigate(`${basePrefix}/booking/${bookingRef}`);
      return;
    }

    // 8. Active Jobs List
    if (type.includes('active_jobs') || title.includes('active job')) {
      navigate(`${basePrefix}/jobs`);
      return;
    }

    // 9. Vendor Registration Approved
    if (type.includes('approved') || title.includes('approved') || title.includes('registration')) {
      if (!isWorker) {
        navigate('/vendor/dashboard');
        return;
      }
    }

    // 10. Wallet / Settlements / Payouts / Credits
    if (type.includes('settle') || title.includes('settle')) {
      navigate(isWorker ? '/worker/wallet' : '/vendor/wallet/settlements');
      return;
    }
    if (type.includes('credit') || title.includes('credit')) {
      navigate(isWorker ? '/worker/wallet' : '/vendor/wallet/credit-history');
      return;
    }
    if (notif.action === 'view_wallet' || ['wallet', 'payment', 'payout', 'refund', 'cash', 'withdraw'].some(t => type.includes(t) || title.includes(t))) {
      navigate(`${basePrefix}/wallet`);
      return;
    }

    // 11. Training & MCQ Tests
    if (type.includes('training') || type.includes('mcq') || title.includes('training') || title.includes('test')) {
      if (!isWorker) {
        if (type.includes('test') || type.includes('mcq')) {
          navigate('/vendor/training/test');
        } else {
          navigate('/vendor/training');
        }
        return;
      }
    }

    // 12. Subscription / Plans
    if (type.includes('subscription') || type.includes('plan') || title.includes('subscription') || title.includes('plan')) {
      if (!isWorker) {
        navigate('/vendor/subscription');
        return;
      }
    }

    // 13. Support / Tickets
    const ticketId = notif.data?.ticketId || notif.ticketId || (relatedType === 'ticket' || relatedType === 'support' ? notif.relatedId : null);
    if (ticketId || type.includes('support') || type.includes('ticket') || title.includes('ticket')) {
      if (!isWorker) {
        if (ticketId) {
          navigate(`/vendor/support/${ticketId}`);
        } else {
          navigate('/vendor/support');
        }
        return;
      }
    }

    // 14. Ratings & Reviews
    if (type.includes('rating') || type.includes('review') || title.includes('rating') || title.includes('review')) {
      if (!isWorker) {
        navigate('/vendor/my-ratings');
        return;
      }
    }

    // 15. Levels & Targets
    if (type.includes('level') || type.includes('target') || title.includes('level') || title.includes('target')) {
      if (!isWorker) {
        navigate('/vendor/my-level');
        return;
      }
    }

    // 16. Categories & Services
    if (type.includes('category') || type.includes('service') || title.includes('category')) {
      if (!isWorker) {
        navigate('/vendor/categories');
        return;
      }
    }

    // 17. Verification / Police / Documents
    if (type.includes('verification') || type.includes('document') || type.includes('police') || title.includes('verification')) {
      if (!isWorker) {
        navigate('/vendor/verification');
        return;
      }
    }

    // 18. Offline Schedule
    if (type.includes('offline') || type.includes('schedule') || title.includes('offline')) {
      if (!isWorker) {
        navigate('/vendor/offline-schedule');
        return;
      }
    }

    // 19. Fallback: Show detail modal
    setSelectedNotif(notif);
  };

  const filteredNotifications = notifications.filter(notif => {
    if (filter === 'all') return true;

    const type = (notif.type || '').toLowerCase();

    if (filter === 'payments') {
      return ['payment_', 'payout_', 'wallet_', 'refund_', 'settle', 'credit'].some(prefix => type.includes(prefix));
    }

    if (filter === 'jobs') {
      return ['booking_', 'job_', 'worker_', 'visit_', 'work_', 'journey_', 'vendor_'].some(prefix => type.includes(prefix));
    }

    if (filter === 'alerts') {
      return ['alert', 'general', 'security', 'account'].some(prefix => type.includes(prefix));
    }

    return type === filter;
  });

  const groupedNotifications = useMemo(() => {
    const today = [];
    const earlier = [];
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    filteredNotifications.forEach(notif => {
      const date = notif.createdAt ? new Date(notif.createdAt).getTime() : 0;
      if (date >= todayStart) {
        today.push(notif);
      } else {
        earlier.push(notif);
      }
    });

    return { today, earlier };
  }, [filteredNotifications]);

  const getNotificationIcon = (originalType) => {
    const type = (originalType || '').toLowerCase();

    if (['payment', 'refund', 'wallet', 'payout', 'settle', 'credit'].some(t => type.includes(t))) return '💰';
    if (['booking', 'job', 'work', 'visit', 'journey', 'vendor', 'painting'].some(t => type.includes(t))) return '📋';
    if (['training', 'mcq', 'test'].some(t => type.includes(t))) return '🎓';
    if (['subscription', 'plan'].some(t => type.includes(t))) return '⭐';
    if (['alert', 'general'].some(t => type.includes(t))) return '🔔';

    return '📢';
  };

  const getNotificationColor = (originalType) => {
    const type = (originalType || '').toLowerCase();

    if (['payment', 'refund', 'wallet', 'payout', 'settle', 'credit'].some(t => type.includes(t))) return '#10B981'; // Green
    if (['booking', 'job', 'work', 'visit', 'journey', 'vendor', 'painting'].some(t => type.includes(t))) return '#B33A35'; // Red
    if (['training', 'mcq', 'test'].some(t => type.includes(t))) return '#8B5CF6'; // Purple
    if (['subscription', 'plan'].some(t => type.includes(t))) return '#F59E0B'; // Amber
    if (['alert', 'general'].some(t => type.includes(t))) return '#B33A35'; // Red

    return '#6B7280'; // Gray
  };

  const renderNotificationCard = (notif) => {
    const cardImage = notif.imageUrl || notif.image || notif.data?.imageUrl || notif.data?.image;
    const isUnread = !notif.read;
    const color = getNotificationColor(notif.type);
    const isBooking = ['booking', 'job', 'work', 'visit', 'journey', 'vendor', 'painting'].some(t => (notif.type || '').toLowerCase().includes(t));
    const isPayment = ['payment', 'refund', 'wallet', 'payout', 'settle', 'credit'].some(t => (notif.type || '').toLowerCase().includes(t));
    
    const formattedTime = (() => {
      if (!notif.createdAt) return notif.time || '';
      const date = new Date(notif.createdAt);
      return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
    })();

    return (
      <div
        key={notif.id || notif._id}
        onClick={() => handleNotificationClick(notif)}
        className={`bg-white rounded-lg p-3.5 shadow-2xs border border-gray-100 hover:shadow-xs active:scale-[0.99] transition-all relative cursor-pointer ${
          isUnread ? 'border-l-[4px]' : ''
        }`}
        style={{
          borderLeftColor: isUnread ? color : 'transparent',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 flex-1 min-w-0">
            {/* Left Icon Wrapper */}
            <div
              className="w-8.5 h-8.5 rounded-lg flex items-center justify-center text-sm flex-shrink-0 border mt-0.5"
              style={{ 
                backgroundColor: `${color}14`,
                borderColor: `${color}30`,
                color: color
              }}
            >
              {isPayment ? (
                <FaWallet className="w-4 h-4" />
              ) : isBooking ? (
                <svg className="w-4.5 h-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                  <polyline points="10 9 9 9 8 9" />
                </svg>
              ) : (
                <FiBell className="w-4.5 h-4.5" />
              )}
            </div>

            {/* Middle Content */}
            <div className="flex-1 min-w-0">
              <div className="flex items-start">
                <p className={`text-xs text-gray-900 leading-tight ${isUnread ? 'font-bold' : 'font-semibold'}`}>
                  {notif.title}
                  {isUnread && (
                    <span className="inline-block w-2 h-2 rounded-full bg-[#B33A35] ml-1.5 align-middle" />
                  )}
                </p>
              </div>
              <p className="text-[11px] text-gray-500 mt-0.5 leading-snug font-medium line-clamp-2">
                {notif.message}
              </p>
              <p className="text-[9px] text-gray-400 mt-1.5 font-bold">
                {formattedTime}
              </p>
            </div>
          </div>

          {/* Right actions */}
          {isNewBookingRequest(notif) && (
            <div className="flex flex-col items-end justify-center self-stretch shrink-0">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleNotificationClick(notif);
                }}
                className="px-2.5 py-1 rounded-md text-[10px] font-bold border transition-transform active:scale-95 whitespace-nowrap"
                style={{
                  borderColor: themeColors.button,
                  color: themeColors.button,
                  backgroundColor: 'transparent'
                }}
              >
                View Job
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen pb-20" style={{ background: themeColors.backgroundGradient }}>
      <Header title="Notifications" />

      <main className="px-3.5 md:px-6 py-4 max-w-lg md:max-w-4xl mx-auto">
        {/* Filter Buttons */}
        <div className="flex gap-2 mb-4 overflow-x-auto pb-1 scrollbar-none">
          {[
            { id: 'all', label: 'All' },
            { id: 'jobs', label: 'Jobs' },
            { id: 'payments', label: 'Payments' },
          ].map((filterOption) => (
            <button
              key={filterOption.id}
              onClick={() => setFilter(filterOption.id)}
              className={`px-4 py-1.5 rounded-lg font-bold text-xs whitespace-nowrap transition-all cursor-pointer ${filter === filterOption.id
                ? 'text-white shadow-sm'
                : 'bg-white text-gray-700 border border-gray-100 shadow-2xs'
                }`}
              style={
                filter === filterOption.id
                  ? {
                    backgroundColor: '#01245d',
                    boxShadow: '0 2px 6px rgba(1, 36, 93, 0.3)',
                  }
                  : {}
              }
            >
              {filterOption.label}
            </button>
          ))}
        </div>

        {/* Action Buttons */}
        {notifications.length > 0 && (
          <div className="flex justify-end items-center gap-3 mb-3 px-0.5">
            <button
              onClick={handleMarkAllRead}
              className="text-[11px] font-bold text-gray-500 hover:text-gray-800 transition-colors cursor-pointer"
            >
              Mark all as read
            </button>
            <button
              onClick={handleClearAll}
              className="p-1 rounded-full hover:bg-gray-100 transition-colors text-gray-500 hover:text-gray-800 cursor-pointer"
              title="Clear All Notifications"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="5" r="1.5" />
                <circle cx="12" cy="12" r="1.5" />
                <circle cx="12" cy="19" r="1.5" />
              </svg>
            </button>
          </div>
        )}

        {/* Skeleton Loading State */}
        {loading && notifications.length === 0 ? (
          <div className="space-y-2.5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="bg-white rounded-md p-3 shadow-2xs border border-gray-100 animate-pulse">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-md bg-gray-200 shrink-0" />
                  <div className="flex-1 space-y-2 py-0.5">
                    <div className="h-3.5 w-36 bg-gray-200 rounded" />
                    <div className="h-3 w-full bg-gray-100 rounded" />
                    <div className="h-2.5 w-20 bg-gray-100 rounded" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div className="bg-white rounded-md p-6 text-center shadow-2xs border border-gray-100">
            <FiBell className="w-12 h-12 mx-auto mb-3 text-gray-300" />
            <p className="text-gray-800 font-bold text-sm mb-1">No notifications</p>
            <p className="text-xs text-gray-500 font-medium">You're all caught up!</p>
          </div>
        ) : (
          <div className="space-y-4">
            {groupedNotifications.today.length > 0 && (
              <div>
                <h3 className="text-xs font-bold text-gray-900 mb-2 px-0.5 uppercase tracking-wider text-[10px] text-gray-400">Today</h3>
                <div className="space-y-2.5">
                  {groupedNotifications.today.map((notif) => renderNotificationCard(notif))}
                </div>
              </div>
            )}

            {groupedNotifications.earlier.length > 0 && (
              <div>
                <h3 className="text-xs font-bold text-gray-900 mb-2 px-0.5 uppercase tracking-wider text-[10px] text-gray-400">Earlier</h3>
                <div className="space-y-2.5">
                  {groupedNotifications.earlier.map((notif) => renderNotificationCard(notif))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      <BottomNav />

      {/* Notification Detail Modal */}
      {selectedNotif && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white rounded-md w-full max-w-md shadow-2xl overflow-hidden max-h-[85vh] flex flex-col border border-gray-100 animate-scale-in">
            {/* Header */}
            <div className="flex items-center justify-between p-3.5 border-b border-gray-100 bg-gray-50/50">
              <h3 className="font-bold text-gray-900 text-xs md:text-sm">Notification Details</h3>
              <button
                onClick={() => setSelectedNotif(null)}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-md transition font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Content */}
            <div className="p-4 overflow-y-auto space-y-3">
              {(selectedNotif.imageUrl || selectedNotif.image || selectedNotif.data?.imageUrl || selectedNotif.data?.image) && (
                <div className="w-full rounded-md overflow-hidden border border-gray-100 shadow-2xs max-h-60 bg-gray-50 flex items-center justify-center">
                  <img
                    src={selectedNotif.imageUrl || selectedNotif.image || selectedNotif.data?.imageUrl || selectedNotif.data?.image}
                    alt="Notification Attachment"
                    className="w-full h-full object-contain max-h-60"
                  />
                </div>
              )}

              <div>
                <h4 className="font-bold text-gray-900 text-sm md:text-base leading-snug">{selectedNotif.title}</h4>
                <p className="text-[10px] text-gray-400 font-bold mt-1">
                  {selectedNotif.time || (selectedNotif.createdAt && new Date(selectedNotif.createdAt).toLocaleString())}
                </p>
              </div>

              <div className="text-xs text-gray-700 leading-relaxed font-medium bg-gray-50 p-3 rounded-md border border-gray-100 whitespace-pre-wrap">
                {selectedNotif.message}
              </div>

              {!isNewBookingRequest(selectedNotif) && (
                <button
                  onClick={() => {
                    const target = selectedNotif;
                    setSelectedNotif(null);
                    handleNotificationClick(target);
                  }}
                  className="w-full py-2.5 bg-[#B33A35] text-white font-bold text-xs rounded-md shadow-xs transition-transform active:scale-95 text-center mt-2 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <span>View Details</span>
                  <FiChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Confirmation Modal */}
      {showClearConfirm && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-md p-5 shadow-2xl border border-gray-100 animate-scale-in">
            <div className="flex flex-col items-center text-center mb-5">
              <div className="w-10 h-10 bg-red-50 rounded-md flex items-center justify-center mb-3 shadow-2xs">
                <FiTrash2 className="w-5 h-5 text-red-500" />
              </div>
              <h3 className="text-sm md:text-base font-bold text-gray-900">Clear All Notifications?</h3>
              <p className="text-xs text-gray-500 mt-1 font-medium">This action cannot be undone.</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => setShowClearConfirm(false)}
                className="py-2 rounded-md font-bold text-xs text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmClearAll}
                className="py-2 rounded-md font-bold text-xs text-white bg-red-500 shadow-xs hover:bg-red-600 active:scale-95 transition-all"
              >
                Yes, Clear All
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default Notifications;

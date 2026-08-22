import React, { useState, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { FiBell, FiCheck, FiX, FiFilter, FiTrash2, FiChevronRight } from 'react-icons/fi';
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

const Notifications = () => {
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState(() => {
    const cached = apiCache.getStale('vendor:notifications:{}');
    if (cached && Array.isArray(cached) && cached.length > 0) return cached;
    try {
      const stored = localStorage.getItem('vendor_cached_notifications');
      if (stored) return JSON.parse(stored);
    } catch {}
    return [];
  });
  const [loading, setLoading] = useState(() => {
    const cached = apiCache.getStale('vendor:notifications:{}');
    if (cached && Array.isArray(cached) && cached.length > 0) return false;
    try {
      const stored = localStorage.getItem('vendor_cached_notifications');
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

    // Listen for real-time updates
    const handleUpdate = () => fetchNotifications(true);
    window.addEventListener('vendorNotificationsUpdated', handleUpdate);

    return () => {
      window.removeEventListener('vendorNotificationsUpdated', handleUpdate);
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
    if (['booking', 'job', 'work', 'visit', 'journey', 'vendor', 'painting'].some(t => type.includes(t))) return '#3B82F6'; // Blue
    if (['training', 'mcq', 'test'].some(t => type.includes(t))) return '#8B5CF6'; // Purple
    if (['subscription', 'plan'].some(t => type.includes(t))) return '#F59E0B'; // Amber
    if (['alert', 'general'].some(t => type.includes(t))) return themeColors.button;

    return '#6B7280'; // Gray
  };

  return (
    <div className="min-h-screen pb-20" style={{ background: themeColors.backgroundGradient }}>
      <Header title="Notifications" />

      <main className="px-3.5 md:px-6 py-4 max-w-lg md:max-w-4xl mx-auto">
        {/* Filter Buttons */}
        <div className="flex gap-2 mb-4 overflow-x-auto pb-1 scrollbar-hide">
          {[
            { id: 'all', label: 'All' },
            { id: 'jobs', label: 'Jobs' },
            { id: 'payments', label: 'Payments' },
          ].map((filterOption) => (
            <button
              key={filterOption.id}
              onClick={() => setFilter(filterOption.id)}
              className={`px-3.5 py-1.5 rounded-md font-bold text-xs whitespace-nowrap transition-all cursor-pointer ${filter === filterOption.id
                ? 'text-white shadow-xs'
                : 'bg-white text-gray-700 border border-gray-100 shadow-2xs'
                }`}
              style={
                filter === filterOption.id
                  ? {
                    background: themeColors.button,
                    boxShadow: `0 2px 6px ${themeColors.button}30`,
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
          <div className="flex justify-end gap-3 mb-3 px-0.5">
            <button
              onClick={handleMarkAllRead}
              className="text-[11px] font-bold text-gray-500 hover:text-gray-800 transition-colors cursor-pointer"
            >
              Mark All as Read
            </button>
            <button
              onClick={handleClearAll}
              className="text-[11px] font-bold text-red-500 hover:text-red-700 transition-colors flex items-center gap-1 cursor-pointer"
            >
              <FiTrash2 className="w-3 h-3" />
              Clear All
            </button>
          </div>
        )}

        {/* Skeleton Loading State (Only when truly empty and fetching) */}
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
          <div className="space-y-2.5">
            {filteredNotifications.map((notif) => {
              const cardImage = notif.imageUrl || notif.image || notif.data?.imageUrl || notif.data?.image;
              return (
                <div
                  key={notif.id}
                  onClick={() => handleNotificationClick(notif)}
                  className={`bg-white rounded-md p-3 shadow-2xs border border-gray-100 hover:shadow-xs active:scale-[0.99] transition-all relative cursor-pointer ${!notif.read ? 'border-l-[3.5px]' : ''
                    }`}
                  style={{
                    borderLeftColor: !notif.read ? getNotificationColor(notif.type) : 'transparent',
                  }}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="w-8 h-8 rounded-md flex items-center justify-center text-sm flex-shrink-0 shadow-2xs mt-0.5"
                      style={{ backgroundColor: `${getNotificationColor(notif.type)}15` }}
                    >
                      {getNotificationIcon(notif.type)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className={`text-xs text-gray-900 ${!notif.read ? 'font-bold' : 'font-semibold'}`}>{notif.title}</p>
                        {!notif.read && (
                          <span className="w-2 h-2 rounded-full bg-orange-500 flex-shrink-0 mt-1" />
                        )}
                      </div>
                      <p className="text-[11px] text-gray-500 mt-0.5 leading-snug font-medium line-clamp-2">{notif.message}</p>
                      <p className="text-[9px] text-gray-400 mt-1.5 font-bold">{notif.time || (notif.createdAt && new Date(notif.createdAt).toLocaleString())}</p>
                    </div>

                    {/* Thumbnail if image attached */}
                    {cardImage && (
                      <div className="w-11 h-11 rounded-md overflow-hidden flex-shrink-0 border border-gray-100 shadow-2xs bg-gray-50">
                        <img src={cardImage} alt="Attachment" className="w-full h-full object-cover" />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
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

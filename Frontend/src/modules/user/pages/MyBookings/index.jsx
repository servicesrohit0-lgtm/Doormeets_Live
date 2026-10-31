import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { FiArrowLeft, FiClock, FiMapPin, FiCheckCircle, FiXCircle, FiLoader, FiCalendar, FiChevronRight, FiStar } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { themeColors } from '../../../../theme';
import LoadingSpinner from '../../components/common/LoadingSpinner';
import NotificationBell from '../../components/common/NotificationBell';
import { motion } from 'framer-motion';
import { bookingService } from '../../../../services/bookingService';
import api from '../../../../services/api';
import { apiCache } from '../../../../utils/apiCache';
import { useSocket } from '../../../../context/SocketContext';
import { useCart } from '../../../../context/CartContext';
import { formatTimeWithAmPm } from '../../../../utils/timeSlotUtils';


const toAssetUrl = (url) => {
  if (!url) return '';
  const clean = url.replace('/api/upload', '/upload');
  if (clean.startsWith('http')) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '');
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

const getBookingDummyImage = (title) => {
  const t = (title || '').toLowerCase();
  if (t.includes('massage') || t.includes('spa') || t.includes('wellness') || t.includes('therapy')) {
    return 'https://images.unsplash.com/photo-1544161515-4ab6ce6db874?w=150&auto=format&fit=crop&q=80';
  }
  if (t.includes('haircut') || t.includes('salon') || t.includes('hair') || t.includes('barber')) {
    return 'https://images.unsplash.com/photo-1560066984-138dadb4c035?w=150&auto=format&fit=crop&q=80';
  }
  if (t.includes('clean') || t.includes('wash') || t.includes('sofa') || t.includes('leak') || t.includes('plumb')) {
    return 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=150&auto=format&fit=crop&q=80';
  }
  return 'https://images.unsplash.com/photo-1581092921461-eab62e97a780?w=150&auto=format&fit=crop&q=80';
};

const getBookingImage = (booking) => {
  // `serviceImage` was never a real field the API returns — the booking list actually populates
  // `serviceId.iconUrl` (see getUserBookings' `.populate('serviceId', 'title iconUrl')`). Every
  // card fell through to the generic keyword-matched dummy photo because this checked a field
  // that's always undefined, which is why every Electrician booking showed the same stock image.
  if (booking.serviceId?.iconUrl) {
    return toAssetUrl(booking.serviceId.iconUrl);
  }
  if (booking.serviceImage) {
    return toAssetUrl(booking.serviceImage);
  }
  if (booking.categoryIcon) {
    return toAssetUrl(booking.categoryIcon);
  }
  if (booking.bookedItems && booking.bookedItems.length > 0) {
    const firstItem = booking.bookedItems[0];
    if (firstItem.icon) return toAssetUrl(firstItem.icon);
    if (firstItem.image) return toAssetUrl(firstItem.image);
    if (firstItem.card?.icon) return toAssetUrl(firstItem.card.icon);
    if (firstItem.card?.image) return toAssetUrl(firstItem.card.image);
  }
  return null;
};

const MyBookings = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const socket = useSocket();
  const { addToCart } = useCart();

  const handleBookAgain = async (e, booking) => {
    e.stopPropagation();
    try {
      const cartItemData = {
        serviceId: booking.serviceId?._id || booking.serviceId,
        categoryId: booking.categoryId?._id || booking.categoryId,
        title: booking.serviceName || 'Service Request',
        description: booking.description || '',
        icon: booking.categoryIcon || (booking.bookedItems?.[0]?.icon) || '',
        category: booking.serviceCategory || 'Service',
        price: parseInt(booking.basePrice || booking.finalAmount || booking.totalAmount || 0),
        unitPrice: parseInt(booking.basePrice || booking.finalAmount || booking.totalAmount || 0),
        serviceCount: 1,
        rating: null,
        reviews: null,
        vendorId: booking.vendorId?._id || booking.vendorId || null
      };

      const response = await addToCart(cartItemData);
      if (response && response.success) {
        toast.success(`${booking.serviceName || 'Service'} added to cart!`);
        navigate('/user/cart');
      } else {
        toast.error(response?.message || 'Failed to add to cart');
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to add service to cart.');
    }
  };

  const [bookings, setBookings] = useState(() => {
    const queryParams = new URLSearchParams();
    const cacheKey = `user:bookings:${queryParams.toString()}`;
    const cached = apiCache.get(cacheKey);
    if (cached && cached.success && Array.isArray(cached.data)) {
      return [...cached.data].sort((a, b) => 
        new Date(b.createdAt || b.scheduledDate) - new Date(a.createdAt || a.scheduledDate)
      );
    }
    return [];
  });
  const [loading, setLoading] = useState(() => {
    const queryParams = new URLSearchParams();
    const cacheKey = `user:bookings:${queryParams.toString()}`;
    const cached = apiCache.get(cacheKey);
    return !cached;
  });
  const [filter, setFilter] = useState('all'); // all, confirmed, in-progress, completed, cancelled
  const socketDebounceRef = useRef(null); // debounce rapid socket events
  const filterRef = useRef('all'); // track current filter to cancel stale responses

  const loadBookings = useCallback(async () => {
    const currentFilter = filterRef.current;
    let cancelled = false;

    try {
      const params = { limit: 100 };
      if (currentFilter === 'confirmed') {
        params.status = 'confirmed,assigned,pending_admin';
      } else if (currentFilter === 'in-progress') {
        params.status = 'in_progress,journey_started,visited,awaiting_payment,work_done';
      } else if (currentFilter === 'completed') {
        params.status = 'completed';
      } else if (currentFilter === 'cancelled') {
        params.status = 'cancelled,rejected,no_vendors';
      }

      const queryParams = new URLSearchParams();
      if (params.status) queryParams.append('status', params.status);
      if (params.limit) queryParams.append('limit', params.limit);
      const cacheKey = `user:bookings:${queryParams.toString()}`;
      const hasCached = apiCache.get(cacheKey);

      if (!hasCached) {
        setLoading(true);
      }

      // Fetch Service Bookings
      const response = await bookingService.getUserBookings(params);

      // If filter changed while awaiting, discard this stale response
      if (cancelled || filterRef.current !== currentFilter) return;

      let serviceBookings = (response?.success && Array.isArray(response.data))
        ? response.data
        : [];

      // Sort by date
      const sorted = serviceBookings.sort((a, b) => 
        new Date(b.createdAt || b.scheduledDate) - new Date(a.createdAt || a.scheduledDate)
      );

      setBookings(sorted);

      // Pre-fetch: top 3 immediately (user most likely to view recent bookings)
      sorted.slice(0, 3).forEach((b) => {
        const bId = b._id || b.id;
        if (bId) bookingService.getById(bId).catch(() => {});
      });

      // Pre-fetch: remaining bookings with staggered delay (avoid server overload)
      sorted.slice(3).forEach((b, idx) => {
        const bId = b._id || b.id;
        if (!bId) return;
        // Check if already cached before fetching
        const alreadyCached = apiCache.getStale(`user:booking:${bId}`);
        if (!alreadyCached) {
          setTimeout(() => {
            bookingService.getById(bId).catch(() => {});
          }, (idx + 1) * 300); // 300ms stagger per booking
        }
      });

    } catch (error) {
      if (cancelled || filterRef.current !== currentFilter) return;
      toast.error('Failed to load bookings. Please try again.');
      setBookings([]);
    } finally {
      if (!cancelled && filterRef.current === currentFilter) {
        setLoading(false);
      }
    }

    return () => { cancelled = true; };
  }, []);

  // When filter changes: update filterRef and reload
  useEffect(() => {
    filterRef.current = filter;
    loadBookings();

    // Listen for real-time updates
    window.addEventListener('userBookingsUpdated', loadBookings);

    return () => {
      window.removeEventListener('userBookingsUpdated', loadBookings);
    };
  }, [filter, loadBookings]);

  // Listen for WebSockets status changes to trigger silent refresh
  useEffect(() => {
    if (!socket) return;

    const handleSocketUpdate = () => {
      // Debounce: collapse rapid socket events (booking_updated + notification) into one call
      if (socketDebounceRef.current) clearTimeout(socketDebounceRef.current);
      socketDebounceRef.current = setTimeout(() => {
        // Only invalidate list cache keys (e.g. user:bookings:), NOT detail keys (user:booking:{id})
        apiCache.invalidateListKeys('user:bookings:');
        loadBookings();
      }, 2000);
    };

    socket.on('booking_updated', handleSocketUpdate);
    socket.on('notification', handleSocketUpdate);

    return () => {
      socket.off('booking_updated', handleSocketUpdate);
      socket.off('notification', handleSocketUpdate);
      if (socketDebounceRef.current) clearTimeout(socketDebounceRef.current);
    };
  }, [socket, loadBookings]);

  // IMAGE_CONSULTANT: once the consultant has sent the final bill (items), the booking reads as
  // "Booked" instead of the raw visit status ("Arrived").
  const shownStatus = (booking) => {
    const rec = booking?.consultantRecommendation;
    const closed = ['completed', 'cancelled', 'rejected', 'no_vendors'].includes(String(booking?.status || '').toLowerCase());
    if (!closed && rec?.items?.length > 0 && !['declined', 'cancelled'].includes(rec.order?.status)) return 'items_booked';
    return booking?.status;
  };

  const getStatusIcon = (status) => {
    switch (status) {
      case 'confirmed':
        return <FiCheckCircle className="w-3.5 h-3.5" />;
      case 'in_progress':
      case 'in-progress':
        return <FiLoader className="w-3.5 h-3.5 animate-spin" />;
      case 'journey_started':
      case 'visited':
        return <FiMapPin className="w-3.5 h-3.5 text-blue-500" />;
      case 'completed':
        return <FiCheckCircle className="w-3.5 h-3.5" />;
      case 'cancelled':
      case 'rejected':
      case 'no_vendors':
        return <FiXCircle className="w-3.5 h-3.5" />;
      case 'awaiting_payment':
      default:
        return <FiClock className="w-3.5 h-3.5" />;
    }
  };

  const getStatusBorderColor = (status) => {
    switch (status) {
      case 'pending_admin': return '!border-l-blue-500';
      case 'confirmed': return '!border-l-emerald-500';
      case 'in_progress':
      case 'in-progress':
      case 'journey_started':
      case 'visited':
        return '!border-l-[#9E2E2A]';
      case 'completed': return '!border-l-[#B33A35]';
      case 'cancelled':
      case 'rejected':
      case 'no_vendors': return '!border-l-rose-500';
      case 'awaiting_payment': return '!border-l-amber-500';
      default: return '!border-l-gray-300';
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'pending_admin':
        return 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30';
      case 'items_booked':
      case 'confirmed':
        return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30';
      case 'in_progress':
      case 'in-progress':
      case 'journey_started':
      case 'visited':
        return 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30';
      case 'completed':
        return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30';
      case 'cancelled':
      case 'rejected':
      case 'no_vendors':
        return 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30';
      case 'awaiting_payment':
        return 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30';
      default:
        return 'bg-gray-500/15 text-gray-600 dark:text-gray-400 border-gray-500/30';
    }
  };

  const getStatusLabel = (status) => {
    if (!status) return 'Unknown';
    switch (status) {
      case 'pending_admin': return 'Awaiting Admin Review';
      case 'in_progress':
      case 'in-progress':
        return 'In Progress';
      case 'journey_started': return 'On The Way';
      case 'visited': return 'Arrived';
      case 'items_booked': return 'Booked';
      case 'awaiting_payment': return 'Request Accepted';
      case 'work_done': return 'Work Completed';
      case 'cancelled': return 'Cancelled';
      case 'no_vendors': return 'Cancelled';
      default: return status.charAt(0).toUpperCase() + status.slice(1).replace('_', ' ');
    }
  };

  const handleBookingClick = (booking) => {
    navigate(`/user/booking/${booking._id || booking.id}`);
  };

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  const formatTime = (timeString) => {
    if (!timeString) return 'N/A';
    return timeString;
  };

  const getAddressString = (address) => {
    if (typeof address === 'string') return address;
    if (address && typeof address === 'object') {
      const parts = [
        address.addressLine1,
        address.addressLine2,
        address.city
      ].filter(Boolean);
      return parts.join(', ');
    }
    return 'Detailed Address';
  };
  const isCancelledOrCompleted = (status) => {
    const s = (status || '').toLowerCase();
    return ['completed', 'cancelled', 'rejected', 'no_vendors'].includes(s);
  };

  const activeBookings = bookings.filter(b => !isCancelledOrCompleted(b.status));
  const pastBookings = bookings.filter(b => isCancelledOrCompleted(b.status));

  return (

    <div className="min-h-screen pb-24 relative bg-transparent">
      {/* Refined Premium Background */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <div className="absolute inset-0 bg-light-bg" />
        {/* Elegant Dot Grid Pattern */}
        <div className="absolute inset-0 opacity-[0.02]"
          style={{
            backgroundImage: `radial-gradient(${themeColors?.brand?.teal || '#B33A35'} 0.8px, transparent 0.8px)`,
            backgroundSize: '32px 32px'
          }}
        />
      </div>

      <div className="relative z-10">
        {/* Modern Glassmorphism Header */}
        <header className="fixed top-0 left-0 right-0 z-40 backdrop-blur-xl bg-transparent px-4 md:px-6 lg:px-8 pt-3 pb-1.5 w-full">
          <div className="max-w-[1360px] mx-auto flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  navigate('/user/home');
                }}
                className="w-10 h-10 md:w-11 md:h-11 rounded-xl flex items-center justify-center shadow-sm border cursor-pointer transition-colors"
                style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
              >
                <FiArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-xl md:text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>My Bookings</h1>
            </div>
            <NotificationBell />
          </div>
        </header>

        {/* Filter Tabs */}
        <div className="border-b fixed top-[54px] left-0 right-0 z-30 shadow-[0_4px_20px_-16px_rgba(0,0,0,0.1)] w-full" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
          <div className="max-w-[1360px] mx-auto flex overflow-x-auto px-4 md:px-6 lg:px-8 py-1.5 md:py-2 gap-1.5 md:gap-2 scrollbar-none [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {[
              { id: 'all', label: 'All Bookings' },
              { id: 'confirmed', label: 'Confirmed' },
              { id: 'in-progress', label: 'In Progress' },
              { id: 'completed', label: 'Completed' },
              { id: 'cancelled', label: 'Cancelled' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className="px-3 md:px-5 py-1 md:py-1.5 rounded-md text-xs md:text-sm font-semibold whitespace-nowrap transition-all duration-200 border cursor-pointer"
                style={
                  filter === tab.id
                    ? { backgroundColor: themeColors.button, color: '#ffffff', borderColor: 'transparent' }
                    : { backgroundColor: 'var(--card-bg)', color: 'var(--text-primary)', borderColor: 'var(--border)' }
                }
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Bookings List */}
        <main className="px-4 md:px-6 lg:px-8 pt-[102px] md:pt-[110px] pb-5 max-w-[1360px] mx-auto w-full">
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((i) => (
                  <div key={i} className="rounded-2xl p-5 border shadow-sm animate-pulse" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
                    <div className="flex justify-between mb-4 border-b pb-4" style={{ borderColor: 'var(--border)' }}>
                      <div className="space-y-2">
                        <div className="h-3 w-20 rounded" style={{ backgroundColor: 'var(--border)' }}></div>
                        <div className="h-5 w-48 rounded" style={{ backgroundColor: 'var(--border)' }}></div>
                      </div>
                      <div className="h-6 w-24 rounded-full" style={{ backgroundColor: 'var(--border)' }}></div>
                    </div>
                    <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-4 mb-5 p-3 rounded-xl border" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                      <div className="w-8 h-8 rounded-full" style={{ backgroundColor: 'var(--border)' }}></div>
                      <div className="space-y-1.5 py-1">
                        <div className="h-2.5 w-16 rounded" style={{ backgroundColor: 'var(--border)' }}></div>
                        <div className="h-3.5 w-32 rounded" style={{ backgroundColor: 'var(--border)' }}></div>
                      </div>
                      <div className="w-8 h-8 rounded-full" style={{ backgroundColor: 'var(--border)' }}></div>
                      <div className="space-y-1.5 py-1">
                        <div className="h-2.5 w-16 rounded" style={{ backgroundColor: 'var(--border)' }}></div>
                        <div className="h-3.5 w-40 rounded" style={{ backgroundColor: 'var(--border)' }}></div>
                      </div>
                    </div>
                    <div className="flex justify-between pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
                      <div className="space-y-1">
                        <div className="h-2.5 w-16 rounded" style={{ backgroundColor: 'var(--border)' }}></div>
                        <div className="h-6 w-24 rounded" style={{ backgroundColor: 'var(--border)' }}></div>
                      </div>
                      <div className="h-9 w-28 rounded-lg" style={{ backgroundColor: 'var(--border)' }}></div>
                    </div>
                  </div>
              ))}
            </div>
          ) : bookings.length === 0 ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center justify-center py-24 text-center px-6"
            >
              <div className="w-20 h-20 rounded-full flex items-center justify-center mb-6 border shadow-sm" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
                <FiClock className="w-8 h-8" style={{ color: 'var(--text-secondary)' }} />
              </div>
              <h3 className="text-lg font-bold mb-2" style={{ color: 'var(--text-primary)' }}>No Bookings Found</h3>
              <p className="text-sm max-w-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {filter === 'all'
                  ? "Looks like you haven't booked any services yet. Explore our services to get started!"
                  : `You don't have any ${filter.replace('-', ' ')} bookings at the moment.`}
              </p>
            </motion.div>
          ) : (
            <motion.div
              initial="hidden"
              animate="visible"
              variants={{
                hidden: { opacity: 0 },
                visible: {
                  opacity: 1,
                  transition: { staggerChildren: 0.05 }
                }
              }}
              className="space-y-6 w-full"
            >
              {/* Active Bookings (Current Date Bookings) */}
              {activeBookings.length > 0 && (
                <div className="space-y-4">
                  {activeBookings.map((booking) => {
                    const bookingImage = getBookingImage(booking) || getBookingDummyImage(booking.serviceName);
                    const partner = booking.workerId || booking.partnerId || booking.vendorId;
                    // "activeBookings" here just means "scheduled/created today" (see its filter
                    // above) — it says nothing about whether the booking itself is still live.
                    // A today-dated booking that already finished or got cancelled landed in this
                    // same card style, which always showed Track Booking regardless of status —
                    // there's nothing left to track once it's done. pastBookings' own card
                    // already gets this right (no Track Booking button at all); this brings the
                    // "today" card in line with it.
                    const isLive = !['completed', 'cancelled', 'rejected', 'no_vendors'].includes(booking.status?.toLowerCase());
                    return (
                      <motion.div
                        key={booking._id || booking.id}
                        variants={{
                          hidden: { opacity: 0, y: 20 },
                          visible: {
                            opacity: 1,
                            y: 0,
                            transition: { type: "spring", stiffness: 100, damping: 15 }
                          }
                        }}
                        onClick={() => handleBookingClick(booking)}
                        onMouseEnter={() => {
                          const bId = booking._id || booking.id;
                          if (bId && !apiCache.getStale(`user:booking:${bId}`)) {
                            bookingService.getById(bId).catch(() => {});
                          }
                        }}
                        className="group flex flex-col rounded-md p-2.5 md:p-3.5 border shadow-sm transition-all duration-300 cursor-pointer w-full hover:shadow-md"
                        style={{
                          backgroundColor: 'var(--card-bg)',
                          borderColor: 'var(--border)'
                        }}
                      >
                        {/* Header Details */}
                        <div className="flex justify-between items-start mb-2.5">
                          <div className="flex gap-2 items-center">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${getStatusColor(shownStatus(booking))}`}>
                              {getStatusLabel(shownStatus(booking))}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500">
                              #{booking.bookingNumber || booking.shortReference || (booking._id || booking.id).substring(0, 8)}
                            </span>
                          </div>
                          {booking.serviceCategory && (
                            <span className="text-[10px] font-bold text-red-600 bg-red-50 dark:bg-red-950/20 px-2 py-0.5 rounded uppercase tracking-wider">
                              {booking.serviceCategory}
                            </span>
                          )}
                        </div>

                        {/* Mid Row */}
                        <div className="flex gap-3 mb-2.5">
                          <div className="w-16 h-16 md:w-20 md:h-20 rounded-md overflow-hidden shrink-0 border flex items-center justify-center" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                            <img 
                              src={bookingImage} 
                              alt={booking.serviceName || 'Service'} 
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          </div>

                          <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                            <div>
                              <h3 className="text-sm md:text-base font-bold leading-tight mb-2 truncate" style={{ color: 'var(--text-primary)' }}>
                                {booking.serviceName || 'Service Request'}
                              </h3>
                              <div className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                                <FiCalendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>{formatDate(booking.scheduledDate)}</span>
                                <span className="text-slate-300">•</span>
                                <span>{formatTimeWithAmPm(booking.scheduledTime || booking.timeSlot?.start || 'N/A')}</span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Partner Row */}
                        <div className="flex justify-between items-center border-t pt-2 mt-2" style={{ borderColor: 'var(--border)' }}>
                          {partner ? (
                            <div className="flex items-center gap-2">
                              <img 
                                src={toAssetUrl(partner.avatar || partner.profilePicture || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=80&auto=format&fit=crop&q=80')} 
                                alt={partner.name || 'Partner'} 
                                className="w-8 h-8 rounded-full object-cover border border-slate-100"
                              />
                              <div className="text-left">
                                <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{partner.name}</p>
                                <p className="text-[10px] text-slate-400">Partner assigned</p>
                              </div>
                            </div>
                          ) : isLive ? (
                            <div className="flex items-center gap-2">
                              <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center border border-slate-200 dark:border-slate-700">
                                <FiLoader className="w-4 h-4 text-slate-400 animate-spin" />
                              </div>
                              <div className="text-left">
                                <p className="text-xs font-semibold text-slate-500">Finding partner...</p>
                              </div>
                            </div>
                          ) : (
                            // No partner ever got assigned AND the booking is no longer live
                            // (cancelled/completed/rejected) — this used to unconditionally fall
                            // back to the same spinning "Finding partner..." regardless of status,
                            // so a cancelled-before-assignment booking looked like search was
                            // still actively running on a dead booking.
                            <div className="text-left">
                              <p className="text-xs font-semibold text-slate-400">No partner was assigned</p>
                            </div>
                          )}
                          <div className="text-right">
                            <p className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                              ₹{(booking.finalAmount || booking.totalAmount || 0).toLocaleString('en-IN')}
                            </p>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="mt-3 flex gap-2 w-full">
                          {/* Image-based booking with a final bill: the consultant is already at the home, nothing to track. */}
                          {isLive && shownStatus(booking) !== 'items_booked' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/user/booking/${booking._id || booking.id}/track`);
                              }}
                              className="flex-1 py-1.5 md:py-2 rounded-md font-semibold text-xs text-center text-white cursor-pointer shadow-xs transition-colors hover:opacity-90"
                              style={{ backgroundColor: themeColors.button || '#B33A35' }}
                            >
                              Track Booking
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleBookingClick(booking);
                            }}
                            className="flex-1 py-1.5 md:py-2 text-center text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors border border-slate-200 dark:border-slate-700 rounded-md"
                          >
                            View Details
                          </button>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}

              {/* Past Bookings Section */}
              {pastBookings.length > 0 && (
                <div className="space-y-4">
                  <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100 mt-2">Past Bookings</h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 content-start items-start">
                    {pastBookings.map((booking) => {
                      const bookingImage = getBookingImage(booking) || getBookingDummyImage(booking.serviceName);
                      const isCompleted = booking.status === 'completed';
                      const canBookAgain = ['completed', 'cancelled', 'rejected', 'no_vendors'].includes((booking.status || '').toLowerCase());
                      return (
                        <motion.div
                          key={booking._id || booking.id}
                          variants={{
                            hidden: { opacity: 0, y: 20 },
                            visible: {
                              opacity: 1,
                              y: 0,
                              transition: { type: "spring", stiffness: 100, damping: 15 }
                            }
                          }}
                          onClick={() => handleBookingClick(booking)}
                          onMouseEnter={() => {
                            const bId = booking._id || booking.id;
                            if (bId && !apiCache.getStale(`user:booking:${bId}`)) {
                              bookingService.getById(bId).catch(() => {});
                            }
                          }}
                          className="group flex gap-3 md:gap-4 rounded-md p-2.5 md:p-4 border shadow-[0_2px_12px_rgba(0,0,0,0.02)] hover:shadow-md hover:border-brand/35 active:scale-[0.99] transition-all duration-300 cursor-pointer w-full relative"
                          style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
                        >
                          {/* Booking Image */}
                          <div className="w-16 h-16 md:w-24 md:h-24 rounded-md overflow-hidden shrink-0 border flex items-center justify-center" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                            <img 
                              src={bookingImage} 
                              alt={booking.serviceName || 'Service'} 
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          </div>

                          {/* Middle Section: Booking Details */}
                          <div className="flex-1 min-w-0 pr-2 flex flex-col justify-between py-0.5">
                            <div className="space-y-1">
                              {/* Booking ID & Category */}
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-medium" style={{ color: 'var(--text-muted)' }}>
                                  #{booking.bookingNumber || booking.shortReference || (booking._id || booking.id).substring(0, 8)}
                                </span>
                                {booking.serviceCategory && (
                                  <span className="text-[8px] font-bold text-brand bg-orange-500/10 px-1.5 py-0.5 rounded uppercase tracking-wider">
                                    {booking.serviceCategory}
                                  </span>
                                )}
                              </div>

                              {/* Booking Title */}
                              <h3 className="text-sm md:text-base font-semibold leading-tight truncate group-hover:text-brand transition-colors" style={{ color: 'var(--text-primary)' }}>
                                {booking.serviceName || 'Service Request'}
                              </h3>

                              {/* Rating block */}
                              {(booking.rating || booking.bookedItems?.[0]?.rating) && (
                                <div className="flex items-center gap-1 text-[11px] md:text-xs font-medium leading-none" style={{ color: 'var(--text-secondary)' }}>
                                  <FiStar className="text-amber-500 fill-amber-500 w-3 h-3 md:w-3.5 md:h-3.5" />
                                  <span>{booking.rating || booking.bookedItems?.[0]?.rating}</span>
                                  {booking.review && <span className="opacity-70 font-normal" style={{ color: 'var(--text-muted)' }}>(Reviewed)</span>}
                                </div>
                              )}
                            </div>

                            {/* Write a review or Date/Time slot */}
                            <div className="mt-2">
                              {isCompleted && !booking.rating ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    navigate(`/user/booking/${booking._id || booking.id}`);
                                  }}
                                  className="text-xs font-semibold text-brand hover:underline cursor-pointer"
                                >
                                  Write a review
                                </button>
                              ) : (
                                <div className="text-[10px] font-semibold flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                                  <span style={{ color: 'var(--text-primary)' }}>{formatDate(booking.scheduledDate)}</span>
                                  <span style={{ color: 'var(--text-muted)' }}>•</span>
                                  <span>{formatTimeWithAmPm(booking.scheduledTime || booking.timeSlot?.start || 'N/A')}</span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Right Section: Status badge, Price & Chevron / Book Again */}
                          <div className="flex flex-col justify-between items-end shrink-0 py-0.5">
                            {/* Status Badge */}
                            <div className={`px-1.5 md:px-2 py-0.5 rounded text-[8px] md:text-[9px] font-bold uppercase tracking-wider border flex items-center shrink-0 ${getStatusColor(shownStatus(booking))}`}>
                              <span className="leading-none">
                                {getStatusLabel(shownStatus(booking))}
                              </span>
                            </div>

                            {/* Pricing and Arrow / Book Again */}
                            <div className="flex flex-col items-end gap-1 mt-2">
                              <div className="flex items-center gap-2">
                                <div className="text-right">
                                  <p className="text-sm md:text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    ₹{(booking.finalAmount || booking.totalAmount || 0).toLocaleString('en-IN')}
                                  </p>
                                </div>
                                <FiChevronRight className="w-5 h-5 group-hover:text-brand transition-colors" style={{ color: 'var(--text-secondary)' }} />
                              </div>
                              {canBookAgain && (
                                <button
                                  type="button"
                                  onClick={(e) => handleBookAgain(e, booking)}
                                  className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer mt-1"
                                >
                                  Book Again
                                </button>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </main>
      </div>
    </div>
  );
};

export default MyBookings;


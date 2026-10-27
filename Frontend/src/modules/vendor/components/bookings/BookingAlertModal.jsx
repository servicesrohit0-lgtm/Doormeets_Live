import React, { useState, useEffect } from 'react';
import { firstNameOnly } from '../../../../utils/customerName';import { FiX, FiMapPin, FiClock, FiArrowRight, FiBell, FiAlertCircle, FiMinimize2, FiUsers, FiCheck, FiClipboard, FiUser, FiShield } from 'react-icons/fi';
import { motion, AnimatePresence } from 'framer-motion';
import { vendorTheme as themeColors } from '../../../../theme';
import { playAlertRing, stopAlertRing, playNotificationSound } from '../../../../utils/notificationSound';
import { FaRupeeSign } from 'react-icons/fa';
import { formatTimeWithAmPm } from '../../../../utils/timeSlotUtils';

const toAssetUrl = (url) => {
  if (!url) return '';
  const clean = url.replace('/api/upload', '/upload');
  if (clean.startsWith('http')) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '');
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

const getBookingImage = (booking) => {
  if (!booking) return null;
  if (booking.categoryIcon) {
    return toAssetUrl(booking.categoryIcon);
  }
  if (booking.serviceId?.iconUrl) {
    return toAssetUrl(booking.serviceId.iconUrl);
  }
  if (booking.serviceImage) {
    return toAssetUrl(booking.serviceImage);
  }
  if (booking.categoryIconUrl) {
    return toAssetUrl(booking.categoryIconUrl);
  }
  if (booking.bookedItems && booking.bookedItems.length > 0) {
    const firstItem = booking.bookedItems[0];
    if (firstItem.icon) return toAssetUrl(firstItem.icon);
    if (firstItem.image) return toAssetUrl(firstItem.image);
    if (firstItem.imageUrl) return toAssetUrl(firstItem.imageUrl);
    if (firstItem.card?.icon) return toAssetUrl(firstItem.card.icon);
    if (firstItem.card?.image) return toAssetUrl(firstItem.card.image);
    if (firstItem.card?.imageUrl) return toAssetUrl(firstItem.card.imageUrl);
  }
  return null;
};

const BookingAlertCard = ({ booking, onAccept, onReject, onAssign, maxSearchTimeMins = 1 }) => {
  const [isWaiting, setIsWaiting] = useState(false);
  const [loadingAction, setLoadingAction] = useState(null);
  const [showRejectConfirm, setShowRejectConfirm] = useState(false);

  // Calculate initial time. `booking.expiresAt` is the authoritative deadline the server
  // already computed (bookingScheduler's _buildNewBookingPayload / admin assignVendor) — using
  // it directly means the countdown always reflects how much time is ACTUALLY left, however this
  // card reached the vendor (live socket push, or the 5s REST poll fallback in
  // GlobalBookingAlert's syncAlerts picking up a booking that was already created — and whose
  // wave already started — several seconds or more earlier). Reconstructing "start + 60s" from
  // booking.createdAt instead (the previous approach) used the booking's original creation
  // timestamp as if the vendor had just received it that instant, so a booking surfaced via the
  // poll after any delay showed a countdown already partway gone — this is what made the popup
  // look like it "closed after 15-20 seconds" (or on the next tap, once it silently hit zero).
  const calculateInitialRemaining = () => {
    try {
      if (booking.expiresAt) {
        const left = Math.floor((new Date(booking.expiresAt).getTime() - Date.now()) / 1000);
        return Math.max(0, left);
      }
      // Fallback only for older payloads that never carried expiresAt at all.
      const start = new Date(booking.createdAt || booking.sentAt || Date.now()).getTime();
      const end = start + (60 * 1000); // 1 minute from creation/send time
      const left = Math.floor((end - Date.now()) / 1000);
      return Math.max(0, Math.min(60, left));
    } catch {
      return 60;
    }
  };

  const [timeLeft, setTimeLeft] = useState(calculateInitialRemaining());

  // Listen for user_waiting event
  useEffect(() => {
    const handleUserWaiting = (e) => {
      const data = e.detail;
      const bId = String(booking.id || booking._id);
      if (String(data.bookingId) === bId) {
        setIsWaiting(true);
        setTimeLeft(300); // Reset to 5 minutes
      }
    };

    window.addEventListener('vendorUserWaiting', handleUserWaiting);
    return () => window.removeEventListener('vendorUserWaiting', handleUserWaiting);
  }, [booking]);

  // Timer logic
  useEffect(() => {
    if (!booking) return;

    if (timeLeft <= 0) {
      if (!isWaiting) {
        // Silently remove from local storage and state without hitting the server API
        try {
          const pendingJobs = JSON.parse(localStorage.getItem('vendorPendingJobs') || '[]');
          const updated = pendingJobs.filter(b => String(b.id || b._id) !== String(booking.id || booking._id));
          localStorage.setItem('vendorPendingJobs', JSON.stringify(updated));
        } catch (err) {
          console.error('Error clearing expired local storage alert:', err);
        }
        window.dispatchEvent(new CustomEvent('removeVendorBooking', { detail: { id: booking.id || booking._id } }));
      }
      return;
    }

    const timer = setInterval(() => {
      setTimeLeft(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [timeLeft, isWaiting, booking, onReject]);

  const handleAction = async (actionFn, actionType) => {
    if (loadingAction) return;
    setLoadingAction(actionType);
    const bookingId = booking.id || booking._id;
    try {
      if (actionType === 'accept') {
        const isProduct = booking.serviceType === 'product' || booking.bookingType === 'product';
        if (isProduct) {
          const price = document.getElementById(`price-input-${bookingId}`)?.value;
          const note = document.getElementById(`note-input-${bookingId}`)?.value;
          await actionFn(bookingId, price, note);
        } else {
          await actionFn(bookingId);
        }
      } else {
        await actionFn(bookingId);
      }
    } catch (error) {
      console.error(error);
    } finally {
      setLoadingAction(null);
    }
  };

  const totalDurationSecs = isWaiting ? 300 : (Number(maxSearchTimeMins) || 1) * 60;
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const progress = (timeLeft / totalDurationSecs) * circumference;
  const dashoffset = circumference - progress;

  const isProduct = booking.serviceType === 'product' || booking.bookingType === 'product';

  // A single booking can bundle several services/packages together (e.g. "Switch Repair" +
  // "Socket Replacement" booked in one go) — show every one of them, not just the first.
  const bookedItemsList = Array.isArray(booking.bookedItems) ? booking.bookedItems.filter(i => i?.card?.title) : [];
  // The single-item case has its own title + the customer's actual picks within that one item
  // (e.g. "2x Switch" on a customized-items service) — both get lost if this falls through to
  // getBookingDisplayTitle()'s generic fallback below, which only knows about the service name.
  const singleBookedItem = bookedItemsList.length === 1 ? bookedItemsList[0] : null;
  const singleItemVariants = Array.isArray(singleBookedItem?.selectedVariants) ? singleBookedItem.selectedVariants : [];
  // card.title for a customized-selection service is literally "<Service Name> - Customized
  // Items" — a placeholder that's true of every such booking, not a description of THIS one.
  // When we actually know which variant(s) the customer picked, show that instead of the
  // placeholder; the generic title only remains as a fallback when there's nothing more specific
  // to show (e.g. an older booking saved before selectedVariants started being recorded).
  const singleItemDisplayTitle = (() => {
    const rawTitle = singleBookedItem?.card?.title || '';
    if (singleItemVariants.length === 0) return rawTitle;
    const base = rawTitle.replace(/\s*-\s*Customized Items?\s*$/i, '').trim();
    // Only append the variant names when the title actually WAS the generic
    // "<Service> - Customized Items" placeholder (i.e. the strip above changed something). When
    // the title is already specific (e.g. "Switch socket repair - Regular switch"), it already
    // names the variant — appending selectedVariants again duplicated it ("... - Regular switch
    // - Regular switch").
    const wasPlaceholder = base !== rawTitle.trim();
    if (!wasPlaceholder) return rawTitle;
    const variantNames = singleItemVariants.map(v => v.title || 'Selected option').join(', ');
    return base ? `${base} - ${variantNames}` : variantNames;
  })();

  const getBookingDisplayTitle = () => {
    if (booking.dynamicFields && booking.dynamicFields.length > 0) {
      const groupFields = booking.dynamicFields.filter(f => f.name && f.name.startsWith('Group:'));
      if (groupFields.length > 0) {
        const items = groupFields
          .map(f => {
            const val = String(f.value || '');
            if (val.toLowerCase().includes('skipped')) return null;
            return val.replace(/\s*\(₹\d+\)/gi, '');
          })
          .filter(Boolean);
        if (items.length > 0) {
          return items.join(', ');
        }
      }
    }
    if (booking.serviceType === 'product') {
      return booking.serviceName || booking.serviceId?.title;
    }
    return booking.serviceType || booking.serviceName || 'Service Request';
  };

  // Lead fee, in Credits (admin-configurable ₹-per-Credit rate) — matches exactly what accept
  // deducts, so this preview can never disagree with the actual charge.
  const leadFeeCredits = booking.requiredCredits || booking.deductionAmount || 0;
  const displayLeadFeeCredits = Number.isInteger(leadFeeCredits) ? leadFeeCredits : leadFeeCredits.toFixed(2);

  const rawTimeStr = booking.timeSlot?.time || booking.timeSlot?.start || booking.scheduledTime;
  const formattedTimeStr = formatTimeWithAmPm(rawTimeStr);
  const timeDisplay = booking.bookingType === 'instant'
    ? 'ASAP'
    : ([
        booking.timeSlot?.date || (booking.scheduledDate ? new Date(booking.scheduledDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : null),
        formattedTimeStr
      ].filter(Boolean).join(' at ') || 'Time N/A');

  return (
    // w-full used to overflow past the viewport here: it's a flex ITEM inside a
    // no-explicit-width wrapper (`flex gap-4 m-auto`), which is itself inside the scrollable,
    // px-8-padded carousel container below — "100%" had nothing reliable to resolve against, so
    // the card (and its Accept/Decline buttons) could render wider than the screen with no
    // visible way to scroll to them. Sizing directly off the viewport, minus that container's
    // own horizontal padding, is what actually keeps it on-screen.
    //
    // max-h was `85vh` — on mobile, `vh` is measured against the FULL viewport including the
    // browser's address/nav bar chrome, not the actually-visible area, so this cap could compute
    // taller than what's really on screen: the buttons rendered just past the visible edge, and
    // the card's own overflow-y-auto made the whole thing feel like an unwanted scrolling popup
    // just to reach Accept/Decline. `dvh` (dynamic viewport height) tracks the real visible
    // viewport instead, and a slightly lower cap plus tighter internal spacing (see below) means
    // the whole card fits without needing to scroll on a normal phone screen; overflow-y-auto
    // stays only as a last-resort safety net for a pathological case (e.g. a booking that bundles
    // many services at once).
    <div className="bg-white w-[calc(100vw-4rem)] sm:w-[320px] flex-none rounded-[2rem] overflow-y-auto max-h-[80dvh] shadow-[0_20px_40px_-10px_rgba(0,0,0,0.5)] relative scrollbar-hide snap-center">
      {/* Header Section — deliberately has no close/dismiss control. This alert must stay up
          until the vendor explicitly accepts/declines/assigns, or the countdown runs out. */}
      <div className={`relative pt-4 pb-6 px-5 flex items-center gap-3 transition-colors duration-500 ${isWaiting ? 'bg-gradient-to-br from-indigo-700 to-purple-800' : (booking.assignedByAdmin ? 'bg-gradient-to-br from-blue-700 to-indigo-800' : 'bg-gradient-to-br from-slate-800 to-slate-900')}`}>
        <div className="absolute inset-0 opacity-10 pointer-events-none overflow-hidden">
          <motion.div animate={{ scale: [1, 1.2, 1], opacity: [0.1, 0.2, 0.1] }} transition={{ duration: 4, repeat: Infinity }} className="absolute -top-10 -right-10 w-32 h-32 bg-white rounded-full" />
        </div>
        <div className="w-10 h-10 bg-emerald-500 rounded-full flex items-center justify-center shadow-md relative z-10 shrink-0">
          {isWaiting ? <FiClock className="w-4.5 h-4.5 text-white animate-pulse" /> : <FiBell className="w-4.5 h-4.5 text-white animate-bounce" />}
        </div>
        <div className="relative z-10">
          <h2 className="text-white text-lg font-black tracking-tight leading-none">
            {booking.bookingKind === 'revisit' || booking.isRevisit ? 'Revisit Request' : (isWaiting ? 'User Is Waiting' : (booking.assignedByAdmin ? 'Admin Assigned!' : 'New Order!'))}
          </h2>
          <p className="text-[11px] font-semibold text-white/60 mt-1">
            {isWaiting ? 'Comparing quotes...' : (booking.assignedByAdmin ? 'Manual assignment required' : 'Action required immediately')}
          </p>
        </div>
      </div>

      {/* Body Section */}
      <div className="px-5 py-3">
        <div className="flex flex-col items-center -mt-8 mb-3 relative z-20">
          <div className="relative w-16 h-16 bg-white rounded-full flex items-center justify-center shadow-xl p-1">
            <svg className="absolute inset-0 w-full h-full -rotate-90 transform" viewBox="0 0 60 60">
              <circle cx="30" cy="30" r={radius} fill="none" stroke="#F3F4F6" strokeWidth="4" />
              <motion.circle
                cx="30" cy="30" r={radius} fill="none"
                stroke={isWaiting ? '#7C3AED' : (timeLeft <= 10 ? '#EF4444' : '#059669')} strokeWidth="5"
                strokeDasharray={circumference} strokeDashoffset={dashoffset}
                strokeLinecap="round" className="transition-all duration-1000 ease-linear"
              />
            </svg>
            <div className="text-center">
              <span className={`text-sm font-black block leading-none ${isWaiting ? 'text-indigo-600' : (timeLeft <= 20 ? 'text-red-500' : 'text-emerald-600')}`}>
                {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}
              </span>
            </div>
          </div>
          <span className="text-[9px] font-black text-gray-400 uppercase tracking-widest mt-1">Time Left</span>
        </div>

        {isWaiting && (
          <div className="mb-3 bg-indigo-50 border border-indigo-100 p-2.5 rounded-2xl animate-pulse">
            <p className="text-[10px] font-black text-indigo-700 uppercase tracking-widest text-center">
              Customer asked you to wait 5 mins while they review other quotes
            </p>
          </div>
        )}

        {booking.assignedByAdmin && (
          <div className="mb-3 bg-blue-50 border border-blue-100 p-2.5 rounded-2xl">
            <p className="text-[10px] font-black text-blue-700 uppercase tracking-widest text-center">
              🛡️ Assigned by Admin (1 min to respond)
            </p>
          </div>
        )}

        {(booking.bookingKind === 'revisit' || booking.isRevisit) && (
          <div className="mb-3 bg-amber-50 border border-amber-200 p-2.5 rounded-2xl">
            <p className="text-[10px] font-black text-amber-700 uppercase tracking-widest text-center">
              Free customer revisit · Your payout ₹{Number(booking.vendorEarnings || booking.revisit?.vendorPayout || 0).toLocaleString('en-IN')}
            </p>
          </div>
        )}

        <div className="mb-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-slate-900 px-2.5 py-1.5 rounded-xl min-w-0">
              <span className="w-4 h-4 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                <FiAlertCircle className="w-2.5 h-2.5 text-white" />
              </span>
              <p className="text-[11px] font-black text-white truncate leading-none">{booking.serviceCategory || 'General Service'}</p>
            </div>
            <div className="flex items-center gap-1 text-[10px] font-black text-emerald-600 uppercase bg-emerald-50 px-2.5 py-1.5 rounded-xl border border-emerald-100 shrink-0">
              <FiMapPin className="w-3 h-3" /> {booking.location?.distance || 'Nearby'}
            </div>
          </div>

          <div className="bg-white rounded-[1.2rem] p-3.5 border border-gray-100 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 left-0 w-1 h-full bg-indigo-500" />
            <div className="flex items-start gap-2.5">
              <span className="w-8 h-8 rounded-full bg-indigo-50 flex items-center justify-center shrink-0 overflow-hidden border border-gray-100">
                {getBookingImage(booking) ? (
                  <img 
                    src={getBookingImage(booking)} 
                    alt="Category" 
                    className="w-full h-full object-cover" 
                  />
                ) : (
                  <FiClipboard className="w-3.5 h-3.5 text-indigo-500" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                {bookedItemsList.length > 1 ? (
                  <div>
                    <span className="text-[9px] font-black text-indigo-500 uppercase tracking-widest">{bookedItemsList.length} Services Booked</span>
                    <div className="mt-1.5 space-y-1">
                      {bookedItemsList.map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-black text-gray-900 leading-tight truncate">{idx + 1}. {item.card?.title}</span>
                          {Number(item.quantity) > 1 && (
                            <span className="text-[10px] font-bold text-gray-400 shrink-0">x{item.quantity}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : singleBookedItem ? (
                  <div>
                    <h4 className="text-[15px] font-black text-gray-900 leading-tight">
                      {singleItemDisplayTitle}
                    </h4>
                    {/* Variant names are already folded into the title above — this only adds back
                        per-variant quantity when it's more than one of something, which the title
                        alone doesn't convey. */}
                    {singleItemVariants.some(v => Number(v.quantity) > 1) && (
                      <div className="mt-1.5 space-y-0.5">
                        {singleItemVariants.filter(v => Number(v.quantity) > 1).map((v, vi) => (
                          <div key={vi} className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-gray-500">{v.title || 'Selected option'}</span>
                            <span className="text-[10px] font-black text-gray-400 shrink-0">x{v.quantity}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <h4 className="text-[15px] font-black text-gray-900 leading-tight">
                    {getBookingDisplayTitle()}
                  </h4>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 mt-2.5 pt-2.5 border-t border-gray-100">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-full bg-gray-50 flex items-center justify-center shrink-0">
                  <FiUser className="w-3.5 h-3.5 text-gray-400" />
                </span>
                <div className="min-w-0">
                  <span className="text-[9px] font-bold text-gray-400 block leading-none">Customer</span>
                  <span className="text-[11px] font-black text-gray-800 truncate block mt-0.5">{firstNameOnly(booking.customerName)}</span>
                </div>
              </div>
              {/* Phone number deliberately not shown here — this card is the PRE-ACCEPT alert.
                  The customer's number should only ever reach the vendor once they've actually
                  committed to the job (see getBookingById's phoneRevealedStatuses — reveal only
                  starts at journey_started), never before, or a vendor could call and arrange the
                  job off-platform without ever accepting it here. */}
            </div>

            {(booking.deductionAmount > 0 || booking.requiredCredits > 0) && (
              <div className="flex items-center gap-2 mt-2.5 bg-red-50 p-2.5 rounded-xl border border-red-100">
                <FaRupeeSign className="w-3.5 h-3.5 text-red-500 shrink-0" />
                <span className="text-[10px] font-bold text-red-500 flex-1">Deduction on Acceptance</span>
                <span className="text-[12px] font-black text-red-600">{displayLeadFeeCredits} Credits</span>
              </div>
            )}
          </div>
        </div>

        {/* Bidding/Quote Input for Products */}
        {isProduct && (
          <div className="mb-5 space-y-3 p-4 bg-purple-50 rounded-2xl border border-purple-100 shadow-sm">
            <div className="flex items-center gap-2 mb-1">
              <FaRupeeSign className="w-3.5 h-3.5 text-purple-600" />
              <span className="text-[10px] font-black text-purple-700 uppercase tracking-widest">Your Best Quote</span>
            </div>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-purple-400 font-bold">₹</span>
              <input
                type="number"
                placeholder="Total Price"
                id={`price-input-${booking.id || booking._id}`}
                className="w-full bg-white border border-purple-200 rounded-xl py-2.5 pl-7 pr-3 text-sm font-black text-purple-900 placeholder:text-purple-200 outline-none focus:ring-2 focus:ring-purple-400 transition-all"
              />
            </div>
            <textarea
              placeholder="Note to customer (optional)"
              id={`note-input-${booking.id || booking._id}`}
              className="w-full bg-white border border-purple-200 rounded-xl py-2 px-3 text-[11px] font-medium text-gray-600 placeholder:text-gray-300 outline-none min-h-[60px] resize-none"
            />
          </div>
        )}

        {!isProduct && (
          <div className="bg-gray-50 rounded-2xl p-3.5 border border-gray-100 mb-2.5 text-xs space-y-2">
            <div className="flex items-start gap-2 min-w-0">
              <FiMapPin className="text-gray-400 w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">Location</p>
                <p className="font-bold text-gray-800 leading-snug">{booking.location?.address || 'Address N/A'}</p>
              </div>
            </div>
            <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-gray-200/60">
              <div className="flex items-start gap-2 min-w-0">
                <FiClock className="text-gray-400 w-4 h-4 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[9px] font-bold text-gray-400 uppercase tracking-wider">Preferred Time</p>
                  <p className="font-bold text-gray-800">{timeDisplay}</p>
                </div>
              </div>
              {booking.bookingType === 'instant' && (
                <span className="shrink-0 flex items-center gap-1 text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded-lg border border-emerald-100">
                  <FiCheck className="w-3 h-3" /> Flexible
                </span>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-100 rounded-xl px-3 py-2 mb-3">
          <FiShield className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <p className="text-[10px] font-black text-emerald-800 leading-none">Safe. Verified. Trusted.</p>
        </div>

        <div className="flex gap-2">
          <button
            disabled={!!loadingAction}
            onClick={() => setShowRejectConfirm(true)}
            className="flex-1 py-3 rounded-xl bg-white hover:bg-red-50 border-2 border-red-200 text-red-500 font-bold text-[10px] uppercase tracking-widest active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            {loadingAction === 'reject' ? '...' : (<><FiX className="w-3.5 h-3.5" /> Decline</>)}
          </button>

          {!isProduct && onAssign && (
            <button
              disabled={!!loadingAction}
              onClick={() => handleAction(onAssign, 'assign')}
              className="flex-1 py-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-600 font-bold text-[10px] uppercase tracking-widest active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-1"
            >
              {loadingAction === 'assign' ? '...' : (
                <>
                  <FiUsers className="w-3.5 h-3.5" />
                  <span>Assign</span>
                </>
              )}
            </button>
          )}

          <button
            disabled={!!loadingAction}
            onClick={() => handleAction(onAccept, 'accept')}
            className={`py-3 rounded-xl text-white font-black text-[10px] uppercase tracking-widest shadow-lg active:scale-95 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 ${isProduct ? 'flex-[2] bg-purple-600 shadow-purple-200' : 'flex-1 bg-slate-900 shadow-slate-300'}`}
          >
            {loadingAction === 'accept' ? 'Processing...' : (
              <>
                <FiCheck className="w-3.5 h-3.5" />
                {isProduct ? 'Send Quote' : 'Accept Order'}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Decline Confirmation Overlay */}
      {showRejectConfirm && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-white/95 backdrop-blur-sm rounded-[2rem] px-6 py-8">
          <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mb-4">
            <FiX className="w-7 h-7 text-red-500" />
          </div>
          <h3 className="text-lg font-black text-gray-900 mb-1.5 text-center">Decline this order?</h3>
          <p className="text-xs text-gray-500 text-center mb-6 leading-relaxed">
            This job will be offered to another professional. You won't be able to undo this.
          </p>
          <div className="w-full space-y-2.5">
            <button
              disabled={!!loadingAction}
              onClick={() => { setShowRejectConfirm(false); handleAction(onReject, 'reject'); }}
              className="w-full py-3 bg-red-500 text-white rounded-xl font-bold text-xs uppercase tracking-widest transition-all active:scale-95 disabled:opacity-60"
            >
              {loadingAction === 'reject' ? 'Declining...' : 'Yes, Decline'}
            </button>
            <button
              disabled={!!loadingAction}
              onClick={() => setShowRejectConfirm(false)}
              className="w-full py-3 bg-gray-50 text-gray-700 rounded-xl font-bold text-xs uppercase tracking-widest transition-all active:scale-95"
            >
              Keep Order
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const BookingAlertModal = ({ isOpen, booking, bookings, onAccept, onReject, onAssign, onMinimize, maxSearchTimeMins = 1 }) => {
  const alertsArray = bookings || (booking ? [booking] : []);

  return (
    <AnimatePresence>
      {isOpen && alertsArray.length > 0 && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-black/80 backdrop-blur-md"
        >
          {onMinimize && (
            <button
              onClick={() => { stopAlertRing(); onMinimize(); }}
              className="absolute top-6 right-6 z-50 p-2.5 bg-white/10 hover:bg-white/20 backdrop-blur-xl rounded-full text-white transition-all active:scale-95 border border-white/20"
            >
              <FiMinimize2 className="w-5 h-5" />
            </button>
          )}

          {/* The horizontal swipe-carousel (overflow-x-auto + snap) only makes sense with more
              than one simultaneous alert to swipe between. With exactly one — the common case —
              this container had nothing that actually needed scrolling, but the touch/scroll
              region was still live, so a normal tap-and-drag on the card could nudge it
              sideways: the whole popup visibly "scrolling" for no reason. Rendering the single
              card in a plain centered wrapper removes that scrollable region entirely. */}
          {alertsArray.length > 1 ? (
            <div className="w-full overflow-x-auto snap-x snap-mandatory scrollbar-hide flex gap-4 px-8 items-center h-full">
              <div className="flex gap-4 m-auto">
                {alertsArray.map(b => (
                  <BookingAlertCard
                    key={b.id || b._id}
                    booking={b}
                    onAccept={onAccept}
                    onReject={onReject}
                    onAssign={onAssign}
                    maxSearchTimeMins={maxSearchTimeMins}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="w-full flex items-center justify-center h-full px-8">
              <BookingAlertCard
                key={alertsArray[0].id || alertsArray[0]._id}
                booking={alertsArray[0]}
                onAccept={onAccept}
                onReject={onReject}
                onAssign={onAssign}
                maxSearchTimeMins={maxSearchTimeMins}
              />
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default BookingAlertModal;

import React, { useState, useEffect } from 'react';
import { getBookedDuration } from '../../../../utils/bookedDuration';
import MinuteTimerCard from '../../../vendor/components/common/MinuteTimerCard';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import html2pdf from 'html2pdf.js';
import useAppNotifications from '../../../../hooks/useAppNotifications';
import { getCleanSupportPhone } from '../../../../utils/phoneUtils';
import { themeColors } from '../../../../theme';
import { MdQrCode } from 'react-icons/md';
import { FiArrowLeft, FiMapPin, FiClock, FiCheckCircle, FiXCircle, FiLoader, FiCalendar, FiPackage, FiEdit2, FiPhone, FiMail, FiKey, FiStar, FiAward, FiX, FiUser, FiChevronRight, FiChevronDown, FiChevronUp, FiSearch, FiHome, FiAlertCircle, FiFileText, FiRefreshCw, FiUploadCloud } from 'react-icons/fi';
import { bookingService } from '../../../../services/bookingService';
import { paymentService } from '../../../../services/paymentService';
import { cartService } from '../../../../services/cartService';
import VisitSchedulePanel from '../../../../components/common/VisitSchedulePanel';
import RatingModal from '../../components/booking/RatingModal';
import PaymentVerificationModal from '../../components/booking/PaymentVerificationModal';
import { ConfirmDialog } from '../../../../components/common';
import ReviewCard from '../../components/booking/ReviewCard';
import NotificationBell from '../../components/common/NotificationBell';
import { apiCache } from '../../../../utils/apiCache';
import { configService } from '../../../../services/configService';
import { downloadInvoice } from '../../utils/invoiceGenerator';
import { getCancelCountdownSeconds, formatTimeWithAmPm } from '../../../../utils/timeSlotUtils';
import { FaRupeeSign } from 'react-icons/fa';
import useOnlinePaymentDisabled from '../../../../hooks/useOnlinePaymentDisabled';
import QuoteApproval from '../PaintingConsultation/QuoteApproval';
import QuotationDetails from '../PaintingConsultation/QuotationDetails';
import { getMyConsultations, getMyPaintingJobs } from '../../services/paintingConsultationService';
import PaintingJobCard from '../PaintingConsultation/PaintingJobCard';
import { callBookingParty } from '../../../../services/callMaskingService';


// The cart gives a line the placeholder label "Service" when it has no category title; it is not a real category.
const realCats = (b) => (Array.isArray(b?.allServiceCategories) ? b.allServiceCategories : []).filter((c) => c && !/^service$/i.test(String(c).trim()));

const toAssetUrl = (url) => {
  if (!url) return '';
  const clean = url.replace('/api/upload', '/upload');
  if (clean.startsWith('http')) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '');
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

const dateInputValue = (value) => {
  if (!value) return '';
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
};

const RevisitRequestCard = ({ booking, onCreated }) => {
  const bookingId = booking?._id || booking?.id;
  const items = Array.isArray(booking?.bookedItems) && booking.bookedItems.length
    ? booking.bookedItems
    : [{ _id: '', serviceId: booking?.serviceId?._id || booking?.serviceId, serviceName: booking?.serviceName }];
  const [bookedItemId, setBookedItemId] = useState(String(items[0]?._id || ''));
  const [eligibility, setEligibility] = useState(null);
  const [checking, setChecking] = useState(true);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState([]);
  const [slot, setSlot] = useState(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!bookingId || booking?.bookingKind === 'revisit' || booking?.status !== 'completed') return undefined;
    let active = true;
    setChecking(true);
    bookingService.getRevisitEligibility(bookingId, bookedItemId || undefined)
      .then((res) => { if (active) setEligibility(res); })
      .catch(() => { if (active) setEligibility(null); })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [bookingId, booking?.bookingKind, booking?.status, bookedItemId]);

  useEffect(() => {
    if (!date || !open) { setSlots([]); setSlot(null); return undefined; }
    setLoadingSlots(true);
    setSlot(null);
    bookingService.getRevisitSlots(bookingId, {
      date,
      bookedItemId: bookedItemId || undefined
    }).then((res) => setSlots((res?.data?.slots || []).filter((entry) => entry.available !== false)))
      .catch(() => { setSlots([]); toast.error('Available slots could not be loaded.'); })
      .finally(() => setLoadingSlots(false));
  }, [date, open, bookedItemId, bookingId]);

  if (booking?.bookingKind === 'revisit' || booking?.status !== 'completed') return null;
  if (!checking && !eligibility?.eligible && items.length === 1) return null;

  const uploadPhotos = async (event) => {
    const chosen = Array.from(event.target.files || []).slice(0, Math.max(0, 5 - photos.length));
    event.target.value = '';
    if (!chosen.length) return;
    setUploading(true);
    try {
      const { uploadToCloudinary } = await import('../../../../utils/cloudinaryUpload');
      const urls = await Promise.all(chosen.map((file) => uploadToCloudinary(file, 'revisit-requests')));
      setPhotos((prev) => [...prev, ...urls.filter(Boolean)].slice(0, 5));
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Photo upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    if (!date || !slot) return toast.error('Please select a revisit date and time.');
    try {
      setSubmitting(true);
      const res = await bookingService.createRevisit(bookingId, {
        bookedItemId: bookedItemId || undefined,
        scheduledDate: date,
        scheduledTime: slot.start,
        timeSlot: { start: slot.start, end: slot.end },
        reason: reason.trim(),
        description: description.trim(),
        photos
      });
      toast.success(res.message || 'Revisit requested successfully.');
      setOpen(false);
      if (res.data?._id) onCreated?.(res.data._id);
    } catch (error) {
      toast.error(error?.message || error?.response?.data?.message || 'Could not create revisit.');
    } finally {
      setSubmitting(false);
    }
  };

  const minDate = dateInputValue(new Date());
  const maxDate = dateInputValue(eligibility?.expiresAt);
  return (
    <>
      <div className="rounded-md border border-amber-200 bg-amber-50/70 p-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0"><FiRefreshCw /></div>
          <div className="flex-1 min-w-0">
            <h3 className="font-bold text-sm text-gray-900">{eligibility?.eligible ? 'Free revisit available' : 'Select a service for revisit'}</h3>
            <p className="text-xs text-gray-600 mt-1">
              {eligibility?.eligible
                ? `Request within ${eligibility?.policy?.windowDays || 0} days of completion. ${eligibility?.remaining || 0} revisit(s) remaining.`
                : (eligibility?.message || 'Revisit is not available for the selected service.')}
            </p>
            {items.length > 1 && (
              <select value={bookedItemId} onChange={(e) => setBookedItemId(e.target.value)} className="mt-3 w-full p-2 border border-amber-200 rounded-md bg-white text-xs font-semibold">
                {items.map((item) => <option key={item._id} value={item._id}>{item.serviceName || item.card?.title || 'Service'}</option>)}
              </select>
            )}
            <button type="button" disabled={checking || !eligibility?.eligible} onClick={() => setOpen(true)} className="mt-3 px-4 py-2 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-50">
              {checking ? 'Checking…' : 'Request Revisit'}
            </button>
          </div>
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-3" onClick={() => !submitting && setOpen(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between gap-3">
              <div><h3 className="font-bold text-lg text-gray-900">Request Free Revisit</h3><p className="text-xs text-gray-500 mt-1">No payment will be charged.</p></div>
              <button type="button" onClick={() => setOpen(false)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center"><FiX /></button>
            </div>
            <div className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Revisit date *</label>
                <input type="date" min={minDate} max={maxDate} value={date} onChange={(e) => setDate(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" />
              </div>
              {date && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-2">Available time *</label>
                  {loadingSlots ? <p className="text-xs text-gray-500">Loading slots…</p> : slots.length ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {slots.map((entry) => <button key={`${entry.start}-${entry.end}`} type="button" onClick={() => setSlot(entry)} className={`p-2 rounded-lg border text-xs font-semibold ${slot?.start === entry.start ? 'bg-amber-600 border-amber-600 text-white' : 'bg-white border-gray-200 text-gray-700'}`}>{entry.start} - {entry.end}</button>)}
                    </div>
                  ) : <p className="text-xs text-red-600">No available slots on this date.</p>}
                </div>
              )}
              <div><label className="block text-xs font-bold text-gray-700 mb-1">Reason (optional)</label><input maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" placeholder="What needs another visit?" /></div>
              <div><label className="block text-xs font-bold text-gray-700 mb-1">Description (optional)</label><textarea rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full p-2.5 border border-gray-200 rounded-lg text-sm" placeholder="Add more details" /></div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-2">Photos (optional, up to 5)</label>
                <div className="flex flex-wrap gap-2">
                  {photos.map((url, index) => <div key={url} className="relative w-16 h-16"><img src={toAssetUrl(url)} alt="Revisit" className="w-full h-full object-cover rounded-lg border" /><button type="button" onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== index))} className="absolute -top-1 -right-1 bg-white rounded-full border p-0.5"><FiX className="w-3 h-3" /></button></div>)}
                  {photos.length < 5 && <label className="w-16 h-16 rounded-lg border-2 border-dashed border-gray-300 flex flex-col items-center justify-center text-[9px] text-gray-500 cursor-pointer"><FiUploadCloud className="w-4 h-4" />{uploading ? 'Uploading' : 'Add'}<input type="file" accept="image/*" multiple disabled={uploading} onChange={uploadPhotos} className="hidden" /></label>}
                </div>
              </div>
            </div>
            <button type="button" disabled={submitting || uploading || !date || !slot} onClick={submit} className="mt-5 w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold disabled:opacity-50">{submitting ? 'Creating Revisit…' : 'Confirm Revisit'}</button>
          </div>
        </div>
      )}
    </>
  );
};

const getPartnerLevelInfo = (booking, levelConfig) => {
  if (!booking) return null;
  const vendorObj = booking.workerId?.vendorId || booking.vendorId || booking.assignedTo || {};
  const rawCurrentLevel = vendorObj.currentLevel || booking.vendorLevel;
  let levelKey = 'L3';
  if (rawCurrentLevel && ['L1', 'L2', 'L3'].includes(String(rawCurrentLevel).toUpperCase())) {
    levelKey = String(rawCurrentLevel).toUpperCase();
  } else if (vendorObj.level === 1) {
    levelKey = 'L1';
  } else if (vendorObj.level === 2) {
    levelKey = 'L2';
  } else if (vendorObj.level === 3) {
    levelKey = 'L3';
  }

  const fallbackConfig = {
    L1: {
      key: 'L1',
      badge: 'Gold Elite Partner',
      name: 'Level 1 (Expert)',
      color: '#EAB308',
      levelNum: 1,
      desc: 'Top-tier certified expert with proven elite track record and priority dispatch qualification.',
      badgeImage: ''
    },
    L2: {
      key: 'L2',
      badge: 'Silver Partner',
      name: 'Level 2 (Professional)',
      color: '#0D9488',
      levelNum: 2,
      desc: 'Certified professional partner with verified experience and high customer satisfaction ratings.',
      badgeImage: ''
    },
    L3: {
      key: 'L3',
      badge: 'Bronze Partner',
      name: 'Level 3 (Beginner)',
      color: '#D97706',
      levelNum: 3,
      desc: 'Verified service partner committed to providing high-quality doorstep service.',
      badgeImage: ''
    }
  };

  const dynamicInfo = levelConfig?.[levelKey];
  const base = fallbackConfig[levelKey] || fallbackConfig.L3;
  const badgeTitle = dynamicInfo?.badge || base.badge;

  return {
    key: levelKey,
    levelNum: base.levelNum,
    badge: badgeTitle,
    name: dynamicInfo?.name || base.name,
    color: dynamicInfo?.color || base.color,
    badgeImage: dynamicInfo?.badgeImage || base.badgeImage,
    desc: dynamicInfo?.desc || base.desc
  };
};

const BookingDetails = () => {
  // Accounts that may not pay online (e.g. App Store review login): no Razorpay buttons.
  const onlineDisabled = useOnlinePaymentDisabled();
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [booking, setBooking] = useState(() => {
    if (!id) return null;
    const cacheKey = `user:booking:${id}`;
    // Use getStale() — show even expired cache instantly (SWR: background refresh will update)
    const cached = apiCache.getStale(cacheKey);
    if (cached && cached.success) {
      const data = { ...cached.data };
      if (data.paymentMethod === 'plan_benefit') {
        if (!data.tax) data.tax = (data.basePrice || 0) * 0.18;
        if (!data.visitingCharges && !data.visitationFee) data.visitingCharges = 49;
      }
      return data;
    }
    return null;
  });
  const [loading, setLoading] = useState(() => {
    if (!id) return true;
    const cacheKey = `user:booking:${id}`;
    // loading=true only if no cache at all (first visit) — stale cache counts as loaded
    const stale = apiCache.getStale(cacheKey);
    return !stale;
  });
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paying, setPaying] = useState(false);
  const [isOrderSummaryExpanded, setIsOrderSummaryExpanded] = useState(true);
  const [isLocationExpanded, setIsLocationExpanded] = useState(true);
  const [isPaymentSummaryExpanded, setIsPaymentSummaryExpanded] = useState(true);
  const [confirmDialog, setConfirmDialog] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => { }
  });
  // Shown instead of confirmDialog when this booking is part of a multi-category checkout
  // (booking.groupSiblings — see getBookingById) and still has other active siblings, so the
  // customer explicitly picks "just this one" or "all of them" instead of a single Cancel button
  // silently cancelling only whichever category they happened to be viewing.
  const [showGroupCancelChoice, setShowGroupCancelChoice] = useState(false);

  const [supportInfo, setSupportInfo] = useState({
    email: 'support@doormeets.com',
    phone: ''
  });

  const [companyDetails, setCompanyDetails] = useState({
    companyName: 'Doormeets',
    companyGSTIN: '',
    companyPAN: '',
    companyAddress: '',
    companyCity: '',
    companyState: '',
    companyPincode: '',
    companyPhone: '',
    companyEmail: '',
    companyCIN: '',
    companyWebsite: '',
    vendorCgstPercentage: 2.5,
    vendorSgstPercentage: 2.5,
    instantBookingVendorShare: 50
  });

  const [cancellationTimeLeft, setCancellationTimeLeft] = useState(true);
  const [cancelCountdown, setCancelCountdown] = useState(null);
  const [levelConfig, setLevelConfig] = useState(() => {
    try {
      const cached = apiCache.get('public:config');
      return cached?.levelConfig || null;
    } catch (e) {
      return null;
    }
  });
  const [showLevelModal, setShowLevelModal] = useState(false);

  const handleDownloadInvoice = async () => {
    downloadInvoice(booking, companyDetails);
  };

  // Cancellation window real-time timer check
  useEffect(() => {
    if (!booking) return;
    if (booking.bookingKind === 'revisit') {
      setShowPaymentModal(false);
      return;
    }

    const checkTime = () => {
      setCancelCountdown(getCancelCountdownSeconds(booking.createdAt));
    };

    checkTime();
    const interval = setInterval(checkTime, 1000); // Check every second for countdown
    return () => clearInterval(interval);
  }, [booking]);

  const formatTime = (seconds) => {
    if (seconds == null) return '';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const socket = useAppNotifications();

  // Painting: the quotation the partner made after the survey (shown once the admin has approved it)
  const [paintingConsult, setPaintingConsult] = useState(null);
  const [paintingJob, setPaintingJob] = useState(null);
  const bookingIdForQuote = booking?._id || booking?.id;
  const isPaintingBooking = /paint/i.test(booking?.serviceCategory || '');
  const loadPaintingConsult = React.useCallback(async () => {
    try {
      const res = await getMyConsultations();
      const mine = (res?.data || []).find((c) => String(c.bookingId?._id || c.bookingId) === String(bookingIdForQuote));
      setPaintingConsult(mine || null);
      // the painting work opened when the quotation was accepted (advance, days, daily updates)
      if (mine?.status === 'QUOTE_ACCEPTED') {
        const jobRes = await getMyPaintingJobs().catch(() => null);
        setPaintingJob((jobRes?.data || []).find((j) => String(j.consultationId) === String(mine._id)) || null);
      } else {
        setPaintingJob(null);
      }
    } catch { setPaintingConsult(null); }
  }, [bookingIdForQuote]);
  useEffect(() => {
    if (!isPaintingBooking || !bookingIdForQuote) return undefined;
    loadPaintingConsult();
    window.addEventListener('userBookingsUpdated', loadPaintingConsult);
    return () => window.removeEventListener('userBookingsUpdated', loadPaintingConsult);
  }, [isPaintingBooking, bookingIdForQuote, booking?.status, loadPaintingConsult]);

  // Fetch support settings via centralized cached configService
  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const result = await configService.getSettings();
        const settings = result?.settings;
        if (settings) {
          if (settings.levelConfig) {
            setLevelConfig(settings.levelConfig);
          }
          const { supportEmail, supportPhone } = settings;
          setSupportInfo({
            email: supportEmail || 'help@doormeets.com',
            phone: supportPhone || '+919999999999'
          });
          setCompanyDetails({
            companyName: settings.companyName || 'Doormeeets',
            companyGSTIN: settings.companyGSTIN || '',
            companyPAN: settings.companyPAN || '',
            companyAddress: settings.companyAddress || '',
            companyCity: settings.companyCity || '',
            companyState: settings.companyState || '',
            companyPincode: settings.companyPincode || '',
            companyPhone: settings.companyPhone || '',
            companyEmail: settings.companyEmail || '',
            companyCIN: settings.companyCIN || '',
            companyWebsite: settings.companyWebsite || '',
            vendorCgstPercentage: settings.vendorCgstPercentage || 2.5,
            vendorSgstPercentage: settings.vendorSgstPercentage || 2.5,
            // Admin → Settings → Financial Configuration labels this "Platform GST (%)"; it is
            // stored as serviceGstPercentage. The invoice must follow it rather than assume 18.
            platformGstPercentage: settings.serviceGstPercentage ?? 18,
            sacCode: (settings.sacCode !== undefined && settings.sacCode !== null) ? settings.sacCode : '998599',
            platformSacCode: settings.platformSacCode || '999799',
            invoicePrefix: settings.invoicePrefix || 'INV',
            partnerInvoicePrefix: settings.partnerInvoicePrefix || 'PART',
            invoiceTitle: settings.invoiceTitle || 'Convenience and Platform Fee',
            partnerInvoiceTitle: settings.partnerInvoiceTitle || 'Service Charges',
            companyLogo: settings.companyLogo || '',
            companySignature: settings.companySignature || '',
            // Vendor's flat rupee cut of the instant-booking fee (Settings → Financial
            // Configuration) — invoiceGenerator.js needs this to fold the fee's admin/vendor
            // shares into each page's Gross Amount instead of leaving them buried, unlabeled,
            // inside a blended total.
            instantBookingVendorShare: settings.instantBookingVendorShare ?? 50
          });
        }
      } catch (error) {
        console.error('Failed to fetch support settings:', error);
        setSupportInfo({
          email: 'help@doormeets.com',
          phone: '+919999999999'
        });
      }
    };
    fetchSettings();
  }, []);

  // Function to load booking
  // `silent` is what the 5s background poll below always passes — a poll refreshing data the
  // customer is actively reading must never flip the page back into its loading/skeleton state,
  // which is what was unmounting and remounting the whole page (the visible "blink") and
  // resetting scroll to the top every few seconds.
  const [orderingProducts, setOrderingProducts] = useState(false);
  const handleOrderRecommendedProducts = async (paymentMethod = 'cash') => {
    try {
      setOrderingProducts(true);
      const res = await bookingService.orderRecommendedProducts(id, { action: 'confirm', paymentMethod });
      if (res.success) {
        if (paymentMethod === 'online') {
          if (!window.Razorpay) {
            toast.error('Online payment is not available right now. Please choose cash.');
            return;
          }
          const payment = res.data;
          const razorpay = new window.Razorpay({
            key: payment.key || import.meta.env.VITE_RAZORPAY_KEY_ID,
            amount: Math.round(Number(payment.amount || 0) * 100),
            currency: payment.currency || 'INR',
            order_id: payment.orderId,
            name: 'DoorMeets',
            description: 'Image consultation products',
            handler: async (response) => {
              try {
                const verified = await bookingService.verifyRecommendedProductsPayment(id, {
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature
                });
                if (verified.success) {
                  toast.success(verified.message || 'Payment successful');
                  loadBooking(true);
                }
              } catch (error) {
                toast.error(error?.response?.data?.message || 'Payment verification failed');
              }
            },
            theme: { color: '#0F2444' }
          });
          razorpay.open();
          return;
        }
        toast.success(res.message || 'Order placed');
        loadBooking(true);
      } else {
        toast.error(res.message || 'Could not place the order');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not place the order');
    } finally {
      setOrderingProducts(false);
    }
  };

  const handleDeclineRecommendedProducts = async () => {
    if (!window.confirm('Continue with consultation only and book no products?')) return;
    try {
      setOrderingProducts(true);
      const res = await bookingService.orderRecommendedProducts(id, { action: 'decline' });
      if (res.success) {
        toast.success(res.message || 'Consultation completed without products');
        loadBooking(true);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update the booking');
    } finally {
      setOrderingProducts(false);
    }
  };

  const loadBooking = async (silent = false) => {
    try {
      const cacheKey = `user:booking:${id}`;
      const hasAnyCached = apiCache.getStale(cacheKey);
      if (!silent && !hasAnyCached) {
        setLoading(true);
      }
      const response = await bookingService.getById(id);
      if (response.success) {
        const data = { ...response.data };
        // Calculate notional display values for plan_benefit
        if (data.paymentMethod === 'plan_benefit') {
          if (!data.tax) data.tax = (data.basePrice || 0) * 0.18;
          if (!data.visitingCharges && !data.visitationFee) data.visitingCharges = 49;
        }
        // Skip the state update entirely when a background poll's response is byte-for-byte the
        // same as what's already on screen — a fresh object reference every 5 seconds was
        // enough on its own to trigger downstream re-renders even with nothing to show for it.
        setBooking((prev) => (prev && JSON.stringify(prev) === JSON.stringify(data) ? prev : data));
      } else if (!silent) {
        toast.error(response?.message || 'Booking not found');
      }
    } catch (error) {
      if (!silent) {
        apiCache.invalidateListKeys('user:bookings:');
        apiCache.invalidate(`user:booking:${id}`);
        const errMsg = error?.response?.data?.message || 'Booking not found';
        toast.error(errMsg);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (id) {
      loadBooking();
    }
  }, [id, navigate]);

  // Auto-show rating modal when booking is completed or work is done
  useEffect(() => {
    if (booking) {
      const isCompleted = booking.status?.toLowerCase() === 'completed';
      const isRated = !!booking.rating;
      const isDismissed = localStorage.getItem(`rating_dismissed_${id}`);

      // Only show rating modal if work is completed
      if (isCompleted && !isRated && !isDismissed) {
        setShowRatingModal(true);
      }
    }
  }, [booking, id]);

  // Track if we've shown the payment modal this session to prevent re-opening on data refresh


  // Handle Payment Modal Visibility - Auto-open on new payment request from vendor
  useEffect(() => {
    if (!booking) return;

    // Only checking paymentStatus === 'success' missed every other terminal-paid state the
    // backend actually writes (collected_by_vendor, completed, plan_covered) and any booking
    // whose overall status is already closed (completed/cancelled/rejected) — a fully-settled
    // past booking with, say, paymentStatus: 'collected_by_vendor' and a leftover
    // customerConfirmationOTP from its original payment flow would fail this check and pop the
    // verification modal back open the next time the customer happened to open that old booking.
    const isPaymentDone =
      ['success', 'completed', 'collected_by_vendor', 'plan_covered'].includes(booking.paymentStatus) ||
      booking.cashCollected === true ||
      ['completed', 'cancelled', 'rejected', 'no_vendors'].includes(booking.status?.toLowerCase());

    // Track the latest OTP to detect a fresh payment request from the vendor
    const lastSeenOtp = sessionStorage.getItem(`last_seen_otp_${booking._id}`);
    const hasNewOtpRequest = booking.customerConfirmationOTP && booking.customerConfirmationOTP !== lastSeenOtp;

    // We also show if it was never shown and we have a pending payment request
    const hasShown = sessionStorage.getItem(`payment_modal_shown_${booking._id}`);

    if (!booking.adminNoOtp && !isPaymentDone && (hasNewOtpRequest || (!hasShown && (booking.customerConfirmationOTP || booking.qrPaymentInitiated)))) {
      setShowPaymentModal(true);
      sessionStorage.setItem(`payment_modal_shown_${booking._id}`, 'true');
      if (booking.customerConfirmationOTP) {
        sessionStorage.setItem(`last_seen_otp_${booking._id}`, booking.customerConfirmationOTP);
      }
    } else if (booking.qrPaymentInitiated === false && booking.customerConfirmationOTP && !isPaymentDone) {
      // Re-trigger if it switches from QR to Cash
      setShowPaymentModal(true);
    }
    // Close if payment becomes done
    else if (isPaymentDone) {
      setShowPaymentModal(false);
    }
  }, [booking]);

  // Socket Listener for Real-time Updates
  useEffect(() => {
    if (socket && id) {
      // Handler for booking updates
      const handleUpdate = (data) => {
        // Check if update relates to this booking
        if (data.bookingId === id || data.relatedId === id || data.data?.bookingId === id) {

          // Instant UI update for critical fields (status, OTPs, amounts)
          setBooking(prev => {
            if (!prev) return prev;
            const newData = { ...prev, ...(data.data || data) };

            // Calculate notional display values for plan_benefit
            if (newData.paymentMethod === 'plan_benefit') {
              if (!newData.tax) newData.tax = (newData.basePrice || 0) * 0.18;
              if (!newData.visitingCharges && !newData.visitationFee) newData.visitingCharges = 49;
            }
            return newData;
          });

          // Fetch full data to ensure consistency — silent, since this fires from a server-pushed
          // socket event while the customer is reading the page, not something they asked for.
          apiCache.invalidate(`user:booking:${id}`);
          loadBooking(true);

          if (data.message) {
            toast(data.message, { icon: '🔔' });
          }
        }
      };

      // Handler for payment_required event — auto-trigger Razorpay
      const handlePaymentRequired = (data) => {
        if (data.bookingId === id) {
          toast.success(data.message || 'Partner accepted! Please pay to confirm.', { icon: '💳', duration: 5000 });
          // Reload booking to get latest status — silent, same reasoning as handleUpdate above.
          loadBooking(true);
          // Auto-trigger online payment after short delay (to ensure booking state is loaded)
          setTimeout(() => {
            handleOnlinePayment();
          }, 1500);
        }
      };

      socket.on('booking_updated', handleUpdate);
      socket.on('booking_accepted', handleUpdate); // a partner accepted: leave the "searching" view at once
      socket.on('notification', handleUpdate);
      socket.on('payment_required', handlePaymentRequired);

      return () => {
        socket.off('booking_updated', handleUpdate);
        socket.off('booking_accepted', handleUpdate);
        socket.off('notification', handleUpdate);
        socket.off('payment_required', handlePaymentRequired);
      };
    }
  }, [socket, id]);

  // Auto-refresh polling for active bookings (keeps page data updated in real-time)
  useEffect(() => {
    if (!id || !booking) return;
    const isCompletedOrCancelled = ['completed', 'cancelled', 'rejected', 'no_vendors'].includes(booking.status?.toLowerCase());
    
    // Poll every 5 seconds if booking is active. Silent, and — critically — no cache
    // invalidation: invalidating here defeated getById's own stale-while-revalidate short
    // circuit, forcing a real network round-trip (and a fresh response object) on every single
    // tick even when nothing had changed server-side. loadBooking's equality guard only skips
    // the re-render when the *response* is unchanged, so a network call that returns a
    // functionally-identical but not always byte-identical payload (or just churns through the
    // loading branch on every invalidated fetch) was still enough to blink the page every few
    // seconds. Leaving the cache alone lets a poll tick mostly return the untouched stale object.
    // While a partner is still being found the status can change any second (accepted, assigned, no one
    // available): take the fresh answer every time instead of the cached copy, which can be up to ~25 s old.
    const stillFinding = ['requested', 'searching', 'bidding', 'pending_admin', 'awaiting_payment'].includes(booking.status?.toLowerCase());
    const pollInterval = setInterval(() => {
      if (!document.hidden) {
        if (stillFinding) apiCache.invalidate(`user:booking:${id}`);
        loadBooking(true);
      }
    }, isCompletedOrCancelled ? 15000 : 5000);

    return () => clearInterval(pollInterval);
  }, [id, booking?.status]);

  const getStatusIcon = (status) => {
    switch (status?.toLowerCase()) {
      case 'confirmed':
      case 'accepted':
        return <FiCheckCircle className="w-5 h-5 text-green-500" />;
      case 'in_progress':
      case 'journey_started':
        return <FiLoader className="w-5 h-5 text-blue-500 animate-spin" />;
      case 'visited':
        return <FiMapPin className="w-5 h-5 text-[#9E2E2A]" />;
      case 'completed':
        return <FiCheckCircle className="w-5 h-5 text-white" />;
      case 'cancelled':
      case 'rejected':
      case 'no_vendors':
        return <FiXCircle className="w-5 h-5 text-red-500" />;
      case 'awaiting_payment':
      case 'work_done':
        return <FiClock className="w-5 h-5 text-orange-500" />;
      case 'requested':
      case 'searching':
        return <FiSearch className="w-5 h-5 text-amber-500 animate-pulse" />;
      case 'bidding':
        return <FaRupeeSign className="w-5 h-5 text-purple-500 animate-bounce" />;
      default:
        return <FiClock className="w-5 h-5 text-gray-500" />;
    }
  };

  const getStatusStyle = (status) => {
    switch (status?.toLowerCase()) {
      case 'confirmed':
      case 'accepted':
        return { backgroundColor: '#F0FDF4', color: '#16A34A', borderColor: '#BBF7D0' };
      case 'in_progress':
      case 'journey_started':
        return { backgroundColor: '#EFF6FF', color: '#2563EB', borderColor: '#BFDBFE' };
      case 'visited':
        return { backgroundColor: '#FFF7ED', color: '#C2410C', borderColor: '#FFEDD5' };
      case 'completed':
        return { backgroundColor: '#B33A35', color: '#FFFFFF', borderColor: 'transparent' };
      case 'cancelled':
      case 'rejected':
      case 'no_vendors':
        return { backgroundColor: '#FEF2F2', color: '#EF4444', borderColor: '#FEE2E2' };
      case 'awaiting_payment':
      case 'work_done':
        return { backgroundColor: '#FEF3C7', color: '#D97706', borderColor: '#FDE68A' };
      case 'requested':
      case 'searching':
        return { backgroundColor: '#FFFBEB', color: '#D97706', borderColor: '#FDE68A' };
      case 'bidding':
        return { backgroundColor: '#FAF5FF', color: '#9333EA', borderColor: '#E9D5FF' };
      default:
        return { backgroundColor: '#F9FAFB', color: '#4B5563', borderColor: '#E5E7EB' };
    }
  };

  const getStatusLabel = (status) => {
    switch (status?.toLowerCase()) {
      case 'confirmed':
      case 'accepted': return 'Confirmed';
      case 'journey_started': return 'Agent En Route';
      case 'visited': return 'Agent Arrived';
      case 'in_progress': return 'In Progress';
      case 'work_done': return 'Work Done'; // Payment Pending
      case 'awaiting_next_visit': return 'Next Visit Scheduled';
      case 'completed': return 'Completed';
      case 'cancelled':
      case 'no_vendors': return 'Cancelled';
      case 'requested':
      case 'pending_admin':
      case 'searching': return 'Searching';
      case 'bidding': return 'Bidding in Progress';
      default: return status?.replace('_', ' ') || 'Pending';
    }
  };

  // ... (keep handle methods same) ...

  // Shared by both the single-booking and "cancel all" paths below — only what's cancelled
  // (this booking alone, or this booking + every active sibling) differs.
  const runCancelBooking = async (cancelGroup) => {
    try {
      const response = await bookingService.cancel(booking._id || booking.id, 'Cancelled by user', { cancelGroup });
      if (response.success) {
        const groupResults = response.data?.groupCancelResults || response.groupCancelResults || [];
        const failedSiblings = groupResults.filter((g) => !g.success);
        if (cancelGroup && groupResults.length > 0 && failedSiblings.length === 0) {
          toast.success(`All ${groupResults.length + 1} bookings cancelled successfully`);
        } else if (cancelGroup && failedSiblings.length > 0) {
          toast.success('This booking was cancelled, but some others in the order could not be — please check them individually.');
        } else {
          toast.success('Booking cancelled successfully');
        }
        apiCache.invalidate(`user:booking:${id}`);
        loadBooking();
      } else {
        toast.error(response.message || 'Failed to cancel booking');
      }
    } catch (error) {
      toast.error('Failed to cancel booking. Please try again.');
    }
  };

  // journeyStarted/cancellationFee are read fresh inside openCancelConfirm (not hoisted out of
  // handleCancelBooking) so both the "just this one" and "all of them" confirmations below use
  // the exact same fee-warning logic that existed before the group-choice step was added.
  const openCancelConfirm = (cancelGroup) => {
    const journeyStarted = ['journey_started', 'visited', 'in_progress'].includes(booking.status?.toLowerCase());
    const cancellationFee = booking.visitingCharges || 49;
    const siblingCount = booking.groupSiblings?.length || 0;

    const scopeText = cancelGroup ? `all ${siblingCount + 1} bookings in this order` : 'this booking';
    const modalTitle = journeyStarted ? 'Cancellation Fee Applies' : 'Cancel Booking';
    const modalMessage = journeyStarted
      ? `The service agent has already started their journey. Cancelling now will incur a fee of ₹${cancellationFee}, which will be deducted from your wallet or refund amount. Do you want to proceed?`
      : `Are you sure you want to cancel ${scopeText}? You will receive a full refund if applicable. This action cannot be undone.`;

    setConfirmDialog({
      isOpen: true,
      title: modalTitle,
      message: modalMessage,
      type: 'danger',
      onConfirm: () => runCancelBooking(cancelGroup)
    });
  };

  const handleCancelBooking = () => {
    // This booking is part of a multi-category checkout with other still-active bookings —
    // ask which scope the customer means instead of silently cancelling only whichever one
    // they happened to be viewing (the reported bug: Electrician + Carpenter booked together,
    // cancelling from one's own detail page left the other one active with no indication).
    if (booking.groupSiblings?.length > 0) {
      setShowGroupCancelChoice(true);
      return;
    }
    openCancelConfirm(false);
  };

  const handleOnlinePayment = async () => {
    if (paying || onlineDisabled) return;

    try {
      setPaying(true);
      toast.loading('Creating payment order...');
      const orderResponse = await paymentService.createOrder(booking._id || booking.id, 'online');
      toast.dismiss();

      if (!orderResponse?.success || !orderResponse?.data?.orderId) {
        toast.error(orderResponse?.message || 'Failed to create payment order');
        setPaying(false);
        return;
      }

      const options = {
        key: orderResponse.data.key || import.meta.env.VITE_RAZORPAY_KEY_ID,
        amount: Math.round(orderResponse.data.amount * 100),
        currency: orderResponse.data.currency || 'INR',
        order_id: orderResponse.data.orderId,
        name: 'Doormeets',
        description: `Payment for ${booking.serviceName || 'service'}`,
        handler: async function (response) {
          toast.loading('Verifying payment...');
          const verifyResponse = await paymentService.verifyPayment({
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature
          });
          toast.dismiss();

          if (verifyResponse.success) {
            toast.success('Payment successful!');
            apiCache.invalidate(`user:booking:${id}`);
            loadBooking();
          } else {
            toast.error('Payment verification failed');
          }
          setPaying(false);
        },
        modal: {
          ondismiss: function () {
            setPaying(false);
          }
        },
        prefill: {
          name: 'User',
          contact: ''
        },
        theme: {
          color: themeColors.button
        }
      };

      const razorpay = new window.Razorpay(options);
      razorpay.open();
    } catch (error) {
      toast.dismiss();
      toast.error(error?.response?.data?.message || 'Failed to process payment');
      setPaying(false);
    }
  };

  const handlePayAtHome = async () => {
    try {
      toast.loading('Confirming request...');
      const response = await paymentService.confirmPayAtHome(booking._id || booking.id);
      toast.dismiss();

      if (response.success) {
        toast.success('Payment method selected!');
        setShowPaymentModal(false);
        apiCache.invalidate(`user:booking:${id}`);
        loadBooking();
      } else {
        toast.error(response.message || 'Failed to confirm booking');
      }
    } catch (error) {
      toast.dismiss();
      toast.error('Failed to process request');
    }
  };


  const handleRateSubmit = async (ratingData) => {
    try {
      const response = await bookingService.addReview(booking._id || booking.id, ratingData);
      if (response.success) {
        toast.success('Thank you for your feedback!');
        setShowRatingModal(false);
        // getById is stale-while-revalidate — without invalidating first, a still-fresh cache
        // entry (up to 15s old) makes loadBooking() hand back the pre-review booking, so the
        // "Write a Review" button kept showing until the cache happened to expire. The bookings
        // LIST (My Bookings) has its own separate SWR cache keyed 'user:bookings:...' — this
        // only ever invalidated the single-booking key, so going back to My Bookings right after
        // reviewing still showed the stale pre-review row (and its own "Write a review" link)
        // for up to 15-30s until that cache separately expired.
        apiCache.invalidate(`user:booking:${id}`);
        apiCache.invalidatePrefix('user:bookings:');
        loadBooking();
      } else {
        toast.error(response.message || 'Failed to submit review');
      }
    } catch (error) {
      if (error?.response?.data?.message === 'Booking already reviewed') {
        toast.success('Your feedback was already recorded!');
        setShowRatingModal(false);
        apiCache.invalidate(`user:booking:${id}`);
        apiCache.invalidatePrefix('user:bookings:');
        loadBooking();
      } else {
        toast.error('Failed to submit review');
      }
    }
  };


  const getAddressString = (address) => {
    if (typeof address === 'string') return address;
    if (address && typeof address === 'object') {
      return `${address.addressLine1 || ''}${address.addressLine2 ? `, ${address.addressLine2}` : ''}, ${address.city || ''}, ${address.state || ''} - ${address.pincode || ''}`;
    }
    return 'N/A';
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-light-bg pb-32">
        {/* Skeleton Header */}
        <header className="bg-card-bg/80 backdrop-blur-md sticky top-0 z-40 border-b border-border-color">
          <div className="px-4 py-3">
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-800 animate-pulse"></div>
              <div className="flex-1 space-y-2">
                <div className="h-5 w-32 bg-gray-200 dark:bg-gray-800 rounded animate-pulse"></div>
                <div className="h-3 w-24 bg-gray-200 dark:bg-gray-800 rounded animate-pulse"></div>
              </div>
            </div>
          </div>
        </header>
        {/* Skeleton Body */}
        <main className="max-w-xl mx-auto px-4 py-6 space-y-6">
          <div className="bg-card-bg rounded-3xl p-6 shadow-sm border border-border-color h-24 animate-pulse"></div>
          <div className="bg-card-bg rounded-3xl p-6 shadow-sm border border-border-color h-32 animate-pulse"></div>
          <div className="bg-card-bg rounded-3xl p-6 shadow-sm border border-border-color h-48 animate-pulse"></div>
          <div className="bg-card-bg rounded-3xl p-6 shadow-sm border border-border-color h-64 animate-pulse"></div>
        </main>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="min-h-screen flex items-center justify-center relative bg-white dark:bg-card-bg">
        <div className="text-center relative z-10 px-6 max-w-sm">
          <div className="w-16 h-16 bg-brand/10 border border-brand/20 rounded-2xl shadow-xs flex items-center justify-center mx-auto mb-4 text-brand">
            <FiSearch className="w-8 h-8" />
          </div>
          <h3 className="text-dark-text font-bold text-base mb-1">Booking Not Found</h3>
          <p className="text-secondary-text text-xs">
            This booking may have been completed, cancelled, or is no longer available.
          </p>
          <button
            onClick={() => navigate('/user/my-bookings', { replace: true })}
            className="mt-5 px-6 py-2.5 bg-brand hover:bg-brand-light text-white rounded-xl font-bold text-xs shadow-md active:scale-95 transition-all cursor-pointer"
          >
            Go to My Bookings
          </button>
        </div>
      </div>
    );
  }

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-IN', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  };

  // --- Payment Breakdown Calculations ---
  // Default values from booking (fallback)
  const isPlanBenefit = booking.paymentMethod === 'plan_benefit';
  const bill = booking.bill;

  // Base Logic (Services)
  // Use bill.originalServiceBase if available, else booking.basePrice
  const originalBase = bill ? (bill.originalServiceBase || 0) : (parseFloat(booking.basePrice) || 0);

  // Extra Services & Parts from vendor bill (if available)
  const allBillServices = bill?.services || [];
  const services = allBillServices.filter(s => !s.isOriginal);
  const originalServiceFromBill = allBillServices.find(s => s.isOriginal);
  const parts = bill?.parts || [];
  const customItems = bill?.customItems || [];

  let extraServiceBase = 0;
  let extraServiceGST = 0;
  services.forEach(s => {
    // s.price is already the LINE base (customer price × quantity, minus GST) — see
    // createOrUpdateBill in vendorBillController.js. Unlike parts below, it must NOT be
    // multiplied by quantity again here, or a 2+ quantity add-on's base doubles/triples.
    const base = parseFloat(s.price) || 0;
    const gst = parseFloat(s.gstAmount) || 0;
    extraServiceBase += base;
    extraServiceGST += gst;
  });

  let partsBase = 0;
  parts.forEach(p => {
    const qty = parseFloat(p.quantity) || 1;
    partsBase += ((parseFloat(p.price) || 0) * qty);
  });
  customItems.forEach(c => {
    const qty = parseFloat(c.quantity) || 1;
    partsBase += ((parseFloat(c.price) || 0) * qty);
  });

  // Use bill.originalGST if available — when no bill, use stored tax (GST already included in customer price)
  const originalGST = bill ? (bill.originalGST || 0) : (parseFloat(booking.tax) || 0);
  const totalGST = originalGST + extraServiceGST;

  // Instant Booking Markup
  const instantMarkup = parseFloat(booking.instantMarkupCharged) || 0;

  // Minimum Cart Charge — applied at checkout when the original item alone was below the
  // category's minimum cart amount (Category.minCartAmount). See vendorBillController.js.
  const minCartCharge = (booking.minCartApplied && parseFloat(booking.minCartServiceCharge) > 0)
    ? parseFloat(booking.minCartServiceCharge)
    : 0;

  // Promo/voucher/loyalty are platform-funded DISCOUNTS — they lower the actual price of the
  // booking, same fields vendorBillController.js sums when computing booking.finalAmount.
  // Wallet is NOT a discount — it's a payment source, exactly like paying online or in cash, just
  // pre-paid from the customer's own balance. Keeping it out of `discountsTotal` is what lets
  // Grand Total show the booking's real price, with wallet/online shown separately below as
  // "who paid how much of it" rather than folding both into one shrunk number.
  const promoDiscount = parseFloat(booking.promoDiscountAmount) || 0;
  const voucherDiscount = parseFloat(booking.voucherDiscountAmount) || 0;
  const loyaltyDiscount = parseFloat(booking.loyaltyDiscountAmount) || 0;
  const walletApplied = parseFloat(booking.walletAmountApplied) || 0;
  const discountsTotal = promoDiscount + voucherDiscount + loyaltyDiscount;
  // The booking only stores the promo's ₹ discount, never its %/discountType — derived here from
  // the same GST-inclusive service total the "Total Service" line above shows, since that's what
  // the discount was computed against. Only meaningful for a percentage-type promo; a flat-₹
  // promo's derived "%" here is just an equivalent ratio, not a real configured value, but flat
  // promos are a retired/legacy path (see PromoManagement) so this is the common case going forward.
  const promoServiceBase = originalBase + extraServiceBase + originalGST + extraServiceGST;
  const promoPercent = promoDiscount > 0 && promoServiceBase > 0
    ? Math.round((promoDiscount / promoServiceBase) * 1000) / 10
    : 0;

  // Final Total
  const hasBill = !!bill;
  // booking.finalAmount is the true payable/collected amount — bill.grandTotal is the GROSS
  // figure before promo/voucher/loyalty reductions (see vendorBillController.js's
  // `customerPayable` comment). Preferring the gross figure here made Grand Total ignore the
  // Promo Discount line shown just above it. Wallet is deliberately NOT subtracted here — Grand
  // Total is the booking's real price; how much of it came from wallet vs. online is shown as its
  // own line below, not baked into this number.
  const finalTotal = hasBill
    ? Math.max(0, (bill.grandTotal || 0) - discountsTotal)
    : (booking.finalAmount || booking.totalAmount || 0) + walletApplied;
  // What's left to pay via the selected payment method once wallet's share is taken out —
  // matches booking.finalAmount, the amount actually charged online/collected in cash.
  const amountAfterWallet = Math.max(0, finalTotal - walletApplied);
  // finalAmount stays permanently higher than totalAmount once an add-on is billed — that alone
  // can't signal "still owed", or this banner/button never goes away even after the add-on is
  // paid. status only reaches 'completed' once the vendor has actually collected the (add-on
  // inclusive) final amount — cash or online — so it's the reliable "already settled" signal.
  const isAddonPending = (booking.finalAmount || 0) > (booking.totalAmount || 0) && services.length > 0
    && !['completed', 'cancelled', 'rejected', 'no_vendors'].includes(booking.status?.toLowerCase());

  // Resolved once so the guard and the .toFixed() call below cannot drift apart.
  const partnerRating =
    booking.workerId?.rating || booking.assignedTo?.rating || booking.vendorId?.rating || 0;
  const partnerLevel = getPartnerLevelInfo(booking, levelConfig);

  // --------------------------------------

  return (
    <div className="min-h-screen pb-32 relative bg-light-bg text-dark-text font-['Inter']">
      {/* Clean Theme Background */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <div className="absolute inset-0"
          style={{
            background: 'var(--background)'
          }}
        />
      </div>

      <div className="relative z-10">
        {/* Modern Glassmorphism Header */}
        <header className="sticky top-0 z-40 backdrop-blur-xl bg-white/80 dark:bg-card-bg/80 border-b border-border-color w-full">
          <div className="max-w-xl mx-auto px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-3.5">
              <button
                onClick={() => {
                  navigate('/user/my-bookings');
                }}
                className="w-10 h-10 bg-white dark:bg-card-bg rounded-md flex items-center justify-center shadow-xs border border-border-color active:scale-95 transition-transform"
              >
                <FiArrowLeft className="w-5 h-5 text-dark-text" />
              </button>
              <div>
                <h1 className="text-lg md:text-xl font-bold text-dark-text tracking-tight">Booking Details</h1>
                <p className="text-[10px] md:text-xs text-secondary-text font-semibold uppercase tracking-widest mt-0.5">
                  {/* shortReference (e.g. "DM-8F42K") is the easy-to-read-aloud support reference
                      — bookingNumber is the long unique ID underneath, still shown as a fallback
                      for bookings created before shortReference existed. */}
                  ID: <span className="font-mono">{booking.bookingNumber || booking.shortReference || booking._id?.slice(-8).toUpperCase()}</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <NotificationBell />
            </div>
          </div>
        </header>

        <main className="max-w-xl mx-auto px-3 md:px-4 py-3 space-y-4">
          <div className="space-y-4">

            {booking.bookingKind === 'revisit' && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-3">
                <FiRefreshCw className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-amber-900">Free Service Revisit</p>
                  <p className="text-xs text-amber-800 mt-1">This visit is linked to booking #{booking.revisit?.originalBookingId ? String(booking.revisit.originalBookingId).slice(-8).toUpperCase() : '—'} and no customer payment is required.</p>
                  {(booking.revisit?.reason || booking.revisit?.description) && <p className="text-xs text-amber-800 mt-2">{booking.revisit.reason || booking.revisit.description}</p>}
                  {booking.revisit?.photos?.length > 0 && (
                    <div className="flex gap-2 mt-3 flex-wrap">
                      {booking.revisit.photos.map((url, index) => <img key={`${url}-${index}`} src={toAssetUrl(url)} alt={`Revisit request ${index + 1}`} className="w-16 h-16 rounded-lg object-cover border border-amber-200" />)}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Cancelled/Rejected status message */}
            {['cancelled', 'rejected', 'no_vendors'].includes(booking.status?.toLowerCase()) && (
              <div className="bg-red-50/90 rounded-md p-3.5 border border-red-200/80 space-y-2 text-red-800 shadow-xs">
                <div className="flex items-center gap-2 font-bold text-xs text-red-700">
                  <FiXCircle className="w-4 h-4 shrink-0 text-red-600" />
                  <span>This booking was {booking.status?.toLowerCase() === 'no_vendors' ? 'cancelled' : booking.status.toLowerCase()}{booking.cancelledBy ? ` by ${booking.cancelledBy}` : ''}.</span>
                </div>
                <div className="pl-6 text-xs text-red-700 font-medium leading-relaxed bg-white/80 rounded-md p-2.5 border border-red-100/90">
                  <span className="font-bold text-red-800 block mb-0.5">Cancellation Reason:</span>
                  <span>{booking.cancellationReason || booking.cancelReason || booking.cancellationDetails?.reason || booking.cancelNotes || booking.cancellation?.reason || booking.reason || 'No specific reason provided'}</span>
                </div>
              </div>
            )}

            {/* Visual Progress Stepper (No Card Box) */}
            {!['cancelled', 'rejected', 'no_vendors'].includes(booking.status?.toLowerCase()) && (
              <div className="py-2 px-1 overflow-hidden">
                <div className="relative flex items-center justify-between">
                  {/* Continuous Connecting Line */}
                  <div className="absolute top-[14px] left-[12%] right-[12%] h-[2px] bg-gray-200 dark:bg-gray-700 -translate-y-1/2 z-0">
                    <div
                      className="h-full bg-[#B33A35] transition-all duration-500"
                      style={{
                        width: ['work_done', 'completed'].includes(booking.status?.toLowerCase())
                          ? '100%'
                          : ['journey_started', 'visited', 'in_progress'].includes(booking.status?.toLowerCase())
                          ? '66%'
                          : ['accepted', 'confirmed', 'assigned'].includes(booking.status?.toLowerCase())
                          ? '33%'
                          : '0%'
                      }}
                    />
                  </div>

                  {[
                    { label: 'Booked', icon: <FiCheckCircle className="w-3.5 h-3.5" />, active: true },
                    { label: 'Assigned', icon: '2', active: ['accepted', 'confirmed', 'assigned', 'journey_started', 'visited', 'in_progress', 'work_done', 'completed'].includes(booking.status?.toLowerCase()) },
                    { label: 'Started', icon: '3', active: ['journey_started', 'visited', 'in_progress', 'work_done', 'completed'].includes(booking.status?.toLowerCase()) },
                    { label: 'Done', icon: '4', active: ['work_done', 'completed'].includes(booking.status?.toLowerCase()) },
                  ].map((step, idx) => (
                    <div key={idx} className="flex flex-col items-center gap-1.5 z-10">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold transition-all duration-300 ${
                        step.active ? 'bg-[#B33A35] text-white shadow-xs' : 'bg-white dark:bg-card-bg text-secondary-text border border-border-color'
                      }`}>
                        {step.icon}
                      </div>
                      <p className={`text-[9px] font-bold uppercase tracking-wider text-center transition-colors ${
                        step.active ? 'text-[#B33A35]' : 'text-secondary-text'
                      }`}>
                        {step.label}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <VisitSchedulePanel visitSummary={booking?.visitSummary} variant="user" />

            {/* Status Badge — Only shown when no professional is assigned yet */}
            {!(booking.workerId || booking.assignedTo || booking.vendorId) && !['cancelled', 'rejected', 'no_vendors'].includes(booking.status?.toLowerCase()) && (
              <div className="flex items-center justify-center">
                <div
                  style={getStatusStyle(booking.status)}
                  className="px-3 py-1 rounded-full flex items-center gap-1.5 shadow-xs border text-[10px] md:text-xs font-bold uppercase tracking-wider"
                >
                  {getStatusIcon(booking.status)}
                  <span>{getStatusLabel(booking.status)}</span>
                </div>
              </div>
            )}

            {/* Broadcast/Searching State Card */}
            {!booking.workerId && !booking.assignedTo && ['requested', 'searching', 'bidding', 'pending_admin'].includes(booking.status?.toLowerCase()) && (
              <div className="bg-card-bg rounded-md p-6 shadow-sm border border-border-color relative overflow-hidden group">
                <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/5 rounded-full -translate-y-16 translate-x-16 blur-3xl opacity-50 group-hover:opacity-80 transition-opacity"></div>
                <div className="relative z-10">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-12 h-12 rounded-md bg-amber-500/10 flex items-center justify-center border border-amber-500/20 shadow-sm">
                      <FiSearch className="w-6 h-6 text-amber-500 animate-pulse" />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-dark-text leading-tight">
                        Searching for a Partner
                      </h3>
                      <p className="text-[10px] font-bold text-amber-600 uppercase tracking-widest">
                        {booking.status?.toLowerCase() === 'bidding' ? 'Accepting Quotes' : 'Searching…'}
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-secondary-text mb-4 leading-relaxed font-medium">
                    {booking.status?.toLowerCase() === 'pending_admin'
                      ? "We are searching for a professional for your booking. You will be notified as soon as one is assigned."
                      : booking.status?.toLowerCase() === 'bidding'
                      ? "Partners are now submitting their best prices for your request. View the quotes below and pick the best one!"
                      : "We've sent your request to all verified experts in your area. You'll be notified automatically as soon as someone accepts."}
                  </p>
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2 text-xs text-secondary-text bg-light-bg rounded-md p-3 border border-border-color">
                      <span className="w-1.5 h-1.5 bg-amber-400 rounded-full animate-ping"></span>
                      <span>
                        {booking.status?.toLowerCase() === 'pending_admin'
                          ? "Searching for a partner…"
                          : "Searching for nearby partners…"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Bids List Section */}
            {booking.status?.toLowerCase() === 'bidding' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between px-2">
                  <h3 className="text-sm font-black uppercase tracking-widest text-gray-400">Quotes Received</h3>
                  <span className="bg-indigo-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full">LIVE</span>
                </div>
                <BidsList bookingId={id} onAccept={() => loadBooking()} />
              </div>
            )}

            {/* Service Partner Section */}
            {(booking.workerId || booking.assignedTo || booking.vendorId) && ['accepted', 'confirmed', 'assigned', 'journey_started', 'visited', 'in_progress', 'work_done', 'completed'].includes(booking.status?.toLowerCase()) && (
              <div className="flex flex-col items-center py-2 text-center">
                {/* Larger Circular Avatar without extra box */}
                <div className="relative mb-3">
                  <div className="w-28 h-28 md:w-32 md:h-32 rounded-full overflow-hidden bg-gray-100 dark:bg-gray-800 border-4 border-white dark:border-card-bg shadow-md flex items-center justify-center ring-1 ring-gray-200/60">
                    {(booking.workerId?.profileImage || booking.workerId?.profilePhoto || booking.assignedTo?.profileImage || booking.assignedTo?.profilePhoto || booking.vendorId?.profileImage || booking.vendorId?.profilePhoto) ? (
                      <>
                        <img
                          src={toAssetUrl(booking.workerId?.profileImage || booking.workerId?.profilePhoto || booking.assignedTo?.profileImage || booking.assignedTo?.profilePhoto || booking.vendorId?.profileImage || booking.vendorId?.profilePhoto)}
                          alt="Professional"
                          className="w-full h-full object-cover"
                          onError={(e) => { e.target.style.display = 'none'; e.target.parentElement.querySelector('.fallback-icon').style.display = 'block'; }}
                        />
                        <FiUser className="w-12 h-12 text-secondary-text m-auto fallback-icon hidden" />
                      </>
                    ) : (
                      <FiUser className="w-12 h-12 text-secondary-text" />
                    )}
                  </div>

                  {/* Badge at bottom right of avatar */}
                  {partnerLevel?.badgeImage ? (
                    <button
                      type="button"
                      onClick={() => setShowLevelModal(true)}
                      className="absolute bottom-0 right-0 w-7 h-7 md:w-8 md:h-8 rounded-full bg-white shadow-sm p-1 border border-white flex items-center justify-center cursor-pointer hover:scale-110 transition-transform"
                      title={`${partnerLevel.badge} (Click for details)`}
                    >
                      <img
                        src={partnerLevel.badgeImage}
                        alt={partnerLevel.badge}
                        className="w-full h-full object-contain"
                      />
                    </button>
                  ) : (
                    <div className="absolute bottom-0 right-0 w-7 h-7 md:w-8 md:h-8 rounded-full bg-white shadow-sm p-0.5 border border-white flex items-center justify-center">
                      <div className="w-full h-full rounded-full bg-indigo-600 text-white flex items-center justify-center">
                        <FiAward className="w-4 h-4" />
                      </div>
                    </div>
                  )}
                </div>

                {/* Name (Completed badge removed from here) */}
                <h2 className="font-bold text-dark-text text-lg md:text-xl mb-2 tracking-wider">
                  {booking.workerId?.name || booking.assignedTo?.name || booking.vendorId?.name || 'Service Partner'}
                </h2>

                {/* Star Rating and Call Action (Only call icon, CARE text removed) */}
                <div className="flex items-center justify-center gap-2.5">
                  {/* Rating Pill */}
                  <div className="inline-flex items-center gap-1.5 bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-1 rounded-full text-xs font-bold text-[#D97706] shadow-2xs">
                    <FiStar className="w-3.5 h-3.5 text-[#F59E0B] fill-[#F59E0B]" />
                    <span>{partnerRating > 0 ? partnerRating.toFixed(1) : '5.0'}</span>
                  </div>

                  {/* Call Icon Button (Only Icon, No CARE text) */}
                  {(() => {
                    const cleanPhone = (phoneStr) => {
                      if (!phoneStr) return '';
                      const firstNo = String(phoneStr).split(/[,/;\s]+/)[0].trim();
                      return firstNo.replace(/(?!^\+)[^\d]/g, '');
                    };
                    const vendorPhone = cleanPhone(booking.workerId?.phone || booking.assignedTo?.phone || booking.vendorId?.phone);
                    const carePhone = cleanPhone(supportInfo.phone || '+919999999999');
                    const targetPhone = carePhone || vendorPhone;

                    return (
                      <button
                        type="button"
                        onClick={async () => {
                          // Before the journey starts there is no masked call yet: keep the care-number call.
                          if (!['journey_started', 'visited', 'in_progress', 'work_done', 'completed'].includes(booking.status?.toLowerCase())) {
                            window.location.href = `tel:${targetPhone}`;
                            return;
                          }
                          try {
                            const result = await callBookingParty(booking._id || booking.id);
                            if (result.maskingEnabled) {
                              toast.success(result.message || 'Call initiated. Please answer the incoming IVR call.');
                            } else {
                              window.location.href = `tel:${targetPhone}`;
                            }
                          } catch (error) {
                            toast.error(error?.response?.data?.message || 'Call could not be initiated.');
                          }
                        }}
                        className="w-7 h-7 md:w-8 md:h-8 rounded-full bg-[#FFF7ED] border border-[#FFEDD5] flex items-center justify-center text-[#EA580C] shadow-2xs hover:bg-[#FFEDD5] transition-colors active:scale-95"
                        title="Call"
                      >
                        <FiPhone className="w-3.5 h-3.5 text-[#EA580C]" />
                      </button>
                    );
                  })()}
                </div>

                {/* Live tracking button if journey active */}
                {['journey_started', 'visited', 'in_progress'].includes(booking.status?.toLowerCase()) && (
                  <button
                    onClick={() => navigate(`/user/booking/${booking._id || booking.id}/track`)}
                    className="mt-3 inline-flex items-center gap-1.5 px-4 py-1.5 bg-indigo-50 text-indigo-600 border border-indigo-200 rounded-full text-xs font-bold hover:bg-indigo-100 transition-colors"
                  >
                    <span className="flex h-2 w-2 relative">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                    </span>
                    <span>Live Tracking Active • View Map</span>
                    <FiChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Instant booking arrival promise */}
                {booking.bookingType === 'instant' && booking.timeSlot?.end &&
                  !['visited', 'in_progress', 'work_done', 'completed'].includes(booking.status?.toLowerCase()) && (
                    <div className="mt-2.5 inline-flex items-center gap-1.5 bg-yellow-50 border border-yellow-100 rounded-full px-3 py-1 text-xs font-semibold text-yellow-700">
                      <span className="text-yellow-500 text-xs">⚡</span>
                      <span>Arrives within {booking.timeSlot.end}</span>
                    </div>
                )}
              </div>
            )}

            {/* Arrival OTP Card - Show during early stages until verified (Highly Compact & Non-Colorful) */}
            {(booking.arrivalOTP || booking.visitOtp) && !booking.adminNoOtp && ['confirmed', 'assigned', 'journey_started'].includes(booking.status?.toLowerCase()) && (
              <div className="relative overflow-hidden rounded-md border border-gray-100 bg-white p-4 mb-4 shadow-sm">
                <div className="flex flex-col items-center">
                  <div className="flex items-center gap-2.5 w-full mb-3">
                    <div className="w-9 h-9 rounded-md bg-teal-50 flex items-center justify-center border border-teal-100 shrink-0">
                      <FiMapPin className="w-5 h-5 text-teal-600" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-gray-800 tracking-tight">Verification OTP</h3>
                      <p className="text-[10px] text-gray-400 font-medium">Share when professional reaches</p>
                    </div>
                  </div>

                  {/* OTP Display */}
                  <div className="flex justify-center gap-2 mb-3">
                    {String(booking.arrivalOTP || booking.visitOtp).split('').map((digit, idx) => (
                      <div
                        key={idx}
                        className="w-10 h-12 bg-gray-50 rounded-md flex items-center justify-center border border-gray-200 shadow-xs"
                      >
                        <span className="text-xl font-extrabold text-teal-600">{digit}</span>
                      </div>
                    ))}
                  </div>

                  <div className="w-full bg-gray-50 rounded-lg py-2 px-3 border border-gray-100">
                    <div className="flex items-center justify-center gap-1.5 text-gray-500 text-xs">
                      <span className="w-1.5 h-1.5 bg-teal-500 rounded-full animate-pulse"></span>
                      <p className="font-semibold text-[10px]">Waiting for professional to reach your location</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Professional Arrived Notification - Only after OTP verified */}
            {booking?.status?.toLowerCase() === 'visited' && (
              <div className="relative overflow-hidden rounded-md border border-emerald-200 bg-emerald-50 active:scale-[0.98] transition-all">
                <div className="p-5 flex items-center gap-4">
                  <div className="w-12 h-12 rounded-md bg-emerald-100 flex items-center justify-center border border-emerald-200 shrink-0">
                    <FiCheckCircle className="w-6 h-6 text-emerald-600" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-emerald-800 tracking-tight">Professional Arrived</h3>
                    <p className="text-sm text-emerald-600 font-medium">Expert is at your location and starting the work.</p>
                  </div>
                </div>
              </div>
            )}

            {/* Waiting for Vendor to initiate Payment */}
            {!booking.customerConfirmationOTP && ['work_done'].includes(booking.status?.toLowerCase()) && !booking.cashCollected && (
              <div className="bg-card-bg rounded-md p-6 shadow-lg border border-border-color mb-6 flex items-center gap-4 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-24 h-24 bg-brand/5 rounded-full -translate-y-12 translate-x-12 blur-2xl"></div>
                <div className="w-12 h-12 rounded-md bg-brand/10 flex items-center justify-center shrink-0 border border-brand/20">
                  <FiLoader className="w-6 h-6 text-brand animate-spin" />
                </div>
                <div className="relative z-10">
                  <h3 className="font-bold text-dark-text">Finalizing Bill</h3>
                  <p className="text-sm text-secondary-text">Professional is finalizing payment details. Please wait a moment...</p>
                </div>
              </div>
            )}

            {/* Plan Covered Card - Show for plan_benefit bookings (before OTP is sent) */}
            {(booking.paymentStatus === 'plan_covered' || (booking.paymentMethod === 'plan_benefit' && booking.paymentStatus !== 'success')) &&
              ['visited', 'in_progress', 'work_done', 'completed'].includes(booking.status?.toLowerCase()) &&
              !booking.customerConfirmationOTP && (
                <div className="relative overflow-hidden rounded-md shadow-lg border border-emerald-100 mb-6">
                  <div className="absolute inset-0 bg-linear-to-br from-emerald-500 via-teal-600 to-green-700 opacity-95"></div>
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_20%,rgba(255,255,255,0.15)_0%,transparent_50%)]"></div>

                  <div className="relative z-10 p-6">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-12 h-12 rounded-md bg-white/20 backdrop-blur-sm flex items-center justify-center border border-white/30">
                        <FiCheckCircle className="w-6 h-6 text-white" />
                      </div>
                      <div>
                        <h3 className="text-xl font-bold text-white tracking-tight">
                          {booking.status?.toLowerCase() === 'work_done' ? 'Finalizing Bill' : 'Plan Benefit Active'}
                        </h3>
                        <p className="text-xs font-medium text-emerald-100">
                          {booking.status?.toLowerCase() === 'work_done' ? 'Partner preparing final bill' : 'Base service covered by your plan'}
                        </p>
                      </div>
                    </div>

                    <div className="bg-white/15 backdrop-blur-sm rounded-md p-4 border border-white/20">
                      <div className="flex items-center gap-3 mb-2">
                        <FiCheckCircle className="w-5 h-5 text-emerald-200" />
                        <span className="font-bold text-white">Base Service Covered</span>
                      </div>
                      <p className="text-sm text-emerald-100 leading-relaxed">
                        Your base service fee is covered by your membership plan. {booking.status?.toLowerCase() === 'work_done' ? 'The partner is preparing the final bill for any additional charges.' : 'You may only need to pay for extra parts or services.'}
                      </p>
                    </div>

                    {booking.status?.toLowerCase() === 'work_done' && (
                      <div className="mt-4 flex items-center justify-center gap-2 text-white/80">
                        <div className="w-2 h-2 bg-white rounded-full animate-pulse"></div>
                        <span className="text-xs font-medium">Waiting for partner to finalize...</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

            {/* Payment Card - Show when work is done AND bill is finalized (OTP exists), paid, if online payment is pending, or if an addon is pending */}
            {booking.bookingKind === 'revisit' && booking.customerConfirmationOTP && booking.status?.toLowerCase() === 'work_done' && (
              <section className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-center">
                <p className="text-xs font-bold text-emerald-800 uppercase tracking-wider">Revisit Completion OTP</p>
                <div className="flex justify-center gap-2 mt-3">
                  {String(booking.customerConfirmationOTP).split('').map((digit, index) => (
                    <span key={index} className="w-10 h-11 rounded-lg bg-white border border-emerald-200 flex items-center justify-center text-xl font-black text-emerald-800">{digit}</span>
                  ))}
                </div>
                <p className="text-[10px] text-emerald-700 mt-3">Share this code only after the revisit work is completed to your satisfaction. No payment is required.</p>
              </section>
            )}

            {booking.bookingKind !== 'revisit' && (((booking.paymentMethod === 'online' || booking.paymentMethod === 'Qr online') && booking.paymentStatus?.toLowerCase() === 'pending') || booking.customerConfirmationOTP || booking.paymentStatus === 'success' || isAddonPending) && !booking.cashCollected && !['cancelled', 'rejected', 'no_vendors'].includes(booking.status?.toLowerCase()) && (
              <div
                onClick={() => { if (booking.customerConfirmationOTP) setShowPaymentModal(true); }}
                className={`relative overflow-hidden rounded-md shadow-xs border p-3 ${booking.customerConfirmationOTP ? 'cursor-pointer' : ''}`}
                style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}
              >
                <div className="flex items-center gap-2.5 mb-2.5">
                  <div className={`w-8 h-8 rounded-md flex items-center justify-center border shrink-0 ${booking.paymentStatus === 'success'
                    ? 'bg-green-500/10 border-green-500/20 text-green-600'
                    : 'bg-teal-500/10 border-teal-500/20 text-teal-600'
                    }`}>
                    {booking.paymentStatus === 'success' ? (
                      <FiCheckCircle className="w-4 h-4" />
                    ) : (
                      <FaRupeeSign className="w-4 h-4" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-xs md:text-sm font-bold text-dark-text tracking-tight">
                      {booking.paymentStatus === 'success' ? 'Payment Received' : 'Online Payment'}
                    </h3>
                    <p className="text-[11px] text-secondary-text font-medium leading-tight">
                      {booking.paymentStatus === 'success' ? 'Transaction verified successfully' : 'Complete your online payment'}
                    </p>
                  </div>
                </div>

                {/* Action Button for Online Payment - Only show if not paid and booking is not completed */}
                {booking.paymentStatus !== 'success' && booking.status?.toLowerCase() !== 'completed' && (
                  <>
                    {!onlineDisabled && (<button
                      onClick={handleOnlinePayment}
                      className="w-full py-2 mb-2.5 bg-brand text-white rounded-md font-bold text-xs shadow-xs active:scale-95 transition-all hover:bg-brand-light flex items-center justify-center gap-2 group"
                    >
                      <FaRupeeSign className="w-3.5 h-3.5 group-hover:rotate-12 transition-transform" />
                      Pay Online Now
                      <FiChevronRight className="w-3.5 h-3.5" />
                    </button>)}

                    {booking.customerConfirmationOTP && !booking.adminNoOtp && booking.status?.toLowerCase() === 'work_done' && (
                      <div className="flex flex-col items-center mb-2.5">
                        <p className="text-[9px] font-bold text-secondary-text uppercase tracking-widest mb-1.5">Verification Code</p>
                        <div className="flex justify-center gap-1.5">
                          {String(booking.customerConfirmationOTP).split('').map((digit, idx) => (
                            <div
                              key={idx}
                              className="w-8 h-9 rounded-[4px] flex items-center justify-center border shadow-xs"
                              style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}
                            >
                              <span className="text-base font-bold text-dark-text">{digit}</span>
                            </div>
                          ))}
                        </div>
                        <p className="text-[8px] text-secondary-text mt-1.5 font-medium border px-2.5 py-0.5 rounded-[4px]" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                          Share this code with the professional ONLY after your satisfaction
                        </p>
                      </div>
                    )}
                  </>
                )}

                <div className="rounded-md p-2.5 border" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                  <div className="flex items-center gap-2 text-dark-text">
                    {booking.paymentStatus === 'success' ? (
                      <FiCheckCircle className="w-4 h-4 text-green-500 shrink-0" />
                    ) : (
                      <FiClock className="w-4 h-4 text-teal-500 shrink-0" />
                    )}
                    <div className="text-[11px] leading-tight">
                      {booking.paymentStatus === 'success'
                        ? (
                          booking.paymentMethod === 'plan_benefit'
                            ? <p className="font-semibold">Covered by your Membership Plan</p>
                            // paymentStatus flips to 'success' the moment payment clears — for an
                            // upfront/confirmation payment that's often long before the job itself
                            // is done, so this used to claim "Booking completed" while the booking
                            // was still sitting at 'confirmed'/'assigned'/etc. Only say the booking
                            // is complete when it actually is; otherwise this is just a payment
                            // receipt.
                            : booking.status?.toLowerCase() === 'completed'
                              ? <p className="font-semibold">Booking completed successfully. Thank you for choosing us!</p>
                              : <p className="font-semibold">Your payment has been received successfully.</p>
                        )
                        : <p className="font-semibold">Total Amount: <span className="text-xs font-bold text-brand ml-1">₹{(booking.finalAmount || booking.totalAmount || 0).toLocaleString('en-IN')}</span></p>
                      }
                      {booking.paymentStatus !== 'success' && <p className="text-[9px] text-secondary-text mt-0.5">Pay online above or prepare cash for the professional.</p>}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Location & Time Section */}
            <section className="space-y-3">
              {/* Dedicated Track Button - Only visible when journey started */}
              {['journey_started', 'visited', 'in_progress'].includes(booking.status?.toLowerCase()) && (
                <button
                  onClick={() => navigate(`/user/booking/${booking._id || booking.id}/track`)}
                  className="w-full py-2.5 bg-linear-to-r from-gray-900 to-gray-800 text-white rounded-md font-bold text-xs shadow-md active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  <div className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center">
                    <FiMapPin className="w-3.5 h-3.5 text-white" />
                  </div>
                  Track Service Agent
                </button>
              )}

              <div className="bg-card-bg rounded-md shadow-xs border border-border-color overflow-hidden">
                <div
                  onClick={() => setIsLocationExpanded(!isLocationExpanded)}
                  className="px-3.5 md:px-4 py-3 flex items-center justify-between cursor-pointer active:bg-gray-50/50 transition-colors"
                >
                  <h3 className="font-bold text-xs md:text-sm text-dark-text">Location & Schedule</h3>
                  {isLocationExpanded ? (
                    <FiChevronUp className="w-4 h-4 text-gray-400" />
                  ) : (
                    <FiChevronDown className="w-4 h-4 text-gray-400" />
                  )}
                </div>
                {isLocationExpanded && (
                  <div className="p-3.5 space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-md bg-teal-500/10 flex items-center justify-center shrink-0 border border-teal-500/20 text-teal-600">
                        <FiMapPin className="w-4 h-4 text-teal-500" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[10px] text-secondary-text font-bold uppercase tracking-wider mb-0.5">SERVICE ADDRESS</p>
                        <p className="text-xs font-medium text-dark-text leading-snug">{getAddressString(booking.address)}</p>
                      </div>
                    </div>
                    <div className="w-full h-px bg-divider"></div>
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-md bg-indigo-500/10 flex items-center justify-center shrink-0 border border-indigo-500/20 text-indigo-600">
                        <FiCalendar className="w-4 h-4 text-indigo-500" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[10px] text-secondary-text font-bold uppercase tracking-wider mb-0.5">SLOT</p>
                        <p className="text-xs font-semibold text-dark-text">{formatDate(booking.scheduledDate)}</p>
                        <p className="text-xs text-secondary-text">{booking.bookingType === 'instant' ? 'ASAP' : formatTimeWithAmPm(booking.scheduledTime || booking.timeSlot?.start || 'ASAP')}</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>



            {/* IMAGE_CONSULTANT final bill: its own section, so it stays visible after the consultation fee is paid
                (the Order Summary below is hidden once paymentStatus is success). */}
            {booking.consultantRecommendation?.submittedAt && (
              <section className="bg-card-bg rounded-md shadow-xs border border-border-color overflow-hidden">
                <div className="px-3.5 md:px-4 py-3 border-b border-border-color">
                  <h3 className="font-bold text-xs md:text-sm text-dark-text">Final Bill</h3>
                </div>
                <div className="p-3 md:p-4">
                    {/* 3a. IMAGE_CONSULTANT — products the consultant confirmed after the home visit.
                        The customer books only the consultation; this list appears once the consultant
                        has seen the home, and can then be ordered as it is. */}
                    {booking.consultantRecommendation?.submittedAt && booking.consultantRecommendation?.items?.length === 0 && (
                      <div className="pt-3 border-t border-dashed border-border-color">
                        <p className="text-xs font-semibold text-gray-700 bg-light-bg border border-border-color rounded-lg px-3 py-2">
                          No items booked - only the consultation visit was completed.
                        </p>
                      </div>
                    )}
                    {booking.consultantRecommendation?.items?.length > 0 && (() => {
                      const rec = booking.consultantRecommendation;
                      const orderStatus = rec.order?.status || 'none';
                      // Keep confirmation controls available when an online payment window was
                      // closed, so the customer can retry or switch to cash during the visit.
                      // "final_bill" bills (made from the Final Bill page) are shown as they are - nothing to
                      // confirm or pay here. Only older bills keep the confirm / pay flow.
                      const isFinalBill = rec.mode === 'final_bill';
                      const canOrder = !isFinalBill && ['none', 'awaiting_customer', 'awaiting_payment'].includes(orderStatus);
                      const statusLabel = {
                        awaiting_customer: 'Final bill ready - confirm or continue with consultation only',
                        awaiting_payment: 'Online payment pending',
                        cash_pending: 'Cash selected - pay your consultant during this visit',
                        paid: 'Paid online - products booked',
                        cash_collected: 'Cash paid - products booked',
                        declined: 'No items booked - consultation only',
                        cancelled: 'No items booked - consultation only'
                      }[orderStatus];
                      return (
                        <div className="pt-3 border-t border-dashed border-border-color space-y-2">
                          <p className="text-[10px] font-bold text-secondary-text uppercase tracking-widest">Final bill from your consultant</p>
                          <p className="text-xs text-secondary-text">
                            {canOrder
                              ? 'These are the items your consultant added after seeing your home. Confirm and pay online or in cash, or choose consultation only - you are not charged for items you skip.'
                              : (isFinalBill ? 'Items your consultant billed after seeing your home.' : 'Items confirmed with your consultant for this booking.')}
                          </p>
                          <div className="rounded-2xl border border-border-color divide-y divide-border-color overflow-hidden">
                            {rec.items.map((p, idx) => (
                              <div key={idx} className="flex items-center gap-3 p-3">
                                {p.image ? <img src={p.image} alt={p.name} className="w-[72px] h-[60px] rounded-xl object-cover border border-border-color shrink-0" /> : <div className="w-[72px] h-[60px] rounded-xl bg-light-bg border border-border-color shrink-0" />}
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-semibold text-dark-text truncate">{p.name}</p>
                                  {(p.masterTitle || p.productTitle) && (
                                    <p className="text-[10px] text-secondary-text truncate">{p.masterTitle}{p.masterTitle && p.productTitle ? ' › ' : ''}{p.productTitle}</p>
                                  )}
                                  <p className="text-[11px] text-secondary-text">Qty {p.quantity || 1} x ₹{Number(p.price || 0).toLocaleString('en-IN')}</p>
                                </div>
                                <span className="text-sm font-bold text-dark-text shrink-0">₹{(Number(p.price || 0) * (p.quantity || 1)).toLocaleString('en-IN')}</span>
                              </div>
                            ))}
                          </div>
                          {rec.note ? <p className="text-xs text-secondary-text italic">Consultant note: {rec.note}</p> : null}
                          <div className="flex justify-between items-center text-sm font-bold text-dark-text pt-1">
                            <span>Total</span>
                            <span>₹{Number(rec.itemsTotal || 0).toLocaleString('en-IN')}</span>
                          </div>
                          {statusLabel && (
                            <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">{statusLabel}</p>
                          )}
                          {canOrder && (
                            <>
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleOrderRecommendedProducts('online')}
                                  disabled={orderingProducts}
                                  className="py-3 rounded-xl bg-[#0F2444] text-white text-xs font-bold disabled:opacity-60"
                                >
                                  Pay online
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOrderRecommendedProducts('cash')}
                                  disabled={orderingProducts}
                                  className="py-3 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-60"
                                >
                                  Pay cash now
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={handleDeclineRecommendedProducts}
                                disabled={orderingProducts}
                                className="w-full py-2.5 rounded-xl border border-border-color text-secondary-text text-xs font-bold disabled:opacity-60"
                              >
                                No products required - consultation only
                              </button>
                              <p className="text-[11px] text-secondary-text text-center">Payment is completed during the current consultant visit.</p>
                            </>
                          )}
                        </div>
                      );
                    })()}

                </div>
              </section>
            )}

            {/* Painting quotation from the partner */}
            {paintingConsult?.status === 'QUOTE_GENERATED' && (
              <QuoteApproval consultation={paintingConsult} onActionComplete={() => { loadPaintingConsult(); loadBooking(true); }} />
            )}
            {paintingConsult?.status === 'QUOTE_ACCEPTED' && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-700">
                {['SUBMITTED_TO_ADMIN', 'UNDER_REVIEW'].includes(paintingConsult.quotationId?.status)
                  ? `You confirmed your final bill${paintingConsult.quotationId?.summary?.grandTotal ? ` of ₹${paintingConsult.quotationId.summary.grandTotal}` : ''}. It has been sent to our team for approval.`
                  : `You accepted the painting quotation${paintingConsult.quotationId?.summary?.grandTotal ? ` of ₹${paintingConsult.quotationId.summary.grandTotal}` : ''}.`}
              </div>
            )}
            {paintingJob && <PaintingJobCard job={paintingJob} onChanged={loadPaintingConsult} />}
            {paintingConsult?.status === 'QUOTE_ACCEPTED' && <QuotationDetails consultation={paintingConsult} />}
            {isPaintingBooking && paintingConsult?.quotationId && ['SUBMITTED_TO_ADMIN', 'UNDER_REVIEW'].includes(paintingConsult.quotationId.status) && !paintingConsult.quotationId.customerConfirmedAt && (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-800">
                Your painter has made the quotation. It is being checked by our team and will appear here shortly.
              </div>
            )}

            {booking.paintingWorkPlan?.estimatedWorkDays && booking.paintingWorkPlan?.numberOfPainters && (
              <section className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-4">
                <div className="flex items-center gap-2 text-emerald-800">
                  <FiCheckCircle className="h-4 w-4" />
                  <h3 className="text-sm font-bold">Painting Work Plan</h3>
                </div>
                <p className="mt-1 text-xs text-emerald-700">Confirmed by DoorMeets for your painting work.</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div className="rounded-md border border-emerald-100 bg-white px-3 py-3">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-secondary-text">Estimated duration</span>
                    <strong className="mt-1 block text-sm text-dark-text">
                      {booking.paintingWorkPlan.estimatedWorkDays} {Number(booking.paintingWorkPlan.estimatedWorkDays) === 1 ? 'day' : 'days'}
                    </strong>
                  </div>
                  <div className="rounded-md border border-emerald-100 bg-white px-3 py-3">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-secondary-text">Team arriving</span>
                    <strong className="mt-1 block text-sm text-dark-text">
                      {booking.paintingWorkPlan.numberOfPainters} {Number(booking.paintingWorkPlan.numberOfPainters) === 1 ? 'painter' : 'painters'}
                    </strong>
                  </div>
                </div>
              </section>
            )}

            {/* Service Details (Order Summary Dropdown with dynamic Badges) - Only show if Payment Summary is NOT visible */}
            {!(['work_done', 'completed'].includes(booking.status?.toLowerCase()) || booking.paymentStatus === 'success' || booking.cashCollected) && (
              <section className="bg-card-bg rounded-md shadow-xs border border-border-color overflow-hidden">
                <div
                  onClick={() => setIsOrderSummaryExpanded(!isOrderSummaryExpanded)}
                  className="px-3.5 md:px-4 py-3 flex items-center justify-between cursor-pointer active:bg-gray-50/50 transition-colors"
                >
                  <h3 className="font-bold text-xs md:text-sm text-dark-text">Order Summary</h3>
                  <div className="flex items-center gap-2">
                    {booking.bookingType === 'instant' ? (
                      <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full flex items-center gap-0.5 shadow-xs">
                        ⚡ Instant
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full flex items-center gap-0.5 shadow-xs">
                        📅 Scheduled
                      </span>
                    )}
                    {isOrderSummaryExpanded ? (
                      <FiChevronUp className="w-4 h-4 text-gray-400" />
                    ) : (
                      <FiChevronDown className="w-4 h-4 text-gray-400" />
                    )}
                  </div>
                </div>

                {isOrderSummaryExpanded && (
                  <div className="p-3 md:p-5 space-y-2.5 md:space-y-4 animate-in fade-in duration-200">
                    {/* 1. Service Category */}
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-teal-500/10 flex items-center justify-center shrink-0 border border-teal-500/20 overflow-hidden">
                        {booking.categoryIcon ? (
                          <img src={booking.categoryIcon} alt="" className="w-6 h-6 object-contain" />
                        ) : (
                          <FiPackage className="w-5 h-5 text-teal-400" />
                        )}
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold text-secondary-text uppercase tracking-widest">Service Category</p>
                        <p className="text-sm font-semibold text-dark-text">
                          {/* booking.serviceCategory is always just one category (it also drives
                              vendor zone-dispatch matching, so it can't be widened) — for a
                              multi-category booking (e.g. Electrician + Plumber items in one
                              cart) it only ever named the first one. allServiceCategories has
                              the full, distinct list computed from bookedItems. */}
                          {realCats(booking).length > 1
                            ? realCats(booking).join(' + ')
                            : (booking.serviceCategory || booking.serviceName || 'Service')}
                        </p>
                      </div>
                    </div>

                    {/* 2. Brand */}
                    {(() => {
                      const brandName = booking.brandName || booking.bookedItems?.[0]?.brandName;
                      const brandIcon = booking.brandIcon || booking.bookedItems?.[0]?.brandIcon;
                      if (!brandName) return null;
                      return (
                        <div className="flex items-center gap-3 pt-3 border-t border-dashed border-border-color">
                          <div className="w-10 h-10 rounded-xl bg-divider flex items-center justify-center shrink-0 border border-border-color overflow-hidden">
                            {brandIcon ? (
                              <img src={brandIcon} alt={brandName} className="w-7 h-7 object-contain" />
                            ) : (
                              <span className="text-lg font-black text-secondary-text">{brandName.charAt(0)}</span>
                            )}
                          </div>
                          <div>
                            <p className="text-[10px] font-semibold text-secondary-text uppercase tracking-widest">Brand</p>
                            <p className="text-sm font-semibold text-dark-text">{brandName}</p>
                          </div>
                        </div>
                      );
                    })()}

                    {/* 3. Service Cards */}
                    {booking.bookedItems && booking.bookedItems.length > 0 && (
                      <div className="pt-3 border-t border-dashed border-border-color space-y-2">
                        <p className="text-[10px] font-bold text-secondary-text uppercase tracking-widest mb-2">Services Booked</p>
                        {booking.bookedItems.map((item, idx) => {
                          const itemVariants = Array.isArray(item.selectedVariants) ? item.selectedVariants : [];
                          return (
                            <div key={idx} className="flex justify-between items-start bg-light-bg rounded-xl p-3">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold text-teal-600 bg-teal-500/10 px-1.5 py-0.5 rounded border border-teal-500/20">×{item.quantity}</span>
                                  <span className="text-sm font-semibold text-dark-text truncate">{item.card?.title || 'Service'}</span>
                                </div>
                                {/* For a customized/variant selection (e.g. "Inverter Installation
                                    - Customized Items"), card.subtitle is just the parent
                                    service's generic description — it never mentions which
                                    specific option (e.g. "Double Battery") the customer actually
                                    picked. That's on selectedVariants, which this card never read. */}
                                {itemVariants.length > 0 ? (
                                  <div className="mt-1 ml-8 space-y-0.5">
                                    {itemVariants.map((v, vi) => (
                                      <div key={vi} className="flex items-center gap-1.5 text-xs text-secondary-text">
                                        <span className="w-1 h-1 rounded-full bg-teal-500 shrink-0" />
                                        <span className="truncate">{v.title || 'Selected option'}</span>
                                        {Number(v.quantity) > 1 && <span className="font-semibold shrink-0">×{v.quantity}</span>}
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  item.card?.subtitle && <p className="text-xs text-secondary-text mt-0.5 ml-8 line-clamp-1">{item.card.subtitle}</p>
                                )}
                                {getBookedDuration({ bookedItems: [item] }) && (
                                  <span className="inline-flex items-center gap-1 mt-1 ml-8 text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full">
                                    ⏱ {getBookedDuration({ bookedItems: [item] }).label} booked
                                  </span>
                                )}
                              </div>
                              <span className="text-sm font-bold text-dark-text ml-3 shrink-0">₹{((item.card?.price || 0) * (item.quantity || 1)).toLocaleString('en-IN')}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* 3b. IMAGE_CONSULTANT — what you picked from the catalog and any photos you
                        uploaded, shown back so it's clear what the vendor will see (see
                        ConsultantProductPicker.jsx where these are staged before checkout). */}
                    {((booking.selectedConsultantProducts && booking.selectedConsultantProducts.length > 0) ||
                      (booking.customerUploadedImages && booking.customerUploadedImages.length > 0)) && (
                      <div className="pt-3 border-t border-dashed border-border-color space-y-2">
                        <p className="text-[10px] font-bold text-secondary-text uppercase tracking-widest mb-2">Your Selections</p>
                        {booking.selectedConsultantProducts && booking.selectedConsultantProducts.length > 0 && (
                          <div className="space-y-1.5">
                            {booking.selectedConsultantProducts.map((p, idx) => (
                              <div key={idx} className="flex items-center gap-2 bg-light-bg rounded-xl p-2.5">
                                {p.image ? (
                                  <img src={p.image} alt="" className="w-8 h-8 rounded-lg object-cover border border-border-color shrink-0" />
                                ) : null}
                                <span className="text-sm font-semibold text-dark-text truncate flex-1">{p.name}</span>
                                {p.price > 0 && <span className="text-sm font-bold text-dark-text shrink-0">₹{p.price.toLocaleString('en-IN')}</span>}
                              </div>
                            ))}
                          </div>
                        )}
                        {booking.customerUploadedImages && booking.customerUploadedImages.length > 0 && (
                          <div className="grid grid-cols-4 gap-2">
                            {booking.customerUploadedImages.map((url, idx) => (
                              <img
                                key={idx}
                                src={url}
                                alt="Your upload"
                                className="w-full aspect-square object-cover rounded-lg border border-border-color cursor-pointer hover:opacity-90"
                                onClick={() => window.open(url, '_blank')}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* 4. Detailed Pricing & Billing Info (Always show in dropdown) */}
                    <div className="pt-4 border-t border-dashed border-border-color space-y-2 text-xs">
                      <p className="text-[10px] font-bold text-secondary-text uppercase tracking-widest mb-2">Billing Breakdown</p>

                      {getBookedDuration(booking) && (
                        <div className="flex justify-between text-secondary-text">
                          <span>Booked duration</span>
                          <span className="font-semibold text-dark-text">{getBookedDuration(booking).label}</span>
                        </div>
                      )}

                      <div className="flex justify-between text-secondary-text">
                        <span>Base Amount</span>
                        <span className="font-semibold text-dark-text">₹{(booking.basePrice || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                      </div>

                      {/* Penalty the admin put on this account earlier, charged with this booking */}
                      {Number(booking.penalty) > 0 && (
                        <div className="flex justify-between text-red-600">
                          <span>Previous Penalty</span>
                          <span className="font-semibold">₹{Number(booking.penalty).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                        </div>
                      )}

                      {/* Instant Booking Fee Markup */}
                      {(booking.instantMarkupCharged || booking.instantMarkup || booking.instantBookingMarkup) > 0 && (
                        <div className="flex justify-between text-secondary-text">
                          <span>Instant Booking Fee</span>
                          <span className="font-semibold text-dark-text">₹{(booking.instantMarkupCharged || booking.instantMarkup || booking.instantBookingMarkup || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                        </div>
                      )}

                      {booking.paymentMethod === 'plan_benefit' ? (
                        <div className="flex justify-between text-secondary-text">
                          <span>Visiting Charges</span>
                          <span className="text-emerald-500 font-bold text-[10px] bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">FREE</span>
                        </div>
                      ) : (() => {
                        const baseAmt = Number(booking.basePrice || 0);
                        const instantFee = Number(booking.instantMarkupCharged || booking.instantMarkup || booking.instantBookingMarkup || 0);
                        const taxAmt = Number(booking.tax || ((booking.cgst || 0) + (booking.sgst || 0)) || 0);
                        const discountAmt = Number(booking.discount || 0);
                        const grandTotal = Number(booking.finalAmount || 0);

                        // Direct database key or mathematically derived remainder
                        const directValue = Number(booking.visitingCharges || booking.visitationFee || booking.visitingFee || booking.visitationCharges || 0);
                        const derivedValue = grandTotal - (baseAmt + instantFee + taxAmt - discountAmt);

                        if (directValue > 0) {
                          return (
                            <div className="flex justify-between text-secondary-text">
                              <span>Visiting Charges</span>
                              <span className="font-semibold text-dark-text">₹{directValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                            </div>
                          );
                        } else if (derivedValue > 0.01) {
                          return (
                            <div className="flex justify-between text-secondary-text">
                              <span>Additional Charges</span>
                              <span className="font-semibold text-dark-text">₹{derivedValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                            </div>
                          );
                        }
                        return null;
                      })()}

                      {booking.discount > 0 && (
                        <div className="flex justify-between text-emerald-600 font-medium">
                          <span>Discount Coupon</span>
                          <span>-₹{(booking.discount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                        </div>
                      )}

                      <div className="flex justify-between text-secondary-text pt-1 border-t border-gray-100">
                        <span>Payment Method</span>
                        <span className="font-bold text-dark-text uppercase text-[10px] tracking-wider">
                          {booking.paymentMethod === 'plan_benefit' ? 'Membership Benefit (Free)' : (booking.paymentMethod || 'Online')}
                        </span>
                      </div>

                      <div className="flex justify-between text-dark-text pt-2.5 mt-1 border-t-2 border-border-color text-sm">
                        <span className="font-bold">Grand Total</span>
                        <span className="font-black text-brand text-base">₹{(booking.finalAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* MINUTE_BASED: live service timer + extra time so far (read-only for the customer) */}
            {booking.minuteTimer?.startedAt && (
              <MinuteTimerCard booking={booking} readOnly audience="customer" />
            )}

            {/* Payment Summary - Only show if payment is completed/collected, if a payment request is active (Work Done), or if a bill exists (e.g. addons added) */}
            {booking.bookingKind !== 'revisit' && (hasBill || ['work_done', 'completed'].includes(booking.status?.toLowerCase()) || booking.paymentStatus === 'success' || booking.cashCollected) && (
              <section className="bg-card-bg rounded-md shadow-xs border border-border-color overflow-hidden">
                <div
                  onClick={() => setIsPaymentSummaryExpanded(!isPaymentSummaryExpanded)}
                  className="px-3.5 md:px-4 py-3 flex items-center justify-between cursor-pointer active:bg-gray-50/50 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <div className={`w-8 h-8 rounded-md flex items-center justify-center shrink-0 border ${
                      booking.paymentMethod === 'plan_benefit' 
                        ? 'bg-amber-500/10 text-amber-500 border-amber-500/20' 
                        : 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
                    }`}>
                      {booking.paymentMethod === 'plan_benefit' ? (
                        <FiAward className="w-4 h-4" />
                      ) : (
                        <FaRupeeSign className="w-3.5 h-3.5" />
                      )}
                    </div>
                    <h3 className="font-bold text-xs md:text-sm text-dark-text">
                      {booking.paymentMethod === 'plan_benefit' ? 'Membership Benefit' : 'Payment Summary'}
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {['completed'].includes(booking.status?.toLowerCase()) && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] md:text-[11px] font-bold bg-[#EBFBF0] text-[#16A34A] border border-[#BBF7D0]">
                        <FiCheckCircle className="w-3.5 h-3.5 text-[#16A34A]" />
                        <span>Booking Completed</span>
                      </span>
                    )}
                    {isPaymentSummaryExpanded ? (
                      <FiChevronUp className="w-4 h-4 text-gray-400" />
                    ) : (
                      <FiChevronDown className="w-4 h-4 text-gray-400" />
                    )}
                  </div>
                </div>
                {isPaymentSummaryExpanded && (
                  <>
                    <div className="p-3.5 md:p-5">

                      <div className="space-y-2.5 md:space-y-3 text-xs md:text-sm">
                        {hasBill ? (
                          // NEW DETAILED BREAKDOWN
                          <div className="space-y-2.5 md:space-y-4">
                            {/* Services Section */}
                            <div>
                              <h4 className="flex items-center gap-1.5 text-[10px] md:text-xs font-bold text-secondary-text uppercase tracking-wider mb-2">
                                <FiCheckCircle className="w-3.5 h-3.5" /> SERVICES
                              </h4>
                              <div className="space-y-1.5 md:space-y-2 pl-1">
                                {/* The original service's own base+GST split (e.g. ₹123 + ₹27)
                                    is intentionally not itemised here — only the combined,
                                    GST-inclusive "Total Service" figure is shown to the customer,
                                    same as the tax line is never broken out separately. */}
                                {isPlanBenefit && (
                                  <div className="flex justify-between items-center text-secondary-text">
                                    <span>{originalServiceFromBill?.name || booking.serviceName || 'Service'}</span>
                                    <div className="flex items-center gap-2">
                                      <span className="line-through text-secondary-text opacity-50 text-xs">₹{originalBase.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                      <span className="text-emerald-500 font-bold text-[10px] bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">FREE</span>
                                    </div>
                                  </div>
                                )}

                                {/* Extra Services */}
                                {services.map((s, i) => (
                                  <div key={i} className="flex justify-between items-center text-secondary-text">
                                    <span>{s.name} <span className="text-secondary-text opacity-50 text-xs">x{s.quantity}</span></span>
                                    <span className="font-mono text-xs text-dark-text">₹{(parseFloat(s.total) || ((parseFloat(s.price) || 0) * (parseFloat(s.quantity) || 1))).toFixed(2)}</span>
                                  </div>
                                ))}

                                {/* Service Subtotal */}
                                <div className="flex justify-between font-bold text-dark-text pt-1 text-xs md:text-sm">
                                  <span>Total Service</span>
                                  <span>₹{(originalBase + extraServiceBase + originalGST + extraServiceGST).toFixed(2)}</span>
                                </div>

                                {/* Each discount comes off the service amount (e.g. 10% of the
                                    service, not of the instant fee), so it sits directly under
                                    "Total Service" — before any separate fee is added on. Shown
                                    as its own line per source (promo/voucher/loyalty) rather than
                                    one combined figure, so it's clear WHICH discount saved how
                                    much — wallet is a payment source, not a discount, so it is
                                    never mixed in here (see the Payment Method section below). */}
                                {promoDiscount > 0 && (
                                  <div className="flex justify-between items-center text-green-600 pt-1.5 mt-1.5">
                                    <span className="text-xs">
                                      {booking.promoCode
                                        ? `Promo Discount (${booking.promoCode}${promoPercent > 0 ? ` · ${promoPercent}%` : ''})`
                                        : 'Promo Discount'}
                                    </span>
                                    <span className="font-bold">-₹{promoDiscount.toFixed(2)}</span>
                                  </div>
                                )}
                                {voucherDiscount > 0 && (
                                  <div className="flex justify-between items-center text-green-600 pt-1.5 mt-1.5">
                                    <span className="text-xs">Gift Voucher</span>
                                    <span className="font-bold">-₹{voucherDiscount.toFixed(2)}</span>
                                  </div>
                                )}
                                {loyaltyDiscount > 0 && (
                                  <div className="flex justify-between items-center text-green-600 pt-1.5 mt-1.5">
                                    <span className="text-xs">
                                      Loyalty Points Redeemed{booking.loyaltyPointsRedeemed > 0 ? ` (${booking.loyaltyPointsRedeemed} pts)` : ''}
                                    </span>
                                    <span className="font-bold">-₹{loyaltyDiscount.toFixed(2)}</span>
                                  </div>
                                )}

                                {instantMarkup > 0 && (
                                  <div className="flex justify-between items-center text-secondary-text pt-1.5 mt-1.5 border-t border-dashed border-border-color">
                                    <span className="flex items-center gap-1 text-xs">⚡ Instant Booking Fee</span>
                                    <span className="font-bold text-dark-text">₹{instantMarkup.toFixed(2)}</span>
                                  </div>
                                )}

                                {minCartCharge > 0 && (
                                  <div className="flex justify-between items-center text-secondary-text pt-1.5 mt-1.5 border-t border-dashed border-border-color">
                                    <span className="text-xs">Minimum Cart Charge</span>
                                    <span className="font-bold text-dark-text">₹{minCartCharge.toFixed(2)}</span>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Parts Section */}
                            {(parts.length > 0 || customItems.length > 0) && (
                              <div>
                                <h4 className="flex items-center gap-1.5 text-[10px] md:text-xs font-bold text-secondary-text uppercase tracking-wide mb-1.5 md:mb-2 mt-3 md:mt-4">
                                  <FiPackage className="w-3.5 h-3.5 text-orange-500" /> Parts & Material
                                </h4>
                                <div className="space-y-1.5 md:space-y-2 pl-1">
                                  {parts.map((p, i) => (
                                    <div key={`p-${i}`} className="flex justify-between items-center text-secondary-text">
                                      <span>{p.name} <span className="text-secondary-text opacity-50 text-xs">x{p.quantity}</span></span>
                                      <span className="font-mono text-xs text-dark-text">₹{(p.price * p.quantity).toFixed(2)}</span>
                                    </div>
                                  ))}
                                  {customItems.map((c, i) => (
                                    <div key={`c-${i}`} className="flex justify-between items-center text-secondary-text">
                                      <div>
                                        <span>{c.name} <span className="text-secondary-text opacity-50 text-xs">x{c.quantity}</span></span>
                                        {c.hsnCode && <span className="block text-[9px] text-secondary-text">HSN: {c.hsnCode}</span>}
                                      </div>
                                      <span className="font-mono text-xs text-dark-text">₹{(c.price * c.quantity).toFixed(2)}</span>
                                    </div>
                                  ))}

                                  {/* Parts Subtotal */}
                                  <div className="flex justify-between font-bold text-dark-text pt-1 text-xs md:text-sm">
                                    <span>Total Parts</span>
                                    <span>₹{partsBase.toFixed(2)}</span>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* Transport Charges */}
                            {bill?.transportCharges > 0 && (
                              <div className="mt-1.5 pt-1.5 border-t border-border-color">
                                <div className="flex justify-between text-xs font-bold text-secondary-text">
                                  <span className="flex items-center gap-2 uppercase tracking-wide">
                                    <FiPackage className="w-3.5 h-3.5 text-blue-400" /> Transport Charges
                                  </span>
                                  <span className="font-mono">₹{(bill.transportCharges).toFixed(2)}</span>
                                </div>
                              </div>
                            )}

                            <div className="pt-2.5 md:pt-4 mt-1.5 md:mt-2 border-t-2 border-border-color flex justify-between items-center">
                              <span className="font-bold text-dark-text text-sm md:text-lg">Grand Total</span>
                              <span className="font-black text-brand text-base md:text-2xl">
                                ₹{finalTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>

                            {/* How the Grand Total above was actually paid — wallet and the
                                selected payment method (online/cash) each shown as their own
                                line, never combined, so it's clear how much came from where. */}
                            {walletApplied > 0 && (
                              <div className="mt-2 space-y-1.5 border-t border-dashed border-border-color pt-2 text-xs font-semibold">
                                <div className="flex justify-between items-center text-purple-600">
                                  <span>Paid from Wallet</span>
                                  <span>-₹{walletApplied.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                </div>
                                {(booking.paymentMethod || booking.paymentStatus === 'success') && (
                                  <div className="flex justify-between items-center text-blue-500">
                                    <span className="uppercase tracking-wide">
                                      {booking.paymentMethod === 'cash collected' ? 'Paid in Cash' :
                                        booking.paymentMethod === 'plan_benefit' ? 'Plan Benefit' :
                                          'Paid Online'}
                                    </span>
                                    <span>₹{amountAfterWallet.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                  </div>
                                )}
                              </div>
                            )}

                            {walletApplied === 0 && (booking.paymentMethod || booking.paymentStatus === 'success') && (
                              <div className="mt-1.5 pt-1.5 border-t border-border-color">
                                <div className="flex justify-between text-xs font-bold text-secondary-text">
                                  <span className="flex items-center gap-2 uppercase tracking-wide">
                                    {booking.paymentMethod === 'cash collected' ? <FaRupeeSign className="text-emerald-500" /> : <MdQrCode className="text-blue-500" />}
                                    Payment Method
                                  </span>
                                  <span className={`${booking.paymentMethod === 'cash collected' ? 'text-emerald-500' : 'text-blue-500'} uppercase`}>
                                    {booking.paymentMethod === 'cash collected' ? 'Cash Collected' :
                                      booking.paymentMethod === 'Qr online' ? 'QR Online' :
                                        booking.paymentMethod === 'online' ? 'Online Paid' :
                                          booking.paymentMethod === 'plan_benefit' ? 'Plan Benefit' :
                                            booking.paymentMethod || 'Online'}
                                  </span>
                                </div>
                              </div>
                            )}

                            {booking.paymentMethod === 'pay_at_home' && booking.codAdvanceAmount > 0 && (
                              <div className="mt-2 space-y-1.5 border-t border-dashed border-border-color pt-2 text-xs font-semibold">
                                <div className="flex justify-between items-center text-green-600">
                                  <span>Paid COD Advance</span>
                                  <span>-₹{booking.codAdvanceAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                </div>
                                <div className="flex justify-between items-center text-[#B33A35] font-bold text-sm">
                                  <span>Amount Left (Pay at Home)</span>
                                  <span>₹{Math.max(0, amountAfterWallet - booking.codAdvanceAmount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          // OLD SIMPLE BREAKDOWN (Fallback)
                          <>
                            {/* Base Items */}
                            <div className="flex justify-between items-center text-secondary-text">
                              <span>Base Price</span>
                              {booking.paymentMethod === 'plan_benefit' ? (
                                <div className="flex items-center gap-2">
                                  <span className="line-through text-secondary-text opacity-50 text-xs">₹{(booking.basePrice || 0).toLocaleString('en-IN')}</span>
                                  <span className="text-emerald-500 font-bold text-xs bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">FREE ✓</span>
                                </div>
                              ) : (
                                <span className="font-medium text-dark-text">₹{(booking.basePrice || 0).toLocaleString('en-IN')}</span>
                              )}
                            </div>

                            {booking.paymentMethod !== 'plan_benefit' && booking.discount > 0 && (
                              <div className="flex justify-between text-sm">
                                <span className="text-green-500">Discount</span>
                                <span className="font-medium text-green-500">-₹{booking.discount.toLocaleString('en-IN')}</span>
                              </div>
                            )}

                            {instantMarkup > 0 && (
                              <div className="flex justify-between items-center text-secondary-text pt-2 mt-2 border-t border-dashed border-border-color">
                                <span className="flex items-center gap-1 text-xs">⚡ Instant Booking Fee</span>
                                <span className="font-bold text-dark-text">₹{instantMarkup.toLocaleString('en-IN')}</span>
                              </div>
                            )}

                            {/* Extra Charges Section */}
                            {booking.extraCharges && booking.extraCharges.length > 0 && (
                              <div className="mt-3 pt-3 border-t border-border-color">
                                <p className="text-xs font-bold text-secondary-text uppercase tracking-wide mb-2">Extra Charges</p>
                                <div className="bg-light-bg rounded-lg p-3 space-y-2 border border-border-color">
                                  {booking.extraCharges.map((item, idx) => (
                                    <div key={idx} className="flex justify-between text-secondary-text text-sm">
                                      <span className="flex items-center gap-2">
                                        <span className="text-xs font-bold bg-card-bg border border-border-color px-1.5 rounded text-secondary-text">x{item.quantity || 1}</span>
                                        <span>{item.name}</span>
                                      </span>
                                      <span className="font-medium">+₹{(item.total || item.price || 0).toLocaleString('en-IN')}</span>
                                    </div>
                                  ))}
                                  <div className="flex justify-between font-bold text-blue-500 pt-2 mt-2 border-t border-border-color">
                                    <span>Total Extras</span>
                                    <span>+₹{(booking.extraChargesTotal || 0).toLocaleString('en-IN')}</span>
                                  </div>
                                </div>
                              </div>
                            )}

                            {/* MINUTE_BASED: extra time still running is only known when the service ends */}
                            {booking.minuteTimer?.startedAt && !booking.minuteTimer?.endedAt && (
                              <div className="flex justify-between items-center text-red-500 pt-2 mt-2 border-t border-dashed border-border-color text-xs font-semibold">
                                <span>⏱ Extra time, if any</span>
                                <span>added when the service ends</span>
                              </div>
                            )}

                            <div className="pt-2.5 md:pt-4 mt-1.5 md:mt-2 border-t border-border-color flex justify-between items-center">
                              <span className="font-bold text-dark-text text-sm md:text-lg">Total Payable</span>
                              <span className="font-black text-dark-text text-base md:text-xl">
                                ₹{(booking.paymentMethod === 'plan_benefit'
                                  ? (booking.userPayableAmount || booking.extraChargesTotal || 0)
                                  : (booking.finalAmount || (booking.basePrice - booking.discount + (booking.extraChargesTotal || 0) + instantMarkup + (booking.minCartApplied ? (booking.minCartServiceCharge || 0) : 0)))
                                ).toLocaleString('en-IN')}
                              </span>
                            </div>
                            {booking.paymentMethod === 'pay_at_home' && booking.codAdvanceAmount > 0 && (
                              <div className="mt-2 space-y-1.5 border-t border-dashed border-border-color pt-2 text-xs font-semibold">
                                <div className="flex justify-between items-center text-green-600">
                                  <span>Paid COD Advance</span>
                                  <span>-₹{booking.codAdvanceAmount.toLocaleString('en-IN')}</span>
                                </div>
                                <div className="flex justify-between items-center text-[#B33A35] font-bold text-sm">
                                  <span>Amount Left (Pay at Home)</span>
                                  <span>₹{Math.max(0, (booking.finalAmount || (booking.basePrice - booking.discount + (booking.extraChargesTotal || 0) + (booking.minCartApplied ? (booking.minCartServiceCharge || 0) : 0))) - (booking.codAdvanceAmount || 0)).toLocaleString('en-IN')}</span>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Payment Status Footer */}
                    <div className="bg-light-bg px-3.5 md:px-5 py-2 md:py-3 border-t border-border-color flex justify-between items-center">
                      <span className="text-[10px] md:text-xs font-bold text-secondary-text uppercase tracking-wide">Payment Status</span>
                      <span className={`px-2 md:px-2.5 py-0.5 md:py-1 rounded-md text-[10px] md:text-xs font-bold capitalize ${['success', 'collected_by_vendor', 'paid'].includes(booking.paymentStatus?.toLowerCase()) ? 'bg-green-500/10 text-green-500 border border-green-500/20' :
                        booking.paymentStatus === 'pending' || booking.paymentStatus === 'plan_covered' ? 'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20' : 'bg-red-500/10 text-red-500 border border-red-500/20'
                        }`}>
                        {['success', 'collected_by_vendor', 'paid', 'paid_online'].includes(booking.paymentStatus?.toLowerCase()) ? 'Paid' :
                          booking.paymentStatus === 'plan_covered' ? 'Processing Bill' :
                            booking.paymentStatus?.replace(/_/g, ' ') || 'Pending'}
                      </span>
                    </div>
                    {['completed', 'work_done'].includes(booking.status?.toLowerCase()) && !isAddonPending && (
                      <div className="bg-card-bg px-3 md:px-5 pb-3 md:pb-5 pt-2 md:pt-3 flex justify-center">
                        <button
                          onClick={handleDownloadInvoice}
                          className="w-full py-2.5 md:py-3 rounded-md font-bold text-xs md:text-sm text-white bg-green-600 hover:bg-green-700 flex items-center justify-center gap-1.5 md:gap-2 shadow-xs active:scale-95 transition-transform"
                        >
                          <FiFileText className="w-4 h-4 md:w-5 md:h-5" />
                          Download Tax Invoice (PDF)
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {/* Action Card for Awaiting Payment */}
            {(booking.status === 'awaiting_payment' || isAddonPending) && (
              <div className="bg-card-bg rounded-md shadow-sm border border-border-color p-6 space-y-4">
                <div className="text-center mb-4">
                  <div className="w-16 h-16 bg-brand/10 rounded-full flex items-center justify-center mx-auto mb-3 border border-brand/20">
                    <FaRupeeSign className="w-8 h-8 text-brand" />
                  </div>
                  <h3 className="text-lg font-bold text-dark-text">
                    {isAddonPending ? 'Addon Payment Pending' : (['online', 'razorpay'].includes(booking.paymentMethod) ? 'Payment Required to Confirm' : 'Payment Required')}
                  </h3>
                  <p className="text-sm text-secondary-text">
                    {isAddonPending
                      ? `An addon of ₹${(booking.finalAmount - booking.totalAmount).toFixed(2)} has been added to your service. Please pay online below, or hand over the cash directly to the professional.`
                      : (['online', 'razorpay'].includes(booking.paymentMethod)
                        ? 'The professional has accepted your booking request. Please complete the online payment to confirm the slot and start the service.'
                        : 'The professional has completed the work. Please choose a payment method to verify and close your booking.')}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  {!onlineDisabled && (<button
                    onClick={handleOnlinePayment}
                    className="w-full py-3.5 rounded-md font-bold text-white flex items-center justify-center gap-2 shadow-lg active:scale-95 transition-transform bg-brand hover:bg-brand-light"
                  >
                    <FaRupeeSign className="w-5 h-5" />
                    {isAddonPending ? `Pay Addon ₹${(booking.finalAmount - booking.totalAmount).toFixed(2)} Online` : 'Pay Online (Razorpay/UPI)'}
                  </button>)}

                  {isAddonPending ? (
                    <button
                      onClick={() => {
                        toast.success("You selected Cash. Please hand over the extra amount to the professional.");
                      }}
                      className="w-full py-3.5 rounded-md font-bold text-secondary-text bg-light-bg border border-border-color flex items-center justify-center gap-2 active:scale-95 transition-transform hover:bg-card-bg"
                    >
                      <FiHome className="w-5 h-5" />
                      Pay Cash to Professional
                    </button>
                  ) : !['online', 'razorpay'].includes(booking.paymentMethod) && (
                    <button
                      onClick={handlePayAtHome}
                      className="w-full py-3.5 rounded-md font-bold text-secondary-text bg-light-bg border border-border-color flex items-center justify-center gap-2 active:scale-95 transition-transform hover:bg-card-bg"
                    >
                      <FiHome className="w-5 h-5" />
                      Pay at Home (After Service)
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="grid grid-cols-2 gap-2.5 md:gap-4">
              {/* Support */}
              <button
                onClick={() => {
                  const phone = getCleanSupportPhone(supportInfo.phone);
                  if (phone) {
                    const link = document.createElement('a');
                    link.href = `tel:${phone}`;
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                  } else {
                    toast.error('Support phone number not available');
                  }
                }}
                className="col-span-1 flex flex-col items-center justify-center gap-1 md:gap-2 p-2.5 md:p-4 bg-card-bg border border-border-color rounded-md hover:bg-light-bg transition-colors active:scale-95 text-dark-text shadow-xs"
              >
                <FiPhone className="w-4 h-4 md:w-5 md:h-5 text-secondary-text" />
                <span className="text-xs md:text-sm font-bold">Call Support</span>
              </button>
              <button
                onClick={() => {
                  const email = supportInfo.email || 'help@doormeets.com';
                  const link = document.createElement('a');
                  link.href = `mailto:${email}`;
                  document.body.appendChild(link);
                  link.click();
                  document.body.removeChild(link);
                }}
                className="col-span-1 flex flex-col items-center justify-center gap-1 md:gap-2 p-2.5 md:p-4 bg-card-bg border border-border-color rounded-md hover:bg-light-bg transition-colors active:scale-95 text-dark-text shadow-xs"
              >
                <FiMail className="w-4 h-4 md:w-5 md:h-5 text-secondary-text" />
                <span className="text-xs md:text-sm font-bold">Email Help</span>
              </button>

              {/* Cancel */}
              {!['cancelled', 'completed', 'work_done', 'no_vendors'].includes(booking.status?.toLowerCase()) && (
                <div className="col-span-2 space-y-2">
                  {booking.bookingType === 'scheduled' ? (
                    cancelCountdown > 0 ? (
                      <button
                        onClick={handleCancelBooking}
                        className="w-full py-2.5 md:py-3 rounded-md font-bold text-xs md:text-sm transition-colors text-red-500 bg-red-500/10 border border-red-500/20 hover:bg-red-500/20 active:scale-95"
                      >
                        Cancel Booking ({formatTime(cancelCountdown)})
                      </button>
                    ) : booking.hasBeenRescheduled ? (
                      null
                    ) : booking.rescheduleRequest?.status !== 'pending' ? (
                      <button
                        onClick={() => navigate(`/user/reschedule-booking/${booking._id || booking.id}`)}
                        className="w-full py-2.5 md:py-3 rounded-md font-bold text-xs md:text-sm transition-colors text-brand bg-brand/10 border border-brand/20 hover:bg-brand/20 active:scale-95"
                      >
                        Reschedule Booking
                      </button>
                    ) : (
                      <div className="w-full py-3 rounded-md font-bold text-sm text-center text-amber-600 bg-amber-50 border border-amber-100">
                        Reschedule Request Pending Approval
                      </div>
                    )
                  ) : (
                    cancelCountdown > 0 && (
                      <button
                        onClick={handleCancelBooking}
                        className="w-full py-2.5 md:py-3 rounded-md font-bold text-xs md:text-sm transition-colors text-red-500 bg-red-500/10 border border-red-500/20 hover:bg-red-500/20 active:scale-95"
                      >
                        Cancel Booking ({formatTime(cancelCountdown)})
                      </button>
                    )
                  )}
                </div>
              )}
            </div>

            {/* Rate & Review (Conditional) */}
            <ReviewCard
              booking={booking}
              onWriteReview={() => setShowRatingModal(true)}
            />

            <RevisitRequestCard
              booking={booking}
              onCreated={(revisitId) => navigate(`/user/booking/${revisitId}`)}
            />
          </div>

        </main>

        {/* Rating Modal */}
        <RatingModal
          isOpen={showRatingModal}
          onClose={() => {
            setShowRatingModal(false);
            localStorage.setItem(`rating_dismissed_${id}`, 'true');
          }}
          onSubmit={handleRateSubmit}
          bookingName={booking.serviceName || booking.serviceCategory || 'Service'}
          workerName={booking.workerId?.name || (booking.assignedTo?.name === 'You (Self)' ? 'Service Provider' : (booking.assignedTo?.name || 'Worker'))}
        />

  {/* Payment Verification Modal */ }
        <PaymentVerificationModal
          isOpen={showPaymentModal}
          onClose={() => setShowPaymentModal(false)}
          booking={booking}
          onPayOnline={handleOnlinePayment}
          onPayCash={handlePayAtHome}
        />

        <ConfirmDialog
          isOpen={confirmDialog.isOpen}
          onClose={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
          onConfirm={confirmDialog.onConfirm}
          title={confirmDialog.title}
          message={confirmDialog.message}
          type={confirmDialog.type}
        />

        {/* Group Cancel Choice — this order also has other still-active bookings (same
            bookingGroupId, one per category — see getBookingById's groupSiblings). */}
        {showGroupCancelChoice && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm px-4 pb-4 sm:pb-0">
            <div className="w-full sm:max-w-sm bg-white rounded-2xl shadow-2xl p-5">
              <h3 className="text-base font-bold text-gray-900">This order has more than one booking</h3>
              <p className="text-xs text-gray-500 mt-1.5 leading-relaxed">
                You booked <span className="font-semibold text-gray-700">{booking.serviceCategory || 'this service'}</span> together with{' '}
                <span className="font-semibold text-gray-700">
                  {(booking.groupSiblings || []).map((s) => s.serviceCategory).filter(Boolean).join(', ') || 'other categories'}
                </span>. What would you like to cancel?
              </p>
              <div className="mt-4 space-y-2">
                <button
                  onClick={() => { setShowGroupCancelChoice(false); openCancelConfirm(true); }}
                  className="w-full py-3 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold text-sm transition-colors"
                >
                  Cancel all {(booking.groupSiblings?.length || 0) + 1} bookings
                </button>
                <button
                  onClick={() => { setShowGroupCancelChoice(false); openCancelConfirm(false); }}
                  className="w-full py-3 rounded-xl bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 font-bold text-sm transition-colors"
                >
                  Only cancel {booking.serviceCategory || 'this booking'}
                </button>
                <button
                  onClick={() => setShowGroupCancelChoice(false)}
                  className="w-full py-2.5 text-gray-400 font-semibold text-xs"
                >
                  Keep both
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Partner Level Certification Modal */}
        {showLevelModal && partnerLevel && (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            onClick={() => setShowLevelModal(false)}
          >
            <div 
              className="bg-white rounded-2xl max-w-sm w-full p-6 text-center shadow-2xl relative border border-gray-100"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                onClick={() => setShowLevelModal(false)}
                className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center transition-colors cursor-pointer"
              >
                <FiX className="w-4 h-4" />
              </button>

              {partnerLevel.badgeImage ? (
                <div className="w-20 h-20 mx-auto mb-3.5 drop-shadow-md flex items-center justify-center">
                  <img
                    src={partnerLevel.badgeImage}
                    alt={partnerLevel.badge}
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div 
                  className="w-16 h-16 rounded-full mx-auto mb-3.5 flex items-center justify-center text-white shadow-md"
                  style={{ backgroundColor: partnerLevel.color }}
                >
                  <FiAward className="w-8 h-8" />
                </div>
              )}

              <div 
                className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider mb-1"
                style={{
                  backgroundColor: `${partnerLevel.color}15`,
                  color: partnerLevel.color
                }}
              >
                Verified Partner Tier
              </div>

              <h3 className="text-lg font-black text-gray-900 mb-0.5">
                {partnerLevel.badge}
              </h3>
              <p className="text-xs font-semibold text-gray-500 mb-3">
                DoorMeets Certified Partner
              </p>

              <div className="bg-gray-50 rounded-xl p-3 text-left border border-gray-100 mb-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-medium text-gray-700">
                  <FiCheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>Identity & Police background verified</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-gray-700">
                  <FiCheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>DoorMeets certified & skill assessed</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-medium text-gray-700">
                  <FiCheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>High customer rating & safety compliant</span>
                </div>
              </div>

              {partnerLevel.desc && (
                <p className="text-[11px] text-gray-400 italic mb-4">
                  "{partnerLevel.desc}"
                </p>
              )}

              <button
                onClick={() => setShowLevelModal(false)}
                className="w-full py-2.5 rounded-xl font-bold text-xs text-white shadow-md transition-all active:scale-98 cursor-pointer"
                style={{ backgroundColor: partnerLevel.color }}
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </div >
    </div >
  );
};

export default BookingDetails;

// --- Sub-components ---

const BidsList = ({ bookingId, onAccept }) => {
  const [bids, setBids] = useState([]);
  const [loading, setLoading] = useState(true);
  const [acceptingId, setAcceptingId] = useState(null);

  const loadBids = async () => {
    try {
      const { bookingService } = await import('../../../../services/bookingService');
      const response = await bookingService.getBids(bookingId);
      if (response.success) {
        setBids(response.bids || []);
      }
    } catch (error) {
      console.error('Failed to load bids:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBids();
    // Refresh every 10 seconds or use socket
    const interval = setInterval(loadBids, 10000);
    return () => clearInterval(interval);
  }, [bookingId]);

  const handleAccept = async (bidId) => {
    if (!window.confirm('Are you sure you want to accept this quote?')) return;

    setAcceptingId(bidId);
    try {
      const { bookingService } = await import('../../../../services/bookingService');
      const response = await bookingService.acceptBid(bidId);
      if (response.success) {
        toast.success('Quote accepted! Your booking is confirmed.');
        onAccept();
      }
    } catch (error) {
      toast.error('Failed to accept quote');
    } finally {
      setAcceptingId(null);
    }
  };

  if (loading) return <div className="text-center py-4 text-secondary-text font-bold text-xs animate-pulse">Fetching quotes...</div>;
  if (bids.length === 0) return (
    <div className="bg-card-bg rounded-3xl p-8 border border-border-color text-center">
      <FiLoader className="w-8 h-8 text-brand/35 mx-auto mb-3 animate-spin" />
      <p className="text-xs font-bold text-secondary-text uppercase tracking-widest">Waiting for partners to quote...</p>
    </div>
  );

  return (
    <div className="space-y-4">
      {bids.map(bid => (
        <div key={bid._id} className="bg-card-bg rounded-3xl p-5 shadow-sm border border-border-color flex items-center gap-4 transition-all">
          <div className="w-14 h-14 rounded-full overflow-hidden bg-light-bg border border-border-color shrink-0">
            {bid.vendorId?.profilePicture ? (
              <img src={bid.vendorId.profilePicture} alt={bid.vendorId.name} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-secondary-text">
                <FiUser className="w-6 h-6" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <h4 className="font-black text-dark-text truncate">{bid.vendorId?.businessName || bid.vendorId?.name}</h4>
              {bid.vendorId?.rating > 0 && (
                <div className="flex items-center gap-0.5 text-xs font-black text-yellow-500 bg-yellow-500/10 px-1.5 py-0.5 rounded-md border border-yellow-500/20">
                  <FiStar className="w-2.5 h-2.5 fill-current" />
                  <span>{bid.vendorId.rating}</span>
                </div>
              )}
            </div>
            {bid.note && <p className="text-[10px] text-secondary-text font-medium truncate mb-2">"{bid.note}"</p>}
            <div className="flex items-center gap-2">
              <span className="text-lg font-black text-brand">₹{bid.price}</span>
              <span className="text-[9px] text-secondary-text font-bold uppercase tracking-tighter">Total Price</span>
            </div>
          </div>

          <button
            onClick={() => handleAccept(bid._id)}
            disabled={acceptingId !== null}
            className={`px-4 py-2.5 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all active:scale-95 ${acceptingId === bid._id ? 'bg-divider text-secondary-text' : 'bg-brand text-white shadow-lg shadow-brand/10'
              }`}
          >
            {acceptingId === bid._id ? 'Wait...' : 'Accept'}
          </button>
        </div>
      ))}
    </div>
  );
};


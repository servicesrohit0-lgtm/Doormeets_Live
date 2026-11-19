import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { io } from 'socket.io-client';
import { FiArrowLeft, FiShoppingCart, FiTrash2, FiMinus, FiPlus, FiPhone, FiHome, FiClock, FiEdit2, FiCheckCircle, FiInfo, FiSliders, FiGift, FiPackage } from 'react-icons/fi';
import { MdStar, MdAccountBalanceWallet } from 'react-icons/md';
import { toast } from 'react-hot-toast';
import { themeColors } from '../../../../theme';
import AddressSelectionModal from './components/AddressSelectionModal';
import TimeSlotModal from './components/TimeSlotModal';
import CategoryBillBreakdownModal from './components/CategoryBillBreakdownModal';
import ClampedText from './components/ClampedText';
import CouponsListModal from './components/CouponsListModal';
import PaymentMethodModal from './components/PaymentMethodModal';
import VendorSearchModal from './components/VendorSearchModal';
import api from '../../../../services/api';
import { bookingService } from '../../../../services/bookingService';
import { paymentService } from '../../../../services/paymentService';
import { cartService } from '../../../../services/cartService';
import { configService } from '../../../../services/configService';
import { getPlans } from '../../services/planService';
import { userAuthService } from '../../../../services/authService';
import { zoneService } from '../../../../services/catalogService';
import { promoService } from '../../../../services/promoService';
import { voucherService } from '../../../../services/voucherService';
import { useCart } from '../../../../context/CartContext';
import { useSocket } from '../../../../context/SocketContext';
import useOnlinePaymentDisabled from '../../../../hooks/useOnlinePaymentDisabled';
import LiveBookingCard from '../../components/booking/LiveBookingCard';
import { generateDynamicSlots, filterSlotsByNotice } from '../../../../utils/timeSlotUtils';
import { isInstantBookingEnabledForZone } from '../../../../utils/instantBookingAvailability';
import { useCity } from '../../../../context/CityContext';

const toAssetUrl = (url) => {
  if (!url) return '';
  const clean = url.replace('/api/upload', '/upload');
  if (clean.startsWith('http')) return clean;
  const base = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '');
  return `${base}${clean.startsWith('/') ? '' : '/'}${clean}`;
};

/**
 * Narrow the cart to the one category being checked out.
 *
 * Must resolve each item's category the same way the cart page groups them
 * (`categoryTitle` first, then `category`) — matching on `category` alone silently dropped every
 * line whose two labels differ, leaving the customer at an empty checkout.
 */
const filterItemsByCategory = (items, category) => {
  if (!category) return items;
  const target = category.toLowerCase().trim();
  return items.filter((item) => {
    const label = (item.categoryTitle || item.category || 'Other').toLowerCase().trim();
    return label === target;
  });
};

const Checkout = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const category = location.state?.category || null;
  const plan = location.state?.plan || null;
  // Arriving from the cart's "Book All" carries no category, which is what puts this page into
  // group mode: the whole cart checks out at once and the server splits it into one booking per
  // category. Arriving with a category (or a plan) keeps the original single-booking flow intact.
  const isGroupMode = !category && !plan;
  const { fetchCart: fetchCartGlobal, clearCart: clearCartGlobal, removeCategoryItems: removeCategoryGlobal } = useCart();
  const { currentCity } = useCity();
  const socket = useSocket();

  const [cartItems, setCartItems] = useState([]);
  const [fetchError, setFetchError] = useState(false);
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [showTimeSlotModal, setShowTimeSlotModal] = useState(false);
  const [activeCategoryBreakdown, setActiveCategoryBreakdown] = useState(null); // the category summary object, or null when closed
  const [showCouponsModal, setShowCouponsModal] = useState(false);
  const [showPaymentMethodModal, setShowPaymentMethodModal] = useState(false);
  const [address, setAddress] = useState('');
  const [houseNumber, setHouseNumber] = useState('');
  const [addressDetails, setAddressDetails] = useState(null);
  const [razorpayLoaded, setRazorpayLoaded] = useState(false);
  const [userPhone, setUserPhone] = useState('');

  // Custom Contact State (for this booking only)
  const [contactDetails, setContactDetails] = useState({ name: '', phone: '' });
  const [showContactModal, setShowContactModal] = useState(false);
  const [cancellationPolicyConfig, setCancellationPolicyConfig] = useState(null);

  // Optional GST Number State
  const [userGstNumber, setUserGstNumber] = useState('');
  const [showGstField, setShowGstField] = useState(false);

  // New state for vendor search flow
  const [currentStep, setCurrentStep] = useState('details'); // 'details' | 'searching' | 'waiting' | 'accepted' | 'payment'
  const [acceptedVendor, setAcceptedVendor] = useState(null);
  // Shown inside the VendorSearchModal's FAILED state — a business-rule rejection (e.g. the
  // admin paused ordering in this zone) needs the customer to actually READ the reason, not just
  // catch a toast before the modal closes. Falls back to the modal's generic copy when unset.
  const [searchFailureMessage, setSearchFailureMessage] = useState('');
  const [bookingRequest, setBookingRequest] = useState(null);
  // Group mode only. `bookingRequest` stays the FIRST booking so the existing search modal keeps
  // working unchanged; these are every booking the checkout produced, tracked so the socket
  // handlers can resolve each one and the UI can report the ones still searching in the
  // background. `bookingGroupId` is what the single combined payment is raised against.
  const [groupBookings, setGroupBookings] = useState([]);
  const [bookingGroupId, setBookingGroupId] = useState(null);
  const [searchingVendors, setSearchingVendors] = useState(false);
  const [showVendorModal, setShowVendorModal] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('online'); // 'online' | 'pay_at_home'
  // Accounts that may not pay online (e.g. App Store review login) only get Pay At Home, with no online advance.
  const accountOnlineDisabled = useOnlinePaymentDisabled();
  const [bids, setBids] = useState([]); // Array to collect multiple vendor responses

  // Promo Code States
  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoError, setPromoError] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(null);
  // Server-reported slot availability for the selected date, keyed by slot start ("11:00").
  const [slotAvailability, setSlotAvailability] = useState({});
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [zoneSlotBlockDays, setZoneSlotBlockDays] = useState(0);
  const [zoneSlotNotice, setZoneSlotNotice] = useState({ message: '', reopensOn: '', reopensAt: '' });
  // True when nobody serves this service in this zone at all — a different time won't help,
  // so the UI says so instead of showing every slot as full.
  const [noVendorsInArea, setNoVendorsInArea] = useState(false);

  const [selectedTime, setSelectedTime] = useState(null);
  const [visitedFee, setVisitedFee] = useState(0);
  const [gstPercentage, setGstPercentage] = useState(18);
  // Global platform-commission % (Settings.commissionPercentage) — used only to estimate the
  // "Other Taxes" line in the per-category bill breakdown popup; no vendor is matched yet at
  // checkout time so this is always an estimate, never the real per-vendor commission.
  const [commissionPercentage, setCommissionPercentage] = useState(20);
  const [bookingType, setBookingType] = useState('scheduled'); // 'instant' | 'scheduled'

  // Dynamic Builder States
  const [dynamicFieldsConfig, setDynamicFieldsConfig] = useState([]);
  const [pricingRules, setPricingRules] = useState([]);
  const [serviceWorkflow, setServiceWorkflow] = useState(null);
  const [dynamicAnswers, setDynamicAnswers] = useState({});
  const [uploadingFiles, setUploadingFiles] = useState({});
  const [loyaltyPoints, setLoyaltyPoints] = useState(0);
  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(false);
  const [loyaltyRedemptionRate, setLoyaltyRedemptionRate] = useState(1);
  const [walletBalance, setWalletBalance] = useState(0);
  // Penalty the admin put on this account earlier: added to this booking's payable, not discountable.
  const [pendingPenalty, setPendingPenalty] = useState(0);
  const [useWallet, setUseWallet] = useState(false);
  const [walletInputVal, setWalletInputVal] = useState('');
  const [maxWalletUsagePercentage, setMaxWalletUsagePercentage] = useState(30);
  const [isInstantBookingEnabled, setIsInstantBookingEnabled] = useState(true);
  const [instantBookingConfig, setInstantBookingConfig] = useState(null);
  const [selectedZoneId, setSelectedZoneId] = useState('');
  // Zone-wise payment switches (Admin > Settings): COD off in a zone = online only; online off = pay at home only.
  const [zonePay, setZonePay] = useState({ cod: true, online: true });
  useEffect(() => {
    if (!selectedZoneId) { setZonePay({ cod: true, online: true }); return undefined; }
    let alive = true;
    api.get('/public/zones/payment-options', { params: { zoneId: selectedZoneId } })
      .then((r) => { if (alive) setZonePay({ cod: r.data?.codEnabled !== false, online: r.data?.onlinePaymentEnabled !== false }); })
      .catch(() => { if (alive) setZonePay({ cod: true, online: true }); });
    return () => { alive = false; };
  }, [selectedZoneId]);
  const onlineDisabled = accountOnlineDisabled || !zonePay.online;
  const [instantBookingMarkup, setInstantBookingMarkup] = useState(99);
  const [instantBookingWindowHours, setInstantBookingWindowHours] = useState(4);
  const [showArrivalTime, setShowArrivalTime] = useState(true);
  const [codAdvancePercentage, setCodAdvancePercentage] = useState(0);
  const [maxSearchTimeMinutes, setMaxSearchTimeMinutes] = useState(1); // From admin settings (1 min default)
  const [slotsStartTime, setSlotsStartTime] = useState('09:00 AM');
  const [slotsEndTime, setSlotsEndTime] = useState('09:00 PM');
  const [slotIntervalGap, setSlotIntervalGap] = useState(60);

  useEffect(() => {
    if (!instantBookingConfig) return;
    const effectiveZoneId = selectedZoneId || localStorage.getItem('user_zone_id') || '';
    const currentCityName = addressDetails?.city || currentCity?.name || localStorage.getItem('user_zone_name') || '';
    const enabled = isInstantBookingEnabledForZone(instantBookingConfig, effectiveZoneId, currentCityName);
    setIsInstantBookingEnabled(enabled);
    if (!enabled && effectiveZoneId) setBookingType('scheduled');
  }, [instantBookingConfig, selectedZoneId, addressDetails?.city, currentCity?.name]);

  useEffect(() => {
    const handleZoneChanged = (e) => {
      const newZone = e.detail;
      if (newZone?.id) {
        setSelectedZoneId(newZone.id);
      }
    };
    window.addEventListener('zoneChanged', handleZoneChanged);
    return () => window.removeEventListener('zoneChanged', handleZoneChanged);
  }, []);

  useEffect(() => {
    const lat = Number(addressDetails?.lat);
    const lng = Number(addressDetails?.lng);
    const currentCityName = addressDetails?.city || currentCity?.name || localStorage.getItem('user_zone_name') || '';
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      if (currentCityName) {
        zoneService.resolveByCity(currentCityName)
          .then((result) => {
            if (result?.success && result.zone?.id) {
              setSelectedZoneId(String(result.zone.id));
            }
          })
          .catch(() => {});
      }
      return undefined;
    }
    let alive = true;
    zoneService.resolveByCoordinates(lat, lng, currentCityName)
      .then((result) => {
        if (alive && result?.success && result.zone?.id) {
          setSelectedZoneId(String(result.zone.id));
        }
      })
      .catch(() => { /* the booking API resolves the address zone independently */ });
    return () => { alive = false; };
  }, [addressDetails?.lat, addressDetails?.lng, addressDetails?.city, currentCity?.name]);
  // Accepts an optional codeOverride so the "Coupons and Offers" list modal can apply a code
  // directly (tap-to-apply) without a round-trip through the promoCode input state first.
  const handleApplyPromo = async (codeOverride) => {
    const codeToApply = (codeOverride ?? promoCode).trim();
    if (!codeToApply) {
      setPromoError('Please enter a promo code');
      return;
    }

    setPromoLoading(true);
    setPromoError('');
    try {
      const firstItem = cartItems[0];
      const serviceId = typeof firstItem?.serviceId === 'object'
        ? firstItem.serviceId._id || firstItem.serviceId.id
        : firstItem?.serviceId || firstItem?._id;

      // Every service actually in the cart, not just the first line — a `service`-scoped promo
      // targeting the 2nd+ different service (e.g. the customer added "Ceiling Fan Repair" first
      // and the promo is for "Switchboard Repair") must still match. Same normalization as the
      // single-item case above, just run over every cart line.
      const serviceIds = cartItems
        .map((item) => (typeof item?.serviceId === 'object'
          ? item.serviceId._id || item.serviceId.id
          : item?.serviceId || item?._id))
        .filter(Boolean);

      const quantity = firstItem?.serviceCount || 1;

      // Which variant of which service each cart line holds — only used server-side to check a
      // promo that's limited to specific variants of a service.
      const buildLineVariants = (items) => items.flatMap((item) => {
        const sid = typeof item?.serviceId === 'object'
          ? item.serviceId._id || item.serviceId.id
          : item?.serviceId || item?._id;
        return (Array.isArray(item?.selectedVariants) ? item.selectedVariants : [])
          .filter((v) => v && v.variantId)
          .map((v) => ({ serviceId: String(sid), variantId: String(v.variantId) }));
      });
      const lineVariants = buildLineVariants(cartItems);

      // Multi-category checkout: one group per category, each with its OWN subtotal and service
      // ids — so a service/category-scoped promo is matched, and its discount computed, against
      // just that one category rather than the combined cart total (e.g. 15% off a ₹881
      // Electrician booking must never be computed as 15% of ₹881+₹178 just because a Carpenter
      // booking is also in this checkout). Single-category checkout (or a plan) never builds
      // this, so that request/response shape is completely unchanged.
      const categoryGroups = isGroupMode
        ? categorySummaries.map((group) => ({
            categoryTitle: group.categoryTitle,
            basePrice: group.subtotal,
            serviceIds: group.items
              .map((item) => (typeof item?.serviceId === 'object'
                ? item.serviceId._id || item.serviceId.id
                : item?.serviceId || item?._id))
              .filter(Boolean),
            lineVariants: buildLineVariants(group.items),
            quantity: group.items.reduce((sum, item) => sum + (item.serviceCount || 1), 0)
          }))
        : undefined;

      // 1. Try standard Promo Code validation
      try {
        const response = await promoService.applyPromo(
          codeToApply.toUpperCase(),
          serviceId,
          itemTotal,
          quantity,
          { lat: addressDetails?.lat, lng: addressDetails?.lng },
          serviceIds,
          categoryGroups,
          lineVariants
        );

        if (response.success) {
          // `source: 'promo'` is what tells submit which field to send this code in — a real
          // promo code's discount is now always recomputed and enforced server-side, never
          // trusted from this client-side number (see promoCode handling on submit below).
          setAppliedPromo({ ...response.data, source: 'promo' });
          setPromoCode(codeToApply);
          toast.success(response.message || 'Promo code applied!');
          setPromoLoading(false);
          return;
        }
      } catch (promoErr) {
        // If it's a validation error (like service not matching), throw to display it
        if (promoErr.message && !promoErr.message.includes('Invalid or inactive')) {
          throw promoErr;
        }
      }

      // 2. Try Gift Voucher redemption if promo code was invalid/not found
      const response = await voucherService.redeemVoucher(
        codeToApply.toUpperCase(),
        serviceId,
        itemTotal,
        quantity
      );

      if (response.success) {
        if (response.data.type === 'wallet') {
          // Instantly credited wallet!
          toast.success(response.message || `₹${response.data.value} added to your wallet balance!`);
          setPromoCode('');
          setPromoError('');
        } else {
          // Discount voucher applied. Tagged 'voucher' (not 'promo') purely so submit sends the
          // code in `voucherCode` rather than `promoCode`. Like a promo, the amount shown here is
          // a preview — the server recomputes and enforces it when the booking is created.
          setAppliedPromo({
            code: response.data.code,
            discountType: response.data.discountType,
            discountValue: response.data.discountValue,
            discountAmount: response.data.discountAmount,
            source: 'voucher'
          });
          toast.success(response.message || 'Gift voucher applied!');
        }
      } else {
        setPromoError(response.message || 'Failed to apply voucher');
        toast.error(response.message || 'Failed to apply voucher');
      }
    } catch (error) {
      const msg = error.message || 'Invalid promo or gift voucher code';
      setPromoError(msg);
      toast.error(msg);
    } finally {
      setPromoLoading(false);
    }
  };

  const handleRemovePromo = () => {
    setAppliedPromo(null);
    setPromoCode('');
    setPromoError('');
    toast.success('Promo code removed');
  };

  // Check if Razorpay is loaded (defer to avoid blocking initial render)
  useEffect(() => {
    // Defer Razorpay check until after page load
    const checkRazorpay = () => {
      if (window.Razorpay) {
        setRazorpayLoaded(true);
      } else {
        // Retry after a short delay (non-blocking)
        setTimeout(checkRazorpay, 100);
      }
    };

    // Use requestIdleCallback if available, otherwise setTimeout
    if (window.requestIdleCallback) {
      window.requestIdleCallback(checkRazorpay, { timeout: 200 });
    } else {
      setTimeout(checkRazorpay, 100);
    }
  }, []);

  // Load user data and cart
  useEffect(() => {
    const loadUserData = () => {
      const storedUserData = localStorage.getItem('userData');
      if (storedUserData) {
        const userData = JSON.parse(storedUserData);
        if (userData.phone) {
          setUserPhone(userData.phone);
        }
        // Initialize contact details for editing
        setContactDetails({
          name: userData.name || '',
          phone: userData.phone || ''
        });
      }
    };
    loadUserData();

    // Refresh on focus to catch updates from profile page
    window.addEventListener('focus', loadUserData);
    return () => window.removeEventListener('focus', loadUserData);
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true);
        setFetchError(false);

        if (plan) {
          setCartItems([{
            id: plan.id,
            name: plan.name,
            price: plan.price,
            description: plan.description,
            isPlan: true,
            serviceCount: 1
          }]);

          // Still need config and address for plan checkout
          const response = await userAuthService.getCheckoutData();
          if (response.success) {
            setVisitedFee(0); // Plans usually have 0 visitor fee
            setGstPercentage(response.settings?.serviceGstPercentage || 18);
            setCommissionPercentage(response.settings?.commissionPercentage || 20);
            setLoyaltyPoints(response.user?.loyaltyPoints || 0);
            setWalletBalance(response.user?.wallet?.balance || 0);
            setPendingPenalty(Math.max(0, Number(response.user?.wallet?.penalty) || 0));
            setMaxWalletUsagePercentage(response.settings?.maxWalletUsagePercentage !== undefined ? response.settings.maxWalletUsagePercentage : 30);
            setLoyaltyRedemptionRate(response.settings?.loyaltyPointsRedemptionRate || 1);
            let myZone = null;
            try { myZone = localStorage.getItem('user_zone_id'); } catch { /* ignore */ }
            setInstantBookingConfig(response.settings || {});
            setSelectedZoneId(myZone || '');
            setInstantBookingMarkup(response.settings?.instantBookingMarkup ?? 99);
            setInstantBookingWindowHours(response.settings?.instantBookingWindowHours ?? 4);
            setShowArrivalTime(response.settings?.showArrivalTime ?? true);
            setCodAdvancePercentage(response.settings?.codAdvancePercentage || 0);
            // waveDuration is in seconds (e.g. 60 = 1 min); convert to minutes for frontend countdown
            setMaxSearchTimeMinutes(Math.max(1, Math.round((response.settings?.waveDuration || 60) / 60)));
            setSlotsStartTime(response.settings?.slotsStartTime || '09:00 AM');
            setSlotsEndTime(response.settings?.slotsEndTime || '09:00 PM');
            setSlotIntervalGap(response.settings?.slotIntervalGap || 60);

            // The location picked on Home (currentAddress) is what the customer is actively
            // telling us "book for here right now" — it must win over a saved profile address,
            // which is just whatever was on file from an earlier booking/signup and could be a
            // different city entirely. Checking it first is what keeps this screen in sync with
            // Home instead of silently reverting to a stale saved address underneath it.
            if (localStorage.getItem('currentAddress')) {
              const savedAddrStr = localStorage.getItem('currentAddress') || '';
              const savedLat = localStorage.getItem('user_lat');
              const savedLng = localStorage.getItem('user_lng');
              const pincodeMatch = savedAddrStr.match(/\b\d{6}\b/)?.[0] || '';
              const savedCity = localStorage.getItem('currentCity') || localStorage.getItem('user_zone_name') || currentCity?.name || '';
              setAddress(savedAddrStr);
              setAddressDetails({
                address: savedAddrStr,
                addressLine1: savedAddrStr,
                lat: savedLat ? parseFloat(savedLat) : null,
                lng: savedLng ? parseFloat(savedLng) : null,
                type: 'home',
                city: savedCity,
                state: '',
                pincode: pincodeMatch
              });
            } else if (response.user?.addresses?.length > 0) {
              const currentCityName = currentCity?.name || localStorage.getItem('user_zone_name') || '';
              const cityMatch = currentCityName
                ? response.user.addresses.find(a => a.city && new RegExp(currentCityName, 'i').test(a.city))
                : null;
              const defaultAddr = cityMatch || response.user.addresses.find(a => a.isDefault) || response.user.addresses[0];
              setAddress(defaultAddr.addressLine1);
              setHouseNumber(defaultAddr.addressLine2 || '');
              setAddressDetails({
                address: defaultAddr.addressLine1,
                lat: defaultAddr.lat,
                lng: defaultAddr.lng,
                type: defaultAddr.type,
                city: defaultAddr.city,
                state: defaultAddr.state,
                pincode: defaultAddr.pincode
              });
            }
          } else {
            setFetchError(true);
            toast.error(response.message || 'Failed to load checkout data');
          }
        } else {
          const response = await userAuthService.getCheckoutData();
          if (response.success) {
            // Set Config
            setVisitedFee(response.settings?.visitedCharges || 29);
            setGstPercentage(response.settings?.serviceGstPercentage || 18);
            setCommissionPercentage(response.settings?.commissionPercentage || 20);
            setLoyaltyPoints(response.user?.loyaltyPoints || 0);
            setWalletBalance(response.user?.wallet?.balance || 0);
            setPendingPenalty(Math.max(0, Number(response.user?.wallet?.penalty) || 0));
            setMaxWalletUsagePercentage(response.settings?.maxWalletUsagePercentage !== undefined ? response.settings.maxWalletUsagePercentage : 30);
            setLoyaltyRedemptionRate(response.settings?.loyaltyPointsRedemptionRate || 1);
            let myZone = null;
            try { myZone = localStorage.getItem('user_zone_id'); } catch { /* ignore */ }
            setInstantBookingConfig(response.settings || {});
            setSelectedZoneId(myZone || '');
            setInstantBookingMarkup(response.settings?.instantBookingMarkup ?? 99);
            setInstantBookingWindowHours(response.settings?.instantBookingWindowHours ?? 4);
            setShowArrivalTime(response.settings?.showArrivalTime ?? true);
            setCodAdvancePercentage(response.settings?.codAdvancePercentage || 0);
            // waveDuration is in seconds (e.g. 60 = 1 min); convert to minutes for frontend countdown
            setMaxSearchTimeMinutes(Math.max(1, Math.round((response.settings?.waveDuration || 60) / 60)));
            setSlotsStartTime(response.settings?.slotsStartTime || '09:00 AM');
            setSlotsEndTime(response.settings?.slotsEndTime || '09:00 PM');
            setSlotIntervalGap(response.settings?.slotIntervalGap || 60);

            // The location picked on Home (currentAddress) is what the customer is actively
            // telling us "book for here right now" — it must win over a saved profile address,
            // which is just whatever was on file from an earlier booking/signup and could be a
            // different city entirely. Checking it first is what keeps this screen in sync with
            // Home instead of silently reverting to a stale saved address underneath it.
            if (localStorage.getItem('currentAddress')) {
              const savedAddrStr = localStorage.getItem('currentAddress') || '';
              const savedLat = localStorage.getItem('user_lat');
              const savedLng = localStorage.getItem('user_lng');
              const pincodeMatch = savedAddrStr.match(/\b\d{6}\b/)?.[0] || '';
              const savedCity = localStorage.getItem('currentCity') || localStorage.getItem('user_zone_name') || currentCity?.name || '';
              setAddress(savedAddrStr);
              setAddressDetails({
                address: savedAddrStr,
                addressLine1: savedAddrStr,
                lat: savedLat ? parseFloat(savedLat) : null,
                lng: savedLng ? parseFloat(savedLng) : null,
                type: 'home',
                city: savedCity,
                state: '',
                pincode: pincodeMatch
              });
            } else if (response.user?.addresses?.length > 0) {
              const currentCityName = currentCity?.name || localStorage.getItem('user_zone_name') || '';
              const cityMatch = currentCityName
                ? response.user.addresses.find(a => a.city && new RegExp(currentCityName, 'i').test(a.city))
                : null;
              const defaultAddr = cityMatch || response.user.addresses.find(a => a.isDefault) || response.user.addresses[0];
              setAddress(defaultAddr.addressLine1);
              setHouseNumber(defaultAddr.addressLine2 || '');
              setAddressDetails({
                address: defaultAddr.addressLine1,
                lat: defaultAddr.lat,
                lng: defaultAddr.lng,
                type: defaultAddr.type,
                city: defaultAddr.city,
                state: defaultAddr.state,
                pincode: defaultAddr.pincode
              });
            }

            // Set Cart Items
            let items = filterItemsByCategory(response.cartItems || [], category);
            setCartItems(items);

            // Fetch dynamic fields if there are items
            if (items.length > 0) {
              const firstItem = items[0];
              const serviceId = (firstItem.serviceId && typeof firstItem.serviceId === 'object')
                ? (firstItem.serviceId._id || firstItem.serviceId.id)
                : (firstItem.serviceId || firstItem.id || firstItem._id);
              
              if (serviceId) {
                try {
                  const detailsRes = await api.get(`/public/services/${serviceId}/dynamic-details`);
                  if (detailsRes.data.success) {
                    setDynamicFieldsConfig((detailsRes.data.fields || []).filter(f => f.showToUser !== false));
                    setPricingRules(detailsRes.data.pricingRules || []);
                    setServiceWorkflow(detailsRes.data.workflow || null);

                    // Initialize dynamic field answers
                    const initialAnswers = {};
                    (detailsRes.data.fields || []).filter(f => f.showToUser !== false).forEach(f => {
                      const existingAnswer = firstItem.dynamicFields?.find(df => df.name === f.name);
                      initialAnswers[f.name] = existingAnswer ? existingAnswer.value : (f.defaultValue || '');
                    });
                    setDynamicAnswers(initialAnswers);
                  }
                } catch (detailsErr) {
                  console.error('Error fetching dynamic service details:', detailsErr);
                }
              }
            }
          } else {
            setFetchError(true);
            toast.error(response.message || 'Failed to load checkout data');
          }
        }

        // Fetch dynamic cancellation page / checkout note config
        try {
          const configRes = await configService.getSettings();
          if (configRes?.success && configRes?.settings?.cancellationPageConfig) {
            setCancellationPolicyConfig(configRes.settings.cancellationPageConfig);
          }
        } catch (cfgErr) {
          console.error('Error loading cancellation config in Checkout:', cfgErr);
        }
      } catch (error) {
        console.error('Failed to load checkout data', error);
        setFetchError(true);
        toast.error('Network error. Failed to load checkout data.');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [category, plan]);

  const loadCart = async () => {
    try {
      setLoading(true);
      const response = await cartService.getCart();
      if (response.success) {
        setCartItems(filterItemsByCategory(response.data || [], category));
      } else {
        setCartItems([]);
      }
    } catch (error) {
      setCartItems([]);
    } finally {
      setLoading(false);
    }
  };

  const cartCount = cartItems.length;

  const handleBack = () => {
    navigate(-1);
  };

  const handleQuantityChange = async (itemId, change) => {
    try {
      const item = cartItems.find(i => (i._id || i.id) === itemId);
      if (!item) return;

      const currentCount = item.serviceCount || 1;
      if (currentCount + change <= 0) {
        await handleRemoveItem(itemId);
        return;
      }

      const newCount = currentCount + change;
      const response = await cartService.updateItem(itemId, newCount);

      if (response.success) {
        // Refresh global cart badge
        fetchCartGlobal();

        // Reload cart and filter by category
        const cartResponse = await cartService.getCart();
        if (cartResponse.success) {
          setCartItems(filterItemsByCategory(cartResponse.data || [], category));
        }
      } else {
        toast.error(response.message || 'Failed to update quantity');
      }
    } catch (error) {
      toast.error('Failed to update quantity');
    }
  };

  const handleRemoveItem = async (itemId) => {
    try {
      const response = await cartService.removeItem(itemId);
      if (response.success) {
        toast.success('Item removed');
        // Refresh global cart badge
        fetchCartGlobal();
        loadCart();
      } else {
        toast.error(response.message || 'Failed to remove item');
      }
    } catch (error) {
      toast.error('Failed to remove item');
    }
  };



  const getAddressComponent = (type) => {
    return addressDetails?.components?.find(c => c.types.includes(type))?.long_name || '';
  };

  const handleProceed = async () => {
    if (pendingPenalty > 0) { toast.error(`Pay your pending penalty of ₹${pendingPenalty} first to book.`); return; }
    // Validation
    if (bookingType === 'instant') {
      if (!addressDetails) {
        setShowAddressModal(true);
        return;
      }
    } else {
      if (!addressDetails || !selectedDate || !selectedTime) {
        if (!addressDetails) setShowAddressModal(true);
        else if (!selectedDate || !selectedTime) setShowTimeSlotModal(true);
        return;
      }
    }

    // an unpaid booking from a payment that was closed / failed: pay for that one again, do not create another
    if (isAwaitingPayment(bookingRequest)) {
      await handleUpfrontPayment(bookingRequest, bookingGroupId, 'online');
      return;
    }

    try {
      setShowVendorModal(false); // no search popup: the booking page shows the searching text
      setCurrentStep('searching');
      setSearchFailureMessage('');

      const firstItem = cartItems[0];
      if (!firstItem) {
        toast.error('Your cart is empty');
        return;
      }
      const serviceId = typeof firstItem.serviceId === 'object'
        ? firstItem.serviceId._id || firstItem.serviceId.id
        : firstItem.serviceId;

      const bookedItemsData = cartItems.map(item => ({
        brandName: item.sectionTitle || item.brand || '',
        brandIcon: item.sectionIcon || null,
        // The server re-reads each line's Service to derive the sub-categories this booking
        // needs, and dispatches only to vendors assigned all of them. Without a per-line
        // serviceId it can only see the first item's sub-category and would offer the job to a
        // vendor who covers just part of the card.
        serviceId: typeof item.serviceId === 'object'
          ? (item.serviceId._id || item.serviceId.id)
          : item.serviceId,
        categoryId: item.categoryId || null,
        categoryTitle: item.categoryTitle || item.category || '',
        // Which Service.variants[] entries this line includes (with per-variant quantity), so
        // the server pays out on the right Pricing Matrix row instead of guessing from the title.
        selectedVariants: Array.isArray(item.selectedVariants) ? item.selectedVariants : [],
        card: {
          title: item.card?.title || item.title,
          subtitle: item.card?.subtitle || item.description || '',
          price: item.card?.price || item.price || 0,
          originalPrice: item.card?.originalPrice || item.originalPrice || null,
          duration: item.card?.duration || item.duration || '',
          description: item.card?.description || item.description || '',
          imageUrl: item.card?.imageUrl || item.icon || '',
          features: item.card?.features || []
        },
        quantity: item.serviceCount || 1
      }));

      // Calculate Scheduled Data for Instant
      let finalDate = selectedDate;
      let finalTime = selectedTime;
      let finalTimeSlot = {
        start: selectedTime,
        end: getTimeSlots().find(slot => slot.value === selectedTime)?.end || selectedTime
      };

      if (bookingType === 'instant') {
        const now = new Date();
        finalDate = now;
        finalTime = "ASAP";
        // The "arrives within" promise shown to the customer (Checkout, BookingConfirmation,
        // BookingDetails) and the actual reserved window used downstream for vendor busy/conflict
        // calculations (slotAvailabilityService.parseDurationMinutes) both read this same value,
        // so admin's one buffer-hours knob is the single source of truth for both.
        const bufferHrs = instantBookingWindowHours > 0 ? instantBookingWindowHours : 4;
        finalTimeSlot = { start: "Now", end: `${bufferHrs} hour${bufferHrs === 1 ? '' : 's'}` };
      }
      const dynamicFieldsPayload = Object.keys(dynamicAnswers).map(key => {
        const field = dynamicFieldsConfig.find(f => f.name === key);
        return {
          fieldId: field?._id || field?.id,
          name: key,
          label: field?.label || key,
          value: dynamicAnswers[key]
        };
      });

      // In group mode the server buckets bookedItems by each line's real category and creates one
      // booking per bucket; otherwise this is the untouched single-booking call.
      const submitBooking = isGroupMode ? bookingService.createGroup : bookingService.create;

      const response = await submitBooking({
        bookingType, // 'instant' or 'scheduled'
        serviceId,
        address: {
          type: addressDetails?.type || 'home',
          addressLine1: addressDetails?.addressLine1 || address,
          addressLine2: houseNumber,
          city: addressDetails?.city || getAddressComponent('locality') || getAddressComponent('administrative_area_level_2') || 'City',
          state: addressDetails?.state || getAddressComponent('administrative_area_level_1') || 'State',
          pincode: addressDetails?.pincode || getAddressComponent('postal_code') || addressDetails?.addressLine1?.match(/\b\d{6}\b/)?.[0] || address?.match(/\b\d{6}\b/)?.[0] || '000000',
          lat: addressDetails?.lat,
          lng: addressDetails?.lng
        },
        scheduledDate: finalDate, // Date object
        scheduledTime: bookingType === 'instant' ? "ASAP" : (getTimeSlots().find(slot => slot.value === finalTime)?.display || finalTime),
        timeSlot: finalTimeSlot,
        isConsultation: firstItem.isConsultation || false,
        // IMAGE_CONSULTANT only — staged on the cart item by PremiumServiceDetailPage's product
        // selector/uploader (see Booking.js's selectedConsultantProducts/customerUploadedImages).
        selectedConsultantProducts: firstItem.selectedConsultantProducts || [],
        customerUploadedImages: firstItem.customerUploadedImages || [],
        amount: amountToPay,

        // Pass Full Breakdown to Backend
        basePrice: totalOriginalPrice,
        // Neither a promo code's nor a gift voucher's discount belongs in this generic number.
        // Both are recomputed and enforced server-side from `promoCode` / `voucherCode` below,
        // and folding either in here would double-apply it (and leave the server unable to tell
        // it apart from the plan/service markdown this field actually represents).
        discount: savings,
        tax: taxesAndFee,
        visitationFee: finalVisitedFee,
        promoCode: appliedPromo?.source === 'promo' ? appliedPromo.code : null,
        voucherCode: appliedPromo?.source === 'voucher' ? appliedPromo.code : null,

        // Metadata for better data capture
        serviceCategory: firstItem.categoryTitle || firstItem.category || 'General',
        categoryIcon: firstItem.categoryIcon || firstItem.icon || null,
        brandName: firstItem.sectionTitle || firstItem.brand || '',
        brandIcon: firstItem.sectionIcon || null,

        contactDetails: {
          name: contactDetails.name,
          phone: contactDetails.phone.length === 10 && !contactDetails.phone.includes('+') ? `+91${contactDetails.phone}` : contactDetails.phone
        },

        userGstNumber: userGstNumber.trim() || null,

        paymentMethod: (paymentMethod === 'pay_at_home') ? 'pay_at_home' : (totalAmount === 0 ? 'plan_benefit' : paymentMethod),
        redeemLoyaltyPoints: useLoyaltyPoints,
        applyWallet: walletDiscount > 0,
        walletAmountRequested: walletDiscount,
        bookedItems: bookedItemsData,
        dynamicFields: dynamicFieldsPayload
      });

      if (response.success) {
        // The group endpoint answers with `bookings[]` + `bookingGroupId`; a single booking (or a
        // group-mode cart that turned out to hold one category) answers with `data`. Normalising
        // here lets everything below stay written against one booking plus an optional list.
        const createdBookings = Array.isArray(response.bookings) && response.bookings.length > 0
          ? response.bookings
          : [response.data];
        const primaryBooking = createdBookings[0];

        setBookingRequest(primaryBooking);
        setGroupBookings(createdBookings);
        setBookingGroupId(response.bookingGroupId || null);

        // ONLINE: pay first. The search starts only once the payment is verified.
        if (needsPaymentFirst(createdBookings)) {
          setShowVendorModal(false);
          setSearchingVendors(false);
          setCurrentStep('details');
          await handleUpfrontPayment(primaryBooking, response.bookingGroupId || null, 'online');
          return;
        }

        if (paymentMethod === 'pay_at_home' && finalCodAdvanceAmount > 0) {
          setShowVendorModal(false);
          setSearchingVendors(false);
          setCurrentStep('details');
          await handleUpfrontPayment(primaryBooking, response.bookingGroupId || null);
          return;
        }

        // If the backend returns an assigned vendor immediately (rare but possible)
        // Status arrives lowercase from the API; comparing against 'ACCEPTED'/'ASSIGNED'
        // meant this branch never ran and an already-assigned booking fell through to 'waiting'.
        const immediateStatus = String(primaryBooking.status || '').toLowerCase();
        if (primaryBooking.vendorId && (immediateStatus === 'accepted' || immediateStatus === 'assigned')) {
          setCurrentStep('accepted');
          setAcceptedVendor({
            ...(primaryBooking.vendorId || {}),
            price: primaryBooking.finalAmount || amountToPay,
            distance: 'within 5km', // default
            estimatedTime: '15-30 min'
          });
          setSearchingVendors(false); // Finished search
        } else {
          // Normal flow: Entered pooling/searching
          setCurrentStep('waiting'); // Waiting for vendor acceptance
          // Keep searchingVendors = true to disable buttons and show progress
        }
      }
    } catch (error) {
      // The chosen slot filled up between picking it and paying (or was never free).
      // Send the customer straight back to the picker with fresh availability rather than
      // leaving them on a dead end — createBooking refuses these instead of creating a
      // booking nobody can service.
      if (error.response?.status === 409 && error.response?.data?.code === 'SLOT_UNAVAILABLE') {
        toast.error(error.response.data.message || 'That time slot is fully booked. Please choose another.');
        setSearchingVendors(false);
        setShowVendorModal(false);
        setCurrentStep('details');
        setSelectedTime(null);
        if (selectedDate) refreshSlotAvailability(selectedDate);
        setShowTimeSlotModal(true);
        return;
      }

      // Any other rejection (e.g. ZONE_ORDERING_PAUSED) is shown INSIDE the search modal's
      // failed state, where the customer will actually read it, instead of a toast racing the
      // modal close. The modal stays open (it just switches step) so nothing flashes shut.
      const message = error.response?.data?.message || 'Failed to initiate booking request. Please try again.';
      setSearchFailureMessage(message);
      setCurrentStep('failed');
      setShowVendorModal(true); // (online bookings had no popup open yet)
      setSearchingVendors(false);
    }
  };


  // The search is running (online: after the payment; COD: right away): no popup — the booking page
  // shows "searching" under the booking details, and follows the booking live from there.
  useEffect(() => {
    if (currentStep === 'waiting' && bookingRequest?._id) {
      setShowVendorModal(false);
      setSearchingVendors(false);
      (async () => {
        // the cart was consumed by this booking
        try { if (category) await removeCategoryGlobal(category); else await clearCartGlobal(); } catch { /* the booking stands */ }
        navigate(`/user/booking/${bookingRequest._id}`, { replace: true });
      })();
    }
  }, [currentStep, bookingRequest?._id]);

  // Listen for real-time vendor acceptance
  useEffect(() => {
    if (currentStep !== 'waiting' || !bookingRequest) return;

    const socketUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\/api$/, '') || 'http://localhost:5000';
    const socket = io(socketUrl, {
      auth: { token: localStorage.getItem('accessToken') },
      transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
    });

    socket.on('connect_error', (err) => {
    });

    // In group mode every booking of the checkout emits its own events. The FIRST booking drives
    // the foreground modal exactly as a single booking always has; the rest are recorded against
    // groupBookings so the "still searching in the background" line stays accurate and a sibling's
    // event is never mistaken for the foreground booking's.
    const isBackgroundBooking = (id) =>
      String(id) !== String(bookingRequest?._id) &&
      groupBookings.some((b) => String(b._id) === String(id));

    const updateGroupBookingStatus = (id, status) => {
      setGroupBookings((prev) => prev.map((b) => (
        String(b._id) === String(id) ? { ...b, status } : b
      )));
    };

    socket.on('new_bid_received', (data) => {
      if (String(data.bookingId) === String(bookingRequest?._id)) {
        setBids(prev => {
          if (prev.some(b => b.bidId === data.bidId)) return prev;
          const newBid = {
            id: data.bidId,
            bidId: data.bidId,
            vendorId: data.vendor.id,
            name: data.vendor.name,
            businessName: data.vendor.businessName,
            rating: data.vendor.rating,
            price: data.price,
            distance: data.vendor.distance || 'Nearby',
            estimatedTime: '15-30 min'
          };
          return [...prev, newBid];
        });
        toast.success(`New quote from ${data.vendor?.businessName || data.vendor?.name || 'Partner'}!`, { icon: '💰' });
      }
    });

    socket.on('booking_accepted', (data) => {
      if (String(data.bookingId) === String(bookingRequest?._id)) {
        const vendorData = {
          id: data.vendor.id,
          name: data.vendor.name || 'Partner',
          businessName: data.vendor.businessName || 'Service Partner',
          rating: 4.8,
          distance: 'Nearby',
          estimatedTime: '15-20 mins',
          price: bookingRequest.amount
        };
        setAcceptedVendor(vendorData);
        setCurrentStep('accepted');
        setSearchingVendors(false);
        toast.success(`${vendorData.businessName} accepted!`);
        setTimeout(() => {
          setShowVendorModal(false);
          navigate(`/user/booking/${bookingRequest._id}`, { replace: true });
        }, 2000);
      } else if (isBackgroundBooking(data.bookingId)) {
        // A sibling category found its professional while this one is still searching — record it
        // and say so, but never steal the foreground modal away from the booking it belongs to.
        updateGroupBookingStatus(data.bookingId, 'accepted');
        toast.success(`${data.vendor?.businessName || 'A professional'} accepted another booking in this order.`);
      }
    });

    socket.on('booking_search_failed', (data) => {
      if (String(data.bookingId) === String(bookingRequest?._id)) {
        setSearchingVendors(false);
        setSearchFailureMessage(data.message || '');
        setCurrentStep('failed');
        toast.error(data.message || 'No partners available at the moment.');
      } else if (isBackgroundBooking(data.bookingId)) {
        updateGroupBookingStatus(data.bookingId, 'no_vendors');
      }
    });

    socket.on('booking_updated', (data) => {
      if (String(data.bookingId) === String(bookingRequest?._id)) {
        if (data.status === 'no_vendors' || data.status === 'rejected' || data.status === 'cancelled') {
          setSearchingVendors(false);
          setSearchFailureMessage(data.message || '');
          setCurrentStep('failed');
          toast.error(data.message || 'All partners are currently unavailable.');
        } else if (data.status === 'pending_admin') {
          setSearchingVendors(false);
          setShowVendorModal(false);
          toast.success('Request sent to Admin for manual assignment!', { icon: '🛡️' });
          navigate(`/user/booking/${bookingRequest._id}`, { replace: true });
        } else if (
          (data.status === 'accepted' || data.status === 'assigned' || data.status === 'confirmed') &&
          currentStep === 'waiting'
        ) {
          // Redundant with the dedicated 'booking_accepted' event, but that event isn't emitted
          // on every acceptance path (e.g. a vendor with no workers self-assigning) — this is the
          // same real-time signal riding on the 'booking_updated' event that IS emitted there, so
          // the searching modal clears the instant the booking is actually assigned instead of
          // depending only on the 2s poll fallback below.
          setCurrentStep('accepted');
          setSearchingVendors(false);
          toast.success('A professional accepted your booking!');
          setTimeout(() => {
            setShowVendorModal(false);
            navigate(`/user/booking/${bookingRequest._id}`, { replace: true });
          }, 1500);
        }
      } else if (isBackgroundBooking(data.bookingId)) {
        updateGroupBookingStatus(data.bookingId, data.status);
      }
    });

    // --- FALLBACK: POLLING CHECK ---
    // If socket fails for any reason, poll the booking status every 3 seconds
    const pollInterval = setInterval(async () => {
      if (currentStep === 'waiting' && bookingRequest?._id) {
        try {
          const response = await bookingService.getById(bookingRequest._id);
          if (response.success) {
            const status = response.data.status;
            if (status === 'no_vendors' || status === 'rejected' || status === 'cancelled') {
              console.log('[Checkout] Polling detected failure status:', status);
              setSearchingVendors(false);
              setCurrentStep('failed');
              clearInterval(pollInterval);
            } else if (status === 'pending_admin') {
              console.log('[Checkout] Polling detected pending_admin status');
              setSearchingVendors(false);
              setShowVendorModal(false);
              clearInterval(pollInterval);
              toast.success('Request sent to Admin for manual assignment!', { icon: '🛡️' });
              navigate(`/user/booking/${bookingRequest._id}`, { replace: true });
            } else if (status === 'accepted' || status === 'assigned' || status === 'confirmed') {
              // Also handle success via polling as fallback. 'confirmed' is what an INSTANT
              // booking's status actually becomes (not 'accepted') once a vendor takes it — this
              // check used to miss that case entirely, so if the socket event for it ever failed
              // to arrive (a real race: this page opens its own separate socket connection, and
              // the accept can complete server-side before that handshake finishes), the poll
              // fallback could never catch up either and "Waiting for Expert" stuck forever.
              console.log('[Checkout] Polling detected success status:', status);
              const vendor = response.data.vendorId;
              if (vendor) {
                setAcceptedVendor({
                  id: vendor._id || vendor.id,
                  name: vendor.name,
                  businessName: vendor.businessName,
                  price: response.data.finalAmount
                });
                setCurrentStep('accepted');
                setSearchingVendors(false);
                clearInterval(pollInterval);
                setTimeout(() => {
                  setShowVendorModal(false);
                  navigate(`/user/booking/${bookingRequest._id}`, { replace: true });
                }, 2000);
              }
            }
          }
        } catch (err) {
          console.error('[Checkout] Polling error:', err);
        }
      }
    }, 2000);

    return () => {
      clearInterval(pollInterval);
      socket.disconnect();
    };
  }, [currentStep, bookingRequest, groupBookings]);

  // Gates the main CTA before it ever reaches handleSearchVendors (left completely untouched
  // below — "searching mein kuch disturb nahi karna"). Two things must happen first, in order:
  // 1) a scheduled booking needs a date/time — this used to just show an error toast instead of
  //    actually opening the picker, so tapping "Select Date & Time Slot" appeared to do nothing;
  // 2) the payment method (Online / Pay At Home), now chosen via a popup right before the search
  //    starts instead of an always-visible inline section on the page.
  const handleMainCTAClick = () => {
    if (bookingType === 'scheduled' && (!selectedDate || !selectedTime)) {
      setShowTimeSlotModal(true);
      return;
    }
    setShowPaymentMethodModal(true);
  };

  // Search for nearby vendors
  const handleSearchVendors = async () => {
    if (pendingPenalty > 0) { toast.error(`Pay your pending penalty of ₹${pendingPenalty} first to book.`); return; }
    try {
      // Validate required fields
      if (bookingType === 'scheduled') {
        if (!selectedDate || !selectedTime) {
          toast.error('Please select time slot');
          return;
        }
        if (!addressDetails) {
          toast.error('Please select address');
          return;
        }
      } else {
        // Instant
        if (!addressDetails) {
          toast.error('Please select address');
          return;
        }
      }

      if (cartItems.length === 0 && !bookingRequest) {
        toast.error('Cart is empty');
        return;
      }

      // an unpaid booking from a payment that was closed / failed: pay for that one again, do not create another
      if (isAwaitingPayment(bookingRequest)) {
        await handleUpfrontPayment(bookingRequest, bookingGroupId, 'online');
        return;
      }

      // no search popup: the booking page shows the searching text
      setShowVendorModal(false);
      setCurrentStep('searching');
      setSearchingVendors(true);
      setSearchFailureMessage('');

      // Get first service
      const firstItem = cartItems[0];
      if (!firstItem.serviceId) {
        toast.error('Service information missing. Please try again.');
        setCurrentStep('details');
        setSearchingVendors(false);
        setShowVendorModal(false);
        return;
      }

      // Prepare address object
      const addressObj = {
        type: 'home',
        addressLine1: address,
        addressLine2: houseNumber,
        city: addressDetails?.city || getAddressComponent('locality') || getAddressComponent('administrative_area_level_2') || 'City',
        state: addressDetails?.state || getAddressComponent('administrative_area_level_1') || 'State',
        pincode: addressDetails?.pincode || getAddressComponent('postal_code') || addressDetails?.addressLine1?.match(/\b\d{6}\b/)?.[0] || address?.match(/\b\d{6}\b/)?.[0] || '123456',

        landmark: addressDetails?.landmark || '',
        lat: addressDetails?.lat || null,
        lng: addressDetails?.lng || null
      };

      // Prepare time slot
      let finalDate = selectedDate;
      let finalTimeDisplay = selectedTime;
      let timeSlotObj = {
        start: selectedTime,
        end: getTimeSlots().find(slot => slot.value === selectedTime)?.end || selectedTime
      };

      if (bookingType === 'instant') {
        finalDate = new Date();
        finalTimeDisplay = "ASAP";
        // See the other bookingType === 'instant' branch above — driven by instantBookingWindowHours.
        const bufferHrs2 = instantBookingWindowHours > 0 ? instantBookingWindowHours : 4;
        timeSlotObj = { start: "Now", end: `${bufferHrs2} hour${bufferHrs2 === 1 ? '' : 's'}` };
      } else {
        finalTimeDisplay = getTimeSlots().find(slot => slot.value === selectedTime)?.display || selectedTime;
      }

      // Create booking request
      toast.loading('Searching for nearby partners...');

      // Ensure serviceId is a string (handle populated cart data)
      const serviceId = typeof firstItem.serviceId === 'object'
        ? firstItem.serviceId._id || firstItem.serviceId.id
        : firstItem.serviceId;

      // Prepare bookedItems array matching Service catalog structure
      // Prepare bookedItems array matching Service catalog structure
      const bookedItemsData = cartItems.map(item => ({
        brandName: item.sectionTitle || item.brand || '',
        brandIcon: item.sectionIcon || null,
        // The server re-reads each line's Service to derive the sub-categories this booking
        // needs, and dispatches only to vendors assigned all of them. Without a per-line
        // serviceId it can only see the first item's sub-category and would offer the job to a
        // vendor who covers just part of the card.
        serviceId: typeof item.serviceId === 'object'
          ? (item.serviceId._id || item.serviceId.id)
          : item.serviceId,
        categoryId: item.categoryId || null,
        categoryTitle: item.categoryTitle || item.category || '',
        // Which Service.variants[] entries this line includes (with per-variant quantity), so
        // the server pays out on the right Pricing Matrix row instead of guessing from the title.
        selectedVariants: Array.isArray(item.selectedVariants) ? item.selectedVariants : [],
        card: {
          title: item.card?.title || item.title || 'Unknown Service',
          subtitle: item.card?.subtitle || item.description || '',
          price: item.card?.price || item.price || 0,
          originalPrice: item.card?.originalPrice || item.originalPrice || null,
          duration: item.card?.duration || item.duration || '',
          description: item.card?.description || item.description || '',
          imageUrl: item.card?.imageUrl || item.icon || '',
          features: item.card?.features || []
        },
        quantity: item.serviceCount || 1
      }));



      const itemDynamicFields = firstItem.dynamicFields || [];
      const dynamicFieldsPayload = [
        ...itemDynamicFields.map(df => ({
          fieldId: df.fieldId || null,
          name: df.name,
          label: df.label,
          value: df.value
        })),
        ...Object.keys(dynamicAnswers).map(key => {
          const field = dynamicFieldsConfig.find(f => f.name === key);
          return {
            fieldId: field?._id || field?.id,
            name: key,
            label: field?.label || key,
            value: dynamicAnswers[key]
          };
        })
      ];

      // In group mode the server buckets bookedItems by each line's real category and creates
      // one booking per bucket; otherwise this is the untouched single-booking call. This is
      // the ACTUAL submit path once an address exists (handleProceed only runs before one does),
      // so it needs the same group-mode branch handleProceed already has.
      const submitVendorSearch = isGroupMode ? bookingService.createGroup : bookingService.create;
      const bookingResponse = await submitVendorSearch({
        bookingType, // 'instant' or 'scheduled'
        serviceId: serviceId,
        address: addressObj,
        scheduledDate: finalDate.toISOString(),
        scheduledTime: finalTimeDisplay,
        timeSlot: timeSlotObj,
        // userNotes: null, // Removed per request
        paymentMethod: (paymentMethod === 'pay_at_home') ? 'pay_at_home' : (totalAmount === 0 ? 'plan_benefit' : paymentMethod),
        amount: amountToPay,
        redeemLoyaltyPoints: useLoyaltyPoints,
        applyWallet: walletDiscount > 0,
        walletAmountRequested: walletDiscount,

        // Pass Full Breakdown to Backend
        basePrice: totalOriginalPrice,
        // Neither a promo code's nor a gift voucher's discount belongs in this generic number.
        // Both are recomputed and enforced server-side from `promoCode` / `voucherCode` below,
        // and folding either in here would double-apply it (and leave the server unable to tell
        // it apart from the plan/service markdown this field actually represents).
        discount: savings,
        tax: taxesAndFee,
        visitationFee: finalVisitedFee,
        promoCode: appliedPromo?.source === 'promo' ? appliedPromo.code : null,
        voucherCode: appliedPromo?.source === 'voucher' ? appliedPromo.code : null,

        // Metadata for better data capture
        serviceCategory: firstItem.categoryTitle || firstItem.category || 'General',
        categoryIcon: firstItem.categoryIcon || firstItem.icon || null,
        brandName: firstItem.sectionTitle || firstItem.brand || '',
        brandIcon: firstItem.sectionIcon || null,
        isConsultation: firstItem.isConsultation || false,
        // IMAGE_CONSULTANT only — staged on the cart item by PremiumServiceDetailPage's product
        // selector/uploader (see Booking.js's selectedConsultantProducts/customerUploadedImages).
        selectedConsultantProducts: firstItem.selectedConsultantProducts || [],
        customerUploadedImages: firstItem.customerUploadedImages || [],

        bookedItems: bookedItemsData,
        dynamicFields: dynamicFieldsPayload
      });

      if (!bookingResponse.success) {
        toast.dismiss();
        setSearchFailureMessage(bookingResponse.message || '');
        setCurrentStep('failed');
        setSearchingVendors(false);
        return;
      }

      // The group endpoint answers with `bookings[]` + `bookingGroupId`; a single booking (or a
      // group-mode cart that turned out to hold one category) answers with `data`. Normalising
      // here lets everything below stay written against one booking plus an optional list -
      // mirrors the same normalisation handleProceed already does for its own submit path.
      //
      // createBooking puts `noVendorsFound` as a SIBLING of `data`, not inside it - folding it
      // onto the single-booking fallback here is what lets `primaryBooking.noVendorsFound` work
      // uniformly below for both the plain single-booking response and the group one (where each
      // entry in `bookings[]` already carries its own noVendorsFound, merged in server-side).
      const createdBookings = Array.isArray(bookingResponse.bookings) && bookingResponse.bookings.length > 0
        ? bookingResponse.bookings
        : [{ ...bookingResponse.data, noVendorsFound: bookingResponse.noVendorsFound || false }];
      const primaryBooking = createdBookings[0];

      setBookingRequest(primaryBooking);
      setGroupBookings(createdBookings);
      setBookingGroupId(bookingResponse.bookingGroupId || null);
      toast.dismiss();

      // ONLINE: pay first. The search starts only once the payment is verified.
      if (needsPaymentFirst(createdBookings)) {
        setSearchingVendors(false);
        setShowVendorModal(false);
        setCurrentStep('details');
        await handleUpfrontPayment(primaryBooking, bookingResponse.bookingGroupId || null, 'online');
        return;
      }

      if (paymentMethod === 'pay_at_home' && finalCodAdvanceAmount > 0) {
        setSearchingVendors(false);
        setShowVendorModal(false);
        setCurrentStep('details');
        await handleUpfrontPayment(primaryBooking, bookingResponse.bookingGroupId || null);
        return;
      }

      // Clear cart immediately as search starts (consumes items). Group mode has no single
      // `category` (that is what puts the page into group mode in the first place), so this
      // already falls through to clearing the whole cart - every category just got booked.
      try {
        if (category) {
          await removeCategoryGlobal(category);
        } else {
          await clearCartGlobal();
        }
        setCartItems([]);
      } catch (err) {
        console.error('Failed to clear cart after search start', err);
      }

      // If no vendors found for the FIRST (foreground) booking, route immediately to admin
      // details for it - the same behaviour a single booking already had. A sibling category
      // that separately found nobody is not a search failure for this modal; it is tracked on
      // its own entry in groupBookings and surfaced by the background-bookings panel instead.
      if (primaryBooking.noVendorsFound) {
        toast.dismiss();
        setSearchingVendors(false);
        setShowVendorModal(false);
        toast.success('No immediate professionals found. Request sent to Admin for manual assignment!', { icon: '🛡️' });
        navigate(`/user/booking/${primaryBooking._id}`, { replace: true });
      } else {
        // Move to waiting state - alerts sent to nearby partners
        setCurrentStep('waiting');
        toast.success(
          createdBookings.length > 1
            ? `Finding nearby partners for ${createdBookings.length} bookings... Alerts sent to partners within 10km!`
            : 'Finding nearby partners... Alerts sent to partners within 10km!'
        );
      }

      // REMOVED local setCartItems([]) - The summary should remain visible while searching
      // The cart is already cleared in server database by the backend and previous API call.

    } catch (error) {
      toast.dismiss();
      console.error('Search vendors error:', error);
      // bookingService.create() uses axios, which throws (rather than resolving) on a non-2xx
      // response — so a real, specific 400 from the backend (e.g. "This service is not priced
      // for your zone yet", "This service category is not available in your zone") never hit
      // the `!bookingResponse.success` branch above and always showed this generic fallback
      // instead, masking the actual reason from the user.
      // The chosen slot filled up between picking it and paying (or was never free).
      // Send the customer straight back to the picker with fresh availability rather than
      // leaving them on a dead end — createBooking refuses these instead of creating a
      // booking nobody can service.
      if (error.response?.status === 409 && error.response?.data?.code === 'SLOT_UNAVAILABLE') {
        toast.error(error.response.data.message || 'That time slot is fully booked. Please choose another.');
        setSearchingVendors(false);
        setShowVendorModal(false);
        setCurrentStep('details');
        setSelectedTime(null);
        if (selectedDate) refreshSlotAvailability(selectedDate);
        setShowTimeSlotModal(true);
        return;
      }

      // Any other rejection (e.g. ZONE_ORDERING_PAUSED, category/pricing not available in this
      // zone) is shown INSIDE the search modal's failed state so the customer actually reads it,
      // instead of a toast racing the modal closing back to the cart in the same instant.
      const message = error.response?.data?.message || 'Failed to search for partners. Please try again.';
      setSearchFailureMessage(message);
      setCurrentStep('failed');
      setSearchingVendors(false);
    }
  };

  // `targetGroupId` raises ONE order covering every booking of a multi-category checkout; without
  // it the order is raised against the single booking exactly as before.
  // Online bookings are pay-first: the server keeps the booking in `awaiting_payment` (no partner is told
  // anything) until the payment is verified, and the verified payment starts the search.
  const isAwaitingPayment = (b) => !!b && String(b.status || '').toLowerCase() === 'awaiting_payment' && !b.vendorId;
  const needsPaymentFirst = (list) => (list || []).some(isAwaitingPayment);

  // The penalty the admin put on this account has to be paid before any booking. Pays it with Razorpay.
  const [payingPenalty, setPayingPenalty] = useState(false);
  const handlePayPenalty = async () => {
    if (payingPenalty) return;
    try {
      setPayingPenalty(true);
      const razorpayKey = import.meta.env.VITE_RAZORPAY_KEY_ID;
      if (!razorpayKey || !window.Razorpay) { toast.error('Online payment is not available right now'); return; }
      const order = await paymentService.createPenaltyOrder();
      if (!order.success) { toast.error(order.message || 'Could not start the payment'); return; }
      const rzp = new window.Razorpay({
        key: order.data.key || razorpayKey,
        amount: Math.round(order.data.amount * 100),
        currency: 'INR',
        order_id: order.data.orderId,
        name: 'Doormeets',
        description: 'Pending penalty',
        prefill: { name: contactDetails.name || '', contact: contactDetails.phone || userPhone },
        theme: { color: themeColors.button },
        handler: async (response) => {
          try {
            const v = await paymentService.verifyPenaltyPayment(response);
            if (v.success) { setPendingPenalty(Math.max(0, Number(v.penalty) || 0)); toast.success('Penalty paid. You can book now.'); }
            else toast.error(v.message || 'Payment could not be verified');
          } catch { toast.error('Could not confirm the payment'); }
        }
      });
      rzp.on('payment.failed', (r) => toast.error(`Payment failed: ${r?.error?.description || 'Unknown error'}`));
      rzp.open();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not start the payment');
    } finally {
      setPayingPenalty(false);
    }
  };

  const handleUpfrontPayment = async (targetBooking, targetGroupId = null, method = 'pay_at_home') => {
    try {
      toast.loading('Creating payment order...');
      const orderResponse = await paymentService.createOrder(targetBooking._id, method, targetGroupId);

      if (!orderResponse.success) {
        toast.dismiss();
        toast.error(orderResponse.message || 'Failed to create payment order');
        return;
      }

      toast.dismiss();

      const razorpayKey = import.meta.env.VITE_RAZORPAY_KEY_ID;
      if (!razorpayKey) {
        toast.error('Razorpay key not configured');
        return;
      }

      if (!window.Razorpay) {
        toast.error('Razorpay SDK not loaded');
        return;
      }

      const options = {
        key: razorpayKey,
        amount: orderResponse.data.amount * 100,
        currency: orderResponse.data.currency || 'INR',
        order_id: orderResponse.data.orderId,
        name: 'Doormeets',
        description: method === 'online' ? `Payment for ${targetBooking.serviceName || 'service'}` : `Advance Payment for ${targetBooking.serviceName || 'service'}`,
        modal: {
          // closed without paying: the booking stays unpaid and nothing is searched
          ondismiss: () => toast('Payment not completed. Tap "Proceed to Pay" to try again.', { icon: 'ℹ️' })
        },
        handler: async function (response) {
          try {
            toast.loading('Verifying payment...');
            const verifyResponse = await paymentService.verifyPayment({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            });

            toast.dismiss();

            if (verifyResponse.success) {
              toast.success(method === 'online' ? 'Payment successful! Finding a partner for you…' : 'Advance Payment successful!');

              // Clear cart
              try {
                if (category) {
                  await removeCategoryGlobal(category);
                } else {
                  await clearCartGlobal();
                }
                setCartItems([]);
              } catch (error) {
              }

              // it is paid now: the search has started on the server
              setBookingRequest((prev) => (prev ? { ...prev, status: 'searching' } : prev));

              // the search is running: the booking page shows it
              setCurrentStep('waiting');
              setSearchingVendors(true);
            } else {
              toast.error(verifyResponse.message || 'Payment verification failed');
            }
          } catch (error) {
            toast.dismiss();
            toast.error('Failed to verify payment');
          }
        },
        prefill: {
          name: contactDetails.name || JSON.parse(localStorage.getItem('userData'))?.name || 'User',
          email: JSON.parse(localStorage.getItem('userData'))?.email || '',
          contact: contactDetails.phone || userPhone
        },
        theme: {
          color: themeColors.button
        }
      };

      const razorpay = new window.Razorpay(options);
      razorpay.on('payment.failed', function (response) {
        toast.dismiss();
        toast.error(`Payment failed: ${response.error.description || 'Unknown error'}`);
      });
      razorpay.open();

    } catch (error) {
      toast.dismiss();
      toast.error('Failed to process payment');
    }
  };

  // Cancel ongoing vendor search
  const handleCancelSearch = async () => {
    try {
      if (bookingRequest?._id) {
        await bookingService.cancel(bookingRequest._id, 'User cancelled search');
      }
    } catch (err) {
      console.error('[Checkout] Cancel search error:', err);
    } finally {
      setSearchingVendors(false);
      setCurrentStep('details');
      setShowVendorModal(false);
      setBookingRequest(null);
      setAcceptedVendor(null);
      setBids([]);
      // Reload cart so user can re-book
      await loadCart();
    }
  };

  // Proceed to payment after vendor acceptance
  const handleOnlinePayment = async () => {
    try {
      if (!acceptedVendor || !bookingRequest) {
        toast.error('No partner selected or booking not created');
        return;
      }

      // Create Razorpay order — one order for the whole group when this checkout produced several
      // bookings, so the customer pays once for all of them.
      toast.loading('Creating payment order...');
      const orderResponse = await paymentService.createOrder(bookingRequest._id, paymentMethod, bookingGroupId);

      if (!orderResponse.success) {
        toast.dismiss();
        toast.error(orderResponse.message || 'Failed to create payment order');
        return;
      }

      toast.dismiss();

      // Get Razorpay key
      const razorpayKey = import.meta.env.VITE_RAZORPAY_KEY_ID;
      if (!razorpayKey) {
        toast.error('Razorpay key not configured');
        return;
      }

      if (!window.Razorpay) {
        toast.error('Razorpay SDK not loaded');
        return;
      }

      const options = {
        key: razorpayKey,
        amount: orderResponse.data.amount * 100,
        currency: orderResponse.data.currency || 'INR',
        order_id: orderResponse.data.orderId,
        name: 'Doormeets',
        description: `Payment for ${bookingRequest.serviceName || 'service'}`,
        handler: async function (response) {
          try {
            toast.loading('Verifying payment...');
            const verifyResponse = await paymentService.verifyPayment({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            });

            toast.dismiss();

            if (verifyResponse.success) {
              toast.success('Payment successful!');

              // Clear cart (or just category items)
              try {
                if (category) {
                  await removeCategoryGlobal(category);
                } else {
                  await clearCartGlobal();
                }
                setCartItems([]);
              } catch (error) {
              }

              // Navigate to booking confirmation
              navigate(`/user/booking-confirmation/${bookingRequest._id}`, {
                replace: true
              });
            } else {
              toast.error(verifyResponse.message || 'Payment verification failed');
            }
          } catch (error) {
            toast.dismiss();
            toast.error('Failed to verify payment');
          }
        },
        prefill: {
          name: contactDetails.name || JSON.parse(localStorage.getItem('userData'))?.name || 'User',
          email: JSON.parse(localStorage.getItem('userData'))?.email || '',
          contact: contactDetails.phone || userPhone
        },
        theme: {
          color: themeColors.button
        }
      };

      const razorpay = new window.Razorpay(options);
      razorpay.on('payment.failed', function (response) {
        toast.dismiss();
        toast.error(`Payment failed: ${response.error.description || 'Unknown error'}`);
      });
      razorpay.open();

    } catch (error) {
      toast.dismiss();
      toast.error('Failed to process payment');
    }
  };

  const handlePayAtHome = async () => {
    try {
      if (!bookingRequest) return;
      toast.loading('Confirming booking...');
      const response = await paymentService.confirmPayAtHome(bookingRequest._id, bookingGroupId);
      toast.dismiss();

      if (response.success) {
        toast.success('Booking confirmed!');
        // Clear cart (or just category items)
        try {
          if (category) {
            await removeCategoryGlobal(category);
          } else {
            await clearCartGlobal();
          }
          setCartItems([]);
        } catch (error) {
        }
        // Navigate to booking confirmation
        navigate(`/user/booking-confirmation/${bookingRequest._id}`, {
          replace: true
        });
      } else {
        toast.error(response.message || 'Failed to confirm booking');
      }
    } catch (error) {
      toast.dismiss();
      toast.error('Failed to process request');
    }
  };

  const handlePayment = async () => {
    if (totalAmount === 0) {
      // Free booking covered by plan
      toast.success('Booking confirmed!');
      // Clear cart
      try {
        await clearCartGlobal();
        setCartItems([]);
      } catch (error) { }

      // Navigate
      if (bookingRequest) {
        navigate(`/user/booking-confirmation/${bookingRequest._id}`, { replace: true });
      }
    } else if (paymentMethod === 'online') {
      await handleOnlinePayment();
    } else {
      await handlePayAtHome();
    }
  };

  const handleAddressSave = async (savedHouseNumber, locationObj) => {
    setHouseNumber(savedHouseNumber);
    if (locationObj) {
      setAddress(locationObj.address);
      setAddressDetails(locationObj);
      setSelectedZoneId('');

      // This gets saved to the profile as the new default address below, but the home page's
      // "current location" (currentAddress/user_lat/user_lng/user_zone_id in localStorage) never
      // heard about it — so after finishing a booking made from here, going back to Home found
      // its own currentAddress still empty/stale, re-ran its GPS auto-detect, and silently
      // swapped the customer right back to wherever their device physically is (e.g. back to
      // Indore after booking service for a Kudwa/Gondia address). Keeping these in sync means
      // Home reflects the same place the customer just told the app they actually are.
      const effectiveCity = locationObj.city || currentCity?.name || localStorage.getItem('user_zone_name') || '';
      if (locationObj.lat && locationObj.lng) {
        localStorage.setItem('currentAddress', locationObj.address);
        localStorage.setItem('user_lat', locationObj.lat);
        localStorage.setItem('user_lng', locationObj.lng);
        try {
          const { zoneService } = await import('../../../../services/catalogService');
          const zRes = await zoneService.resolveByCoordinates(locationObj.lat, locationObj.lng, effectiveCity);
          if (zRes.success && zRes.zone && zRes.zone.id) {
            localStorage.setItem('user_zone_id', zRes.zone.id);
            localStorage.setItem('user_zone_name', zRes.zone.name);
            localStorage.removeItem('nearest_zone_info');
            setSelectedZoneId(zRes.zone.id);
          }
        } catch (zoneErr) {
          console.error('Failed to resolve zone for saved checkout address:', zoneErr);
        }
      } else if (effectiveCity) {
        try {
          const { zoneService } = await import('../../../../services/catalogService');
          const zRes = await zoneService.resolveByCity(effectiveCity);
          if (zRes.success && zRes.zone && zRes.zone.id) {
            localStorage.setItem('user_zone_id', zRes.zone.id);
            localStorage.setItem('user_zone_name', zRes.zone.name);
            setSelectedZoneId(zRes.zone.id);
          }
        } catch (zoneErr) {
          console.error('Failed to resolve zone by city for saved checkout address:', zoneErr);
        }
      }
    }
    setShowAddressModal(false);

    // Save to profile
    if (locationObj) {
      try {
        const getComp = (type) => locationObj.components?.find(c => c.types.includes(type))?.long_name || '';

        const newAddress = {
          type: 'home',
          addressLine1: locationObj.address,
          addressLine2: savedHouseNumber,
          city: getComp('locality') || getComp('administrative_area_level_2') || 'City',
          state: getComp('administrative_area_level_1') || 'State',
          pincode: getComp('postal_code') || locationObj.address?.match(/\b\d{6}\b/)?.[0] || '000000',
          lat: locationObj.lat,
          lng: locationObj.lng,
          isDefault: true
        };

        const response = await userAuthService.getProfile();
        if (response.success && response.user) {
          const currentAddresses = response.user.addresses || [];
          const exists = currentAddresses.some(addr => 
            (addr.lat === newAddress.lat && addr.lng === newAddress.lng) ||
            (addr.addressLine1?.toLowerCase() === newAddress.addressLine1?.toLowerCase() &&
             addr.addressLine2?.toLowerCase() === newAddress.addressLine2?.toLowerCase())
          );
          
          if (!exists) {
            // Set all existing defaults to false
            const updated = currentAddresses.map(a => ({ ...a, isDefault: false }));
            const updatedAddresses = [...updated, newAddress];
            await userAuthService.updateProfile({ addresses: updatedAddresses });
            toast.success('New address saved to profile!');
          }
        }
      } catch (e) {
        console.error('Failed to save address to profile', e);
      }
    }

    if (bookingType === 'scheduled') {
      setShowTimeSlotModal(true);
    }
  };

  const handleTimeSlotSave = (date, time) => {
    setSelectedDate(date);
    setSelectedTime(time);
    setShowTimeSlotModal(false);
  };

  /**
   * Ask the server which slots on `date` still have a free professional, for this service at
   * this address. Runs whenever the picker opens or the date/address changes.
   */
  const refreshSlotAvailability = useCallback(async (date) => {
    const firstItem = cartItems[0];
    const serviceId = typeof firstItem?.serviceId === 'object'
      ? firstItem.serviceId._id || firstItem.serviceId.id
      : firstItem?.serviceId || firstItem?._id;

    if (!date || !serviceId) return;

    setLoadingSlots(true);
    setSlotAvailability({});
    setZoneSlotBlockDays(0);
    setNoVendorsInArea(false);
    try {
      const res = await bookingService.getSlotAvailability({
        serviceId,
        date: date.toISOString(),
        lat: addressDetails?.lat,
        lng: addressDetails?.lng,
        brandName: firstItem?.brandName || firstItem?.sectionTitle || firstItem?.brand,
        isConsultation: firstItem?.isConsultation
      });

      if (res?.success) {
        const map = {};
        (res.data?.slots || []).forEach(s => {
          map[s.start] = { available: s.available, freeVendorCount: s.freeVendorCount, blockedByAdmin: !!s.blockedByAdmin };
        });
        setSlotAvailability(map);
        setZoneSlotBlockDays(Number(res.data?.zoneSlotBlocked ? res.data.zoneSlotBlockDays : 0));
        setZoneSlotNotice((res.data?.zoneSlotBlocked || res.data?.zoneSlotClosedSome) ? { message: res.data.zoneSlotMessage || '', reopensOn: res.data.zoneSlotReopensOn || '', reopensAt: res.data.zoneSlotReopensAt || '' } : { message: '', reopensOn: '', reopensAt: '' });
        setNoVendorsInArea(res.data?.zoneResolved === true && res.data?.hasEligibleVendors === false && !res.data?.zoneSlotBlocked);
        if (res.data?.zoneSlotBlocked) setSelectedTime(null);
        // a slot the zone has closed cannot stay picked
        setSelectedTime((t) => (t && map[t]?.blockedByAdmin ? null : t));
      }
    } catch (err) {
      // Non-fatal: leave slots unmarked and let booking creation be the enforcement point.
      console.error('[Checkout] Slot availability lookup failed:', err);
      setSlotAvailability({});
      setZoneSlotBlockDays(0);
      setNoVendorsInArea(false);
    } finally {
      setLoadingSlots(false);
    }
  }, [cartItems, addressDetails]);

  // Refresh whenever the picker opens, or the chosen date / address changes underneath it.
  useEffect(() => {
    if (showTimeSlotModal && selectedDate) {
      refreshSlotAvailability(selectedDate);
    }
  }, [showTimeSlotModal, selectedDate, refreshSlotAvailability]);

  const handleCartClick = () => {
    if (plan) return; // Disable cart click for plan
    navigate('/user/cart');
  };

  // Fetch plan upgrade details if applicable
  const [upgradePreview, setUpgradePreview] = useState(null);
  const isUpgrade = location.state?.isUpgrade;

  useEffect(() => {
    if (plan && isUpgrade) {
      const fetchUpgradeDetails = async () => {
        try {
          const res = await paymentService.getUpgradeDetails(plan.id);
          if (res.success) {
            setUpgradePreview(res.data);
          }
        } catch (error) {
          console.error(error);
          toast.error('Failed to calculate upgrade price');
        }
      };
      fetchUpgradeDetails();
    }
  }, [plan, isUpgrade]);

  const handlePlanPayment = async () => {
    if (onlineDisabled) {
      toast.error('Online payment is not available for this account.');
      return;
    }
    try {
      if (!razorpayLoaded) {
        toast.error('Payment gateway not ready');
        return;
      }

      const response = await paymentService.createPlanOrder(plan.id);
      if (response.success) {
        const { orderId, amount, key } = response.data;

        const options = {
          key,
          amount: amount * 100,
          currency: 'INR',
          name: 'Doormeets',
          description: `Payment for ${plan.name} ${isUpgrade ? '(Upgrade)' : ''}`,
          order_id: orderId,
          handler: async (response) => {
            try {
              await paymentService.verifyPlanPayment({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                planId: plan.id
              });
              toast.success('Subscription activated successfully!');
              navigate('/user/home');
            } catch (e) {
              toast.error('Verification failed');
            }
          },
          prefill: {
            contact: userPhone
          },
          theme: {
            color: themeColors.primary
          }
        };
        const rzp = new window.Razorpay(options);
        rzp.open();
      }
    } catch (error) {
      console.error(error);
      toast.error('Payment initiation failed');
    }
  };

  // Fetch plan and user profile to determine discounts
  useEffect(() => {
    const fetchBenefits = async () => {
      try {
        const [plansRes, userRes] = await Promise.all([
          getPlans(),
          userAuthService.getProfile(), // Ensure we have latest status
        ]);

        if (plansRes.success && userRes.success && userRes.user?.plans?.isActive) {
          const userPlanName = userRes.user.plans.name;
          const activePlan = plansRes.data.find(p => p.name === userPlanName);

          if (activePlan) {
            setPlanBenefits({
              name: activePlan.name,
              freeCategories: activePlan.freeCategories || [],
              freeBrands: activePlan.freeBrands || [],
              freeServices: activePlan.freeServices || []
            });

          }
        }
      } catch (e) {
        console.error('Failed to load plan benefits', e);
      }
    };

    // Only fetch if not a plan purchase (standard checkout)
    if (!plan) {
      fetchBenefits();
    }
  }, [plan]);

  const [planBenefits, setPlanBenefits] = useState({ name: '', freeCategories: [], freeBrands: [], freeServices: [] });

  // Helper to normalize MongoDB IDs (handles strings, objects with _id, and $oid)
  const normalizeId = (id) => {
    if (!id) return null;
    if (typeof id === 'string') return id;
    if (id.$oid) return id.$oid;
    if (id._id) return normalizeId(id._id);
    return String(id);
  };

  // Calculate totals with Plan Benefits
  const calculateItemPrice = (item) => {
    if (plan) return item.price || 0; // Plan purchase

    const itemCatId = normalizeId(item.categoryId);
    const itemBrandId = normalizeId(item.brandId || item.sectionId);
    const itemServiceId = normalizeId(item.serviceId);

    // Check if free
    const isFreeCategory = itemCatId && planBenefits.freeCategories.some(cat => {
      return normalizeId(cat) === itemCatId;
    });

    const isFreeBrand = itemBrandId && planBenefits.freeBrands.some(brand => {
      return normalizeId(brand) === itemBrandId;
    });

    const isFreeService = itemServiceId && planBenefits.freeServices.some(svc => {
      return normalizeId(svc) === itemServiceId;
    });

    if (isFreeCategory || isFreeBrand || isFreeService) {
      return 0;
    }
    return item.price || 0;
  };

  const itemTotalBase = cartItems.reduce((sum, item) => sum + calculateItemPrice(item), 0);

  const evaluateLocalPricing = () => {
    let price = itemTotalBase;
    if (pricingRules.length === 0) return price;

    const formulaRule = pricingRules.find(r => r.ruleType === 'formula');
    const conditionalRules = pricingRules.filter(r => r.ruleType === 'conditional');

    if (formulaRule && formulaRule.formulaString) {
      try {
        let formula = formulaRule.formulaString;
        const vars = { basePrice: itemTotalBase, ...dynamicAnswers };
        Object.keys(vars).forEach(key => {
          const val = parseFloat(vars[key]) || 0;
          const regex = new RegExp(`\\b${key}\\b`, 'g');
          formula = formula.replace(regex, val);
        });
        const safeFormula = formula.replace(/[^0-9\s+\-*/().]/g, '');
        const evaluated = new Function(`return (${safeFormula})`)();
        if (typeof evaluated === 'number' && !isNaN(evaluated)) {
          price = evaluated;
        }
      } catch (e) {
        console.error('Error evaluating local formula:', e);
      }
    }

    conditionalRules.forEach(rule => {
      const userVal = dynamicAnswers[rule.fieldName];
      if (userVal === undefined) return;

      let isMatch = false;
      if (rule.operator === 'equals') {
        isMatch = String(userVal).toLowerCase() === String(rule.value).toLowerCase();
      } else if (rule.operator === 'greater_than') {
        isMatch = parseFloat(userVal) > parseFloat(rule.value);
      } else if (rule.operator === 'less_than') {
        isMatch = parseFloat(userVal) < parseFloat(rule.value);
      }

      if (isMatch) {
        if (rule.priceModifierType === 'add') {
          price += rule.modifierValue;
        } else if (rule.priceModifierType === 'multiply') {
          price *= rule.modifierValue;
        } else if (rule.priceModifierType === 'fixed') {
          price = rule.modifierValue;
        }
      }
    });

    return Math.max(0, price);
  };

  const itemTotal = dynamicFieldsConfig.length > 0 ? evaluateLocalPricing() : itemTotalBase;
  // Calculate savings including Plan Savings
  const totalOriginalPrice = cartItems.reduce((sum, item) => {
    // An item's "original" (pre-discount) price can never be below what it actually costs — a cart line
    // saved with a stale/low originalPrice (e.g. a minute-based item that recorded the minimum price
    // instead of the chosen duration's) would otherwise be billed at that low figure.
    const unitNow = item.unitPrice || (item.price / (item.serviceCount || 1)) || 0;
    const original = Math.max(item.originalPrice || 0, unitNow) * (item.serviceCount || 1);
    // If priced 0, original is huge saving
    return sum + original;
  }, 0);

  const savings = Math.max(0, totalOriginalPrice - itemTotal);

  // Bill Summary is grouped by category (Urban Company style) — one row per category, tap to see
  // that category's own Item Total / Instant / Other Taxes breakdown. Purely a display grouping:
  // uses the exact same per-item `original` figure the flat totalOriginalPrice sum already used
  // (so the rows always add up to the same totalOriginalPrice), and doesn't change what's
  // actually charged — bookingGroupController.js re-derives real categories server-side from
  // each item's Service.categoryId regardless of this client-side grouping.
  const categorySummaries = (() => {
    const groups = {};
    const order = [];
    cartItems.forEach((item) => {
      const key = item.categoryTitle || item.category || 'Other';
      const original = (item.originalPrice || item.unitPrice || (item.price / (item.serviceCount || 1))) * (item.serviceCount || 1);
      if (!groups[key]) {
        groups[key] = { categoryTitle: key, subtotal: 0, items: [] };
        order.push(key);
      }
      groups[key].subtotal += original;
      groups[key].items.push(item);
    });
    return order.map((key) => groups[key]);
  })();

  const taxesAndFee = 0; // GST is already included in the finalCustomerPrice from backend
  // Visited fee logic: if Total is 0 (All free), user might still pay visited fee?
  // User says "no payemtn". So maybe visited fee also waived? Or user pays visited fee?
  // "ask direct servicebooking" -> implies fully free.
  // Convenience fee is now fully removed per user request
  const finalVisitedFee = 0;

  const promoDiscount = appliedPromo ? appliedPromo.discountAmount : 0;
  // Instant markup is charged once PER CATEGORY, same as Minimum Cart Charge —
  // bookingGroupController.js creates one Booking per category for a multi-category cart, and
  // each one now carries its own instant fee (and its own vendor's own share of it), since each
  // category dispatches to a different vendor who does their own separate job. Distinct category
  // count computed the same way minCartByCategory below groups cartItems by categoryId.
  const distinctCategoryCount = (() => {
    const keys = new Set();
    cartItems.forEach((item) => {
      const catDoc = item.categoryId;
      const catId = (catDoc && typeof catDoc === 'object' && catDoc._id) ? String(catDoc._id) : null;
      keys.add(catId || item.categoryTitle || item.category || 'Other');
    });
    return Math.max(1, keys.size);
  })();
  const instantSurcharge = (bookingType === 'instant' && isInstantBookingEnabled) ? instantBookingMarkup * distinctCategoryCount : 0;
  const arrivalBufferHours = instantBookingWindowHours > 0 ? instantBookingWindowHours : 4;
  const arrivalWindowText = `${arrivalBufferHours} hour${arrivalBufferHours === 1 ? '' : 's'}`;
  // Category-wise minimum cart (mirrors userBookingController.createBooking / calculateMinCartCharge
  // exactly, including the `!plan` exemption matching the server's `!usePlanBenefits` check) —
  // display-only preview, the server independently recomputes and enforces this from
  // Category.minCartAmount, never trusting this number from the client.
  //
  // Run PER CATEGORY, not against the combined cart total — matches how the server actually
  // charges it: bookingGroupController.js splits a multi-category cart into one createBooking
  // call per category, so each category's own subtotal is checked against its own minimum
  // independently. Combining every category's items into one total here (as this used to do)
  // could wrongly hide a charge one category actually owes because a different category's items
  // padded out the combined total, or apply the wrong category's threshold entirely. Each cart
  // item's `categoryId` is already the populated category doc (same one minCartAmount/
  // minCartServiceCharge are read from elsewhere on this page), so no extra fetch is needed.
  //
  // No top-up to the minimum: below it, the category's actual subtotal is charged as-is, plus
  // the flat service charge on top — shown as a single "Minimum Cart Charge" row further down.
  const minCartByCategory = (() => {
    if (plan) return [];
    const groups = {};
    const order = [];
    cartItems.forEach((item) => {
      const catDoc = item.categoryId;
      const catId = (catDoc && typeof catDoc === 'object' && catDoc._id) ? String(catDoc._id) : null;
      const key = catId || item.categoryTitle || item.category || 'Other';
      if (!groups[key]) {
        groups[key] = {
          categoryTitle: item.categoryTitle || item.category || 'This category',
          total: 0,
          minCartAmount: (catDoc && typeof catDoc === 'object') ? Number(catDoc.minCartAmount) || 0 : 0,
          minCartServiceCharge: (catDoc && typeof catDoc === 'object') ? Number(catDoc.minCartServiceCharge) || 0 : 0
        };
        order.push(key);
      }
      groups[key].total += calculateItemPrice(item);
    });
    return order.map((key) => {
      const g = groups[key];
      const applies = g.minCartAmount > 0 && g.total < g.minCartAmount;
      // No top-up to the minimum — the category's actual subtotal is charged as-is, plus the
      // flat service charge on top.
      const totalCharge = applies ? g.minCartServiceCharge : 0;
      return { ...g, applies, totalCharge };
    });
  })();
  const minCartApplied = minCartByCategory.some((c) => c.applies);
  const minCartTotalCharge = parseFloat(minCartByCategory.reduce((sum, c) => sum + c.totalCharge, 0).toFixed(2));
  const netBeforeLoyalty = Math.max(0, itemTotal - promoDiscount + taxesAndFee + finalVisitedFee + instantSurcharge + minCartTotalCharge);
  const pointsNeeded = Math.ceil(netBeforeLoyalty / loyaltyRedemptionRate);
  const maxLoyaltyRedeemable = Math.min(loyaltyPoints, pointsNeeded);
  const loyaltyDiscount = useLoyaltyPoints ? (maxLoyaltyRedeemable * loyaltyRedemptionRate) : 0;
  
  const netAfterLoyalty = Math.max(0, netBeforeLoyalty - loyaltyDiscount);
  const walletLimit = parseFloat((netAfterLoyalty * (maxWalletUsagePercentage / 100)).toFixed(2));
  const maxWalletRedeemable = Math.min(walletBalance, walletLimit);
  const parsedWalletInput = parseFloat(walletInputVal) || 0;
  const walletDiscount = useWallet ? Math.max(0, Math.min(parsedWalletInput, maxWalletRedeemable)) : 0;
  
  // The penalty is added after every discount (promo/loyalty/wallet cannot reduce it).
  const totalAmount = Math.max(0, netAfterLoyalty - walletDiscount);

  // Calculate total COD advance amount from cart items if set
  const customCodAdvanceSum = cartItems.reduce((sum, item) => {
    let itemCodAdvance = item.codAdvanceAmount || 0;
    
    if (!itemCodAdvance && item.serviceId) {
      if (item.serviceId.codAdvanceAmount) {
        itemCodAdvance = item.serviceId.codAdvanceAmount;
      } else if (Array.isArray(item.serviceId.packages)) {
        // Find selected package title from dynamicFields (for combo packages)
        const selectedPkgField = item.dynamicFields?.find(f => f.name === 'Selected Package' || f.label === 'Selected Package');
        const targetPkgTitle = selectedPkgField ? selectedPkgField.value : item.title;
        
        // Find matching package by title
        const matchedPkg = item.serviceId.packages.find(pkg => pkg.title === targetPkgTitle);
        if (matchedPkg && matchedPkg.codAdvanceAmount) {
          itemCodAdvance = matchedPkg.codAdvanceAmount;
        }
      }
    }
    
    // Also support checking packageId/comboId directly just in case
    if (!itemCodAdvance) {
      itemCodAdvance = item.packageId?.codAdvanceAmount || item.comboId?.codAdvanceAmount || 0;
    }
    
    const countVal = item.count || item.serviceCount || 1;
    return sum + (itemCodAdvance * countVal);
  }, 0);

  // COD (Pay At Home) is only offered when every item in the cart still has it enabled —
  // admin can disable it per service/package; if any item has it off, only online payment
  // should be shown for this booking (mirrors the backend's COD_DISABLED rejection).
  const isCodAvailable = zonePay.cod && cartItems.every((item) => {
    if (item.codEnabled === false) return false;
    if (item.serviceId) {
      if (Array.isArray(item.serviceId.packages)) {
        const selectedPkgField = item.dynamicFields?.find(f => f.name === 'Selected Package' || f.label === 'Selected Package');
        const targetPkgTitle = selectedPkgField ? selectedPkgField.value : item.title;
        const matchedPkg = item.serviceId.packages.find(pkg => pkg.title === targetPkgTitle);
        if (matchedPkg && matchedPkg.codEnabled === false) return false;
      } else if (item.serviceId.codEnabled === false) {
        return false;
      }
    }
    if (item.packageId?.codEnabled === false || item.comboId?.codEnabled === false) return false;
    return true;
  });

  // If COD was selected but a cart change (or admin disabling it) makes it unavailable,
  // fall back to online payment rather than letting the user submit a disabled method.
  useEffect(() => {
    if (onlineDisabled) {
      if (paymentMethod === 'online') setPaymentMethod('pay_at_home');
      return;
    }
    if (!isCodAvailable && paymentMethod === 'pay_at_home') {
      setPaymentMethod('online');
    }
  }, [isCodAvailable, paymentMethod, onlineDisabled]);

  const baseTotalAmount = netAfterLoyalty;
  // COD (pay at home): the advance admin set on the service (0 = nothing to pay in the app).
  const baseAdvanceAmount = onlineDisabled ? 0 : customCodAdvanceSum;
  const baseRemainingAmount = Math.max(0, baseTotalAmount - baseAdvanceAmount);

  const finalCodAdvanceAmount = Math.max(0, baseAdvanceAmount - walletDiscount);
  const unusedWalletDiscount = Math.max(0, walletDiscount - baseAdvanceAmount);
  const finalCodRemainingAmount = Math.max(0, baseRemainingAmount - unusedWalletDiscount);

  // If payment method is COD, the amount they pay online upfront is the advance amount
  const amountToPay = paymentMethod === 'pay_at_home' ? finalCodAdvanceAmount : totalAmount;

  // Helper for Free Plan Full Breakdown Display
  const displayTax = 0;
  const displayFee = 0;
  const displaySavings = totalAmount === 0 ? (totalOriginalPrice + displayTax + displayFee) : (savings + promoDiscount);

  // Date and time slot helper functions
  const getDates = () => {
    const dates = [];
    const today = new Date();
    for (let i = 0; i < 7; i++) {
      const date = new Date(today);
      date.setDate(today.getDate() + i);
      dates.push(date);
    }
    return dates;
  };

  /**
   * Slots the customer may actually book: the configured window, minus past times, minus any
   * slot where every eligible professional is already occupied. `available` comes from the
   * server (bookingService.getSlotAvailability), which runs the same check booking creation
   * runs — so a slot shown as bookable here will not be refused at payment.
   */
  const getTimeSlots = () => {
    const allSlots = generateDynamicSlots(slotsStartTime, slotsEndTime, slotIntervalGap);

    // If today is selected, filter out past time slots
    const now = new Date();
    const isToday = selectedDate && selectedDate.toDateString() === now.toDateString();

    // Stamp each slot with what the server said about it. Unknown (availability not loaded
    // yet, or the lookup failed) is treated as available — the booking path still enforces it,
    // so a slow or failed check degrades to today's behaviour rather than blocking checkout.
    const withAvailability = (list) => list.map(slot => {
      const info = slotAvailability[slot.value];
      return {
        ...slot,
        isUnavailable: info ? info.available === false : false,
        blockedByAdmin: info ? info.blockedByAdmin === true : false,
        freeVendorCount: info ? info.freeVendorCount : undefined
      };
    });

    // The notice period (instantBookingWindowHours) is counted in OPEN hours only, the same rule the server
    // uses (utils/slotUtils.buildBookingSlots), so a slot shown here is one the server also offers. It can also
    // remove the first slots of tomorrow (open 9-5, 4 h notice, at 5 PM: tomorrow's first slot is 1 PM).
    return withAvailability(filterSlotsByNotice(allSlots, selectedDate || now, instantBookingWindowHours, { start: slotsStartTime, end: slotsEndTime }, now));
  };

  const formatDate = (date) => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return {
      day: days[date.getDay()],
      date: date.getDate(),
    };
  };



  const isDateSelected = (date) => {
    return selectedDate && date.toDateString() === selectedDate.toDateString();
  };

  const isTimeSelected = (time) => {
    return selectedTime === time;
  };

  if (loading) {
    return (
      <div className="min-h-screen pb-32 flex items-center justify-center" style={{ backgroundColor: 'var(--background)' }}>
        <div className="flex flex-col items-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mb-4" style={{ borderColor: themeColors.button }}></div>
          <p style={{ color: 'var(--text-secondary)' }}>Loading checkout details...</p>
        </div>
      </div>
    );
  }

  if (cartItems.length === 0 && currentStep === 'details' && !searchingVendors && !showVendorModal) {
    return (
      <div className="min-h-screen pb-32" style={{ backgroundColor: 'var(--background)' }}>
        <header style={{ backgroundColor: 'var(--background)' }}>
          <div className="px-4 pt-4 pb-3">
            <div className="flex items-center gap-3">
              <button
                onClick={handleBack}
                className="w-9 h-9 rounded-md flex items-center justify-center shadow-sm border border-border-color cursor-pointer transition-colors shrink-0"
                style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
              >
                <FiArrowLeft className="w-5 h-5 text-dark-text" />
              </button>
              <h1 className="text-lg sm:text-xl font-bold" style={{ color: 'var(--text-primary)' }}>Your cart</h1>
            </div>
          </div>
          <div className="border-b" style={{ borderColor: 'var(--border)' }}></div>
        </header>
        <main className="px-4 py-4">
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <FiShoppingCart className="w-16 h-16 mb-4 text-gray-300" style={{ color: 'var(--text-muted)' }} />
            <p className="text-base font-bold mb-1" style={{ color: 'var(--text-primary)' }}>Your cart is empty</p>
            <p className="text-sm font-medium mb-5" style={{ color: 'var(--text-secondary)' }}>Looks like you haven't added anything yet — let's find something for you.</p>
            <button
              type="button"
              onClick={() => navigate('/user/home')}
              className="px-6 py-2.5 rounded-xl text-sm font-bold text-white transition-all active:scale-95 hover:opacity-90 shadow-md cursor-pointer"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              Browse services
            </button>
          </div>
        </main>
      </div>
    );
  }

  const handleSelectBid = async (bidId) => {
    try {
      toast.loading('Confirming partner selection...');
      const response = await bookingService.acceptBid(bidId);
      toast.dismiss();

      if (response.success) {
        toast.success('Partner confirmed!');
        const selectedBid = bids.find(b => b.bidId === bidId);
        setAcceptedVendor(selectedBid);
        setCurrentStep('accepted');

        setTimeout(() => {
          setShowVendorModal(false);
          navigate(`/user/booking-confirmation/${bookingRequest._id}`, { replace: true });
        }, 1500);
      } else {
        toast.error(response.message || 'Failed to select partner');
      }
    } catch (error) {
      toast.dismiss();
      toast.error('Failed to select partner');
    }
  };

  const handleWait = () => {
    if (!bookingRequest?._id || bids.length === 0 || !socket) return;

    // Emit wait request to existing socket context
    socket.emit('user_wait_request', {
      bookingId: bookingRequest._id,
      vendorId: bids[0].vendorId
    });

    toast.success('Wait request sent to partner. Searching for 5 mins.');
  };

  const handleFileUpload = async (fieldName, file) => {
    try {
      setUploadingFiles(prev => ({ ...prev, [fieldName]: true }));
      const { uploadToCloudinary } = await import('../../../../utils/cloudinaryUpload');
      const url = await uploadToCloudinary(file, 'user_bookings');
      if (url) {
        setDynamicAnswers(prev => ({
          ...prev,
          [fieldName]: url
        }));
        toast.success('File uploaded successfully!');
      } else {
        toast.error('Failed to upload file');
      }
    } catch (e) {
      console.error(e);
      toast.error('Upload failed');
    } finally {
      setUploadingFiles(prev => ({ ...prev, [fieldName]: false }));
    }
  };

  const fetchCurrentLocation = (fieldName) => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const coords = `${position.coords.latitude}, ${position.coords.longitude}`;
          setDynamicAnswers(prev => ({ ...prev, [fieldName]: coords }));
          toast.success('Location coordinates captured!');
        },
        (error) => {
          toast.error('Failed to get current location. Please enter manually.');
        }
      );
    } else {
      toast.error('Geolocation is not supported by your browser.');
    }
  };

  return (
    <div className="min-h-screen pb-40" style={{ backgroundColor: 'var(--background)' }}>
      {/* Header */}
      <header className="sticky top-0 z-40 backdrop-blur-xl border-b" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center gap-3">
          <button
            onClick={handleBack}
            className="w-9 h-9 rounded-md flex items-center justify-center shadow-sm border border-border-color cursor-pointer transition-colors shrink-0"
            style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
          >
            <FiArrowLeft className="w-5 h-5 text-dark-text" />
          </button>
          <h1 className="text-lg sm:text-xl font-bold" style={{ color: 'var(--text-primary)' }}>
            {category ? `${category} Checkout` : 'Your cart'}
          </h1>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-4 lg:grid lg:grid-cols-[1fr_380px] lg:gap-8 lg:items-start">
        {/* LEFT COLUMN: Items and Options */}
        <div>
        {/* Savings Banner */}
        {savings > 0 && (
          <div className="bg-green-50 border border-green-100 rounded-2xl p-4 mb-6 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-green-500 rounded-full flex items-center justify-center shrink-0 shadow-lg shadow-green-200">
                <MdStar className="text-white w-6 h-6" />
              </div>
              <div>
                <p className="text-xs font-normal text-green-600 uppercase tracking-wider">Smart Choice!</p>
                <p className="text-sm font-normal text-slate-900">
                  You're saving ₹{savings.toLocaleString('en-IN')}
                </p>
              </div>
            </div>
            <div className="bg-white px-3 py-1 rounded-full shadow-sm border border-green-100">
              <span className="text-[10px] font-normal text-green-600">BEST PRICE</span>
            </div>
          </div>
        )}

        {/* Cart Items */}
        <div className="space-y-4 mb-4">
          {categorySummaries.map((group) => {
            const category = group.categoryTitle;
            const items = group.items;
            const categoryCount = items.reduce((sum, item) => sum + (item.serviceCount || 1), 0);

            const groupedByService = [];
            const serviceMap = {};

            items.forEach((item) => {
              const title = item.card?.title || item.title || '';
              const parts = title.split(' - ');
              const parentTitle = parts[0] || 'Other';
              const variantTitle = parts.slice(1).join(' - ') || null;

              if (!serviceMap[parentTitle]) {
                serviceMap[parentTitle] = {
                  parentTitle,
                  variants: []
                };
                groupedByService.push(serviceMap[parentTitle]);
              }
              serviceMap[parentTitle].variants.push({
                ...item,
                variantTitle
              });
            });

            return (
              <div
                key={category}
                className="rounded-md border overflow-hidden shadow-sm"
                style={{
                  backgroundColor: 'var(--card-bg)',
                  borderColor: 'var(--border)',
                }}
              >
                {/* Category header */}
                <div
                  className="px-3 py-2 sm:px-4 sm:py-3 flex items-center gap-2 border-b"
                  style={{ borderColor: 'var(--border)' }}
                >
                  <FiPackage className="w-3.5 h-3.5 sm:w-4 sm:h-4" style={{ color: 'var(--primary)' }} />
                  <p
                    className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {category}
                  </p>
                  <span
                    className="ml-auto text-[9px] sm:text-[10px] font-semibold"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {categoryCount} {categoryCount === 1 ? 'service' : 'services'}
                  </span>
                </div>

                <div className="flex flex-col">
                  {items.map((item) => {
                    const title = item.card?.title || item.title || '';
                    const parts = title.split(' - ');
                    const parentTitle = parts[0] || 'Service';
                    const variantTitle = parts.slice(1).join(' - ') || 'Standard Option';
                    const itemImage = item.icon || item.image || '';

                    return (
                      <div key={item._id || item.id} className="px-2 py-3 sm:px-4 sm:py-4 flex items-center gap-2 sm:gap-3 bg-transparent border-b last:border-b-0" style={{ borderColor: 'var(--border)' }}>
                        {/* Image */}
                        <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-lg overflow-hidden shrink-0 border flex items-center justify-center bg-gray-50 dark:bg-gray-800" style={{ borderColor: 'var(--border)' }}>
                          {itemImage ? (
                            <img 
                              src={itemImage.startsWith('http') ? itemImage : `${(import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/api$/, '')}${itemImage.startsWith('/') ? '' : '/'}${itemImage}`} 
                              alt={parentTitle} 
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <FiPackage className="w-5 h-5 text-gray-300" />
                          )}
                        </div>

                        {/* Details (Title & Variant) */}
                        <div className="flex-1 min-w-0 pr-1">
                          <h4 className="text-xs sm:text-sm font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
                            {parentTitle}
                          </h4>
                          <p className="text-[10px] sm:text-xs font-semibold mt-1 flex items-start gap-1 leading-tight break-words" style={{ color: 'var(--text-secondary)' }}>
                            <span className="text-red-500 shrink-0 mt-0.5">•</span> 
                            <span className="break-words">{variantTitle}</span>
                          </p>
                        </div>

                        {/* Right Controls */}
                        <div className="flex items-start gap-1 sm:gap-1.5 shrink-0 ml-auto">
                          {/* Quantity + Price stacked */}
                          <div className="flex flex-col items-end gap-1.5">
                            {/* Quantity Counter */}
                            {!item.isPlan && (
                              <div className="flex items-center rounded-md border border-[#B33A35] overflow-hidden" style={{ backgroundColor: 'var(--card-bg)' }}>
                                <button
                                  type="button"
                                  onClick={() => handleQuantityChange(item._id || item.id, -1)}
                                  className="w-4 h-4 flex items-center justify-center text-[#B33A35] hover:bg-[#B33A35]/5 transition-colors font-bold cursor-pointer"
                                >
                                  <FiMinus className="w-2 h-2" />
                                </button>
                                <span className="w-4 text-center text-[9px] font-bold" style={{ color: 'var(--text-primary)' }}>
                                  {item.serviceCount || 1}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleQuantityChange(item._id || item.id, 1)}
                                  className="w-4 h-4 flex items-center justify-center text-[#B33A35] hover:bg-[#B33A35]/5 transition-colors font-bold cursor-pointer"
                                >
                                  <FiPlus className="w-2 h-2" />
                                </button>
                              </div>
                            )}

                            {/* Price */}
                            <span className="text-xs sm:text-sm font-bold text-right" style={{ color: 'var(--text-primary)' }}>
                              {item.isPriceDisclosed === false ? (
                                <span className="text-[9px] font-normal uppercase tracking-tighter px-1 py-0.5 rounded border" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}>Not Disclosed</span>
                              ) : calculateItemPrice(item) === 0 ? (
                                <span className="text-green-600 font-semibold">Free</span>
                              ) : (
                                `₹${((item.unitPrice || (item.price / (item.serviceCount || 1))) * (item.serviceCount || 1)).toLocaleString('en-IN')}`
                              )}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Dynamic Fields Section */}
        {dynamicFieldsConfig.length > 0 && (
          <div className="border rounded-md p-3 sm:p-4 mb-2.5 sm:mb-3 shadow-sm" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            <h3 className="text-sm font-normal mb-4 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <span className="p-1 bg-indigo-50 text-indigo-600 rounded">
                <FiSliders className="w-4 h-4" />
              </span>
              Service Details
            </h3>
            <div className="space-y-4">
              {dynamicFieldsConfig.map((field) => {
                const value = dynamicAnswers[field.name] || '';
                return (
                  <div key={field._id || field.name} className="space-y-1">
                    <label className="block text-xs font-normal" style={{ color: 'var(--text-secondary)' }}>
                      {field.label} {field.isRequired && <span className="text-red-500">*</span>}
                    </label>

                    {/* Render inputs based on type */}
                    {field.fieldType === 'text' && (
                      <input
                        type="text"
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-indigo-500 outline-none"
                        style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      />
                    )}

                    {field.fieldType === 'number' && (
                      <input
                        type="number"
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-indigo-500 outline-none"
                        style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      />
                    )}

                    {field.fieldType === 'textarea' && (
                      <textarea
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-indigo-500 outline-none"
                        style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        rows={3}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      />
                    )}

                    {field.fieldType === 'dropdown' && (
                      <select
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-indigo-500 outline-none"
                        style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      >
                        <option value="" style={{ backgroundColor: 'var(--card-bg)', color: 'var(--text-primary)' }}>Select Option</option>
                        {(field.options || []).map(opt => (
                          <option key={opt} value={opt} style={{ backgroundColor: 'var(--card-bg)', color: 'var(--text-primary)' }}>{opt}</option>
                        ))}
                      </select>
                    )}

                    {field.fieldType === 'radio' && (
                      <div className="flex flex-wrap gap-3 pt-1">
                        {(field.options || []).map(opt => (
                          <label key={opt} className="flex items-center gap-1.5 text-sm cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                            <input
                              type="radio"
                              name={field.name}
                              value={opt}
                              checked={value === opt}
                              onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                            />
                            {opt}
                          </label>
                        ))}
                      </div>
                    )}

                    {field.fieldType === 'checkbox' && (
                      <label className="flex items-center gap-2 py-1 text-sm cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                        <input
                          type="checkbox"
                          checked={!!value}
                          onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.checked }))}
                        />
                        Enable this Option
                      </label>
                    )}

                    {field.fieldType === 'date' && (
                      <input
                        type="date"
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-indigo-500 outline-none"
                        style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      />
                    )}

                    {field.fieldType === 'time' && (
                      <input
                        type="time"
                        className="w-full p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-indigo-500 outline-none"
                        style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                        value={value}
                        onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                        required={field.isRequired}
                      />
                    )}

                    {/* File / Image Uploader with progress indicator */}
                    {(field.fieldType === 'image' || field.fieldType === 'file') && (
                      <div className="flex flex-col gap-2 pt-1">
                        <input
                          type="file"
                          accept={field.fieldType === 'image' ? 'image/*' : '*'}
                          disabled={uploadingFiles[field.name]}
                          onChange={(e) => {
                            if (e.target.files && e.target.files[0]) {
                              handleFileUpload(field.name, e.target.files[0]);
                            }
                          }}
                          className="text-xs text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                        />
                        {uploadingFiles[field.name] && <p className="text-[10px] text-indigo-600 animate-pulse">Uploading file to Cloudinary...</p>}
                        {value && (
                          <div className="flex items-center gap-2 p-1.5 rounded-lg border" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>
                            <span className="text-[10px] text-green-700 font-bold bg-green-50 px-1.5 py-0.5 rounded border border-green-150">UPLOADED</span>
                            <a href={value} target="_blank" rel="noreferrer" className="text-xs text-indigo-600 hover:underline truncate flex-1">{value}</a>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Location Picker */}
                    {field.fieldType === 'location' && (
                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          placeholder="Latitude, Longitude coordinates"
                          className="flex-1 p-2.5 border rounded-xl text-sm focus:ring-1 focus:ring-indigo-500 outline-none"
                          style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                          value={value}
                          onChange={(e) => setDynamicAnswers(prev => ({ ...prev, [field.name]: e.target.value }))}
                          required={field.isRequired}
                        />
                        <button
                          type="button"
                          onClick={() => fetchCurrentLocation(field.name)}
                          className="px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 rounded-xl text-xs font-semibold border border-indigo-150"
                        >
                          Locate Me
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="border rounded-md p-3 sm:p-4 mb-2.5 sm:mb-4" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <FiPhone className="w-5 h-5 text-gray-500" />
              <div>
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{contactDetails.name || JSON.parse(localStorage.getItem('userData'))?.name || 'Verified Customer'}</p>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{contactDetails.phone || userPhone || 'Loading...'}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Address Card (Mobile View Only) */}
        <div className="lg:hidden border rounded-md p-3 mb-2.5 shadow-sm" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
          {(houseNumber || addressDetails) ? (
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <FiHome className="w-5 h-5 text-gray-500 mt-0.5" />
                <div>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Delivery Address</p>
                  <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    {houseNumber ? `${houseNumber}, ` : ''}{address}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddressModal(true)}
                className="text-xs font-bold shrink-0"
                style={{ color: themeColors.button }}
              >
                Edit
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowAddressModal(true)}
              className="w-full py-2.5 bg-red-50/10 text-red-600 border border-red-200/30 rounded-md text-xs font-semibold flex items-center justify-center gap-2"
            >
              <FiHome className="w-3.5 h-3.5" />
              + Add Delivery Address
            </button>
          )}
        </div>

        {/* Time Slot Card (Mobile View Only) */}
        <div className="lg:hidden border rounded-md p-3 mb-2.5 shadow-sm" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <FiClock className="w-5 h-5 text-gray-500 mt-0.5" />
              <div>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Scheduled Time Slot</p>
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                  {bookingType === 'instant' ? (
                    <span className="text-yellow-600 font-semibold flex items-center gap-1">⚡ Instant (Priority)</span>
                  ) : selectedDate ? (() => {
                    const { day, date: dateNum } = formatDate(selectedDate);
                    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                    const month = monthNames[selectedDate.getMonth()];
                    const timeStr = selectedTime && getTimeSlots().find(slot => slot.value === selectedTime)?.display ? ` • ${getTimeSlots().find(slot => slot.value === selectedTime).display}` : '';
                    return `${day}, ${dateNum} ${month}${timeStr}`;
                  })() : (
                    <span className="text-gray-400">Select Date & Time Slot</span>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowTimeSlotModal(true)}
              className="text-xs font-bold shrink-0"
              style={{ color: themeColors.button }}
            >
              {(bookingType === 'instant' || selectedDate) ? 'Edit' : 'Select'}
            </button>
          </div>
        </div>

        {/* Optional GST Number Input with Checkbox Toggle */}
        <div className="border rounded-md p-3 sm:p-4 mb-2.5 sm:mb-4" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
          <label className="flex items-center gap-3 cursor-pointer" htmlFor="gst-checkbox-toggle">
            <input
              id="gst-checkbox-toggle"
              type="checkbox"
              checked={showGstField}
              onChange={(e) => {
                setShowGstField(e.target.checked);
                if (!e.target.checked) setUserGstNumber('');
              }}
              className="w-4 h-4 rounded border-gray-300 accent-indigo-600 cursor-pointer"
            />
            <div className="flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
              <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>I have a GST Number <span className="text-xs font-normal" style={{ color: 'var(--text-secondary)' }}>(for GST invoice)</span></p>
            </div>
          </label>
          {showGstField && (
            <div className="mt-3 pt-3 border-t" style={{ borderColor: 'var(--border)' }}>
              <input
                id="checkout-gst-number"
                type="text"
                placeholder="Enter GSTIN (e.g. 22AAAAA0000A1Z5)"
                value={userGstNumber}
                onChange={(e) => setUserGstNumber(e.target.value.toUpperCase())}
                maxLength={15}
                autoFocus
                className="w-full px-3 py-2 rounded-md border text-sm"
                style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
              />
              {userGstNumber && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(userGstNumber) && (
                <p className="text-xs mt-1" style={{ color: '#f59e0b' }}>Please enter a valid 15-character GSTIN</p>
              )}
            </div>
          )}
        </div>

        {/* Promo Code Application Panel */}
        <div className="border rounded-md p-4 mb-3 shadow-sm" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
          <button
            type="button"
            onClick={() => setShowCouponsModal(true)}
            className="w-full flex items-center justify-between gap-2 mb-3"
          >
            <span className="flex items-center gap-2">
              <span className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg">
                <FiCheckCircle className="w-4 h-4" />
              </span>
              <h3 className="text-sm font-normal" style={{ color: 'var(--text-primary)' }}>Coupons and offers</h3>
            </span>
            <span className="text-xs font-bold" style={{ color: themeColors.button }}>View all ›</span>
          </button>

          {appliedPromo ? (
            <div className="bg-green-50 border border-green-100 rounded-md p-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 bg-green-500 rounded-lg flex items-center justify-center text-white font-normal text-sm shrink-0">
                  %
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-normal tracking-wide uppercase" style={{ color: 'var(--text-primary)' }}>{appliedPromo.code}</span>
                    <span className="text-[10px] font-normal text-green-700 bg-green-100 px-2 py-0.5 rounded-full uppercase">APPLIED</span>
                  </div>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Saved ₹{appliedPromo.discountAmount} extra!
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRemovePromo}
                className="text-xs font-normal text-red-600 hover:text-red-700 hover:underline px-2.5 py-1.5 rounded-lg transition-all"
              >
                Remove
              </button>
            </div>
          ) : (
            <>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Tap "View all" to pick an offer and apply it.
              </p>
              {promoError && (
                <p className="text-xs font-bold text-red-600 flex items-center gap-1 mt-2">
                  <FiInfo className="w-3.5 h-3.5 shrink-0" />
                  {promoError}
                </p>
              )}
            </>
          )}
        </div>

        {/* Wallet Balance Panel — hidden entirely when the user has no wallet balance to use */}
        {walletBalance > 0 && (
          <div className="border rounded-md p-3 sm:p-4 mb-2.5 sm:mb-3 shadow-sm" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            <div className="flex flex-col gap-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="p-2 bg-emerald-50 text-emerald-500 rounded-md shrink-0">
                    <MdAccountBalanceWallet className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>User Wallet Balance</h3>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Available: ₹{walletBalance}
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={useWallet}
                  onChange={(e) => {
                    setUseWallet(e.target.checked);
                    if (!e.target.checked) setWalletInputVal('');
                  }}
                  className="w-4 h-4 rounded border-gray-300 accent-indigo-600 cursor-pointer shrink-0"
                />
              </div>

              {useWallet && (
                <span className="text-[10px] text-gray-400 font-bold bg-slate-50 border px-2.5 py-1 rounded-md self-start">
                  Max Allowed: ₹{maxWalletRedeemable}
                </span>
              )}

              {useWallet && (
                <div className="space-y-2 mt-1">
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">₹</span>
                      <input
                        type="number"
                        min="0"
                        max={maxWalletRedeemable}
                        step="any"
                        placeholder="Enter amount to redeem"
                        value={walletInputVal}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '') {
                            setWalletInputVal('');
                            return;
                          }
                          const num = parseFloat(val);
                          if (num > maxWalletRedeemable) {
                            setWalletInputVal(maxWalletRedeemable.toString());
                            toast.error(`Maximum allowable wallet usage is ₹${maxWalletRedeemable}`);
                          } else if (num < 0) {
                            setWalletInputVal('0');
                          } else {
                            setWalletInputVal(val);
                          }
                        }}
                        className="w-full pl-7 pr-12 py-2.5 border rounded-md text-sm font-semibold placeholder:text-gray-400 focus:outline-hidden focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-all"
                        style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                      />
                      <button
                        type="button"
                        onClick={() => setWalletInputVal(maxWalletRedeemable.toString())}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-emerald-600 bg-emerald-50 hover:bg-emerald-100 px-2 py-1 rounded-lg transition-all"
                      >
                        MAX
                      </button>
                    </div>
                  </div>
                  {walletDiscount > 0 && (
                    <p className="text-xs text-green-600 font-bold pl-1 flex items-center gap-1">
                      <span>✓</span> Deducted from wallet: -₹{walletDiscount}
                    </p>
                  )}
                  <p className="text-[10px] text-slate-400 pl-1">
                    (Max {maxWalletUsagePercentage}% usage per booking: ₹{walletLimit} max)
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Loyalty Points Panel — hidden entirely when the user has no points to use */}
        {loyaltyPoints > 0 && (
          <div className="border rounded-md p-3 sm:p-4 mb-2.5 sm:mb-3 shadow-sm" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="p-2 bg-amber-50 text-amber-500 rounded-md shrink-0">
                  <FiGift className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Loyalty Points</h3>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Balance: {loyaltyPoints} points (1 Point = ₹{loyaltyRedemptionRate})</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={useLoyaltyPoints}
                onChange={(e) => setUseLoyaltyPoints(e.target.checked)}
                className="w-4 h-4 rounded border-gray-300 accent-indigo-600 cursor-pointer shrink-0"
              />
            </div>
            {useLoyaltyPoints && maxLoyaltyRedeemable > 0 && (
              <div className="mt-2.5 pt-2.5 border-t border-dashed flex justify-between text-xs text-green-600 font-medium" style={{ borderColor: 'var(--border)' }}>
                <span>Points to redeem:</span>
                <span>-{maxLoyaltyRedeemable} points (Saved ₹{maxLoyaltyRedeemable * loyaltyRedemptionRate})</span>
              </div>
            )}
          </div>
        )}

        {/* Payment Method is no longer chosen here — it's now a popup (PaymentMethodModal)
            shown right when the customer taps the main CTA button, just before vendor search
            starts. See handleMainCTAClick. */}
        </div>

        {/* RIGHT COLUMN: Sidebar (Sticky on Desktop) */}
        <div className="lg:sticky lg:top-24 space-y-6">
          {/* Booking Type Toggle (Desktop Sidebar View) */}
          <div className="hidden lg:block border rounded-md p-4" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <span>🕒</span> Booking Schedule
            </h3>
            <div className="flex p-1 rounded-[4px] mb-1" style={{ backgroundColor: 'var(--background)', border: '1px solid var(--border)' }}>
              <button
                onClick={() => setBookingType('scheduled')}
                className="flex-1 py-2 text-xs font-normal rounded-md transition-all flex items-center justify-center gap-1.5"
                style={bookingType === 'scheduled' ? { backgroundColor: 'var(--card-bg)', color: 'var(--text-primary)' } : { color: 'var(--text-muted)' }}
              >
                <span>📅</span> Slot Booking
              </button>
              {isInstantBookingEnabled && (
                <button
                  onClick={() => setBookingType('instant')}
                  className="flex-1 py-2 text-xs font-normal rounded-md transition-all flex items-center justify-center gap-1.5"
                  style={bookingType === 'instant'
                    ? { backgroundColor: '#fef9c3', color: '#854d0e', fontWeight: 600 }
                    : { color: 'var(--text-muted)' }}
                >
                  <span className="text-yellow-500">⚡</span> Instant
                  {instantBookingMarkup > 0 && (
                    <span className="text-[9px] font-bold bg-yellow-100 text-yellow-700 px-1 py-0.5 rounded-full">
                      +₹{instantBookingMarkup}
                    </span>
                  )}
                </button>
              )}
            </div>
            {bookingType === 'scheduled' && (
              <p className="text-[10px] text-center font-medium mt-1 mb-1" style={{ color: 'var(--text-muted)' }}>
                📅 Choose date & slot via Edit button below
              </p>
            )}
            {bookingType === 'instant' && isInstantBookingEnabled && (
              <p className="text-[10px] text-center text-yellow-700 font-medium mt-1 mb-1">
                ⚡ Priority Service{showArrivalTime ? `: Your professional will arrive within ${arrivalWindowText}` : ''} · +₹{instantBookingMarkup}
              </p>
            )}

            {/* Address & Slot summary inside sidebar for Desktop */}
            <div className="mt-4 pt-4 border-t" style={{ borderColor: 'var(--border)' }}>
              {(houseNumber || addressDetails) ? (
                <div className="space-y-3">
                  {/* Address info */}
                  <div className="flex items-start gap-2.5">
                    <FiHome className="w-4 h-4 mt-0.5 text-gray-400" />
                    <div className="flex-1 min-w-0">
                      <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Address</p>
                      <p className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                        {houseNumber ? `${houseNumber}, ` : ''}{address || 'Select Address'}
                      </p>
                    </div>
                    <button onClick={() => setShowAddressModal(true)} className="text-xs text-teal-600 font-semibold hover:underline">Edit</button>
                  </div>
                  {/* Time slot info */}
                  {bookingType === 'scheduled' && (
                    <div className="flex items-start gap-2.5">
                      <FiClock className="w-4 h-4 mt-0.5 text-gray-400" />
                      <div className="flex-1 min-w-0">
                        <p className="text-[10px]" style={{ color: 'var(--text-muted)' }}>Slot</p>
                        <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {selectedDate ? (() => {
                            const { day, date: dateNum } = formatDate(selectedDate);
                            const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
                            const month = monthNames[selectedDate.getMonth()];
                            const timeStr = selectedTime && getTimeSlots().find(slot => slot.value === selectedTime)?.display ? ` • ${getTimeSlots().find(slot => slot.value === selectedTime).display}` : '';
                            return `${day}, ${dateNum} ${month}${timeStr}`;
                          })() : (
                            <span className="text-gray-400">Select Date & Time</span>
                          )}
                        </p>
                      </div>
                      <button onClick={() => setShowTimeSlotModal(true)} className="text-xs text-teal-600 font-semibold hover:underline">Edit</button>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  onClick={() => setShowAddressModal(true)}
                  className="w-full py-2 bg-red-50 text-red-600 border border-red-200 rounded-md text-xs font-semibold transition-all"
                >
                  + Add Delivery Address
                </button>
              )}
            </div>
          </div>

        {/* Payment Summary */}
        <div className="border-2 rounded-md p-3 sm:p-4 mb-2.5 sm:mb-4 shadow-sm overflow-hidden relative" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
          {/* Decorative Background for Header */}
          <div className="absolute top-0 left-0 right-0 h-1" style={{ background: themeColors.gradient }}></div>

          <h3 className="text-base font-normal mb-4 flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
            <FiShoppingCart className="w-4 h-4" style={{ color: themeColors.button }} />
            Payment Summary
          </h3>

          <div className="space-y-3">
            {/* One row per category — tap to see that category's Item Total / Instant /
                Other Taxes breakdown. Rows always sum to totalOriginalPrice below. In a
                multi-category checkout, a service/category-scoped promo is attributed directly
                under the ONE category it discounts (appliedPromo.categoryTitle, set only when
                the applyPromo response came back from the categoryGroups path) — never shown as
                a blanket reduction of every category. */}
            {categorySummaries.map((cat) => {
              const isPromoCategory = appliedPromo && appliedPromo.categoryTitle === cat.categoryTitle;
              return (
                <div key={cat.categoryTitle}>
                  <button
                    type="button"
                    onClick={() => setActiveCategoryBreakdown(cat)}
                    className="w-full flex justify-between items-center group"
                  >
                    <span className="text-sm underline decoration-dotted underline-offset-4" style={{ color: 'var(--text-secondary)' }}>
                      {cat.categoryTitle}
                    </span>
                    <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      ₹{cat.subtotal.toLocaleString('en-IN')}
                    </span>
                  </button>
                  {isPromoCategory && (
                    <div className="flex justify-between items-center pl-3 mt-1">
                      <span className="text-xs font-medium text-indigo-600 flex items-center gap-1">
                        <span className="bg-indigo-50 text-indigo-600 text-[9px] font-black px-1.5 py-0.5 rounded uppercase">{appliedPromo.code}</span>
                        applied on this category
                      </span>
                      <span className="text-xs font-bold text-indigo-600">-₹{appliedPromo.discountAmount.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Discount Line */}
            {savings > 0 && (
              <div className="flex justify-between items-center">
                <span className="text-sm font-medium text-green-600">Plan/Item Discount</span>
                <span className="text-sm font-medium text-green-600">-₹{savings.toLocaleString('en-IN')}</span>
              </div>
            )}

            {/* Promo Discount Line — only for a promo with no single category to attribute it
                to (a cart-wide promo). When appliedPromo.categoryTitle IS set, the exact same
                code + amount was already shown right above under that category's row (the
                "applied on this category" line in categorySummaries.map) — rendering this line
                too duplicated the discount amount on screen twice for one single deduction
                (Total Payable itself was always correct; only the display repeated it). Used to
                hide just the code badge here to "avoid duplicating", which left the amount line
                itself still duplicated — hide the whole line instead. */}
            {appliedPromo && !appliedPromo.categoryTitle && (
              <div className="flex justify-between items-center">
                <span className="text-sm font-medium text-indigo-600 flex items-center gap-1">
                  <span className="bg-indigo-50 text-indigo-600 text-[10px] font-black px-1.5 py-0.5 rounded uppercase">{appliedPromo.code}</span>
                  Promo Discount
                </span>
                <span className="text-sm font-bold text-indigo-600">-₹{appliedPromo.discountAmount.toLocaleString('en-IN')}</span>
              </div>
            )}

            {/* Upgrade Credit (for plan upgrades) */}
            {upgradePreview && upgradePreview.credit > 0 && (
              <div className="flex justify-between items-center text-green-600">
                <span className="text-sm font-medium">Plan Credit</span>
                <span className="text-sm font-bold">-₹{upgradePreview.credit.toLocaleString('en-IN')}</span>
              </div>
            )}

            {/* Pending penalty (set by admin) — has to be paid before the booking */}
            {pendingPenalty > 0 && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                <p className="text-sm font-bold text-red-700">Pending penalty: ₹{pendingPenalty.toLocaleString('en-IN')}</p>
                <p className="text-xs text-red-600 mt-0.5">Please pay this penalty first. You can book a service right after paying it.</p>
                <button type="button" onClick={handlePayPenalty} disabled={payingPenalty}
                  className="mt-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:opacity-60">
                  {payingPenalty ? 'Please wait…' : `Pay ₹${pendingPenalty.toLocaleString('en-IN')} penalty`}
                </button>
              </div>
            )}

            {/* Loyalty Points Discount Row */}
            {loyaltyDiscount > 0 && (
              <div className="flex justify-between items-center text-green-600">
                <span className="text-sm font-medium">Loyalty Discount</span>
                <span className="text-sm font-bold">-₹{loyaltyDiscount.toLocaleString('en-IN')}</span>
              </div>
            )}

            {/* Wallet Balance Discount Row */}
            {walletDiscount > 0 && (
              <div className="flex justify-between items-center text-green-600">
                <span className="text-sm font-medium">Wallet Discount</span>
                <span className="text-sm font-bold">-₹{walletDiscount.toLocaleString('en-IN')}</span>
              </div>
            )}

            {/* Instant Booking Surcharge */}
            {instantSurcharge > 0 && (
              <div>
                <div className="flex justify-between items-center" style={{ color: 'var(--text-primary)' }}>
                  <span className="text-sm font-medium flex items-center gap-1">
                    <span className="text-yellow-500">⚡</span> Instant Booking Fee
                  </span>
                  <span className="text-sm font-bold text-yellow-600">+₹{instantSurcharge.toLocaleString('en-IN')}</span>
                </div>
                {distinctCategoryCount > 1 && (
                  <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                    ₹{instantBookingMarkup} × {distinctCategoryCount} categories — each professional gets their own instant fee
                  </p>
                )}
              </div>
            )}

            {/* Minimum Cart Charge — one combined line summing every category that's below its
                own minimum (see minCartByCategory above), no separate "top-up" row per category.
                Below a category's minimum, that category's items are billed at that minimum plus
                its own flat service fee. Hidden once every category already meets its minimum. */}
            {minCartApplied && (
              <div>
                <div className="flex justify-between items-center" style={{ color: 'var(--text-primary)' }}>
                  <span className="text-sm font-medium">Minimum Cart Charge</span>
                  <span className="text-sm font-bold">+₹{minCartTotalCharge.toLocaleString('en-IN')}</span>
                </div>
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>
                  {minCartByCategory.filter((c) => c.applies).length > 1
                    ? `${minCartByCategory.filter((c) => c.applies).map((c) => `${c.categoryTitle} needs ₹${c.minCartAmount.toLocaleString('en-IN')}`).join(', ')}. Add more items to skip these charges.`
                    : `This category needs a minimum cart of ₹${(minCartByCategory.find((c) => c.applies)?.minCartAmount || 0).toLocaleString('en-IN')}. Add more items to skip this charge.`}
                </p>
              </div>
            )}

            {/* Divider */}
            <div className="border-t pt-4 mt-2" style={{ borderColor: 'var(--border)' }}>
              <div className="flex justify-between items-center">
                <span className="text-sm font-normal" style={{ color: 'var(--text-primary)' }}>Total Payable</span>
                <div className="flex flex-col items-end">
                  {totalAmount === 0 ? (
                    <>
                      <span className="text-xs font-medium text-gray-400 line-through">
                        ₹{Math.round(totalOriginalPrice + displayTax + displayFee).toLocaleString('en-IN')}
                      </span>
                      <span className="text-lg font-normal text-green-600">FREE</span>
                    </>
                  ) : (
                    <span className="text-lg font-normal" style={{ color: 'var(--text-primary)' }}>
                      ₹{totalAmount.toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
              </div>

              {paymentMethod === 'pay_at_home' && totalAmount > 0 && finalCodAdvanceAmount > 0 && (
                <div className="mt-3 pt-3 border-t border-dashed border-gray-200 dark:border-zinc-800 space-y-1.5 text-xs text-right">
                  <div className="flex justify-between text-gray-500 dark:text-gray-450">
                    <span>Pay Online (Advance):</span>
                    <span className="font-bold text-gray-900 dark:text-gray-150">₹{finalCodAdvanceAmount.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-gray-550 dark:text-gray-450 font-bold">
                    <span>Pay at Home (COD):</span>
                    <span className="text-red-600">₹{finalCodRemainingAmount.toLocaleString('en-IN')}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Important Note regarding Base Price */}
        <div className="bg-blue-50/10 border border-blue-100/30 rounded-md p-3 sm:p-4 mb-2.5 sm:mb-4 flex items-start gap-3 sm:gap-4 shadow-sm">
          <div className="bg-blue-100/20 p-2 rounded-full shrink-0 mt-0.5">
            <FiInfo className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h4 className="text-sm font-normal text-blue-600 mb-1">
              {cancellationPolicyConfig?.checkoutNoteTitle || 'Note'}
            </h4>
            <p className="text-sm leading-relaxed font-medium" style={{ color: 'var(--text-secondary)' }}>
              {cancellationPolicyConfig?.checkoutNoteDesc || 'This is a base booking cost. Additional service cost is decided by the partner after service bill preparation.'}
            </p>
          </div>
        </div>

        {/* Free Plan Benefit Card */}
        {totalAmount === 0 && (
          <div className="bg-linear-to-br from-green-50/10 to-emerald-100/10 border border-green-200/30 rounded-md p-5 mb-4 relative overflow-hidden">
            <div className="flex items-start gap-4 z-10 relative">
              <div className="bg-green-500 rounded-full p-2 shadow-lg shadow-green-200 shrink-0">
                <FiCheckCircle className="w-6 h-6 text-white" />
              </div>
              <div>
                <h3 className="text-base font-normal text-green-600 mb-1">Covered by {planBenefits.name}</h3>
                <p className="text-sm leading-relaxed font-medium opacity-90" style={{ color: 'var(--text-secondary)' }}>
                  You save <span className="font-normal">₹{Math.round(totalOriginalPrice + displayTax + displayFee).toLocaleString('en-IN')}</span> on this booking!
                  Your plan covers all costs.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Dynamic Cancellation Policy (Only if enabled and set by admin) */}
        {cancellationPolicyConfig?.showCheckoutPolicy && cancellationPolicyConfig?.checkoutPolicyText?.trim() && (
          <div className="border rounded-md p-2.5 sm:p-3 mb-2.5 sm:mb-3" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            <h3 className="text-sm font-normal mb-1.5" style={{ color: 'var(--text-primary)' }}>
              {cancellationPolicyConfig?.checkoutPolicyTitle || 'Cancellation policy'}
            </h3>
            <ClampedText
              text={cancellationPolicyConfig?.checkoutPolicyText}
              lines={4}
              className="text-xs leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
              linkColor={themeColors.button}
            />
            {cancellationPolicyConfig?.checkoutPolicyShowLink !== false && (
              <button
                type="button"
                onClick={() => navigate('/user/cancellation-policy')}
                className="text-sm font-medium hover:underline cursor-pointer"
                style={{ color: themeColors.button }}
              >
                Read cancellation policy
              </button>
            )}
          </div>
        )}

        {/* Desktop Direct Action Button inside Sidebar */}
        <div className="hidden lg:block">
          <button
            onClick={plan ? handlePlanPayment :
              (houseNumber || addressDetails) ?
                (currentStep === 'payment' ? handlePayment : handleMainCTAClick) :
                handleProceed}
            disabled={searchingVendors}
            className="w-full text-white py-3 rounded-md text-sm font-semibold transition-colors disabled:opacity-50 shadow-lg shadow-teal-500/30"
            style={{ backgroundColor: themeColors.button }}
          >
            {searchingVendors ? 'Searching for partners...' :
              currentStep === 'payment' ? (totalAmount === 0 ? 'Confirm Booking (Free)' : (paymentMethod === 'online' ? 'Proceed to Pay' : 'Confirm Booking')) :
                plan ? 'Proceed to Payment' :
                  bookingType === 'instant' ? '⚡ Book Instantly Now' :
                    (selectedDate && selectedTime ?
                      'Select Payment Method' :
                      (houseNumber || addressDetails) ? 'Select Date & Time Slot' : 'Add address to proceed')}
          </button>
        </div>
        </div>
      </main>

      {/* Bottom Action Button (Mobile View Only) */}
      <div className="fixed bottom-0 left-0 right-0 z-50 border-t lg:hidden" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)' }}>

        <div className="p-2.5" style={{ paddingBottom: 'var(--bottom-bar-pb)' }}>
          <button
            onClick={plan ? handlePlanPayment :
              (houseNumber || addressDetails) ?
                (currentStep === 'payment' ? handlePayment : handleMainCTAClick) :
                handleProceed}
            disabled={searchingVendors}
            className="w-full text-white py-2 rounded-md text-xs font-semibold transition-colors disabled:opacity-50 shadow-lg shadow-teal-500/30"
            style={{ backgroundColor: themeColors.button }}
          >
            {searchingVendors ? 'Searching for partners...' :
              currentStep === 'payment' ? (totalAmount === 0 ? 'Confirm Booking (Free)' : (paymentMethod === 'online' ? 'Proceed to Pay' : 'Confirm Booking')) :
                plan ? 'Proceed to Payment' :
                  bookingType === 'instant' ? '⚡ Book Instantly Now' :
                    (selectedDate && selectedTime ?
                      'Select Payment Method' :
                      (houseNumber || addressDetails) ? 'Select Date & Time Slot' : 'Add address to proceed')}
          </button>
        </div>
      </div>

      {/* Live Booking Status Card (Visible when minimized) */}
      <LiveBookingCard key={bookingRequest?._id || 'default'} />

      {/* Vendor Search Modal */}
      <VendorSearchModal
        isOpen={showVendorModal}
        onClose={() => {
          setShowVendorModal(false);
          if (currentStep === 'accepted') {
            setCurrentStep('payment');
          } else if (currentStep === 'failed') {
            setCurrentStep('details');
          }
        }}
        currentStep={currentStep}
        failureMessage={searchFailureMessage}
        acceptedVendor={acceptedVendor}
        bids={bids}
        onSelectBid={handleSelectBid}
        onWait={handleWait}
        onRetry={() => {
          setBids([]);
          setSearchFailureMessage('');
          handleSearchVendors();
        }}
        onCancelSearch={handleCancelSearch}
        bookingDeadline={bookingRequest?.biddingDeadline}
        bookingCreatedAt={bookingRequest?.createdAt}
        maxSearchTimeMinutes={maxSearchTimeMinutes}
        backgroundBookings={groupBookings.filter((b) => String(b._id) !== String(bookingRequest?._id))}
      />

      {/* Contact Details Edit Modal */}
      {showContactModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl p-6 shadow-xl animate-scale-in border" style={{ backgroundColor: 'var(--card-bg)', borderColor: 'var(--border)' }}>
            <h3 className="text-base font-bold mb-4" style={{ color: 'var(--text-primary)' }}>Update Contact Details</h3>
            <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>These details will be used for this booking only.</p>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold uppercase" style={{ color: 'var(--text-muted)' }}>Name</label>
                <input
                  type="text"
                  value={contactDetails.name}
                  onChange={(e) => setContactDetails(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full mt-1 p-3 border rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
                  style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                  placeholder="Enter name"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase" style={{ color: 'var(--text-muted)' }}>Phone Number</label>
                <div className="flex gap-2">
                  <span className="p-3 border rounded-xl font-medium select-none" style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-muted)' }}>+91</span>
                  <input
                    type="tel"
                    maxLength={10}
                    value={contactDetails.phone?.replace('+91', '')?.replace(/^\+91/, '') || ''}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '');
                      setContactDetails(prev => ({ ...prev, phone: val }));
                    }}
                    className="w-full p-3 border rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
                    style={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--text-primary)' }}
                    placeholder="9999999999"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  onClick={() => setShowContactModal(false)}
                  className="py-3 rounded-xl font-bold transition-colors"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    if (contactDetails.name.length < 2) {
                      toast.error('Please enter a valid name');
                      return;
                    }
                    if (!contactDetails.phone || contactDetails.phone.length < 10) {
                      toast.error('Please enter a valid 10-digit phone number');
                      return;
                    }
                    setShowContactModal(false);
                  }}
                  className="py-3 rounded-xl font-bold text-white shadow-lg shadow-teal-500/30 active:scale-95 transition-all"
                  style={{ backgroundColor: themeColors.button }}
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Address Selection Modal */}
      <AddressSelectionModal
        isOpen={showAddressModal}
        onClose={() => setShowAddressModal(false)}
        address={address}
        houseNumber={houseNumber}
        onHouseNumberChange={setHouseNumber}
        onSave={handleAddressSave}
      />

      {/* Time Slot Modal */}
      <TimeSlotModal
        isOpen={showTimeSlotModal}
        onClose={() => setShowTimeSlotModal(false)}
        selectedDate={selectedDate}
        selectedTime={selectedTime}
        onDateSelect={setSelectedDate}
        onTimeSelect={setSelectedTime}
        onSave={handleTimeSlotSave}
        getDates={getDates}
        getTimeSlots={getTimeSlots}
        formatDate={formatDate}
        isDateSelected={isDateSelected}
        isTimeSelected={isTimeSelected}
        instantBookingWindowHours={instantBookingWindowHours}
        loadingSlots={loadingSlots}
        noVendorsInArea={noVendorsInArea}
        zoneSlotBlockDays={zoneSlotBlockDays}
        zoneSlotNotice={zoneSlotNotice}
        bookingType={bookingType}
        setBookingType={setBookingType}
        isInstantBookingEnabled={isInstantBookingEnabled}
        instantBookingMarkup={instantBookingMarkup}
      />

      {/* Category Bill Breakdown Modal */}
      <CategoryBillBreakdownModal
        isOpen={!!activeCategoryBreakdown}
        onClose={() => setActiveCategoryBreakdown(null)}
        categoryTitle={activeCategoryBreakdown?.categoryTitle || ''}
        subtotal={activeCategoryBreakdown?.subtotal || 0}
        // If a promo/coupon discount is attributed to THIS exact category (appliedPromo.categoryTitle
        // only gets set when the server actually resolved the code against this category — see
        // applyPromo's categoryGroups path), show it as its own line rather than silently folding
        // it into subtotal, so it's visible here the same way it already is in Payment Summary.
        discountAmount={
          appliedPromo && appliedPromo.categoryTitle === activeCategoryBreakdown?.categoryTitle
            ? appliedPromo.discountAmount
            : 0
        }
        discountCode={
          appliedPromo && appliedPromo.categoryTitle === activeCategoryBreakdown?.categoryTitle
            ? appliedPromo.code
            : ''
        }
        // Instant fee is one flat charge for the whole checkout (see instantSurcharge above),
        // charged server-side only on the FIRST category's booking — attribute it to that same
        // first category here too, rather than showing it on every category's own breakdown
        // (which would make it look like it was charged once per category all over again).
        instantFee={categorySummaries[0]?.categoryTitle === activeCategoryBreakdown?.categoryTitle ? instantSurcharge : 0}
        minCartCharge={
          minCartByCategory.find((c) => c.categoryTitle === activeCategoryBreakdown?.categoryTitle)?.totalCharge || 0
        }
        gstPercentage={gstPercentage}
        commissionPercentage={commissionPercentage}
      />

      {/* Coupons & Offers List Modal */}
      <CouponsListModal
        isOpen={showCouponsModal}
        onClose={() => setShowCouponsModal(false)}
        applying={promoLoading}
        coords={{ lat: addressDetails?.lat, lng: addressDetails?.lng }}
        // Only a real promo code (never a gift voucher, which this modal doesn't list at all)
        // shows as "Applied" here.
        appliedCode={appliedPromo?.source === 'promo' ? appliedPromo.code : null}
        onApply={(code) => {
          handleApplyPromo(code);
          setShowCouponsModal(false);
        }}
      />

      {/* Payment Method Modal — shown right before vendor search starts (see handleMainCTAClick) */}
      <PaymentMethodModal
        isOpen={showPaymentMethodModal}
        onClose={() => setShowPaymentMethodModal(false)}
        paymentMethod={paymentMethod}
        setPaymentMethod={setPaymentMethod}
        isCodAvailable={isCodAvailable}
        onlineDisabled={onlineDisabled}
        finalCodAdvanceAmount={finalCodAdvanceAmount}
        finalCodRemainingAmount={finalCodRemainingAmount}
        onConfirm={handleSearchVendors}
      />
    </div>
  );
};

export default Checkout;

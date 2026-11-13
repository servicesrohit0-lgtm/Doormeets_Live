import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import { FiArrowLeft, FiClock, FiEdit2, FiMapPin, FiPackage } from 'react-icons/fi';
import { toast } from 'react-hot-toast';

import { useAdminCreateBookingDraft } from '../../../../hooks/useAdminCreateBookingDraft';
import { adminSelfBookingService } from '../../../../services/adminSelfBookingService';
import { adminBookingService } from '../../../../services/adminBookingService';
import { adminUserService } from '../../../../services/adminUserService';
import { categoryService, zoneService } from '../../../../services/catalogService';
import { isInstantBookingEnabledForZone } from '../../../../utils/instantBookingAvailability';
import { getSettings } from '../../services/settingsService';
import api from '../../../../services/api';
import { generateDynamicSlots, filterSlotsByNotice } from '../../../../utils/timeSlotUtils';
import {
  deriveServiceIdFromCart,
  parseLocationForBooking,
  resolvePincodeFromCoords,
  isValidPincode,
  isValidIndianPhone,
  isValidUserName,
  sanitizeIndianPhone,
  sanitizeUserName,
  coerceCoord,
  getCartTotals
} from '../../../../utils/adminCreateBookingDraft';

import AddressSelectionModal from '../../../user/pages/Checkout/components/AddressSelectionModal';
import TimeSlotModal from '../../../user/pages/Checkout/components/TimeSlotModal';
import VendorSearchModal from '../../../user/pages/Checkout/components/VendorSearchModal';

export default function AdminCreateSelfCheckout() {
  const navigate = useNavigate();
  const location = useLocation();
  const selectedCategoryName = location.state?.category || null;
  const { draft, hydrated, patchDraft, clearDraft, discardPersistedDraft } = useAdminCreateBookingDraft();

  const [loading, setLoading] = useState(false);
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [showTimeSlotModal, setShowTimeSlotModal] = useState(false);
  const [selectedDateObj, setSelectedDateObj] = useState(null);

  const [dynamicFieldsConfig, setDynamicFieldsConfig] = useState([]);
  const [uploadingFiles, setUploadingFiles] = useState({});
  const [slotAvailability, setSlotAvailability] = useState({});
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [noVendorsInArea, setNoVendorsInArea] = useState(false);

  const [showVendorModal, setShowVendorModal] = useState(false);
  const [currentStep, setCurrentStep] = useState('details');
  const [bookingRequest, setBookingRequest] = useState(null);
  const [acceptedVendor, setAcceptedVendor] = useState(null);
  const [bids, setBids] = useState([]);
  const [searchingVendors, setSearchingVendors] = useState(false);

  const [isInstantBookingEnabled, setIsInstantBookingEnabled] = useState(true);
  const [instantBookingConfig, setInstantBookingConfig] = useState(null);
  const [instantBookingMarkup, setInstantBookingMarkup] = useState(99);
  const [instantBookingWindowHours, setInstantBookingWindowHours] = useState(4);
  const [showArrivalTime, setShowArrivalTime] = useState(true);
  const [slotsStartTime, setSlotsStartTime] = useState('09:00 AM');
  const [slotsEndTime, setSlotsEndTime] = useState('09:00 PM');
  const [slotIntervalGap, setSlotIntervalGap] = useState(60);
  const [maxSearchTimeMinutes, setMaxSearchTimeMinutes] = useState(1);
  // Category-wise minimum cart (Category.minCartAmount / minCartServiceCharge) — same charge
  // userBookingController.createBooking applies for a normal user checkout. adminCreateSelfBookingForUser
  // impersonates the user and calls that exact same function, so the backend already enforces
  // this for admin-created bookings; this state only powers the preview below so the admin sees
  // the real total before submitting instead of being surprised by it afterwards.
  // Keyed by lowercased category title. A multi-category checkout has to price each category
  // against ITS OWN minimum, so this is a map rather than the single pair it used to be.
  const [minCartConfigByCategory, setMinCartConfigByCategory] = useState({});

  const prevServiceIdRef = useRef(null);
  const leavingForManageRef = useRef(false);

  const allCartItems = draft.cartItems || [];
  const cartItems = useMemo(() => {
    if (!selectedCategoryName) return allCartItems;
    const target = selectedCategoryName.toLowerCase().trim();
    return allCartItems.filter((item) => {
      const label = (item.categoryTitle || item.category || 'Other').toLowerCase().trim();
      return label === target;
    });
  }, [allCartItems, selectedCategoryName]);

  const primaryCartItem = cartItems[0] || null;
  const serviceId = useMemo(() => deriveServiceIdFromCart(cartItems), [cartItems]);
  const dynamicAnswers = draft.dynamicAnswers || {};
  const displayPhone = sanitizeIndianPhone(draft.userPhone);
  const displayName = sanitizeUserName(draft.userName);
  const bookingType = draft.bookingType === 'instant' ? 'instant' : 'scheduled';
  const { itemCount, total, originalTotal, savings } = useMemo(() => getCartTotals(cartItems), [cartItems]);
  const instantSurcharge = (bookingType === 'instant' && isInstantBookingEnabled) ? Number(instantBookingMarkup) || 0 : 0;

  // No category in the route state means "Book All": every category in the draft cart checks out
  // together and the server turns it into one booking per category.
  const isGroupMode = !selectedCategoryName;

  // One vendor can only take a booking that is entirely their own category. "Book All" mode with
  // a cart that holds a single category is still such a booking, so it must be assignable too.
  const distinctCategoryCount = useMemo(
    () => new Set(cartItems.map((item) => (item.categoryTitle || item.category || 'Other').toLowerCase().trim())).size,
    [cartItems]
  );
  const canAssignOne = distinctCategoryCount <= 1;

  // Who gets the request: every eligible vendor nearby ('broadcast', the default) or one vendor
  // the admin picks ('single'). Single only applies to a one-category booking.
  const [dispatchMode, setDispatchMode] = useState('broadcast');
  const [eligibleVendors, setEligibleVendors] = useState([]);
  const [eligibleVendorsLoading, setEligibleVendorsLoading] = useState(false);
  const [eligibleVendorsNote, setEligibleVendorsNote] = useState('');
  const [assignVendorId, setAssignVendorId] = useState('');
  const dispatchLat = draft.addressDetails?.lat;
  const dispatchLng = draft.addressDetails?.lng;

  useEffect(() => {
    if (dispatchMode !== 'single' || !canAssignOne || !serviceId) return undefined;
    if (coerceCoord(dispatchLat) == null || coerceCoord(dispatchLng) == null) {
      setEligibleVendors([]);
      setEligibleVendorsNote('Pin the exact address on the map first, then the matching vendors will load here.');
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        setEligibleVendorsLoading(true);
        const res = await adminSelfBookingService.getEligibleVendors({
          serviceId,
          lat: dispatchLat,
          lng: dispatchLng,
          brandName: primaryCartItem?.sectionTitle || '',
          isConsultation: !!primaryCartItem?.isConsultation
        });
        if (cancelled) return;
        const list = res?.vendors || [];
        setEligibleVendors(list);
        setEligibleVendorsNote(
          list.length === 0
            ? (res?.message || `No approved vendor covers this service${res?.zone?.name ? ` in ${res.zone.name}` : ' at this address'}.`)
            : ''
        );
        setAssignVendorId((prev) => (list.some((v) => String(v._id) === String(prev)) ? prev : ''));
      } catch (err) {
        if (!cancelled) {
          setEligibleVendors([]);
          setEligibleVendorsNote(err?.response?.data?.message || 'Could not load vendors. Try again.');
        }
      } finally {
        if (!cancelled) setEligibleVendorsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [dispatchMode, canAssignOne, serviceId, dispatchLat, dispatchLng, primaryCartItem?.sectionTitle, primaryCartItem?.isConsultation]);

  // One bucket per category — this is the same split the server performs, so the preview below
  // shows the customer's real per-booking numbers instead of one blended figure.
  const categoryBuckets = useMemo(() => {
    const buckets = new Map();
    for (const item of cartItems) {
      const title = item.categoryTitle || item.category || 'Other';
      const key = title.toLowerCase().trim();
      if (!buckets.has(key)) buckets.set(key, { key, title, items: [], subtotal: 0 });
      const bucket = buckets.get(key);
      bucket.items.push(item);
      const unit = item.unitPrice || (item.price / (item.serviceCount || 1));
      bucket.subtotal = parseFloat((bucket.subtotal + unit * (item.serviceCount || 1)).toFixed(2));
    }
    return [...buckets.values()];
  }, [cartItems]);

  // Mirrors calculateMinCartCharge (Backend/utils/minCartPricing.js) exactly — display-only, the
  // server independently recomputes and enforces this from Category.minCartAmount. No separate
  // "top-up" line: below its minimum, a category is billed at that minimum plus the flat service
  // charge. Each booking is judged against its own minimum; the rows are then summed for the one
  // combined amount the customer pays. The instant surcharge stays a single per-checkout fee.
  const minCartRows = useMemo(() => categoryBuckets.map((bucket) => {
    const cfg = minCartConfigByCategory[bucket.key] || {};
    const minAmount = Number(cfg.minCartAmount) || 0;
    const applied = minAmount > 0 && bucket.subtotal < minAmount;
    const gap = applied ? parseFloat((minAmount - bucket.subtotal).toFixed(2)) : 0;
    const charge = applied ? (Number(cfg.minCartServiceCharge) || 0) : 0;
    return { ...bucket, minCartAmount: minAmount, applied, totalCharge: parseFloat((gap + charge).toFixed(2)) };
  }), [categoryBuckets, minCartConfigByCategory]);

  const minCartTotalCharge = parseFloat(
    minCartRows.reduce((sum, r) => sum + r.totalCharge, 0).toFixed(2)
  );
  // Penalty already on this customer's account (set in Users). createBooking adds it to the booking
  // for whoever places it — admin included — so the admin must see it in the payable too.
  const [customerPenalty, setCustomerPenalty] = useState(0);
  useEffect(() => {
    if (!isValidIndianPhone(draft.userPhone)) { setCustomerPenalty(0); return undefined; }
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await adminUserService.lookupCustomerByPhone(sanitizeIndianPhone(draft.userPhone));
        if (!cancelled) setCustomerPenalty(res?.found ? Math.max(0, Number(res.customer?.penalty) || 0) : 0);
      } catch {
        if (!cancelled) setCustomerPenalty(0);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [draft.userPhone]);

  const payableTotal = total + instantSurcharge + minCartTotalCharge + customerPenalty;

  useEffect(() => {
    if (!instantBookingConfig) return undefined;
    let alive = true;
    const resolveZone = async () => {
      const lat = coerceCoord(draft.addressDetails?.lat);
      const lng = coerceCoord(draft.addressDetails?.lng);
      const city = draft.addressDetails?.city || '';
      let zoneId = '';
      if (lat != null && lng != null) {
        try {
          const result = await zoneService.resolveByCoordinates(lat, lng, city);
          if (result?.success && result.zone?.id) zoneId = String(result.zone.id);
        } catch { /* the server remains authoritative if the address cannot be resolved here */ }
      } else if (city) {
        try {
          const result = await zoneService.resolveByCity(city);
          if (result?.success && result.zone?.id) zoneId = String(result.zone.id);
        } catch {}
      }
      if (!alive) return;
      const enabled = isInstantBookingEnabledForZone(instantBookingConfig, zoneId, city);
      setIsInstantBookingEnabled(enabled);
      if (!enabled && draft.bookingType === 'instant') patchDraft({ bookingType: 'scheduled' });
    };
    resolveZone();
    return () => { alive = false; };
  }, [instantBookingConfig, draft.addressDetails?.lat, draft.addressDetails?.lng, draft.bookingType, patchDraft]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await getSettings();
        if (!mounted || !res?.success || !res.settings) return;
        const s = res.settings;
        setInstantBookingConfig(s);
        setInstantBookingMarkup(s.instantBookingMarkup ?? 99);
        setInstantBookingWindowHours(s.instantBookingWindowHours ?? 4);
        setShowArrivalTime(s.showArrivalTime !== false);
        setSlotsStartTime(s.slotsStartTime || '09:00 AM');
        setSlotsEndTime(s.slotsEndTime || '09:00 PM');
        setSlotIntervalGap(s.slotIntervalGap || 60);
        setMaxSearchTimeMinutes(Math.max(1, Math.round((s.waveDuration || 60) / 60)));
      } catch (err) {
        console.error('[AdminCreateSelfCheckout] Failed to load slot settings:', err);
      }
    })();
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The draft cart is built client-side from public catalog picks (AdminLocationServicePicker),
  // so its categoryId is a bare id string, never the populated Category doc — unlike the user
  // checkout page, which gets it pre-populated from the cart API. categoryService.getAll() is the
  // admin's own category list (already includes minCartAmount/minCartServiceCharge), matched by
  // id first and falling back to title for older draft items saved before categoryId existed.
  //
  // One fetch covers every category in the cart, so a multi-category checkout still costs a
  // single request no matter how many categories it holds.
  const categoryLookupKey = categoryBuckets
    .map((b) => `${b.key}:${b.items[0]?.categoryId || ''}`)
    .join('|');
  useEffect(() => {
    let mounted = true;
    if (categoryBuckets.length === 0) {
      setMinCartConfigByCategory({});
      return;
    }
    (async () => {
      try {
        const res = await categoryService.getAll();
        if (!mounted || !res?.success) return;
        const list = res.categories || [];
        const next = {};
        for (const bucket of categoryBuckets) {
          const bucketCategoryId = bucket.items[0]?.categoryId || null;
          const match = list.find((c) => String(c.id) === String(bucketCategoryId))
            || list.find((c) => (c.title || '').toLowerCase().trim() === bucket.key);
          next[bucket.key] = {
            minCartAmount: Number(match?.minCartAmount) || 0,
            minCartServiceCharge: Number(match?.minCartServiceCharge) || 0
          };
        }
        setMinCartConfigByCategory(next);
      } catch (err) {
        console.error('[AdminCreateSelfCheckout] Failed to load category min-cart config:', err);
      }
    })();
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoryLookupKey]);

  useEffect(() => {
    if (!hydrated || leavingForManageRef.current) return;
    if (currentStep !== 'details' || searchingVendors || showVendorModal) return;
    if (!cartItems.length) {
      navigate('/admin/bookings/create-self/cart', { replace: true });
    }
  }, [hydrated, cartItems.length, navigate, currentStep, searchingVendors, showVendorModal]);

  useEffect(() => {
    if (draft.scheduledDate) {
      setSelectedDateObj(new Date(`${draft.scheduledDate}T00:00:00.000Z`));
    }
  }, [draft.scheduledDate]);

  const canSubmit = useMemo(() => {
    const base = (
      isValidUserName(draft.userName) &&
      isValidIndianPhone(draft.userPhone) &&
      cartItems.length > 0 &&
      serviceId &&
      draft.addressLine1?.trim().length >= 5 &&
      isValidPincode(draft.pincode)
    );
    if (!base) return false;
    if (bookingType === 'instant' && isInstantBookingEnabled) return true;
    return Boolean(
      draft.scheduledDate &&
      draft.scheduledTime?.trim() &&
      draft.timeSlotStart?.trim() &&
      draft.timeSlotEnd?.trim()
    );
  }, [draft, cartItems.length, serviceId, bookingType, isInstantBookingEnabled]);

  const refreshSlotAvailability = useCallback(async (date) => {
    if (!date || !serviceId) return;

    setLoadingSlots(true);
    try {
      const res = await adminSelfBookingService.getSlotAvailability({
        serviceId,
        date: date.toISOString(),
        lat: coerceCoord(draft.addressDetails?.lat),
        lng: coerceCoord(draft.addressDetails?.lng),
        brandName: primaryCartItem?.sectionTitle || primaryCartItem?.brandName,
        isConsultation: primaryCartItem?.isConsultation
      });

      if (res?.success) {
        const map = {};
        (res.data?.slots || []).forEach(s => {
          map[s.start] = { available: s.available, freeVendorCount: s.freeVendorCount };
        });
        setSlotAvailability(map);
        setNoVendorsInArea(res.data?.zoneResolved === true && res.data?.hasEligibleVendors === false);
      } else {
        setSlotAvailability({});
        setNoVendorsInArea(false);
      }
    } catch (err) {
      console.error('[AdminCreateSelfCheckout] Slot availability lookup failed:', err);
      setSlotAvailability({});
      setNoVendorsInArea(false);
    } finally {
      setLoadingSlots(false);
    }
  }, [serviceId, draft.addressDetails, primaryCartItem]);

  const getDates = useCallback(() => {
    const dates = [];
    const today = new Date();
    for (let i = 0; i < 7; i++) {
      const date = new Date(today);
      date.setDate(today.getDate() + i);
      dates.push(date);
    }
    return dates;
  }, []);

  const getTimeSlots = useCallback(() => {
    const allSlots = generateDynamicSlots(slotsStartTime, slotsEndTime, slotIntervalGap);
    const now = new Date();
    const isToday = selectedDateObj && selectedDateObj.toDateString() === now.toDateString();

    const withAvailability = (list) => list.map(slot => {
      const info = slotAvailability[slot.value];
      return {
        ...slot,
        isUnavailable: info ? info.available === false : false,
        freeVendorCount: info ? info.freeVendorCount : undefined
      };
    });

    // notice period counted in open hours only (same rule as the customer app and the server)
    return withAvailability(filterSlotsByNotice(allSlots, selectedDateObj || now, instantBookingWindowHours, { start: slotsStartTime, end: slotsEndTime }, now));
  }, [selectedDateObj, slotAvailability, slotsStartTime, slotsEndTime, slotIntervalGap, instantBookingWindowHours]);

  const formatDate = useCallback((date) => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return { day: days[date.getDay()], date: date.getDate() };
  }, []);

  const isDateSelected = useCallback((date) => {
    return selectedDateObj && date.toDateString() === selectedDateObj.toDateString();
  }, [selectedDateObj]);

  const isTimeSelected = useCallback((time) => draft.selectedTimeSlot === time, [draft.selectedTimeSlot]);

  const handleAddressSave = async (savedHouseNumber, locationObj) => {
    setShowAddressModal(false);
    if (!locationObj) return;

    const parsed = parseLocationForBooking(locationObj) || {};
    let resolvedPincode = parsed.pincode;
    const lat = coerceCoord(locationObj.lat);
    const lng = coerceCoord(locationObj.lng);

    if (!isValidPincode(resolvedPincode) && lat != null && lng != null) {
      resolvedPincode = await resolvePincodeFromCoords(lat, lng);
    }

    patchDraft({
      addressLine1: parsed.addrLine1,
      addressLine2: savedHouseNumber || '',
      city: parsed.city,
      state: parsed.state,
      pincode: resolvedPincode,
      addressDetails: {
        ...locationObj,
        lat,
        lng,
        addressLine1: parsed.addrLine1,
        addressLine2: savedHouseNumber || '',
        pincode: resolvedPincode,
        city: parsed.city,
        state: parsed.state
      }
    });

    if (!isValidPincode(resolvedPincode)) {
      toast.error('Pincode not found — please enter pincode manually');
    }
  };

  const handleTimeSlotSave = (date, time) => {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;

    const slot = getTimeSlots().find(s => s.value === time);

    patchDraft({
      scheduledDate: dateStr,
      selectedTimeSlot: time,
      timeSlotStart: time,
      timeSlotEnd: slot?.end || '',
      scheduledTime: slot?.displayRange || slot?.display || time
    });
    setSelectedDateObj(date);
    setShowTimeSlotModal(false);
  };

  const handleOpenTimeSlotModal = () => {
    if (!serviceId) return toast.error('No service in cart');
    if (!draft.addressLine1 || !draft.pincode) return toast.error('Please confirm address first');
    if (coerceCoord(draft.addressDetails?.lat) == null || coerceCoord(draft.addressDetails?.lng) == null) {
      return toast.error('Please select address from modal (lat/lng required).');
    }
    setShowTimeSlotModal(true);
  };

  useEffect(() => {
    if (!showTimeSlotModal) return;
    if (!selectedDateObj || !serviceId) return;
    refreshSlotAvailability(selectedDateObj);
  }, [showTimeSlotModal, selectedDateObj, refreshSlotAvailability, serviceId]);

  useEffect(() => {
    let mounted = true;
    const run = async () => {
      if (!serviceId) return;
      try {
        const detailsRes = await api.get(`/public/services/${serviceId}/dynamic-details`);
        if (!mounted) return;
        if (detailsRes?.data?.success) {
          const fields = (detailsRes.data.fields || []).filter(f => f.showToUser !== false);
          setDynamicFieldsConfig(fields);

          const initialAnswers = {};
          fields.forEach(f => {
            initialAnswers[f.name] = draft.dynamicAnswers?.[f.name] ?? f.defaultValue ?? '';
          });
          patchDraft({ dynamicAnswers: initialAnswers });
        } else {
          setDynamicFieldsConfig([]);
        }
      } catch (e) {
        console.error('[AdminCreateSelfCheckout] Failed to load dynamic fields:', e);
        setDynamicFieldsConfig([]);
      }
    };
    run();
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceId]);

  useEffect(() => {
    if (!hydrated) return;
    if (prevServiceIdRef.current !== null && prevServiceIdRef.current !== serviceId) {
      patchDraft({
        selectedTimeSlot: '',
        scheduledTime: '',
        timeSlotStart: '',
        timeSlotEnd: ''
      });
    }
    prevServiceIdRef.current = serviceId;
  }, [serviceId, hydrated, patchDraft]);

  const handleFileUpload = async (fieldName, file) => {
    try {
      setUploadingFiles(prev => ({ ...prev, [fieldName]: true }));
      const { uploadToCloudinary } = await import('../../../../utils/cloudinaryUpload');
      const url = await uploadToCloudinary(file, 'user_bookings');
      if (url) {
        patchDraft({ dynamicAnswers: { ...dynamicAnswers, [fieldName]: url } });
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
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = `${position.coords.latitude}, ${position.coords.longitude}`;
        patchDraft({ dynamicAnswers: { ...dynamicAnswers, [fieldName]: coords } });
        toast.success('Location coordinates captured!');
      },
      () => toast.error('Failed to get current location. Enter manually.')
    );
  };

  const goToManage = useCallback((bookingId) => {
    if (!bookingId || leavingForManageRef.current) return;
    leavingForManageRef.current = true;
    const all = draft.cartItems || [];
    const remainingItems = all.filter((item) => {
      const label = (item.categoryTitle || item.category || 'Other').toLowerCase().trim();
      return selectedCategoryName ? label !== selectedCategoryName.toLowerCase().trim() : false;
    });
    if (remainingItems.length > 0) {
      patchDraft({
        cartItems: remainingItems,
        serviceId: deriveServiceIdFromCart(remainingItems),
        selectedTimeSlot: '',
        scheduledTime: '',
        timeSlotStart: '',
        timeSlotEnd: ''
      });
    } else {
      discardPersistedDraft();
      clearDraft();
    }
    setShowVendorModal(false);
    navigate(`/admin/bookings/${bookingId}/manage`, { replace: true });
  }, [clearDraft, discardPersistedDraft, draft.cartItems, selectedCategoryName, patchDraft, navigate]);

  const handleProceed = async () => {
    if (!isValidUserName(draft.userName)) {
      toast.error('Please enter customer name');
      return;
    }
    if (!isValidIndianPhone(draft.userPhone)) {
      toast.error('Please enter a valid 10-digit user phone');
      return;
    }
    if (!draft.addressLine1?.trim() || !isValidPincode(draft.pincode)) {
      setShowAddressModal(true);
      return;
    }
    if (coerceCoord(draft.addressDetails?.lat) == null || coerceCoord(draft.addressDetails?.lng) == null) {
      toast.error('Please pin the exact location on map so nearby vendors can be found');
      setShowAddressModal(true);
      return;
    }
    if (bookingType !== 'instant' && (!draft.scheduledTime?.trim() || !draft.timeSlotStart?.trim())) {
      setShowTimeSlotModal(true);
      return;
    }
    if (!canSubmit) {
      toast.error('Please fill all required fields');
      return;
    }
    if (dispatchMode === 'single' && canAssignOne && !assignVendorId) {
      toast.error('Choose the vendor to assign, or switch back to Broadcast');
      return;
    }

    try {
      setShowVendorModal(true);
      setCurrentStep('searching');
      setSearchingVendors(true);
      setBids([]);
      setAcceptedVendor(null);
      setLoading(true);

      const isInstant = bookingType === 'instant' && isInstantBookingEnabled;
      const now = new Date();
      const scheduledDateIso = isInstant
        ? now.toISOString()
        : new Date(`${draft.scheduledDate}T00:00:00.000Z`).toISOString();

      const dynamicFieldsPayload = Object.keys(dynamicAnswers).map(key => {
        const field = dynamicFieldsConfig.find(f => f.name === key);
        return {
          fieldId: field?._id || field?.id,
          name: key,
          label: field?.label || key,
          value: dynamicAnswers[key]
        };
      });

      const bookedItems = cartItems.map((item) => {
        const qty = item.serviceCount || 1;
        const unit = Number(item.unitPrice) || (Number(item.price) / qty) || 0;
        return {
          // Per-line service/category identity. The server re-reads each line's Service to derive
          // the sub-categories a booking needs (so it only reaches vendors who cover all of them)
          // and, in a multi-category checkout, to decide which booking the line belongs to.
          // Without it the group controller cannot split the cart at all.
          serviceId: typeof item.serviceId === 'object'
            ? (item.serviceId?._id || item.serviceId?.id)
            : item.serviceId,
          categoryId: item.categoryId || null,
          categoryTitle: item.categoryTitle || item.category || '',
          categoryIcon: item.categoryIcon || item.icon || null,
          brandName: item.sectionTitle || item.brandName || '',
          brandIcon: item.sectionIcon || null,
          selectedVariants: item.selectedVariants || [],
          card: {
            ...(item.card || {}),
            title: item.card?.title || item.title,
            subtitle: item.card?.subtitle || item.description || '',
            price: unit,
            originalPrice: item.originalPrice || item.card?.originalPrice || null,
            imageUrl: item.card?.imageUrl || item.icon || ''
          },
          quantity: qty
        };
      });

      const cartDynamicFields = primaryCartItem?.dynamicFields || [];
      const mergedDynamicFields = [
        ...cartDynamicFields,
        ...dynamicFieldsPayload.filter(df => !cartDynamicFields.some(c => c.name === df.name))
      ];

      const payload = {
        userName: displayName,
        userPhone: displayPhone,
        serviceId,
        address: {
          type: 'home',
          addressLine1: draft.addressLine1.trim(),
          addressLine2: draft.addressLine2?.trim() ? draft.addressLine2.trim() : undefined,
          // A manually-dropped map pin (no Places reverse-geocode result) can legitimately come
          // back with no city/state — leave them blank rather than saving the literal words
          // "City"/"State" as if they were real data (that junk used to print straight onto the
          // customer's tax invoice).
          city: draft.city?.trim() || undefined,
          state: draft.state?.trim() || undefined,
          pincode: draft.pincode.trim(),
          lat: coerceCoord(draft.addressDetails?.lat),
          lng: coerceCoord(draft.addressDetails?.lng)
        },
        scheduledDate: scheduledDateIso,
        scheduledTime: isInstant ? 'ASAP' : draft.scheduledTime.trim(),
        timeSlot: isInstant
          ? { start: 'Now', end: `${instantBookingWindowHours > 0 ? instantBookingWindowHours : 4} hour${(instantBookingWindowHours > 0 ? instantBookingWindowHours : 4) === 1 ? '' : 's'}` }
          : {
              start: draft.timeSlotStart.trim(),
              end: draft.timeSlotEnd.trim()
            },
        bookingType: isInstant ? 'instant' : 'scheduled',
        paymentMethod: 'pay_at_home',
        // Send item total only — createBooking adds instant markup server-side.
        amount: total > 0 ? total : undefined,
        basePrice: (originalTotal > 0 ? originalTotal : total) || undefined,
        discount: savings || 0,
        tax: 0,
        visitationFee: 0,
        applyWallet: false,
        redeemLoyaltyPoints: false,
        isConsultation: !!primaryCartItem?.isConsultation,
        serviceCategory: selectedCategoryName || primaryCartItem?.categoryTitle || draft.selectedCategory?.title || 'General',
        categoryIcon: primaryCartItem?.categoryIcon || null,
        brandName: primaryCartItem?.sectionTitle || '',
        brandIcon: primaryCartItem?.sectionIcon || null,
        bookedItems,
        dynamicFields: mergedDynamicFields,
        // Only sent for "assign to one vendor"; omitted = broadcast to all eligible vendors.
        ...(dispatchMode === 'single' && canAssignOne && assignVendorId ? { assignVendorId } : {})
      };

      // Group mode splits the cart into one booking per category server-side; single-category
      // checkout keeps using the original endpoint and response shape.
      // A one-vendor assignment is always a single booking, so it uses the single endpoint even
      // when the page was opened in "Book All" mode with a one-category cart.
      const assigningOne = dispatchMode === 'single' && canAssignOne && !!assignVendorId;
      const res = (isGroupMode && !assigningOne)
        ? await adminSelfBookingService.createSelfBookingGroupForUser(payload)
        : await adminSelfBookingService.createSelfBookingForUser(payload);

      if (!res?.success && !res?._id && !res?.data?._id) {
        toast.error(res?.message || 'Failed to create booking');
        setShowVendorModal(false);
        setSearchingVendors(false);
        setCurrentStep('details');
        return;
      }

      // The group endpoint answers with `bookings[]`; everything downstream tracks the first one,
      // exactly as it always tracked the single booking.
      const createdBookings = Array.isArray(res.bookings) && res.bookings.length > 0 ? res.bookings : null;
      const created = createdBookings ? createdBookings[0] : (res.data || res.booking || res);
      const bookingId = created._id || res?._id;
      if (!bookingId) {
        toast.error('Booking created but bookingId not found in response');
        setShowVendorModal(false);
        setSearchingVendors(false);
        setCurrentStep('details');
        return;
      }

      setBookingRequest(created);
      // Remove only the checked-out category items from draft cart
      const all = draft.cartItems || [];
      const remainingItems = all.filter((item) => {
        const label = (item.categoryTitle || item.category || 'Other').toLowerCase().trim();
        return selectedCategoryName ? label !== selectedCategoryName.toLowerCase().trim() : false;
      });
      if (remainingItems.length > 0) {
        patchDraft({
          cartItems: remainingItems,
          serviceId: deriveServiceIdFromCart(remainingItems),
          selectedTimeSlot: '',
          scheduledTime: '',
          timeSlotStart: '',
          timeSlotEnd: ''
        });
      } else {
        discardPersistedDraft();
      }

      const immediateStatus = String(created.status || '').toLowerCase();
      if (created.vendorId && (immediateStatus === 'accepted' || immediateStatus === 'assigned')) {
        setCurrentStep('accepted');
        setAcceptedVendor({
          ...(typeof created.vendorId === 'object' ? created.vendorId : {}),
          price: created.finalAmount || payableTotal,
          distance: 'Nearby',
          estimatedTime: '15-30 min'
        });
        setSearchingVendors(false);
        setTimeout(() => goToManage(bookingId), 1500);
      } else if (immediateStatus === 'pending_admin' || res.noVendorsFound) {
        toast.error('No nearby vendors found for this location — booking sent to admin queue');
        goToManage(bookingId);
      } else {
        setCurrentStep('waiting');
      }
    } catch (e) {
      if (e.response?.status === 409 && e.response?.data?.code === 'SLOT_UNAVAILABLE') {
        toast.error(e.response.data.message || 'That time slot is fully booked. Please choose another.');
        setSearchingVendors(false);
        setShowVendorModal(false);
        setCurrentStep('details');
        patchDraft({ selectedTimeSlot: '', scheduledTime: '', timeSlotStart: '', timeSlotEnd: '' });
        setShowTimeSlotModal(true);
        return;
      }
      console.error('Admin self-booking create error:', e);
      toast.error(e?.response?.data?.message || e.message || 'Failed to create booking');
      setShowVendorModal(false);
      setSearchingVendors(false);
      setCurrentStep('details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentStep !== 'waiting' || !bookingRequest?._id) return;

    const socketUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\/api$/, '') || 'http://localhost:5000';
    const adminToken = localStorage.getItem('adminAccessToken')
      || sessionStorage.getItem('adminAccessToken')
      || localStorage.getItem('accessToken');
    const socket = io(socketUrl, {
      auth: { token: adminToken },
      transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
      socket.emit('join_tracking', bookingRequest._id);
    });
    if (socket.connected) {
      socket.emit('join_tracking', bookingRequest._id);
    }

    const onAccepted = (data) => {
      if (String(data.bookingId) !== String(bookingRequest._id)) return;
      const vendorData = {
        id: data.vendor?.id,
        name: data.vendor?.name || 'Vendor',
        businessName: data.vendor?.businessName || 'Service Provider',
        rating: 4.8,
        distance: 'Nearby',
        estimatedTime: '15-20 mins',
        price: bookingRequest.finalAmount || bookingRequest.amount || payableTotal
      };
      setAcceptedVendor(vendorData);
      setCurrentStep('accepted');
      setSearchingVendors(false);
      toast.success(`${vendorData.businessName} accepted!`);
      setTimeout(() => goToManage(bookingRequest._id), 1500);
    };

    socket.on('booking_accepted', onAccepted);
    socket.on('booking_updated', (data) => {
      if (String(data.bookingId) !== String(bookingRequest._id)) return;
      const status = String(data.status || '').toLowerCase();
      if (status === 'no_vendors' || status === 'rejected' || status === 'cancelled') {
        setSearchingVendors(false);
        setCurrentStep('failed');
        toast.error(data.message || 'No vendors available at the moment.');
      } else if (status === 'pending_admin') {
        toast.success('No vendor accepted — booking sent to admin queue');
        goToManage(bookingRequest._id);
      } else if (status === 'accepted' || status === 'assigned') {
        onAccepted({ bookingId: data.bookingId, vendor: data.vendor || data.vendorId || {} });
      }
    });
    socket.on('new_bid_received', (data) => {
      if (String(data.bookingId) !== String(bookingRequest._id)) return;
      setBids((prev) => {
        if (prev.some(b => b.bidId === data.bidId)) return prev;
        return [...prev, {
          id: data.bidId,
          bidId: data.bidId,
          vendorId: data.vendor?.id,
          name: data.vendor?.name,
          businessName: data.vendor?.businessName,
          rating: data.vendor?.rating,
          price: data.price,
          distance: data.vendor?.distance || 'Nearby',
          estimatedTime: '15-30 min'
        }];
      });
      toast.success(`New quote from ${data.vendor?.businessName || 'vendor'}!`, { icon: '💰' });
    });

    const pollInterval = setInterval(async () => {
      try {
        const response = await adminBookingService.getBookingById(bookingRequest._id);
        const booking = response?.data || response?.booking;
        if (!booking) return;
        const status = String(booking.status || '').toLowerCase();
        if (status === 'no_vendors' || status === 'rejected' || status === 'cancelled') {
          setSearchingVendors(false);
          setCurrentStep('failed');
        } else if (status === 'pending_admin') {
          setSearchingVendors(false);
          setCurrentStep('accepted');
          toast.success('No vendor accepted — booking sent to admin queue');
          goToManage(bookingRequest._id);
        } else if (status === 'accepted' || status === 'assigned') {
          const vendor = booking.vendorId;
          if (vendor) {
            setAcceptedVendor({
              id: vendor._id || vendor.id,
              name: vendor.name,
              businessName: vendor.businessName,
              price: booking.finalAmount || payableTotal
            });
            setCurrentStep('accepted');
            setSearchingVendors(false);
            setTimeout(() => goToManage(bookingRequest._id), 1500);
          }
        }
      } catch (err) {
        console.error('[AdminCheckout] Polling error:', err);
      }
    }, 2000);

    return () => {
      clearInterval(pollInterval);
      socket.disconnect();
    };
  }, [currentStep, bookingRequest, goToManage, total]);

  const handleCancelSearch = async () => {
    try {
      if (bookingRequest?._id) {
        await adminBookingService.cancelBooking(bookingRequest._id, 'Admin cancelled vendor search');
      }
    } catch (err) {
      console.error('[AdminCheckout] Cancel search error:', err);
    } finally {
      setSearchingVendors(false);
      setCurrentStep('details');
      setShowVendorModal(false);
      setBookingRequest(null);
      setAcceptedVendor(null);
      setBids([]);
    }
  };

  const handleSelectBid = async (bidId) => {
    const selectedBid = bids.find(b => b.bidId === bidId);
    if (!selectedBid?.vendorId || !bookingRequest?._id) {
      toast.error('Vendor details missing for this quote');
      return;
    }
    try {
      toast.loading('Assigning vendor...');
      await adminBookingService.assignVendor(bookingRequest._id, selectedBid.vendorId);
      toast.dismiss();
      toast.success('Vendor assigned');
      setAcceptedVendor(selectedBid);
      setCurrentStep('accepted');
      setTimeout(() => goToManage(bookingRequest._id), 1500);
    } catch (error) {
      toast.dismiss();
      toast.error(error?.message || 'Failed to assign vendor');
    }
  };

  if (!hydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#f8fafc' }}>
        <div className="text-sm text-gray-500 animate-pulse">Loading checkout...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-8" style={{ background: '#f8fafc' }}>
      <div className="sticky top-0 z-30 bg-white border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/admin/bookings/create-self/cart')}
            className="p-2 rounded-full border border-gray-200 hover:bg-gray-50"
          >
            <FiArrowLeft className="w-5 h-5 text-gray-700" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold text-gray-900">Checkout</h1>
              {selectedCategoryName && (
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {selectedCategoryName}
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500">
              COD booking for {displayName || 'user'}{displayPhone ? ` · ${displayPhone}` : ''}
            </p>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto p-4 md:p-6 space-y-4">
        {/* Address */}
        <div className="bg-white rounded-2xl border border-gray-200 p-4 md:p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-gray-800 flex items-center gap-2">
              <FiMapPin className="text-indigo-600" /> Delivery Address
            </h2>
            <button
              type="button"
              onClick={() => setShowAddressModal(true)}
              className="text-xs font-bold text-indigo-600 flex items-center gap-1"
            >
              <FiEdit2 className="w-3.5 h-3.5" /> Change
            </button>
          </div>
          <p className="text-sm text-gray-800 font-medium">{draft.addressLine1}</p>
          <p className="text-xs text-gray-500 mt-1">Pincode: {draft.pincode}</p>
        </div>

        {/* Schedule */}
        <div className="bg-white rounded-2xl border border-gray-200 p-4 md:p-5 shadow-sm">
          <h2 className="text-sm font-bold text-gray-800 flex items-center gap-2 mb-3">
            <FiClock className="text-indigo-600" /> Booking Schedule
          </h2>
          <div className="flex p-1 rounded-xl mb-3 bg-gray-50 border border-gray-200">
            <button
              type="button"
              onClick={() => patchDraft({ bookingType: 'scheduled' })}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${bookingType === 'scheduled' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}
            >
              Slot Booking
            </button>
            {isInstantBookingEnabled && (
              <button
                type="button"
                onClick={() => patchDraft({ bookingType: 'instant' })}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${bookingType === 'instant' ? 'bg-yellow-50 text-yellow-800 shadow-sm' : 'text-gray-500'}`}
              >
                Instant
                {instantBookingMarkup > 0 ? (
                  <span className="ml-1 text-[9px] font-bold bg-yellow-100 text-yellow-700 px-1 py-0.5 rounded-full">
                    +₹{instantBookingMarkup}
                  </span>
                ) : null}
              </button>
            )}
          </div>

          {bookingType === 'instant' && isInstantBookingEnabled ? (
            <p className="text-sm text-yellow-800 bg-yellow-50 border border-yellow-100 rounded-xl px-4 py-3">
              Priority service{showArrivalTime ? ` — arrives within ${instantBookingWindowHours > 0 ? instantBookingWindowHours : 4} hour${(instantBookingWindowHours > 0 ? instantBookingWindowHours : 4) === 1 ? '' : 's'}` : ''}.
              {instantBookingMarkup > 0 ? ` +₹${instantBookingMarkup} surcharge.` : ''}
            </p>
          ) : (
            <>
              {draft.scheduledTime ? (
                <div className="rounded-xl bg-indigo-50 border border-indigo-100 px-4 py-3 mb-3">
                  <p className="text-sm font-semibold text-indigo-900">{draft.scheduledTime}</p>
                  <p className="text-xs text-indigo-700 mt-0.5">{draft.scheduledDate}</p>
                </div>
              ) : (
                <p className="text-sm text-gray-500 mb-3">Pick a date and time slot for this booking.</p>
              )}
              <button
                type="button"
                onClick={handleOpenTimeSlotModal}
                className="w-full py-3 rounded-xl font-bold text-white"
                style={{ backgroundColor: '#4f46e5' }}
              >
                {draft.scheduledTime ? 'Change Time Slot' : 'Pick Time Slot'}
              </button>
            </>
          )}
        </div>

        {/* Cart items */}
        <div className="bg-white rounded-2xl border border-gray-200 p-4 md:p-5 shadow-sm">
          <h2 className="text-sm font-bold text-gray-800 flex items-center gap-2 mb-3">
            <FiPackage className="text-indigo-600" /> Services
          </h2>
          <div className="space-y-3">
            {cartItems.map((item, idx) => (
              <div key={`${item.serviceId}-${idx}`} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900">{item.card?.title || item.title}</p>
                  {item.selectedVariants?.length > 0 && (
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {item.selectedVariants.map(v => v.title).join(', ')}
                    </p>
                  )}
                  <p className="text-xs text-gray-500 mt-0.5">Qty {item.serviceCount || 1}</p>
                </div>
                <p className="text-sm font-bold text-gray-900 shrink-0">
                  {(item.price || 0) > 0 ? `₹${item.price}` : 'On visit'}
                </p>
              </div>
            ))}
          </div>
          <div className="border-t border-gray-100 mt-3 pt-3 space-y-2 text-sm">
            <div className="flex justify-between text-gray-600">
              <span>Price ({itemCount} {itemCount === 1 ? 'item' : 'items'})</span>
              <span>{total > 0 ? `₹${total}` : 'Price on visit'}</span>
            </div>
            {savings > 0 && (
              <div className="flex justify-between text-green-600">
                <span>Discount</span>
                <span>-₹{savings}</span>
              </div>
            )}
            {instantSurcharge > 0 && (
              <div className="flex justify-between text-yellow-700 font-semibold">
                <span>Instant booking fee</span>
                <span>+₹{instantSurcharge}</span>
              </div>
            )}
            {customerPenalty > 0 && (
              <div>
                <div className="flex justify-between text-red-600 font-semibold">
                  <span>Previous penalty (customer)</span>
                  <span>+₹{customerPenalty}</span>
                </div>
                <p className="text-xs text-gray-500">
                  This customer has a pending penalty. It is added to this booking and goes 100% to the platform.
                </p>
              </div>
            )}
            {minCartRows.filter((r) => r.applied).map((row) => (
              <div key={row.key}>
                <div className="flex justify-between text-gray-700">
                  <span>Minimum cart charge{minCartRows.length > 1 ? ` · ${row.title}` : ''}</span>
                  <span>+₹{row.totalCharge}</span>
                </div>
                <p className="text-xs text-gray-500">
                  {row.title} needs a minimum cart of ₹{row.minCartAmount}. Add more items to skip this charge.
                </p>
              </div>
            ))}
            <div className="flex justify-between font-bold text-gray-900 pt-2 border-t border-gray-100">
              <span>Total payable</span>
              <span>
                {payableTotal > 0 ? `₹${payableTotal}` : 'Price on visit'}
                {total === 0 && instantSurcharge > 0 ? ` + visit price` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Dispatch — who receives the request */}
        <div className="bg-white rounded-2xl border border-gray-200 p-4 md:p-5 shadow-sm">
          <h2 className="text-sm font-bold text-gray-800 mb-1">Send request to</h2>
          <p className="text-xs text-gray-500 mb-3">
            Choose whether every matching vendor nearby gets this request, or only one vendor you pick.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {[
              { id: 'broadcast', title: 'Broadcast to all vendors', desc: 'Every eligible vendor in the zone gets the request. First to accept wins.' },
              { id: 'single', title: 'Assign to one vendor', desc: 'Only the vendor you choose gets the request.' }
            ].map((opt) => {
              const disabled = opt.id === 'single' && !canAssignOne;
              const active = dispatchMode === opt.id && !disabled;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setDispatchMode(opt.id)}
                  className={`text-left rounded-xl border p-3 transition-all ${
                    active ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500' : 'border-gray-200 bg-white hover:border-gray-300'
                  } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  <span className="block text-sm font-bold text-gray-800">{opt.title}</span>
                  <span className="block text-[11px] text-gray-500 mt-0.5">{opt.desc}</span>
                </button>
              );
            })}
          </div>
          {!canAssignOne && (
            <p className="text-[11px] text-amber-600 mt-2">
              Assigning one vendor is available when the booking has a single category. This multi-category booking will be broadcast.
            </p>
          )}

          {dispatchMode === 'single' && canAssignOne && (
            <div className="mt-3 space-y-2">
              {eligibleVendorsLoading ? (
                <p className="text-xs text-gray-400 py-3 text-center">Finding vendors for this service and address…</p>
              ) : eligibleVendors.length === 0 ? (
                <p className="text-xs text-gray-500 py-3 text-center border border-dashed border-gray-300 rounded-xl">
                  {eligibleVendorsNote || 'No vendors found.'}
                </p>
              ) : (
                <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                  {eligibleVendors.map((v) => {
                    const selected = String(assignVendorId) === String(v._id);
                    return (
                      <button
                        key={v._id}
                        type="button"
                        onClick={() => setAssignVendorId(String(v._id))}
                        className={`w-full text-left rounded-xl border px-3 py-2.5 flex items-center justify-between gap-3 transition-all cursor-pointer ${
                          selected ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 bg-white hover:bg-gray-50'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-bold text-gray-800 truncate">{v.businessName || v.name}</span>
                          <span className="block text-[11px] text-gray-500 truncate">
                            {v.businessName ? `${v.name} · ` : ''}{v.phone}{v.level ? ` · ${v.level}` : ''}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          {v.warning ? (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              {v.warning}
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Available
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="text-[11px] text-gray-400">
                The request goes only to the selected vendor. If they do not accept in time, it falls back to the manual-assignment queue.
              </p>
            </div>
          )}
        </div>

        {/* COD — same as user pay-at-home */}
        <div className="bg-white rounded-2xl border border-gray-200 p-4 md:p-5 shadow-sm">
          <h2 className="text-sm font-bold text-gray-800 mb-1">Payment</h2>
          <p className="text-sm text-gray-700">Pay at home (COD)</p>
          <p className="text-xs text-gray-500 mt-1">
            Same as user checkout — full amount collected at home after service.
            {instantSurcharge > 0 ? ` Instant fee ₹${instantSurcharge} is included in booking total.` : ''}
          </p>
        </div>

        {/* Dynamic fields */}
        {dynamicFieldsConfig.length > 0 && (
          <div className="bg-white rounded-2xl border border-gray-200 p-4 md:p-5 shadow-sm space-y-4">
            <h2 className="text-sm font-bold text-gray-800">Service Details</h2>
            {dynamicFieldsConfig.map((field) => {
              const value = dynamicAnswers[field.name] ?? '';
              const required = !!field.isRequired;
              return (
                <div key={field._id || field.name} className="space-y-1">
                  <label className="text-sm font-semibold text-gray-800">
                    {field.label || field.name} {required ? <span className="text-red-500">*</span> : null}
                  </label>

                  {field.fieldType === 'text' && (
                    <input
                      value={value}
                      onChange={(e) => patchDraft({ dynamicAnswers: { ...dynamicAnswers, [field.name]: e.target.value } })}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 outline-none"
                    />
                  )}

                  {field.fieldType === 'number' && (
                    <input
                      type="number"
                      value={value}
                      onChange={(e) => patchDraft({ dynamicAnswers: { ...dynamicAnswers, [field.name]: e.target.value } })}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 outline-none"
                    />
                  )}

                  {field.fieldType === 'textarea' && (
                    <textarea
                      rows={3}
                      value={value}
                      onChange={(e) => patchDraft({ dynamicAnswers: { ...dynamicAnswers, [field.name]: e.target.value } })}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 outline-none"
                    />
                  )}

                  {field.fieldType === 'dropdown' && (
                    <select
                      value={value}
                      onChange={(e) => patchDraft({ dynamicAnswers: { ...dynamicAnswers, [field.name]: e.target.value } })}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 outline-none"
                    >
                      <option value="">Select option</option>
                      {(field.options || []).map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  )}

                  {field.fieldType === 'radio' && (
                    <div className="flex flex-wrap gap-4">
                      {(field.options || []).map((opt) => (
                        <label key={opt} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name={field.name}
                            value={opt}
                            checked={value === opt}
                            onChange={(e) => patchDraft({ dynamicAnswers: { ...dynamicAnswers, [field.name]: e.target.value } })}
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  )}

                  {field.fieldType === 'checkbox' && (
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!value}
                        onChange={(e) => patchDraft({ dynamicAnswers: { ...dynamicAnswers, [field.name]: e.target.checked } })}
                      />
                      <span>Enable</span>
                    </label>
                  )}

                  {(field.fieldType === 'image' || field.fieldType === 'file') && (
                    <div className="space-y-2">
                      <input
                        type="file"
                        accept={field.fieldType === 'image' ? 'image/*' : '*'}
                        disabled={uploadingFiles[field.name]}
                        onChange={(e) => {
                          if (e.target.files?.[0]) handleFileUpload(field.name, e.target.files[0]);
                        }}
                        className="text-xs text-gray-500"
                      />
                      {uploadingFiles[field.name] && <div className="text-[11px] text-indigo-600">Uploading...</div>}
                      {value && typeof value === 'string' && (
                        <div className="text-[11px] text-indigo-600">
                          Uploaded: <a href={value} target="_blank" rel="noreferrer" className="underline">View</a>
                        </div>
                      )}
                    </div>
                  )}

                  {field.fieldType === 'location' && (
                    <div className="flex gap-3 items-center">
                      <input
                        value={value}
                        onChange={(e) => patchDraft({ dynamicAnswers: { ...dynamicAnswers, [field.name]: e.target.value } })}
                        className="flex-1 border border-gray-200 rounded-xl px-3 py-2 outline-none"
                        placeholder="Latitude, Longitude"
                      />
                      <button
                        type="button"
                        onClick={() => fetchCurrentLocation(field.name)}
                        className="px-3 py-2 rounded-xl font-bold text-indigo-700 border border-indigo-200 bg-indigo-50"
                      >
                        Locate Me
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <button
          onClick={handleProceed}
          disabled={!canSubmit || loading || searchingVendors}
          className="w-full py-3.5 rounded-xl font-bold text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
          style={{ backgroundColor: '#4f46e5' }}
        >
          {searchingVendors
            ? 'Searching for vendors...'
            : payableTotal > 0
              ? `Find Vendors · ₹${payableTotal}`
              : 'Find Vendors'}
        </button>
      </div>

      <AddressSelectionModal
        isOpen={showAddressModal}
        onClose={() => setShowAddressModal(false)}
        address={draft.addressLine1}
        houseNumber={draft.addressLine2}
        onHouseNumberChange={(v) => patchDraft({ addressLine2: v })}
        onSave={handleAddressSave}
      />

      <TimeSlotModal
        isOpen={showTimeSlotModal}
        onClose={() => setShowTimeSlotModal(false)}
        selectedDate={selectedDateObj}
        selectedTime={draft.selectedTimeSlot}
        onDateSelect={setSelectedDateObj}
        onTimeSelect={(time) => patchDraft({ selectedTimeSlot: time })}
        onSave={handleTimeSlotSave}
        getDates={getDates}
        getTimeSlots={getTimeSlots}
        formatDate={formatDate}
        isDateSelected={isDateSelected}
        isTimeSelected={isTimeSelected}
        instantBookingWindowHours={instantBookingWindowHours}
        loadingSlots={loadingSlots}
        noVendorsInArea={noVendorsInArea}
      />
      <VendorSearchModal
        isOpen={showVendorModal}
        onClose={() => {
          setShowVendorModal(false);
          if (currentStep === 'accepted' && bookingRequest?._id) {
            goToManage(bookingRequest._id);
          } else if (currentStep === 'failed') {
            setCurrentStep('details');
          }
        }}
        currentStep={currentStep}
        acceptedVendor={acceptedVendor}
        bids={bids}
        onSelectBid={handleSelectBid}
        onWait={() => toast.success('Waiting for more quotes...')}
        onRetry={() => {
          setBids([]);
          handleProceed();
        }}
        onCancelSearch={handleCancelSearch}
        bookingDeadline={bookingRequest?.biddingDeadline}
        bookingCreatedAt={bookingRequest?.createdAt}
        maxSearchTimeMinutes={maxSearchTimeMinutes}
      />
    </div>
  );
}

const STORAGE_KEY = 'admin:create-self-booking:draft';

export const getDefaultScheduledDate = () => {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

export const EMPTY_ADMIN_BOOKING_DRAFT = {
  userName: '',
  userPhone: '',
  vendorId: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  pincode: '',
  addressDetails: null,
  zoneId: null,
  zoneName: '',
  cartItems: [],
  selectedCategory: null,
  serviceId: '',
  scheduledDate: getDefaultScheduledDate(),
  scheduledTime: '',
  timeSlotStart: '',
  timeSlotEnd: '',
  selectedTimeSlot: '',
  bookingType: 'scheduled',
  dynamicAnswers: {}
};

export const loadAdminCreateBookingDraft = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const saveAdminCreateBookingDraft = (data) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...data, savedAt: Date.now() }));
  } catch (e) {
    console.error('Failed to save admin create booking draft:', e);
  }
};

export const clearAdminCreateBookingDraft = () => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {
    console.error('Failed to clear admin create booking draft:', e);
  }
};

export const getServiceIdFromCartItem = (item) => {
  if (!item) return null;
  if (typeof item.serviceId === 'object') return item.serviceId._id || item.serviceId.id;
  return item.serviceId || item.id || item._id;
};

export const getCartTotals = (cartItems = []) => {
  const itemCount = cartItems.reduce((sum, item) => sum + (item.serviceCount || 1), 0);
  const total = cartItems.reduce((sum, item) => {
    const unit = item.unitPrice || (item.price / (item.serviceCount || 1));
    return sum + unit * (item.serviceCount || 1);
  }, 0);
  const originalTotal = cartItems.reduce((sum, item) => {
    const unit = item.originalPrice || item.unitPrice || (item.price / (item.serviceCount || 1));
    return sum + unit * (item.serviceCount || 1);
  }, 0);
  return {
    itemCount,
    total,
    originalTotal,
    savings: Math.max(0, originalTotal - total)
  };
};

export const updateCartItemQuantity = (cartItems, index, delta) => {
  const item = cartItems[index];
  if (!item) return cartItems;

  const nextCount = (item.serviceCount || 1) + delta;
  if (nextCount <= 0) {
    return cartItems.filter((_, i) => i !== index);
  }

  const unit = item.unitPrice || (item.price / (item.serviceCount || 1));
  const next = [...cartItems];
  const updatedItem = {
    ...item,
    serviceCount: nextCount,
    unitPrice: unit,
    price: unit * nextCount
  };
  if (Array.isArray(item.selectedVariants) && item.selectedVariants.length > 0) {
    updatedItem.selectedVariants = item.selectedVariants.map(v => ({
      ...v,
      quantity: nextCount
    }));
  }
  next[index] = updatedItem;
  return next;
};

export const sanitizeIndianPhone = (value) => String(value || '').replace(/\D/g, '').slice(0, 10);

export const isValidIndianPhone = (phone) => /^[6-9]\d{9}$/.test(sanitizeIndianPhone(phone));

export const sanitizeUserName = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 60);

export const isValidUserName = (name) => sanitizeUserName(name).length >= 2;

export const coerceCoord = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};

export const sanitizePincode = (value) => String(value || '').replace(/\D/g, '').slice(0, 6);

export const isValidPincode = (pincode) => /^[1-9]\d{5}$/.test(sanitizePincode(pincode));

const getAddressComponent = (components, type) => {
  if (!Array.isArray(components)) return '';
  return components.find((c) => c.types?.includes(type))?.long_name || '';
};

export const parseLocationForBooking = (locationObj) => {
  if (!locationObj) return null;

  const components = locationObj.components || [];
  const addrLine1 = locationObj.address || locationObj.addressLine1 || '';
  const pincode =
    locationObj.pincode ||
    getAddressComponent(components, 'postal_code') ||
    addrLine1.match(/\b\d{6}\b/)?.[0] ||
    '';
  const city =
    locationObj.city ||
    getAddressComponent(components, 'locality') ||
    getAddressComponent(components, 'administrative_area_level_2') ||
    getAddressComponent(components, 'sublocality') ||
    '';
  const state =
    locationObj.state ||
    getAddressComponent(components, 'administrative_area_level_1') ||
    '';

  return { addrLine1, pincode: sanitizePincode(pincode), city, state };
};

export const resolvePincodeFromCoords = (lat, lng) => {
  const latN = coerceCoord(lat);
  const lngN = coerceCoord(lng);
  if (latN == null || lngN == null) return Promise.resolve('');
  if (!window.google?.maps?.Geocoder) return Promise.resolve('');

  return new Promise((resolve) => {
    const geocoder = new window.google.maps.Geocoder();
    geocoder.geocode({ location: { lat: latN, lng: lngN } }, (results, status) => {
      if (status !== 'OK' || !Array.isArray(results)) {
        resolve('');
        return;
      }
      for (const result of results) {
        const pc = getAddressComponent(result.address_components, 'postal_code');
        if (isValidPincode(pc)) {
          resolve(pc);
          return;
        }
      }
      resolve('');
    });
  });
};

export const deriveServiceIdFromCart = (cartItems = []) => {
  const first = cartItems[0];
  return first ? getServiceIdFromCartItem(first) : '';
};

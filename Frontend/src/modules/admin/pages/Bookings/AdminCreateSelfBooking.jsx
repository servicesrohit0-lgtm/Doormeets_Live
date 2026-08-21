import React, { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';

import { useAdminCreateBookingDraft } from '../../../../hooks/useAdminCreateBookingDraft';
import adminCatalogService from '../../../../services/adminCatalogService';
import {
  deriveServiceIdFromCart,
  getCartTotals,
  coerceCoord,
  isValidIndianPhone,
  isValidPincode,
  isValidUserName,
  parseLocationForBooking,
  resolvePincodeFromCoords,
  sanitizeIndianPhone,
  sanitizePincode,
  sanitizeUserName
} from '../../../../utils/adminCreateBookingDraft';

import AddressSelectionModal from '../../../user/pages/Checkout/components/AddressSelectionModal';
import AdminLocationServicePicker from './components/AdminLocationServicePicker';

const fieldErrorClass = 'border-red-400 focus:border-red-400';
const fieldOkClass = 'border-gray-200';

export default function AdminCreateSelfBooking() {
  const navigate = useNavigate();
  const location = useLocation();
  const { draft, hydrated, patchDraft } = useAdminCreateBookingDraft();
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [touched, setTouched] = useState({ name: false, phone: false, address: false, pincode: false });

  const initialCategoryId = location.state?.openCategoryId || draft.selectedCategory?.id || null;

  const cartItems = draft.cartItems || [];

  const phone = sanitizeIndianPhone(draft.userPhone);
  const userName = sanitizeUserName(draft.userName);
  const pincode = sanitizePincode(draft.pincode);

  const errors = useMemo(() => {
    const next = {};
    if (touched.name && !isValidUserName(userName)) {
      next.name = userName.length === 0
        ? 'User name is required'
        : 'Enter a valid name (min 2 characters)';
    }
    if (touched.phone && !isValidIndianPhone(phone)) {
      next.phone = phone.length === 0
        ? 'User phone is required'
        : 'Enter valid 10-digit mobile number (starts with 6-9)';
    }
    if (touched.address && draft.addressLine1?.trim().length < 5) {
      next.address = 'Please select or enter address (min 5 characters)';
    }
    if (touched.pincode && !isValidPincode(pincode)) {
      next.pincode = pincode.length === 0
        ? 'Pincode is required — select address or enter manually'
        : 'Enter valid 6-digit pincode';
    }
    return next;
  }, [touched, userName, phone, pincode, draft.addressLine1]);

  const isFormReady = isValidUserName(userName)
    && isValidIndianPhone(phone)
    && draft.addressLine1?.trim().length >= 5
    && isValidPincode(pincode);

  const catalogLocation = useMemo(() => ({
    lat: coerceCoord(draft.addressDetails?.lat),
    lng: coerceCoord(draft.addressDetails?.lng),
    zoneId: draft.zoneId,
    zoneName: draft.zoneName
  }), [draft.addressDetails, draft.zoneId, draft.zoneName]);

  const { itemCount, total } = useMemo(() => getCartTotals(cartItems), [cartItems]);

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
      pincode: sanitizePincode(resolvedPincode),
      addressDetails: {
        ...locationObj,
        lat,
        lng,
        addressLine1: parsed.addrLine1,
        addressLine2: savedHouseNumber || '',
        pincode: sanitizePincode(resolvedPincode),
        city: parsed.city,
        state: parsed.state
      },
      zoneId: null,
      zoneName: '',
      cartItems: [],
      selectedCategory: null,
      serviceId: ''
    });

    setTouched((prev) => ({ ...prev, address: true, pincode: true }));

    if (!isValidPincode(resolvedPincode)) {
      toast.error('Pincode not found for this location — please enter pincode manually');
    }

    if (lat != null && lng != null) {
      try {
        const zoneRes = await adminCatalogService.resolveZone(lat, lng);
        if (zoneRes?.success && zoneRes?.zone) {
          patchDraft({
            zoneId: zoneRes.zone.id || zoneRes.zone._id,
            zoneName: zoneRes.zone.name || ''
          });
        } else if (zoneRes?.nearestZone) {
          patchDraft({ zoneId: null, zoneName: '' });
          toast('Outside service zone — nearest: ' + (zoneRes.nearestZone.name || 'N/A'), { icon: '⚠️' });
        } else {
          patchDraft({ zoneId: null, zoneName: '' });
        }
      } catch (e) {
        console.error('Zone resolve failed:', e);
        patchDraft({ zoneId: null, zoneName: '' });
      }
    }
  };

  const handleCartChange = (items) => {
    patchDraft({
      cartItems: items,
      serviceId: deriveServiceIdFromCart(items),
      selectedCategory: items[0]
        ? { id: items[0].categoryId, title: items[0].categoryTitle || items[0].category }
        : draft.selectedCategory
    });
  };

  const handleViewCart = () => {
    setTouched({ name: true, phone: true, address: true, pincode: true });

    if (!isValidUserName(userName)) {
      toast.error('Please enter customer name');
      return;
    }
    if (!isValidIndianPhone(phone)) {
      toast.error('Please enter valid 10-digit user phone number');
      return;
    }
    if (!draft.addressLine1?.trim() || draft.addressLine1.trim().length < 5) {
      toast.error('Please select address first');
      return;
    }
    if (!isValidPincode(pincode)) {
      toast.error('Please enter valid 6-digit pincode');
      return;
    }
    if (!cartItems.length) {
      toast.error('Add at least one service to cart');
      return;
    }
    navigate('/admin/bookings/create-self/cart');
  };

  if (!hydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#f8fafc' }}>
        <div className="text-sm text-gray-500 animate-pulse">Loading...</div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen ${isFormReady && cartItems.length > 0 ? 'pb-28' : 'pb-6'}`} style={{ background: '#f8fafc' }}>
      <div className="max-w-5xl mx-auto p-4 md:p-6">
        <div className="mb-4">
          <h1 className="text-xl font-bold text-gray-900">Create Booking</h1>
          <p className="text-sm text-gray-600">Pehle name, phone aur address fill karein, phir services add karke cart me jayein.</p>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 p-4 md:p-6 shadow-sm space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-sm font-semibold text-gray-800">
                User Name <span className="text-red-500">*</span>
              </label>
              <input
                value={draft.userName || ''}
                onChange={(e) => patchDraft({ userName: e.target.value })}
                onBlur={() => {
                  patchDraft({ userName: sanitizeUserName(draft.userName) });
                  setTouched((prev) => ({ ...prev, name: true }));
                }}
                className={`w-full border rounded-xl px-3 py-2 outline-none focus:border-indigo-400 ${errors.name ? fieldErrorClass : fieldOkClass}`}
                placeholder="Customer full name"
                autoComplete="name"
                maxLength={60}
              />
              {errors.name ? <p className="text-xs text-red-600 mt-1">{errors.name}</p> : null}
            </div>
            <div className="space-y-1">
              <label className="text-sm font-semibold text-gray-800">
                User Phone <span className="text-red-500">*</span>
              </label>
              <input
                value={phone}
                onChange={(e) => patchDraft({ userPhone: sanitizeIndianPhone(e.target.value) })}
                onBlur={() => setTouched((prev) => ({ ...prev, phone: true }))}
                className={`w-full border rounded-xl px-3 py-2 outline-none focus:border-indigo-400 ${errors.phone ? fieldErrorClass : fieldOkClass}`}
                placeholder="10-digit mobile e.g. 7879363299"
                inputMode="numeric"
                maxLength={10}
                autoComplete="tel"
              />
              {errors.phone ? <p className="text-xs text-red-600 mt-1">{errors.phone}</p> : null}
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-bold text-gray-800">Address (Location) <span className="text-red-500">*</span></h2>
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] text-gray-500">Map se exact location pin karein — pincode auto fill hoga.</p>
              <button
                type="button"
                onClick={() => setShowAddressModal(true)}
                className="text-xs px-3 py-2 rounded-xl font-bold text-white shrink-0"
                style={{ backgroundColor: '#4f46e5' }}
              >
                Select Address
              </button>
            </div>
            <div className="space-y-1">
              <label className="text-sm font-semibold text-gray-800">Address Line 1</label>
              <input
                value={draft.addressLine1 || ''}
                onChange={(e) => patchDraft({ addressLine1: e.target.value })}
                onBlur={() => setTouched((prev) => ({ ...prev, address: true }))}
                className={`w-full border rounded-xl px-3 py-2 outline-none focus:border-indigo-400 ${errors.address ? fieldErrorClass : fieldOkClass}`}
                placeholder="Full address"
              />
              {errors.address ? <p className="text-xs text-red-600 mt-1">{errors.address}</p> : null}
            </div>
            <div className="space-y-1">
              <label className="text-sm font-semibold text-gray-800">Pincode</label>
              <input
                value={pincode}
                onChange={(e) => patchDraft({ pincode: sanitizePincode(e.target.value) })}
                onBlur={() => setTouched((prev) => ({ ...prev, pincode: true }))}
                className={`w-full border rounded-xl px-3 py-2 outline-none focus:border-indigo-400 md:max-w-xs ${errors.pincode ? fieldErrorClass : fieldOkClass}`}
                placeholder="6 digits"
                inputMode="numeric"
                maxLength={6}
              />
              {errors.pincode ? <p className="text-xs text-red-600 mt-1">{errors.pincode}</p> : null}
            </div>
            {draft.zoneName ? (
              <div className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-2">
                Service zone: <strong>{draft.zoneName}</strong>
              </div>
            ) : null}
          </div>

          <div className="space-y-3 border-t border-gray-100 pt-4">
            <h2 className="text-sm font-bold text-gray-800">Select Services</h2>
            {!isFormReady ? (
              <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
                Pehle valid name, phone aur address (with pincode) fill karein — tab services select kar sakte hain.
              </div>
            ) : (
              <AdminLocationServicePicker
                location={catalogLocation}
                cartItems={cartItems}
                onCartChange={handleCartChange}
                initialCategoryId={initialCategoryId}
                showCartSummary={false}
              />
            )}
          </div>

          {isFormReady && cartItems.length > 0 && (
            <div className="border-t border-gray-100 pt-4">
              <button
                type="button"
                onClick={handleViewCart}
                className="w-full py-3 rounded-xl font-bold text-white"
                style={{ backgroundColor: '#4f46e5' }}
              >
                Go to Cart · {itemCount} {itemCount === 1 ? 'item' : 'items'}
                {total > 0 ? ` · ₹${total}` : ''}
              </button>
            </div>
          )}
        </div>
      </div>

      <AddressSelectionModal
        isOpen={showAddressModal}
        onClose={() => setShowAddressModal(false)}
        address={draft.addressLine1}
        houseNumber={draft.addressLine2}
        onHouseNumberChange={(v) => patchDraft({ addressLine2: v })}
        onSave={handleAddressSave}
      />
    </div>
  );
}

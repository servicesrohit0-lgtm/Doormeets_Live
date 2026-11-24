import React, { useState } from 'react';
import { FiHome, FiMapPin, FiNavigation } from 'react-icons/fi';
import api from '../../../../services/api';
import GoogleMapPicker from '../AddressManagement/components/GoogleMapPicker';
import { Field, TextInput, TextArea, PrimaryButton, BackButton, PageHead, showError, StepFooter } from './ui';

/** Page 5: the full address. Dropping the pin on the map fills the address in. */
const StepAddress = ({ form, setForm, config, account, onDone, onBack }) => {
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const a = form.address || {};
  const set = (patch) => {
    setErrors((e) => ({ ...e, ...Object.fromEntries(Object.keys(patch).map((k) => [k, ''])), ...(patch.lat !== undefined ? { pin: '' } : {}) }));
    setForm((f) => ({ ...f, address: { ...(f.address || {}), ...patch } }));
  };
  const hasPin = a.lat != null && a.lat !== '' && a.lng != null && a.lng !== '';
  const cityDoc = (config?.cities || []).find((c) => c._id === form.cityId);

  const onPin = ({ lat, lng, address }) => {
    const pin = (address || '').match(/\b\d{6}\b/);
    set({
      lat, lng,
      fullAddress: address || a.fullAddress || '',
      pincode: pin ? pin[0] : a.pincode || '',
      city: a.city || cityDoc?.name || '',
      state: a.state || cityDoc?.state || ''
    });
  };

  const next = async () => {
    const e = {};
    if (!hasPin) e.pin = 'Please drop a pin on the map to set your location';
    if (!(a.fullAddress || '').trim()) e.fullAddress = 'Please enter your full address';
    if (a.pincode && !/^\d{6}$/.test(a.pincode)) e.pincode = 'Pincode must be 6 digits';
    setErrors(e);
    const first = Object.values(e)[0];
    if (first) return showError(first);
    if (!account) {
      // keep the city / state in the form too, they are sent with the registration
      set({ city: (a.city || cityDoc?.name || '').trim(), state: (a.state || cityDoc?.state || '').trim() });
      return onDone();
    }
    setSaving(true);
    try {
      await api.put('/vendors/profile', {
        address: {
          fullAddress: a.fullAddress.trim(),
          addressLine1: (a.addressLine1 || '').trim(),
          landmark: (a.landmark || '').trim(),
          city: (a.city || cityDoc?.name || '').trim(),
          state: (a.state || cityDoc?.state || '').trim(),
          pincode: a.pincode || '',
          lat: Number(a.lat),
          lng: Number(a.lng)
        }
      });
      onDone();
    } catch (err) {
      showError(err.response?.data?.message || 'Could not save your address');
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      <PageHead title="Your address" subtitle="Tap on the map to drop a pin at your location. The address fills in by itself and you can edit it." />

      <div className={`overflow-hidden rounded-2xl border ${errors.pin ? 'border-red-500 ring-1 ring-red-500' : 'border-gray-200'}`}>
        <GoogleMapPicker onLocationSelect={onPin} initialPosition={hasPin ? { lat: Number(a.lat), lng: Number(a.lng) } : null} />
      </div>
      {errors.pin && <p className="text-[11px] font-medium text-red-500">{errors.pin}</p>}
      {hasPin && (
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600"><FiNavigation className="h-3 w-3" /> Pin set on the map</p>
      )}

      <Field label="Full address" error={errors.fullAddress}>
        <TextArea rows={3} invalid={!!errors.fullAddress}value={a.fullAddress || ''} placeholder="House, street, area" onChange={(e) => set({ fullAddress: e.target.value })} />
      </Field>
      <Field label="House / flat / shop no." optional>
        <TextInput icon={FiHome} value={a.addressLine1 || ''} placeholder="Flat 12, Ground floor" onChange={(e) => set({ addressLine1: e.target.value })} />
      </Field>
      <Field label="Landmark" optional>
        <TextInput icon={FiMapPin} value={a.landmark || ''} placeholder="Near the temple" onChange={(e) => set({ landmark: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="City"><TextInput value={a.city || cityDoc?.name || ''} onChange={(e) => set({ city: e.target.value })} /></Field>
        <Field label="Pincode" error={errors.pincode}><TextInput invalid={!!errors.pincode} inputMode="numeric" maxLength={6} value={a.pincode || ''} onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} /></Field>
      </div>
      <Field label="State"><TextInput value={a.state || cityDoc?.state || ''} onChange={(e) => set({ state: e.target.value })} /></Field>

      <StepFooter onBack={onBack}>
        <PrimaryButton type="button" loading={saving} onClick={next}>Next</PrimaryButton>
      </StepFooter>
    </div>
  );
};

export default StepAddress;

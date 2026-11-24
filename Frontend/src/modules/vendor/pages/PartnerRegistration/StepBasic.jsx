import React, { useRef, useState } from 'react';
import { FiUser, FiBriefcase, FiGift, FiFileText } from 'react-icons/fi';
import api from '../../../../services/api';
import { Field, TextInput, PrimaryButton, PageHead, showError, StepFooter, BRAND } from './ui';

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/**
 * Page 3: name, referral code, business name, GST (registered / not registered, the number only when registered).
 * Nothing is created here: the answers stay in the form and the partner account is created by Submit on the last page.
 * (A partner whose account already exists, from the older flow, has these saved to it.)
 */
const StepBasic = ({ form, setForm, account, onDone, onBack }) => {
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const busy = useRef(false);
  const registered = form.gstRegistered === 'yes';
  const clearError = (k) => setErrors((e) => (e[k] ? { ...e, [k]: '' } : e));

  const validate = () => {
    const e = {};
    const name = (form.name || '').trim();
    if (!name) e.name = 'Name is required';
    else if (!/^[a-zA-Z\s]{2,}$/.test(name)) e.name = 'Name should contain only letters (at least 2)';
    if (!form.gstRegistered) e.gstRegistered = 'Please choose Registered or Not registered';
    if (registered) {
      const gstin = (form.gstin || '').trim().toUpperCase();
      if (!gstin) e.gstin = 'GST number is required';
      else if (!GSTIN.test(gstin)) e.gstin = 'Enter a valid 15-character GST number (like 22AAAAA0000A1Z5)';
    }
    setErrors(e);
    const first = Object.values(e)[0];
    if (first) showError(first);
    return !first;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    if (busy.current) return;
    if (!validate()) return;
    const name = (form.name || '').trim();
    const gstin = registered ? (form.gstin || '').trim().toUpperCase() : '';

    busy.current = true; setSaving(true);
    try {
      if (account) {
        await api.put('/vendors/profile', { name, businessName: (form.businessName || '').trim(), gstin });
        onDone();
        return;
      }
      // the account is created on the last page, once everything is filled in
      onDone();
    } catch (err) {
      showError(err.response?.data?.message || 'Could not save your details');
    } finally { busy.current = false; setSaving(false); }
  };

  const pickGst = (v) => {
    clearError('gstRegistered'); clearError('gstin');
    setForm((f) => ({ ...f, gstRegistered: v, ...(v === 'no' ? { gstin: '', gstCertificate: '' } : {}) }));
  };

  return (
    <form id="partner-basic-form" onSubmit={submit} noValidate className="space-y-4">
      <PageHead title="Basic details" subtitle="Tell us who you are. You can change these until your application is approved." />

      <Field label="Full name" error={errors.name}>
        <TextInput icon={FiUser} value={form.name || ''} invalid={!!errors.name} placeholder="Your name"
          onChange={(e) => { clearError('name'); setForm((f) => ({ ...f, name: e.target.value.replace(/[^a-zA-Z\s]/g, '') })); }} />
      </Field>

      <Field label="Referral code" optional hint={account ? 'A referral code cannot be changed after the account is created.' : undefined}>
        <TextInput icon={FiGift} value={form.referralCode || ''} disabled={account} placeholder="Have a code? Enter it"
          onChange={(e) => setForm((f) => ({ ...f, referralCode: e.target.value.toUpperCase() }))} />
      </Field>

      <Field label="Business name" optional>
        <TextInput icon={FiBriefcase} value={form.businessName || ''} placeholder="Your business name"
          onChange={(e) => setForm((f) => ({ ...f, businessName: e.target.value }))} />
      </Field>

      <Field label="GST" error={errors.gstRegistered}>
        <div className={`grid grid-cols-2 gap-1 rounded-2xl bg-white p-1 ring-1 ${errors.gstRegistered ? 'ring-red-300' : 'ring-gray-200'}`}>
          {[['yes', 'Registered'], ['no', 'Not registered']].map(([v, l]) => (
            <button key={v} type="button" onClick={() => pickGst(v)}
              className={`rounded-xl py-2.5 text-xs font-bold transition-all ${form.gstRegistered === v ? 'text-white shadow' : 'text-gray-500'}`}
              style={form.gstRegistered === v ? { backgroundColor: BRAND } : undefined}>{l}</button>
          ))}
        </div>
      </Field>

      {registered && (
        <Field label="GST number" error={errors.gstin}>
          <TextInput icon={FiFileText} value={form.gstin || ''} maxLength={15} invalid={!!errors.gstin} placeholder="22AAAAA0000A1Z5"
            onChange={(e) => { clearError('gstin'); setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })); }} />
        </Field>
      )}

      <StepFooter onBack={onBack}>
        <PrimaryButton type="submit" form="partner-basic-form" loading={saving}>Next</PrimaryButton>
      </StepFooter>
    </form>
  );
};

export default StepBasic;

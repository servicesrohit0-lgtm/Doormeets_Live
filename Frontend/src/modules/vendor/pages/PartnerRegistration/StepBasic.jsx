import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { FiUser, FiBriefcase, FiGift, FiFileText } from 'react-icons/fi';
import api from '../../../../services/api';
import { register } from '../../services/authService';
import { Field, TextInput, PrimaryButton, BackButton, PageHead, showError, StepFooter } from './ui';

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/**
 * Page 3: name, referral code, business name, GST number.
 * This is where the partner account is created (the phone was verified on page 1), so from the next page on
 * everything is saved on the server and can be resumed from any device.
 */
const StepBasic = ({ form, setForm, account, onAccount, onDone, onBack, onRestart }) => {
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);

  const submit = async (e) => {
    e.preventDefault();
    if (busy.current) return;
    const name = (form.name || '').trim();
    if (!/^[a-zA-Z\s]{2,}$/.test(name)) return showError('Name should contain only letters (at least 2)');
    const gstin = (form.gstin || '').trim().toUpperCase();
    if (gstin && !GSTIN.test(gstin)) return showError('Enter a valid 15-character GST number (like 22AAAAA0000A1Z5)');

    busy.current = true; setSaving(true);
    try {
      if (account) {
        await api.put('/vendors/profile', { name, businessName: (form.businessName || '').trim(), gstin });
        onDone();
        return;
      }
      const res = await register({
        name,
        businessName: (form.businessName || '').trim() || undefined,
        phone: form.phone,
        verificationToken: form.verificationToken,
        referralCode: (form.referralCode || '').trim() || undefined,
        gstin: gstin || undefined,
        cityId: form.cityId,
        zoneIds: form.zoneIds
      });
      if (!res.success) return showError(res.message || 'Registration failed');
      localStorage.setItem('vendorAccessToken', res.accessToken);
      localStorage.setItem('vendorRefreshToken', res.refreshToken);
      localStorage.setItem('vendorData', JSON.stringify(res.vendor));
      toast.success('Your partner account is created');
      onAccount(res.vendor);
    } catch (err) {
      const data = err.response?.data;
      if (data?.isPhoneConflict) {
        showError('This number is already registered. Taking you to Login...');
        setTimeout(() => navigate('/vendor/login', { state: { phone: form.phone } }), 1200);
      } else if (/verification session/i.test(data?.message || '')) {
        showError('Your mobile verification expired. Please verify again.');
        onRestart();
      } else {
        showError(data?.message || 'Could not save your details');
      }
    } finally { busy.current = false; setSaving(false); }
  };

  return (
    <form id="partner-basic-form" onSubmit={submit} className="space-y-4">
      <PageHead title="Basic details" subtitle="Tell us who you are. You can change these until your application is approved." />

      <Field label="Full name">
        <TextInput icon={FiUser} value={form.name || ''} required placeholder="Your name"
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value.replace(/[^a-zA-Z\s]/g, '') }))} />
      </Field>

      <Field label="Referral code" optional hint={account ? 'A referral code cannot be changed after the account is created.' : undefined}>
        <TextInput icon={FiGift} value={form.referralCode || ''} disabled={account} placeholder="Have a code? Enter it"
          onChange={(e) => setForm((f) => ({ ...f, referralCode: e.target.value.toUpperCase() }))} />
      </Field>

      <Field label="Business name" optional>
        <TextInput icon={FiBriefcase} value={form.businessName || ''} placeholder="Your business name"
          onChange={(e) => setForm((f) => ({ ...f, businessName: e.target.value }))} />
      </Field>

      <Field label="GST number" optional>
        <TextInput icon={FiFileText} value={form.gstin || ''} maxLength={15} placeholder="22AAAAA0000A1Z5"
          onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') }))} />
      </Field>

      <StepFooter onBack={onBack}>
        <PrimaryButton type="submit" form="partner-basic-form" loading={saving}>Next</PrimaryButton>
      </StepFooter>
    </form>
  );
};

export default StepBasic;

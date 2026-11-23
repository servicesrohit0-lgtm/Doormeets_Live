import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { FiCheck, FiSmartphone } from 'react-icons/fi';
import { sendRegisterOTP, verifyRegisterOTP } from '../../services/authService';
import { Field, TextInput, PrimaryButton, PageHead, showError, StepFooter } from './ui';

const PHONE_OK = /^[6-9]\d{9}$/;

/** Page 1: phone number + OTP. A number that is already registered goes to Login with the number filled in. */
const StepMobile = ({ form, setForm, onDone }) => {
  const navigate = useNavigate();
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [wait, setWait] = useState(0);
  const verified = !!form.verificationToken;

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const onPhone = (raw) => {
    let digits = raw.replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
    else if (digits.length > 10 && digits.startsWith('0')) digits = digits.slice(1);
    digits = digits.slice(0, 10);
    if (digits && !/^[6-9]/.test(digits)) return;
    // changing the number throws away any OTP / verification of the old one
    setOtpSent(false); setOtp('');
    setForm((f) => ({ ...f, phone: digits, verificationToken: '' }));
  };

  const toLogin = () => {
    showError('This number is already registered. Taking you to Login...');
    setTimeout(() => navigate('/vendor/login', { state: { phone: form.phone } }), 1200);
  };

  const sendOtp = async () => {
    if (!PHONE_OK.test(form.phone || '')) return showError('Enter a valid 10-digit mobile number');
    setSending(true);
    try {
      const res = await sendRegisterOTP(form.phone);
      if (res.success) { setOtpSent(true); setWait(30); toast.success('OTP sent to your mobile number'); }
      else showError(res.message || 'Could not send the OTP');
    } catch (err) {
      if (err.response?.data?.code === 'ALREADY_REGISTERED') toLogin();
      else showError(err.response?.data?.message || 'Could not send the OTP');
    } finally { setSending(false); }
  };

  const verify = async () => {
    if (otp.length !== 6) return showError('Enter the 6-digit OTP');
    setVerifying(true);
    try {
      const res = await verifyRegisterOTP(form.phone, otp);
      if (res.success) {
        setForm((f) => ({ ...f, verificationToken: res.verificationToken }));
        toast.success('Mobile number verified');
        onDone();
      } else showError(res.message || 'Invalid OTP');
    } catch (err) {
      showError(err.response?.data?.message || 'Invalid OTP');
    } finally { setVerifying(false); }
  };

  return (
    <div className="space-y-5">
      <PageHead title="Mobile verification" subtitle="Enter your mobile number. We will send a 6-digit OTP to confirm it is yours." />

      <Field label="Mobile number" right={verified && <span className="flex items-center gap-1 text-[10px] font-bold normal-case text-emerald-600"><FiCheck className="h-3 w-3 stroke-[3]" /> Verified</span>}>
        <TextInput
          icon={null}
          prefix="+91"
          type="tel" inputMode="tel" autoComplete="tel" maxLength={10}
          value={form.phone || ''}
          onChange={(e) => onPhone(e.target.value)}
          placeholder="98765 43210"
        />
      </Field>

      {otpSent && !verified && (
        <div className="animate-fade-in">
          <Field label="Enter OTP" right={
            <button type="button" disabled={wait > 0 || sending} onClick={sendOtp} className="text-[11px] font-bold normal-case text-[#B33A35] disabled:text-gray-400">
              {wait > 0 ? `Resend in ${wait}s` : 'Resend OTP'}
            </button>
          }>
            <TextInput
              icon={FiSmartphone}
              type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit OTP"
              inputClassName="tracking-[0.4em] font-semibold"
            />
          </Field>
        </div>
      )}

      <StepFooter>
        {verified ? (
          <PrimaryButton type="button" onClick={onDone}>Next</PrimaryButton>
        ) : !otpSent ? (
          <PrimaryButton type="button" loading={sending} disabled={!PHONE_OK.test(form.phone || '')} onClick={sendOtp}>Send OTP</PrimaryButton>
        ) : (
          <PrimaryButton type="button" loading={verifying} disabled={otp.length !== 6} onClick={verify}>Verify OTP</PrimaryButton>
        )}
      </StepFooter>
    </div>
  );
};

export default StepMobile;

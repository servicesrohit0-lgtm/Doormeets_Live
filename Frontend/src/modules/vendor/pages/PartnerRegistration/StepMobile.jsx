import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { FiCheck } from 'react-icons/fi';
import { sendRegisterOTP, verifyRegisterOTP } from '../../services/authService';
import { PrimaryButton, showError, BRAND } from './ui';

const PHONE_OK = /^[6-9]\d{9}$/;
const box = 'rounded-2xl border border-gray-200 bg-white transition-all focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35]';

/**
 * Page 1: mobile number and OTP on one page. The OTP is sent as soon as a full number is typed;
 * Next opens once the OTP is verified. A number that is already registered goes to Login with the number filled in.
 */
const StepMobile = ({ form, setForm, onDone }) => {
  const navigate = useNavigate();
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [wait, setWait] = useState(0);
  const lastSent = useRef('');
  const verified = !!form.verificationToken;

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const toLogin = (phone) => {
    showError('This number is already registered. Taking you to Login...');
    setTimeout(() => navigate('/vendor/login', { state: { phone } }), 1200);
  };

  const sendOtp = async (phone) => {
    if (!PHONE_OK.test(phone || '')) return showError('Enter a valid 10-digit mobile number');
    lastSent.current = phone;
    setSending(true);
    try {
      const res = await sendRegisterOTP(phone);
      if (res.success) { setOtpSent(true); setOtp(''); setWait(30); toast.success('OTP sent to your mobile number'); }
      else { lastSent.current = ''; showError(res.message || 'Could not send the OTP'); }
    } catch (err) {
      if (err.response?.data?.code === 'ALREADY_REGISTERED') toLogin(phone);
      else { lastSent.current = ''; showError(err.response?.data?.message || 'Could not send the OTP'); }
    } finally { setSending(false); }
  };

  const onPhone = (raw) => {
    let digits = raw.replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(2);
    else if (digits.length > 10 && digits.startsWith('0')) digits = digits.slice(1);
    digits = digits.slice(0, 10);
    if (digits && !/^[6-9]/.test(digits)) return;
    // changing the number throws away any OTP / verification of the old one
    setOtpSent(false); setOtp(''); lastSent.current = '';
    setForm((f) => ({ ...f, phone: digits, verificationToken: '' }));
    // a full number sends the OTP by itself
    if (PHONE_OK.test(digits)) sendOtp(digits);
  };

  const verify = async () => {
    if (otp.length !== 6) return showError('Enter the 6-digit OTP');
    setVerifying(true);
    try {
      const res = await verifyRegisterOTP(form.phone, otp);
      if (res.success) {
        setForm((f) => ({ ...f, verificationToken: res.verificationToken }));
        toast.success('Mobile number verified');
      } else showError(res.message || 'Invalid OTP');
    } catch (err) {
      showError(err.response?.data?.message || 'Invalid OTP');
    } finally { setVerifying(false); }
  };

  return (
    <div className="rounded-3xl border border-gray-200 bg-white p-6 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.28)] sm:p-8">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Mobile Verification</h1>
      <p className="mt-2 text-sm leading-relaxed text-gray-500">Enter your mobile number. We will send a 6-digit OTP to confirm it is yours.</p>

      <div className="mt-7 space-y-6">
        <div>
          <div className="mb-2 flex items-center justify-between text-sm font-semibold text-gray-600">
            <label htmlFor="partner-phone">Mobile Number</label>
            {verified && <span className="flex items-center gap-1 text-xs font-bold text-emerald-600"><FiCheck className="h-3.5 w-3.5 stroke-[3]" /> Verified</span>}
          </div>
          <div className={`relative ${box}`}>
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4">
              <span className="border-r border-gray-200 pr-3 text-sm font-medium text-gray-500">+91</span>
            </div>
            <input
              id="partner-phone"
              type="tel" inputMode="tel" autoComplete="tel" maxLength={10}
              value={form.phone || ''}
              onChange={(e) => onPhone(e.target.value)}
              placeholder="98765 43210"
              className="block w-full border-0 bg-transparent py-3.5 pl-16 pr-4 text-[15px] text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-0"
            />
          </div>
          {!verified && (
            <p className="mt-2 text-xs text-gray-400">
              {sending ? 'Sending OTP...' : otpSent ? (
                <>
                  OTP sent to +91 {form.phone}.{' '}
                  {wait > 0
                    ? <span>Resend in {wait}s</span>
                    : <button type="button" onClick={() => sendOtp(form.phone)} className="font-bold" style={{ color: BRAND }}>Resend OTP</button>}
                </>
              ) : 'We will send the OTP as soon as you enter your number.'}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="partner-otp" className="mb-2 block text-sm font-semibold text-gray-600">OTP (6-digit)</label>
          <div className="flex gap-3">
            <div className={`flex-1 ${box}`}>
              <input
                id="partner-otp"
                type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                disabled={verified}
                value={verified ? '••••••' : otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter OTP"
                className="block w-full border-0 bg-transparent px-4 py-3.5 text-[15px] tracking-[0.2em] text-gray-900 placeholder:tracking-normal placeholder:text-gray-400 focus:outline-none focus:ring-0 disabled:text-gray-500"
              />
            </div>
            {verified ? (
              <span className="flex w-28 shrink-0 items-center justify-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 text-sm font-bold text-emerald-600"><FiCheck className="h-4 w-4 stroke-[3]" /> Verified</span>
            ) : (
              <button
                type="button" onClick={verify}
                disabled={!otpSent || otp.length !== 6 || verifying}
                className="w-28 shrink-0 rounded-2xl border bg-[#B33A35]/[0.07] text-sm font-bold transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                style={{ borderColor: BRAND, color: BRAND }}
              >
                {verifying ? '...' : 'Verify'}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="mt-9">
        <PrimaryButton type="button" disabled={!verified} onClick={onDone}>Next</PrimaryButton>
      </div>
    </div>
  );
};

export default StepMobile;

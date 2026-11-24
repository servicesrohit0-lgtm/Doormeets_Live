import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { FiCheck, FiArrowRight } from 'react-icons/fi';
import { sendRegisterOTP, verifyRegisterOTP } from '../../services/authService';
import { showError, BRAND } from './ui';

const PHONE_OK = /^[6-9]\d{9}$/;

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
    <div className="flex-1 bg-white px-7 py-6 flex flex-col justify-between">
      <div>
        <h2 className="text-xl font-bold text-gray-900 tracking-tight">Register as a partner</h2>
        <p className="mt-1 text-xs text-gray-500 font-normal">Enter your mobile number. We will send a 6-digit OTP to confirm it is yours.</p>

        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor="partner-phone" className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-gray-500">
              <span>Mobile Number</span>
              {verified && <span className="flex items-center gap-1 text-[10px] font-bold normal-case text-emerald-600"><FiCheck className="h-3 w-3 stroke-[3]" /> Verified</span>}
            </label>
            <div className="relative rounded-2xl border border-gray-200 overflow-hidden focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35] transition-all">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                <span className="text-gray-500 font-medium text-sm border-r border-gray-200 pr-3">+91</span>
              </div>
              <input
                id="partner-phone"
                type="tel" inputMode="tel" autoComplete="tel" maxLength={10}
                value={form.phone || ''}
                onChange={(e) => onPhone(e.target.value)}
                placeholder="98765 43210"
                className="block w-full pl-16 pr-4 py-2.5 bg-transparent border-0 text-sm text-gray-900 focus:outline-none focus:ring-0 focus:border-0"
              />
            </div>
            {!verified && (
              <p className="mt-1.5 text-[11px] text-gray-400">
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
            <label htmlFor="partner-otp" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-gray-500">OTP (6-digit)</label>
            <div className="flex gap-2.5">
              <div className="flex-1 relative rounded-2xl border border-gray-200 overflow-hidden focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35] transition-all">
                <input
                  id="partner-otp"
                  type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                  disabled={verified}
                  value={verified ? '••••••' : otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter OTP"
                  className="block w-full px-4 py-2.5 bg-transparent border-0 text-sm text-gray-900 tracking-[0.2em] placeholder:tracking-normal focus:outline-none focus:ring-0 focus:border-0 disabled:text-gray-500"
                />
              </div>
              {verified ? (
                <span className="w-24 shrink-0 flex items-center justify-center gap-1.5 rounded-2xl border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-600"><FiCheck className="h-3.5 w-3.5 stroke-[3]" /> Verified</span>
              ) : (
                <button
                  type="button" onClick={verify}
                  disabled={!otpSent || otp.length !== 6 || verifying}
                  className="w-24 shrink-0 rounded-2xl border bg-[#B33A35]/[0.07] text-xs font-bold transition-all active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  style={{ borderColor: BRAND, color: BRAND }}
                >
                  {verifying ? '...' : 'Verify'}
                </button>
              )}
            </div>
          </div>

          <button
            type="button" onClick={onDone} disabled={!verified}
            className="w-full py-3 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-2xl transition-all duration-300 text-center flex justify-center items-center gap-2 shadow-lg shadow-[#B33A35]/20 cursor-pointer active:scale-[0.98]"
          >
            <span>Next</span>
            <FiArrowRight />
          </button>
        </div>
      </div>

      <p className="mt-4 text-center text-xs text-gray-500 font-medium">
        Already registered?{' '}
        <Link to="/vendor/login" className="text-[#B33A35] hover:text-[#9E2E2A] font-semibold transition-colors">Login</Link>
      </p>
    </div>
  );
};

export default StepMobile;

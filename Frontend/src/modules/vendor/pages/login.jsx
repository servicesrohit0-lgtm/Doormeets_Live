import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { FiPhone, FiArrowRight, FiChevronLeft, FiLock, FiEye, FiEyeOff, FiCheckCircle, FiX } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { sendOTP, verifyLogin, checkStatus, loginWithPasscode, setPasscode } from '../services/authService';
import Logo from '../../../components/common/Logo';
import LogoLoader from '../../../components/common/LogoLoader';
import loginIllustration from '../../../assets/images/loginpage.png';

import { z } from "zod";

// Zod schema
const phoneSchema = z.object({
  phone: z.string().regex(/^[6-9]\d{9}$/, "Please enter a valid 10-digit Indian phone number"),
});

const clearOtherRoleTokens = (otherRole) => {
  const keys = otherRole === 'worker'
    ? ['workerAccessToken', 'workerRefreshToken', 'workerData']
    : ['vendorAccessToken', 'vendorRefreshToken', 'vendorData'];
  keys.forEach((key) => {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  });
};

const VendorLogin = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [isCheckingAuth, setIsCheckingAuth] = useState(() => {
    const workerToken = localStorage.getItem('workerAccessToken') || sessionStorage.getItem('workerAccessToken');
    const vendorToken = localStorage.getItem('vendorAccessToken') || sessionStorage.getItem('vendorAccessToken');
    return !!(workerToken || vendorToken);
  });
  const [step, setStep] = useState('phone'); // 'phone', 'passcode', or 'otp'
  const [phoneNumber, setPhoneNumber] = useState(location.state?.phone || '');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [otpToken, setOtpToken] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const toastShownRef = useRef(false);

  // Passcode state
  const [passcode, setPasscodeVal] = useState(['', '', '', '']);
  const [passcodeError, setPasscodeError] = useState('');
  const [showPasscodeText, setShowPasscodeText] = useState(false);
  const [showSetPasscodeModal, setShowSetPasscodeModal] = useState(false);
  const [newPasscode, setNewPasscode] = useState(['', '', '', '']);
  const [confirmPasscode, setConfirmPasscode] = useState(['', '', '', '']);
  const [showNewPasscodeText, setShowNewPasscodeText] = useState(false);
  const [showConfirmPasscodeText, setShowConfirmPasscodeText] = useState(false);
  const [verifiedVendorData, setVerifiedVendorData] = useState(null);
  const [passcodeModalError, setPasscodeModalError] = useState('');

  // Show prefill toast
  useEffect(() => {
    if (location.state?.phone && !toastShownRef.current) {
      toast.success('Phone number prefilled. Please login.');
      toastShownRef.current = true;
    }
  }, [location.state]);

  // Timer countdown effect
  useEffect(() => {
    let interval;
    if (resendTimer > 0) {
      interval = setInterval(() => {
        setResendTimer((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [resendTimer]);

  // Refs for auto-focus
  const phoneInputRef = useRef(null);
  const otpInputRefs = useRef([]);
  const passcodeRefs = useRef([]);
  const newPasscodeRefs = useRef([]);
  const confirmPasscodeRefs = useRef([]);

  // Auto-focus and session restore logic
  useEffect(() => {
    const workerToken = localStorage.getItem('workerAccessToken') || sessionStorage.getItem('workerAccessToken');
    const vendorToken = localStorage.getItem('vendorAccessToken') || sessionStorage.getItem('vendorAccessToken');
    
    if (workerToken) {
      navigate('/worker/dashboard', { replace: true });
      return;
    }
    if (vendorToken) {
      navigate('/vendor/dashboard', { replace: true });
      return;
    }

    setIsCheckingAuth(false);

    if (step === 'phone' && phoneInputRef.current) {
      setTimeout(() => phoneInputRef.current?.focus(), 100);
    } else if (step === 'passcode' && passcodeRefs.current[0]) {
      setTimeout(() => passcodeRefs.current[0]?.focus(), 100);
    } else if (step === 'otp' && otpInputRefs.current[0]) {
      setTimeout(() => otpInputRefs.current[0]?.focus(), 100);
    }
  }, [step, navigate]);

  const handlePhoneSubmit = async (e) => {
    e.preventDefault();

    // Zod Validation
    const validationResult = phoneSchema.safeParse({ phone: phoneNumber });
    if (!validationResult.success) {
      toast.error(validationResult.error.issues[0].message);
      return;
    }

    const cleanPhone = phoneNumber.replace(/\D/g, '');
    setIsLoading(true);
    try {
      // Check if vendor exists and has passcode set
      try {
        const statusRes = await checkStatus(cleanPhone);
        // registered, everything submitted, waiting for the admin: no OTP, show "under review" right away
        if (statusRes?.success && statusRes?.exists && statusRes?.awaitingApproval) {
          localStorage.removeItem('vendorAccessToken');
          localStorage.removeItem('vendorRefreshToken');
          localStorage.removeItem('vendorData');
          sessionStorage.removeItem('pendingVendorId');
          sessionStorage.setItem('pendingPhone', cleanPhone);
          setIsLoading(false);
          navigate('/vendor/pending-approval', { state: { phone: cleanPhone, pvMethod: statusRes.pvMethod } });
          return;
        }
        if (statusRes?.success && statusRes?.exists && statusRes?.hasPasscode) {
          setIsLoading(false);
          setStep('passcode');
          setPasscodeVal(['', '', '', '']);
          setPasscodeError('');
          return;
        }
      } catch (statusErr) {
        console.warn('Check status fallback to OTP:', statusErr);
      }

      const response = await sendOTP(cleanPhone);
      if (response.success) {
        if (response.vendor?.adminApproval?.toLowerCase() === 'pending') {
          navigate('/vendor/pending-approval');
          return;
        }

        setOtpToken(response.token);
        setIsLoading(false);
        setStep('otp');
        setResendTimer(120);
        toast.success('OTP sent successfully');

        import('./Dashboard/index.jsx').catch(() => {});
        import('../routes/index.jsx').catch(() => {});
      } else {
        setIsLoading(false);
        toast.error(response.message || 'Failed to send OTP');
      }
    } catch (err) {
      console.error('Login OTP Error:', err);
      setIsLoading(false);
      
      if (err.response?.status === 404) {
        toast.error('Number not registered. Please register first.');
        setTimeout(() => {
          navigate('/vendor/signup', { state: { phone: cleanPhone } });
        }, 1500);
      } else {
        const errorMessage = err.response?.data?.message || 'Failed to send OTP. Please try again.';
        toast.error(errorMessage);
      }
    }
  };

  const handlePasscodeChange = (index, value) => {
    if (passcodeError) setPasscodeError('');
    const raw = value.replace(/\D/g, '');
    if (raw.length > 1) {
      if (index === 0 && raw.length === 4) {
        setPasscodeVal(raw.split(''));
        passcodeRefs.current[3]?.focus();
        return;
      }
    }
    const cleanValue = raw ? raw.slice(-1) : '';
    const updated = [...passcode];
    updated[index] = cleanValue;
    setPasscodeVal(updated);

    if (cleanValue && index < 3) {
      passcodeRefs.current[index + 1]?.focus();
    }
  };

  const handlePasscodeKeyDown = (index, e) => {
    if (passcodeError) setPasscodeError('');
    if (e.key === 'Backspace' && !passcode[index] && index > 0) {
      passcodeRefs.current[index - 1]?.focus();
    }
  };

  // Auto-submit passcode on 4th digit
  useEffect(() => {
    const code = passcode.join('');
    if (code.length === 4 && !isLoading && step === 'passcode') {
      handlePasscodeSubmit(null, code);
    }
  }, [passcode, step]);

  const handlePasscodeSubmit = async (e, directCode = null) => {
    if (e && e.preventDefault) e.preventDefault();
    const code = directCode || passcode.join('');
    if (code.length !== 4) {
      toast.error('Please enter complete 4-digit passcode');
      return;
    }
    setIsLoading(true);
    try {
      const response = await loginWithPasscode({
        phone: phoneNumber.replace(/\D/g, ''),
        passcode: code
      });

      if (response.success) {
        // loginWithPasscode() (the service function) already stored the right tokens under the
        // right localStorage keys for whichever role logged in — this just needs to navigate
        // correctly. Workers have no approval-status gate to check, unlike vendors below.
        if (response.isWorker) {
          navigate('/worker', { replace: true });
          toast.success('Welcome Back! Logged in successfully.');
          return;
        }

        clearOtherRoleTokens('worker');

        if (response.vendor?.adminApproval === 'rejected' || response.vendor?.approvalStatus === 'REJECTED') {
          setIsLoading(false);
          toast.error('Your application has been rejected.');
          return;
        }

        const isApproved = response.vendor?.approvalStatus?.toLowerCase() === 'approved';
        if (!isApproved) {
          if (response.vendor?._id || response.vendor?.id) {
            sessionStorage.setItem('pendingVendorId', (response.vendor._id || response.vendor.id).toString());
          }
          navigate('/vendor/verification');
          return;
        }

        navigate('/vendor', { replace: true });
        toast.success('Welcome Back! Logged in successfully.');
      } else {
        const errMsg = response.message || 'Incorrect passcode';
        setIsLoading(false);
        setPasscodeError(errMsg);
        setPasscodeVal(['', '', '', '']);
        setTimeout(() => passcodeRefs.current[0]?.focus(), 50);
        toast.error(errMsg);
      }
    } catch (error) {
      setIsLoading(false);
      const errMsg = error.response?.data?.message || 'Incorrect passcode. Please try again.';
      setPasscodeError(errMsg);
      setPasscodeVal(['', '', '', '']);
      setTimeout(() => passcodeRefs.current[0]?.focus(), 50);
      toast.error(errMsg);
    }
  };

  const handleRequestOtpFallback = async () => {
    setIsLoading(true);
    try {
      const cleanPhone = phoneNumber.replace(/\D/g, '');
      const response = await sendOTP(cleanPhone);
      if (response.success) {
        setOtpToken(response.token);
        setStep('otp');
        setResendTimer(120);
        setOtp(['', '', '', '', '', '']);
        setPasscodeVal(['', '', '', '']);
        setPasscodeError('');
        toast.success('OTP sent for verification!');
      } else {
        toast.error(response.message || 'Failed to send OTP');
      }
    } catch (err) {
      toast.error('Error sending OTP');
    } finally {
      setIsLoading(false);
    }
  };

  const handleOtpChange = (index, value) => {
    const cleanValue = value.replace(/\D/g, '').slice(0, 1);
    const newOtp = [...otp];
    newOtp[index] = cleanValue;
    setOtp(newOtp);

    if (cleanValue && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  // Auto-verify as last digit enters
  const handleOtpSubmitRef = useRef(null);
  useEffect(() => {
    handleOtpSubmitRef.current = handleOtpSubmit;
  });
  useEffect(() => {
    const otpValue = otp.join('');
    if (otpValue.length === 6 && !isLoading && otpToken) {
      handleOtpSubmitRef.current?.();
    }
  }, [otp]);

  const handleOtpSubmit = async (e, directOtpValue = null) => {
    if (e) e.preventDefault();
    const otpValue = directOtpValue || otp.join('');
    if (otpValue.length !== 6) {
      toast.error('Please enter complete OTP');
      return;
    }
    if (!otpToken) {
      toast.error('Please request OTP first');
      return;
    }
    setIsLoading(true);
    try {
      const response = await verifyLogin({
        phone: phoneNumber.replace(/\D/g, ''),
        otp: otpValue
      });

      if (response.success) {
        if (response.isNewUser) {
          navigate('/vendor/signup', {
            state: { phone: phoneNumber.replace(/\D/g, ''), verificationToken: response.verificationToken }
          });
          toast.success('Phone verified! Please complete registration.');
        } else {
          if (response.isWorker) {
            clearOtherRoleTokens('vendor');
            localStorage.setItem('workerAccessToken', response.accessToken);
            localStorage.setItem('workerRefreshToken', response.refreshToken);
            localStorage.setItem('workerData', JSON.stringify(response.worker));
            localStorage.setItem('role', 'worker');
            navigate('/worker', { replace: true });
            toast.success('Welcome Back! Logged into worker account.');
            return;
          }

          if (response.vendor?.adminApproval === 'rejected' || response.vendor?.adminApproval === 'REJECTED' || response.vendor?.approvalStatus === 'REJECTED') {
            setIsLoading(false);
            toast.error('Your application has been rejected.');
            return;
          }

          const isApproved = response.vendor?.approvalStatus?.toLowerCase() === 'approved';
          if (!isApproved) {
            clearOtherRoleTokens('worker');
            localStorage.setItem('vendorAccessToken', response.accessToken);
            localStorage.setItem('vendorRefreshToken', response.refreshToken);
            localStorage.setItem('vendorData', JSON.stringify(response.vendor));
            localStorage.setItem('role', 'vendor');
            if (response.vendor?._id || response.vendor?.id) {
              sessionStorage.setItem('pendingVendorId', (response.vendor._id || response.vendor.id).toString());
            }
            navigate('/vendor/verification');
            return;
          }

          clearOtherRoleTokens('worker');
          localStorage.setItem('vendorAccessToken', response.accessToken);
          localStorage.setItem('vendorRefreshToken', response.refreshToken);
          localStorage.setItem('vendorData', JSON.stringify(response.vendor));
          localStorage.setItem('role', 'vendor');

          // If vendor doesn't have a passcode yet, prompt to create one
          if (!response.vendor?.hasPasscode) {
            setVerifiedVendorData(response.vendor);
            setIsLoading(false);
            setShowSetPasscodeModal(true);
            return;
          }

          navigate('/vendor', { replace: true });
          toast.success('Welcome Back! Logged in successfully.');
        }
      } else {
        setIsLoading(false);
        toast.error(response.message || 'Login failed');
      }
    } catch (error) {
      setIsLoading(false);
      const errorMessage = error.response?.data?.message || 'Verification failed. Please try again.';
      toast.error(errorMessage);
    }
  };

  const handleSaveNewPasscode = async (e, directP1 = null, directP2 = null) => {
    if (e && e.preventDefault) e.preventDefault();
    setPasscodeModalError('');
    const p1 = directP1 || newPasscode.join('');
    const p2 = directP2 || confirmPasscode.join('');

    if (p1.length !== 4 || p2.length !== 4) {
      const msg = 'Please enter 4-digit passcode in both fields.';
      setPasscodeModalError(msg);
      toast.error(msg);
      return;
    }
    if (p1 !== p2) {
      const msg = 'Passcodes do not match! Please enter correct passcode.';
      setPasscodeModalError(msg);
      setConfirmPasscode(['', '', '', '']);
      setTimeout(() => confirmPasscodeRefs.current[0]?.focus(), 50);
      toast.error(msg);
      return;
    }

    setIsLoading(true);
    try {
      const cleanPhone = phoneNumber.replace(/\D/g, '');
      let localVendor = {};
      try {
        localVendor = JSON.parse(localStorage.getItem('vendorData') || '{}');
      } catch (e) {}

      const vendorId = verifiedVendorData?._id || verifiedVendorData?.id || localVendor?.id || localVendor?._id;
      const res = await setPasscode({
        phone: cleanPhone,
        vendorId,
        passcode: p1
      });

      if (res.success) {
        toast.success('Passcode created successfully!');
        setShowSetPasscodeModal(false);
        navigate('/vendor', { replace: true });
      } else {
        toast.error(res.message || 'Failed to set passcode');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to set passcode');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSkipSetPasscode = () => {
    setShowSetPasscodeModal(false);
    navigate('/vendor', { replace: true });
  };

  if (isCheckingAuth) {
    return <LogoLoader fullScreen={true} size="w-16 h-16" />;
  }

  return (
    <div className="min-h-[100dvh] flex flex-col justify-start md:justify-center md:py-12 md:px-6 lg:px-8 relative overflow-x-hidden font-['Montserrat'] bg-[#F4F5F8] md:bg-gray-100 text-gray-900">
      <div className="w-full max-w-md mx-auto md:rounded-3xl md:shadow-2xl overflow-hidden flex flex-col min-h-[100dvh] md:min-h-0 relative animate-fade-in bg-white border-0 md:border md:border-gray-100">
        
        {/* Top Section: Header Banner with Illustration */}
        <div className="w-full h-[220px] relative flex items-center justify-center select-none border-b border-gray-100 overflow-hidden bg-[#F4F5F8]">
          <img 
            src={loginIllustration} 
            alt="Vendor Sign In" 
            loading="eager"
            fetchPriority="high"
            className="w-full h-full object-cover scale-105 transition-all duration-300" 
            style={{ transform: 'scale(1.05)' }}
          />
        </div>

        {/* Bottom Section: Form Fields */}
        <div className="flex-1 bg-white px-7 py-6 flex flex-col justify-between">
          <div>
            <h2 className="text-xl font-bold text-gray-900 tracking-tight">
              {step === 'phone'
                ? 'Vendor Sign In'
                : step === 'passcode'
                ? 'Enter Security Passcode'
                : 'Verify Identity'}
            </h2>
            <p className="mt-1 text-xs text-gray-500 font-normal">
              {step === 'phone'
                ? 'Manage your services and bookings'
                : step === 'passcode'
                ? `Enter your 4-digit PIN for ${phoneNumber}`
                : `We've sent a 6-digit code to ${phoneNumber}`
              }
            </p>

            <div className="mt-4">
              {/* STEP 1: PHONE */}
              {step === 'phone' && (
                <form className="space-y-4" onSubmit={handlePhoneSubmit}>
                  <div>
                    <label htmlFor="phone" className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5">
                      Phone Number
                    </label>
                    <div className="relative rounded-2xl border border-gray-200 overflow-hidden focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35] transition-all">
                      <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                        <span className="text-gray-500 font-medium text-sm border-r border-gray-200 pr-3">+91</span>
                      </div>
                      <input
                        ref={phoneInputRef}
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        maxLength={10}
                        name="phone"
                        id="phone"
                        className="block w-full pl-16 pr-4 py-2.5 bg-transparent border-0 text-sm text-gray-900 focus:outline-none focus:ring-0 focus:border-0"
                        placeholder="98765 43210"
                        value={phoneNumber}
                        onChange={(e) => {
                          let raw = e.target.value;
                          let digits = raw.replace(/\D/g, '');
                          if (digits.length > 10 && digits.startsWith('91')) {
                            digits = digits.slice(2);
                          } else if (digits.length > 10 && digits.startsWith('0')) {
                            digits = digits.slice(1);
                          }
                          digits = digits.slice(0, 10);
                          if (digits.length === 0) {
                            setPhoneNumber('');
                            return;
                          }
                          if (/^[6-9]/.test(digits)) {
                            setPhoneNumber(digits);
                          }
                        }}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || phoneNumber.length < 10}
                    className="w-full py-3 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-2xl transition-all duration-300 text-center flex justify-center items-center gap-2 shadow-lg shadow-[#B33A35]/20 cursor-pointer active:scale-[0.98]"
                  >
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>Continue</span>
                        <FiArrowRight />
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* STEP 2: PASSCODE */}
              {step === 'passcode' && (
                <form className="space-y-5" onSubmit={handlePasscodeSubmit}>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-2 text-center">
                      Enter 4-Digit Passcode
                    </label>
                    <div className="flex items-center justify-center gap-2 py-1">
                      <div className="flex gap-2.5">
                        {passcode.map((digit, index) => (
                          <input
                            key={index}
                            ref={(el) => (passcodeRefs.current[index] = el)}
                            type={showPasscodeText ? "text" : "password"}
                            inputMode="numeric"
                            maxLength={1}
                            value={digit}
                            onChange={(e) => handlePasscodeChange(index, e.target.value)}
                            onKeyDown={(e) => handlePasscodeKeyDown(index, e)}
                            className="w-12 h-13 text-center text-2xl font-bold bg-[#FFF5F5] border border-[#FCD7D9] rounded-xl focus:bg-white focus:border-[#B33A35] focus:ring-1 focus:ring-[#B33A35] outline-none transition-all text-[#B33A35]"
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowPasscodeText(!showPasscodeText)}
                        className="p-2 text-gray-400 hover:text-[#B33A35] transition-colors cursor-pointer rounded-lg hover:bg-gray-100"
                        title={showPasscodeText ? "Hide Digits" : "Show Digits"}
                      >
                        {showPasscodeText ? <FiEyeOff className="w-4 h-4 text-[#B33A35]" /> : <FiEye className="w-4 h-4" />}
                      </button>
                    </div>
                    {passcodeError && (
                      <p className="text-center text-xs font-semibold text-red-500 mt-2">
                        {passcodeError}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-medium pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setStep('phone');
                        setPasscodeVal(['', '', '', '']);
                        setPasscodeError('');
                      }}
                      className="flex items-center text-gray-500 hover:text-[#B33A35] transition-colors gap-0.5 cursor-pointer"
                    >
                      <FiChevronLeft /> Change Number
                    </button>

                    <button
                      type="button"
                      onClick={handleRequestOtpFallback}
                      disabled={isLoading}
                      className="text-[#B33A35] hover:text-[#9E2E2A] font-semibold transition-colors cursor-pointer"
                    >
                      Forgot Passcode? Login with OTP
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || passcode.join('').length !== 4}
                    className="w-full py-3 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-2xl transition-all duration-300 text-center flex justify-center items-center gap-2 shadow-lg shadow-[#B33A35]/20 cursor-pointer active:scale-[0.98]"
                  >
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>Login to Dashboard</span>
                        <FiArrowRight />
                      </>
                    )}
                  </button>
                </form>
              )}

              {/* STEP 3: OTP */}
              {step === 'otp' && (
                <form className="space-y-4" onSubmit={handleOtpSubmit}>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-2 text-center">
                      Enter OTP Code
                    </label>
                    <div className="flex justify-between gap-2.5 py-1">
                      {otp.map((digit, index) => (
                        <input
                          key={index}
                          ref={(el) => (otpInputRefs.current[index] = el)}
                          type="text"
                          inputMode="numeric"
                          maxLength={1}
                          value={digit}
                          onChange={(e) => handleOtpChange(index, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(index, e)}
                          className="w-full h-11 text-center text-lg font-semibold bg-[#FFF5F5] border border-[#FCD7D9] rounded-xl focus:bg-white focus:border-[#B33A35] focus:ring-1 focus:ring-[#B33A35] outline-none transition-all text-[#B33A35]"
                        />
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setOtp(['', '', '', '', '', '']);
                        setOtpToken('');
                        setStep('phone');
                        setResendTimer(0);
                      }}
                      className="flex items-center text-gray-500 hover:text-[#B33A35] transition-colors gap-0.5 cursor-pointer"
                    >
                      <FiChevronLeft /> Edit number
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        if (isLoading || resendTimer > 0) return;
                        try {
                          setIsLoading(true);
                          const response = await sendOTP(phoneNumber.replace(/\D/g, ''));
                          if (response.success) {
                            setOtpToken(response.token);
                            setResendTimer(120);
                            toast.success('New code sent!');
                          }
                        } catch (err) {
                          toast.error('Error sending OTP');
                        } finally {
                          setIsLoading(false);
                        }
                      }}
                      disabled={isLoading || resendTimer > 0}
                      className="text-[#B33A35] hover:text-[#9E2E2A] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {resendTimer > 0
                        ? `Resend in ${Math.floor(resendTimer / 60)}:${String(resendTimer % 60).padStart(2, '0')}`
                        : 'Resend OTP'}
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || otp.join('').length !== 6}
                    className="w-full py-3 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-2xl transition-all duration-300 text-center flex justify-center items-center gap-2 shadow-lg shadow-[#B33A35]/20 cursor-pointer active:scale-[0.98]"
                  >
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>Login to Dashboard</span>
                        <FiArrowRight />
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Footer Navigation */}
          <div className="mt-4">
            {step === 'phone' && (
              <p className="text-center text-xs text-gray-500 font-medium">
                Don't have a partner account?{' '}
                <Link to="/vendor/signup" state={{ phone: phoneNumber }} className="text-[#B33A35] hover:text-[#9E2E2A] font-semibold transition-colors">
                  Register as a partner
                </Link>
              </p>
            )}
            <p className="mt-2 text-center text-[10px] text-gray-400 font-normal">
              By continuing, you agree to Doormeets' <Link to="/vendor/terms-and-conditions" className="text-gray-500 hover:text-gray-700 underline font-medium">Terms & Conditions</Link> & <Link to="/vendor/privacy-policy" className="text-gray-500 hover:text-gray-700 underline font-medium">Privacy Policy</Link>
            </p>
            <p className="mt-1.5 text-center text-[11px] text-gray-400 font-normal">
              Need help? <Link to="/vendor/contact-support" className="text-[#B33A35] hover:underline font-semibold">Contact Support</Link>
            </p>
            <p className="mt-1 text-center text-[10px] text-gray-400 font-normal">
              &copy; {new Date().getFullYear()} Doormeets. All rights reserved.
            </p>
          </div>
        </div>

      </div>

      {/* Set Passcode Popup Modal (after OTP login) */}
      {showSetPasscodeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm rounded-3xl p-6 shadow-2xl relative bg-white text-gray-900 border border-gray-100">
            <button
              onClick={handleSkipSetPasscode}
              className="absolute top-4 right-4 p-2 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <FiX className="w-5 h-5" />
            </button>

            <div className="text-center mb-5">
              <div className="w-12 h-12 rounded-full bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center mx-auto mb-3">
                <FiLock className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold">Set Your Passcode</h3>
              <p className="text-xs text-gray-500 mt-1">
                Create a 4-digit passcode for faster instant login next time.
              </p>
            </div>

            <form onSubmit={handleSaveNewPasscode} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5 text-center">
                  Enter 4-Digit Passcode
                </label>
                <div className="flex items-center justify-center gap-2.5">
                  <div className="flex gap-2.5">
                    {newPasscode.map((digit, index) => (
                      <input
                        key={index}
                        ref={(el) => (newPasscodeRefs.current[index] = el)}
                        type={showNewPasscodeText ? "text" : "password"}
                        inputMode="numeric"
                        maxLength={2}
                        value={digit}
                        onChange={(e) => {
                          if (passcodeModalError) setPasscodeModalError('');
                          const raw = e.target.value.replace(/\D/g, '');
                          if (index === 0 && raw.length === 4) {
                            setNewPasscode(raw.split(''));
                            newPasscodeRefs.current[3]?.focus();
                            return;
                          }
                          const val = raw ? raw.slice(-1) : '';
                          const copy = [...newPasscode];
                          copy[index] = val;
                          setNewPasscode(copy);
                          if (val && index < 3) {
                            newPasscodeRefs.current[index + 1]?.focus();
                          } else if (val && index === 3) {
                            confirmPasscodeRefs.current[0]?.focus();
                          }
                        }}
                        onKeyDown={(e) => {
                          if (passcodeModalError) setPasscodeModalError('');
                          if (e.key === 'Backspace' && !newPasscode[index] && index > 0) {
                            newPasscodeRefs.current[index - 1]?.focus();
                          }
                        }}
                        className="w-11 h-12 text-center text-xl font-bold border rounded-xl outline-none transition-all bg-[#FFF5F5] border-[#FCD7D9] text-[#B33A35] focus:border-[#B33A35]"
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewPasscodeText(!showNewPasscodeText)}
                    className="p-1.5 text-gray-400 hover:text-[#B33A35] transition-colors cursor-pointer rounded-lg hover:bg-gray-100"
                    title={showNewPasscodeText ? "Hide Digits" : "Show Digits"}
                  >
                    {showNewPasscodeText ? <FiEyeOff className="w-4 h-4 text-[#B33A35]" /> : <FiEye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5 text-center">
                  Confirm Passcode
                </label>
                <div className="flex items-center justify-center gap-2.5">
                  <div className="flex gap-2.5">
                    {confirmPasscode.map((digit, index) => (
                      <input
                        key={index}
                        ref={(el) => (confirmPasscodeRefs.current[index] = el)}
                        type={showConfirmPasscodeText ? "text" : "password"}
                        inputMode="numeric"
                        maxLength={2}
                        value={digit}
                        onChange={(e) => {
                          if (passcodeModalError) setPasscodeModalError('');
                          const raw = e.target.value.replace(/\D/g, '');
                          if (index === 0 && raw.length === 4) {
                            const chars = raw.split('');
                            setConfirmPasscode(chars);
                            confirmPasscodeRefs.current[3]?.focus();
                            if (newPasscode.join('').length === 4) {
                              handleSaveNewPasscode(null, newPasscode.join(''), chars.join(''));
                            }
                            return;
                          }
                          const val = raw ? raw.slice(-1) : '';
                          const copy = [...confirmPasscode];
                          copy[index] = val;
                          setConfirmPasscode(copy);
                          if (val && index < 3) {
                            confirmPasscodeRefs.current[index + 1]?.focus();
                          } else if (val && index === 3) {
                            if (newPasscode.join('').length === 4 && copy.join('').length === 4) {
                              handleSaveNewPasscode(null, newPasscode.join(''), copy.join(''));
                            }
                          }
                        }}
                        onKeyDown={(e) => {
                          if (passcodeModalError) setPasscodeModalError('');
                          if (e.key === 'Backspace' && !confirmPasscode[index] && index > 0) {
                            confirmPasscodeRefs.current[index - 1]?.focus();
                          }
                        }}
                        className="w-11 h-12 text-center text-xl font-bold border rounded-xl outline-none transition-all bg-[#FFF5F5] border-[#FCD7D9] text-[#B33A35] focus:border-[#B33A35]"
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowConfirmPasscodeText(!showConfirmPasscodeText)}
                    className="p-1.5 text-gray-400 hover:text-[#B33A35] transition-colors cursor-pointer rounded-lg hover:bg-gray-100"
                    title={showConfirmPasscodeText ? "Hide Digits" : "Show Digits"}
                  >
                    {showConfirmPasscodeText ? <FiEyeOff className="w-4 h-4 text-[#B33A35]" /> : <FiEye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {passcodeModalError && (
                <p className="text-center text-xs font-bold text-red-500 my-1">
                  ⚠️ {passcodeModalError}
                </p>
              )}

              <div className="pt-2 space-y-2">
                <button
                  type="button"
                  onClick={handleSaveNewPasscode}
                  disabled={isLoading}
                  className="w-full py-3 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-2xl transition-all text-center flex justify-center items-center gap-2 cursor-pointer shadow-lg shadow-[#B33A35]/20"
                >
                  {isLoading ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <span>Save Passcode & Continue</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleSkipSetPasscode}
                  className="w-full py-2 text-xs font-medium text-gray-500 hover:text-gray-800 transition"
                >
                  Skip for now
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default VendorLogin;

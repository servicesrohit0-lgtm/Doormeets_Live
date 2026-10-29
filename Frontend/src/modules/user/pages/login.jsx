import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { FiPhone, FiArrowRight, FiCheckCircle, FiChevronLeft, FiLock, FiKey, FiEye, FiEyeOff, FiShield, FiX } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { userAuthService } from '../../../services/authService';
import Logo from '../../../components/common/Logo';
import LogoLoader from '../../../components/common/LogoLoader';
import loginIllustration from '../../../assets/images/loginpage.png';
import loginIllustrationDark from '../../../assets/images/pages/Home/loginpageDark.png';
import { useTheme } from '../../../context/ThemeContext';
import { useCart } from '../../../context/CartContext';
import { apiCache } from '../../../utils/apiCache';

import { z } from "zod";

// Zod schema
const phoneSchema = z.object({
  phone: z.string().trim().min(1, "Please enter phone number").regex(/^[6-9]\d{9}$/, "Please enter a valid 10-digit Indian phone number"),
});

const Login = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const returnUrl = location.state?.from || '/user/home';
  const { isDark } = useTheme();
  const { fetchCart } = useCart();
  const [step, setStep] = useState('phone'); // 'phone', 'passcode', 'otp'
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [otpToken, setOtpToken] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [otpError, setOtpError] = useState('');

  // Passcode state
  const [passcode, setPasscodeVal] = useState(['', '', '', '']);
  const [passcodeError, setPasscodeError] = useState('');
  const [showSetPasscodeModal, setShowSetPasscodeModal] = useState(false);
  // OTP requested from the passcode screen means the user has forgotten the old PIN.
  // A successful OTP verification must therefore lead to a new PIN, even though the
  // account still reports hasPasscode=true for the forgotten one.
  const [isForgotPasscodeFlow, setIsForgotPasscodeFlow] = useState(false);
  const [newPasscode, setNewPasscode] = useState(['', '', '', '']);
  const [confirmPasscode, setConfirmPasscode] = useState(['', '', '', '']);
  const [verifiedUserData, setVerifiedUserData] = useState(null);
  const [showNewPasscodeText, setShowNewPasscodeText] = useState(false);
  const [showConfirmPasscodeText, setShowConfirmPasscodeText] = useState(false);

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

  // Refs for focus management
  const phoneInputRef = useRef(null);
  const otpInputRefs = useRef([]);
  const passcodeRefs = useRef([]);
  const newPasscodeRefs = useRef([]);
  const confirmPasscodeRefs = useRef([]);

  // Preload login illustrations immediately
  useEffect(() => {
    const imgLight = new Image();
    imgLight.src = loginIllustration;
    const imgDark = new Image();
    imgDark.src = loginIllustrationDark;
  }, []);

  // Auto-focus logic
  useEffect(() => {
    if (localStorage.getItem('accessToken')) {
      navigate('/user/home', { replace: true });
      return;
    }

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
    setIsForgotPasscodeFlow(false);

    const validationResult = phoneSchema.safeParse({ phone: phoneNumber });
    if (!validationResult.success) {
      toast.error(validationResult.error.errors[0].message);
      return;
    }

    setIsLoading(true);
    try {
      const cleanPhone = phoneNumber.replace(/\D/g, '');
      const statusRes = await userAuthService.checkStatus(cleanPhone);

      if (statusRes.success && statusRes.exists && statusRes.hasPasscode) {
        setIsLoading(false);
        setStep('passcode');
        setPasscodeVal(['', '', '', '']);
        setPasscodeError('');
      } else {
        const response = await userAuthService.sendOTP(cleanPhone);
        if (response.success) {
          setOtpToken(response.token);
          setIsLoading(false);
          setStep('otp');
          setResendTimer(120);
          toast.success(
            <div className="flex items-center gap-2">
              <FiCheckCircle className="text-green-500" />
              <span>OTP sent successfully!</span>
            </div>
          );
        } else {
          setIsLoading(false);
          toast.error(response.message || 'Failed to send OTP');
        }
      }
    } catch (error) {
      setIsLoading(false);
      toast.error(error.response?.data?.message || 'Failed to check account. Please try again.');
    }
  };

  const handlePasscodeChange = (index, value) => {
    if (passcodeError) setPasscodeError('');
    if (value && !/^\d+$/.test(value)) return;

    if (value.length > 1) {
      if (index === 0 && value.length === 4) {
        setPasscodeVal(value.split(''));
        passcodeRefs.current[3]?.focus();
        return;
      }
      return;
    }

    const updated = [...passcode];
    updated[index] = value;
    setPasscodeVal(updated);

    if (value && index < 3) {
      passcodeRefs.current[index + 1]?.focus();
    }
  };

  const handlePasscodeKeyDown = (index, e) => {
    if (passcodeError) setPasscodeError('');
    if (e.key === 'Backspace' && !passcode[index] && index > 0) {
      passcodeRefs.current[index - 1]?.focus();
    }
  };

  useEffect(() => {
    const code = passcode.join('');
    if (code.length === 4 && step === 'passcode' && !isLoading) {
      handlePasscodeSubmit();
    }
  }, [passcode]);

  const handlePasscodeSubmit = async (e) => {
    if (e) e.preventDefault();
    setPasscodeError('');
    const code = passcode.join('');
    if (code.length !== 4) {
      toast.error('Please enter complete 4-digit passcode');
      return;
    }
    setIsLoading(true);
    try {
      const response = await userAuthService.loginWithPasscode({
        phone: phoneNumber.replace(/\D/g, ''),
        passcode: code
      });

      if (response.success) {
        toast.success('Welcome back!');
        apiCache.clear();
        fetchCart();
        navigate(returnUrl, { replace: true });
      } else {
        const errMsg = response.message || 'Incorrect passcode';
        setIsLoading(false);
        setPasscodeError(errMsg);
        setPasscodeVal(['', '', '', '']);
        setTimeout(() => passcodeRefs.current[0]?.focus(), 50);
        toast.error(errMsg);
      }
    } catch (error) {
      const errMsg = error.response?.data?.message || 'Incorrect passcode. Please try again.';
      setIsLoading(false);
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
      const response = await userAuthService.sendOTP(cleanPhone);
      if (response.success) {
        setOtpToken(response.token);
        setIsForgotPasscodeFlow(true);
        setStep('otp');
        setResendTimer(120);
        setOtp(['', '', '', '', '', '']);
        toast.success('OTP sent for verification!');
      } else {
        toast.error(response.message || 'Failed to send OTP');
      }
    } catch {
      toast.error('Error sending OTP');
    } finally {
      setIsLoading(false);
    }
  };

  const handleOtpChange = (index, value) => {
    if (otpError) setOtpError('');
    if (value && !/^\d+$/.test(value)) return;

    if (value.length > 1) {
      if (index === 0 && value.length === 6) {
        const chars = value.split('');
        setOtp(chars);
        otpInputRefs.current[5]?.focus();
        return;
      }
      return;
    }

    const newOtp = [...otp];
    newOtp[index] = value;
    setOtp(newOtp);

    if (value && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (otpError) setOtpError('');
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const [focusedIndex, setFocusedIndex] = useState(null);

  useEffect(() => {
    const otpValue = otp.join('');
    if (otpValue.length === 6 && step === 'otp' && !isLoading && otpToken) {
      handleOtpSubmit();
    }
  }, [otp]);

  const handleOtpSubmit = async (e) => {
    if (e) e.preventDefault();
    setOtpError('');
    const otpValue = otp.join('');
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
      const response = await userAuthService.verifyLogin({
        phone: phoneNumber.replace(/\D/g, ''),
        otp: otpValue
      });

      if (response.success) {
        if (response.isNewUser) {
          toast.success('Phone verified! Please complete your registration.');
          navigate('/user/signup', {
            state: {
              phone: phoneNumber,
              verificationToken: response.verificationToken,
              from: returnUrl
            }
          });
        } else {
          setVerifiedUserData(response.user);
          // OTP is the identity check for a forgotten passcode. Do not ask for the
          // forgotten current PIN again; require the user to replace it now.
          if (isForgotPasscodeFlow || !response.user?.hasPasscode) {
            setIsLoading(false);
            setShowSetPasscodeModal(true);
          } else {
            toast.success('Welcome back!');
            apiCache.clear();
            fetchCart();
            navigate(returnUrl, { replace: true });
          }
        }
      } else {
        const errMsg = response.message || 'Invalid OTP';
        setIsLoading(false);
        setOtpError(errMsg);
        setOtp(['', '', '', '', '', '']);
        setTimeout(() => otpInputRefs.current[0]?.focus(), 50);
        toast.error(errMsg);
      }
    } catch (error) {
      const errMsg = error.response?.data?.message || 'Invalid OTP. Please try again.';
      setIsLoading(false);
      setOtpError(errMsg);
      setOtp(['', '', '', '', '', '']);
      setTimeout(() => otpInputRefs.current[0]?.focus(), 50);
      toast.error(errMsg);
    }
  };

  const handleSaveNewPasscode = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const p1 = newPasscode.join('');
    const p2 = confirmPasscode.join('');

    if (p1.length !== 4 || p2.length !== 4) {
      toast.error('Please enter 4-digit passcode.');
      return;
    }
    if (p1 !== p2) {
      toast.error('Passcodes do not match! Please enter correct passcode.');
      return;
    }

    setIsLoading(true);
    try {
      const cleanPhone = phoneNumber.replace(/\D/g, '');
      const res = await userAuthService.setPasscode({
        phone: cleanPhone,
        userId: verifiedUserData?.id,
        passcode: p1
      });

      if (res.success) {
        toast.success(isForgotPasscodeFlow ? 'Passcode reset successfully!' : 'Passcode created successfully!');
        apiCache.clear();
        fetchCart();
        setShowSetPasscodeModal(false);
        setIsForgotPasscodeFlow(false);
        navigate(returnUrl, { replace: true });
      } else {
        toast.error(res.message || 'Failed to set passcode');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to set passcode');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={`min-h-[100dvh] flex flex-col justify-start md:justify-center md:py-12 md:px-6 lg:px-8 relative overflow-x-hidden font-['Montserrat'] transition-colors ${isDark ? 'bg-zinc-950 text-white' : 'bg-[#F4F5F8] md:bg-gray-100 text-gray-900'}`}>
      <div className={`w-full max-w-md mx-auto md:rounded-3xl md:shadow-2xl overflow-hidden flex flex-col min-h-[100dvh] md:min-h-0 relative animate-fade-in transition-colors ${isDark ? 'bg-zinc-900 border-0 md:border md:border-zinc-800' : 'bg-white border-0 md:border md:border-gray-100'}`}>
        
        {/* Top Section: Header Banner with Illustration */}
        <div className={`w-full h-[220px] relative flex items-center justify-center select-none border-b overflow-hidden transition-colors ${isDark ? 'bg-zinc-800/80 border-zinc-800' : 'bg-[#F4F5F8] border-gray-100'}`}>
          <img
            src={loginIllustration}
            alt="Login Illustration Light"
            loading="eager"
            fetchPriority="high"
            className={`w-full h-full object-cover scale-105 transition-all duration-300 ${isDark ? 'hidden' : 'block'}`}
            style={{ transform: 'scale(1.05)' }}
          />
          <img
            src={loginIllustrationDark}
            alt="Login Illustration Dark"
            loading="eager"
            fetchPriority="high"
            className={`w-full h-full object-cover scale-105 transition-all duration-300 ${isDark ? 'block' : 'hidden'}`}
            style={{ transform: 'scale(1.05)' }}
          />
        </div>

        {/* Bottom Section: Form Fields */}
        <div className={`flex-1 px-7 py-6 flex flex-col justify-between transition-colors ${isDark ? 'bg-zinc-900 text-white' : 'bg-white text-gray-900'}`}>
          <div>
            <h2 className={`text-2xl font-semibold tracking-tight ${isDark ? 'text-white' : 'text-gray-900'}`}>
              {step === 'phone' ? 'Sign in' : step === 'passcode' ? 'Enter Passcode' : 'Verify your phone'}
            </h2>
            <p className="mt-1.5 text-sm text-gray-500 dark:text-zinc-400 font-normal">
              {step === 'phone'
                ? 'Please enter below details to continue.'
                : step === 'passcode'
                ? `Enter your 4-digit passcode for +91 ${phoneNumber}`
                : `We've sent a code to +91 ${phoneNumber}`
              }
            </p>

            <div className="mt-6">
              {step === 'phone' && (
                <form className="space-y-6" onSubmit={handlePhoneSubmit}>
                  <div>
                    <label htmlFor="phone" className="block text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-zinc-400 mb-2">
                      Mobile Number
                    </label>
                    <div className={`relative rounded-2xl border overflow-hidden transition-all ${isDark ? 'border-zinc-700 bg-zinc-800 focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35]' : 'border-gray-200 bg-white focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35]'}`}>
                      <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none z-10">
                        <span className={`font-medium text-sm border-r pr-3 ${isDark ? 'text-zinc-400 border-zinc-700' : 'text-gray-500 border-gray-200'}`}>+91</span>
                      </div>
                      <input
                        ref={phoneInputRef}
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        name="phone"
                        id="phone"
                        className={`block w-full pl-16 pr-4 py-3.5 border-0 text-sm focus:outline-none focus:ring-0 focus:border-0 ${isDark ? 'text-white placeholder-zinc-500' : 'text-gray-900 placeholder-gray-400'}`}
                        style={{
                          WebkitBoxShadow: isDark ? '0 0 0 30px #27272a inset' : '0 0 0 30px #ffffff inset',
                          WebkitTextFillColor: isDark ? '#ffffff' : '#111827',
                          caretColor: isDark ? '#ffffff' : '#111827'
                        }}
                        maxLength={10}
                        placeholder="Enter 10-digit number"
                        value={phoneNumber}
                        onChange={(e) => {
                          let raw = e.target.value;
                          let digits = raw.replace(/\D/g, '');
                          if (digits.length === 12 && digits.startsWith('91')) {
                            digits = digits.slice(2);
                          } else if (digits.length === 11 && digits.startsWith('0')) {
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
                    className="w-full py-3.5 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-2xl transition-all duration-300 text-center flex justify-center items-center gap-2 shadow-lg shadow-[#B33A35]/20 cursor-pointer active:scale-[0.98]"
                  >
                    {isLoading ? (
                      <LogoLoader fullScreen={false} inline={true} size="w-5 h-5" />
                    ) : (
                      <>
                        <span>Continue</span>
                        <FiArrowRight />
                      </>
                    )}
                  </button>
                </form>
              )}

              {step === 'passcode' && (
                <form className="space-y-6" onSubmit={handlePasscodeSubmit}>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-zinc-400 mb-3 text-center">
                      Enter 4-Digit Passcode
                    </label>
                    <div className="flex justify-center gap-3 py-2">
                      {passcode.map((digit, index) => (
                        <input
                          key={index}
                          ref={(el) => (passcodeRefs.current[index] = el)}
                          type="password"
                          inputMode="numeric"
                          maxLength={1}
                          value={digit}
                          onChange={(e) => handlePasscodeChange(index, e.target.value)}
                          onKeyDown={(e) => handlePasscodeKeyDown(index, e)}
                          className={`w-12 h-14 text-center text-2xl font-bold border rounded-xl outline-none transition-all ${
                            isDark
                              ? 'bg-zinc-800 border-zinc-700 text-red-400 focus:bg-zinc-800 focus:border-[#B33A35] focus:ring-1 focus:ring-[#B33A35]'
                              : 'bg-[#FFF5F5] border-[#FCD7D9] text-[#B33A35] focus:bg-white focus:border-[#B33A35] focus:ring-1 focus:ring-[#B33A35]'
                          }`}
                        />
                      ))}
                    </div>
                    {passcodeError && (
                      <p className="text-center text-xs font-semibold text-red-500 dark:text-red-400 mt-2">
                        {passcodeError}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs font-medium">
                    <button
                      type="button"
                      onClick={() => {
                        setStep('phone');
                        setPasscodeVal(['', '', '', '']);
                        setPasscodeError('');
                      }}
                      className="flex items-center text-gray-500 dark:text-zinc-400 hover:text-[#B33A35] dark:hover:text-red-400 transition-colors gap-0.5 cursor-pointer"
                    >
                      <FiChevronLeft /> Change Number
                    </button>

                    <button
                      type="button"
                      onClick={handleRequestOtpFallback}
                      disabled={isLoading}
                      className="text-[#B33A35] dark:text-red-400 hover:text-[#9E2E2A] dark:hover:text-red-300 font-semibold transition-colors cursor-pointer"
                    >
                      Forgot Passcode? Login via OTP
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || passcode.join('').length !== 4}
                    className="w-full py-3.5 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-2xl transition-all duration-300 text-center flex justify-center items-center gap-2 shadow-lg shadow-[#B33A35]/20 cursor-pointer active:scale-[0.98]"
                  >
                    {isLoading ? (
                      <LogoLoader fullScreen={false} inline={true} size="w-5 h-5" />
                    ) : (
                      <>
                        <span>Login</span>
                        <FiArrowRight />
                      </>
                    )}
                  </button>
                </form>
              )}

              {step === 'otp' && (
                <form className="space-y-6" onSubmit={handleOtpSubmit}>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-zinc-400 mb-3 text-center">
                      Enter OTP Code
                    </label>
                    <div className="flex justify-center gap-2.5 py-2">
                      {otp.map((digit, index) => (
                        <input
                          key={index}
                          ref={(el) => (otpInputRefs.current[index] = el)}
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={1}
                          value={digit}
                          onChange={(e) => handleOtpChange(index, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(index, e)}
                          onFocus={() => setFocusedIndex(index)}
                          onBlur={() => setFocusedIndex(null)}
                          placeholder={focusedIndex === index ? "_" : ""}
                          className={`w-11 h-12 text-center text-xl font-semibold border rounded-xl outline-none transition-all ${
                            isDark 
                              ? 'bg-zinc-800 border-zinc-700 text-red-400 focus:bg-zinc-800 focus:border-[#B33A35] focus:ring-1 focus:ring-[#B33A35]' 
                              : 'bg-[#FFF5F5] border-[#FCD7D9] text-[#B33A35] focus:bg-white focus:border-[#B33A35] focus:ring-1 focus:ring-[#B33A35]'
                          }`}
                          style={{
                            WebkitBoxShadow: isDark ? '0 0 0 30px #27272a inset' : '0 0 0 30px #fff5f5 inset',
                            WebkitTextFillColor: isDark ? '#f87171' : '#B33A35',
                            caretColor: isDark ? '#f87171' : '#B33A35'
                          }}
                        />
                      ))}
                    </div>
                    {otpError && (
                      <p className="text-center text-xs font-semibold text-red-500 dark:text-red-400 mt-2">
                        {otpError}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs font-medium">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setOtp(['', '', '', '', '', '']);
                        setOtpToken('');
                        setIsForgotPasscodeFlow(false);
                        setStep('phone');
                        setResendTimer(0);
                      }}
                      className="flex items-center text-gray-500 dark:text-zinc-400 hover:text-[#B33A35] dark:hover:text-red-400 transition-colors gap-0.5 cursor-pointer"
                    >
                      <FiChevronLeft /> Change Number
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        if (isLoading || resendTimer > 0) return;
                        try {
                          setIsLoading(true);
                          const response = await userAuthService.sendOTP(phoneNumber.replace(/\D/g, ''));
                          if (response.success) {
                            setOtpToken(response.token);
                            setResendTimer(120);
                            toast.success('OTP resent!');
                          }
                        } catch {
                          toast.error('Error sending OTP');
                        } finally {
                          setIsLoading(false);
                        }
                      }}
                      disabled={isLoading || resendTimer > 0}
                      className="text-[#B33A35] dark:text-red-400 hover:text-[#9E2E2A] dark:hover:text-red-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {resendTimer > 0
                        ? `Resend in ${Math.floor(resendTimer / 60)}:${String(resendTimer % 60).padStart(2, '0')}`
                        : 'Resend OTP'}
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || otp.join('').length !== 6}
                    className="w-full py-3.5 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-2xl transition-all duration-300 text-center flex justify-center items-center gap-2 shadow-lg shadow-[#B33A35]/20 cursor-pointer active:scale-[0.98]"
                  >
                    {isLoading ? (
                      <LogoLoader fullScreen={false} inline={true} size="w-5 h-5" />
                    ) : (
                      <>
                        <span>Verify & Continue</span>
                        <FiArrowRight />
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Footer Navigation */}
          <div className="mt-5">
            {step === 'phone' && (
              <p className="text-center text-sm text-gray-500 dark:text-zinc-400 font-medium">
                New to Doormeets?{' '}
                <Link to="/user/signup" className="text-[#B33A35] dark:text-red-400 hover:text-[#9E2E2A] dark:hover:text-red-300 font-semibold transition-colors">
                  Create an account
                </Link>
              </p>
            )}
            <p className="mt-2 text-center text-xs text-gray-400 dark:text-zinc-500 font-normal">
              By continuing, you agree to Doormeets' <Link to="/user/terms-and-conditions" className="text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-200 underline font-medium">Terms & Conditions</Link> & <Link to="/user/privacy-policy" className="text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-200 underline font-medium">Privacy Policy</Link>
            </p>
            <p className="mt-2 text-center text-xs text-gray-400 dark:text-zinc-500 font-normal">
              Need help? <Link to="/user/support" className="text-[#B33A35] dark:text-red-400 hover:underline font-semibold">Contact Support</Link>
            </p>
            <p className="mt-1.5 text-center text-xs text-gray-400 dark:text-zinc-500 font-normal">
              &copy; {new Date().getFullYear()} Doormeets. All rights reserved.
            </p>
          </div>
        </div>

      </div>

      {/* Set Passcode Popup Modal */}
      {showSetPasscodeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className={`w-full max-w-sm rounded-3xl p-6 shadow-2xl relative transition-colors ${isDark ? 'bg-zinc-900 border border-zinc-800 text-white' : 'bg-white text-gray-900'}`}>
            <div className="text-center mb-5">
              <div className="w-12 h-12 rounded-full bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center mx-auto mb-3">
                <FiLock className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold">
                {isForgotPasscodeFlow ? 'Set New Passcode' : 'Set Your Passcode'}
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
                {isForgotPasscodeFlow
                  ? 'OTP verified. Create a new 4-digit passcode for your next login.'
                  : 'Create a 4-digit passcode for faster logins next time.'}
              </p>
            </div>

            <form onSubmit={handleSaveNewPasscode} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-zinc-400 mb-1.5 text-center">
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
                        maxLength={1}
                        value={digit}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val && !/^\d+$/.test(val)) return;
                          const copy = [...newPasscode];
                          copy[index] = val;
                          setNewPasscode(copy);
                          if (val && index < 3) newPasscodeRefs.current[index + 1]?.focus();
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Backspace' && !newPasscode[index] && index > 0) {
                            newPasscodeRefs.current[index - 1]?.focus();
                          }
                        }}
                        className={`w-11 h-12 text-center text-xl font-bold border rounded-xl outline-none transition-all ${
                          isDark ? 'bg-zinc-800 border-zinc-700 text-red-400 focus:border-[#B33A35]' : 'bg-[#FFF5F5] border-[#FCD7D9] text-[#B33A35] focus:border-[#B33A35]'
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewPasscodeText(!showNewPasscodeText)}
                    className="p-1.5 text-gray-400 hover:text-[#B33A35] dark:hover:text-red-400 transition-colors cursor-pointer rounded-lg hover:bg-gray-100 dark:hover:bg-zinc-800"
                    title={showNewPasscodeText ? "Hide Digits" : "Show Digits"}
                  >
                    {showNewPasscodeText ? <FiEyeOff className="w-4 h-4 text-[#B33A35]" /> : <FiEye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-zinc-400 mb-1.5 text-center">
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
                        maxLength={1}
                        value={digit}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val && !/^\d+$/.test(val)) return;
                          const copy = [...confirmPasscode];
                          copy[index] = val;
                          setConfirmPasscode(copy);
                          if (val && index < 3) confirmPasscodeRefs.current[index + 1]?.focus();
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Backspace' && !confirmPasscode[index] && index > 0) {
                            confirmPasscodeRefs.current[index - 1]?.focus();
                          }
                        }}
                        className={`w-11 h-12 text-center text-xl font-bold border rounded-xl outline-none transition-all ${
                          isDark ? 'bg-zinc-800 border-zinc-700 text-red-400 focus:border-[#B33A35]' : 'bg-[#FFF5F5] border-[#FCD7D9] text-[#B33A35] focus:border-[#B33A35]'
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowConfirmPasscodeText(!showConfirmPasscodeText)}
                    className="p-1.5 text-gray-400 hover:text-[#B33A35] dark:hover:text-red-400 transition-colors cursor-pointer rounded-lg hover:bg-gray-100 dark:hover:bg-zinc-800"
                    title={showConfirmPasscodeText ? "Hide Digits" : "Show Digits"}
                  >
                    {showConfirmPasscodeText ? <FiEyeOff className="w-4 h-4 text-[#B33A35]" /> : <FiEye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveNewPasscode}
                disabled={isLoading}
                className="w-full py-3 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-2xl transition-all text-center flex justify-center items-center gap-2 cursor-pointer shadow-lg shadow-[#B33A35]/20 mt-2"
              >
                {isLoading ? (
                  <LogoLoader fullScreen={false} inline={true} size="w-5 h-5" />
                ) : (
                  <span>{isForgotPasscodeFlow ? 'Save New Passcode & Login' : 'Save Passcode & Login'}</span>
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default Login;

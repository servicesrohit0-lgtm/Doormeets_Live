import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { FiUser, FiPhone, FiBriefcase, FiArrowRight, FiChevronDown, FiCheck, FiGift, FiX } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import { vendorTheme as themeColors } from '../../../theme';
import { register, sendRegisterOTP, verifyRegisterOTP } from '../services/authService';
import api from '../../../services/api';
import LogoLoader from '../../../components/common/LogoLoader';
import Logo from '../../../components/common/Logo';
import loginIllustration from '../../../assets/images/loginpage.png';

const VendorSignup = () => {
  const navigate = useNavigate();
  const location = useLocation();

  // Custom error toast helper to bypass global toast.error silencing
  const showError = (msg) => {
    toast(msg, { icon: '❌' });
  };

  const [formData, setFormData] = useState(() => {
    let initial = { name: '', phone: '', alternatePhone: '', professionIds: [], referralCode: '' };
    try {
      const saved = sessionStorage.getItem('vendorSignupDraft');
      return saved ? JSON.parse(saved) : { name: '', phone: '', alternatePhone: '', professionIds: [], referralCode: '' };
    } catch {
      return { name: '', phone: '', alternatePhone: '', professionIds: [], referralCode: '' };
    }
    return initial;
  });
  const [professions, setProfessions] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingProfessions, setLoadingProfessions] = useState(true);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(true);
  const [modalType, setModalType] = useState(null); // 'terms' | 'privacy' | null
  const [legalContent, setLegalContent] = useState({ terms: '', privacy: '' });
  const [fetchingLegal, setFetchingLegal] = useState(false);

  // Phone must be OTP-verified before Register can be tapped — verificationToken (bound to this
  // exact phone) is what register() actually submits; it's cleared any time the phone is edited
  // so a stale token can never be reused for a different number.
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [isPhoneVerified, setIsPhoneVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  const resetPhoneVerification = () => {
    setOtpSent(false);
    setOtpCode('');
    setIsPhoneVerified(false);
    setVerificationToken('');
  };

  // Save draft form data to sessionStorage on change
  useEffect(() => {
    sessionStorage.setItem('vendorSignupDraft', JSON.stringify(formData));
  }, [formData]);

  const openModal = async (type) => {
    setModalType(type);
    if ((type === 'terms' && legalContent.terms) || (type === 'privacy' && legalContent.privacy)) return;

    setFetchingLegal(true);
    try {
      const res = await api.get('/public/config');
      let vendorPolicy = null;
      try {
        const pr = await api.get('/public/vendor-privacy-policy');
        if (pr.data?.success && pr.data.show) vendorPolicy = pr.data.policy;
      } catch (e) { /* fall back to the general privacy policy below */ }
      if (res.data?.success && res.data?.settings) {
        setLegalContent({
          terms: res.data.settings.termsAndConditions || 'Terms and Conditions not configured.',
          privacy: vendorPolicy?.content || res.data.settings.privacyPolicy || 'Privacy Policy not configured.'
        });
      }
    } catch (err) {
      console.error('Failed to load legal policy settings:', err);
      showError('Could not load content');
    } finally {
      setFetchingLegal(false);
    }
  };

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!event.target.closest('#profession-dropdown-container')) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getSelectedLabels = () => {
    if (!formData.professionIds || formData.professionIds.length === 0) {
      return 'Select your professions';
    }
    const selectedObj = professions.filter(p => formData.professionIds.includes(p._id));
    return selectedObj.map(p => p.name).join(', ');
  };

  useEffect(() => {
    // Clear any existing vendor tokens on page load
    localStorage.removeItem('vendorAccessToken');
    localStorage.removeItem('vendorRefreshToken');
    localStorage.removeItem('vendorData');

    // Fetch professions for dropdown
    const fetchProfessions = async () => {
      try {
        const response = await api.get('/public/professions');
        setProfessions(response.data?.data || []);
      } catch (err) {
        console.error('Error fetching professions:', err);
        showError('Failed to load professions');
      } finally {
        setLoadingProfessions(false);
      }
    };
    fetchProfessions();
  }, []);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    // Format Full Name to allow only letters and spaces
    const cleanValue = name === 'name' ? value.replace(/[^a-zA-Z\s]/g, '') : value;
    setFormData(prev => ({
      ...prev,
      [name]: cleanValue
    }));
  };

  const toggleProfession = (profId) => {
    setFormData(prev => {
      const current = prev.professionIds || [];
      if (current.includes(profId)) {
        return { ...prev, professionIds: current.filter(id => id !== profId) };
      } else {
        return { ...prev, professionIds: [...current, profId] };
      }
    });
  };

  const handleSendOtp = async () => {
    if (!formData.phone || !/^[6-9]\d{9}$/.test(formData.phone)) {
      showError('Please enter a valid 10-digit phone number starting with 6, 7, 8, or 9');
      return;
    }
    setSendingOtp(true);
    try {
      const response = await sendRegisterOTP(formData.phone);
      if (response.success) {
        setOtpSent(true);
        toast.success('OTP sent to your phone number');
      } else {
        showError(response.message || 'Failed to send OTP');
      }
    } catch (error) {
      if (error.response?.data?.code === 'ALREADY_REGISTERED') {
        showError('This phone number is already registered. Redirecting to Login...');
        setTimeout(() => {
          navigate('/vendor/login', { state: { phone: formData.phone } });
        }, 1500);
      } else {
        showError(error.response?.data?.message || 'Failed to send OTP');
      }
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!otpCode || otpCode.length !== 6) {
      showError('Please enter the 6-digit OTP');
      return;
    }
    setVerifyingOtp(true);
    try {
      const response = await verifyRegisterOTP(formData.phone, otpCode);
      if (response.success) {
        setVerificationToken(response.verificationToken);
        setIsPhoneVerified(true);
        toast.success('Phone number verified');
      } else {
        showError(response.message || 'Invalid OTP');
      }
    } catch (error) {
      showError(error.response?.data?.message || 'Invalid OTP');
    } finally {
      setVerifyingOtp(false);
    }
  };

  // Guards against a duplicate register() call reaching the backend before React re-renders the
  // submit button's disabled state (e.g. a fast double-tap, or Enter+click firing two submit
  // events) — a second call for the same phone hits the "already registered" conflict and
  // redirects to /vendor/login, silently overriding the first call's successful navigation to
  // /vendor/verification a moment later. isLoading alone doesn't close this window because it's
  // only set synchronously right before the first async call, not before this handler even starts.
  const isSubmittingRef = useRef(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    if (!formData.name || !/^[a-zA-Z\s]{2,}$/.test(formData.name.trim())) {
      showError('Full Name should contain only letters (at least 2 characters)');
      return;
    }
    if (!formData.phone || !/^[6-9]\d{9}$/.test(formData.phone)) {
      showError('Please enter a valid 10-digit phone number starting with 6, 7, 8, or 9');
      return;
    }
    if (!isPhoneVerified || !verificationToken) {
      showError('Please verify your phone number with OTP first');
      return;
    }
    if (formData.alternatePhone) {
      if (!/^[6-9]\d{9}$/.test(formData.alternatePhone)) {
        showError('Please enter a valid 10-digit alternate number starting with 6, 7, 8, or 9');
        return;
      }
      if (formData.alternatePhone === formData.phone) {
        showError('Alternate number cannot be the same as your phone number');
        return;
      }
    }
    if (!formData.professionIds || formData.professionIds.length === 0) {
      showError('Please select at least one profession');
      return;
    }
    if (!agreedToTerms) {
      showError('Please accept the Terms & Conditions and Privacy Policy to continue');
      return;
    }

    const payload = {
      name: formData.name,
      businessName: formData.businessName,
      phone: formData.phone,
      alternatePhone: formData.alternatePhone || undefined,
      verificationToken,
      professionIds: formData.professionIds,
      professionId: formData.professionIds[0], // Fallback for backward compatibility
      referralCode: formData.referralCode
    };

    isSubmittingRef.current = true;
    setIsLoading(true);
    try {
      // If admin has the vendor privacy policy switched on, show it (with an "I agree" checkbox)
      // BEFORE registering — the consent page submits the registration once the vendor agrees.
      try {
        const policyRes = await api.get('/public/vendor-privacy-policy');
        if (policyRes.data?.success && policyRes.data.show) {
          navigate('/vendor/policy-consent', { state: { payload } });
          return;
        }
      } catch (policyErr) {
        console.error('Could not check vendor privacy policy, registering directly:', policyErr);
      }

      const response = await register(payload);
      if (response.success) {
        toast.success('Registration successful!');
        if (response.accessToken) {
          localStorage.setItem('vendorAccessToken', response.accessToken);
          localStorage.setItem('vendorRefreshToken', response.refreshToken);
          localStorage.setItem('vendorData', JSON.stringify(response.vendor));
        } else {
          // Backend always returns tokens alongside success:true on registration — this should
          // never happen. Still go to the document-submission step rather than bouncing a
          // successfully-created vendor to the login page; ProtectedRoute will send them to
          // login itself if it turns out no token actually made it into storage.
          console.error('[Vendor Register] success response missing accessToken:', response);
        }
        navigate('/vendor/verification');
      } else {
        showError(response.message || 'Registration failed');
      }
    } catch (error) {
      if (error.response?.data?.isPhoneConflict) {
        showError('Phone number already registered. Redirecting to Login...');
        setTimeout(() => {
          navigate('/vendor/login', { state: { phone: formData.phone } });
        }, 1500);
      } else {
        showError(error.response?.data?.message || 'Registration failed');
      }
    } finally {
      isSubmittingRef.current = false;
      setIsLoading(false);
    }
  };

  const brandColor = '#B33A35';

  return (
    <div className="min-h-[100dvh] bg-[#F4F5F8] md:bg-gray-100 flex flex-col justify-start md:justify-center md:py-12 md:px-6 lg:px-8 relative font-['Montserrat']">
      <div className="w-full max-w-md mx-auto bg-white md:rounded-3xl md:shadow-2xl md:border md:border-gray-100 flex flex-col min-h-[100dvh] md:min-h-0 relative animate-fade-in">

        {/* Top Section: Header Banner with Illustration */}
        <div className="w-full bg-[#F4F5F8] py-4 px-6 relative flex items-center justify-center select-none border-b border-gray-100 md:rounded-t-3xl">

          {/* Illustration */}
          <img
            src={loginIllustration}
            alt="Signup Illustration"
            className="mx-auto mt-2 h-[140px] w-auto object-contain"
          />
        </div>

        {/* Bottom Section: Form Fields */}
        <div className="flex-1 bg-white px-7 py-4 flex flex-col justify-between md:rounded-b-3xl">
          <div>
            <h2 className="text-xl font-bold text-gray-900 tracking-tight">
              Vendor Registration
            </h2>
            <p className="mt-1 text-xs text-gray-500 font-normal">
              Join Doormeets to grow your business
            </p>

            <div className="mt-4">
              <form onSubmit={handleSubmit} className="space-y-3 animate-fade-in">
                {/* Full Name */}
                <div>
                  <label htmlFor="name" className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5">
                    Full Name
                  </label>
                  <div className="relative rounded-2xl border border-gray-200 overflow-hidden focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35] transition-all">
                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
                      <FiUser />
                    </div>
                    <input
                      id="name"
                      name="name"
                      type="text"
                      required
                      value={formData.name}
                      onChange={handleInputChange}
                      className="block w-full pl-10 pr-4 py-2.5 bg-transparent border-0 text-sm text-gray-900 focus:outline-none focus:ring-0 focus:border-0"
                      placeholder="Your Name"
                    />
                  </div>
                </div>

                {/* Business Name */}
                <div>
                  <label htmlFor="businessName" className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5 flex justify-between items-center">
                    <span>Business Name</span>
                    <span className="text-[10px] text-gray-400 font-normal normal-case">Optional</span>
                  </label>
                  <div className="relative rounded-2xl border border-gray-200 overflow-hidden focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35] transition-all">
                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
                      <FiBriefcase />
                    </div>
                    <input
                      id="businessName"
                      name="businessName"
                      type="text"
                      value={formData.businessName || ''}
                      onChange={handleInputChange}
                      className="block w-full pl-10 pr-4 py-2.5 bg-transparent border-0 text-sm text-gray-900 focus:outline-none focus:ring-0 focus:border-0"
                      placeholder="Your Business Name"
                    />
                  </div>
                </div>

                {/* Phone Number */}
                <div>
                  <label htmlFor="phone" className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5 flex justify-between items-center">
                    <span>Phone Number</span>
                    {isPhoneVerified && (
                      <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-1 normal-case">
                        <FiCheck className="w-3 h-3 stroke-[3]" /> Verified
                      </span>
                    )}
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1 rounded-2xl border border-gray-200 overflow-hidden focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35] transition-all">
                      <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                        <span className="text-gray-500 font-medium text-sm border-r border-gray-200 pr-3">+91</span>
                      </div>
                      <input
                        id="phone"
                        name="phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        maxLength={10}
                        required
                        disabled={isPhoneVerified}
                        value={formData.phone}
                        onChange={(e) => {
                          let raw = e.target.value;
                          let digits = raw.replace(/\D/g, '');
                          if (digits.length > 10 && digits.startsWith('91')) {
                            digits = digits.slice(2);
                          } else if (digits.length > 10 && digits.startsWith('0')) {
                            digits = digits.slice(1);
                          }
                          digits = digits.slice(0, 10);
                          // Any edit to a verified/OTP-sent number invalidates that verification —
                          // the token from verifyRegisterOTP is bound to the exact old number.
                          resetPhoneVerification();
                          if (digits.length === 0) {
                            setFormData(p => ({ ...p, phone: '' }));
                            return;
                          }
                          if (/^[6-9]/.test(digits)) {
                            setFormData(p => ({ ...p, phone: digits }));
                          }
                        }}
                        className="block w-full pl-16 pr-4 py-2.5 bg-transparent border-0 text-sm text-gray-900 focus:outline-none focus:ring-0 focus:border-0 disabled:text-gray-500"
                        placeholder="98765 43210"
                      />
                    </div>
                    {!isPhoneVerified && (
                      <button
                        type="button"
                        onClick={handleSendOtp}
                        disabled={sendingOtp || !/^[6-9]\d{9}$/.test(formData.phone || '')}
                        className="px-4 rounded-2xl bg-[#B33A35]/10 text-[#B33A35] text-xs font-bold whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed transition-all active:scale-95"
                      >
                        {sendingOtp ? '...' : otpSent ? 'Resend' : 'Verify'}
                      </button>
                    )}
                  </div>

                  {/* OTP Entry — only shown after an OTP has been sent, until verified */}
                  {otpSent && !isPhoneVerified && (
                    <div className="flex gap-2 mt-2 animate-fade-in">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit OTP"
                        className="flex-1 px-4 py-2.5 rounded-2xl border border-gray-200 text-sm text-gray-900 focus:outline-none focus:border-[#B33A35] focus:ring-1 focus:ring-[#B33A35] transition-all"
                      />
                      <button
                        type="button"
                        onClick={handleVerifyOtp}
                        disabled={verifyingOtp || otpCode.length !== 6}
                        className="px-4 rounded-2xl bg-[#B33A35] text-white text-xs font-bold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95"
                      >
                        {verifyingOtp ? '...' : 'Submit'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Alternate Number (optional, not OTP-verified — must differ from the phone above) */}
                <div>
                  <label htmlFor="alternatePhone" className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5 flex justify-between items-center">
                    <span>Alternate Number</span>
                    <span className="text-[10px] text-gray-400 font-normal normal-case">Optional</span>
                  </label>
                  <div className="relative rounded-2xl border border-gray-200 overflow-hidden focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35] transition-all">
                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                      <span className="text-gray-500 font-medium text-sm border-r border-gray-200 pr-3">+91</span>
                    </div>
                    <input
                      id="alternatePhone"
                      name="alternatePhone"
                      type="tel"
                      inputMode="tel"
                      maxLength={10}
                      value={formData.alternatePhone || ''}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
                        if (digits.length === 0 || /^[6-9]/.test(digits)) {
                          setFormData(p => ({ ...p, alternatePhone: digits }));
                        }
                      }}
                      className="block w-full pl-16 pr-4 py-2.5 bg-transparent border-0 text-sm text-gray-900 focus:outline-none focus:ring-0 focus:border-0"
                      placeholder="Another number to reach you"
                    />
                  </div>
                  {formData.alternatePhone && formData.alternatePhone === formData.phone && (
                    <p className="mt-1 text-[11px] text-red-500 font-medium">Alternate number must be different from your phone number.</p>
                  )}
                </div>

                {/* Referral Code */}
                <div>
                  <label htmlFor="referralCode" className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5 flex justify-between items-center">
                    <span>Referral Code</span>
                    <span className="text-[10px] text-gray-400 font-normal normal-case">Optional</span>
                  </label>
                  <div className="relative rounded-2xl border border-gray-200 overflow-hidden focus-within:border-[#B33A35] focus-within:ring-1 focus-within:ring-[#B33A35] transition-all">
                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400">
                      <FiGift className="w-4 h-4" />
                    </div>
                    <input
                      id="referralCode"
                      name="referralCode"
                      type="text"
                      value={formData.referralCode || ''}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setFormData(p => ({ ...p, referralCode: val }));
                      }}
                      className="block w-full pl-10 pr-4 py-2.5 bg-transparent border-0 text-sm text-gray-900 focus:outline-none focus:ring-0 focus:border-0"
                    />
                  </div>
                </div>

                {/* Profession Multi-Select Dropdown */}
                <div id="profession-dropdown-container" className="relative">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5 flex justify-between items-center">
                    <span>Profession</span>
                    {formData.professionIds.length > 0 && (
                      <span className="text-[10px] text-[#B33A35] font-bold">
                        {formData.professionIds.length} Selected
                      </span>
                    )}
                  </label>

                  {/* Dropdown Trigger Box */}
                  <button
                    type="button"
                    onClick={() => setIsDropdownOpen(prev => !prev)}
                    className={`w-full flex items-center justify-between pl-4 pr-3 py-2.5 rounded-2xl border text-sm transition-all duration-200 bg-white text-left ${isDropdownOpen
                        ? 'border-[#B33A35] ring-1 ring-[#B33A35]'
                        : 'border-gray-200 hover:border-gray-300'
                      }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 pr-2">
                      <FiBriefcase className={`w-4 h-4 shrink-0 ${formData.professionIds.length > 0 ? 'text-[#B33A35]' : 'text-gray-400'}`} />
                      <span className={`truncate text-sm ${formData.professionIds.length > 0 ? 'text-gray-900 font-medium' : 'text-gray-400'}`}>
                        {getSelectedLabels()}
                      </span>
                    </div>
                    <FiChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 shrink-0 ${isDropdownOpen ? 'rotate-180 text-[#B33A35]' : ''}`} />
                  </button>

                  {/* Dropdown Options Popup */}
                  {isDropdownOpen && (
                    <div className="absolute z-[100] left-0 right-0 mt-1 bg-white border border-gray-200 rounded-2xl shadow-2xl p-2 max-h-48 overflow-y-auto space-y-1 touch-pan-y overscroll-contain animate-in fade-in slide-in-from-top-2 duration-150">
                      {loadingProfessions ? (
                        <div className="p-3 text-center text-xs text-gray-400">Loading professions...</div>
                      ) : professions.length === 0 ? (
                        <div className="p-3 text-center text-xs text-gray-400">No professions available</div>
                      ) : (
                        professions.map(prof => {
                          const isSelected = formData.professionIds.includes(prof._id);
                          return (
                            <button
                              key={prof._id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleProfession(prof._id);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-all text-left ${isSelected
                                  ? 'bg-[#B33A35]/10 text-[#B33A35] font-semibold'
                                  : 'text-gray-700 hover:bg-gray-50'
                                }`}
                            >
                              <span>{prof.name}</span>
                              <div className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${isSelected ? 'bg-[#B33A35] border-[#B33A35] text-white' : 'border-gray-300 bg-white'
                                }`}>
                                {isSelected && <FiCheck className="w-3 h-3 stroke-[3]" />}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                {/* Terms and Privacy Policy Agreement */}
                <div className="flex items-start gap-2 pt-1">
                  <input
                    id="agreedToTerms"
                    type="checkbox"
                    checked={agreedToTerms}
                    onChange={(e) => setAgreedToTerms(e.target.checked)}
                    className="mt-0.5 rounded border-gray-300 text-[#B33A35] focus:ring-[#B33A35]"
                  />
                  <label htmlFor="agreedToTerms" className="text-[11px] text-gray-600 leading-snug">
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={() => openModal('terms')}
                      className="text-[#B33A35] font-bold hover:underline"
                    >
                      Terms & Conditions
                    </button>{' '}
                    and{' '}
                    <button
                      type="button"
                      onClick={() => openModal('privacy')}
                      className="text-[#B33A35] font-bold hover:underline"
                    >
                      Privacy Policy
                    </button>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || !isPhoneVerified}
                  title={!isPhoneVerified ? 'Verify your phone number with OTP first' : undefined}
                  className="w-full py-3 mt-1 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-2xl transition-all duration-300 text-center flex justify-center items-center gap-2 shadow-lg shadow-[#B33A35]/20 cursor-pointer active:scale-[0.98]"
                >
                  {isLoading ? (
                    <LogoLoader fullScreen={false} inline={true} size="w-5 h-5" />
                  ) : (
                    <>
                      <span>Register</span>
                      <FiArrowRight />
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>

          {/* Footer Navigation */}
          <div className="mt-3">
            <p className="text-center text-xs text-gray-500 font-medium">
              Already registered?{' '}
              <Link to="/vendor/login" className="text-[#B33A35] hover:text-[#9E2E2A] font-semibold transition-colors">
                Login here
              </Link>
            </p>
            <p className="mt-2 text-center text-[10px] text-gray-400 font-normal">
              &copy; {new Date().getFullYear()} Doormeets. All rights reserved.
            </p>
          </div>
        </div>

      </div>

      {/* Dynamic Legal Policy Modal */}
      {modalType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden border border-gray-100 animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
              <h3 className="font-bold text-gray-900 text-base">
                {modalType === 'terms' ? 'Terms & Conditions' : 'Privacy Policy'}
              </h3>
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-gray-400 hover:text-gray-600 shadow-xs border border-gray-200 transition-all active:scale-95"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto text-xs text-gray-700 leading-relaxed font-normal whitespace-pre-wrap">
              {fetchingLegal ? (
                <div className="py-12 text-center text-gray-400">Loading policy details...</div>
              ) : (
                (modalType === 'terms' ? legalContent.terms : legalContent.privacy) || 'No details available.'
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3 border-t border-gray-100 flex justify-end bg-gray-50">
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="px-5 py-2 bg-[#B33A35] text-white text-xs font-bold rounded-xl hover:bg-[#9E2E2A] transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VendorSignup;

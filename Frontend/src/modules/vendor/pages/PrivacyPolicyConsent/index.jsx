import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';
import { register } from '../../services/authService';
import LogoLoader from '../../../../components/common/LogoLoader';
import Logo from '../../../../components/common/Logo';

/**
 * Shown when a vendor taps Register on the signup form (admin: Home Management → Vendor Privacy
 * Policy). The registration itself is submitted from here, only after the vendor ticks "I agree"
 * — the signup form hands its payload over via router state. If the policy turns out to be
 * switched off, the registration is submitted straight away.
 */
const PrivacyPolicyConsent = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const payload = location.state?.payload || null;

  const [loading, setLoading] = useState(true);
  const [policy, setPolicy] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const submitRegistration = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const response = await register(payload);
      if (!response.success) {
        toast(response.message || 'Registration failed', { icon: '❌' });
        navigate('/vendor/signup', { replace: true });
        return;
      }
      if (response.accessToken) {
        localStorage.setItem('vendorAccessToken', response.accessToken);
        localStorage.setItem('vendorRefreshToken', response.refreshToken);
        localStorage.setItem('vendorData', JSON.stringify(response.vendor));
        // Record the consent (best-effort) now that the vendor exists and is signed in.
        if (policy) {
          api.post('/vendors/auth/accept-privacy-policy', { version: policy.version }).catch((err) =>
            console.error('Failed to record privacy policy acceptance:', err)
          );
        }
      } else {
        console.error('[Vendor Register] success response missing accessToken:', response);
      }
      sessionStorage.removeItem('vendorSignupDraft');
      toast.success('Registration successful!');
      navigate('/vendor/verification', { replace: true });
    } catch (error) {
      if (error.response?.data?.isPhoneConflict) {
        toast('Phone number already registered. Redirecting to Login...', { icon: '❌' });
        setTimeout(() => navigate('/vendor/login', { state: { phone: payload?.phone } }), 1500);
      } else {
        toast(error.response?.data?.message || 'Registration failed', { icon: '❌' });
        navigate('/vendor/signup', { replace: true });
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  useEffect(() => {
    // Opened directly / refreshed — the form data is gone, go back and fill it again.
    if (!payload) {
      navigate('/vendor/signup', { replace: true });
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get('/public/vendor-privacy-policy');
        if (cancelled) return;
        if (res.data?.success && res.data.show && res.data.policy) {
          setPolicy(res.data.policy);
          setLoading(false);
          return;
        }
      } catch (err) {
        console.error('Failed to load vendor privacy policy:', err);
      }
      // Switched off / couldn't load — never block registration on this page.
      if (!cancelled) submitRegistration();
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading || !policy) return <LogoLoader />;

  return (
    <div className="min-h-[100dvh] bg-[#F4F5F8] md:bg-gray-100 flex flex-col md:justify-center md:py-10 md:px-6 font-['Montserrat']">
      <div className="w-full max-w-2xl mx-auto bg-white md:rounded-3xl md:shadow-2xl md:border md:border-gray-100 flex flex-col min-h-[100dvh] md:min-h-0">
        <div className="px-6 pt-6 pb-4 border-b border-gray-100 flex items-center gap-3">
          <Logo className="h-8 w-auto" />
          <h1 className="text-lg font-bold text-gray-900 tracking-tight">{policy.title || 'Privacy Policy'}</h1>
        </div>

        <div className="flex-1 px-6 py-4 overflow-y-auto max-h-[60dvh] md:max-h-[55dvh]">
          <div className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap break-words">{policy.content}</div>
        </div>

        <div className="px-6 py-5 border-t border-gray-100 space-y-4">
          <label className="flex items-start gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 h-5 w-5 rounded border-gray-300 accent-[#B33A35]"
            />
            <span className="text-sm text-gray-800 font-medium">I agree to the Privacy Policy</span>
          </label>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => navigate('/vendor/signup', { replace: true })}
              disabled={submitting}
              className="px-5 py-3 rounded-2xl border border-gray-300 text-sm font-semibold text-gray-700 disabled:opacity-40"
            >
              Back
            </button>
            <button
              type="button"
              onClick={submitRegistration}
              disabled={!agreed || submitting}
              className="flex-1 py-3 rounded-2xl bg-[#B33A35] text-white text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed transition-all active:scale-[0.99]"
            >
              {submitting ? 'Registering...' : 'Agree & Submit'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PrivacyPolicyConsent;

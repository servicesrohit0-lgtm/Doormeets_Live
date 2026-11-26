import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { FiClock, FiLogOut, FiArrowLeft, FiX, FiPhone, FiMail } from 'react-icons/fi';
import Logo from '../../../../components/common/Logo';
import { themeColors } from '../../../../theme';
import { getRegistrationStatus, checkStatus as checkPhoneStatus } from '../../services/authService';
import { configService } from '../../../../services/configService';
import { getCleanSupportPhone } from '../../../../utils/phoneUtils';

const PendingApproval = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const isRejected = location.state?.status === 'REJECTED' || location.state?.status === 'rejected' || location.state?.rejected;
  const isTrainingPending = location.state?.status === 'TRAINING_PENDING' || location.state?.status === 'training_pending';
  const reason = location.state?.reason || 'Your application did not meet our requirements.';
  // Only 'admin' (vendor asked admin to run their police verification) gets the longer estimate
  // below — a vendor who verified themselves keeps the original 24-48 hour message unchanged.
  // a partner who typed their number on the login page is not logged in: their approval is watched by the number
  const waitingPhone = location.state?.phone || sessionStorage.getItem('pendingPhone') || '';
  const loggedIn = !!(localStorage.getItem('vendorAccessToken') || sessionStorage.getItem('vendorAccessToken'));
  const [pvMethod, setPvMethod] = useState(location.state?.pvMethod || null);
  const [supportPhone, setSupportPhone] = useState('');

  useEffect(() => {
    configService.getSettings().then(res => {
      if (res?.settings?.supportPhone) setSupportPhone(res.settings.supportPhone);
    }).catch(() => {});
  }, []);

  const brandColor = '#B33A35';

  useEffect(() => {
    let hasNotified = false;

    const checkStatus = async () => {
      if (hasNotified) return;

      // not logged in: wait for the approval by phone number, then ask them to log in with an OTP
      if (!loggedIn && waitingPhone) {
        try {
          const res = await checkPhoneStatus(waitingPhone);
          if (!res?.success || !res.exists) return;
          if (res.pvMethod) setPvMethod(res.pvMethod);
          if (!res.awaitingApproval) {
            hasNotified = true;
            sessionStorage.removeItem('pendingPhone');
            const toast = (await import('react-hot-toast')).toast;
            toast.success(res.approvalStatus === 'approved'
              ? 'Your account is approved! Login with the OTP to continue.'
              : 'Please login to continue.', { id: 'vendor-approval-notification', duration: 6000 });
            navigate('/vendor/login', { replace: true, state: { phone: waitingPhone } });
          }
        } catch (error) {
          console.error('Failed to check vendor status:', error);
        }
        return;
      }

      let vendorId = sessionStorage.getItem('pendingVendorId');
      if (!vendorId) {
        try {
          const storedVendor = JSON.parse(localStorage.getItem('vendorData') || '{}');
          vendorId = storedVendor._id || storedVendor.id;
        } catch {}
      }
      if (!vendorId || isRejected) return;

      try {
        const response = await getRegistrationStatus(vendorId);
        if (response.success && response.vendor) {
          localStorage.setItem('vendorData', JSON.stringify(response.vendor));
          const status = response.vendor.approvalStatus?.toLowerCase();
          // never submitted the form (just registered, or left half way): back to the form, not "under review"
          if (response.vendor.documentsSubmitted === false && status === 'pending' && !isRejected) {
            navigate('/vendor/verification', { replace: true });
            return;
          }
          if (response.vendor.policeVerification?.method) {
            setPvMethod(response.vendor.policeVerification.method);
          }
          if (status === 'approved' && !hasNotified) {
            hasNotified = true;
            const toast = (await import('react-hot-toast')).toast;
            toast.success('🎉 Your account has been approved by Admin! Please complete training.', {
              id: 'vendor-approval-notification',
              duration: 6000
            });
            navigate('/vendor/verification');
          }
        }
      } catch (error) {
        console.error('Failed to check vendor status:', error);
      }
    };

    checkStatus();
    const interval = setInterval(checkStatus, 5000);
    return () => clearInterval(interval);
  }, [navigate, isRejected, loggedIn, waitingPhone]);

  const handleBackToLogin = () => {
    // Clear any temporary tokens if they exist
    localStorage.removeItem('vendorAccessToken');
    localStorage.removeItem('vendorRefreshToken');
    localStorage.removeItem('vendorData');
    localStorage.removeItem('role');

    sessionStorage.removeItem('vendorAccessToken');
    sessionStorage.removeItem('vendorRefreshToken');
    sessionStorage.removeItem('vendorData');
    sessionStorage.removeItem('pendingVendorId');
    sessionStorage.removeItem('pendingPhone');
    
    window.location.href = '/vendor/login';
  };

  return (
    <div className="h-[100dvh] bg-gray-50 flex flex-col justify-center py-4 px-4 sm:px-6 relative overflow-hidden">
      {/* Decorative Background Elements */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-[#B33A35] opacity-[0.03] rounded-full blur-3xl animate-floating" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-[#D68F35] opacity-[0.03] rounded-full blur-3xl animate-floating" style={{ animationDelay: '2s' }} />
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-sm relative z-10 text-center mb-3">
        <Logo className="h-10 w-auto mx-auto transform hover:scale-105 transition-transform duration-500" />
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-sm relative z-10 my-auto">
        <div className="bg-white py-5 px-4 sm:px-5 shadow-xl shadow-gray-200/50 rounded-2xl border border-gray-100 relative overflow-hidden animate-slide-in-bottom">
          <div className={`absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r ${isRejected ? 'from-red-500 to-orange-500' : 'from-[#B33A35] via-[#D68F35] to-[#B33A35]'}`} />
          
          <div className="text-center">
            <div className={`mx-auto flex items-center justify-center h-12 w-12 rounded-full mb-3 ${isRejected ? 'bg-red-50' : 'bg-red-50'}`}>
              {isRejected ? (
                <FiX className="h-6 w-6 text-red-500" />
              ) : (
                <FiClock className="h-6 w-6 text-[#B33A35]" />
              )}
            </div>
            
            <h2 className="text-base sm:text-lg font-extrabold text-gray-900 mb-1.5 tracking-tight">
              {isRejected ? 'Application Rejected' : 'Your Documents are Under Review'}
            </h2>
            
            <p className="text-xs text-gray-600 mb-3 leading-relaxed">
              {isRejected 
                ? "We regret to inform you that your application has been rejected."
                : "Your verification documents have been submitted successfully. Our admin team is reviewing your profile and will approve your account shortly."}
            </p>

            <div className="space-y-2.5">
              <div className={`p-2.5 rounded-xl border ${isRejected ? 'bg-red-50 border-red-100' : 'bg-red-50/50 border-red-100'}`}>
                <p className={`text-[11px] sm:text-xs ${isRejected ? 'text-red-700' : 'text-red-800'}`}>
                  {isRejected ? (
                    <><strong>Reason:</strong> {reason}</>
                  ) : pvMethod === 'admin' ? (
                    <>Since admin is handling your police verification, approval usually takes <strong>7 to 10 days</strong>. We will notify you once it's complete.</>
                  ) : (
                    <>Approval usually takes <strong>24-48 hours</strong>. We will notify you once it's complete.</>
                  )}
                </p>
              </div>

              <button
                onClick={handleBackToLogin}
                className="group relative w-full flex justify-center items-center py-2.5 px-4 border border-transparent text-xs sm:text-sm font-bold rounded-xl text-white transition-all transform hover:-translate-y-0.5 shadow-md overflow-hidden cursor-pointer active:scale-95"
                style={{ 
                  backgroundColor: brandColor,
                  boxShadow: `0 8px 12px -3px ${brandColor}4D` 
                }}
              >
                <span className="absolute inset-0 w-full h-full bg-white/10 group-hover:translate-x-full transition-transform duration-700 -translate-x-full" />
                <FiArrowLeft className="mr-2 group-hover:-translate-x-1 transition-transform" />
                Back to Login
              </button>
            </div>
          </div>
        </div>

        <p className="mt-3 text-center text-xs text-gray-500 flex items-center justify-center gap-2 flex-wrap">
          <span>Need help?</span>
          <a href="mailto:support@doormeets.com" className="inline-flex items-center gap-1 font-bold text-[#B33A35] hover:underline">
            <FiMail className="w-3.5 h-3.5" /> Contact Support
          </a>
          <a href={`tel:${getCleanSupportPhone(supportPhone)}`} className="inline-flex items-center gap-1 font-bold text-[#B33A35] hover:underline">
            <FiPhone className="w-3.5 h-3.5" /> Call Us
          </a>
        </p>
      </div>
    </div>
  );
};

export default PendingApproval;

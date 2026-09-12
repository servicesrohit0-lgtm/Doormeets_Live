import React, { useState, useEffect, useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiUser, FiEdit2, FiPhone, FiMail, FiBriefcase, FiLock } from 'react-icons/fi';
import { vendorAuthService } from '../../../../services/authService';
import { vendorTheme as themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';

const ProfileDetails = () => {
  const navigate = useNavigate();
  const isWorker = localStorage.getItem('role') === 'worker'
    || !!(localStorage.getItem('workerAccessToken') || sessionStorage.getItem('workerAccessToken'))
    || window.location.pathname.startsWith('/worker');

  // Helper function to convert hex to rgba
  const hexToRgba = (hex, alpha) => {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  };

  const [profile, setProfile] = useState({
    name: '',
    businessName: '',
    phone: '',
    email: '',
    serviceCategory: '',
    profilePhoto: '',
    hasPasscode: false,
  });

  useLayoutEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const root = document.getElementById('root');
    const bgStyle = themeColors.backgroundGradient;

    if (html) html.style.background = bgStyle;
    if (body) body.style.background = bgStyle;
    if (root) root.style.background = bgStyle;

    return () => {
      if (html) html.style.background = '';
      if (body) body.style.background = '';
      if (root) root.style.background = '';
    };
  }, []);

  useEffect(() => {
    const loadProfile = async () => {
      try {
        // Optimistic load from local storage
        const localVendorData = JSON.parse(localStorage.getItem('vendorData') || '{}');
        const vendorProfile = JSON.parse(localStorage.getItem('vendorProfile') || '{}');

        // Merge sources, preferring vendorData (which might be fresher from other pages)
        const storedData = { ...vendorProfile, ...localVendorData };

        if (Object.keys(storedData).length > 0) {
          setProfile(prev => ({
            ...prev,
            name: storedData.name || 'Vendor Name',
            businessName: storedData.businessName || null,
            phone: storedData.phone || '',
            email: storedData.email || '',
            serviceCategory: storedData.serviceCategory || storedData.service || '',
            profilePhoto: storedData.profilePhoto || '',
            hasPasscode: Boolean(storedData.hasPasscode)
          }));
        }

        // Fetch fresh data from API
        const response = await vendorAuthService.getProfile();
        if (response.success) {
          const apiData = response.vendor;

          const newProfile = {
            name: apiData.name,
            businessName: apiData.businessName,
            phone: apiData.phone,
            email: apiData.email,
            serviceCategory: Array.isArray(apiData.service) ? apiData.service.join(', ') : (apiData.service || ''),
            profilePhoto: apiData.profilePhoto,
            hasPasscode: Boolean(apiData.hasPasscode)
          };

          setProfile(prev => ({ ...prev, ...newProfile }));

          // Update local storage
          localStorage.setItem('vendorData', JSON.stringify(apiData));
          localStorage.setItem('vendorProfile', JSON.stringify({ ...storedData, ...apiData }));
        }

      } catch (error) {
        console.error('Error loading profile:', error);
      }
    };

    loadProfile();
    window.addEventListener('vendorProfileUpdated', loadProfile);

    return () => {
      window.removeEventListener('vendorProfileUpdated', loadProfile);
    };
  }, []);

  return (
    <div className="min-h-screen pb-20" style={{ background: themeColors.backgroundGradient }}>
      <Header title="Profile Details" />

      <main className="px-3.5 pt-2 pb-6">
        {/* Header with Edit Button */}
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-bold text-gray-900 text-base md:text-lg">Profile Information</h3>
          <button
            onClick={() => navigate(isWorker ? '/worker/profile/edit' : '/vendor/profile/edit')}
            className="px-2.5 py-1.5 rounded-md hover:scale-105 transition-all flex items-center gap-1.5"
            style={{
              background: `linear-gradient(135deg, ${themeColors.button} 0%, ${themeColors.icon} 100%)`,
              color: '#FFFFFF',
              boxShadow: `0 2px 6px ${hexToRgba(themeColors.button, 0.25)}`,
            }}
          >
            <FiEdit2 className="w-3.5 h-3.5" />
            <span className="text-xs font-semibold">Edit</span>
          </button>
        </div>

        {/* Profile Info - Compact List */}
        <div className="space-y-3 mb-6">

          {/* Profile Photo Section */}
          <div className="flex justify-center mb-1">
            <div className="w-20 h-20 md:w-24 md:h-24 rounded-full p-1 bg-white shadow-md relative">
              <div className="w-full h-full rounded-full overflow-hidden bg-gray-50 flex items-center justify-center border border-gray-100">
                {profile.profilePhoto ? (
                  <img
                    src={profile.profilePhoto}
                    alt={profile.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <FiUser className="w-8 h-8 text-gray-300" />
                )}
              </div>
              <div
                className="absolute bottom-0.5 right-0.5 w-6 h-6 rounded-full flex items-center justify-center border-2 border-white shadow-xs text-white"
                style={{ background: themeColors.button }}
              >
                <FiUser className="w-3 h-3" />
              </div>
            </div>
          </div>

          {/* Personal Info Group */}
          <div className="bg-white rounded-md p-3.5 md:p-4 shadow-2xs border border-gray-100">
            <h4 className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-2.5">Personal Details</h4>
            <div className="space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 md:w-9 md:h-9 rounded-md flex items-center justify-center shrink-0" style={{ background: `${themeColors.icon}15` }}>
                  <FiUser className="w-4 h-4" style={{ color: themeColors.icon }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] md:text-xs text-gray-500 font-medium mb-0">Full Name</p>
                  <p className="text-gray-900 font-bold text-xs md:text-sm truncate">{profile.name}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-8 h-8 md:w-9 md:h-9 rounded-md flex items-center justify-center shrink-0" style={{ background: `${themeColors.icon}15` }}>
                  <FiBriefcase className="w-4 h-4" style={{ color: themeColors.icon }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] md:text-xs text-gray-500 font-medium mb-0">Business Name</p>
                  <p className="text-gray-900 font-bold text-xs md:text-sm truncate">{profile.businessName || 'N/A'}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Contact Info Group */}
          <div className="bg-white rounded-md p-3.5 md:p-4 shadow-2xs border border-gray-100">
            <h4 className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-2.5">Contact Information</h4>
            <div className="space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 md:w-9 md:h-9 rounded-md flex items-center justify-center shrink-0" style={{ background: `${themeColors.icon}15` }}>
                  <FiPhone className="w-4 h-4" style={{ color: themeColors.icon }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] md:text-xs text-gray-500 font-medium mb-0">Mobile Number</p>
                  <p className="text-gray-900 font-bold text-xs md:text-sm truncate">{profile.phone}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-8 h-8 md:w-9 md:h-9 rounded-md flex items-center justify-center shrink-0" style={{ background: `${themeColors.icon}15` }}>
                  <FiMail className="w-4 h-4" style={{ color: themeColors.icon }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] md:text-xs text-gray-500 font-medium mb-0">Email Address</p>
                  <p className="text-gray-900 font-bold text-xs md:text-sm truncate">{profile.email}</p>
                </div>
              </div>

            </div>
          </div>

          {/* Professional Info Group */}
          <div className="bg-white rounded-md p-3.5 md:p-4 shadow-2xs border border-gray-100">
            <h4 className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-2.5">Professional Profile</h4>
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 md:w-9 md:h-9 rounded-md flex items-center justify-center shrink-0" style={{ background: `${themeColors.button}15` }}>
                <FiBriefcase className="w-4 h-4" style={{ color: themeColors.button }} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[10px] md:text-xs text-gray-500 font-medium mb-1">Service Categories</p>
                <div className="flex flex-wrap gap-1">
                  {profile.serviceCategory && (Array.isArray(profile.serviceCategory) ? profile.serviceCategory : profile.serviceCategory.split(', ')).filter(Boolean).length > 0 ? (
                    (Array.isArray(profile.serviceCategory) ? profile.serviceCategory : profile.serviceCategory.split(', ')).filter(Boolean).map((cat, i) => (
                      <span key={i} className="inline-flex items-center px-2 py-0.5 rounded-md bg-teal-50 text-teal-700 text-[10px] md:text-xs font-bold border border-teal-100">
                        {cat}
                      </span>
                    ))
                  ) : (
                    <span className="text-gray-400 text-xs italic">Not set</span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Security & Passcode Group */}
          <div className="bg-white rounded-md p-3.5 md:p-4 shadow-2xs border border-gray-100">
            <h4 className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-2.5">Security</h4>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 md:w-9 md:h-9 rounded-md flex items-center justify-center shrink-0 bg-[#FFF5F5] text-[#B33A35] border border-[#FCD7D9]">
                  <FiLock className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] md:text-xs text-gray-500 font-medium mb-0.5">Login Passcode</p>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    profile.hasPasscode ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}>
                    {profile.hasPasscode ? 'Passcode Active' : 'Not Set'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate(isWorker ? '/worker/profile/edit' : '/vendor/profile/edit')}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg text-white transition-all cursor-pointer shadow-sm active:scale-95 bg-[#B33A35] hover:bg-[#9E2E2A]"
              >
                {profile.hasPasscode ? 'Change Passcode' : 'Set Passcode'}
              </button>
            </div>
          </div>
        </div>
      </main>

      <BottomNav />
    </div>
  );
};

export default ProfileDetails;


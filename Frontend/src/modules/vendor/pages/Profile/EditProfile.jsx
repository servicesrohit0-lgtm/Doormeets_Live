import React, { useState, useEffect, useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FiSave, FiUser, FiBriefcase, FiPhone, FiMail, FiMapPin, FiChevronDown, FiCamera, FiUpload, FiLock, FiEye, FiEyeOff, FiX } from 'react-icons/fi';
import { vendorTheme as themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';
import { publicCatalogService } from '../../../../services/catalogService';
import { vendorAuthService } from '../../../../services/authService';
import { setPasscode } from '../../services/authService';
import api from '../../../../services/api';
import { toast } from 'react-hot-toast';
import { z } from "zod";
import flutterBridge from '../../../../utils/flutterBridge';

// Zod schema
const vendorProfileSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  businessName: z.string().optional(),
  phone: z.string().regex(/^\+?[0-9]{10,13}$/, "Invalid phone number"),
  email: z.string().email("Invalid email address").optional().or(z.literal('')),
  serviceCategories: z.any().optional(), // Relaxed validation for debugging
});

const isPdfDocument = (url) => {
  if (!url || typeof url !== 'string') return false;
  const cleanUrl = url.split('?')[0].split('#')[0].toLowerCase();
  return (
    cleanUrl.endsWith('.pdf') ||
    url.startsWith('data:application/pdf') ||
    cleanUrl.includes('.pdf') ||
    cleanUrl.includes('/pdf/') ||
    cleanUrl.includes('format=pdf') ||
    cleanUrl.includes('/raw/upload/')
  );
};

const EditProfile = () => {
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

  const [formData, setFormData] = useState({
    name: '',
    businessName: '',
    phone: '',
    email: '',
    zoneName: null,
    serviceCategories: [], // Array for multiple selection
    profilePhoto: '', // URL
    aadharDocument: '', // URL
    // 4 generic, optional documents — URL once uploaded, blank if the vendor skipped them at
    // signup (VerificationPage) and hasn't added them here yet.
    otherDocument1: '',
    otherDocument2: '',
    otherDocument3: '',
    otherDocument4: '',
    // GST registration — editable here if skipped/unchecked at signup. Once checked, a
    // certificate becomes required to save.
    isGstRegistered: false,
    gstin: '',
    gstCertificate: '',
    serviceRange: 10,
    hasPasscode: false,
  });

  const [showPasscodeModal, setShowPasscodeModal] = useState(false);
  const [newPasscode, setNewPasscode] = useState(['', '', '', '']);
  const [confirmPasscode, setConfirmPasscode] = useState(['', '', '', '']);
  const [showNewPasscodeText, setShowNewPasscodeText] = useState(false);
  const [showConfirmPasscodeText, setShowConfirmPasscodeText] = useState(false);
  const [isUpdatingPasscode, setIsUpdatingPasscode] = useState(false);
  const [passcodeModalError, setPasscodeModalError] = useState('');
  const newPasscodeRefs = React.useRef([]);
  const confirmPasscodeRefs = React.useRef([]);

  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [aadharFile, setAadharFile] = useState(null);
  const [otherDocFiles, setOtherDocFiles] = useState({ 1: null, 2: null, 3: null, 4: null });
  const [gstCertFile, setGstCertFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  // Once admin has approved the vendor, KYC documents (Aadhar, other docs, GST certificate) are
  // locked from further edits here — matches the backend guard in vendorProfileController
  // (profileLockedForVendor). Only an admin can correct them after that, from All Vendors.
  const [profileLocked, setProfileLocked] = useState(false);

  // Load service categories from admin config (dynamic)
  const [categories, setCategories] = useState([]);
  const [isCategoryOpen, setIsCategoryOpen] = useState(false);
  const [errors, setErrors] = useState({});
  const [isFlutter, setIsFlutter] = useState(flutterBridge.isFlutter);

  // Sync flutter bridge state
  useEffect(() => {
    flutterBridge.waitForFlutter().then(ready => {
      setIsFlutter(ready);
    });
  }, []);

  const handleNativeCamera = async (target = 'photo') => {
    const file = await flutterBridge.openCamera();
    if (file) {
      if (target === 'photo') {
        setPhotoFile(file);
        setPhotoPreview(URL.createObjectURL(file));
      } else if (target === 'aadhar') {
        setAadharFile(file);
      }
      flutterBridge.hapticFeedback('success');
    }
  };

  const handleImageClick = (target = 'photo') => {
    if (isFlutter) {
      handleNativeCamera(target);
    } else {
      if (target === 'photo') {
        document.getElementById('photo-upload')?.click();
      } else {
        document.getElementById('aadhar-upload')?.click();
      }
    }
  };

  useEffect(() => {
    const loadServiceCategories = async () => {
      try {
        const catRes = await publicCatalogService.getCategories();
        if (catRes.success) {
          setCategories(catRes.categories || []);
        }
      } catch (error) {
        console.error('Error loading service categories:', error);
      }
    };

    loadServiceCategories();
  }, []);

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
        // Try to get fresh profile from API
        const response = await vendorAuthService.getProfile();

        if (response.success && response.vendor) {
          const v = response.vendor;
          setProfileLocked(v.approvalStatus === 'approved');

          setFormData({
            name: v.name || '',
            businessName: v.businessName || '',
            phone: v.phone || '',
            email: v.email || '',
            zoneName: typeof v.zoneId === 'object' ? v.zoneId?.name : (v.zoneName || null),
            serviceCategories: Array.isArray(v.service) ? v.service : (v.service ? [v.service] : []),
            profilePhoto: v.profilePhoto || '',
            aadharDocument: v.aadharDocument || (v.aadhar && v.aadhar.document) || '',
            otherDocument1: v.otherDocuments?.doc1 || '',
            otherDocument2: v.otherDocuments?.doc2 || '',
            otherDocument3: v.otherDocuments?.doc3 || '',
            otherDocument4: v.otherDocuments?.doc4 || '',
            isGstRegistered: v.vendorType === 'registered',
            gstin: v.gstin || '',
            gstCertificate: v.gstCertificate || '',
            serviceRange: v.settings?.serviceRange || 10,
            hasPasscode: Boolean(v.hasPasscode),
          });

          // Update local storage
          localStorage.setItem('vendorProfile', JSON.stringify(v));
          localStorage.setItem('vendorData', JSON.stringify(v));
        } else {
          // Fallback to local storage if API fails
          const vendorProfile = JSON.parse(localStorage.getItem('vendorProfile') || '{}');
          const vendorData = JSON.parse(localStorage.getItem('vendorData') || '{}');
          const storedData = { ...vendorProfile, ...vendorData };
          setProfileLocked(storedData.approvalStatus === 'approved');

          if (Object.keys(storedData).length > 0) {
            // ... existing fallback logic ...
            setFormData({
              name: storedData.name || '',
              businessName: storedData.businessName || '',
              phone: storedData.phone || '',
              email: storedData.email || '',
              zoneName: typeof storedData.zoneId === 'object' ? storedData.zoneId?.name : (storedData.zoneName || null),
              serviceCategory: storedData.service || storedData.serviceCategory || '',
              profilePhoto: storedData.profilePhoto || '',
              aadharDocument: storedData.aadharDocument || (storedData.aadhar && storedData.aadhar.document) || '',
              otherDocument1: storedData.otherDocuments?.doc1 || '',
              otherDocument2: storedData.otherDocuments?.doc2 || '',
              otherDocument3: storedData.otherDocuments?.doc3 || '',
              otherDocument4: storedData.otherDocuments?.doc4 || '',
              isGstRegistered: storedData.vendorType === 'registered',
              gstin: storedData.gstin || '',
              gstCertificate: storedData.gstCertificate || '',
              hasPasscode: Boolean(storedData.hasPasscode),
            });
          }
        }
      } catch (error) {
        console.error('Error loading profile:', error);
      }
    };
    loadProfile();
  }, []);

  const handleUpdatePasscode = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setPasscodeModalError('');
    const p1 = newPasscode.join('');
    const p2 = confirmPasscode.join('');

    if (p1.length !== 4 || p2.length !== 4) {
      const msg = 'Please enter 4-digit passcode.';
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

    setIsUpdatingPasscode(true);
    try {
      const res = await setPasscode({
        passcode: p1,
        phone: formData.phone,
        vendorId: formData.id || formData._id
      });
      if (res.success) {
        toast.success('Passcode updated successfully!');
        setFormData(prev => ({ ...prev, hasPasscode: true }));
        setShowPasscodeModal(false);
        setNewPasscode(['', '', '', '']);
        setConfirmPasscode(['', '', '', '']);
        try {
          const stored = localStorage.getItem('vendorData');
          if (stored) {
            const parsed = JSON.parse(stored);
            localStorage.setItem('vendorData', JSON.stringify({ ...parsed, hasPasscode: true }));
          }
        } catch (e) {}
      } else {
        toast.error(res.message || 'Failed to update passcode');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update passcode');
    } finally {
      setIsUpdatingPasscode(false);
    }
  };

  // Upload file helper — routed through the shared `api` axios instance so the vendor's auth
  // token is attached automatically (a raw fetch() here never sent it, so every upload 401'd)
  // and the base URL always matches whatever the rest of the app is actually talking to.
  const uploadFile = async (file) => {
    const formData = new FormData();
    formData.append('file', file);

    const response = await api.post('/image/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });

    const data = response.data;
    if (!data.success) throw new Error(data.message || 'Upload failed');
    return data.imageUrl;
  };

  const handlePhotoChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        alert('File size should be less than 5MB');
        return;
      }
      setPhotoFile(file);
      setPhotoPreview(URL.createObjectURL(file));
    }
  };

  const handleAadharChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        alert('File size should be less than 5MB');
        return;
      }
      setAadharFile(file);
    }
  };

  const handleOtherDocChange = (slot, e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        alert('File size should be less than 5MB');
        return;
      }
      setOtherDocFiles(prev => ({ ...prev, [slot]: file }));
    }
  };

  const handleGstCertChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        alert('File size should be less than 5MB');
        return;
      }
      setGstCertFile(file);
    }
  };

  const handleInputChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      [field]: value,
    }));
    // Clear error for this field
    if (errors[field]) {
      setErrors(prev => ({
        ...prev,
        [field]: null,
      }));
    }
  };

  const handleCategoryChange = (val) => {
    setFormData(prev => {
      const current = prev.serviceCategories || [];
      const updated = current.includes(val)
        ? current.filter(c => c !== val)
        : [...current, val];

      // When categories change, we might want to filter out skills that no longer apply?
      // For now, let's keep all skills or clear them if categories become empty.
      // Better: Keep skills, user can remove them manually.
      return {
        ...prev,
        serviceCategories: updated,
        // skills: [] // Optional: clear skills on category change? Maybe annoying. Let's keep them.
      };
    });
  };

  const handleSubmit = async () => {
    // Zod Validation
    const validationResult = vendorProfileSchema.safeParse({
      name: formData.name,
      businessName: formData.businessName,
      phone: formData.phone,
      email: formData.email,
      serviceCategories: formData.serviceCategories,
    });

    if (!validationResult.success) {
      console.log('Validation failed:', validationResult.error);
      const errorMessage = validationResult.error?.errors?.[0]?.message || 'Validation failed';
      toast.error(errorMessage);
      return;
    }

    try {
      setUploading(true);
      let photoUrl = formData.profilePhoto;
      let aadharUrl = formData.aadharDocument;

      // Upload new photo if selected
      if (photoFile) {
        try {
          photoUrl = await uploadFile(photoFile);
        } catch (err) {
          console.error('Photo upload failed:', err);
          alert('Failed to upload profile photo');
          setUploading(false);
          return;
        }
      }

      // Upload Aadhar if selected
      if (aadharFile) {
        try {
          aadharUrl = await uploadFile(aadharFile);
        } catch (err) {
          console.error('Aadhar upload failed:', err);
          alert('Failed to upload Aadhar document');
          setUploading(false);
          return;
        }
      }

      // Upload any of the 4 optional "other" documents that were (re)selected here
      const otherDocUrls = {
        otherDocument1: formData.otherDocument1,
        otherDocument2: formData.otherDocument2,
        otherDocument3: formData.otherDocument3,
        otherDocument4: formData.otherDocument4
      };
      for (const slot of [1, 2, 3, 4]) {
        const file = otherDocFiles[slot];
        if (!file) continue;
        try {
          otherDocUrls[`otherDocument${slot}`] = await uploadFile(file);
        } catch (err) {
          console.error(`Other document ${slot} upload failed:`, err);
          alert(`Failed to upload Other Document ${slot}`);
          setUploading(false);
          return;
        }
      }

      // GST number and certificate are both required once "I am GST Registered" is checked —
      // a vendor could previously tick the box, upload only the certificate, and leave the
      // number blank, which is exactly why some registered vendors show no GSTIN on admin side.
      if (formData.isGstRegistered && (!formData.gstin || formData.gstin.trim().length !== 15)) {
        alert('Please enter a valid 15-character GST number');
        setUploading(false);
        return;
      }
      if (formData.isGstRegistered && !gstCertFile && !formData.gstCertificate) {
        alert('Please upload your GST Registration Certificate');
        setUploading(false);
        return;
      }
      let gstCertUrl = formData.gstCertificate;
      if (gstCertFile) {
        try {
          gstCertUrl = await uploadFile(gstCertFile);
        } catch (err) {
          console.error('GST certificate upload failed:', err);
          alert('Failed to upload GST Registration Certificate');
          setUploading(false);
          return;
        }
      }

      // Prepare payload to match backend structure
      const payload = {
        name: formData.name,
        businessName: formData.businessName,
        serviceCategory: formData.serviceCategories,
        profilePhoto: photoUrl,
        aadharDocument: aadharUrl,
        ...otherDocUrls,
        isGstRegistered: formData.isGstRegistered,
        gstin: formData.gstin,
        ...(formData.isGstRegistered ? { gstCertificate: gstCertUrl } : {}),
        serviceRange: formData.serviceRange
      };

      try {
        const response = await vendorAuthService.updateProfile(payload);
        if (response.success) {
          const updatedProfile = { ...response.vendor, skills: formData.skills }; // Keep local skills 

          // Update Local Storage
          localStorage.setItem('vendorProfile', JSON.stringify(updatedProfile));
          localStorage.setItem('vendorData', JSON.stringify(updatedProfile));

          // Dispatch events
          window.dispatchEvent(new Event('vendorProfileUpdated'));
          window.dispatchEvent(new Event('vendorDataUpdated'));

          navigate(isWorker ? '/worker/profile' : '/vendor/profile');
        } else {
          throw new Error(response.message || 'Failed to update profile');
        }
      } catch (apiError) {
        console.error('API update failed:', apiError);
        // Fallback to local storage if API is mock or fails? No, display error
        alert(apiError.message || 'Failed to save profile on server.');
      }

    } catch (error) {
      console.error('Error saving profile:', error);
      alert('Failed to save profile. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="min-h-screen pb-20" style={{ background: themeColors.backgroundGradient }}>
      <Header title="Edit Profile" />

      <main className="px-4 py-6">
        <div className="space-y-6">
          {profileLocked && (
            <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-100 text-xs text-amber-700 font-semibold text-center">
              Your profile is approved and locked. Contact admin to update any details below.
            </div>
          )}

          {/* Profile Photo - Read Only for Vendor */}
          <div className="flex flex-col items-center justify-center mb-4">
            <div className="relative">
              <div
                className="w-20 h-20 rounded-full overflow-hidden border-2 border-white shadow-md bg-gray-100"
              >
                {formData.profilePhoto ? (
                  <img
                    src={formData.profilePhoto}
                    alt="Profile"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gray-100 text-gray-400">
                    <FiUser className="w-9 h-9" />
                  </div>
                )}
              </div>
            </div>
            <p className="text-gray-500 text-[11px] mt-2 font-medium text-center">
              Profile photo can only be updated by Admin.
            </p>
          </div>

          {/* Name */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center gap-1.5">
              <div
                className="p-1.5 rounded-md"
                style={{
                  background: `linear-gradient(135deg, ${themeColors.icon}25 0%, ${themeColors.icon}15 100%)`,
                }}
              >
                <FiUser className="w-3.5 h-3.5" style={{ color: themeColors.icon }} />
              </div>
              <span>Name <span className="text-red-500">*</span></span>
            </label>
            <input
              type="text"
              disabled={profileLocked}
              value={formData.name}
              onChange={(e) => handleInputChange('name', e.target.value)}
              placeholder="Enter your name"
              className={`w-full px-3.5 py-2.5 bg-white text-xs font-medium rounded-lg border focus:outline-none focus:ring-2 disabled:bg-gray-100 disabled:text-gray-500 ${errors.name ? 'border-red-500' : 'border-gray-200'
                }`}
              style={{ focusRingColor: themeColors.button }}
            />
            {errors.name && <p className="text-red-500 text-[11px] mt-1">{errors.name}</p>}
          </div>

          {/* Business Name */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center gap-1.5">
              <div
                className="p-1.5 rounded-md"
                style={{
                  background: `linear-gradient(135deg, ${themeColors.icon}25 0%, ${themeColors.icon}15 100%)`,
                }}
              >
                <FiBriefcase className="w-3.5 h-3.5" style={{ color: themeColors.icon }} />
              </div>
              <span>Business Name</span>
            </label>
            <input
              type="text"
              disabled={profileLocked}
              value={formData.businessName}
              onChange={(e) => handleInputChange('businessName', e.target.value)}
              placeholder="Enter business name"
              className={`w-full px-3.5 py-2.5 bg-white text-xs font-medium rounded-lg border focus:outline-none focus:ring-2 disabled:bg-gray-100 disabled:text-gray-500 ${errors.businessName ? 'border-red-500' : 'border-gray-200'
                }`}
              style={{ focusRingColor: themeColors.button }}
            />
            {errors.businessName && <p className="text-red-500 text-[11px] mt-1">{errors.businessName}</p>}
          </div>

          {/* Phone */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center gap-1.5">
              <div
                className="p-1.5 rounded-md"
                style={{
                  background: `linear-gradient(135deg, ${themeColors.icon}25 0%, ${themeColors.icon}15 100%)`,
                }}
              >
                <FiPhone className="w-3.5 h-3.5" style={{ color: themeColors.icon }} />
              </div>
              <span>Phone Number <span className="text-red-500">*</span></span>
            </label>
            <input
              type="tel"
              disabled
              value={formData.phone}
              placeholder="Enter phone number"
              className="w-full px-3.5 py-2.5 bg-gray-100 text-gray-500 text-xs font-medium rounded-lg border border-gray-200 cursor-not-allowed"
            />
            <p className="text-[10px] text-gray-400 mt-1">Registered login number — contact admin to change it.</p>
          </div>

          {/* Email */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center gap-1.5">
              <div
                className="p-1.5 rounded-md"
                style={{
                  background: `linear-gradient(135deg, ${themeColors.icon}25 0%, ${themeColors.icon}15 100%)`,
                }}
              >
                <FiMail className="w-3.5 h-3.5" style={{ color: themeColors.icon }} />
              </div>
              <span>Email</span>
            </label>
            <input
              type="email"
              disabled={profileLocked}
              value={formData.email}
              onChange={(e) => handleInputChange('email', e.target.value)}
              placeholder="Enter email address"
              className={`w-full px-3.5 py-2.5 bg-white text-xs font-medium rounded-lg border focus:outline-none focus:ring-2 disabled:bg-gray-100 disabled:text-gray-500 ${errors.email ? 'border-red-500' : 'border-gray-200'
                }`}
              style={{ focusRingColor: themeColors.button }}
            />
            {errors.email && <p className="text-red-500 text-[11px] mt-1">{errors.email}</p>}
          </div>

          {/* Security & Passcode Section */}
          <div className="pt-3 border-t border-gray-100">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold text-gray-700 flex items-center gap-1.5">
                <div
                  className="p-1.5 rounded-md"
                  style={{
                    background: `linear-gradient(135deg, ${themeColors.icon}25 0%, ${themeColors.icon}15 100%)`,
                  }}
                >
                  <FiLock className="w-3.5 h-3.5" style={{ color: themeColors.icon }} />
                </div>
                <span>Security Passcode (4-Digit PIN)</span>
              </label>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                formData.hasPasscode ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}>
                {formData.hasPasscode ? 'Passcode Active' : 'Not Set'}
              </span>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl border border-gray-200 bg-white shadow-2xs">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#FFF5F5] text-[#B33A35] flex items-center justify-center font-bold text-sm tracking-widest select-none border border-[#FCD7D9]">
                  ••••
                </div>
                <div>
                  <p className="text-xs font-bold text-gray-800">Login Passcode</p>
                  <p className="text-[10px] text-gray-500">Fast instant login without OTP</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNewPasscode(['', '', '', '']);
                  setConfirmPasscode(['', '', '', '']);
                  setPasscodeModalError('');
                  setShowPasscodeModal(true);
                }}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg text-white transition-all cursor-pointer shadow-sm active:scale-95 bg-[#B33A35] hover:bg-[#9E2E2A]"
              >
                {formData.hasPasscode ? 'Update Passcode' : 'Set Passcode'}
              </button>
            </div>
          </div>

          {/* Operating Zone — address itself isn't shown/edited here; zone is admin-assigned,
              not derived from a vendor-entered address (see ProfileDetails.jsx). */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
              <div
                className="p-2 rounded-lg"
                style={{
                  background: `linear-gradient(135deg, ${themeColors.icon}25 0%, ${themeColors.icon}15 100%)`,
                }}
              >
                <FiMapPin className="w-4 h-4" style={{ color: themeColors.icon }} />
              </div>
              <span>Operating Zone</span>
            </label>

            <div className="p-3.5 bg-purple-50/80 rounded-xl border border-purple-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-lg">ðŸ“</span>
                <div>
                  <p className="text-xs font-bold text-purple-900">
                    Assigned Operating Zone: {formData.zoneName ? formData.zoneName : 'All Zones (Global)'}
                  </p>
                  <p className="text-[10.5px] text-purple-600 font-medium mt-0.5">
                    Your operating zone is managed by Admin and cannot be edited manually.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Service Category (Multi-Select) */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
              <div
                className="p-2 rounded-lg"
                style={{
                  background: `linear-gradient(135deg, ${themeColors.icon}25 0%, ${themeColors.icon}15 100%)`,
                }}
              >
                <FiBriefcase className="w-4 h-4" style={{ color: themeColors.icon }} />
              </div>
              <span>Service Categories <span className="text-red-500">*</span></span>
            </label>
            <div className="relative">
              <button
                type="button"
                disabled={profileLocked}
                onClick={() => setIsCategoryOpen(!isCategoryOpen)}
                className="w-full px-4 py-3 bg-white rounded-xl border border-gray-200 flex items-center justify-between focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-100 disabled:cursor-not-allowed"
              >
                <div className="flex flex-wrap gap-2 overflow-hidden">
                  {formData.serviceCategories.length > 0 ? (
                    formData.serviceCategories.map((cat, idx) => (
                      <span key={idx} className="text-sm bg-blue-50 text-blue-700 px-2 py-1 rounded-md">
                        {cat}
                      </span>
                    ))
                  ) : (
                    <span className="text-gray-400">Select Categories</span>
                  )}
                </div>
                {!profileLocked && <FiChevronDown className={`w-5 h-5 text-gray-500 transition-transform ${isCategoryOpen ? 'rotate-180' : ''}`} />}
              </button>

              {!profileLocked && isCategoryOpen && (
                <>
                  <div
                    className="fixed inset-0 z-10 bg-transparent"
                    onClick={() => setIsCategoryOpen(false)}
                  />
                  <div className="absolute z-20 w-full mt-2 bg-white rounded-xl shadow-xl border border-gray-100 max-h-60 overflow-y-auto">
                    {categories.length > 0 ? (
                      categories.map((cat, index) => {
                        const isSelected = formData.serviceCategories.includes(cat.title);
                        return (
                          <button
                            key={cat._id || index}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation(); // Prevent closing dropdown immediately
                              handleCategoryChange(cat.title);
                            }}
                            className="w-full text-left px-4 py-3 hover:bg-gray-50 font-medium text-gray-700 border-b border-gray-50 last:border-0 flex items-center justify-between"
                          >
                            {cat.title}
                            <div className={`w-5 h-5 rounded border flex items-center justify-center ${isSelected ? 'bg-blue-500 border-blue-500' : 'border-gray-300'}`}>
                              {isSelected && <span className="text-white text-xs">âœ“</span>}
                            </div>
                          </button>
                        );
                      })
                    ) : (
                      <div className="px-4 py-3 text-gray-400 text-sm">No categories found</div>
                    )}
                  </div>
                </>
              )}
            </div>
            {errors.serviceCategories && <p className="text-red-500 text-sm mt-1">{errors.serviceCategories}</p>}
          </div>



          {/* Aadhar Document Upload */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
              <div
                className="p-2 rounded-lg"
                style={{
                  background: `linear-gradient(135deg, ${themeColors.icon}25 0%, ${themeColors.icon}15 100%)`,
                }}
              >
                <FiUpload className="w-4 h-4" style={{ color: themeColors.icon }} />
              </div>
              <span>Identity Proof (Aadhar) <span className="text-red-500">*</span></span>
            </label>

            <div
              className={`border-2 border-dashed border-gray-200 rounded-xl p-6 text-center transition-colors bg-gray-50 ${profileLocked ? '' : 'hover:border-blue-300 cursor-pointer'}`}
              onClick={profileLocked ? undefined : () => handleImageClick('aadhar')}
            >
              {!profileLocked && (
                <input
                  id="aadhar-upload"
                  type="file"
                  accept="image/*,.pdf,application/pdf"
                  className="hidden"
                  onChange={handleAadharChange}
                />
              )}
              <div className="flex flex-col items-center">
                {aadharFile ? (
                  <div className="flex items-center gap-2 text-green-600 font-medium">
                    <FiUpload className="w-5 h-5" />
                    <span className="truncate max-w-[200px]">{aadharFile.name}</span>
                  </div>
                ) : formData.aadharDocument ? (
                  <div className="flex flex-col items-center gap-2 w-full">
                    <div className="w-full h-32 rounded-lg overflow-hidden border border-gray-200 mb-2 relative group-hover:opacity-75 transition-opacity flex items-center justify-center bg-gray-50">
                      {isPdfDocument(formData.aadharDocument) ? (
                        <div className="flex flex-col items-center justify-center p-3 text-center">
                          <span className="text-4xl mb-1">📄</span>
                          <span className="text-xs font-bold text-gray-700 max-w-[180px] truncate">Aadhaar_Document.pdf</span>
                          <span className="text-[10px] text-gray-400">PDF Document</span>
                        </div>
                      ) : (
                        <img
                          src={formData.aadharDocument}
                          alt="Aadhar Preview"
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <div className="flex flex-col items-center">
                      <p className="text-green-600 font-medium text-sm">Document Uploaded</p>
                      {profileLocked ? (
                        <span className="text-xs text-gray-400 mt-1">Approved — contact admin to update</span>
                      ) : (
                        <span className="text-xs text-blue-500 underline mt-1">Click to replace</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    <FiUpload className="w-8 h-8 text-gray-400 mb-2" />
                    <span className="text-sm text-gray-500 font-medium">Click to upload Aadhar Card</span>
                    <span className="text-xs text-gray-400 mt-1">Photo or PDF (Max 5MB)</span>
                  </>
                )}
              </div>
            </div>
            {errors.aadharDocument && <p className="text-red-500 text-sm mt-1">{errors.aadharDocument}</p>}
          </div>

          {/* Other Documents — optional, fills in whatever was skipped at signup */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
              <div
                className="p-2 rounded-lg"
                style={{
                  background: `linear-gradient(135deg, ${themeColors.icon}25 0%, ${themeColors.icon}15 100%)`,
                }}
              >
                <FiUpload className="w-4 h-4" style={{ color: themeColors.icon }} />
              </div>
              <span>Other Documents <span className="text-gray-400 font-normal">(Optional)</span></span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              {[1, 2, 3, 4].map((slot) => {
                const file = otherDocFiles[slot];
                const url = formData[`otherDocument${slot}`];
                return (
                  <div key={slot} className={`relative border-2 border-dashed border-gray-200 rounded-xl p-3 text-center transition-colors bg-gray-50 ${profileLocked ? '' : 'hover:border-blue-300'}`}>
                    {!profileLocked && (
                      <input
                        type="file"
                        accept="image/*,.pdf,application/pdf"
                        className="absolute inset-0 opacity-0 cursor-pointer"
                        onChange={(e) => handleOtherDocChange(slot, e)}
                      />
                    )}
                    <div className="flex flex-col items-center pointer-events-none">
                      {file ? (
                        <div className="flex items-center gap-1.5 text-green-600 font-medium text-xs">
                          <FiUpload className="w-4 h-4" />
                          <span className="truncate max-w-[90px]">{file.name}</span>
                        </div>
                      ) : url ? (
                        <div className="flex flex-col items-center gap-1 w-full">
                          <div className="w-full h-16 rounded-lg overflow-hidden border border-gray-200 flex items-center justify-center bg-gray-50">
                            {isPdfDocument(url) ? (
                              <div className="flex flex-col items-center justify-center p-1 text-center">
                                <span className="text-xl">📄</span>
                                <span className="text-[9px] font-bold text-gray-700">PDF Document</span>
                              </div>
                            ) : (
                              <img src={url} alt={`Other Document ${slot}`} className="w-full h-full object-cover" />
                            )}
                          </div>
                          {profileLocked ? (
                            <span className="text-[10px] text-gray-400">Locked</span>
                          ) : (
                            <span className="text-xs text-blue-500 underline">Replace</span>
                          )}
                        </div>
                      ) : (
                        <>
                          <FiUpload className="w-5 h-5 text-gray-400 mb-1" />
                          <span className="text-xs text-gray-500 font-medium">Document {slot}</span>
                          {profileLocked && <span className="text-[9px] text-gray-400 mt-0.5">Ask admin to add</span>}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* GST Registration — editable here if left unchecked/skipped at signup */}
          <div>
            <label className={`flex items-center gap-2.5 mb-2 select-none ${profileLocked ? '' : 'cursor-pointer'}`}>
              <input
                type="checkbox"
                disabled={profileLocked}
                checked={formData.isGstRegistered}
                onChange={(e) => handleInputChange('isGstRegistered', e.target.checked)}
                className="w-4 h-4 rounded border-gray-300"
                style={{ accentColor: themeColors.icon }}
              />
              <span className="text-sm font-semibold text-gray-700">I am GST Registered <span className="text-gray-400 font-normal">(Optional)</span></span>
            </label>
            {formData.isGstRegistered && (
              <div className="space-y-3">
                <input
                  type="text"
                  required
                  maxLength={15}
                  disabled={profileLocked}
                  value={formData.gstin}
                  onChange={(e) => handleInputChange('gstin', e.target.value.toUpperCase().slice(0, 15))}
                  placeholder="15-character GSTIN"
                  className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 uppercase disabled:bg-gray-100 disabled:text-gray-500"
                />
                <div className={`relative border-2 border-dashed border-gray-200 rounded-xl p-3 text-center transition-colors bg-gray-50 max-w-[200px] ${profileLocked ? '' : 'hover:border-blue-300'}`}>
                  {!profileLocked && (
                    <input
                      type="file"
                      accept="image/*,.pdf,application/pdf"
                      className="absolute inset-0 opacity-0 cursor-pointer"
                      onChange={handleGstCertChange}
                    />
                  )}
                  <div className="flex flex-col items-center pointer-events-none">
                    {gstCertFile ? (
                      <div className="flex items-center gap-1.5 text-green-600 font-medium text-xs">
                        <FiUpload className="w-4 h-4" />
                        <span className="truncate max-w-[120px]">{gstCertFile.name}</span>
                      </div>
                    ) : formData.gstCertificate ? (
                      <div className="flex flex-col items-center gap-1 w-full">
                        <div className="w-full h-16 rounded-lg overflow-hidden border border-gray-200 flex items-center justify-center bg-gray-50">
                          {isPdfDocument(formData.gstCertificate) ? (
                            <div className="flex flex-col items-center justify-center p-1 text-center">
                              <span className="text-xl">📄</span>
                              <span className="text-[9px] font-bold text-gray-700">PDF Document</span>
                            </div>
                          ) : (
                            <img src={formData.gstCertificate} alt="GST Certificate" className="w-full h-full object-cover" />
                          )}
                        </div>
                        {profileLocked ? (
                          <span className="text-[10px] text-gray-400">Locked</span>
                        ) : (
                          <span className="text-xs text-blue-500 underline">Replace</span>
                        )}
                      </div>
                    ) : (
                      <>
                        <FiUpload className="w-5 h-5 text-gray-400 mb-1" />
                        <span className="text-xs text-gray-500 font-medium">GST Certificate</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

        </div>

        {/* Action Buttons */}
        <div className="mt-5 flex gap-2.5">
          <button
            onClick={() => navigate(isWorker ? '/worker/profile' : '/vendor/profile')}
            className={`${profileLocked ? 'w-full' : 'flex-1'} py-2.5 rounded-lg font-bold text-xs text-gray-700 bg-white border border-gray-200 transition-all active:scale-95 cursor-pointer`}
            style={{
              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.05)',
            }}
          >
            {profileLocked ? 'Back' : 'Cancel'}
          </button>
          {!profileLocked && (
            <button
              onClick={handleSubmit}
              className="flex-1 py-2.5 rounded-lg font-bold text-xs text-white flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
              style={{
                background: themeColors.button,
                boxShadow: `0 3px 10px ${themeColors.button}35`,
              }}
            >
              {uploading ? 'Saving...' : 'Save Changes'}
            </button>
          )}
        </div>
      </main>

      {/* Update Passcode Modal */}
      {showPasscodeModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-sm rounded-3xl p-6 shadow-2xl relative bg-white border border-gray-100 text-gray-900">
            <button
              onClick={() => setShowPasscodeModal(false)}
              className="absolute top-4 right-4 p-2 rounded-full text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <FiX className="w-5 h-5" />
            </button>

            <div className="text-center mb-5">
              <div className="w-12 h-12 rounded-full bg-[#FFF5F5] text-[#B33A35] flex items-center justify-center mx-auto mb-3 border border-[#FCD7D9]">
                <FiLock className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold">
                {formData.hasPasscode ? 'Update Passcode' : 'Set Security Passcode'}
              </h3>
              <p className="text-xs text-gray-500 mt-1">
                Set a 4-digit PIN for instant OTP-less login.
              </p>
            </div>

            <form onSubmit={handleUpdatePasscode} className="space-y-4">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1.5 text-center">
                  New 4-Digit Passcode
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
                    title={showNewPasscodeText ? "Hide Passcode" : "Show Passcode"}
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
                            setConfirmPasscode(raw.split(''));
                            confirmPasscodeRefs.current[3]?.focus();
                            return;
                          }
                          const val = raw ? raw.slice(-1) : '';
                          const copy = [...confirmPasscode];
                          copy[index] = val;
                          setConfirmPasscode(copy);
                          if (val && index < 3) confirmPasscodeRefs.current[index + 1]?.focus();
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
                    title={showConfirmPasscodeText ? "Hide Passcode" : "Show Passcode"}
                  >
                    {showConfirmPasscodeText ? <FiEyeOff className="w-4 h-4 text-[#B33A35]" /> : <FiEye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {passcodeModalError && (
                <p className="text-center text-xs font-bold text-red-500 my-1 animate-pulse">
                  ⚠️ {passcodeModalError}
                </p>
              )}

              <button
                type="button"
                onClick={handleUpdatePasscode}
                disabled={isUpdatingPasscode}
                className="w-full py-2.5 text-white font-semibold rounded-xl transition-all text-center flex justify-center items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50 disabled:cursor-not-allowed mt-2 bg-[#B33A35] hover:bg-[#9E2E2A]"
              >
                {isUpdatingPasscode ? 'Updating...' : 'Save Passcode'}
              </button>
            </form>
          </div>
        </div>
      )}

      <BottomNav />
    </div>
  );
};

export default EditProfile;


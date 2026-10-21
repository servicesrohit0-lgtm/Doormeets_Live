import React, { useState, useEffect, useRef } from 'react';
import { fileToDataUrl } from '../../../utils/imageCompression';
import { useNavigate } from 'react-router-dom';
import {
  FiShield,
  FiUploadCloud,
  FiClock,
  FiAlertCircle,
  FiArrowRight,
  FiArrowLeft,
  FiFileText,
  FiCalendar
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../services/api';
import LogoLoader from '../../../components/common/LogoLoader';
import { useSocket } from '../../../context/SocketContext';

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

const VerificationPage = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [vendor, setVendor] = useState(null);
  const [graceDays, setGraceDays] = useState(7);

  // The draft key MUST be scoped per-vendor — it was previously a single shared
  // 'vendorVerificationDraft' key with no vendor id in it and never cleared, so a brand-new
  // vendor registering on the same browser/device that a previous vendor had used to fill this
  // form (even partially — the autosave effect below fires on every keystroke) would see that
  // OTHER vendor's name, Aadhaar number, and uploaded photos pre-filled on their own blank form.
  const getVendorId = () => {
    try {
      const vd = JSON.parse(localStorage.getItem('vendorData') || '{}');
      return vd.id || vd._id || null;
    } catch {
      return null;
    }
  };

  const getDraftKey = () => {
    const vendorId = getVendorId();
    return vendorId ? `vendorVerificationDraft_${vendorId}` : 'vendorVerificationDraft';
  };

  const getInitialDraft = () => {
    try {
      const key = getDraftKey();
      const saved = sessionStorage.getItem(key) || localStorage.getItem(key);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  };

  const initialDraft = getInitialDraft();

  // Step 1: Basic Documents state (Aadhaar, PAN & Profile Photo)
  const [profilePhoto, setProfilePhoto] = useState(initialDraft.profilePhoto || '');
  const [aadharName, setAadharName] = useState(initialDraft.aadharName || '');
  const [aadharNumber, setAadharNumber] = useState(initialDraft.aadharNumber || '');
  const [aadharFront, setAadharFront] = useState(initialDraft.aadharFront || '');
  const [aadharBack, setAadharBack] = useState(initialDraft.aadharBack || '');
  const [panNumber, setPanNumber] = useState(initialDraft.panNumber || '');
  const [panDoc, setPanDoc] = useState(initialDraft.panDoc || '');
  // 4 generic, optional documents — skippable here, fillable later from Edit Profile.
  const [otherDoc1, setOtherDoc1] = useState(initialDraft.otherDoc1 || '');
  const [otherDoc2, setOtherDoc2] = useState(initialDraft.otherDoc2 || '');
  const [otherDoc3, setOtherDoc3] = useState(initialDraft.otherDoc3 || '');
  const [otherDoc4, setOtherDoc4] = useState(initialDraft.otherDoc4 || '');
  // Optional "I am GST Registered" checkbox — only when checked does the certificate upload
  // appear/become required. Drives Vendor.vendorType (unregistered vs registered), which admin
  // can later override from All Vendors.
  const [isGstRegistered, setIsGstRegistered] = useState(initialDraft.isGstRegistered || false);
  const [gstNumber, setGstNumber] = useState(initialDraft.gstNumber || '');
  const [gstCertificate, setGstCertificate] = useState(initialDraft.gstCertificate || '');
  const [pvMethod, setPvMethod] = useState(initialDraft.pvMethod || 'self'); // 'self' or 'admin'
  const [submittingDocs, setSubmittingDocs] = useState(false);

  // Step 2: Police Verification document state
  const [policeDoc, setPoliceDoc] = useState(initialDraft.policeDoc || '');
  const [submittingPV, setSubmittingPV] = useState(false);

  // State for tracking overall step
  const [step, setStep] = useState(initialDraft.step || 1);
  // 1 = Aadhaar & PAN Upload, 2 = Police Verification upload, then Subscription/Dashboard

  // Auto-save form draft on change so refresh never clears user input
  useEffect(() => {
    try {
      const draftObj = {
        profilePhoto,
        aadharName,
        aadharNumber,
        aadharFront,
        aadharBack,
        panNumber,
        panDoc,
        otherDoc1,
        otherDoc2,
        otherDoc3,
        otherDoc4,
        isGstRegistered,
        gstNumber,
        gstCertificate,
        pvMethod,
        policeDoc,
        step
      };
      const draftKey = getDraftKey();
      sessionStorage.setItem(draftKey, JSON.stringify(draftObj));
      localStorage.setItem(draftKey, JSON.stringify(draftObj));
    } catch {
      try {
        const textDraftObj = {
          aadharName,
          aadharNumber,
          panNumber,
          otherDoc1,
          otherDoc2,
          otherDoc3,
          otherDoc4,
          isGstRegistered,
          gstNumber,
          pvMethod,
          step
        };
        const draftKey = getDraftKey();
        sessionStorage.setItem(draftKey, JSON.stringify(textDraftObj));
        localStorage.setItem(draftKey, JSON.stringify(textDraftObj));
      } catch (err) {
        console.error('Failed to save verification draft:', err);
      }
    }
  }, [
    aadharName,
    aadharNumber,
    aadharFront,
    aadharBack,
    panNumber,
    panDoc,
    otherDoc1,
    otherDoc2,
    otherDoc3,
    otherDoc4,
    isGstRegistered,
    gstNumber,
    gstCertificate,
    pvMethod,
    policeDoc,
    step
  ]);

  // fetchStatus() can be triggered from more than one place — the mount effect and the socket
  // 'police_verification_approved' listener both call it, and if both land while the vendor is
  // already approved, each independently reaches the "approved" branch and fires its own
  // handleSubscriptionComplete()/navigate('/vendor/pending-approval') — two toasts stacked and
  // two back-to-back route transitions, which is what showed up as the screen repeatedly
  // blanking after admin approval. A ref (survives across the same mount, unlike a plain
  // variable) makes sure only the FIRST of those redundant checks actually acts.
  const hasLeftPageRef = useRef(false);

  useEffect(() => {
    const fetchGraceDays = async () => {
      try {
        const res = await api.get('/public/config');
        if (res.data?.success && res.data?.settings) {
          setGraceDays(res.data.settings.policeVerificationDays || 7);
        }
      } catch (err) {
        console.error('Failed to load dynamic grace days config:', err);
      }
    };
    fetchGraceDays();
  }, []);

  const fetchStatus = async () => {
    try {
      setLoading(true);
      const profileRes = await api.get('/vendors/profile');
      if (profileRes.data?.success) {
        const vendorData = profileRes.data.vendor;
        setVendor(vendorData);
        localStorage.setItem('vendorData', JSON.stringify(vendorData));

        // Prepopulate basic documents if they exist, preserving any unsaved user draft entries
        if (vendorData.profilePhoto) {
          setProfilePhoto(prev => prev || vendorData.profilePhoto);
        }
        if (vendorData.aadhar) {
          const formattedName = (vendorData.aadhar.name || '').replace(/[^a-zA-Z\s]/g, '');
          if (formattedName) setAadharName(prev => prev || formattedName);
          if (vendorData.aadhar.number) setAadharNumber(prev => prev || vendorData.aadhar.number);
          if (vendorData.aadhar.document) setAadharFront(prev => prev || vendorData.aadhar.document);
          if (vendorData.aadhar.backDocument) setAadharBack(prev => prev || vendorData.aadhar.backDocument);
        } else if (vendorData.name) {
          const formattedVendorName = vendorData.name.replace(/[^a-zA-Z\s]/g, '');
          setAadharName(prev => prev || formattedVendorName);
        }
        if (vendorData.pan) {
          if (vendorData.pan.number) setPanNumber(prev => prev || vendorData.pan.number);
          if (vendorData.pan.document) setPanDoc(prev => prev || vendorData.pan.document);
        }
        if (vendorData.otherDocuments) {
          if (vendorData.otherDocuments.doc1) setOtherDoc1(prev => prev || vendorData.otherDocuments.doc1);
          if (vendorData.otherDocuments.doc2) setOtherDoc2(prev => prev || vendorData.otherDocuments.doc2);
          if (vendorData.otherDocuments.doc3) setOtherDoc3(prev => prev || vendorData.otherDocuments.doc3);
          if (vendorData.otherDocuments.doc4) setOtherDoc4(prev => prev || vendorData.otherDocuments.doc4);
        }
        if (vendorData.vendorType === 'registered') setIsGstRegistered(true);
        if (vendorData.gstin) setGstNumber(prev => prev || vendorData.gstin);
        if (vendorData.gstCertificate) setGstCertificate(prev => prev || vendorData.gstCertificate);

        const currentPvMethod = vendorData.policeVerification?.method || 'self';
        if (vendorData.policeVerification) {
          if (vendorData.policeVerification.documentUrl) setPoliceDoc(prev => prev || vendorData.policeVerification.documentUrl);
          setPvMethod(prev => prev || currentPvMethod);
        }

        const pvStatus = vendorData.policeVerification?.status || 'pending';
        const hasAadhar = vendorData.aadhar?.number && vendorData.aadhar?.document && vendorData.aadhar?.backDocument;
        const hasPan = vendorData.pan?.number && vendorData.pan?.document;
        const hasPV = vendorData.policeVerification?.documentUrl;
        const hasProfilePhoto = vendorData.profilePhoto;

        // Step 1: Profile photo, Aadhaar or PAN is missing
        if (!hasProfilePhoto || !hasAadhar || !hasPan) {
          setStep(1);
        }
        // Step 2: Aadhaar/PAN/Profile Photo are done, but Police Verification document is missing or not submitted
        else if (!hasPV && currentPvMethod === 'self') {
          setStep(2);
        }
        // If documents submitted (hasPV or pvMethod === admin), but vendor is NOT yet approved by Admin
        else if (vendorData.approvalStatus !== 'approved') {
          if (hasLeftPageRef.current) return;
          hasLeftPageRef.current = true;
          if (vendorData._id || vendorData.id) {
            sessionStorage.setItem('pendingVendorId', (vendorData._id || vendorData.id).toString());
          }
          navigate('/vendor/pending-approval', { replace: true });
          return;
        }
        // Docs approved by admin — training now lives in the dashboard (Training tile), not
        // registration. Proceed straight to subscription/dashboard.
        else {
          if (hasLeftPageRef.current) return;
          hasLeftPageRef.current = true;
          handleSubscriptionComplete();
        }
      }
    } catch (error) {
      console.error('Failed to fetch verification status', error);
      toast.error('Failed to load verification status');
    } finally {
      setLoading(false);
    }
  };

  const socket = useSocket();

  useEffect(() => {
    fetchStatus();
  }, []);

  useEffect(() => {
    if (!socket) return;

    const handleNotification = (notif) => {
      if (notif.type === 'police_verification_approved' || notif.type === 'police_verification_rejected') {
        toast(notif.message, {
          icon: notif.type === 'police_verification_approved' ? '✅' : '❌',
          duration: 6000
        });
        fetchStatus(); // Refresh to move to the next step
      }
    };

    socket.on('notification', handleNotification);
    return () => socket.off('notification', handleNotification);
  }, [socket]);

  const handleFileChange = (e, setter) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      toast.error('File size must be less than 15MB');
      return;
    }

    // photos are shrunk in the browser first; the server then saves them as WebP
    fileToDataUrl(file).then(setter).catch(() => toast.error('Could not read the file'));
  };

  const [fieldErrors, setFieldErrors] = useState({});

  const clearFieldError = (fieldName) => {
    if (fieldErrors[fieldName]) {
      setFieldErrors(prev => {
        const copy = { ...prev };
        delete copy[fieldName];
        return copy;
      });
    }
  };

  const validateStep1 = () => {
    const newErrors = {};

    // Profile Photo Validation
    if (!profilePhoto) {
      newErrors.profilePhoto = 'Upload your profile photo is required';
    }

    // Aadhaar Name Validation
    const trimmedName = (aadharName || '').trim();
    if (!trimmedName) {
      newErrors.aadharName = 'Name as on Aadhaar Card is required';
    } else if (trimmedName.length < 2) {
      newErrors.aadharName = 'Name must be at least 2 characters (letters only)';
    } else if (!/^[a-zA-Z\s]+$/.test(trimmedName)) {
      newErrors.aadharName = 'Aadhaar name can only contain letters and spaces';
    }

    // Aadhaar Number Validation (exactly 12 digits)
    if (!aadharNumber) {
      newErrors.aadharNumber = '12-digit Aadhaar Card Number is required';
    } else if (aadharNumber.length !== 12) {
      newErrors.aadharNumber = `Aadhaar Number must be exactly 12 digits (currently ${aadharNumber.length} digits)`;
    } else if (/^(\d)\1{11}$/.test(aadharNumber)) {
      newErrors.aadharNumber = 'Please enter a valid 12-digit Aadhaar Number';
    }

    // Aadhaar Front Document
    if (!aadharFront) {
      newErrors.aadharFront = 'Aadhaar Front Document is required';
    }

    // Aadhaar Back Document
    if (!aadharBack) {
      newErrors.aadharBack = 'Aadhaar Back Document is required';
    }

    // PAN Card Number Validation (10 alphanumeric: 5 letters, 4 digits, 1 letter)
    const cleanPan = (panNumber || '').trim().toUpperCase();
    const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
    if (!cleanPan) {
      newErrors.panNumber = '10-character PAN Card Number is required';
    } else if (cleanPan.length !== 10 || !panRegex.test(cleanPan)) {
      newErrors.panNumber = 'PAN Number must be 10 characters in format ABCDE1234F';
    }

    // PAN Card Document
    if (!panDoc) {
      newErrors.panDoc = 'PAN Card Document is required';
    }

    // GST Validation if Registered
    if (isGstRegistered) {
      const cleanGst = (gstNumber || '').trim().toUpperCase();
      const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!cleanGst) {
        newErrors.gstNumber = '15-character GSTIN Number is required';
      } else if (cleanGst.length !== 15) {
        newErrors.gstNumber = `GSTIN must be 15 characters (currently ${cleanGst.length} chars)`;
      } else if (!gstRegex.test(cleanGst)) {
        newErrors.gstNumber = 'Invalid GSTIN format (e.g. 22AAAAA0000A1Z5)';
      }

      if (!gstCertificate) {
        newErrors.gstCertificate = 'GST Registration Certificate is required';
      }
    }

    setFieldErrors(newErrors);

    if (Object.keys(newErrors).length > 0) {
      const firstError = Object.values(newErrors)[0];
      toast.error(firstError);
      return false;
    }
    return true;
  };

  const validateStep2 = () => {
    const newErrors = {};
    if (pvMethod === 'self' && !policeDoc) {
      newErrors.policeDoc = 'Police Verification Document is required for Self Verification';
    }
    setFieldErrors(newErrors);

    if (Object.keys(newErrors).length > 0) {
      const firstError = Object.values(newErrors)[0];
      toast.error(firstError);
      return false;
    }
    return true;
  };

  // Submit Step 1: Aadhaar & PAN + PV Method Selection
  const handleSubmitBasicDocs = async (e) => {
    e.preventDefault();

    if (!validateStep1()) return;

    const cleanPan = (panNumber || '').trim().toUpperCase();

    setSubmittingDocs(true);
    try {
      const res = await api.put('/vendors/profile', {
        profilePhoto,
        aadharName: (aadharName || '').trim(),
        aadharNumber,
        aadharDocument: aadharFront,
        aadharBackDocument: aadharBack,
        panNumber: cleanPan,
        panDocument: panDoc,
        // All 4 optional — only sent when the vendor actually chose to upload one here.
        ...(otherDoc1 ? { otherDocument1: otherDoc1 } : {}),
        ...(otherDoc2 ? { otherDocument2: otherDoc2 } : {}),
        ...(otherDoc3 ? { otherDocument3: otherDoc3 } : {}),
        ...(otherDoc4 ? { otherDocument4: otherDoc4 } : {}),
        isGstRegistered,
        ...(isGstRegistered ? { gstin: gstNumber.trim().toUpperCase(), gstCertificate } : {}),
        policeVerificationMethod: pvMethod
      });

      if (res.data.success) {
        toast.success('Basic documents submitted successfully!');
        setFieldErrors({});
        fetchStatus();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit basic documents');
    } finally {
      setSubmittingDocs(false);
    }
  };

  // Submit Step 2: Police Verification Document Upload
  const handleSubmitPVDocument = async (e) => {
    e.preventDefault();

    if (!validateStep2()) return;

    setSubmittingPV(true);
    try {
      if (pvMethod === 'self' && policeDoc) {
        await api.post('/vendors/verification/police', {
          documentUrl: policeDoc
        });
      }

      toast.success('Police verification documents submitted successfully!');
      setFieldErrors({});
      if (vendor?._id || vendor?.id) {
        sessionStorage.setItem('pendingVendorId', (vendor._id || vendor.id).toString());
      }
      navigate('/vendor/pending-approval', { replace: true });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit PV document');
    } finally {
      setSubmittingPV(false);
    }
  };

  const handleSubscriptionComplete = () => {
    // Subscription/Training are no longer a hard gate here — the dashboard itself shows them as
    // locked tiles (StatsCards.jsx) when inactive, so every approved vendor lands on the
    // dashboard regardless of subscription status, same as reopening the app later.
    toast.success('Welcome to Doormeets!');
    navigate('/vendor/dashboard', { replace: true });
  };

  const getGraceTimeRemaining = () => {
    if (!vendor?.policeVerification?.dueDate) return null;
    const diff = new Date(vendor.policeVerification.dueDate) - new Date();
    if (diff <= 0) return 'Expired';

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

    if (days > 0) return `${days} days and ${hours} hours`;
    return `${hours} hour(s)`;
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <LogoLoader />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50/50 py-4 sm:py-12 px-3 sm:px-6 lg:px-8 flex flex-col justify-center relative">
      {/* Close X Button to return to Vendor Login */}
      <button
        onClick={() => {
          localStorage.removeItem('vendorAccessToken');
          localStorage.removeItem('vendorRefreshToken');
          localStorage.removeItem('vendorData');
          navigate('/vendor/login');
        }}
        className="absolute top-3 right-3 sm:top-6 sm:right-6 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white shadow-md border border-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-800 hover:bg-gray-50 transition-all z-50 cursor-pointer text-sm sm:text-base font-bold"
        aria-label="Close to Login"
        title="Back to Vendor Login"
      >
        ✕
      </button>

      <div className="max-w-4xl w-full mx-auto space-y-4 sm:space-y-8">

        {/* Step Indicator Header */}
        {step <= 2 && (
          <div className="mb-4 sm:mb-12 text-center max-w-md mx-auto px-2">
            <div className="flex items-center justify-center">
              <div className={`flex items-center justify-center w-8 h-8 sm:w-10 sm:h-10 rounded-full font-bold text-white text-xs sm:text-base z-10 transition-all ${step >= 1 ? 'bg-[#B33A35] shadow-lg shadow-[#B33A35]/20' : 'bg-gray-300'}`}>1</div>
              <div className={`h-1 w-16 sm:w-24 -ml-2 -mr-2 transition-all ${step >= 2 ? 'bg-[#B33A35]' : 'bg-gray-300'}`}></div>
              <div className={`flex items-center justify-center w-8 h-8 sm:w-10 sm:h-10 rounded-full font-bold text-white text-xs sm:text-base z-10 transition-all ${step >= 2 ? 'bg-[#B33A35] shadow-lg shadow-[#B33A35]/20' : 'bg-gray-300'}`}>2</div>
            </div>
            <div className="grid grid-cols-2 mt-2 sm:mt-3 text-xs font-bold text-gray-500 max-w-[220px] sm:max-w-[280px] mx-auto">
              <span className={`text-center ${step >= 1 ? 'text-[#B33A35]' : ''}`}>Identity Docs</span>
              <span className={`text-center ${step >= 2 ? 'text-[#B33A35]' : ''}`}>Police Verif.</span>
            </div>
          </div>
        )}

        {/* STEP 1: Aadhaar & PAN Upload */}
        {step === 1 && (
          <div className="bg-transparent sm:bg-white sm:rounded-3xl sm:shadow-xl sm:border sm:border-gray-100 p-0 sm:p-8 animate-fade-in max-w-3xl mx-auto">
            <div className="flex items-center justify-center gap-3 mb-6">
              <FiShield className="text-3xl text-[#B33A35]" />
              <h2 className="text-xl sm:text-2xl font-black text-gray-800">Identify Proof Verification</h2>
            </div>

            {vendor?.approvalStatus === 'rejected' && (
              <div className="mb-6 p-4 bg-red-50 border border-red-100 rounded-2xl text-left">
                <div className="flex items-start gap-2 text-red-600 mb-1">
                  <FiAlertCircle className="mt-0.5 shrink-0" />
                  <span className="font-bold text-sm">Application Rejected / Resubmission Required</span>
                </div>
                <p className="text-xs text-red-500 ml-6">
                  {vendor.policeVerification?.rejectionReason || 'Please resubmit valid documents for review.'}
                </p>
              </div>
            )}

            <form onSubmit={handleSubmitBasicDocs} className="space-y-6 text-left">
              {/* Profile Photo Section */}
              <div className="bg-gray-50/50 p-4 sm:p-6 rounded-2xl border border-gray-100 space-y-4">
                <h3 className="font-bold text-sm text-gray-800 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center text-[10px] font-black">1</span>
                  Upload Your Profile Photo <span className="text-red-500">*</span>
                </h3>
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  {profilePhoto ? (
                    <div className="relative w-28 h-28 rounded-full overflow-hidden border-2 border-[#B33A35] shadow-md shrink-0">
                      <img src={profilePhoto} alt="Profile Preview" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setProfilePhoto('')}
                        className="absolute top-1 right-1 p-1 bg-red-600 text-white rounded-full hover:bg-red-700 transition text-xs"
                        title="Remove Photo"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div className={`relative border-2 border-dashed rounded-full w-28 h-28 flex flex-col items-center justify-center p-2 text-center cursor-pointer hover:bg-gray-50 transition shrink-0 ${
                      fieldErrors.profilePhoto ? 'border-red-400 bg-red-50/20' : 'border-gray-300 bg-white'
                    }`}>
                      <FiUploadCloud className="text-2xl text-gray-400 mb-1" />
                      <span className="text-[11px] text-gray-600 font-bold leading-tight">Upload Photo</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          handleFileChange(e, (res) => {
                            setProfilePhoto(res);
                            clearFieldError('profilePhoto');
                          });
                        }}
                        className="absolute inset-0 opacity-0 cursor-pointer"
                      />
                    </div>
                  )}
                  <div className="text-xs text-gray-500 space-y-1 text-center sm:text-left">
                    <p className="font-semibold text-gray-700">Clear face photo recommended</p>
                    <p>Upload a clear, front-facing portrait photo of yourself for verification and customer trust. (Max 5MB)</p>
                    {fieldErrors.profilePhoto && (
                      <p className="text-red-500 text-xs font-semibold flex items-center gap-1 justify-center sm:justify-start mt-1">
                        <FiAlertCircle className="w-3.5 h-3.5 shrink-0" /> {fieldErrors.profilePhoto}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Aadhaar Section */}
              <div className="bg-gray-50/50 p-4 sm:p-6 rounded-2xl border border-gray-100 space-y-4">
                <h3 className="font-bold text-sm text-gray-800 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center text-[10px] font-black">2</span>
                  Aadhaar Card Details
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                      Name as on Aadhaar Card <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={aadharName}
                      onChange={(e) => {
                        // Allow only letters and single space between words (no leading space, no double space)
                        const formatted = e.target.value
                          .replace(/[^a-zA-Z\s]/g, '')
                          .replace(/^\s+/g, '')
                          .replace(/\s{2,}/g, ' ');
                        setAadharName(formatted);
                        clearFieldError('aadharName');
                      }}
                      onBlur={() => {
                        // Capitalize each word nicely on blur
                        if (aadharName) {
                          const titleCase = aadharName
                            .trim()
                            .replace(/\s+/g, ' ')
                            .toLowerCase()
                            .split(' ')
                            .map(word => word.charAt(0).toUpperCase() + word.slice(1))
                            .join(' ');
                          setAadharName(titleCase);
                        }
                      }}
                      placeholder="e.g. John Doe (Letters only)"
                      className={`w-full px-4 py-3 text-sm border rounded-xl focus:outline-none focus:ring-2 transition-all bg-white ${
                        fieldErrors.aadharName ? 'border-red-400 bg-red-50/20 focus:ring-red-500/20 focus:border-red-500' : 'border-gray-200 focus:ring-[#B33A35]/20 focus:border-[#B33A35]'
                      }`}
                    />
                    {fieldErrors.aadharName && (
                      <p className="text-red-500 text-xs mt-1 font-semibold flex items-center gap-1">
                        <FiAlertCircle className="w-3.5 h-3.5 shrink-0" /> {fieldErrors.aadharName}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                      Aadhaar Card Number <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="tel"
                      maxLength={12}
                      value={aadharNumber}
                      onChange={(e) => {
                        setAadharNumber(e.target.value.replace(/\D/g, '').slice(0, 12));
                        clearFieldError('aadharNumber');
                      }}
                      placeholder="12-digit Aadhaar Number"
                      className={`w-full px-4 py-3 text-sm border rounded-xl focus:outline-none focus:ring-2 transition-all bg-white ${
                        fieldErrors.aadharNumber ? 'border-red-400 bg-red-50/20 focus:ring-red-500/20 focus:border-red-500' : 'border-gray-200 focus:ring-[#B33A35]/20 focus:border-[#B33A35]'
                      }`}
                    />
                    {fieldErrors.aadharNumber && (
                      <p className="text-red-500 text-xs mt-1 font-semibold flex items-center gap-1">
                        <FiAlertCircle className="w-3.5 h-3.5 shrink-0" /> {fieldErrors.aadharNumber}
                      </p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                      Aadhaar Front (Photo or PDF) <span className="text-red-500">*</span>
                    </label>
                    {aadharFront ? (
                      <div className="relative rounded-xl overflow-hidden border border-gray-200 aspect-[4/3] bg-gray-50 flex items-center justify-center">
                        {isPdfDocument(aadharFront) ? (
                          <div className="flex flex-col items-center justify-center p-4 text-center">
                            <span className="text-4xl mb-2">📄</span>
                            <span className="text-xs font-bold text-gray-700 max-w-[180px] truncate">Aadhaar_Front.pdf</span>
                            <span className="text-[10px] text-gray-400 mt-1">PDF Document</span>
                          </div>
                        ) : (
                          <img src={aadharFront} alt="Aadhaar Front" className="w-full h-full object-cover" />
                        )}
                        <button type="button" onClick={() => setAadharFront('')} className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-full hover:bg-red-700 transition">✕</button>
                      </div>
                    ) : (
                      <div className={`relative border-2 border-dashed rounded-xl hover:bg-gray-50 transition aspect-[4/3] flex flex-col items-center justify-center p-4 text-center cursor-pointer ${
                        fieldErrors.aadharFront ? 'border-red-400 bg-red-50/20' : 'border-gray-200'
                      }`}>
                        <FiUploadCloud className="text-3xl text-gray-400 mb-2" />
                        <span className="text-xs text-gray-600 font-bold">Upload Aadhaar Front</span>
                        <span className="text-[10px] text-gray-400 mt-0.5">Photo or PDF (Max 5MB)</span>
                        <input type="file" accept="image/*,.pdf,application/pdf" onChange={(e) => { handleFileChange(e, (res) => { setAadharFront(res); clearFieldError('aadharFront'); }); }} className="absolute inset-0 opacity-0 cursor-pointer" />
                      </div>
                    )}
                    {fieldErrors.aadharFront && (
                      <p className="text-red-500 text-xs mt-1 font-semibold flex items-center gap-1">
                        <FiAlertCircle className="w-3.5 h-3.5 shrink-0" /> {fieldErrors.aadharFront}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                      Aadhaar Back (Photo or PDF) <span className="text-red-500">*</span>
                    </label>
                    {aadharBack ? (
                      <div className="relative rounded-xl overflow-hidden border border-gray-200 aspect-[4/3] bg-gray-50 flex items-center justify-center">
                        {isPdfDocument(aadharBack) ? (
                          <div className="flex flex-col items-center justify-center p-4 text-center">
                            <span className="text-4xl mb-2">📄</span>
                            <span className="text-xs font-bold text-gray-700 max-w-[180px] truncate">Aadhaar_Back.pdf</span>
                            <span className="text-[10px] text-gray-400 mt-1">PDF Document</span>
                          </div>
                        ) : (
                          <img src={aadharBack} alt="Aadhaar Back" className="w-full h-full object-cover" />
                        )}
                        <button type="button" onClick={() => setAadharBack('')} className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-full hover:bg-red-700 transition">✕</button>
                      </div>
                    ) : (
                      <div className={`relative border-2 border-dashed rounded-xl hover:bg-gray-50 transition aspect-[4/3] flex flex-col items-center justify-center p-4 text-center cursor-pointer ${
                        fieldErrors.aadharBack ? 'border-red-400 bg-red-50/20' : 'border-gray-200'
                      }`}>
                        <FiUploadCloud className="text-3xl text-gray-400 mb-2" />
                        <span className="text-xs text-gray-600 font-bold">Upload Aadhaar Back</span>
                        <span className="text-[10px] text-gray-400 mt-0.5">Photo or PDF (Max 5MB)</span>
                        <input type="file" accept="image/*,.pdf,application/pdf" onChange={(e) => { handleFileChange(e, (res) => { setAadharBack(res); clearFieldError('aadharBack'); }); }} className="absolute inset-0 opacity-0 cursor-pointer" />
                      </div>
                    )}
                    {fieldErrors.aadharBack && (
                      <p className="text-red-500 text-xs mt-1 font-semibold flex items-center gap-1">
                        <FiAlertCircle className="w-3.5 h-3.5 shrink-0" /> {fieldErrors.aadharBack}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* PAN Section */}
              <div className="bg-gray-50/50 p-4 sm:p-6 rounded-2xl border border-gray-100 space-y-4">
                <h3 className="font-bold text-sm text-gray-800 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center text-[10px] font-black">2</span>
                  PAN Card Details
                </h3>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                    PAN Card Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={panNumber}
                    onChange={(e) => {
                      setPanNumber(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10));
                      clearFieldError('panNumber');
                    }}
                    placeholder="10-character PAN Number (e.g. ABCDE1234F)"
                    className={`w-full px-4 py-3 text-sm border rounded-xl focus:outline-none focus:ring-2 transition-all bg-white uppercase ${
                      fieldErrors.panNumber ? 'border-red-400 bg-red-50/20 focus:ring-red-500/20 focus:border-red-500' : 'border-gray-200 focus:ring-[#B33A35]/20 focus:border-[#B33A35]'
                    }`}
                  />
                  {fieldErrors.panNumber && (
                    <p className="text-red-500 text-xs mt-1 font-semibold flex items-center gap-1">
                      <FiAlertCircle className="w-3.5 h-3.5 shrink-0" /> {fieldErrors.panNumber}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1.5">
                    PAN Card Document (Photo or PDF) <span className="text-red-500">*</span>
                  </label>
                  {panDoc ? (
                    <div className="relative rounded-xl overflow-hidden border border-gray-200 max-w-sm aspect-[16/9] bg-gray-50 flex items-center justify-center">
                      {isPdfDocument(panDoc) ? (
                        <div className="flex flex-col items-center justify-center p-4 text-center">
                          <span className="text-4xl mb-2">📄</span>
                          <span className="text-xs font-bold text-gray-700 max-w-[200px] truncate">PAN_Document.pdf</span>
                          <span className="text-[10px] text-gray-400 mt-1">PDF Document</span>
                        </div>
                      ) : (
                        <img src={panDoc} alt="PAN Card" className="w-full h-full object-cover" />
                      )}
                      <button type="button" onClick={() => setPanDoc('')} className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-full hover:bg-red-700 transition">✕</button>
                    </div>
                  ) : (
                    <div className={`relative border-2 border-dashed rounded-xl hover:bg-gray-50 transition max-w-sm aspect-[16/9] flex flex-col items-center justify-center p-4 text-center cursor-pointer ${
                      fieldErrors.panDoc ? 'border-red-400 bg-red-50/20' : 'border-gray-200'
                    }`}>
                      <FiUploadCloud className="text-3xl text-gray-400 mb-2" />
                      <span className="text-xs text-gray-600 font-bold">Upload PAN Document</span>
                      <span className="text-[10px] text-gray-400 mt-0.5">Photo or PDF (Max 5MB)</span>
                      <input type="file" accept="image/*,.pdf,application/pdf" onChange={(e) => { handleFileChange(e, (res) => { setPanDoc(res); clearFieldError('panDoc'); }); }} className="absolute inset-0 opacity-0 cursor-pointer" />
                    </div>
                  )}
                  {fieldErrors.panDoc && (
                    <p className="text-red-500 text-xs mt-1 font-semibold flex items-center gap-1">
                      <FiAlertCircle className="w-3.5 h-3.5 shrink-0" /> {fieldErrors.panDoc}
                    </p>
                  )}
                </div>
              </div>

              {/* Other Documents — fully optional, skippable here and fillable later from
                  Edit Profile if left blank. Generic slots (no fixed document type), same
                  base64-upload pattern as Aadhaar/PAN above. */}
              <div className="bg-gray-50/50 p-4 sm:p-6 rounded-2xl border border-gray-100 space-y-4">
                <h3 className="font-bold text-sm text-gray-800 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center text-[10px] font-black">3</span>
                  Other Documents <span className="text-gray-400 font-medium normal-case">(Optional)</span>
                </h3>
                <p className="text-xs text-gray-500 -mt-2">
                  Upload any additional documents now, or skip and add them later from your Profile.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { value: otherDoc1, setter: setOtherDoc1, label: 'Other Document 1' },
                    { value: otherDoc2, setter: setOtherDoc2, label: 'Other Document 2' },
                    { value: otherDoc3, setter: setOtherDoc3, label: 'Other Document 3' },
                    { value: otherDoc4, setter: setOtherDoc4, label: 'Other Document 4' }
                  ].map(({ value, setter, label }) => (
                    <div key={label}>
                      <label className="block text-[10px] font-semibold text-gray-600 mb-1.5">{label}</label>
                      {value ? (
                        <div className="relative rounded-xl overflow-hidden border border-gray-200 aspect-square bg-gray-50 flex items-center justify-center">
                          {isPdfDocument(value) ? (
                            <div className="flex flex-col items-center justify-center p-2 text-center">
                              <span className="text-2xl mb-1">📄</span>
                              <span className="text-[10px] font-bold text-gray-700 truncate max-w-[80px]">PDF Document</span>
                            </div>
                          ) : (
                            <img src={value} alt={label} className="w-full h-full object-cover" />
                          )}
                          <button type="button" onClick={() => setter('')} className="absolute top-1.5 right-1.5 p-1 bg-red-600 text-white rounded-full hover:bg-red-700 transition text-[10px] leading-none">✕</button>
                        </div>
                      ) : (
                        <div className="relative border-2 border-dashed border-gray-200 rounded-xl hover:bg-gray-50 transition aspect-square flex flex-col items-center justify-center p-2 text-center cursor-pointer">
                          <FiUploadCloud className="text-xl text-gray-400 mb-1" />
                          <span className="text-[9px] text-gray-500 font-bold">Upload</span>
                          <span className="text-[8px] text-gray-400">Photo / PDF</span>
                          <input type="file" accept="image/*,.pdf,application/pdf" onChange={(e) => handleFileChange(e, setter)} className="absolute inset-0 opacity-0 cursor-pointer" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* GST Registration — optional checkbox; only when checked does the certificate
                  upload appear/become required. Determines the vendor's tax bracket (admin can
                  set a different GST % for registered/unregistered/composite vendors). */}
              <div className="bg-gray-50/50 p-4 sm:p-6 rounded-2xl border border-gray-100 space-y-4">
                <h3 className="font-bold text-sm text-gray-800 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center text-[10px] font-black">4</span>
                  GST Registration <span className="text-gray-400 font-medium normal-case">(Optional)</span>
                </h3>
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isGstRegistered}
                    onChange={(e) => setIsGstRegistered(e.target.checked)}
                    className="w-4 h-4 rounded border-gray-300 text-[#B33A35] focus:ring-[#B33A35]"
                  />
                  <span className="text-xs font-semibold text-gray-700">I am GST Registered</span>
                </label>
                {isGstRegistered && (
                  <div className="space-y-3 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1.5">GST Number <span className="text-red-500">*</span></label>
                      <input
                        type="text"
                        maxLength={15}
                        value={gstNumber}
                        onChange={(e) => {
                          setGstNumber(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15));
                          clearFieldError('gstNumber');
                        }}
                        placeholder="15-character GSTIN (e.g. 22AAAAA0000A1Z5)"
                        className={`w-full px-4 py-3 text-sm border rounded-xl focus:outline-none focus:ring-2 transition-all bg-white uppercase ${
                          fieldErrors.gstNumber ? 'border-red-400 bg-red-50/20 focus:ring-red-500/20 focus:border-red-500' : 'border-gray-200 focus:ring-[#B33A35]/20 focus:border-[#B33A35]'
                        }`}
                      />
                      {fieldErrors.gstNumber && (
                        <p className="text-red-500 text-xs mt-1 font-semibold flex items-center gap-1">
                          <FiAlertCircle className="w-3.5 h-3.5 shrink-0" /> {fieldErrors.gstNumber}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1.5">GST Registration Certificate (Photo or PDF) <span className="text-red-500">*</span></label>
                      {gstCertificate ? (
                        <div className="relative rounded-xl overflow-hidden border border-gray-200 max-w-sm aspect-[16/9] bg-gray-50 flex items-center justify-center">
                          {isPdfDocument(gstCertificate) ? (
                            <div className="flex flex-col items-center justify-center p-4 text-center">
                              <span className="text-4xl mb-2">📄</span>
                              <span className="text-xs font-bold text-gray-700 max-w-[200px] truncate">GST_Certificate.pdf</span>
                              <span className="text-[10px] text-gray-400 mt-1">PDF Document</span>
                            </div>
                          ) : (
                            <img src={gstCertificate} alt="GST Certificate" className="w-full h-full object-cover" />
                          )}
                          <button type="button" onClick={() => setGstCertificate('')} className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-full hover:bg-red-700 transition">✕</button>
                        </div>
                      ) : (
                        <div className={`relative border-2 border-dashed rounded-xl hover:bg-gray-50 transition max-w-sm aspect-[16/9] flex flex-col items-center justify-center p-4 text-center cursor-pointer ${
                          fieldErrors.gstCertificate ? 'border-red-400 bg-red-50/20' : 'border-gray-200'
                        }`}>
                          <FiUploadCloud className="text-3xl text-gray-400 mb-2" />
                          <span className="text-xs text-gray-600 font-bold">Upload GST Certificate</span>
                          <span className="text-[10px] text-gray-400 mt-0.5">Photo or PDF (Max 5MB)</span>
                          <input type="file" accept="image/*,.pdf,application/pdf" onChange={(e) => { handleFileChange(e, (res) => { setGstCertificate(res); clearFieldError('gstCertificate'); }); }} className="absolute inset-0 opacity-0 cursor-pointer" />
                        </div>
                      )}
                      {fieldErrors.gstCertificate && (
                        <p className="text-red-500 text-xs mt-1 font-semibold flex items-center gap-1">
                          <FiAlertCircle className="w-3.5 h-3.5 shrink-0" /> {fieldErrors.gstCertificate}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Police Verification Option Selection */}
              <div className="bg-gray-50/50 p-4 sm:p-6 rounded-2xl border border-gray-100 space-y-4">
                <h3 className="font-bold text-sm text-gray-800 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#B33A35]/10 text-[#B33A35] flex items-center justify-center text-[10px] font-black">5</span>
                  Police Verification Preferences
                </h3>
                <p className="text-xs text-gray-500 mb-4">
                  Select how you would like your mandatory police verification to be conducted:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className={`flex flex-col p-4 border rounded-2xl cursor-pointer transition ${pvMethod === 'self' ? 'border-[#B33A35] bg-[#B33A35]/5' : 'border-gray-200 hover:bg-gray-50'}`}>
                    <div className="flex items-center gap-2 mb-2">
                      <input
                        type="radio"
                        name="pvMethod"
                        value="self"
                        checked={pvMethod === 'self'}
                        onChange={() => setPvMethod('self')}
                        className="text-[#B33A35] focus:ring-[#B33A35]"
                      />
                      <span className="font-bold text-xs text-gray-800">Self Verification</span>
                    </div>
                    <span className="text-[10px] text-gray-500 leading-normal">
                      I will upload my police verification certificate myself.
                    </span>
                  </label>

                  <label className={`flex flex-col p-4 border rounded-2xl cursor-pointer transition ${pvMethod === 'admin' ? 'border-[#B33A35] bg-[#B33A35]/5' : 'border-gray-200 hover:bg-gray-50'}`}>
                    <div className="flex items-center gap-2 mb-2">
                      <input
                        type="radio"
                        name="pvMethod"
                        value="admin"
                        checked={pvMethod === 'admin'}
                        onChange={() => setPvMethod('admin')}
                        className="text-[#B33A35] focus:ring-[#B33A35]"
                      />
                      <span className="font-bold text-xs text-gray-800">Doormeets Admin Verification</span>
                    </div>
                    <span className="text-[10px] text-gray-500 leading-normal">
                      I request the Doormeets Admin to process my verification.
                    </span>
                  </label>
                </div>

                <div className="p-3 bg-amber-50 rounded-xl border border-amber-100 text-[10px] text-amber-700 leading-normal font-semibold">
                  ⚠️ Note: Selecting either option grants you a temporary grace period of {graceDays} days to complete/submit your police clearance. If not completed within this time, your application will be automatically rejected.
                </div>
              </div>

              <button
                type="submit"
                disabled={submittingDocs}
                className="w-full py-2.5 sm:py-3.5 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 text-white rounded-xl sm:rounded-2xl font-bold transition flex items-center justify-center gap-2 shadow-md shadow-[#B33A35]/20 text-xs sm:text-base mt-4 sm:mt-6 cursor-pointer active:scale-95"
              >
                {submittingDocs ? (
                  <span className="w-4 h-4 sm:w-5 sm:h-5 border-2 border-white/35 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <span>Submit Documents</span>
                    <FiArrowRight className="w-4 h-4 sm:w-5 sm:h-5" />
                  </>
                )}
              </button>
            </form>
          </div>
        )}

        {/* STEP 2: Police Verification Document Upload */}
        {step === 2 && (
          <div className="bg-transparent sm:bg-white sm:rounded-3xl sm:shadow-xl sm:border sm:border-gray-100 p-0 sm:p-8 animate-fade-in max-w-2xl mx-auto text-left">
            <div className="flex items-center gap-3 mb-6 justify-center">
              <FiShield className="text-3xl text-[#B33A35]" />
              <h2 className="text-xl sm:text-2xl font-black text-gray-800">Police Verification</h2>
            </div>

            <div className="bg-gray-50 p-6 rounded-2xl border border-gray-100 mb-6 space-y-3">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-gray-500 flex items-center gap-1.5"><FiFileText /> Chosen Method:</span>
                <span className="text-[#B33A35] uppercase tracking-wider font-extrabold">{pvMethod === 'self' ? 'Self Upload' : 'Admin Process'}</span>
              </div>
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-gray-500 flex items-center gap-1.5"><FiCalendar /> Deadline:</span>
                <span className="text-gray-800 font-bold">
                  {vendor?.policeVerification?.dueDate ? new Date(vendor.policeVerification.dueDate).toLocaleDateString() : 'N/A'}
                </span>
              </div>
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-gray-500 flex items-center gap-1.5"><FiClock /> Time Remaining:</span>
                <span className="text-rose-600 font-black animate-pulse">{getGraceTimeRemaining()}</span>
              </div>
            </div>

            {vendor?.policeVerification?.status === 'rejected' && (
              <div className="mb-6 p-4 bg-red-50 border border-red-100 rounded-2xl text-left">
                <div className="flex items-start gap-2 text-red-600 mb-1">
                  <FiAlertCircle className="mt-0.5 shrink-0" />
                  <span className="font-bold text-sm">Certificate Rejected by Admin</span>
                </div>
                <p className="text-xs text-red-500 ml-6">
                  {vendor.policeVerification.rejectionReason || 'Please upload a valid, clear police clearance certificate.'}
                </p>
              </div>
            )}

            <form onSubmit={handleSubmitPVDocument} className="space-y-6">
              {pvMethod === 'admin' ? (
                <div className="bg-[#B33A35]/5 border border-[#B33A35]/10 p-6 rounded-2xl text-center space-y-3">
                  <FiShield className="mx-auto text-4xl text-[#B33A35] animate-pulse" />
                  <h3 className="font-bold text-sm text-gray-800">Admin Processing Active</h3>
                  <p className="text-xs text-gray-550 max-w-sm mx-auto leading-relaxed">
                    Your police verification is being processed by the Doormeets Admin team. You'll be notified once your account is approved.
                  </p>
                </div>
              ) : (
                <div className="bg-gray-50/50 p-6 rounded-2xl border border-gray-100 space-y-4">
                  <h3 className="font-bold text-xs text-gray-700">Upload Police Clearance Certificate <span className="text-red-500">*</span></h3>
                  {policeDoc ? (
                    <div className="relative rounded-xl overflow-hidden border border-gray-200 aspect-[16/9] bg-gray-50 flex items-center justify-center">
                      {policeDoc.includes('pdf') || policeDoc.startsWith('data:application/pdf') ? (
                        <div className="flex flex-col items-center justify-center p-6 text-gray-500">
                          <span className="text-4xl mb-2">📄</span>
                          <span className="text-xs font-bold">Police_Verification_Document.pdf</span>
                        </div>
                      ) : (
                        <img src={policeDoc} alt="Police Doc" className="w-full h-full object-contain" />
                      )}
                      <button type="button" onClick={() => setPoliceDoc('')} className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-full hover:bg-red-700 transition">✕</button>
                    </div>
                  ) : (
                    <div className={`relative border-2 border-dashed rounded-xl hover:bg-gray-50 transition aspect-[16/9] flex flex-col items-center justify-center p-4 text-center cursor-pointer ${
                      fieldErrors.policeDoc ? 'border-red-400 bg-red-50/20' : 'border-gray-200'
                    }`}>
                      <FiUploadCloud className="text-3xl text-gray-400 mb-2" />
                      <span className="text-xs text-gray-600 font-bold">Upload PV Certificate</span>
                      <input type="file" accept="image/*,.pdf" onChange={(e) => { handleFileChange(e, (res) => { setPoliceDoc(res); clearFieldError('policeDoc'); }); }} className="absolute inset-0 opacity-0 cursor-pointer" />
                    </div>
                  )}
                  {fieldErrors.policeDoc && (
                    <p className="text-red-500 text-xs mt-1 font-semibold flex items-center gap-1">
                      <FiAlertCircle className="w-3.5 h-3.5 shrink-0" /> {fieldErrors.policeDoc}
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row justify-between items-stretch gap-2 sm:gap-3 mt-4 sm:mt-8">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-4 py-2.5 sm:py-3.5 border border-gray-200 text-gray-600 rounded-xl sm:rounded-2xl font-semibold sm:font-bold hover:bg-gray-50 transition flex items-center justify-center gap-1.5 text-xs sm:text-sm cursor-pointer"
                >
                  <FiArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submittingPV}
                  className="w-full sm:w-auto py-2.5 sm:py-3.5 px-6 sm:px-8 bg-[#B33A35] hover:bg-[#9E2E2A] disabled:opacity-50 text-white rounded-xl sm:rounded-2xl font-semibold sm:font-bold transition flex items-center justify-center gap-2 shadow-md shadow-[#B33A35]/20 text-xs sm:text-sm cursor-pointer active:scale-95"
                >
                  {submittingPV ? (
                    <span className="w-4 h-4 sm:w-5 sm:h-5 border-2 border-white/35 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      <span>{pvMethod === 'admin' ? 'Proceed' : 'Submit Certificate & Proceed'}</span>
                      <FiArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}


      </div>
    </div>
  );
};

export default VerificationPage;

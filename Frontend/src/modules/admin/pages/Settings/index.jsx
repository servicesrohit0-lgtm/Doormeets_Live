import React, { useState, useEffect } from 'react';
import useAdminRole from '../../hooks/useAdminRole';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { FiSettings, FiGrid, FiSave, FiUser, FiMail, FiTrash2, FiPlus, FiUsers, FiShield, FiFileText, FiMapPin, FiPhone, FiHeadphones, FiMessageCircle, FiEdit, FiLock, FiUnlock, FiX, FiVideo, FiUploadCloud, FiAward, FiEye, FiEyeOff, FiTwitter, FiInstagram, FiYoutube, FiLinkedin, FiLayers, FiClock } from 'react-icons/fi';
import { getSettings, updateSettings, updateAdminProfile, getAdminProfile } from '../../services/settingsService';
import { zoneService } from '../../../../services/catalogService';
import { supportService } from '../../services/supportService';
import CityManagement from '../Cities';
import ImageUploader from '../../components/ImageUploader';
import CreateUserTicketModal from '../../components/support/CreateUserTicketModal';
import DeletedAccountsDashboard from '../DeletedAccounts';
import CreditPackages from './CreditPackages';
import { toast } from 'react-hot-toast';
import { FaRupeeSign } from 'react-icons/fa';

const AdminSettings = () => {
  // Roles & Permissions: buttons follow this page's rights
  const { can: canDo } = useAdminRole();
  const maySettings = canDo('settings', 'configure');

  const navigate = useNavigate();
  const [financialSettings, setFinancialSettings] = useState({
    visitedCharges: 0,
    serviceGstPercentage: 18,
    vendorCgstPercentage: 2.5,
    vendorSgstPercentage: 2.5,
    // Total GST % actually charged to a vendor's own payout, by registration type — split 50/50
    // into CGST+SGST at computation time (commissionService.getVendorTaxPercents). Replaces the
    // single vendorCgstPercentage/vendorSgstPercentage pair above for real tax calculation now
    // that the rate depends on which vendor (registered/unregistered/composite), not which
    // service they perform.
    vendorTaxRatesByType: { unregistered: 5, registered: 5, composite: 5 },
    partsGstPercentage: 0,
    servicePayoutPercentage: 90,
    partsPayoutPercentage: 100,
    vendorCashLimit: 10000,
    cancellationPenalty: 49,
    tdsPercentage: 1,
    maxSearchTime: 5,
    waveDuration: 60,
    searchRadius: 10,
    isOnlinePaymentEnabled: true,
    mcqTimeLimitMinutes: 30,
    loginReminderEnabled: true,
    loginReminderIntervalSeconds: 30,
    loyaltyPointsEarningRate: 1,
    loyaltyPointsRedemptionRate: 1,
    vendorBusyBufferHours: 1,
    vendorStaleJobHours: 4,
    rescheduleResponseTimeoutMinutes: 10,
    bookingReminderMinutes: 60,
    isInstantBookingEnabled: true,
    instantBookingMarkup: 99,
    instantBookingWindowHours: 4,
    showArrivalTime: true,
    slotsStartTime: '09:00 AM',
    slotsEndTime: '09:00 PM',
    slotIntervalGap: 30,
    codAdvancePercentage: 0,
    storageProvider: 'local',
    reviewerKudwaZoneEnabled: false,
    numberMaskingEnabled: false,
    numberMaskingProviderConfigured: false,
    numberMaskingIvrNumber: '',
    numberMaskingIvrId: '1479'
  });

  // Billing Configuration State
  const [billingSettings, setBillingSettings] = useState({
    companyName: 'TodayMyDream',
    companyGSTIN: '',
    companyPAN: '',
    companyAddress: '',
    companyCity: '',
    companyState: '',
    companyPincode: '',
    companyPhone: '',
    companyEmail: '',
    companyCIN: '',
    companyWebsite: '',
    invoicePrefix: 'INV',
    partnerInvoicePrefix: 'PIM',
    sacCode: '998599',
    platformSacCode: '999799',
    invoiceTitle: 'Convenience and Platform Fee',
    partnerInvoiceTitle: 'Service Charges',
    companyLogo: ''
  });
  const [billingLoading, setBillingLoading] = useState(false);
  const [slotZones, setSlotZones] = useState([]);
  const [zoneSlotBookingDays, setZoneSlotBookingDays] = useState([]);
  const [zoneSlotSaving, setZoneSlotSaving] = useState(false);

  // Support Settings State
  const [supportSettings, setSupportSettings] = useState({
    supportEmail: '',
    supportPhone: '',
    supportWhatsapp: '',
    privacyPolicy: '',
    termsAndConditions: '',
    twitterUrl: '',
    instagramUrl: '',
    youtubeUrl: '',
    linkedinUrl: ''
  });
  const [supportLoading, setSupportLoading] = useState(false);
  const [privacyLoading, setPrivacyLoading] = useState(false);

  // About Page Settings State
  const [aboutSettings, setAboutSettings] = useState({
    title: 'Welcome to Doormeets',
    subtitle: 'Your trusted partner for premium home and personal care services.',
    happyCustomers: '10K+',
    servicePartners: '500+',
    appRating: '4.8',
    mission: 'Doormeets is dedicated to revolutionizing how you experience home services. We connect you with top-tier professionals to deliver safe, reliable, and high-quality services right at your doorstep. We believe in making life simpler, one service at a time.',
    logoUrl: '',
    features: [
      { title: 'Expert Providers', description: 'Verified professionals for all your needs', iconName: 'FiUsers' },
      { title: 'Safe & Secure', description: 'Your safety is our top priority', iconName: 'FiShield' },
      { title: 'On-Time Service', description: 'Punctual delivery at your convenience', iconName: 'FiClock' },
      { title: 'Quality Assured', description: 'Service with 100% satisfaction guarantee', iconName: 'FiAward' }
    ],
    steps: [
      { title: 'Book Details', desc: 'Select service & schedule time', iconName: 'FiSmartphone' },
      { title: 'Get Matched', desc: 'We assign a top-rated pro', iconName: 'FiUsers' },
      { title: 'Relax', desc: 'Enjoy high-quality service', iconName: 'FiSmile' }
    ]
  });
  const [aboutLoading, setAboutLoading] = useState(false);

  // Cancellation Policy settings state
  const [cancellationSettings, setCancellationSettings] = useState({
    freeCancellationTitle: 'Free Cancellation',
    freeCancellationDesc: 'Until professional is assigned',
    lateFeeTitle: 'Late Fee',
    lateFeeDesc: 'If cancelled after assignment',
    stage1Title: 'Before Journey Start',
    stage1Desc: 'Any time before professional starts travel',
    stage1RefundText: 'Full Refund • No Fee',
    stage2Title: 'Journey Started',
    stage2Desc: 'When professional is on the way',
    stage2RefundText: '₹{penalty} Cancellation Penalty Applies',
    stage3Title: 'Professional Arrived',
    stage3Desc: 'When professional reaches your location',
    stage3RefundText: '₹{visitingCharges} Visiting Charges Apply',
    whyChargeTitle: 'Why do we charge a fee?',
    whyChargeSubtitle: 'To support our professionals time & effort',
    whyChargeDetails: 'Our service partners reserve their time exclusively for your booking and may travel significant distances. The cancellation fee compensates them for their lost time and travel expenses if a confirmed booking is cancelled last minute.',
    rescheduleTitle: 'Need to change plans?',
    rescheduleDesc: 'Instead of cancelling, you can reschedule your booking for free up to 2 hours before the service time.',
    rescheduleButtonLabel: 'Go Back to Booking',
    checkoutNoteTitle: 'Note',
    checkoutNoteDesc: 'This is a base booking cost. Additional service cost is decided by the partner after service bill preparation.',
    showCheckoutPolicy: false,
    checkoutPolicyTitle: 'Cancellation policy',
    checkoutPolicyText: '',
    checkoutPolicyShowLink: true
  });
  const [cancellationLoading, setCancellationLoading] = useState(false);

  // User tickets support settings state
  const [userTickets, setUserTickets] = useState([]);
  const [selectedUserTicket, setSelectedUserTicket] = useState(null);
  const [userTicketReply, setUserTicketReply] = useState('');
  const [userTicketsLoading, setUserTicketsLoading] = useState(false);
  const [userTicketsFilter, setUserTicketsFilter] = useState('all');
  const [userTicketSending, setUserTicketSending] = useState(false);
  const [showCreateTicket, setShowCreateTicket] = useState(false);

  const [profile, setProfile] = useState(() => {
    try {
      const stored = sessionStorage.getItem('adminData') || localStorage.getItem('adminData');
      if (stored) {
        const parsed = JSON.parse(stored);
        return {
          name: parsed.name || '',
          email: parsed.email || '',
          role: parsed.role || 'super_admin',
          assignedCity: parsed.cityName || parsed.cityId?.name || '',
          currentPassword: '',
          newPassword: '',
          confirmPassword: ''
        };
      }
    } catch (e) {}
    return {
      name: '',
      email: '',
      role: 'super_admin',
      assignedCity: '',
      currentPassword: '',
      newPassword: '',
      confirmPassword: ''
    };
  });

  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [activeView, setActiveView] = useState('main'); // 'main', 'profile', 'financial', 'system'
  const [activeLevelTab, setActiveLevelTab] = useState('L3');

  // Level configuration settings state
  const [levelConfigSettings, setLevelConfigSettings] = useState({
    L3: {
      badge: 'Bronze Partner',
      badgeImage: '',
      name: 'Level 3 (Beginner)',
      color: '#D97706',
      desc: 'You are currently on Level 3. Complete more jobs and maintain high ratings to upgrade your level.',
      customSteps: [
        'Complete at least 15 customer bookings',
        'Maintain minimum 4.2 customer rating',
        'Achieve 85%+ booking completion rate'
      ],
      targetJobs: 15,
      targetRating: 4.2,
      targetCompletionRate: 85
    },
    L2: {
      badge: 'Silver Partner',
      badgeImage: '',
      name: 'Level 2 (Professional)',
      color: '#0D9488',
      desc: 'Great job! You are a Level 2 partner. Keep providing excellent service to climb to the top Level 1.',
      customSteps: [
        'Complete at least 50 customer bookings',
        'Maintain minimum 4.7 customer rating',
        'Achieve 92%+ booking completion rate'
      ],
      targetJobs: 50,
      targetRating: 4.7,
      targetCompletionRate: 92
    },
    L1: {
      badge: 'Gold Elite Partner',
      badgeImage: '',
      name: 'Level 1 (Expert)',
      color: '#EAB308',
      desc: 'Congratulations! You are a Level 1 Elite partner. You receive the highest preference in matching and premium job bookings.',
      customSteps: [
        'Complete at least 10 bookings every month',
        'Maintain 4.7+ customer rating',
        'Zero safety violations or major complaints'
      ],
      targetJobs: 10,
      targetRating: 4.7,
      maintenanceDesc: 'Complete at least 10 bookings every month',
      violationDesc: 'Zero safety violations or major complaints'
    }
  });
  const [levelsLoading, setLevelsLoading] = useState(false);

  const isSuperAdmin = profile.role === 'super_admin' || profile.role === 'SUPER_ADMIN' || profile.role?.toLowerCase() === 'superadmin';

  useEffect(() => {
    zoneService.getAll()
      .then((res) => setSlotZones(Array.isArray(res?.zones) ? res.zones : []))
      .catch((error) => console.error('Failed to load zones for slot booking settings:', error));
  }, []);

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const res = await getAdminProfile();
        if (res.success && res.data) {
          setProfile(prev => ({
            ...prev,
            email: res.data.email,
            name: res.data.name || 'Admin',
            role: res.data.role || 'admin',
            assignedCity: res.data.cityName || res.data.cityId?.name || ''
          }));
          const adminData = JSON.parse(localStorage.getItem('adminData') || '{}');
          const newData = { ...adminData, ...res.data };
          localStorage.setItem('adminData', JSON.stringify(newData));
        }
      } catch (error) {
        console.error('Error loading admin profile:', error);
      }
    };

    const loadFinancialSettings = async () => {
      try {
        const res = await getSettings();
        if (res.success && res.settings) {
          setZoneSlotBookingDays(Array.isArray(res.settings.zoneSlotBookingDays) ? res.settings.zoneSlotBookingDays : []);
          setFinancialSettings({
            visitedCharges: res.settings.visitedCharges || 0,
            serviceGstPercentage: res.settings.serviceGstPercentage ?? 18,
            vendorCgstPercentage: res.settings.vendorCgstPercentage ?? 2.5,
            vendorSgstPercentage: res.settings.vendorSgstPercentage ?? 2.5,
            vendorTaxRatesByType: {
              unregistered: res.settings.vendorTaxRatesByType?.unregistered ?? 5,
              registered: res.settings.vendorTaxRatesByType?.registered ?? 5,
              composite: res.settings.vendorTaxRatesByType?.composite ?? 5
            },
            partsGstPercentage: 0,
            servicePayoutPercentage: res.settings.servicePayoutPercentage ?? 90,
            partsPayoutPercentage: res.settings.partsPayoutPercentage ?? 100,
            tdsPercentage: res.settings.tdsPercentage || 1,
            vendorCashLimit: res.settings.vendorCashLimit || 10000,
            cancellationPenalty: res.settings.cancellationPenalty !== undefined ? res.settings.cancellationPenalty : 49,
            searchRadius: res.settings.searchRadius || 10,
            waveDuration: res.settings.waveDuration || 60,
            isOnlinePaymentEnabled: res.settings.isOnlinePaymentEnabled !== undefined ? res.settings.isOnlinePaymentEnabled : true,
            storageProvider: res.settings.storageProvider || 'local',
            reviewerKudwaZoneEnabled: !!res.settings.reviewerKudwaZoneEnabled,
            numberMaskingEnabled: !!res.settings.numberMaskingEnabled,
            numberMaskingProviderConfigured: !!res.settings.numberMaskingProviderConfigured,
            numberMaskingIvrNumber: res.settings.numberMaskingIvrNumber || '',
            numberMaskingIvrId: res.settings.numberMaskingIvrId || '1479',
            mcqTimeLimitMinutes: res.settings.mcqTimeLimitMinutes !== undefined ? res.settings.mcqTimeLimitMinutes : 30,
            loginReminderEnabled: res.settings.loginReminderEnabled !== false,
            loginReminderIntervalSeconds: res.settings.loginReminderIntervalSeconds || 30,
            loyaltyPointsEarningRate: res.settings.loyaltyPointsEarningRate !== undefined ? res.settings.loyaltyPointsEarningRate : 1,
            loyaltyPointsRedemptionRate: res.settings.loyaltyPointsRedemptionRate !== undefined ? res.settings.loyaltyPointsRedemptionRate : 1,
            vendorBusyBufferHours: res.settings.vendorBusyBufferHours !== undefined ? res.settings.vendorBusyBufferHours : 1,
            vendorStaleJobHours: res.settings.vendorStaleJobHours !== undefined ? res.settings.vendorStaleJobHours : 4,
            rescheduleResponseTimeoutMinutes: res.settings.rescheduleResponseTimeoutMinutes !== undefined ? res.settings.rescheduleResponseTimeoutMinutes : 10,
            bookingReminderMinutes: res.settings.bookingReminderMinutes !== undefined ? res.settings.bookingReminderMinutes : 60,
            isInstantBookingEnabled: res.settings.isInstantBookingEnabled !== undefined ? res.settings.isInstantBookingEnabled : true,
            instantBookingMarkup: res.settings.instantBookingMarkup !== undefined ? res.settings.instantBookingMarkup : 99,
            instantBookingWindowHours: res.settings.instantBookingWindowHours !== undefined ? res.settings.instantBookingWindowHours : 4,
            showArrivalTime: res.settings.showArrivalTime !== undefined ? res.settings.showArrivalTime : true,
            slotsStartTime: res.settings.slotsStartTime || '09:00 AM',
            slotsEndTime: res.settings.slotsEndTime || '09:00 PM',
            slotIntervalGap: res.settings.slotIntervalGap !== undefined ? res.settings.slotIntervalGap : 30,
            codAdvancePercentage: res.settings.codAdvancePercentage !== undefined ? res.settings.codAdvancePercentage : 0
          });
          // Load billing settings
          setBillingSettings({
            companyName: res.settings.companyName || 'TodayMyDream',
            companyGSTIN: res.settings.companyGSTIN || '',
            companyPAN: res.settings.companyPAN || '',
            companyAddress: res.settings.companyAddress || '',
            companyCity: res.settings.companyCity || '',
            companyState: res.settings.companyState || '',
            companyPincode: res.settings.companyPincode || '',
            companyPhone: res.settings.companyPhone || '',
            companyEmail: res.settings.companyEmail || '',
            companyCIN: res.settings.companyCIN || '',
            companyWebsite: res.settings.companyWebsite || '',
            invoicePrefix: res.settings.invoicePrefix || 'INV',
            partnerInvoicePrefix: res.settings.partnerInvoicePrefix || 'PIM',
            sacCode: res.settings.sacCode !== undefined && res.settings.sacCode !== null ? res.settings.sacCode : '998599',
            platformSacCode: res.settings.platformSacCode || '999799',
            invoiceTitle: res.settings.invoiceTitle || 'Convenience and Platform Fee',
            partnerInvoiceTitle: res.settings.partnerInvoiceTitle || 'Service Charges',
            companyLogo: res.settings.companyLogo || ''
          });
          // Load support settings
          setSupportSettings({
            supportEmail: res.settings.supportEmail || '',
            supportPhone: res.settings.supportPhone || '',
            supportWhatsapp: res.settings.supportWhatsapp || '',
            privacyPolicy: res.settings.privacyPolicy || '',
            termsAndConditions: res.settings.termsAndConditions || '',
            twitterUrl: res.settings.twitterUrl || '',
            instagramUrl: res.settings.instagramUrl || '',
            youtubeUrl: res.settings.youtubeUrl || '',
            linkedinUrl: res.settings.linkedinUrl || ''
          });
          // Load about settings
          if (res.settings.aboutPageConfig) {
            setAboutSettings({
              title: res.settings.aboutPageConfig.title || 'Welcome to Doormeets',
              subtitle: res.settings.aboutPageConfig.subtitle || 'Your trusted partner for premium home and personal care services.',
              happyCustomers: res.settings.aboutPageConfig.happyCustomers || '10K+',
              servicePartners: res.settings.aboutPageConfig.servicePartners || '500+',
              appRating: res.settings.aboutPageConfig.appRating || '4.8',
              mission: res.settings.aboutPageConfig.mission || 'Doormeets is dedicated to revolutionizing how you experience home services. We connect you with top-tier professionals to deliver safe, reliable, and high-quality services right at your doorstep. We believe in making life simpler, one service at a time.',
              logoUrl: res.settings.aboutPageConfig.logoUrl || '',
              features: res.settings.aboutPageConfig.features || [
                { title: 'Expert Providers', description: 'Verified professionals for all your needs', iconName: 'FiUsers' },
                { title: 'Safe & Secure', description: 'Your safety is our top priority', iconName: 'FiShield' },
                { title: 'On-Time Service', description: 'Punctual delivery at your convenience', iconName: 'FiClock' },
                { title: 'Quality Assured', description: 'Service with 100% satisfaction guarantee', iconName: 'FiAward' }
              ],
              steps: res.settings.aboutPageConfig.steps || [
                { title: 'Book Details', desc: 'Select service & schedule time', iconName: 'FiSmartphone' },
                { title: 'Get Matched', desc: 'We assign a top-rated pro', iconName: 'FiUsers' },
                { title: 'Relax', desc: 'Enjoy high-quality service', iconName: 'FiSmile' }
              ]
            });
          }
          // Load level config settings
          if (res.settings.cancellationPageConfig) {
            setCancellationSettings({
              freeCancellationTitle: res.settings.cancellationPageConfig.freeCancellationTitle || 'Free Cancellation',
              freeCancellationDesc: res.settings.cancellationPageConfig.freeCancellationDesc || 'Until professional is assigned',
              lateFeeTitle: res.settings.cancellationPageConfig.lateFeeTitle || 'Late Fee',
              lateFeeDesc: res.settings.cancellationPageConfig.lateFeeDesc || 'If cancelled after assignment',
              stage1Title: res.settings.cancellationPageConfig.stage1Title || 'Before Journey Start',
              stage1Desc: res.settings.cancellationPageConfig.stage1Desc || 'Any time before professional starts travel',
              stage1RefundText: res.settings.cancellationPageConfig.stage1RefundText || 'Full Refund • No Fee',
              stage2Title: res.settings.cancellationPageConfig.stage2Title || 'Journey Started',
              stage2Desc: res.settings.cancellationPageConfig.stage2Desc || 'When professional is on the way',
              stage2RefundText: res.settings.cancellationPageConfig.stage2RefundText || '₹{penalty} Cancellation Penalty Applies',
              stage3Title: res.settings.cancellationPageConfig.stage3Title || 'Professional Arrived',
              stage3Desc: res.settings.cancellationPageConfig.stage3Desc || 'When professional reaches your location',
              stage3RefundText: res.settings.cancellationPageConfig.stage3RefundText || '₹{visitingCharges} Visiting Charges Apply',
              whyChargeTitle: res.settings.cancellationPageConfig.whyChargeTitle || 'Why do we charge a fee?',
              whyChargeSubtitle: res.settings.cancellationPageConfig.whyChargeSubtitle || 'To support our professionals time & effort',
              whyChargeDetails: res.settings.cancellationPageConfig.whyChargeDetails || 'Our service partners reserve their time exclusively for your booking and may travel significant distances. The cancellation fee compensates them for their lost time and travel expenses if a confirmed booking is cancelled last minute.',
              rescheduleTitle: res.settings.cancellationPageConfig.rescheduleTitle || 'Need to change plans?',
              rescheduleDesc: res.settings.cancellationPageConfig.rescheduleDesc || 'Instead of cancelling, you can reschedule your booking for free up to 2 hours before the service time.',
              rescheduleButtonLabel: res.settings.cancellationPageConfig.rescheduleButtonLabel || 'Go Back to Booking',
              checkoutNoteTitle: res.settings.cancellationPageConfig.checkoutNoteTitle || 'Note',
              checkoutNoteDesc: res.settings.cancellationPageConfig.checkoutNoteDesc || 'This is a base booking cost. Additional service cost is decided by the partner after service bill preparation.',
              showCheckoutPolicy: res.settings.cancellationPageConfig.showCheckoutPolicy || false,
              checkoutPolicyTitle: res.settings.cancellationPageConfig.checkoutPolicyTitle || 'Cancellation policy',
              checkoutPolicyText: res.settings.cancellationPageConfig.checkoutPolicyText || '',
              checkoutPolicyShowLink: res.settings.cancellationPageConfig.checkoutPolicyShowLink !== undefined ? res.settings.cancellationPageConfig.checkoutPolicyShowLink : true
            });
          }
          if (res.settings.levelConfig) {
            setLevelConfigSettings(res.settings.levelConfig);
          }
        }
      } catch (error) {
        console.error('Error loading settings:', error);
      }
    };

    loadProfile();
    loadFinancialSettings();
  }, []);

  const handleFinancialChange = (e) => {
    const { name, value } = e.target;
    setFinancialSettings(prev => ({
      ...prev,
      [name]: Number(value)
    }));
  };

  const handleVendorTaxTypeChange = (type, value) => {
    setFinancialSettings(prev => ({
      ...prev,
      vendorTaxRatesByType: { ...prev.vendorTaxRatesByType, [type]: Number(value) }
    }));
  };

  const handleProfileChange = (e) => {
    const { name, value } = e.target;
    setProfile(prev => ({ ...prev, [name]: value }));
  };

  const handleFinancialSave = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await updateSettings(financialSettings);
      toast.success('Financial settings updated');
    } catch (error) {
      toast.error('Failed to update settings');
    } finally {
      setLoading(false);
    }
  };

  const updateZoneSlotMessage = (zoneId, message) => {
    setZoneSlotBookingDays((current) => {
      const exists = current.some((rule) => String(rule.zoneId?._id || rule.zoneId) === String(zoneId));
      return exists
        ? current.map((rule) => String(rule.zoneId?._id || rule.zoneId) === String(zoneId) ? { ...rule, zoneId, message } : rule)
        : [...current, { zoneId, days: 0, message }];
    });
  };

  // when a closure ends, to the minute, in Indian time: the saved end time, else "now + days x 24 h" for a length not saved yet
  const reopenAt = (days, savedUntil) => {
    const at = savedUntil ? new Date(savedUntil) : new Date(Date.now() + Number(days) * 24 * 60 * 60 * 1000);
    return at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  };

  const updateZoneSlotDays = (zoneId, days) => {
    setZoneSlotBookingDays((current) => {
      const existing = current.find((rule) => String(rule.zoneId?._id || rule.zoneId) === String(zoneId));
      if (existing) {
        return current.map((rule) => String(rule.zoneId?._id || rule.zoneId) === String(zoneId)
          ? { ...rule, zoneId, days: Number(days), blockedUntil: Number(days) === Number(rule.days) ? rule.blockedUntil : null }
          : rule);
      }
      return [...current, { zoneId, days: Number(days) }];
    });
  };

  const handleZoneSlotDaysSave = async () => {
    setZoneSlotSaving(true);
    try {
      const rules = slotZones.map((zone) => ({
        zoneId: zone._id,
        days: Number(zoneSlotBookingDays.find((rule) => String(rule.zoneId?._id || rule.zoneId) === String(zone._id))?.days || 0),
        message: String(zoneSlotBookingDays.find((rule) => String(rule.zoneId?._id || rule.zoneId) === String(zone._id))?.message || '').trim()
      }));
      const response = await updateSettings({ zoneSlotBookingDays: rules });
      if (response?.success) {
        setZoneSlotBookingDays(response.settings?.zoneSlotBookingDays || rules);
        toast.success('Zone-wise booked-slot settings saved');
      } else {
        toast.error(response?.message || 'Could not save zone-wise slot settings');
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not save zone-wise slot settings');
    } finally {
      setZoneSlotSaving(false);
    }
  };

  // Handle billing settings change
  const handleBillingChange = (e) => {
    const { name, value } = e.target;
    // Auto-uppercase for specific fields
    const upperFields = ['companyGSTIN', 'companyPAN', 'invoicePrefix', 'partnerInvoicePrefix'];
    const newValue = upperFields.includes(name) ? value.toUpperCase() : value;
    setBillingSettings(prev => ({ ...prev, [name]: newValue }));
  };

  const validateBilling = () => {
    const {
      companyName, companyGSTIN, companyPAN, companyAddress,
      companyCity, companyState, companyPincode,
      companyPhone, companyEmail, invoicePrefix, sacCode, invoiceTitle
    } = billingSettings;

    if (!companyName?.trim()) return "Company Name is required";

    if (companyGSTIN?.trim()) {
      const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstRegex.test(companyGSTIN.trim())) return "Invalid GSTIN format (e.g., 27ABCDE1234F1Z5)";
    }

    if (companyPAN?.trim()) {
      const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
      if (!panRegex.test(companyPAN.trim())) return "Invalid PAN format (e.g., ABCDE1234F)";
    }

    if (!companyAddress?.trim()) return "Address is required";

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!companyEmail || !emailRegex.test(companyEmail)) return "Invalid Email Address";

    const phoneRegex = /^[6-9]\d{9}$/;
    if (!companyPhone || !phoneRegex.test(companyPhone)) return "Invalid Phone Number (must be 10 digits)";

    if (!companyCity?.trim()) return "City is required";
    if (!companyState?.trim()) return "State is required";

    const pincodeRegex = /^[1-9][0-9]{5}$/;
    if (!companyPincode || !pincodeRegex.test(companyPincode)) return "Invalid Pincode (must be 6 digits)";

    if (!invoicePrefix?.trim()) return "Invoice Prefix is required";

    return null;
  };

  // Save billing settings
  const handleBillingSave = async (e) => {
    e.preventDefault();

    const error = validateBilling();
    if (error) return toast.error(error);

    setBillingLoading(true);
    try {
      await updateSettings(billingSettings);
      toast.success('Billing settings updated');
    } catch (error) {
      toast.error('Failed to update billing settings');
    } finally {
      setBillingLoading(false);
    }
  };

  // Handle support settings change
  const handleSupportChange = (e) => {
    const { name, value } = e.target;
    setSupportSettings(prev => ({ ...prev, [name]: value }));
  };

  // Save support settings
  const handleSupportSave = async (e) => {
    e.preventDefault();

    const phoneRegex = /^[6-9]\d{9}$/;

    if (!supportSettings.supportPhone || !supportSettings.supportPhone.trim()) {
      return toast.error('Support Phone is required');
    }
    const phones = supportSettings.supportPhone.split(',').map(p => p.trim());
    for (const phone of phones) {
      if (!phoneRegex.test(phone)) {
        return toast.error('Each Support Phone number must be a valid 10-digit number (e.g. 9876543210)');
      }
    }

    if (!supportSettings.supportWhatsapp || !supportSettings.supportWhatsapp.trim()) {
      return toast.error('WhatsApp Support number is required');
    }
    if (!phoneRegex.test(supportSettings.supportWhatsapp.trim())) {
      return toast.error('WhatsApp Support must be a valid 10-digit number (e.g. 9876543210)');
    }

    setSupportLoading(true);
    try {
      await updateSettings(supportSettings);
      toast.success('Support settings updated');
    } catch (error) {
      toast.error('Failed to update support settings');
    } finally {
      setSupportLoading(false);
    }
  };

  // Fetch user tickets
  const fetchUserTickets = async () => {
    try {
      setUserTicketsLoading(true);
      const params = { role: 'user' };
      if (userTicketsFilter !== 'all') {
        params.status = userTicketsFilter;
      }
      const res = await supportService.getAllTickets(params);
      if (res.success) {
        setUserTickets(res.data || []);
      }
    } catch (err) {
      console.error('Failed to load user tickets:', err);
    } finally {
      setUserTicketsLoading(false);
    }
  };

  useEffect(() => {
    if (activeView === 'user-tickets') {
      fetchUserTickets();
    }
  }, [activeView, userTicketsFilter]);

  const handleUserTicketSelect = async (id) => {
    try {
      const res = await supportService.getTicketDetails(id);
      if (res.success) {
        setSelectedUserTicket(res.ticket);
      }
    } catch (err) {
      console.error('Failed to fetch user ticket details:', err);
      toast.error('Failed to load ticket details');
    }
  };

  const handleUserReply = async (e) => {
    e.preventDefault();
    if (!userTicketReply.trim() || !selectedUserTicket) return;

    try {
      setUserTicketSending(true);
      const res = await supportService.replyToTicket(selectedUserTicket._id, { message: userTicketReply });
      if (res.success) {
        toast.success('Reply sent successfully');
        setSelectedUserTicket(res.ticket);
        setUserTicketReply('');
        fetchUserTickets();
      }
    } catch (err) {
      console.error('Failed to reply to user ticket:', err);
      toast.error('Failed to send reply');
    } finally {
      setUserTicketSending(false);
    }
  };

  const handleUserTicketStatusChange = async (newStatus) => {
    if (!selectedUserTicket) return;
    try {
      const res = await supportService.updateTicketStatus(selectedUserTicket._id, newStatus);
      if (res.success) {
        toast.success(`Ticket marked as ${newStatus}`);
        setSelectedUserTicket(res.ticket);
        fetchUserTickets();
      }
    } catch (err) {
      console.error('Failed to update status:', err);
      toast.error('Failed to update status');
    }
  };

  // Handle about settings change
  const handleAboutChange = (e) => {
    const { name, value } = e.target;
    setAboutSettings(prev => ({ ...prev, [name]: value }));
  };

  // Save about settings
  const handleAboutSave = async (e) => {
    e.preventDefault();
    setAboutLoading(true);
    try {
      await updateSettings({ aboutPageConfig: aboutSettings });
      toast.success('About page settings updated');
    } catch (error) {
      toast.error('Failed to update about page settings');
    } finally {
      setAboutLoading(false);
    }
  };

  // Handle cancellation settings change
  const handleCancellationChange = (e) => {
    const { name, value } = e.target;
    setCancellationSettings(prev => ({ ...prev, [name]: value }));
  };

  // Save cancellation settings
  const handleCancellationSave = async (e) => {
    e.preventDefault();
    setCancellationLoading(true);
    try {
      await updateSettings({ cancellationPageConfig: cancellationSettings });
      toast.success('Cancellation policy settings updated');
    } catch (error) {
      toast.error('Failed to update cancellation policy settings');
    } finally {
      setCancellationLoading(false);
    }
  };

  // Save level configuration settings
  const handleLevelsSave = async (e) => {
    e.preventDefault();
    setLevelsLoading(true);
    try {
      await updateSettings({ levelConfig: levelConfigSettings });
      toast.success('Level configuration settings updated');
    } catch (error) {
      toast.error('Failed to update level configuration settings');
    } finally {
      setLevelsLoading(false);
    }
  };

  const handleProfileUpdate = async (e) => {
    e.preventDefault();
    if (profile.newPassword && profile.newPassword !== profile.confirmPassword) {
      return toast.error('Passwords do not match');
    }
    if (profile.newPassword && !profile.currentPassword) {
      return toast.error('Current password required');
    }

    setProfileLoading(true);
    try {
      const updateData = { email: profile.email };
      if (profile.newPassword) {
        updateData.currentPassword = profile.currentPassword;
        updateData.newPassword = profile.newPassword;
      } else if (profile.currentPassword) {
        updateData.currentPassword = profile.currentPassword;
      }

      await updateAdminProfile(updateData);
      const adminData = JSON.parse(localStorage.getItem('adminUser') || '{}');
      adminData.email = profile.email;
      localStorage.setItem('adminUser', JSON.stringify(adminData));

      toast.success('Profile updated');
      setProfile(prev => ({ ...prev, currentPassword: '', newPassword: '', confirmPassword: '' }));
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update profile');
    } finally {
      setProfileLoading(false);
    }
  };

  // Zone Admin creation/management used to be duplicated here — it's now handled in one place:
  // Admin Management (Super Admin → sidebar → Admin Management). This page no longer creates,
  // edits, or lists admins.

  const [serviceMode, setServiceMode] = useState('multi');
  useEffect(() => {
    const config = JSON.parse(localStorage.getItem('adminServiceConfig') || '{}');
    setServiceMode(config.mode || 'multi');
  }, []);


  // Render Function for Main Settings Menu
  const renderMainMenu = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {/* Profile Settings Card */}
      <div onClick={() => setActiveView('profile')}
        className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition-shadow cursor-pointer group">
        <div className="w-12 h-12 bg-blue-50 rounded-lg flex items-center justify-center mb-4 group-hover:bg-blue-100 transition-colors">
          <FiUser className="w-6 h-6 text-blue-600" />
        </div>
        <h3 className="text-lg font-bold text-gray-800 mb-2">Profile Settings</h3>
        <p className="text-sm text-gray-500">Manage your personal account details and password</p>
      </div>

      {/* System Settings Card - Super Admin, or a role with the Settings page */}
      {(isSuperAdmin || canDo('settings', 'view')) && (
        <div onClick={() => setActiveView('system')}
          className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition-shadow cursor-pointer group">
          <div className="w-12 h-12 bg-purple-50 rounded-lg flex items-center justify-center mb-4 group-hover:bg-purple-100 transition-colors">
            <FiSettings className="w-6 h-6 text-purple-600" />
          </div>
          <h3 className="text-lg font-bold text-gray-800 mb-2">System & Support</h3>
          <p className="text-sm text-gray-500">Manage auto-assignment and help contact info</p>
        </div>
      )}

      {/* Zone Admin creation/management now lives in exactly one place — this card is just a
          shortcut there, not a duplicate UI (that duplicate has been removed). */}
      {isSuperAdmin && (
        <div onClick={() => navigate('/admin/admin-management')}
          className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition-shadow cursor-pointer group">
          <div className="w-12 h-12 bg-amber-50 rounded-lg flex items-center justify-center mb-4 group-hover:bg-amber-100 transition-colors">
            <FiUsers className="w-6 h-6 text-amber-600" />
          </div>
          <h3 className="text-lg font-bold text-gray-800 mb-2">Zone Admin</h3>
          <p className="text-sm text-gray-500">Go to Admin Management to create & manage zone admins and their permissions</p>
        </div>
      )}


      {/* SOS Alerts Settings Card */}
      <div onClick={() => navigate('/admin/sos-alerts')}
        className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition-shadow cursor-pointer group">
        <div className="w-12 h-12 bg-red-50 rounded-lg flex items-center justify-center mb-4 group-hover:bg-red-100 transition-colors">
          <FiShield className="w-6 h-6 text-red-600 animate-pulse" />
        </div>
        <h3 className="text-lg font-bold text-gray-800 mb-2">SOS Alerts</h3>
        <p className="text-sm text-gray-500">View logged customer distress signals, live locations and resolution details</p>
      </div>
    </div>
  );

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">

      {/* Header / Breadcrumb */}
      {activeView !== 'main' && (
        <button onClick={() => setActiveView('main')}
          className="flex items-center gap-2 text-gray-500 hover:text-gray-800 mb-4 transition-colors">
          <span className="text-lg">←</span> Back to Settings
        </button>
      )}

      {activeView === 'main' && renderMainMenu()}

      <AnimatePresence mode="wait">

        {/* Profile View */}
        {activeView === 'profile' && (
          <motion.div key="profile" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.2 }}>
            <div className="max-w-2xl mx-auto bg-white rounded-xl p-8 shadow-sm border border-gray-100">
              <div className="flex items-center gap-4 mb-8">
                <div className="w-16 h-16 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-2xl">
                  {profile.name ? profile.name.charAt(0).toUpperCase() : <FiUser />}
                </div>
                <div>
                  <h2 className="text-xl font-bold text-gray-800">{profile.name || 'Admin'}</h2>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <p className="text-sm text-gray-500 flex items-center gap-1">
                      {isSuperAdmin && <FiShield className="text-amber-500" />}
                      {isSuperAdmin ? 'Super Admin' : 'Admin'} • {profile.email}
                    </p>
                    {profile.role !== 'super_admin' && profile.role !== 'SUPER_ADMIN' ? (
                      <span className="px-2 py-0.5 bg-teal-50 text-teal-700 text-[10px] font-bold rounded-lg border border-teal-100 flex items-center gap-1">
                        <FiMapPin className="w-2.5 h-2.5" />
                        {profile.assignedCity || 'Restricted Access'}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 bg-amber-50 text-amber-700 text-[10px] font-bold rounded-lg border border-amber-100">
                        Global Access
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <form onSubmit={handleProfileUpdate} className="space-y-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Email Address</label>
                  <input type="email" name="email" value={profile.email} onChange={handleProfileChange} required
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition-all" />
                </div>

                <div className="pt-6 border-t border-gray-100 space-y-4">
                  <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wide">Change Password</h3>
                  <div className="space-y-4">
                    <div className="relative">
                      <input
                        type={showCurrentPassword ? "text" : "password"}
                        name="currentPassword"
                        value={profile.currentPassword}
                        onChange={handleProfileChange}
                        placeholder="Current Password"
                        className="w-full px-4 py-3 pr-12 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-blue-500 transition-all"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors p-1"
                        tabIndex={-1}
                      >
                        {showCurrentPassword ? <FiEyeOff size={18} /> : <FiEye size={18} />}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="relative">
                        <input
                          type={showNewPassword ? "text" : "password"}
                          name="newPassword"
                          value={profile.newPassword}
                          onChange={handleProfileChange}
                          placeholder="New Password"
                          className="w-full px-4 py-3 pr-12 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-blue-500 transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword(!showNewPassword)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors p-1"
                          tabIndex={-1}
                        >
                          {showNewPassword ? <FiEyeOff size={18} /> : <FiEye size={18} />}
                        </button>
                      </div>

                      <div className="relative">
                        <input
                          type={showConfirmPassword ? "text" : "password"}
                          name="confirmPassword"
                          value={profile.confirmPassword}
                          onChange={handleProfileChange}
                          placeholder="Confirm New Password"
                          className="w-full px-4 py-3 pr-12 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-blue-500 transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors p-1"
                          tabIndex={-1}
                        >
                          {showConfirmPassword ? <FiEyeOff size={18} /> : <FiEye size={18} />}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-6">
                  <button type="submit" disabled={profileLoading}
                    className="px-8 py-3 bg-blue-600 text-white rounded-xl font-medium hover:bg-blue-700 flex items-center gap-2 disabled:opacity-70 shadow-lg shadow-blue-200 transition-all">
                    {profileLoading ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <FiSave className="w-5 h-5" />}
                    Update Profile
                  </button>
                </div>
              </form>
            </div>
          </motion.div >
        )}


        {/* System & Support View */}
        {
          activeView === 'system' && (
            <motion.div key="system" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.2 }}
              className="grid grid-cols-1 lg:grid-cols-2 gap-8">

              {/* System Settings */}
              <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100 h-fit">
                <div className="flex items-center gap-3 mb-6">
                  <div className="p-2 bg-gray-100 rounded-lg">
                    <FiSettings className="w-5 h-5 text-gray-600" />
                  </div>
                  <h2 className="text-lg font-bold text-gray-800">System Preferences</h2>
                </div>

                <div className="space-y-4">
                  {/* storage + review mode: Super Admin only (the server refuses these for any role) */}
                  {isSuperAdmin && (<>
                  {/* Number masking: credentials remain server-side; this only controls the feature. */}
                  <div className={`p-4 rounded-xl border space-y-4 ${financialSettings.numberMaskingEnabled ? 'bg-emerald-50 border-emerald-200' : 'bg-gray-50 border-gray-100'}`}>
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-semibold text-gray-800">Customer–Professional Number Masking</p>
                        <p className="text-xs text-gray-500 mt-1">
                          ON: customers and assigned vendors/workers receive an IVR bridged call and neither app receives the other party's mobile number. OFF: the current direct-call behaviour remains unchanged.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={!!financialSettings.numberMaskingEnabled}
                        disabled={!financialSettings.numberMaskingProviderConfigured && !financialSettings.numberMaskingEnabled}
                        onClick={async () => {
                          const next = !financialSettings.numberMaskingEnabled;
                          setFinancialSettings(prev => ({ ...prev, numberMaskingEnabled: next }));
                          try {
                            await updateSettings({
                              numberMaskingEnabled: next,
                              numberMaskingIvrNumber: financialSettings.numberMaskingIvrNumber,
                              numberMaskingIvrId: financialSettings.numberMaskingIvrId
                            });
                            toast.success(next ? 'Number masking enabled' : 'Number masking disabled — direct calling restored');
                          } catch (error) {
                            setFinancialSettings(prev => ({ ...prev, numberMaskingEnabled: !next }));
                            toast.error(error?.response?.data?.message || 'Failed to change number masking');
                          }
                        }}
                        className={`relative shrink-0 w-11 h-6 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${financialSettings.numberMaskingEnabled ? 'bg-emerald-600' : 'bg-gray-300'}`}
                      >
                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${financialSettings.numberMaskingEnabled ? 'translate-x-5' : ''}`} />
                      </button>
                    </div>
                    <p className={`text-[11px] font-semibold ${financialSettings.numberMaskingProviderConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {financialSettings.numberMaskingProviderConfigured ? 'Provider API is configured on the server.' : 'Provider click-to-call API configuration is pending; masking cannot be enabled yet.'}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="text-xs font-medium text-gray-600">
                        BulkSMSPlans IVR / DID bridge number
                        <input
                          type="text"
                          inputMode="numeric"
                          value={financialSettings.numberMaskingIvrNumber || ''}
                          onChange={(e) => setFinancialSettings(prev => ({ ...prev, numberMaskingIvrNumber: e.target.value.replace(/\D/g, '') }))}
                          placeholder="Enter the IVR/DID number from BulkSMSPlans"
                          className="mt-1 w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-emerald-500 bg-white"
                        />
                        <span className="block mt-1 text-[11px] text-gray-500">This provider bridge line is separate from agent contacts added under Agent Numbers.</span>
                      </label>
                      <label className="text-xs font-medium text-gray-600">
                        Provider IVR ID
                        <input
                          type="text"
                          value={financialSettings.numberMaskingIvrId || ''}
                          onChange={(e) => setFinancialSettings(prev => ({ ...prev, numberMaskingIvrId: e.target.value }))}
                          className="mt-1 w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-emerald-500 bg-white"
                        />
                      </label>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-[11px] text-gray-500">Provider API key is stored only on the backend server and is never sent to the browser.</p>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await updateSettings({
                              numberMaskingIvrNumber: financialSettings.numberMaskingIvrNumber,
                              numberMaskingIvrId: financialSettings.numberMaskingIvrId
                            });
                            toast.success('IVR settings saved');
                          } catch (error) {
                            toast.error(error?.response?.data?.message || 'Failed to save IVR settings');
                          }
                        }}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg whitespace-nowrap"
                      >
                        Save
                      </button>
                    </div>
                  </div>

                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                    <div>
                      <p className="font-semibold text-gray-800">Image &amp; File Storage</p>
                      <p className="text-xs text-gray-500 mt-1">
                        Where new uploads are saved. Images are always converted to WebP. Files already uploaded stay where they are.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[
                        { id: 'local', title: 'Our server (uploads folder)', desc: 'Saved in one folder on this server and served from /uploads.' },
                        { id: 'cloudinary', title: 'Cloudinary', desc: 'Saved in the Cloudinary account set in the server settings.' }
                      ].map((opt) => {
                        const active = (financialSettings.storageProvider || 'local') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={async () => {
                              if (active) return;
                              const previous = financialSettings.storageProvider;
                              setFinancialSettings(prev => ({ ...prev, storageProvider: opt.id }));
                              try {
                                await updateSettings({ storageProvider: opt.id });
                                toast.success(`New uploads will now be saved in ${opt.id === 'local' ? 'the uploads folder' : 'Cloudinary'}`);
                              } catch {
                                setFinancialSettings(prev => ({ ...prev, storageProvider: previous }));
                                toast.error('Failed to change storage');
                              }
                            }}
                            className={`text-left p-3 rounded-lg border transition-colors ${active ? 'border-blue-500 bg-blue-50' : 'border-gray-200 bg-white hover:bg-gray-50'}`}
                          >
                            <span className="flex items-center gap-2 text-sm font-semibold text-gray-800">
                              <span className={`w-3.5 h-3.5 rounded-full border-2 ${active ? 'border-blue-600 bg-blue-600' : 'border-gray-300'}`} />
                              {opt.title}
                            </span>
                            <span className="block text-xs text-gray-500 mt-1 ml-5">{opt.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-semibold text-gray-800">App Store Review Mode</p>
                        <p className="text-xs text-gray-500 mt-1">
                          When ON, the review account (7879363299) is shown all the categories and services of the Kudwa (Gondia) zone,
                          wherever it really is. Nobody else is affected. Turn it OFF after the review. The review account may need to
                          reopen the app after this is changed.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={!!financialSettings.reviewerKudwaZoneEnabled}
                        onClick={async () => {
                          const next = !financialSettings.reviewerKudwaZoneEnabled;
                          setFinancialSettings(prev => ({ ...prev, reviewerKudwaZoneEnabled: next }));
                          try {
                            await updateSettings({ reviewerKudwaZoneEnabled: next });
                            toast.success(next ? 'Review mode ON: 7879363299 now sees the Kudwa zone' : 'Review mode OFF');
                          } catch {
                            setFinancialSettings(prev => ({ ...prev, reviewerKudwaZoneEnabled: !next }));
                            toast.error('Failed to change review mode');
                          }
                        }}
                        className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${financialSettings.reviewerKudwaZoneEnabled ? 'bg-blue-600' : 'bg-gray-300'}`}
                      >
                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${financialSettings.reviewerKudwaZoneEnabled ? 'translate-x-5' : ''}`} />
                      </button>
                    </div>
                  </div>

                  </>)}

                  {/* How many hours ahead of "now" a customer's time-slot picker starts showing
                      slots for today — e.g. at 5 PM with this set to 4, today's slots only start
                      from 9 PM. Same value TimeSlotModal/Checkout already read as
                      instantBookingWindowHours; this control previously only existed on the
                      separate /admin/bookings/instant page, which made it hard to find.
                      This is also the ONE value that drives the "Arrives within X hours" promise
                      shown to a customer who books Instant (Checkout, BookingConfirmation,
                      BookingDetails), and the actual reserved booking window used downstream for
                      vendor busy/conflict calculations — they all read this same setting so the
                      promise and the reservation can never disagree. */}
                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                    <div>
                      <p className="font-semibold text-gray-800">Booking Buffer (Hours)</p>
                      <p className="text-xs text-gray-500 mt-1">
                        Controls two things: (1) how many hours from now before a same-day time
                        slot is shown to the customer — e.g. at 5 PM with 4 hours set, today's
                        earliest visible slot is 9 PM — and (2) the "Arrives within X hours"
                        estimate + reserved window for Instant bookings. Default: 4 hours.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        name="instantBookingWindowHours"
                        value={financialSettings.instantBookingWindowHours ?? 4}
                        onChange={(e) => setFinancialSettings(prev => ({ ...prev, instantBookingWindowHours: Number(e.target.value) }))}
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-blue-500 bg-white"
                        min="0"
                        step="1"
                      />
                      <button disabled={!(maySettings)} data-perm-locked={!(maySettings) || undefined}
                        onClick={async () => {
                          try {
                            await updateSettings({ instantBookingWindowHours: financialSettings.instantBookingWindowHours });
                            toast.success('Same-day slot buffer updated');
                          } catch {
                            toast.error('Failed to update slot buffer');
                          }
                        }}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg whitespace-nowrap"
                      >
                        Save
                      </button>
                    </div>
                  </div>

                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-gray-800">User Login Reminder</p>
                        <p className="text-xs text-gray-500 mt-1">Show a login popup to app users who are browsing without logging in, repeating after the interval below</p>
                      </div>
                      <label className="flex items-center gap-2 text-sm text-gray-700 whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={financialSettings.loginReminderEnabled !== false}
                          onChange={(e) => setFinancialSettings(prev => ({ ...prev, loginReminderEnabled: e.target.checked }))}
                        />
                        Enabled
                      </label>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        name="loginReminderIntervalSeconds"
                        value={financialSettings.loginReminderIntervalSeconds ?? 30}
                        onChange={(e) => setFinancialSettings(prev => ({ ...prev, loginReminderIntervalSeconds: Number(e.target.value) }))}
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-blue-500 bg-white"
                        min="5"
                        max="3600"
                      />
                      <button
                        onClick={async () => {
                          const seconds = Number(financialSettings.loginReminderIntervalSeconds);
                          if (!Number.isFinite(seconds) || seconds < 5 || seconds > 3600) {
                            toast.error('Interval must be between 5 and 3600 seconds');
                            return;
                          }
                          try {
                            await updateSettings({
                              loginReminderEnabled: financialSettings.loginReminderEnabled !== false,
                              loginReminderIntervalSeconds: seconds
                            });
                            toast.success('Login reminder updated successfully');
                          } catch (error) {
                            toast.error('Failed to update login reminder');
                          }
                        }}
                        className="px-4 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
                      >
                        Save
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-400">Interval in seconds (5 - 3600). Default 30.</p>
                  </div>

                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                    <div>
                      <p className="font-semibold text-gray-800">MCQ Test Time Limit (Minutes)</p>
                      <p className="text-xs text-gray-500 mt-1">Set the duration in minutes for the vendor MCQ training test</p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        name="mcqTimeLimitMinutes"
                        value={financialSettings.mcqTimeLimitMinutes || 30}
                        onChange={(e) => setFinancialSettings(prev => ({ ...prev, mcqTimeLimitMinutes: Number(e.target.value) }))}
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-blue-500 bg-white"
                        min="1"
                      />
                      <button disabled={!(maySettings)} data-perm-locked={!(maySettings) || undefined}
                        onClick={async () => {
                          try {
                            await updateSettings({ mcqTimeLimitMinutes: financialSettings.mcqTimeLimitMinutes });
                            toast.success('MCQ Time Limit updated successfully');
                          } catch (error) {
                            toast.error('Failed to update MCQ Time Limit');
                          }
                        }}
                        className="px-4 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
                      >
                        Save
                      </button>
                    </div>
                  </div>

                  {/* Vendor Search Window — the single value that controls how long a booking
                      hunts for a vendor. The backend moves an unaccepted booking to
                      pending_admin after this, and the vendor's countdown is derived from it,
                      so both sides always agree. There was previously no UI for it at all. */}
                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                    <div>
                      <p className="font-semibold text-gray-800">Vendor Search Window (Seconds)</p>
                      <p className="text-xs text-gray-500 mt-1">
                        How long a new booking is offered to vendors before it goes to admin for
                        manual assignment. This is also the countdown vendors see on the request
                        pop-up. Default: 60 seconds.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        name="waveDuration"
                        value={financialSettings.waveDuration ?? 60}
                        onChange={(e) => setFinancialSettings(prev => ({ ...prev, waveDuration: Number(e.target.value) }))}
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-blue-500 bg-white"
                        min="10"
                        step="10"
                      />
                      <button disabled={!(maySettings)} data-perm-locked={!(maySettings) || undefined}
                        onClick={async () => {
                          try {
                            await updateSettings({ waveDuration: financialSettings.waveDuration });
                            toast.success('Vendor search window updated');
                          } catch (error) {
                            toast.error('Failed to update search window');
                          }
                        }}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg whitespace-nowrap"
                      >
                        Save
                      </button>
                    </div>
                  </div>

                  {/* Vendor Busy Buffer Hours */}
                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                    <div>
                      <p className="font-semibold text-gray-800">Vendor Job Buffer Time (Hours)</p>
                      <p className="text-xs text-gray-500 mt-1">
                        How many hours before a scheduled booking the vendor becomes busy and stops receiving new bookings. Default: 1 hour.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        name="vendorBusyBufferHours"
                        value={financialSettings.vendorBusyBufferHours ?? 1}
                        onChange={(e) => setFinancialSettings(prev => ({ ...prev, vendorBusyBufferHours: Number(e.target.value) }))}
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-blue-500 bg-white"
                        min="0"
                        step="0.5"
                      />
                      <button disabled={!(maySettings)} data-perm-locked={!(maySettings) || undefined}
                        onClick={async () => {
                          try {
                            await updateSettings({ vendorBusyBufferHours: financialSettings.vendorBusyBufferHours });
                            toast.success('Vendor buffer time updated successfully');
                          } catch (error) {
                            toast.error('Failed to update vendor buffer time');
                          }
                        }}
                        className="px-4 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
                      >
                        Save
                      </button>
                    </div>
                    <p className="text-[11px] text-orange-600 font-medium">
                      e.g. Set to <strong>2</strong> → vendor marked busy 2 hours before an 8 PM booking (from 6 PM onwards)
                    </p>
                  </div>

                  {/* Vendor Stale Job Hours */}
                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                    <div>
                      <p className="font-semibold text-gray-800">Stuck Job Timeout (Hours)</p>
                      <p className="text-xs text-gray-500 mt-1">
                        A booking sitting at "Visited" / "In Progress" / "Work Done" / "Final Settlement" this long with no update (customer never confirmed OTP, app closed mid-job, etc.) stops counting toward the vendor being busy — otherwise one stuck booking can permanently block them from every future job even while genuinely online and free. Default: 4 hours.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        name="vendorStaleJobHours"
                        value={financialSettings.vendorStaleJobHours ?? 4}
                        onChange={(e) => setFinancialSettings(prev => ({ ...prev, vendorStaleJobHours: Number(e.target.value) }))}
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-blue-500 bg-white"
                        min="0"
                        step="0.5"
                      />
                      <button disabled={!(maySettings)} data-perm-locked={!(maySettings) || undefined}
                        onClick={async () => {
                          try {
                            await updateSettings({ vendorStaleJobHours: financialSettings.vendorStaleJobHours });
                            toast.success('Stuck job timeout updated successfully');
                          } catch (error) {
                            toast.error('Failed to update stuck job timeout');
                          }
                        }}
                        className="px-4 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
                      >
                        Save
                      </button>
                    </div>
                  </div>

                  {/* Reschedule Response Timeout */}
                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                    <div>
                      <p className="font-semibold text-gray-800">Reschedule Response Timeout (Minutes)</p>
                      <p className="text-xs text-gray-500 mt-1">
                        How long the currently assigned vendor has to accept/reject a reschedule request before it's auto-treated as a rejection — vendor is unassigned and the booking is broadcast to all eligible vendors (including the original one) at the new time. Default: 10 minutes.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        name="rescheduleResponseTimeoutMinutes"
                        value={financialSettings.rescheduleResponseTimeoutMinutes ?? 10}
                        onChange={(e) => setFinancialSettings(prev => ({ ...prev, rescheduleResponseTimeoutMinutes: Number(e.target.value) }))}
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-blue-500 bg-white"
                        min="1"
                      />
                      <button disabled={!(maySettings)} data-perm-locked={!(maySettings) || undefined}
                        onClick={async () => {
                          try {
                            await updateSettings({ rescheduleResponseTimeoutMinutes: financialSettings.rescheduleResponseTimeoutMinutes });
                            toast.success('Reschedule response timeout updated successfully');
                          } catch (error) {
                            toast.error('Failed to update reschedule response timeout');
                          }
                        }}
                        className="px-4 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
                      >
                        Save
                      </button>
                    </div>
                  </div>

                  {/* Booking Reminder */}
                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 space-y-3">
                    <div>
                      <p className="font-semibold text-gray-800">Reminder Before Booking (Minutes)</p>
                      <p className="text-xs text-gray-500 mt-1">
                        How many minutes before a scheduled booking's start time the assigned vendor (and worker, if any) automatically gets a reminder — push notification, socket event, and in-app notification. Default: 60 minutes.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        name="bookingReminderMinutes"
                        value={financialSettings.bookingReminderMinutes ?? 60}
                        onChange={(e) => setFinancialSettings(prev => ({ ...prev, bookingReminderMinutes: Number(e.target.value) }))}
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg outline-none focus:border-blue-500 bg-white"
                        min="1"
                      />
                      <button disabled={!(maySettings)} data-perm-locked={!(maySettings) || undefined}
                        onClick={async () => {
                          try {
                            await updateSettings({ bookingReminderMinutes: financialSettings.bookingReminderMinutes });
                            toast.success('Booking reminder timing updated successfully');
                          } catch (error) {
                            toast.error('Failed to update booking reminder timing');
                          }
                        }}
                        className="px-4 py-2 bg-blue-600 text-white text-sm font-semibold rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
                      >
                        Save
                      </button>
                    </div>
                    <p className="text-[11px] text-orange-600 font-medium">
                      e.g. Set to <strong>60</strong> → for a 9:00 AM booking, the vendor is reminded at 8:00 AM
                    </p>
                  </div>

                </div>
              </div>

              {/* Support Settings */}
              <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100 h-fit">
                <div className="flex items-center gap-3 mb-6">
                  <div className="p-2 bg-blue-100 rounded-lg">
                    <FiHeadphones className="w-5 h-5 text-blue-600" />
                  </div>
                  <h2 className="text-lg font-bold text-gray-800">Contact & Support</h2>
                </div>

                <form onSubmit={handleSupportSave} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1">Support Email</label>
                    <div className="relative">
                      <FiMail className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                      <input type="email" name="supportEmail" value={supportSettings.supportEmail} onChange={handleSupportChange}
                        className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-blue-500 transition-all" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1">Support Phone</label>
                    <div className="relative">
                      <FiPhone className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                      <input type="text" name="supportPhone" value={supportSettings.supportPhone} onChange={handleSupportChange}
                        placeholder="e.g. 9999999999, 8888888888"
                        className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-blue-500 transition-all" />
                    </div>
                    <p className="text-[10px] text-gray-400 mt-1">To add multiple numbers, separate them with commas.</p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1">WhatsApp Support</label>
                    <div className="relative">
                      <FiMessageCircle className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                      <input type="tel" name="supportWhatsapp" value={supportSettings.supportWhatsapp} onChange={handleSupportChange}
                        maxLength={10}
                        placeholder="e.g. 9876543210"
                        className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-blue-500 transition-all" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Twitter URL</label>
                      <div className="relative">
                        <FiTwitter className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                        <input type="text" name="twitterUrl" value={supportSettings.twitterUrl} onChange={handleSupportChange}
                          placeholder="e.g. https://twitter.com/..."
                          className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-blue-500 transition-all" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Instagram URL</label>
                      <div className="relative">
                        <FiInstagram className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                        <input type="text" name="instagramUrl" value={supportSettings.instagramUrl} onChange={handleSupportChange}
                          placeholder="e.g. https://instagram.com/..."
                          className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-blue-500 transition-all" />
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">YouTube URL</label>
                      <div className="relative">
                        <FiYoutube className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                        <input type="text" name="youtubeUrl" value={supportSettings.youtubeUrl} onChange={handleSupportChange}
                          placeholder="e.g. https://youtube.com/..."
                          className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-blue-500 transition-all" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">LinkedIn URL</label>
                      <div className="relative">
                        <FiLinkedin className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                        <input type="text" name="linkedinUrl" value={supportSettings.linkedinUrl} onChange={handleSupportChange}
                          placeholder="e.g. https://linkedin.com/..."
                          className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-blue-500 transition-all" />
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end pt-2">
                    <button data-perm-locked={!(maySettings) || undefined} type="submit" disabled={!(maySettings) || (supportLoading)}
                      className="px-6 py-2.5 bg-blue-600 text-white rounded-lg text-sm hover:bg-blue-700 flex items-center gap-2 disabled:opacity-60 shadow-lg shadow-blue-200">
                      {supportLoading ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <FiSave className="w-4 h-4" />}
                      Save Details
                    </button>
                  </div>
                </form>
              </div>

              {/* Booking Slot Configuration */}
              <div className="bg-white rounded-xl p-6 shadow-sm border border-gray-100 h-fit lg:col-span-2">
                <div className="flex items-center gap-3 mb-6">
                  <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide">BOOKING SLOT CONFIGURATION</h2>
                </div>

                <form onSubmit={handleFinancialSave} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">SLOTS START TIME</label>
                      <input type="text" name="slotsStartTime" value={financialSettings.slotsStartTime} onChange={(e) => setFinancialSettings(prev => ({ ...prev, slotsStartTime: e.target.value }))}
                        placeholder="09:00 AM"
                        className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-green-500 transition-all font-medium text-gray-800" />
                      <p className="text-[10px] text-gray-400 mt-1">Starting hour for generated slots<br/>(12h format, e.g. 09:00 AM)</p>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">SLOTS END TIME</label>
                      <input type="text" name="slotsEndTime" value={financialSettings.slotsEndTime} onChange={(e) => setFinancialSettings(prev => ({ ...prev, slotsEndTime: e.target.value }))}
                        placeholder="09:00 PM"
                        className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-green-500 transition-all font-medium text-gray-800" />
                      <p className="text-[10px] text-gray-400 mt-1">Ending hour for generated slots<br/>(12h format, e.g. 09:00 PM)</p>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">SLOT INTERVAL GAP (MINUTES)</label>
                      <input type="number" name="slotIntervalGap" value={financialSettings.slotIntervalGap} onChange={(e) => setFinancialSettings(prev => ({ ...prev, slotIntervalGap: Number(e.target.value) }))}
                        placeholder="30" min="5"
                        className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-green-500 transition-all font-medium text-gray-800" />
                      <p className="text-[10px] text-gray-400 mt-1">Time duration difference in minutes between consecutive slots</p>
                    </div>
                  </div>

                  <div className="border-t border-gray-100 pt-5 mt-5">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
                      <div>
                        <h3 className="text-sm font-bold text-gray-700">ZONE-WISE BOOKED SLOTS</h3>
                        <p className="text-xs text-gray-500 mt-1">Mark every scheduled time slot as booked for the next 0–90 days in each zone. 0 keeps normal availability.</p>
                      </div>
                      <button
                        type="button"
                        onClick={handleZoneSlotDaysSave}
                        disabled={!maySettings || zoneSlotSaving || slotZones.length === 0}
                        className="shrink-0 px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-2"
                      >
                        {zoneSlotSaving ? <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <FiSave className="w-3.5 h-3.5" />}
                        Save Zone Slots
                      </button>
                    </div>

                    {slotZones.length === 0 ? (
                      <p className="text-xs text-gray-400 bg-gray-50 rounded-lg p-3">No zones are available for your admin account.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                        {slotZones.map((zone) => {
                          const zoneId = String(zone._id);
                          const rule = zoneSlotBookingDays.find((r) => String(r.zoneId?._id || r.zoneId) === zoneId);
                          const days = rule?.days ?? 0;
                          const message = rule?.message || '';
                          return (
                            <div key={zoneId} className="p-3 rounded-lg border border-gray-200 bg-gray-50 space-y-2.5">
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-sm font-medium text-gray-700 truncate">{zone.name}</span>
                                <span className="flex items-center gap-2 shrink-0">
                                  <input
                                    type="number"
                                    min="0"
                                    max="90"
                                    step="1"
                                    value={days}
                                    disabled={!maySettings}
                                    onChange={(event) => updateZoneSlotDays(zoneId, Math.max(0, Math.min(90, Number(event.target.value) || 0)))}
                                    className="w-20 px-2.5 py-2 bg-white border border-gray-200 rounded-md outline-none focus:border-blue-500 text-sm text-center"
                                    aria-label={`Booked slot days for ${zone.name}`}
                                  />
                                  <span className="text-xs text-gray-500">days</span>
                                </span>
                              </div>
                              {days > 0 ? (
                                <p className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-100 rounded-md px-2.5 py-1.5">
                                  {rule?.blockedUntil
                                    ? <>Slots are closed. Bookings open again on {reopenAt(days, rule.blockedUntil)} and this goes back to 0 by itself.</>
                                    : <>After you save, slots stay closed for {days} day{days === 1 ? '' : 's'} ({days * 24} hours) and open again on {reopenAt(days)}.</>}
                                </p>
                              ) : (
                                <p className="text-xs text-gray-400">Normal availability. Nothing is closed.</p>
                              )}
                              <div>
                                <textarea
                                  rows={2}
                                  maxLength={300}
                                  value={message}
                                  disabled={!maySettings}
                                  onChange={(event) => updateZoneSlotMessage(zoneId, event.target.value)}
                                  placeholder="Message customers will see, e.g. All slots are full for now. Please try again later."
                                  className="w-full px-2.5 py-2 bg-white border border-gray-200 rounded-md outline-none focus:border-blue-500 text-xs text-gray-700 resize-none"
                                  aria-label={`Message for customers in ${zone.name}`}
                                />
                                <p className="text-[10px] text-gray-400 text-right">{message.length}/300 · empty = default message</p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end pt-4">
                    <button data-perm-locked={!(maySettings) || undefined} type="submit" disabled={!(maySettings) || (loading)}
                      className="px-6 py-2.5 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700 flex items-center gap-2 disabled:opacity-60 shadow-lg shadow-green-200">
                      {loading ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <FiSave className="w-4 h-4" />}
                      Save Changes
                    </button>
                  </div>
                </form>
              </div>
            </motion.div>
          )
        }




        {/* City Management View */}
        {
          activeView === 'cities' && (
            <motion.div key="cities" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} transition={{ duration: 0.2 }}>
              <CityManagement />
            </motion.div>
          )
        }


        {/* Zone Admin creation/management view removed — it now lives in exactly one place:
            Admin Management (/admin/admin-management). The "Zone Admin" card above links there
            directly instead of duplicating the create/edit/list UI here. */}


      </AnimatePresence >

    </motion.div >
  );
};
export default AdminSettings;

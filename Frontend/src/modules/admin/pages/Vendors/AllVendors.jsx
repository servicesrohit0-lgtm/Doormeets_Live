import React, { useState, useMemo, useEffect, useRef } from 'react';
import { fileToDataUrl } from '../../../../utils/imageCompression';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiCheck, FiX, FiEye, FiSearch, FiFilter, FiDownload, FiLoader, FiPower, FiTrash2, FiAward, FiEdit, FiStar, FiPlus, FiZap, FiExternalLink, FiFileText, FiClock, FiAlertTriangle, FiUploadCloud } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import CardShell from '../UserCategories/components/CardShell';
import Modal from '../UserCategories/components/Modal';
import DocumentViewerModal, { isPdfDocument } from '../../components/DocumentViewerModal';
import VendorSubscriptionModal from './components/VendorSubscriptionModal';
import adminVendorService from '../../../../services/adminVendorService';
import adminCrmService from '../../../../services/adminCrmService';
import { categoryService, subCategoryService, brandService } from '../../../../services/catalogService';
import { FiChevronDown, FiChevronUp } from 'react-icons/fi';
import VendorLocationPicker from '../../components/VendorLocationPicker';
import useAdminRole from '../../hooks/useAdminRole';

const AllVendors = () => {
  const { can, canDelete } = useAdminRole();
  const canCreateVendor = can('vendors_all', 'create');
  const canEditVendor = can('vendors_all', 'edit');
  const canApproveVendor = can('vendors_all', 'approve');
  const canSuspendVendor = can('vendors_all', 'suspend');
  const canAssignPlan = can('vendors_all', 'assign');
  const [vendors, setVendors] = useState([]);
  // Google Sheet (the "Vendors" tab): shown only when the server has it connected
  const [sheetOn, setSheetOn] = useState(false);
  useEffect(() => { adminCrmService.sheetStatus().then((r) => setSheetOn(!!(r?.vendorsConfigured ?? r?.configured))).catch(() => {}); }, []);
  const sheetOneVendor = async (vendor) => {
    try { await adminCrmService.sheetSyncVendor(vendor._id || vendor.id); toast.success(`${vendor.name || 'Vendor'} updated in the Google Sheet`); }
    catch (err) { toast(err.message || 'Could not update the Google Sheet', { icon: '❌' }); }
  };
  const sheetAllVendors = async () => {
    if (!window.confirm('Write every vendor to the "Vendors" tab of the Google Sheet now? Rows already there are updated, nothing is deleted. No documents or bank details are sent.')) return;
    try {
      toast.loading('Writing the Google Sheet…', { id: 'vendor-sheet' });
      const r = await adminCrmService.sheetPushAllVendors();
      toast.success(r?.message || 'Google Sheet updated', { id: 'vendor-sheet' });
    } catch (err) { toast(err.message || 'Could not write the Google Sheet', { id: 'vendor-sheet', icon: '❌' }); }
  };
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all'); // 'all', 'pending', 'approved', 'rejected'
  const [filterZone, setFilterZone] = useState('all'); // 'all' or zoneId/zoneName
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [isPageSizeOpen, setIsPageSizeOpen] = useState(false);
  const pageSizeRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (pageSizeRef.current && !pageSizeRef.current.contains(event.target)) {
        setIsPageSizeOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  const [selectedVendor, setSelectedVendor] = useState(null);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [submittingAdd, setSubmittingAdd] = useState(false);
  const [addFormData, setAddFormData] = useState({
    name: '',
    phone: '',
    email: '',
    businessName: '',
    vendorType: 'unregistered',
    gstin: '',
    service: [],
    zoneId: '',
    isApproved: true
  });
  const [categories, setCategories] = useState([]);
  const [zones, setZones] = useState([]);
  const [expandedCategory, setExpandedCategory] = useState(null);
  const [subCategoriesData, setSubCategoriesData] = useState({});
  const [brandsData, setBrandsData] = useState({});
  const [editFormData, setEditFormData] = useState({ name: '', phone: '', businessName: '', email: '', isActive: true, service: [], subCategories: [], brands: [], currentLevel: 'L3', vendorType: 'unregistered', gstin: '', zoneId: '', zoneIds: [], zoneLocations: {}, lat: null, lng: null, locationAddress: '' });
  const [activePickerZoneId, setActivePickerZoneId] = useState(null);
  const [togglingVendorId, setTogglingVendorId] = useState(null);
  const [toggleConfirmVendor, setToggleConfirmVendor] = useState(null);
  const [strikeModalVendor, setStrikeModalVendor] = useState(null);
  const [strikeReason, setStrikeReason] = useState('');
  const [strikeSubmitting, setStrikeSubmitting] = useState(false);
  // Admin-side KYC document editing (name/number + the document images themselves), edited from
  // the Edit Vendor Settings modal — the vendor's own profile screen locks these once approved,
  // so that's the only place left to fix a typo'd Aadhar number or replace a blurry scan.
  const [docEditForm, setDocEditForm] = useState({});
  const navigate = useNavigate();

  // Subscription Management Modal State
  const [subscriptionModalVendor, setSubscriptionModalVendor] = useState(null);
  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);
  const [subscriptionModalTab, setSubscriptionModalTab] = useState('assign');

  const handleOpenSubscriptionModal = (vendor, tab = 'assign') => {
    setSubscriptionModalVendor(vendor);
    setSubscriptionModalTab(tab);
    setIsSubscriptionModalOpen(true);
  };

  const handleSubscriptionSuccess = (updatedSubscription, actionType) => {
    if (subscriptionModalVendor) {
      const vendorId = subscriptionModalVendor.id || subscriptionModalVendor._id;
      setVendors(prev => prev.map(v => {
        if (v.id === vendorId || v._id === vendorId) {
          return {
            ...v,
            subscription: updatedSubscription,
            isSubscriptionActive: true,
            approvalStatus: 'approved'
          };
        }
        return v;
      }));

      if (selectedVendor && (selectedVendor.id === vendorId || selectedVendor._id === vendorId)) {
        setSelectedVendor(prev => ({
          ...prev,
          subscription: updatedSubscription,
          isSubscriptionActive: true,
          approvalStatus: 'approved'
        }));
      }
    }
    loadVendors();
  };

  // Calculate vendor subscription status and remaining time
  const getSubscriptionInfo = (vendor) => {
    if (!vendor) return { status: 'inactive', planName: 'No Plan', badgeColor: 'bg-gray-100 text-gray-500 border-gray-200', timeText: 'No active plan', isExpired: false };

    const sub = vendor.subscription;
    const isSubActive = Boolean(vendor.isSubscriptionActive || (sub && sub.status === 'active'));

    // Resolve Plan Name from populated planId or sub object
    let planName = 'Standard Plan';
    if (sub?.planId && typeof sub.planId === 'object') {
      planName = sub.planId.name || sub.planId.planName || planName;
    } else if (sub?.planName) {
      planName = sub.planName;
    } else if (sub?.name) {
      planName = sub.name;
    }

    if (!sub || !sub.endDate) {
      return {
        status: isSubActive ? 'active' : 'inactive',
        planName: isSubActive ? planName : 'No Plan',
        badgeColor: isSubActive ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-100 text-gray-500 border-gray-200',
        timeText: isSubActive ? 'Active' : 'No active plan',
        isExpired: false
      };
    }

    const now = new Date();
    const endDate = new Date(sub.endDate);
    const diffMs = endDate.getTime() - now.getTime();

    if (diffMs <= 0 || sub.status === 'expired') {
      const expiredDays = Math.abs(Math.floor(diffMs / (1000 * 60 * 60 * 24)));
      return {
        status: 'expired',
        planName,
        badgeColor: 'bg-red-50 text-red-700 border-red-200',
        timeText: expiredDays > 0 ? `Expired ${expiredDays}d ago` : 'Expired today',
        isExpired: true,
        endDate
      };
    }

    const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

    let timeText = '';
    if (days > 0) {
      timeText = `${days} day${days > 1 ? 's' : ''} left`;
    } else if (hours > 0) {
      timeText = `${hours} hr${hours > 1 ? 's' : ''} left`;
    } else {
      timeText = 'Expiring soon (< 1h)';
    }

    const isUrgent = days < 3;

    return {
      status: 'active',
      planName,
      badgeColor: isUrgent
        ? 'bg-amber-50 text-amber-700 border-amber-200'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200',
      timeText: `⏳ ${timeText}`,
      days,
      hours,
      isUrgent,
      endDate
    };
  };

  // Custom error toast helper to bypass global toast.error silencing
  const showError = (msg, options = {}) => {
    toast(msg, {
      icon: options.icon || '❌',
      ...options
    });
  };

  // Load vendors from backend
  useEffect(() => {
    loadVendors();

    const handleVendorListUpdated = () => {
      loadVendors();
    };
    window.addEventListener('vendorListUpdated', handleVendorListUpdated);

    const fetchCategoriesAndZones = async () => {
      try {
        const response = await categoryService.getAll();
        if (response.success) {
          setCategories(response.categories || response.data || []);
        }
      } catch (error) {
        console.error('Error loading categories:', error);
      }
      try {
        const { zoneService } = await import('../../../../services/catalogService');
        const zRes = await zoneService.getAll();
        if (zRes.success) {
          setZones(zRes.zones || zRes.data || []);
        }
      } catch (zErr) {
        console.error('Error loading zones:', zErr);
      }
    };
    fetchCategoriesAndZones();

    return () => {
      window.removeEventListener('vendorListUpdated', handleVendorListUpdated);
    };
  }, []);

  const loadVendors = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const response = await adminVendorService.getAllVendors();
      if (response.success) {
        // Transform backend data to frontend format
        const transformedVendors = response.data.map(vendor => ({
          id: vendor._id,
          name: vendor.name,
          email: vendor.email,
          phone: vendor.phone,
          alternatePhone: vendor.alternatePhone || '',
          privacyPolicyAcceptance: vendor.privacyPolicyAcceptance || null,
          businessName: vendor.businessName,
          service: vendor.service,
          categories: vendor.categories || [],
          professions: vendor.professions || [],
          subCategories: vendor.subCategories || [],
          brands: vendor.brands || [],
          zoneId: vendor.zoneId || null,
          zoneIds: vendor.zoneIds || [],
          zoneLocations: vendor.zoneLocations || [],
          address: vendor.address || {},
          // The admin's zoneIds[] assignment wins outright over the legacy single zoneId (same
          // precedence as vendorMatchService.zoneMatchCondition) — this used to only ever read
          // zoneId, so a vendor assigned 3 zones showed just 1 badge here (whichever zone
          // happened to be zoneId), looking like the other 2 had silently vanished on refresh
          // when in fact all 3 were saved correctly; the list just never displayed them.
          zoneName: Array.isArray(vendor.zoneIds) && vendor.zoneIds.length > 0
            ? vendor.zoneIds.map(z => (typeof z === 'object' ? z?.name : null)).filter(Boolean).join(', ')
            : (typeof vendor.zoneId === 'object' ? vendor.zoneId?.name : (vendor.zoneName || null)),
          approvalStatus: vendor.approvalStatus,
          profilePhoto: vendor.profilePhoto || null,
          paymentQrCode: vendor.paymentQrCode || null,
          aadhar: typeof vendor.aadhar === 'object' ? (vendor.aadhar?.number || '') : (vendor.aadhar || ''),
          aadharName: (typeof vendor.aadhar === 'object' ? vendor.aadhar?.name : vendor.aadharName) || '',
          pan: typeof vendor.pan === 'object' ? (vendor.pan?.number || '') : (vendor.pan || ''),
          documents: {
            profilePhoto: vendor.profilePhoto,
            aadhar: typeof vendor.aadhar === 'object' ? vendor.aadhar?.document : vendor.documents?.aadhar,
            aadharBack: typeof vendor.aadhar === 'object' ? vendor.aadhar?.backDocument : vendor.documents?.aadharBack,
            pan: vendor.pan?.document,
            // All 4 optional "Other Document" slots — the view/edit modal used to only ever
            // receive doc1 here, so a vendor's doc2/3/4 uploads never showed up for admin at all.
            other1: vendor.otherDocuments?.doc1,
            other2: vendor.otherDocuments?.doc2,
            other3: vendor.otherDocuments?.doc3,
            other4: vendor.otherDocuments?.doc4,
            gstCertificate: vendor.gstCertificate,
            voter: vendor.voterId?.document,
            voterBack: vendor.voterId?.backDocument
          },
          // partner registration answers (the step-by-step signup)
          registrationCityName: vendor.registrationCityName || null,
          requestedZones: vendor.requestedZones || [],
          workType: vendor.workType || '',
          experienceRange: vendor.experienceRange || '',
          workDescription: vendor.workDescription || '',
          idProofType: vendor.idProofType || 'aadhar',
          voterNumber: vendor.voterId?.number || '',
          bankDetails: vendor.bankDetails || null,
          registration: vendor.registration || null,
          docsOmitted: !!vendor.docsOmitted,
          gstin: vendor.gstin || null,
          vendorType: vendor.vendorType || 'unregistered',
          subscription: vendor.subscription || null,
          isSubscriptionActive: vendor.isSubscriptionActive || false,
          policeVerification: vendor.policeVerification,
          training: vendor.training,
          currentLevel: vendor.currentLevel,
          strikes: Array.isArray(vendor.strikes) ? vendor.strikes : [],
          strikeCount: Array.isArray(vendor.strikes) ? vendor.strikes.length : 0,
          createdAt: vendor.createdAt,
          isActive: vendor.isActive,
          isOnline: vendor.isOnline,
          availability: vendor.availability,
          experience: vendor.experience,
          rating: vendor.rating || 0,
          completedJobs: vendor.completedJobs || 0,
          totalJobs: vendor.totalJobs || 0,
          cancelledJobs: vendor.cancelledJobs || 0,
          performance: { score: 0, level: 3 }
        }));
        setVendors(transformedVendors);
      } else {
        toast.error(response.message || 'Failed to load vendors');
      }
    } catch (error) {
      console.error('Error loading vendors:', error);
      toast.error('Failed to load vendors. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleAddVendorSubmit = async (e) => {
    e.preventDefault();
    if (!addFormData.name || !addFormData.phone) {
      toast.error('Name and phone number are required');
      return;
    }
    const cleanPhone = addFormData.phone.replace(/\D/g, '').slice(-10);
    if (cleanPhone.length !== 10) {
      toast.error('Please enter a valid 10-digit phone number');
      return;
    }
    try {
      setSubmittingAdd(true);
      const response = await adminVendorService.createVendor({
        name: addFormData.name,
        phone: cleanPhone,
        email: addFormData.email,
        businessName: addFormData.businessName,
        vendorType: addFormData.vendorType,
        gstin: addFormData.gstin,
        categories: addFormData.service,
        zoneId: addFormData.zoneId || undefined,
        isApproved: addFormData.isApproved
      });
      if (response.success) {
        toast.success('Vendor added successfully!');
        setIsAddModalOpen(false);
        setAddFormData({
          name: '',
          phone: '',
          email: '',
          businessName: '',
          vendorType: 'unregistered',
          gstin: '',
          service: [],
          zoneId: '',
          isApproved: true
        });
        loadVendors();
      } else {
        toast.error(response.message || 'Failed to add vendor');
      }
    } catch (error) {
      console.error('Error adding vendor:', error);
      toast.error(error.response?.data?.message || 'Failed to add vendor');
    } finally {
      setSubmittingAdd(false);
    }
  };

  const handleDownloadDocument = async (e, url, defaultFilename = 'document.jpg') => {
    if (e) e.preventDefault();
    if (!url) return;
    try {
      const isPdf = isPdfDocument(url);
      let filename = defaultFilename;
      if (isPdf && filename.toLowerCase().endsWith('.jpg')) {
        filename = filename.replace(/\.jpg$/i, '.pdf');
      } else if (!filename.includes('.')) {
        filename += isPdf ? '.pdf' : '.jpg';
      }
      const res = await fetch(url);
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      window.open(url, '_blank');
    }
  };

  // Helper to resolve ObjectIds to titles.
  // Only vendor.service (falling back to vendor.categories when service is empty) reflects the
  // vendor's actual, currently-assigned category — vendor.professions is set once at signup and
  // never kept in sync with later admin category edits, so merging it back in re-inflated this
  // to "every category under every profession" instead of what the vendor is actually assigned.
  const resolveServiceNames = (vendor) => {
    if (!vendor) return [];
    const hasService = Array.isArray(vendor.service) ? vendor.service.length > 0 : !!vendor.service;
    const rawServices = hasService
      ? (Array.isArray(vendor.service) ? vendor.service : [vendor.service])
      : (Array.isArray(vendor.categories) ? vendor.categories : (vendor.categories ? [vendor.categories] : []));

    if (rawServices.length === 0) return [];

    const resolved = rawServices.map(s => {
      if (!s) return null;
      if (typeof s === 'object' && (s.title || s.name)) return s.title || s.name;
      const sStr = String(s);
      if (/^[0-9a-fA-F]{24}$/.test(sStr)) {
        const cat = categories.find(c => String(c.id || c._id) === sStr);
        return cat ? (cat.title || cat.name) : sStr;
      }
      return sStr;
    });

    return [...new Set(resolved.filter(Boolean))];
  };

  const isVendorInZone = (vendor, targetZone) => {
    if (!targetZone || targetZone === 'all') return true;

    if (targetZone === 'unassigned') {
      const hasZoneIds = Array.isArray(vendor.zoneIds) && vendor.zoneIds.length > 0;
      const hasZoneId = !!vendor.zoneId;
      const hasZoneName = !!vendor.zoneName;
      return !hasZoneIds && !hasZoneId && !hasZoneName;
    }

    const tLower = String(targetZone).toLowerCase();

    // 1. Check vendor.zoneIds
    if (Array.isArray(vendor.zoneIds) && vendor.zoneIds.length > 0) {
      const match = vendor.zoneIds.some(z => {
        if (!z) return false;
        if (typeof z === 'object') {
          return String(z._id || z.id) === String(targetZone) || String(z.name || '').toLowerCase() === tLower;
        }
        return String(z) === String(targetZone);
      });
      if (match) return true;
    }

    // 2. Check vendor.zoneId
    if (vendor.zoneId) {
      if (typeof vendor.zoneId === 'object') {
        if (String(vendor.zoneId._id || vendor.zoneId.id) === String(targetZone) || String(vendor.zoneId.name || '').toLowerCase() === tLower) {
          return true;
        }
      } else if (String(vendor.zoneId) === String(targetZone)) {
        return true;
      }
    }

    // 3. Check vendor.zoneName
    if (vendor.zoneName && String(vendor.zoneName).toLowerCase().includes(tLower)) {
      return true;
    }

    return false;
  };

  const filteredVendors = useMemo(() => {
    return vendors.map(vendor => ({
      ...vendor,
      resolvedService: resolveServiceNames(vendor)
    })).filter(vendor => {
      const serviceString = Array.isArray(vendor.resolvedService)
        ? vendor.resolvedService.join(' ')
        : (vendor.resolvedService || '');

      const matchesStatus = filterStatus === 'all' || vendor.approvalStatus === filterStatus;
      const matchesZone = isVendorInZone(vendor, filterZone);

      const shortId = (vendor.vendorId || (vendor._id || vendor.id || '').slice(-6)).toLowerCase();
      const fullId = String(vendor._id || vendor.id || '').toLowerCase();
      const matchesSearch =
        (vendor.name && vendor.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (vendor.email && vendor.email.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (vendor.phone && vendor.phone.includes(searchQuery)) ||
        shortId.includes(searchQuery.toLowerCase().replace('#', '')) ||
        fullId.includes(searchQuery.toLowerCase()) ||
        serviceString.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (vendor.businessName && vendor.businessName.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchesStatus && matchesZone && matchesSearch;
    });
  }, [vendors, filterStatus, filterZone, searchQuery, categories]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterStatus, filterZone, searchQuery]);

  const totalPages = Math.ceil(filteredVendors.length / pageSize) || 1;
  const paginatedVendors = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredVendors.slice(start, start + pageSize);
  }, [filteredVendors, currentPage, pageSize]);

  const handleApprove = async (vendorId) => {
    const targetVendor = vendors.find(v => (v.id || v._id) === vendorId);
    if (targetVendor && targetVendor.policeVerification?.status !== 'approved') {
      showError('Police Verification must be approved first! Please approve Police Verification on the Police Verification page before approving vendor.', {
        duration: 5000,
        style: {
          background: '#FEF08A',
          color: '#854D0E',
          border: '1px solid #FDE047'
        },
        icon: '⚠️'
      });
      return;
    }

    try {
      const response = await adminVendorService.approveVendor(vendorId);
      if (response.success) {
        // Optimistic local update for instant UI feedback
        setVendors(prev => prev.map(v =>
          String(v.id || v._id) === String(vendorId) ? { ...v, approvalStatus: 'approved' } : v
        ));
        toast.success('Vendor approved successfully!');
        // Silent background re-sync to keep local state in line with DB
        loadVendors(true);
      } else {
        showError(response.message || 'Failed to approve vendor');
      }
    } catch (error) {
      console.error('Error approving vendor:', error);
      const msg = error.response?.data?.message || 'Failed to approve vendor. Please try again.';
      if (error.response?.data?.requiresPoliceVerification) {
        showError(msg, {
          duration: 5000,
          style: {
            background: '#FEF08A',
            color: '#854D0E',
            border: '1px solid #FDE047'
          },
          icon: '⚠️'
        });
      } else {
        showError(msg);
      }
    }
  };

  const handleReject = async (vendorId) => {
    try {
      const response = await adminVendorService.rejectVendor(vendorId);
      if (response.success) {
        // Optimistic local update for instant UI feedback
        setVendors(prev => prev.map(v =>
          String(v.id || v._id) === String(vendorId) ? { ...v, approvalStatus: 'rejected' } : v
        ));
        toast.success('Vendor rejected successfully.');
        // Silent background re-sync
        loadVendors(true);
      } else {
        toast.error(response.message || 'Failed to reject vendor');
      }
    } catch (error) {
      console.error('Error rejecting vendor:', error);
      toast.error('Failed to reject vendor. Please try again.');
    }
  };

  const handleToggleActiveClick = (vendor) => {
    setToggleConfirmVendor(vendor);
  };

  const handleToggleActiveConfirm = async () => {
    if (!toggleConfirmVendor) return;
    const vendor = toggleConfirmVendor;
    const newActive = !vendor.isActive;

    try {
      setTogglingVendorId(vendor.id);
      const response = await adminVendorService.toggleStatus(vendor.id, newActive);
      if (response.success) {
        setVendors(prev => prev.map(v =>
          v.id === vendor.id
            ? {
              ...v,
              isActive: newActive,
              isOnline: newActive ? (response.data?.isOnline ?? v.isOnline) : false
            }
            : v
        ));
        toast.success(response.message || (newActive ? 'Vendor activated' : 'Vendor deactivated'));
        setToggleConfirmVendor(null);
      } else {
        toast.error(response.message || 'Failed to update vendor status');
      }
    } catch (error) {
      console.error('Error toggling vendor status:', error);
      toast.error(error.response?.data?.message || 'Failed to update vendor status');
    } finally {
      setTogglingVendorId(null);
    }
  };

  const isValidCoord = (lat, lng) => {
    const nLat = Number(lat);
    const nLng = Number(lng);
    return (
      Number.isFinite(nLat) &&
      Number.isFinite(nLng) &&
      (Math.abs(nLat) > 0.001 || Math.abs(nLng) > 0.001) &&
      Math.abs(nLat) <= 90 &&
      Math.abs(nLng) <= 180
    );
  };

  // The list leaves out big KYC photos (docsOmitted); fetch them only when a vendor is opened.
  const withFullDocuments = async (vendor) => {
    if (!vendor?.docsOmitted) return vendor;
    try {
      const res = await adminVendorService.getVendorDetails(vendor.id);
      const v = res?.data?.vendor;
      if (!v) return vendor;
      const isObj = typeof v.aadhar === 'object';
      return {
        ...vendor,
        docsOmitted: false,
        profilePhoto: v.profilePhoto || vendor.profilePhoto,
        policeVerification: v.policeVerification || vendor.policeVerification,
        documents: {
          profilePhoto: v.profilePhoto,
          aadhar: isObj ? v.aadhar?.document : v.documents?.aadhar,
          aadharBack: isObj ? v.aadhar?.backDocument : v.documents?.aadharBack,
          pan: v.pan?.document,
          other1: v.otherDocuments?.doc1,
          other2: v.otherDocuments?.doc2,
          other3: v.otherDocuments?.doc3,
          other4: v.otherDocuments?.doc4,
          gstCertificate: v.gstCertificate,
          voter: v.voterId?.document,
          voterBack: v.voterId?.backDocument
        }
      };
    } catch (e) {
      toast.error('Could not load the documents. Please try again.');
      return vendor;
    }
  };

  const handleEditClick = async (listVendor) => {
    const vendor = await withFullDocuments(listVendor);
    setSelectedVendor(vendor);
    let existingZoneIds = Array.isArray(vendor.zoneIds)
      ? vendor.zoneIds.map(z => typeof z === 'object' ? (z._id || z.id) : z)
      : (vendor.zoneId ? [typeof vendor.zoneId === 'object' ? (vendor.zoneId._id || vendor.zoneId.id) : vendor.zoneId] : []);
    // A partner who is not approved yet has no zones assigned: show the zones they asked for while registering
    // (they become theirs when approved). Nothing is saved until the admin presses Save.
    const requestedZoneIds = (vendor.requestedZones || []).map(z => String(z._id || z.id || z));
    const zonesFromRegistration = existingZoneIds.length === 0 && requestedZoneIds.length > 0 && vendor.approvalStatus !== 'approved';
    if (zonesFromRegistration) existingZoneIds = requestedZoneIds;

    // Build zoneLocations dictionary from vendor.zoneLocations array
    const zLocMap = {};
    if (Array.isArray(vendor.zoneLocations)) {
      vendor.zoneLocations.forEach(zl => {
        if (!zl) return;
        const zid = String(typeof zl.zoneId === 'object' ? (zl.zoneId?._id || zl.zoneId?.id) : zl.zoneId);
        if (zid && isValidCoord(zl.lat, zl.lng)) {
          zLocMap[zid] = {
            lat: Number(zl.lat),
            lng: Number(zl.lng),
            address: zl.address || ''
          };
        }
      });
    }

    const primaryLat = isValidCoord(vendor.address?.lat, vendor.address?.lng) ? Number(vendor.address.lat) : null;
    const primaryLng = isValidCoord(vendor.address?.lat, vendor.address?.lng) ? Number(vendor.address.lng) : null;
    const primaryAddr = vendor.address?.fullAddress || [vendor.address?.city, vendor.address?.state].filter(Boolean).join(', ');

    // The pin the partner dropped on the map while registering is their location in the zone it falls in
    // (vendor.zoneId, worked out from the pin): pre-fill it there, or in their only zone. The admin can move it.
    if (primaryLat && primaryLng) {
      const pinZone = vendor.zoneId ? String(typeof vendor.zoneId === 'object' ? (vendor.zoneId._id || vendor.zoneId.id) : vendor.zoneId) : null;
      existingZoneIds.forEach((zid) => {
        const z = String(zid);
        if (!zLocMap[z] && (existingZoneIds.length === 1 || z === pinZone)) {
          zLocMap[z] = { lat: primaryLat, lng: primaryLng, address: primaryAddr };
        }
      });
    }

    setEditFormData({
      name: vendor.name || '',
      phone: vendor.phone || '',
      businessName: vendor.businessName || '',
      email: vendor.email || '',
      isActive: vendor.isActive,
      service: Array.isArray(vendor.service) ? vendor.service : (vendor.service ? [vendor.service] : []),
      subCategories: Array.isArray(vendor.subCategories) ? vendor.subCategories : [],
      brands: Array.isArray(vendor.brands) ? vendor.brands : [],
      currentLevel: vendor.currentLevel || 'L3',
      vendorType: vendor.vendorType || 'unregistered',
      gstin: vendor.gstin || '',
      zoneId: zonesFromRegistration ? existingZoneIds[0] : (vendor.zoneId ? (typeof vendor.zoneId === 'object' ? (vendor.zoneId._id || vendor.zoneId.id) : vendor.zoneId) : ''),
      zoneIds: existingZoneIds,
      zonesFromRegistration,
      zoneLocations: zLocMap,
      lat: primaryLat,
      lng: primaryLng,
      locationAddress: primaryAddr
    });

    const initialZone = existingZoneIds.length > 0 ? String(existingZoneIds[0]) : (zones[0] ? String(zones[0]._id || zones[0].id) : null);
    setActivePickerZoneId(initialZone);
    setExpandedCategory(null);

    // Documents live in this same modal — seeded from the vendor's current values, same as
    // handleViewDetails does for the View modal's document section.
    setDocEditForm({
      profilePhoto: vendor.profilePhoto || vendor.documents?.profilePhoto || '',
      paymentQrCode: vendor.paymentQrCode || '',
      aadharName: vendor.aadharName || '',
      aadharNumber: vendor.aadhar || '',
      panNumber: vendor.pan || '',
      aadharDocument: vendor.documents?.aadhar || '',
      aadharBackDocument: vendor.documents?.aadharBack || '',
      panDocument: vendor.documents?.pan || '',
      otherDocument1: vendor.documents?.other1 || '',
      otherDocument2: vendor.documents?.other2 || '',
      otherDocument3: vendor.documents?.other3 || '',
      otherDocument4: vendor.documents?.other4 || '',
      gstCertificate: vendor.documents?.gstCertificate || ''
    });

    setEditFormError('');
    setIsEditModalOpen(true);
  };

  const handleExpandCategory = async (categoryId) => {
    if (expandedCategory === categoryId) {
      setExpandedCategory(null);
      return;
    }
    setExpandedCategory(categoryId);

    // Fetch subCategories if not already fetched
    if (!subCategoriesData[categoryId]) {
      try {
        const response = await subCategoryService.getAll({ categoryId });
        if (response.success) {
          setSubCategoriesData(prev => ({ ...prev, [categoryId]: response.subcategories || response.data || [] }));
        }
      } catch (err) {
        console.error('Error fetching subcategories:', err);
      }
    }

    // Fetch brands if not already fetched
    if (!brandsData[categoryId]) {
      try {
        const response = await brandService.getAll({ categoryId });
        if (response.success) {
          setBrandsData(prev => ({ ...prev, [categoryId]: response.brands || response.data || [] }));
        }
      } catch (err) {
        console.error('Error fetching brands:', err);
      }
    }
  };

  /**
   * Ticking a category grants every sub-service under it; unticking takes them all back.
   *
   * Sub-categories decide dispatch now — a booking only reaches a vendor assigned ALL of its
   * sub-services — so a category held with nothing under it can never receive a single booking.
   * Granting the full set up front makes the default state useful and keeps the screen honest
   * about what the vendor actually covers; narrowing is then a matter of unticking the ones they
   * don't do. Leaving stale sub-categories behind on removal would be just as misleading.
   */
  const handleToggleCategory = async (category, checked) => {
    const categoryId = category.id || category._id;

    let subs = subCategoriesData[categoryId];
    if (!subs) {
      try {
        const response = await subCategoryService.getAll({ categoryId });
        subs = response.success ? (response.subcategories || response.data || []) : [];
        setSubCategoriesData(prev => ({ ...prev, [categoryId]: subs }));
      } catch (err) {
        console.error('Error fetching subcategories:', err);
        subs = [];
      }
    }

    const subIds = subs.map(s => s._id);
    const subTitles = subs.map(s => s.title);

    setEditFormData(prev => {
      const withoutThisCategory = prev.subCategories.filter(
        s => !subIds.includes(s) && !subTitles.includes(s)
      );
      return checked
        ? {
          ...prev,
          service: [...prev.service, categoryId],
          subCategories: [...withoutThisCategory, ...subIds]
        }
        : {
          ...prev,
          service: prev.service.filter(
            s => s !== category.title && s !== category.id && s !== category._id
          ),
          subCategories: withoutThisCategory
        };
    });
  };

  // Shown right above the Save button — a toast alone was easy to miss behind the modal, which made a
  // failed validation look like the button did nothing.
  const [editFormError, setEditFormError] = useState('');

  const handleUpdateVendor = async () => {
    setEditFormError('');
    // Determine all required assigned zones
    const isAll = !editFormData.zoneIds || editFormData.zoneIds.length === 0;
    const requiredZones = isAll
      ? zones
      : zones.filter(z => (editFormData.zoneIds || []).includes(z._id || z.id));

    // MANDATORY VALIDATION: Admin must set a location pin for EVERY assigned zone
    const missingZones = requiredZones.filter(z => {
      const zid = String(z._id || z.id);
      const loc = editFormData.zoneLocations?.[zid];
      return !loc || !isValidCoord(loc.lat, loc.lng);
    });

    if (missingZones.length > 0) {
      const missingNames = missingZones.map(z => z.name).join(', ');
      setEditFormError(`Set the vendor location pin for every assigned zone before saving. Missing: ${missingNames}`);
      toast.error(`Please set the vendor location pin for all assigned zones before saving. Missing: ${missingNames}`, {
        duration: 6000,
        style: {
          background: '#FEF2F2',
          color: '#991B1B',
          border: '1px solid #F87171'
        },
        icon: '📍'
      });
      // Switch active tab on map to the first missing zone
      setActivePickerZoneId(String(missingZones[0]._id || missingZones[0].id));
      return;
    }

    try {
      setSubmittingEdit(true);
      // Transform zoneLocations map into array format for backend
      const zoneLocationsArray = Object.entries(editFormData.zoneLocations || {})
        .filter(([zid, loc]) => loc && isValidCoord(loc.lat, loc.lng))
        .map(([zid, loc]) => ({
          zoneId: zid,
          lat: Number(loc.lat),
          lng: Number(loc.lng),
          address: loc.address || ''
        }));

      const firstLoc = zoneLocationsArray[0];

      const payload = {
        ...editFormData,
        // Documents (name/number + the images) live in this same modal now — merged in here so
        // one Save covers everything instead of a second, separate submit.
        ...docEditForm,
        lat: firstLoc ? firstLoc.lat : editFormData.lat,
        lng: firstLoc ? firstLoc.lng : editFormData.lng,
        locationAddress: firstLoc ? (firstLoc.address || editFormData.locationAddress) : editFormData.locationAddress,
        zoneLocations: zoneLocationsArray
      };

      const response = await adminVendorService.updateVendor(selectedVendor.id, payload);
      if (response.success) {
        const assignedZoneObjects = zones
          .filter(z => (editFormData.zoneIds || []).includes(z._id || z.id));
        const assignedZoneNames = assignedZoneObjects.map(z => z.name);

        setVendors(prev => prev.map(v =>
          v.id === selectedVendor.id
            ? {
              ...v,
              profilePhoto: docEditForm.profilePhoto || v.profilePhoto,
              paymentQrCode: docEditForm.paymentQrCode || v.paymentQrCode,
              isActive: editFormData.isActive,
              service: editFormData.service,
              subCategories: editFormData.subCategories,
              brands: editFormData.brands,
              currentLevel: editFormData.currentLevel,
              vendorType: editFormData.vendorType,
              gstin: editFormData.gstin,
              zoneId: assignedZoneObjects[0] || null,
              zoneIds: assignedZoneObjects,
              zoneLocations: zoneLocationsArray,
              zoneName: isAll ? 'All Zones' : (assignedZoneNames.length > 0 ? assignedZoneNames.join(', ') : null),
              documents: {
                ...(v.documents || {}),
                profilePhoto: docEditForm.profilePhoto || v.documents?.profilePhoto
              },
              address: {
                ...(v.address || {}),
                ...(payload.locationAddress ? { fullAddress: payload.locationAddress } : {}),
                lat: payload.lat,
                lng: payload.lng
              }
            }
            : v
        ));
        toast.success('Vendor updated successfully');
        setIsEditModalOpen(false);
        // Silent background re-sync to keep local state in line with DB
        loadVendors(true);
      } else {
        setEditFormError(response.message || 'Failed to update vendor');
        toast.error(response.message || 'Failed to update vendor');
      }
    } catch (error) {
      console.error('Error updating vendor:', error);
      const msg = error?.response?.data?.message || 'Failed to update vendor';
      setEditFormError(msg);
      toast.error(msg);
    } finally {
      setSubmittingEdit(false);
    }
  };

  const handleDelete = async (vendorId) => {
    if (!window.confirm('Are you sure you want to delete this vendor? This action cannot be undone.')) {
      return;
    }

    try {
      const response = await adminVendorService.deleteVendor(vendorId);
      if (response.success) {
        if (response.message && response.message.includes('proposal')) {
          toast.success(response.message);
        } else {
          setVendors(prev => prev.filter(v => v.id !== vendorId));
          toast.success(response.message || 'Vendor deleted successfully');
        }
      } else {
        toast.error(response.message || 'Failed to delete vendor');
      }
    } catch (error) {
      console.error('Error deleting vendor:', error);
      toast.error('Failed to delete vendor');
    }
  };

  const handleOpenStrikeModal = (vendor) => {
    setStrikeModalVendor(vendor);
    setStrikeReason('');
  };

  const handleAddStrike = async (e) => {
    e.preventDefault();
    const reason = strikeReason.trim();
    if (!strikeModalVendor) return;

    try {
      setStrikeSubmitting(true);
      const response = await adminVendorService.addStrike(strikeModalVendor.id, reason);
      if (!response.success) throw new Error(response.message || 'Failed to add strike');

      const strikes = response.data?.strikes || [];
      const strikeCount = response.data?.strikeCount ?? strikes.length;
      setVendors(prev => prev.map(v => v.id === strikeModalVendor.id ? { ...v, strikes, strikeCount } : v));
      setSelectedVendor(prev => prev?.id === strikeModalVendor.id ? { ...prev, strikes, strikeCount } : prev);
      toast.success('Strike added successfully. The vendor can now see it on their profile.');
      setStrikeModalVendor(null);
      setStrikeReason('');
    } catch (error) {
      console.error('Error adding vendor strike:', error);
      toast.error(error.response?.data?.message || error.message || 'Failed to add strike');
    } finally {
      setStrikeSubmitting(false);
    }
  };

  const handleViewDetails = async (listVendor) => {
    const vendor = await withFullDocuments(listVendor);
    setSelectedVendor({
      ...vendor,
      resolvedService: vendor.resolvedService || resolveServiceNames(vendor)
    });
    setIsViewModalOpen(true);
  };

  // Reads a chosen file as base64 so it can go straight into docEditForm — same pattern
  // VerificationPage/EditProfile use for vendor-side document uploads.
  const handleDocFileChange = async (e, field) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      toast.error('File size must be less than 15MB');
      return;
    }
    // photos are shrunk in the browser first; the server then saves them as WebP
    try {
      const dataUrl = await fileToDataUrl(file);
      setDocEditForm(prev => ({ ...prev, [field]: dataUrl }));
    } catch {
      toast.error('Could not read the file');
    }
  };

  const getStatusBadge = (status) => {
    const s = (status || 'pending').toLowerCase();
    const styles = {
      pending: 'bg-yellow-100 text-yellow-800 border-yellow-300',
      under_review: 'bg-amber-100 text-amber-800 border-amber-300',
      training_completed: 'bg-purple-100 text-purple-800 border-purple-300',
      training_pending: 'bg-amber-100 text-amber-800 border-amber-300',
      approved: 'bg-green-100 text-green-800 border-green-300',
      rejected: 'bg-red-100 text-red-800 border-red-300'
    };

    const labelMap = {
      pending: 'Signup Only',
      under_review: 'Under Review',
      training_completed: 'Training Completed',
      training_pending: 'Under Review',
      approved: 'Approved',
      rejected: 'Rejected'
    };

    return (
      <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${styles[s] || styles.pending}`}>
        {labelMap[s] || (status ? status.replace('_', ' ').toUpperCase() : 'PENDING')}
      </span>
    );
  };

  const pendingCount = vendors.filter(v => v.approvalStatus === 'pending').length;
  const approvedCount = vendors.filter(v => v.approvalStatus === 'approved').length;
  const rejectedCount = vendors.filter(v => v.approvalStatus === 'rejected').length;

  const zoneVendorCounts = useMemo(() => {
    const counts = {};
    zones.forEach(z => {
      const zKey = String(z._id || z.id);
      counts[zKey] = vendors.filter(v => isVendorInZone(v, zKey) || isVendorInZone(v, z.name)).length;
    });
    const unassignedCount = vendors.filter(v => isVendorInZone(v, 'unassigned')).length;
    return { counts, unassignedCount };
  }, [vendors, zones]);

  return (
    <div className="space-y-4">
      <CardShell
        icon={FiFilter}
        title="Vendor Management"
        subtitle="Manage and verify platform vendors"
      >
        {/* Stats Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-3">
            <div className="text-[10px] font-bold text-yellow-700 uppercase tracking-wider mb-1">Signup Only</div>
            <div className="text-xl font-bold text-yellow-900">{pendingCount}</div>
          </div>
          <div className="bg-green-50 border border-green-200 rounded-xl p-3">
            <div className="text-[10px] font-bold text-green-700 uppercase tracking-wider mb-1">Approved</div>
            <div className="text-xl font-bold text-green-900">{approvedCount}</div>
          </div>
          <div className="bg-red-50 border border-red-200 rounded-xl p-3">
            <div className="text-[10px] font-bold text-red-700 uppercase tracking-wider mb-1">Rejected</div>
            <div className="text-xl font-bold text-red-900">{rejectedCount}</div>
          </div>
        </div>

        {/* Search and Filter */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1 relative">
            <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
            <input
              type="text"
              placeholder="Search vendors..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 transition-all text-xs"
            />
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {['all', 'pending', 'approved', 'rejected'].map((status) => (
              <button
                key={status}
                onClick={() => setFilterStatus(status)}
                className={`px-3 py-2 rounded-lg text-xs font-bold capitalize transition-all whitespace-nowrap ${filterStatus === status
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
              >
                {status === 'pending' ? 'Signup Only' : status}
              </button>
            ))}

            {sheetOn && canEditVendor && (
              <button onClick={sheetAllVendors} title="Fill the Vendors tab of the Google Sheet"
                className="px-3.5 py-2 rounded-lg text-xs font-bold bg-white text-gray-700 border border-gray-200 hover:bg-gray-50 transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ml-auto sm:ml-2">
                <FiUploadCloud className="w-4 h-4" /> Push all to Google Sheet
              </button>
            )}
            {canCreateVendor && (
              <button
                onClick={() => setIsAddModalOpen(true)}
                className="px-3.5 py-2 rounded-lg text-xs font-bold bg-green-600 text-white hover:bg-green-700 transition-all shadow-sm flex items-center gap-1.5 whitespace-nowrap cursor-pointer ml-auto sm:ml-2"
              >
                <FiPlus className="w-4 h-4" /> Add Vendor
              </button>
            )}
          </div>
        </div>

        {/* Operating Zone / City Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-1">
          <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mr-1 whitespace-nowrap flex items-center gap-1">
            📍 Select Zone:
          </span>

          <button
            onClick={() => setFilterZone('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer shadow-xs ${
              filterZone === 'all'
                ? 'bg-[#B33A35] text-white shadow-md shadow-[#B33A35]/20'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            All Zones ({vendors.length})
          </button>

          {zones.map((z) => {
            const zKey = String(z._id || z.id);
            const count = zoneVendorCounts.counts[zKey] || 0;
            const isSelected = filterZone === zKey || filterZone === z.name;
            return (
              <button
                key={zKey}
                onClick={() => setFilterZone(zKey)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer shadow-xs ${
                  isSelected
                    ? 'bg-[#B33A35] text-white shadow-md shadow-[#B33A35]/20'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                📍 {z.name} ({count})
              </button>
            );
          })}

          {zoneVendorCounts.unassignedCount > 0 && (
            <button
              onClick={() => setFilterZone('unassigned')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer shadow-xs ${
                filterZone === 'unassigned'
                  ? 'bg-[#B33A35] text-white shadow-md shadow-[#B33A35]/20'
                  : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
              }`}
            >
              Unassigned ({zoneVendorCounts.unassignedCount})
            </button>
          )}
        </div>

        {/* Table */}
        <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/50">
                  <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Vendor Details</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Business Info</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Subscription</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">MCQ Level</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Status</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {loading ? (
                  <tr>
                    <td colSpan="6" className="px-4 py-8 text-center text-xs text-gray-500">Loading vendors...</td>
                  </tr>
                ) : filteredVendors.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="px-4 py-8 text-center text-xs text-gray-500">No vendors found</td>
                  </tr>
                ) : (
                  paginatedVendors.map((vendor) => (
                    <tr key={vendor.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          {vendor.profilePhoto ? (
                            <img src={vendor.profilePhoto} alt={vendor.name} className="w-8 h-8 rounded-full object-cover border border-gray-200 shrink-0" />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-400 font-bold text-xs shrink-0">
                              {vendor.name ? vendor.name.charAt(0).toUpperCase() : 'V'}
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-gray-900 text-xs">{vendor.name}</span>
                              {vendor.strikeCount > 0 && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-red-50 text-red-700 text-[9px] font-bold rounded border border-red-200" title={`${vendor.strikeCount} strike(s)`}>
                                  <FiAlertTriangle className="w-2.5 h-2.5" /> {vendor.strikeCount}
                                </span>
                              )}
                              <span
                                className="px-1.5 py-0.5 bg-gray-100 text-gray-600 text-[9px] font-mono font-bold rounded border border-gray-200 shrink-0"
                                title={`Full ID: ${vendor._id || vendor.id || 'N/A'}`}
                              >
                                ID: {(vendor.vendorId || (vendor._id || vendor.id || '').slice(-6)).toUpperCase()}
                              </span>
                              <span className={`w-1.5 h-1.5 rounded-full ${vendor.isOnline ? 'bg-green-500 animate-pulse' : 'bg-gray-400'}`} title={vendor.isOnline ? 'Online' : 'Offline'}></span>
                              <span className="text-[9px] text-gray-400 font-semibold lowercase">({vendor.isOnline ? 'online' : 'offline'})</span>
                            </div>
                            <p className="text-[10px] text-gray-500">{vendor.phone}</p>
                            {vendor.alternatePhone && <p className="text-[10px] text-gray-400">Alt: {vendor.alternatePhone}</p>}
                            <p className="text-[10px] text-gray-400">{vendor.email}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 mt-1 flex-wrap">
                            {Array.isArray(vendor.zoneIds) && vendor.zoneIds.length > 0 ? (
                              vendor.zoneIds.map(z => (typeof z === 'object' ? z : null)).filter(Boolean).map(z => (
                                <span key={z._id} className="px-1.5 py-0.2 bg-purple-50 text-purple-700 text-[9px] font-bold rounded border border-purple-200">
                                  📍 {z.name}
                                </span>
                              ))
                            ) : vendor.zoneName && (
                              <span className="px-1.5 py-0.2 bg-purple-50 text-purple-700 text-[9px] font-bold rounded border border-purple-200">
                                📍 {vendor.zoneName}
                              </span>
                            )}
                          </div>
                      </td>
                      <td className="px-4 py-3">
                        <div>
                          <p className="font-bold text-gray-800 text-xs">{vendor.businessName || 'N/A'}</p>
                          <p
                            className="text-[10px] text-blue-600 font-medium mt-0.5 line-clamp-2"
                            title={Array.isArray(vendor.resolvedService) ? vendor.resolvedService.join(', ') : vendor.resolvedService}
                          >
                            {Array.isArray(vendor.resolvedService)
                              ? (vendor.resolvedService.length > 3
                                ? `${vendor.resolvedService.slice(0, 3).join(', ')} + ${vendor.resolvedService.length - 3} more`
                                : vendor.resolvedService.join(', '))
                              : (vendor.resolvedService || 'No service')}
                          </p>
                          <span className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${vendor.vendorType === 'registered'
                            ? 'bg-teal-50 text-teal-700 border-teal-200'
                            : vendor.vendorType === 'composite'
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : 'bg-gray-50 text-gray-500 border-gray-200'
                            }`}>
                            {vendor.vendorType === 'registered' ? '✓ Registered' : vendor.vendorType === 'composite' ? 'Composite' : 'Unregistered'}
                          </span>
                        </div>
                      </td>
                      {/* Subscription Cell */}
                      <td className="px-4 py-3">
                        {(() => {
                          const subInfo = getSubscriptionInfo(vendor);
                          return (
                            <div>
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-extrabold uppercase tracking-wider border ${subInfo.badgeColor}`}>
                                ⚡ {subInfo.planName}
                              </span>
                              <p className={`text-[10px] font-bold mt-1 ${
                                subInfo.status === 'active'
                                  ? (subInfo.isUrgent ? 'text-amber-600' : 'text-emerald-600')
                                  : (subInfo.status === 'expired' ? 'text-red-500' : 'text-gray-400')
                              }`}>
                                {subInfo.timeText}
                              </p>
                              {canAssignPlan && (
                                <div className="flex items-center gap-1.5 mt-1.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenSubscriptionModal(vendor, 'assign');
                                    }}
                                    className="px-1.5 py-0.5 text-[9px] font-bold bg-amber-50 text-amber-700 hover:bg-amber-100 rounded border border-amber-200 transition cursor-pointer"
                                    title="Assign Subscription Plan"
                                  >
                                    + Plan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenSubscriptionModal(vendor, 'extend');
                                    }}
                                    className="px-1.5 py-0.5 text-[9px] font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 rounded border border-blue-200 transition cursor-pointer"
                                    title="Extend Subscription Expiry"
                                  >
                                    + Extend
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3">
                        {vendor.training?.status === 'completed' ? (
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider border ${vendor.currentLevel === 'L1'
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : vendor.currentLevel === 'L2'
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                            }`}>
                            {vendor.currentLevel || 'L3'} — {
                              vendor.currentLevel === 'L1'
                                ? 'Premium'
                                : vendor.currentLevel === 'L2'
                                  ? 'Standard'
                                  : 'Basic'
                            }
                          </span>
                        ) : (
                          <span className="text-[10px] font-medium text-gray-400">Not Certified</span>
                        )}
                        <p className="text-[9px] text-gray-400 mt-1">{vendor.totalJobs || 0} Total Jobs</p>
                        <p className="text-[9px] font-bold mt-0.5 flex items-center gap-0.5" style={{ color: vendor.rating > 0 ? '#D97706' : '#9CA3AF' }}>
                          <FiStar className={`w-2.5 h-2.5 ${vendor.rating > 0 ? 'fill-amber-500 text-amber-500' : ''}`} />
                          {vendor.rating > 0 ? vendor.rating.toFixed(1) : 'No rating'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider border ${vendor.approvalStatus === 'approved' ? 'bg-green-50 text-green-700 border-green-100' :
                            vendor.approvalStatus === 'rejected' ? 'bg-red-50 text-red-700 border-red-100' :
                              'bg-yellow-50 text-yellow-700 border-yellow-100'
                            }`}>
                            {vendor.approvalStatus === 'pending' ? 'Signup Only' : vendor.approvalStatus}
                          </span>
                          <div>
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider border ${vendor.isActive !== false
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-gray-100 text-gray-600 border-gray-200'
                              }`}>
                              {vendor.isActive !== false ? 'Account Active' : 'Account Inactive'}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          {/* View Details */}
                          <button
                            onClick={() => handleViewDetails(vendor)}
                            className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-lg transition-colors"
                            title="View Details"
                          >
                            <FiEye className="w-3.5 h-3.5" />
                          </button>

                          {sheetOn && canEditVendor && (
                            <button
                              onClick={() => sheetOneVendor(vendor)}
                              className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                              title="Sync to Google Sheet"
                            >
                              <FiUploadCloud className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {/* Edit Vendor */}
                          {canEditVendor && (
                            <button
                              onClick={() => handleEditClick(vendor)}
                              className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                              title="Edit Vendor Settings"
                            >
                              <FiEdit className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {/* Only admins with vendor edit permission can issue strikes. */}
                          {canEditVendor && (
                            <button
                              onClick={() => handleOpenStrikeModal(vendor)}
                              className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                              title="Add Strike"
                            >
                              <FiAlertTriangle className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {/* Approve/Reject (Only for pending or training_pending) */}
                          {canApproveVendor && (vendor.approvalStatus === 'pending' || vendor.approvalStatus === 'training_pending') && (
                            <>
                              <button
                                onClick={() => handleApprove(vendor.id)}
                                className="p-1.5 text-green-500 hover:bg-green-50 rounded-lg transition-colors"
                                title="Approve"
                              >
                                <FiCheck className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleReject(vendor.id)}
                                className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                title="Reject"
                              >
                                <FiX className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}

                          {/* Activate / Deactivate account */}
                          {canSuspendVendor && vendor.approvalStatus === 'approved' && (
                            <button
                              onClick={() => handleToggleActiveClick(vendor)}
                              disabled={togglingVendorId === vendor.id}
                              className={`p-1.5 rounded-lg transition-colors disabled:opacity-60 ${vendor.isActive !== false
                                ? 'text-orange-500 hover:bg-orange-50'
                                : 'text-green-600 hover:bg-green-50'
                                }`}
                              title={vendor.isActive !== false ? 'Deactivate vendor (force offline)' : 'Activate vendor'}
                            >
                              {togglingVendorId === vendor.id ? (
                                <FiLoader className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <FiPower className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          {/* Delete Vendor */}
                          {canDelete && (
                            <button
                              onClick={() => handleDelete(vendor.id)}
                              className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                              title="Delete Vendor"
                            >
                              <FiTrash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          {filteredVendors.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 px-6 py-3.5 border-t border-gray-100 bg-gray-50/60 rounded-b-2xl">
              <div className="flex items-center gap-3 text-xs text-gray-600 font-medium">
                <span>
                  Showing <strong className="text-gray-900">{Math.min((currentPage - 1) * pageSize + 1, filteredVendors.length)}</strong> to <strong className="text-gray-900">{Math.min(currentPage * pageSize, filteredVendors.length)}</strong> of <strong className="text-gray-900">{filteredVendors.length}</strong> vendors
                </span>
                <span className="text-gray-300">|</span>
                <div className="flex items-center gap-2">
                  <span className="text-gray-500">Per page:</span>
                  <div className="relative" ref={pageSizeRef}>
                    <button
                      type="button"
                      onClick={() => setIsPageSizeOpen(!isPageSizeOpen)}
                      className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-300 rounded-2xl bg-white text-xs font-bold text-gray-800 shadow-sm hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-[#B33A35]/20 focus:border-[#B33A35] transition-all cursor-pointer"
                    >
                      <span>{pageSize}</span>
                      <FiChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform duration-200 ${isPageSizeOpen ? 'rotate-180 text-[#B33A35]' : ''}`} />
                    </button>

                    {isPageSizeOpen && (
                      <div className="absolute left-0 bottom-full mb-2 w-20 bg-white border border-gray-200 rounded-2xl shadow-xl overflow-hidden z-30 p-1 animate-fade-in">
                        {[10, 20, 50, 100].map(size => (
                          <button
                            key={size}
                            type="button"
                            onClick={() => {
                              setPageSize(size);
                              setCurrentPage(1);
                              setIsPageSizeOpen(false);
                            }}
                            className={`w-full text-center px-2 py-1.5 text-xs font-bold rounded-xl transition-colors cursor-pointer ${
                              pageSize === size
                                ? 'bg-[#B33A35] text-white shadow-sm'
                                : 'text-gray-700 hover:bg-red-50 hover:text-[#B33A35]'
                            }`}
                          >
                            {size}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage === 1}
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  className="px-3.5 py-1.5 text-xs font-bold rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  Previous
                </button>

                <div className="flex items-center gap-1.5 px-1">
                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter(p => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1)
                    .map((p, idx, arr) => {
                      const prevP = arr[idx - 1];
                      const showEllipsis = prevP && p - prevP > 1;
                      return (
                        <React.Fragment key={p}>
                          {showEllipsis && <span className="px-1 text-gray-400 text-xs font-bold">...</span>}
                          <button
                            type="button"
                            onClick={() => setCurrentPage(p)}
                            className={`w-8 h-8 text-xs font-bold rounded-xl transition-all cursor-pointer shadow-sm active:scale-95 ${
                              currentPage === p
                                ? 'bg-[#B33A35] text-white shadow-[#B33A35]/30'
                                : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                            }`}
                          >
                            {p}
                          </button>
                        </React.Fragment>
                      );
                    })}
                </div>

                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  className="px-3.5 py-1.5 text-xs font-bold rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer shadow-sm active:scale-95"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </CardShell>

      {/* View Vendor Details Modal */}
      <Modal
        isOpen={isViewModalOpen}
        onClose={() => {
          setIsViewModalOpen(false);
          setSelectedVendor(null);
        }}
        title="Vendor Details"
        size="lg"
      >
        {selectedVendor && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Vendor ID</label>
                <div className="text-gray-900 font-mono font-bold text-xs flex items-center gap-1.5">
                  <span className="px-2 py-0.5 bg-gray-100 rounded border border-gray-200">
                    {(selectedVendor.vendorId || (selectedVendor._id || selectedVendor.id || '').slice(-6)).toUpperCase()}
                  </span>
                  <span className="text-gray-400 font-normal text-[10px]">({selectedVendor._id || selectedVendor.id})</span>
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Owner Name</label>
                <div className="text-gray-900">{selectedVendor.name}</div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Phone</label>
                <div className="text-gray-900">{selectedVendor.phone || 'N/A'}</div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Alternate Number</label>
                <div className="text-gray-900">{selectedVendor.alternatePhone || 'N/A'}</div>
                {selectedVendor.alternatePhone && selectedVendor.alternatePhone === selectedVendor.phone && (
                  <div className="text-[11px] text-red-600 font-semibold mt-0.5">Same as the primary number</div>
                )}
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Privacy Policy</label>
                <div className="text-gray-900 text-sm">
                  {selectedVendor.privacyPolicyAcceptance?.acceptedAt
                    ? `Agreed v${selectedVendor.privacyPolicyAcceptance.version || 1} on ${new Date(selectedVendor.privacyPolicyAcceptance.acceptedAt).toLocaleString('en-IN')}`
                    : 'Not agreed'}
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Service Category</label>
                <div className="text-gray-900 font-semibold text-blue-700">
                  {Array.isArray(selectedVendor.resolvedService) && selectedVendor.resolvedService.length > 0
                    ? selectedVendor.resolvedService.join(', ')
                    : (Array.isArray(selectedVendor.service) && selectedVendor.service.length > 0
                      ? selectedVendor.service.join(', ')
                      : (selectedVendor.service || 'N/A'))}
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Status</label>
                <div>{getStatusBadge(selectedVendor.approvalStatus)}</div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Registered On</label>
                <div className="text-gray-900">
                  {new Date(selectedVendor.createdAt).toLocaleDateString()}
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Active</label>
                <div className={`text-sm font-semibold ${selectedVendor.isActive ? 'text-green-600' : 'text-red-600'}`}>
                  {selectedVendor.isActive ? 'Active' : 'Inactive'}
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Assigned Service Zone</label>
                <div className="text-sm font-bold text-purple-700">
                  {selectedVendor.zoneName ? `📍 ${selectedVendor.zoneName}` : 'All Zones (Global)'}
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">GSTIN</label>
                <div className="text-gray-900">{selectedVendor.gstin || 'Not provided'}</div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Vendor Type</label>
                <div className="text-gray-900 capitalize">{selectedVendor.vendorType || 'unregistered'}</div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">Rating</label>
                <div className="flex items-center gap-1.5">
                  {selectedVendor.rating > 0 ? (
                    <>
                      <FiStar className="w-4 h-4 fill-amber-500 text-amber-500" />
                      <span className="text-sm font-bold text-gray-900">{selectedVendor.rating.toFixed(1)}</span>
                      <span className="text-xs text-gray-400">({selectedVendor.totalJobs || 0} jobs)</span>
                    </>
                  ) : (
                    <span className="text-sm text-gray-400">No rating yet</span>
                  )}
                </div>
              </div>
            </div>

            <div className={`p-4 rounded-xl border ${selectedVendor.strikeCount > 0 ? 'bg-red-50 border-red-200' : 'bg-gray-50 border-gray-200'}`}>
              <div className="flex items-center justify-between gap-3 mb-2">
                <h4 className={`text-sm font-bold flex items-center gap-2 ${selectedVendor.strikeCount > 0 ? 'text-red-800' : 'text-gray-700'}`}>
                  <FiAlertTriangle /> Strikes ({selectedVendor.strikeCount || 0})
                </h4>
                {canEditVendor && (
                  <button
                    type="button"
                    onClick={() => handleOpenStrikeModal(selectedVendor)}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition"
                  >
                    Add Strike
                  </button>
                )}
              </div>
              {selectedVendor.strikes?.length > 0 ? (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {[...selectedVendor.strikes].reverse().map((strike, index) => (
                    <div key={strike._id || strike.id || index} className="bg-white border border-red-100 rounded-lg p-2.5">
                      <p className="text-xs font-semibold text-gray-800">{strike.reason || 'No reason provided'}</p>
                      <p className="text-[10px] text-gray-500 mt-1">
                        {strike.issuedAt ? new Date(strike.issuedAt).toLocaleString('en-IN') : 'Date unavailable'}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-500">No strikes issued.</p>
              )}
            </div>

            {/* Training Test Results */}
            {selectedVendor.training && (selectedVendor.training.status === 'completed' || selectedVendor.trainingScore > 0 || selectedVendor.training?.score > 0) && (
              <div className="bg-purple-50 p-4 rounded-xl border border-purple-100 mt-6">
                <h4 className="text-sm font-bold text-purple-900 mb-3 flex items-center gap-2">
                  <FiAward className="text-purple-600" />
                  Training Test Results
                </h4>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs text-purple-600 mb-1">Score</label>
                    <div className="font-bold text-purple-900">
                      {selectedVendor.training.score ?? selectedVendor.trainingScore ?? 0}%
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-purple-600 mb-1">Correct Answers</label>
                    <div className="font-bold text-purple-900">
                      {selectedVendor.training.correctAnswers || 0} / {selectedVendor.training.totalQuestions || 0}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-purple-600 mb-1">Assigned Level</label>
                    <div className="font-bold text-purple-900">
                      Level {selectedVendor.training.assignedLevel || (selectedVendor.currentLevel === 'L1' ? 1 : selectedVendor.currentLevel === 'L2' ? 2 : 3)}
                      <span className="text-xs font-normal text-purple-700 ml-1">
                        ({(selectedVendor.training.assignedLevel || (selectedVendor.currentLevel === 'L1' ? 1 : selectedVendor.currentLevel === 'L2' ? 2 : 3)) === 1 ? 'Expert' : (selectedVendor.training.assignedLevel || (selectedVendor.currentLevel === 'L1' ? 1 : selectedVendor.currentLevel === 'L2' ? 2 : 3)) === 2 ? 'Professional' : 'Beginner'})
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
            {/* Subscription & Growth Plan Section */}
            {selectedVendor && (
              <div className="bg-gradient-to-r from-amber-50/70 via-orange-50/40 to-yellow-50/70 p-4 rounded-xl border border-amber-200/80 shadow-sm mt-6">
                <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                  <h4 className="text-sm font-bold text-amber-900 flex items-center gap-2">
                    <FiZap className="text-amber-600 fill-amber-500" />
                    Subscription & Growth Plan
                  </h4>
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${getSubscriptionInfo(selectedVendor).badgeColor}`}>
                      {getSubscriptionInfo(selectedVendor).planName}
                    </span>
                    {canAssignPlan && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenSubscriptionModal(selectedVendor, 'assign')}
                          className="px-2.5 py-1 bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white rounded-lg text-xs font-bold shadow-sm transition flex items-center gap-1 cursor-pointer"
                        >
                          <FiZap className="w-3 h-3" /> Assign Plan
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenSubscriptionModal(selectedVendor, 'extend')}
                          className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold shadow-sm transition flex items-center gap-1 cursor-pointer"
                        >
                          <FiClock className="w-3 h-3" /> Extend Expiry
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white/80 p-3 rounded-lg border border-amber-100/80">
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-0.5">Plan Status</label>
                    <div className={`text-xs font-extrabold capitalize ${
                      getSubscriptionInfo(selectedVendor).status === 'active' ? 'text-emerald-600' : (getSubscriptionInfo(selectedVendor).status === 'expired' ? 'text-red-600' : 'text-gray-500')
                    }`}>
                      {getSubscriptionInfo(selectedVendor).status === 'active' ? '● Active' : (getSubscriptionInfo(selectedVendor).status === 'expired' ? '✕ Expired' : 'No Active Plan')}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-0.5">Time Remaining</label>
                    <div className={`text-xs font-bold ${
                      getSubscriptionInfo(selectedVendor).status === 'active'
                        ? (getSubscriptionInfo(selectedVendor).isUrgent ? 'text-amber-600' : 'text-emerald-700')
                        : (getSubscriptionInfo(selectedVendor).status === 'expired' ? 'text-red-500' : 'text-gray-400')
                    }`}>
                      {getSubscriptionInfo(selectedVendor).timeText}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-0.5">Start Date</label>
                    <div className="text-xs font-medium text-gray-800">
                      {selectedVendor.subscription?.startDate ? new Date(selectedVendor.subscription.startDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'N/A'}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wider mb-0.5">Expiry Date</label>
                    <div className="text-xs font-medium text-gray-800">
                      {selectedVendor.subscription?.endDate ? new Date(selectedVendor.subscription.endDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'N/A'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="block text-sm font-semibold text-gray-700">Verification Documents</label>
                <button
                  type="button"
                  onClick={() => { setIsViewModalOpen(false); handleEditClick(selectedVendor); }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white rounded-lg text-xs font-bold transition-all shrink-0"
                >
                  <FiEdit className="w-3.5 h-3.5" /> Edit in Vendor Settings
                </button>
              </div>
              {(selectedVendor.registration?.completedAt || selectedVendor.registrationCityName || selectedVendor.workType) && (
                <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
                  <p className="sm:col-span-2 text-[11px] font-extrabold uppercase tracking-wider text-gray-500">Partner registration</p>
                  {selectedVendor.registrationCityName && <span><span className="text-gray-400">City:</span> {selectedVendor.registrationCityName}</span>}
                  {selectedVendor.requestedZones?.length > 0 && (
                    <span><span className="text-gray-400">Zones asked for:</span> {selectedVendor.requestedZones.map((z) => z.name).join(', ')}
                      {selectedVendor.approvalStatus !== 'approved' && <span className="text-gray-400"> (assigned when you approve)</span>}
                    </span>
                  )}
                  {selectedVendor.workType && <span><span className="text-gray-400">Works as:</span> {selectedVendor.workType === 'team' ? 'A team' : 'Individual'}</span>}
                  {selectedVendor.experienceRange && <span><span className="text-gray-400">Experience:</span> {({ lt1: 'Less than 1 year', '1-2': '1-2 years', '3-4': '3-4 years', '5+': 'More than 5 years', '5-7': '5-7 years', '7-9': '7-9 years', '10-15': '10-15 years' })[selectedVendor.experienceRange] || selectedVendor.experienceRange}</span>}
                  {selectedVendor.idProofType === 'voter' && selectedVendor.voterNumber && <span><span className="text-gray-400">Voter ID No.:</span> {selectedVendor.voterNumber}</span>}
                  {selectedVendor.workDescription && <span className="sm:col-span-2"><span className="text-gray-400">About their work:</span> {selectedVendor.workDescription}</span>}
                  {selectedVendor.bankDetails?.accountNumber && (
                    <span className="sm:col-span-2"><span className="text-gray-400">Bank:</span> {selectedVendor.bankDetails.accountHolderName}, A/c {selectedVendor.bankDetails.accountNumber}, IFSC {selectedVendor.bankDetails.ifsc}{selectedVendor.bankDetails.bankName ? `, ${selectedVendor.bankDetails.bankName}` : ''}</span>
                  )}
                  {selectedVendor.bankDetails?.upiId && <span><span className="text-gray-400">UPI:</span> {selectedVendor.bankDetails.upiId}</span>}
                  {selectedVendor.registration?.completedAt && (
                    <span className="sm:col-span-2"><span className="text-gray-400">Submitted:</span> {new Date(selectedVendor.registration.completedAt).toLocaleString('en-IN')}, declaration v{selectedVendor.registration.consentVersion || 1} accepted</span>
                  )}
                </div>
              )}
              {(selectedVendor.aadharName || selectedVendor.aadhar || selectedVendor.pan) && (
                <p className="text-xs text-gray-600 mb-3 space-x-4">
                  {selectedVendor.aadharName && <span><span className="text-gray-400">Aadhar Name:</span> {typeof selectedVendor.aadharName === 'object' ? (selectedVendor.aadharName.name || '') : String(selectedVendor.aadharName)}</span>}
                  {selectedVendor.aadhar && <span><span className="text-gray-400">Aadhar No.:</span> {typeof selectedVendor.aadhar === 'object' ? (selectedVendor.aadhar.number || '') : String(selectedVendor.aadhar)}</span>}
                  {selectedVendor.pan && <span><span className="text-gray-400">PAN No.:</span> {typeof selectedVendor.pan === 'object' ? (selectedVendor.pan.number || '') : String(selectedVendor.pan)}</span>}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  { value: selectedVendor.profilePhoto || selectedVendor.documents?.profilePhoto, label: 'Profile Photo', filename: 'Profile_Photo' },
                  { value: selectedVendor.documents?.aadhar, label: 'Aadhar Front', filename: 'Aadhar_Front' },
                  { value: selectedVendor.documents?.aadharBack, label: 'Aadhar Back', filename: 'Aadhar_Back' },
                  { value: selectedVendor.documents?.voter, label: 'Voter ID Front', filename: 'Voter_ID_Front' },
                  { value: selectedVendor.documents?.voterBack, label: 'Voter ID Back', filename: 'Voter_ID_Back' },
                  { value: selectedVendor.documents?.pan, label: 'PAN Card', filename: 'PAN' },
                  { value: selectedVendor.documents?.other1, label: 'Other Document 1', filename: 'Other_Document_1' },
                  { value: selectedVendor.documents?.other2, label: 'Other Document 2', filename: 'Other_Document_2' },
                  { value: selectedVendor.documents?.other3, label: 'Other Document 3', filename: 'Other_Document_3' },
                  { value: selectedVendor.documents?.other4, label: 'Other Document 4', filename: 'Other_Document_4' },
                  { value: selectedVendor.documents?.gstCertificate, label: `GST Certificate${selectedVendor.gstin ? ` (${selectedVendor.gstin})` : ''}`, filename: 'GST_Certificate' },
                  { value: selectedVendor.policeVerification?.documentUrl, label: 'Police Verification Certificate', filename: 'Police_Verification' }
                ].filter(d => Boolean(d.value)).map(({ value, label, filename }) => {
                  const isPdf = isPdfDocument(value);
                  const docTitle = `${label} - ${selectedVendor.name || 'Vendor'}`;
                  return (
                    <div key={label} className="bg-white p-3 rounded-xl border border-gray-200 shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <label className="block text-xs font-bold text-gray-700 truncate">{label}</label>
                          <span className={`text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded ${
                            isPdf ? 'bg-red-50 text-red-600 border border-red-200' : 'bg-blue-50 text-blue-600 border border-blue-200'
                          }`}>
                            {isPdf ? 'PDF' : 'IMAGE'}
                          </span>
                        </div>

                        {/* Interactive Clickable Thumbnail / Tap-to-view */}
                        <div
                          onClick={() => setPreviewDoc({ url: value, title: docTitle, filename: `${filename}_${selectedVendor.name || 'Vendor'}` })}
                          className="w-full h-48 rounded-lg overflow-hidden border-2 border-gray-200 hover:border-blue-500 hover:shadow-md transition-all cursor-pointer group relative bg-gray-50 flex items-center justify-center"
                          title="Click / Tap to view"
                        >
                          {isPdf ? (
                            <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-gradient-to-br from-red-50 via-white to-red-50/50">
                              <div className="w-14 h-14 rounded-2xl bg-red-100/80 text-red-600 flex items-center justify-center mb-2 shadow-sm group-hover:scale-110 transition-transform">
                                <FiFileText className="w-7 h-7" />
                              </div>
                              <span className="text-xs font-bold text-gray-800 line-clamp-1">{label}</span>
                              <span className="text-[11px] text-red-600 font-semibold mt-1">Tap to View PDF</span>
                            </div>
                          ) : (
                            <>
                              <img
                                src={value}
                                alt={label}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                onError={(e) => {
                                  e.target.style.display = 'none';
                                  if (e.target.nextElementSibling) {
                                    e.target.nextElementSibling.style.display = 'flex';
                                  }
                                }}
                              />
                              <div style={{ display: 'none' }} className="w-full h-full flex-col items-center justify-center p-4 bg-gray-50 text-gray-600">
                                <FiFileText className="w-8 h-8 text-gray-400 mb-1" />
                                <span className="text-xs font-bold">{label}</span>
                                <span className="text-[10px] text-gray-500 mt-1">Tap to View Document</span>
                              </div>
                            </>
                          )}

                          {/* Hover Overlay */}
                          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white font-bold text-xs backdrop-blur-[1px]">
                            <FiEye className="w-4 h-4" /> Tap to View
                          </div>
                        </div>
                      </div>

                      {/* Action buttons: See/View and Download */}
                      <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc({ url: value, title: docTitle, filename: `${filename}_${selectedVendor.name || 'Vendor'}` })}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-600 hover:text-white transition cursor-pointer"
                          >
                            <FiEye className="w-3.5 h-3.5" />
                            See / View
                          </button>

                          <button
                            type="button"
                            onClick={(e) => handleDownloadDocument(e, value, `${filename}_${selectedVendor.name || 'Vendor'}.${isPdf ? 'pdf' : 'jpg'}`)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-red-600 bg-red-50 hover:bg-red-600 hover:text-white transition cursor-pointer"
                          >
                            <FiDownload className="w-3.5 h-3.5" />
                            Download
                          </button>
                        </div>

                        <a
                          href={value}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition"
                          title="Open in new tab"
                        >
                          <FiExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
              {!selectedVendor.documents?.aadhar && !selectedVendor.documents?.aadharBack && !selectedVendor.documents?.pan &&
                !selectedVendor.documents?.other1 && !selectedVendor.documents?.other2 && !selectedVendor.documents?.other3 && !selectedVendor.documents?.other4 &&
                !selectedVendor.documents?.gstCertificate && !selectedVendor.policeVerification?.documentUrl && !selectedVendor.profilePhoto && (
                  <p className="text-sm text-gray-400">No documents uploaded yet.</p>
                )}
            </div>

            {canApproveVendor && (selectedVendor.approvalStatus === 'pending' || selectedVendor.approvalStatus === 'training_pending') && (
              <div className="flex gap-3 pt-4 border-t border-gray-200">
                <button
                  onClick={async () => {
                    await handleApprove(selectedVendor.id);
                    setIsViewModalOpen(false);
                    setSelectedVendor(null);
                  }}
                  className="flex-1 px-4 py-3 bg-green-600 text-white rounded-xl font-semibold hover:bg-green-700 transition-colors flex items-center justify-center gap-2"
                >
                  <FiCheck className="w-5 h-5" />
                  Approve Vendor
                </button>
                <button
                  onClick={async () => {
                    await handleReject(selectedVendor.id);
                    setIsViewModalOpen(false);
                    setSelectedVendor(null);
                  }}
                  className="flex-1 px-4 py-3 bg-red-600 text-white rounded-xl font-semibold hover:bg-red-700 transition-colors flex items-center justify-center gap-2"
                >
                  <FiX className="w-5 h-5" />
                  Reject Vendor
                </button>
              </div>
            )}
          </div>
        )}
      </Modal >

      {/* Edit Vendor Modal */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title="Edit Vendor Settings"
        size="lg"
      >
        <div className="space-y-6">
          {/* Name & Phone — the vendor's own screens never expose these for edit, so this is the
              only place a typo'd name or a lost/changed number can be corrected. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">Vendor Name</label>
              <input
                type="text"
                value={editFormData.name}
                onChange={(e) => setEditFormData(prev => ({ ...prev, name: e.target.value }))}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">Phone Number</label>
              <input
                type="tel"
                maxLength={13}
                value={editFormData.phone}
                onChange={(e) => setEditFormData(prev => ({ ...prev, phone: e.target.value.replace(/[^\d]/g, '').slice(0, 13) }))}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm font-semibold"
              />
              <p className="text-[10px] text-gray-400 mt-1">Changing this resets phone verification — vendor re-verifies via OTP on next login.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">Business Name</label>
              <input
                type="text"
                value={editFormData.businessName || ''}
                onChange={(e) => setEditFormData(prev => ({ ...prev, businessName: e.target.value }))}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">Email</label>
              <input
                type="email"
                value={editFormData.email || ''}
                onChange={(e) => setEditFormData(prev => ({ ...prev, email: e.target.value }))}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm font-semibold"
              />
            </div>
          </div>

          {/* Active Status */}
          <div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editFormData.isActive}
                onChange={(e) => setEditFormData(prev => ({ ...prev, isActive: e.target.checked }))}
                className="w-4 h-4 text-green-600 rounded border-gray-300 focus:ring-green-500"
              />
              <span className="text-sm font-semibold text-gray-700">Vendor Account Active</span>
            </label>
            <p className="text-xs text-gray-500 mt-1 ml-6">If disabled, the vendor will not be able to log in or receive jobs.</p>
          </div>

          {/* Vendor Level Selection */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">Vendor Level</label>
            <select
              value={editFormData.currentLevel}
              onChange={(e) => setEditFormData(prev => ({ ...prev, currentLevel: e.target.value }))}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs font-semibold"
            >
              <option value="L1">Level 1 — Premium / Expert (80%+ Rating)</option>
              <option value="L2">Level 2 — Standard / Professional (50-80% Rating)</option>
              <option value="L3">Level 3 — Basic / Beginner (Under 50% Rating)</option>
            </select>
            <p className="text-xs text-gray-500 mt-1">Directly upgrades/downgrades vendor ranking level manually.</p>
          </div>

          {/* Vendor Registration Type — overrides whatever the vendor picked at signup; drives
              which of Settings > Financial Configuration's 3 tax rates applies to their payouts. */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">Vendor Type (Tax Category)</label>
            <select
              value={editFormData.vendorType}
              onChange={(e) => setEditFormData(prev => ({ ...prev, vendorType: e.target.value }))}
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs font-semibold"
            >
              <option value="unregistered">Unregistered</option>
              <option value="registered">Registered</option>
              <option value="composite">Composite Vendor</option>
            </select>
            <p className="text-xs text-gray-500 mt-1">Overrides the vendor's own registration choice. Determines which GST % (set in Settings) applies to their payouts going forward.</p>
          </div>

          {/* GSTIN — vendor enters this at signup (or Edit Profile); admin can correct it here.
              Printed as "Business GSTIN" on the partner tax invoice. */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-1">GSTIN</label>
            <input
              type="text"
              maxLength={15}
              value={editFormData.gstin}
              onChange={(e) => setEditFormData(prev => ({ ...prev, gstin: e.target.value.toUpperCase().slice(0, 15) }))}
              placeholder="15-character GSTIN (optional)"
              className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-xs font-semibold uppercase"
            />
            <p className="text-xs text-gray-500 mt-1">Shown on the vendor's tax invoice. Leave blank to omit it.</p>
          </div>

          {/* Assigned Service Zones (Multi-Select) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-sm font-semibold text-gray-700">Assigned Operating Zones</label>
              <span className="text-xs text-purple-600 font-medium">Select 1 or multiple zones</span>
            </div>
            <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg space-y-2 max-h-48 overflow-y-auto">
              <label className="flex items-center gap-2 cursor-pointer p-1.5 hover:bg-white rounded transition-colors">
                <input
                  type="checkbox"
                  checked={!editFormData.zoneIds || editFormData.zoneIds.length === 0}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setEditFormData(prev => ({ ...prev, zoneIds: [], zoneId: '' }));
                    }
                  }}
                  className="w-4 h-4 text-purple-600 rounded border-gray-300 focus:ring-purple-500"
                />
                <span className="text-xs font-bold text-gray-800">All Zones (Global Vendor)</span>
              </label>
              <div className="border-t border-gray-200 my-1" />
              {zones.map(z => {
                const zId = z._id || z.id;
                const isChecked = (editFormData.zoneIds || []).includes(zId);
                return (
                  <label key={zId} className="flex items-center gap-2 cursor-pointer p-1.5 hover:bg-white rounded transition-colors">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) => {
                        setEditFormData(prev => {
                          const currentIds = prev.zoneIds || [];
                          let updated;
                          if (e.target.checked) {
                            updated = [...currentIds, zId];
                          } else {
                            updated = currentIds.filter(id => id !== zId);
                          }
                          let zoneLocations = prev.zoneLocations;
                          const regLat = selectedVendor?.address?.lat;
                          const regLng = selectedVendor?.address?.lng;
                          if (e.target.checked && !(zoneLocations || {})[zId] && isValidCoord(regLat, regLng)) {
                            const pinZone = selectedVendor?.zoneId ? String(typeof selectedVendor.zoneId === 'object' ? (selectedVendor.zoneId._id || selectedVendor.zoneId.id) : selectedVendor.zoneId) : null;
                            if (updated.length === 1 || String(zId) === pinZone) {
                              zoneLocations = { ...(zoneLocations || {}), [zId]: { lat: Number(regLat), lng: Number(regLng), address: selectedVendor?.address?.fullAddress || '' } };
                            }
                          }
                          return {
                            ...prev,
                            zoneIds: updated,
                            zoneLocations,
                            zoneId: updated.length > 0 ? updated[0] : ''
                          };
                        });
                      }}
                      className="w-4 h-4 text-purple-600 rounded border-gray-300 focus:ring-purple-500"
                    />
                    <span className="text-xs font-semibold text-gray-700">{z.name}</span>
                  </label>
                );
              })}
            </div>
            <p className="text-xs text-gray-500 mt-1">Check all the zones where this vendor should be able to receive booking requests.</p>
            {editFormData.zonesFromRegistration && (
              <p className="text-xs text-purple-700 bg-purple-50 border border-purple-100 rounded-lg px-2.5 py-1.5 mt-2">
                These are the zones the partner asked for while registering. They are given to the partner when you approve, or when you press Save here. The location pin below is the one they set on the map.
              </p>
            )}
          </div>

          {/* Operating Location Pin (Multi-Zone Polygon-Aware Picker) */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-sm font-semibold text-gray-700">Vendor Operating Location Pin (Per-Zone)</label>
              <span className="text-xs text-purple-600 font-medium">Auto-fitted to zone polygons</span>
            </div>
            <p className="text-xs text-gray-500 mb-2.5">
              Set the vendor's location point in each assigned zone. Distance for booking dispatch and service sorting is calculated from the vendor's pin in that zone.
            </p>
            <VendorLocationPicker
              zones={zones}
              selectedZoneIds={editFormData.zoneIds}
              isAllZones={!editFormData.zoneIds || editFormData.zoneIds.length === 0}
              zoneLocations={editFormData.zoneLocations || {}}
              activeZoneIdProp={activePickerZoneId}
              onActiveZoneChange={setActivePickerZoneId}
              onZoneLocationChange={(zoneId, locData) => {
                setEditFormData(prev => {
                  const updatedLocations = {
                    ...(prev.zoneLocations || {}),
                    [zoneId]: locData
                  };
                  return {
                    ...prev,
                    zoneLocations: updatedLocations,
                    lat: locData.lat !== null ? locData.lat : prev.lat,
                    lng: locData.lng !== null ? locData.lng : prev.lng,
                    locationAddress: locData.address || prev.locationAddress
                  };
                });
              }}
              onApplyPinToAllZones={(pinData) => {
                setEditFormData(prev => {
                  const targetZones = (!prev.zoneIds || prev.zoneIds.length === 0)
                    ? zones
                    : zones.filter(z => (prev.zoneIds || []).includes(z._id || z.id));

                  const updatedLocations = { ...(prev.zoneLocations || {}) };
                  targetZones.forEach(z => {
                    const zid = String(z._id || z.id);
                    updatedLocations[zid] = { ...pinData };
                  });

                  return {
                    ...prev,
                    zoneLocations: updatedLocations,
                    lat: pinData.lat,
                    lng: pinData.lng,
                    locationAddress: pinData.address || prev.locationAddress
                  };
                });
                toast.success('Pin applied to all assigned zones');
              }}
              value={{ lat: editFormData.lat, lng: editFormData.lng, address: editFormData.locationAddress }}
              onChange={({ lat, lng, address }) => setEditFormData(prev => ({ ...prev, lat, lng, locationAddress: address }))}
            />
          </div>

          {/* Categories */}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-3">Allowed Categories</label>
            <div className="space-y-2 max-h-80 overflow-y-auto p-2 border border-gray-100 rounded-lg">
              {categories.map(category => (
                <div key={category.id} className="border border-gray-50 rounded-lg overflow-hidden">
                  <div className="flex items-center justify-between p-2 hover:bg-gray-50 transition-colors">
                    <label className="flex items-center gap-2 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={editFormData.service.includes(category.title) || editFormData.service.includes(category.id) || editFormData.service.includes(category._id)}
                        onChange={(e) => handleToggleCategory(category, e.target.checked)}
                        className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
                      />
                      <span className="text-sm font-semibold text-gray-800">{category.title}</span>
                    </label>
                    <button
                      onClick={() => handleExpandCategory(category.id || category._id)}
                      className="p-1.5 text-gray-500 hover:bg-gray-100 rounded-lg"
                    >
                      {expandedCategory === (category.id || category._id) ? <FiChevronUp /> : <FiChevronDown />}
                    </button>
                  </div>

                  {/* Subcategories and Brands */}
                  {expandedCategory === (category.id || category._id) && (
                    <div className="pl-6 pr-2 pb-3 bg-gray-50/50 space-y-4 border-t border-gray-50 pt-2">
                      {/* SubCategories */}
                      <div>
                        <p className="text-xs font-semibold text-gray-500">Sub Categories</p>
                        <p className="text-[11px] text-gray-400 mb-2">
                          A booking only reaches this vendor if they are ticked for <strong>every</strong> sub-service on it.
                        </p>
                        <div className="space-y-1.5 pl-2">
                          {(subCategoriesData[category.id || category._id] || []).map(subCat => (
                            <label key={subCat._id} className="flex items-center gap-2 cursor-pointer text-sm text-gray-700 hover:text-gray-900">
                              <input
                                type="checkbox"
                                checked={editFormData.subCategories.includes(subCat.title) || editFormData.subCategories.includes(subCat._id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setEditFormData(prev => ({ ...prev, subCategories: [...prev.subCategories, subCat._id] }));
                                  } else {
                                    setEditFormData(prev => ({ ...prev, subCategories: prev.subCategories.filter(s => s !== subCat.title && s !== subCat._id) }));
                                  }
                                }}
                                className="w-3.5 h-3.5 text-blue-500 rounded border-gray-300 focus:ring-blue-500"
                              />
                              {subCat.title}
                            </label>
                          ))}
                          {(!subCategoriesData[category.id || category._id] || subCategoriesData[category.id || category._id].length === 0) && (
                            <p className="text-xs text-gray-400 italic">No subcategories found.</p>
                          )}
                        </div>
                      </div>

                      {/* Brands */}
                      <div>
                        <p className="text-xs font-semibold text-gray-500 mb-2">Brands</p>
                        <div className="space-y-1.5 pl-2">
                          {(brandsData[category.id || category._id] || []).map(brand => (
                            <label key={brand._id} className="flex items-center gap-2 cursor-pointer text-sm text-gray-700 hover:text-gray-900">
                              <input
                                type="checkbox"
                                checked={editFormData.brands.includes(brand.title) || editFormData.brands.includes(brand._id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setEditFormData(prev => ({ ...prev, brands: [...prev.brands, brand._id] }));
                                  } else {
                                    setEditFormData(prev => ({ ...prev, brands: prev.brands.filter(b => b !== brand.title && b !== brand._id) }));
                                  }
                                }}
                                className="w-3.5 h-3.5 text-blue-500 rounded border-gray-300 focus:ring-blue-500"
                              />
                              {brand.title}
                            </label>
                          ))}
                          {(!brandsData[category.id || category._id] || brandsData[category.id || category._id].length === 0) && (
                            <p className="text-xs text-gray-400 italic">No brands found.</p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {categories.length === 0 && (
                <p className="text-xs text-gray-500">No categories found.</p>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-2">Select which categories this vendor is allowed to see and work in.</p>
          </div>

          {/* Verification Documents — locked on the vendor's own side once approved, so this is
              the only place left to fix a typo'd Aadhar/PAN number or replace a blurry scan. */}
          <div className="pt-4 border-t border-gray-200">
            <label className="block text-sm font-semibold text-gray-700 mb-1">Vendor Payment QR</label>
            <p className="text-[10px] text-gray-400 mb-3">Customers scan this QR to pay the vendor at Work Done. UTR is required and admin verifies the payment.</p>
            <div className="flex items-center gap-4 mb-4">
              {docEditForm.paymentQrCode ? (
                <img src={docEditForm.paymentQrCode} alt="Vendor payment QR" className="w-32 h-32 object-contain rounded-lg border border-gray-200 bg-white p-2" />
              ) : (
                <div className="w-32 h-32 rounded-lg border-2 border-dashed border-gray-200 flex items-center justify-center text-xs text-gray-400">No QR uploaded</div>
              )}
              <div className="flex flex-col gap-2">
                <label className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 hover:text-blue-700 cursor-pointer">
                  <FiUploadCloud className="w-3.5 h-3.5" /> {docEditForm.paymentQrCode ? 'Replace QR' : 'Upload QR'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleDocFileChange(e, 'paymentQrCode')} />
                </label>
                {docEditForm.paymentQrCode && <button type="button" onClick={() => setDocEditForm(prev => ({ ...prev, paymentQrCode: '' }))} className="text-left text-xs font-semibold text-red-600">Remove QR</button>}
                <span className="text-[10px] text-gray-400">PNG, JPG or WEBP, up to 15 MB</span>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-gray-200">
            <label className="block text-sm font-semibold text-gray-700 mb-1">Verification Documents</label>
            <p className="text-[10px] text-gray-400 mb-3">Locked for the vendor once approved — editable here at any time.</p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
              <div>
                <label className="block text-xs text-gray-600 mb-1.5">Name as on Aadhar</label>
                <input
                  type="text"
                  value={docEditForm.aadharName || ''}
                  onChange={(e) => setDocEditForm(prev => ({ ...prev, aadharName: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-600 mb-1.5">Aadhar Number</label>
                <input
                  type="text"
                  maxLength={12}
                  value={docEditForm.aadharNumber || ''}
                  onChange={(e) => setDocEditForm(prev => ({ ...prev, aadharNumber: e.target.value.replace(/\D/g, '').slice(0, 12) }))}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-600 mb-1.5">PAN Number</label>
                <input
                  type="text"
                  maxLength={10}
                  value={docEditForm.panNumber || ''}
                  onChange={(e) => setDocEditForm(prev => ({ ...prev, panNumber: e.target.value.toUpperCase().slice(0, 10) }))}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm uppercase focus:outline-none focus:ring-2 focus:ring-blue-400"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { field: 'profilePhoto', label: 'Profile Photo' },
                { field: 'aadharDocument', label: 'Aadhar Front' },
                { field: 'aadharBackDocument', label: 'Aadhar Back' },
                { field: 'panDocument', label: 'PAN Card' },
                { field: 'otherDocument1', label: 'Other Document 1' },
                { field: 'otherDocument2', label: 'Other Document 2' },
                { field: 'otherDocument3', label: 'Other Document 3' },
                { field: 'otherDocument4', label: 'Other Document 4' },
                { field: 'gstCertificate', label: 'GST Certificate' }
              ].map(({ field, label }) => {
                const value = docEditForm[field];
                return (
                  <div key={field}>
                    <label className="block text-xs text-gray-600 mb-2">{label}</label>
                    {value ? (
                      <div
                        onClick={() => setPreviewDoc({ url: value, title: `${label} (Vendor Settings)`, filename: field })}
                        className="w-full h-40 rounded-lg overflow-hidden border-2 border-gray-200 hover:border-blue-400 cursor-pointer group relative bg-gray-50 flex items-center justify-center"
                        title="Click to view full document"
                      >
                        {isPdfDocument(value) ? (
                          <div className="flex flex-col items-center justify-center p-3 text-red-600 bg-red-50/50 w-full h-full">
                            <FiFileText className="w-8 h-8 mb-1" />
                            <span className="text-xs font-bold text-gray-800">PDF Document</span>
                            <span className="text-[10px] text-red-500 font-semibold mt-0.5">Tap to View</span>
                          </div>
                        ) : (
                          <img src={value} alt={label} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" />
                        )}
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-white text-xs font-bold backdrop-blur-[1px]">
                          <FiEye className="w-4 h-4" /> View
                        </div>
                      </div>
                    ) : (
                      <div className="w-full h-40 rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 flex items-center justify-center text-xs text-gray-400">
                        Not uploaded
                      </div>
                    )}
                    <label className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600 hover:text-blue-700 cursor-pointer">
                      <FiEdit className="w-3.5 h-3.5" />
                      {value ? 'Replace' : 'Upload'}
                      <input type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => handleDocFileChange(e, field)} />
                    </label>
                  </div>
                );
              })}
            </div>
          </div>

          {editFormError && (
            <div role="alert" className="text-sm font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3" style={{ overflowWrap: 'anywhere' }}>
              📍 {editFormError}
            </div>
          )}

          <div className="flex gap-3 pt-4 border-t border-gray-200">
            <button
              type="button"
              disabled={submittingEdit}
              onClick={() => setIsEditModalOpen(false)}
              className="flex-1 px-4 py-2 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submittingEdit}
              onClick={handleUpdateVendor}
              className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {submittingEdit ? (
                <>
                  <FiLoader className="w-4 h-4 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save Changes'
              )}
            </button>
          </div>
        </div>
      </Modal>

      {/* Activate / Deactivate confirmation */}
      <Modal
        isOpen={!!toggleConfirmVendor}
        onClose={() => !togglingVendorId && setToggleConfirmVendor(null)}
        title={toggleConfirmVendor?.isActive !== false ? 'Deactivate Vendor' : 'Activate Vendor'}
        size="sm"
      >
        {toggleConfirmVendor && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600 leading-relaxed">
              {toggleConfirmVendor.isActive !== false ? (
                <>
                  Deactivate <span className="font-bold text-gray-900">{toggleConfirmVendor.name}</span>?
                  They will be <span className="font-semibold text-red-600">forced offline</span> in their app immediately.
                </>
              ) : (
                <>
                  Activate <span className="font-bold text-gray-900">{toggleConfirmVendor.name}</span>?
                  They will be able to go <span className="font-semibold text-green-600">online</span> in their app again.
                </>
              )}
            </p>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setToggleConfirmVendor(null)}
                disabled={!!togglingVendorId}
                className="flex-1 px-4 py-2.5 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition-colors disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleToggleActiveConfirm}
                disabled={!!togglingVendorId}
                className={`flex-1 px-4 py-2.5 text-white rounded-xl font-semibold transition-colors disabled:opacity-60 flex items-center justify-center gap-2 ${toggleConfirmVendor.isActive !== false
                  ? 'bg-orange-500 hover:bg-orange-600'
                  : 'bg-green-600 hover:bg-green-700'
                  }`}
              >
                {togglingVendorId === toggleConfirmVendor.id ? (
                  <>
                    <FiLoader className="w-4 h-4 animate-spin" />
                    Updating...
                  </>
                ) : (
                  toggleConfirmVendor.isActive !== false ? 'Deactivate' : 'Activate'
                )}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add New Vendor Modal */}
      <Modal
        isOpen={isAddModalOpen}
        onClose={() => {
          if (!submittingAdd) {
            setIsAddModalOpen(false);
          }
        }}
        title="Add New Vendor"
        size="lg"
      >
        <form onSubmit={handleAddVendorSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Owner Name */}
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                Owner Full Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="Enter vendor owner name"
                value={addFormData.name}
                onChange={(e) => setAddFormData(prev => ({ ...prev, name: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none"
              />
            </div>

            {/* Phone Number */}
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                Phone Number <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="10-digit mobile number"
                value={addFormData.phone}
                onChange={(e) => setAddFormData(prev => ({ ...prev, phone: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none"
              />
            </div>

            {/* Email */}
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                Email Address
              </label>
              <input
                type="email"
                placeholder="vendor@example.com"
                value={addFormData.email}
                onChange={(e) => setAddFormData(prev => ({ ...prev, email: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none"
              />
            </div>

            {/* Business Name */}
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                Business / Agency Name
              </label>
              <input
                type="text"
                placeholder="Business name"
                value={addFormData.businessName}
                onChange={(e) => setAddFormData(prev => ({ ...prev, businessName: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none"
              />
            </div>

            {/* Vendor Type */}
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                Tax Registration Type
              </label>
              <select
                value={addFormData.vendorType}
                onChange={(e) => setAddFormData(prev => ({ ...prev, vendorType: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none"
              >
                <option value="unregistered">Unregistered</option>
                <option value="registered">Registered (GST)</option>
                <option value="composite">Composite Scheme</option>
              </select>
            </div>

            {/* GSTIN */}
            {addFormData.vendorType !== 'unregistered' && (
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                  GSTIN
                </label>
                <input
                  type="text"
                  placeholder="22AAAAA0000A1Z5"
                  value={addFormData.gstin}
                  onChange={(e) => setAddFormData(prev => ({ ...prev, gstin: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none uppercase"
                />
              </div>
            )}

            {/* Assigned Zone */}
            <div className="col-span-1 sm:col-span-2">
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                Assign City / Operating Zone
              </label>
              <select
                value={addFormData.zoneId}
                onChange={(e) => setAddFormData(prev => ({ ...prev, zoneId: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none"
              >
                <option value="">-- Select Zone / City --</option>
                {zones.map(z => (
                  <option key={z._id} value={z._id}>{z.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Service Categories Selection */}
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-2">
              Service Categories
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto p-2 border border-gray-200 rounded-lg bg-gray-50">
              {categories.map(cat => {
                const isSelected = addFormData.service.includes(cat._id);
                return (
                  <label
                    key={cat._id}
                    className={`flex items-center gap-2 p-2 rounded-lg border text-xs cursor-pointer transition-all ${
                      isSelected ? 'bg-green-50 border-green-300 text-green-800 font-semibold' : 'bg-white border-gray-200 text-gray-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setAddFormData(prev => ({ ...prev, service: [...prev.service, cat._id] }));
                        } else {
                          setAddFormData(prev => ({ ...prev, service: prev.service.filter(id => id !== cat._id) }));
                        }
                      }}
                      className="rounded text-green-600 focus:ring-green-500"
                    />
                    <span className="truncate">{cat.name || cat.title}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Training & Verification Flow Notice */}
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-start gap-2">
            <span className="text-base leading-none">ℹ️</span>
            <div>
              <p className="font-bold mb-0.5">Standard Onboarding Flow:</p>
              <p className="text-blue-800 text-[11px] leading-relaxed">
                Vendor will be created in <strong>Signup / Verification Pending</strong> state. When the vendor logs into their App, they will complete the <strong>Training Video & Quiz</strong> and select a <strong>Subscription Plan</strong> before receiving customer bookings.
              </p>
            </div>
          </div>

          {/* Buttons */}
          <div className="flex gap-3 pt-4 border-t border-gray-200">
            <button
              type="button"
              onClick={() => setIsAddModalOpen(false)}
              disabled={submittingAdd}
              className="flex-1 px-4 py-2 bg-gray-100 text-gray-700 rounded-xl font-semibold text-xs hover:bg-gray-200 transition-colors disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingAdd}
              className="flex-1 px-4 py-2 bg-green-600 text-white rounded-xl font-semibold text-xs hover:bg-green-700 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {submittingAdd ? (
                <>
                  <FiLoader className="w-4 h-4 animate-spin" />
                  Creating Vendor...
                </>
              ) : (
                'Create Vendor'
              )}
            </button>
          </div>
        </form>
      </Modal>

      {/* Admin-only strike form */}
      <Modal
        isOpen={Boolean(strikeModalVendor)}
        onClose={() => {
          if (strikeSubmitting) return;
          setStrikeModalVendor(null);
          setStrikeReason('');
        }}
        title="Add Vendor Strike"
        size="sm"
      >
        {strikeModalVendor && (
          <form onSubmit={handleAddStrike} className="space-y-4">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2">
              <FiAlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-bold text-amber-900">{strikeModalVendor.name}</p>
                <p className="text-xs text-amber-700">Current strikes: {strikeModalVendor.strikeCount || 0}</p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">Reason (Optional)</label>
              <textarea
                value={strikeReason}
                onChange={(e) => setStrikeReason(e.target.value.slice(0, 500))}
                rows={4}
                maxLength={500}
                placeholder="Optionally explain why this strike is being issued..."
                className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none resize-none"
              />
              <p className="text-[10px] text-gray-400 text-right mt-1">{strikeReason.length}/500</p>
            </div>
            <p className="text-xs text-gray-500">The reason and issue date will be visible to the vendor on their Profile page.</p>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                disabled={strikeSubmitting}
                onClick={() => { setStrikeModalVendor(null); setStrikeReason(''); }}
                className="flex-1 px-4 py-2.5 bg-gray-100 text-gray-700 rounded-xl font-bold text-sm disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={strikeSubmitting}
                className="flex-1 px-4 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-sm disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {strikeSubmitting ? <FiLoader className="w-4 h-4 animate-spin" /> : <FiAlertTriangle className="w-4 h-4" />}
                {strikeSubmitting ? 'Adding...' : 'Add Strike'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Fullscreen Document (Image & PDF) Viewer Modal */}
      <DocumentViewerModal
        isOpen={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        doc={previewDoc}
      />

      {/* Vendor Subscription Modal (Assign Plan / Extend Expiry) */}
      <VendorSubscriptionModal
        isOpen={isSubscriptionModalOpen}
        onClose={() => setIsSubscriptionModalOpen(false)}
        vendor={subscriptionModalVendor}
        initialTab={subscriptionModalTab}
        onSuccess={handleSubscriptionSuccess}
      />
    </div>
  );
};

export default AllVendors;

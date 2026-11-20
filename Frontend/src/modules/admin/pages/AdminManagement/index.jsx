import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { FiPlus, FiEdit, FiTrash2, FiX, FiCheck, FiShield, FiMapPin, FiUser, FiAlertCircle, FiClock, FiCheckCircle, FiXCircle, FiEye, FiEyeOff, FiFilter, FiLayers, FiTag, FiZap, FiHome, FiUsers, FiBriefcase, FiPackage, FiShoppingBag, FiCreditCard, FiGrid, FiHelpCircle, FiSettings, FiFileText } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import adminManagementService from '../../../../services/adminManagementService';
import * as vendorService from '../../services/vendorService';
import { categoryService, zoneService } from '../../../../services/catalogService';
import roleService from '../../services/roleService';
import RolesPermissions from './RolesPermissions';
import ActivityLogs from '../ActivityLogs';

const ZONE_SCOPE_LABEL = { all: 'All zones', assigned: 'Selected zones', none: 'No zone data' };
const isSuperRole = (r) => r === 'SUPER_ADMIN' || r === 'super_admin';

const MODULE_SECTIONS = [
  {
    section: 'MAIN',
    title: 'Main Dashboard',
    desc: 'Allows access to the main dashboard to view statistics and booking counts.',
    icon: FiHome,
    iconBg: 'bg-blue-100/70',
    iconColor: 'text-blue-600',
    modules: [
      { key: 'view_dashboard', label: 'Dashboard' }
    ]
  },
  {
    section: 'USER MANAGEMENT',
    title: 'User Management',
    desc: 'Allows viewing customers, their booking history, and referral settings.',
    icon: FiUsers,
    iconBg: 'bg-blue-100/70',
    iconColor: 'text-blue-600',
    modules: [
      { 
        key: 'view_users', 
        label: 'Users',
        children: [
          { key: 'view_users_all', label: 'All Registered Customers' },
          { key: 'view_search_details', label: 'Search Details' },
          { key: 'view_users_bookings', label: 'Customer Bookings History' },
          { key: 'view_users_analytics', label: 'Customer Analytics' },
          { key: 'view_users_referrals', label: 'Customer Referral Settings' }
        ]
      }
    ]
  },
  {
    section: 'ZONE MANAGEMENT',
    title: 'Zone Management',
    desc: 'Allows viewing and managing service zones and area coverage.',
    icon: FiMapPin,
    iconBg: 'bg-emerald-100/70',
    iconColor: 'text-emerald-600',
    modules: [
      { key: 'view_zone_management', label: 'Zone Management' },
      { key: 'view_heatmap', label: 'Coverage Heatmap' }
    ]
  },
  {
    section: 'VENDOR MANAGEMENT',
    title: 'Vendor Management',
    desc: 'Allows viewing and managing the vendor list, their wallets, and analytics.',
    icon: FiBriefcase,
    iconBg: 'bg-amber-100/70',
    iconColor: 'text-amber-600',
    modules: [
      { 
        key: 'view_vendors', 
        label: 'Vendors',
        children: [
          { key: 'view_vendors_all', label: 'All Vendors List' },
          { key: 'view_vendors_zone', label: "Vendor's Zone / Map View" },
          { key: 'view_vendors_manual', label: 'Manual Vendor Assignment' },
          { key: 'view_vendors_bookings', label: 'Vendor Bookings Ledger' },
          { key: 'view_vendors_analytics', label: 'Vendor Performance Analytics' },
          { key: 'view_vendors_police', label: 'Police Verification Status' },
          { key: 'view_vendors_incentives', label: 'Vendor Incentives Scheme' },
          { key: 'view_vendors_wallets', label: 'Vendor Wallets & Adjustments' }
        ]
      },
      { key: 'view_vendor_leaderboard', label: 'Vendor Leaderboard' },
      { key: 'view_vendor_dashboard', label: 'Vendor Dashboard' },
      { key: 'view_subscriptions', label: 'Vendor Subscriptions' },
      { key: 'view_vendor_requests', label: 'Vendor Requests' },
      { key: 'view_vendor_offline_requests', label: 'Vendor Offline Requests' },
      { key: 'view_level_settings', label: 'Level Settings' }
    ]
  },
  {
    section: 'WORKER MANAGEMENT',
    title: 'Worker Management',
    desc: 'Allows viewing workers, managing their jobs, and processing worker payments.',
    icon: FiUser,
    iconBg: 'bg-cyan-100/70',
    iconColor: 'text-cyan-600',
    modules: [
      { 
        key: 'view_workers', 
        label: 'Workers',
        children: [
          { key: 'view_workers_all', label: 'All Workers List' },
          { key: 'view_workers_jobs', label: 'Worker Jobs History' },
          { key: 'view_workers_analytics', label: 'Worker Performance Analytics' },
          { key: 'view_workers_payments', label: 'Worker Payments & Ledgers' }
        ]
      }
    ]
  },
  {
    section: 'CENTRALIZED LIBRARY',
    title: 'Centralized Library',
    desc: 'Allows managing extra service add-ons and parts catalogs.',
    icon: FiPackage,
    iconBg: 'bg-indigo-100/70',
    iconColor: 'text-indigo-600',
    modules: [
      { key: 'view_vendor_services', label: 'Add-on Library' }
    ]
  },
  {
    section: 'SHOP OWNER MANAGEMENT',
    title: 'Shop Owner Management',
    desc: 'Allows viewing and managing registered shop owners and referral settings.',
    icon: FiShoppingBag,
    iconBg: 'bg-teal-100/70',
    iconColor: 'text-teal-600',
    modules: [
      { key: 'view_shop_owners', label: 'Shop Owners' }
    ]
  },
  {
    section: 'BOOKING MANAGEMENT',
    title: 'Booking Management',
    desc: 'Allows viewing, tracking, and manually assigning vendors to bookings.',
    icon: FiShoppingBag,
    iconBg: 'bg-rose-100/70',
    iconColor: 'text-rose-600',
    modules: [
      { 
        key: 'view_bookings', 
        label: 'Bookings',
        children: [
          { key: 'view_bookings_all', label: 'All Bookings Console' },
          { key: 'view_bookings_tracking', label: 'Real-time Booking Tracking' },
          { key: 'view_bookings_notifications', label: 'Booking Push Notifications' },
          { key: 'view_bookings_instant', label: 'Instant Booking Settings' }
        ]
      }
    ]
  },
  {
    section: 'FINANCIAL MANAGEMENT',
    title: 'Financial Management',
    desc: 'Allows viewing payment transactions, settlements, and financial setup.',
    icon: FiCreditCard,
    iconBg: 'bg-emerald-100/70',
    iconColor: 'text-emerald-600',
    modules: [
      { 
        key: 'view_payments', 
        label: 'Payments',
        children: [
          { key: 'view_payments_overview', label: 'Payment Overview Stats' },
          { key: 'view_payments_users', label: 'Customer Payment Logs' },
          { key: 'view_payments_workers', label: 'Worker Payout Records' },
          { key: 'view_payments_vendors', label: 'Vendor Payout Records' },
          { key: 'view_payments_revenue', label: 'Admin Net Revenue Reports' },
          { key: 'view_payments_reports', label: 'Standard Payment Statements' },
          { key: 'view_payments_tds', label: 'TDS report' }
        ]
      },
      { key: 'view_settlements', label: 'Settlements' },
      { key: 'view_financial_info', label: 'Financial Info' },
      { key: 'view_credit_packages', label: 'Credit Packages' }
    ]
  },
  {
    section: 'CATALOG MANAGEMENT',
    title: 'Catalog Management',
    desc: 'Allows managing homepage categories, service templates, and booking flows.',
    icon: FiGrid,
    iconBg: 'bg-purple-100/70',
    iconColor: 'text-purple-600',
    modules: [
      { key: 'manage_homepage', label: 'Home Management' },
      { key: 'propose_categories', label: 'Management' },
      { key: 'view_package_based', label: 'Package based' },
      { key: 'view_painting', label: 'Painting' }
    ]
  },
  {
    section: 'BUSINESS & PROMOTIONS',
    title: 'Business & Promotions',
    desc: 'Allows creating and managing promotional banners, promo codes, and vouchers.',
    icon: FiTag,
    iconBg: 'bg-pink-100/70',
    iconColor: 'text-pink-600',
    modules: [
      { key: 'manage_banners', label: 'Offer Banners' },
      { key: 'manage_promos', label: 'Promo Codes' },
      { key: 'manage_gift_vouchers', label: 'Gift Vouchers' },
      { key: 'manage_notifications', label: 'Notifications' },
      { key: 'view_commissions', label: 'Commission' },
      { key: 'manage_plans', label: 'Plans' }
    ]
  },
  {
    section: 'SUPPORT & REVIEWS',
    title: 'Support & Reviews',
    desc: 'Allows managing customer reviews, support tickets, and live SOS alerts.',
    icon: FiHelpCircle,
    iconBg: 'bg-sky-100/70',
    iconColor: 'text-sky-600',
    modules: [
      { key: 'view_reviews', label: 'Reviews' },
      { key: 'manage_training', label: 'Training' },
      { key: 'manage_support', label: 'Support' },
      { key: 'view_help_categories', label: 'Help Categories' },
      { key: 'view_sos_alerts', label: 'SOS Alerts' },
      { key: 'view_user_tickets', label: 'User Tickets' }
    ]
  },
  {
    section: 'SYSTEM MANAGEMENT',
    title: 'System Management',
    desc: 'Allows downloading reports, viewing settings, and monitoring accounts.',
    icon: FiSettings,
    iconBg: 'bg-slate-100',
    iconColor: 'text-slate-600',
    modules: [
      { 
        key: 'view_reports', 
        label: 'Reports',
        children: [
          { key: 'view_reports_revenue', label: 'Download Revenue Reports' },
          { key: 'view_reports_bookings', label: 'Download Booking Reports' },
          { key: 'view_reports_payments', label: 'Download Payment Reports' },
          { key: 'view_reports_tds', label: 'Download TDS Report' }
        ]
      },
      { key: 'manage_settings', label: 'Settings' },
      { key: 'manage_dev_settings', label: 'Dev Settings' },
      { key: 'view_deleted_accounts', label: 'Deleted Accounts' }
    ]
  },
  {
    section: 'SITE CONTENT',
    title: 'Site Content',
    desc: 'Allows managing about page content, cancellation policies, and privacy terms.',
    icon: FiFileText,
    iconBg: 'bg-violet-100/70',
    iconColor: 'text-violet-600',
    modules: [
      { key: 'manage_about_page', label: 'About Page Content' },
      { key: 'manage_cancellation_policy', label: 'Cancellation Policy' },
      { key: 'manage_privacy_policy', label: 'Privacy & Data' }
    ]
  }
];

const PERMISSION_KEYS = MODULE_SECTIONS.flatMap(s => s.modules);

// Checking a parent (e.g. "View Vendors") is supposed to grant every one of its sub-items too
// (they're no longer individually toggleable — see the Module Permissions render below). This
// guarantees that whenever a parent key is present, its full set of children is present with
// it, both when loading an existing admin's saved permissions and right before saving —
// otherwise a partially-saved parent-only record (e.g. from before this rule existed) would
// display every child as checked without that actually being what gets persisted.
const expandPermissions = (keys) => {
  const set = new Set(keys);
  PERMISSION_KEYS.forEach(perm => {
    if (perm.children && set.has(perm.key)) {
      perm.children.forEach(c => set.add(c.key));
    }
  });
  return Array.from(set);
};

const REQUEST_TYPE_LABELS = {
  category: '📁 Category',
  brand: '🏷️ Brand',
  pricing_override: '💰 Pricing Override',
  banner: '🖼️ Banner',
  homepage_content: '🏠 Homepage Content',
  vendor_approval: '✅ Vendor Approval',
  delete_vendor: '🗑️ Vendor Deletion'
};

const REQUEST_TYPE_ICONS = {
  category: <FiLayers className="text-blue-500" />,
  brand: <FiTag className="text-indigo-500" />,
  vendor_approval: <FiCheckCircle className="text-emerald-500" />,
  delete_vendor: <FiTrash2 className="text-red-500" />
};

const emptyForm = {
  name: '', email: '', password: '',
  role: 'ZONE_ADMIN',
  // Roles & Permissions: the Role decides pages/actions and the zone rule; zones are picked below
  roleId: '',
  assignedCities: [],
  assignedZones: [],
  permissions: [],
  assignedVendors: [],
  canApproveVendors: false,
  canApproveWorkers: false,
  // Zone Admin Access Mode: VIEW (Read-Only), EDIT (View & Edit), DELETE (View & Delete), FULL (View, Edit & Delete)
  zoneAccessMode: 'FULL',
  canEdit: true,
  canDelete: true,
  // Booking Control OFF (default): bookings in this admin's zone auto-assign to a vendor as
  // today. ON: every booking in this admin's zone routes to their manual-assign queue instead.
  bookingControlEnabled: false,
  // Approval Control OFF (default): this admin's approval-gated actions (vendor approval, KYC,
  // category/brand proposals, vendor deletion) go to Super Admin for review, as today. ON:
  // those actions apply immediately.
  approvalControlEnabled: false
};

// Small reusable ON/OFF toggle switch (used by Booking Control / Approval Control below).
const ToggleSwitch = ({ checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${checked ? 'bg-indigo-600' : 'bg-gray-300'}`}
  >
    <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : 'translate-x-1'}`} />
  </button>
);

const AdminManagement = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [admins, setAdmins] = useState([]);
  const [zones, setZones] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('admins'); // 'admins' | 'requests' | 'roles' | 'logs'
  const [roles, setRoles] = useState([]);
  const [roleCreateRequest, setRoleCreateRequest] = useState(0);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
  const [rolePreset, setRolePreset] = useState('CITY_ADMIN');
  const [saving, setSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [vendorSearch, setVendorSearch] = useState('');
  const [vendorFilterTab, setVendorFilterTab] = useState('all'); // 'all' | 'zone'

  // Pending Proposals tab — this is now the single place for reviewing zone-admin approval
  // requests (the standalone Approval Dashboard page was a duplicate of this and was removed).
  const [approvalFilter, setApprovalFilter] = useState('all'); // 'all' | 'pending' | 'approved' | 'rejected'
  const [rejectingRequest, setRejectingRequest] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [approvalActionLoading, setApprovalActionLoading] = useState(false);

  useEffect(() => {
    loadAll();
  }, []);

  // Sync tab with URL
  useEffect(() => {
    if (location.pathname.includes('/roles')) {
      setActiveTab('roles');
    } else if (location.pathname.includes('/logs')) {
      setActiveTab('logs');
    } else if (location.pathname.includes('/proposals')) {
      setActiveTab('requests');
    } else {
      setActiveTab('admins');
    }
  }, [location.pathname]);

  const loadAll = async () => {
    setLoading(true);
    
    // Load Admins
    try {
      const adminRes = await adminManagementService.getAllAdmins();
      if (adminRes.success) setAdmins(adminRes.data);
    } catch (err) {
      console.error('Error loading admins:', err);
      toast.error('Error loading admins: ' + (err.message || 'Unknown'));
    }

    // Load Roles
    try {
      const roleRes = await roleService.getAll();
      if (roleRes.success) setRoles(roleRes.data || []);
    } catch (err) {
      console.error('Error loading roles:', err);
    }

    // Load Zones
    try {
      const zoneRes = await zoneService.getAll();
      if (zoneRes?.success) setZones(zoneRes.zones || []);
    } catch (err) {
      console.error('Error loading zones:', err);
    }

    // Load Requests
    try {
      const requestRes = await adminManagementService.getCityAdminRequests();
      if (requestRes.success) setRequests(requestRes.data);
    } catch (err) {
      console.error('Error loading requests:', err);
    }

    // Load Vendors
    try {
      const vendorRes = await vendorService.getAllVendors({ limit: 1000 });
      if (vendorRes?.success) setVendors(vendorRes.data);
    } catch (err) {
      console.error('Error loading vendors:', err);
    }

    setLoading(false);
  };

  const openCreate = () => {
    setFormData(emptyForm);
    setRolePreset('ZONE_ADMIN');
    setEditingAdmin(null);
    setShowCreateModal(true);
  };

  const openEdit = (admin) => {
    setEditingAdmin(admin);
    setRolePreset(isSuperRole(admin.role) ? 'SUPER_ADMIN' : 'ZONE_ADMIN');
    
    // Derive mode if not explicitly saved
    const derivedMode = admin.zoneAccessMode || (
      admin.canEdit === false && admin.canDelete === false ? 'VIEW' :
      admin.canEdit === true && admin.canDelete === false ? 'EDIT' :
      admin.canEdit === false && admin.canDelete === true ? 'DELETE' : 'FULL'
    );

    setFormData({
      name: admin.name,
      email: admin.email,
      password: '',
      role: admin.role,
      roleId: admin.roleId ? (typeof admin.roleId === 'object' ? admin.roleId._id : admin.roleId) : '',
      assignedCities: (admin.assignedCities || []).map(c => typeof c === 'object' ? c._id : c),
      assignedZones: (admin.assignedZones || []).map(z => typeof z === 'object' ? z._id : z),
      // Load exactly what's saved — do NOT auto-expand to children. A parent key being present
      // no longer implies every child is granted (children are individually toggleable below),
      // so expanding here would make the modal show children as checked that were never granted.
      permissions: (admin.permissions || []).filter(p => p.enabled).map(p => p.key),
      assignedVendors: (admin.assignedVendors || []).map(v => typeof v === 'object' ? v._id : v),
      canApproveVendors: admin.canApproveVendors || false,
      canApproveWorkers: admin.canApproveWorkers || false,
      zoneAccessMode: derivedMode,
      canEdit: derivedMode === 'EDIT' || derivedMode === 'FULL',
      canDelete: derivedMode === 'DELETE' || derivedMode === 'FULL',
      bookingControlEnabled: admin.bookingControlEnabled || false,
      approvalControlEnabled: admin.approvalControlEnabled || false
    });
    setShowCreateModal(true);
  };

  const handleSave = async () => {
    if (!formData.name || !formData.email) {
      toast.error('Name and Email are required.');
      return;
    }
    if (!editingAdmin && !formData.password) {
      toast.error('Password is required for new admins.');
      return;
    }
    if (!isSuperRole(formData.role) && !formData.roleId && !(editingAdmin && !editingAdmin.roleId)) {
      toast.error('Choose a role for this admin.');
      return;
    }

    setSaving(true);
    try {
      const withRole = !isSuperRole(formData.role) && !!formData.roleId;
      const payload = {
        name: formData.name,
        email: formData.email,
        role: formData.role,
        assignedCities: formData.assignedCities,
        assignedZones: formData.assignedZones,
        // zoneId is the admin's primary/working zone — default to the first assigned zone so
        // the backend's single-zone lookups (e.g. Booking Control) have something to match on.
        zoneId: formData.assignedZones?.[0] || null,
        assignedVendors: formData.assignedVendors,
        // Save exactly what's checked — no auto-expansion to children. Checking a parent module
        // (e.g. "Vendors") only grants that module's own base permission; each sub-item (Manual
        // Assignment, Vendor Bookings, etc.) must be checked individually to be granted.
        permissions: formData.permissions,
        canApproveVendors: formData.canApproveVendors,
        canApproveWorkers: formData.canApproveWorkers,
        zoneAccessMode: formData.zoneAccessMode,
        canEdit: formData.zoneAccessMode === 'VIEW' ? false : (formData.zoneAccessMode === 'EDIT' || formData.zoneAccessMode === 'FULL'),
        canDelete: formData.zoneAccessMode === 'VIEW' ? false : (formData.zoneAccessMode === 'DELETE' || formData.zoneAccessMode === 'FULL'),
        bookingControlEnabled: formData.bookingControlEnabled,
        approvalControlEnabled: formData.approvalControlEnabled,
        roleId: isSuperRole(formData.role) ? null : (formData.roleId || null)
      };
      // with a role, zones and rights come from the role — don't send the old per-admin fields
      if (withRole) {
        ['assignedCities', 'assignedZones', 'zoneId', 'assignedVendors', 'permissions', 'canApproveVendors', 'canApproveWorkers',
          'zoneAccessMode', 'canEdit', 'canDelete', 'bookingControlEnabled', 'approvalControlEnabled'].forEach(k => { delete payload[k]; });
      }
      if (formData.password) payload.password = formData.password;

      let res;
      if (editingAdmin) {
        res = await adminManagementService.updateAdmin(editingAdmin._id, payload);
      } else {
        res = await adminManagementService.createAdmin(payload);
      }

      if (res.success) {
        toast.success(editingAdmin ? 'Zone Admin updated!' : 'Zone Admin created!');
        setShowCreateModal(false);
        loadAll();
      } else {
        toast.error(res.message || 'Failed to save.');
      }
    } catch (err) {
      const errMsg = err.response?.data?.message || err.response?.data?.errors?.[0]?.msg || 'Error saving admin.';
      toast.error(errMsg);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (admin) => {
    // Optimistic UI state update
    setAdmins(prev => prev.map(a => a._id === admin._id ? { ...a, isActive: !a.isActive } : a));
    try {
      const res = await adminManagementService.toggleAdminStatus(admin._id);
      if (res.success) {
        toast.success(`Admin ${res.data?.isActive ? 'activated' : 'deactivated'}`);
        loadAll();
      } else {
        toast.error(res.message || 'Failed to toggle status.');
        loadAll();
      }
    } catch (err) {
      console.error('Toggle status error:', err);
      toast.error(err.response?.data?.message || 'Failed to toggle status.');
      loadAll();
    }
  };

  const handleDelete = async (admin) => {
    if (!window.confirm(`Delete "${admin.name}"? This cannot be undone.`)) return;
    try {
      const res = await adminManagementService.deleteAdmin(admin._id);
      if (res.success) {
        toast.success('Admin deleted.');
        loadAll();
      }
    } catch (err) {
      toast.error('Failed to delete admin.');
    }
  };

  const handleApproveRequest = async (req) => {
    if (!window.confirm('Are you sure you want to approve this proposal?')) return;
    try {
      setApprovalActionLoading(true);
      const res = await adminManagementService.approveRequest(req._id);
      if (res.success) {
        toast.success(res.message || 'Proposal approved and executed successfully!');
        loadAll();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to approve request.');
    } finally {
      setApprovalActionLoading(false);
    }
  };

  const openRejectModal = (req) => {
    setRejectingRequest(req);
    setRejectReason('');
    setIsRejectModalOpen(true);
  };

  const handleRejectRequest = async () => {
    if (!rejectReason.trim()) {
      toast.error('Please provide a reason for rejection.');
      return;
    }
    try {
      setApprovalActionLoading(true);
      const res = await adminManagementService.rejectRequest(rejectingRequest._id, rejectReason);
      if (res.success) {
        toast.success('Proposal request rejected.');
        setIsRejectModalOpen(false);
        setRejectReason('');
        setRejectingRequest(null);
        loadAll();
      }
    } catch (err) {
      toast.error('Failed to reject request.');
    } finally {
      setApprovalActionLoading(false);
    }
  };

  const handleSelectAllModules = () => {
    const allParentKeys = PERMISSION_KEYS.map(p => p.key);
    const allExpanded = expandPermissions(allParentKeys);
    setFormData(prev => ({
      ...prev,
      permissions: allExpanded
    }));
  };

  const handleDeselectAllModules = () => {
    setFormData(prev => ({
      ...prev,
      permissions: []
    }));
  };

  const toggleSection = (sectionModules) => {
    const sectionKeys = sectionModules.map(m => m.key);
    const allSectionChecked = sectionKeys.every(k => formData.permissions.includes(k));
    
    setFormData(prev => {
      let newPerms;
      if (allSectionChecked) {
        const allChildKeys = sectionModules.flatMap(m => (m.children || []).map(c => c.key));
        const toRemove = new Set([...sectionKeys, ...allChildKeys]);
        newPerms = prev.permissions.filter(k => !toRemove.has(k));
      } else {
        const toAdd = expandPermissions(sectionKeys);
        newPerms = Array.from(new Set([...prev.permissions, ...toAdd]));
      }
      return { ...prev, permissions: newPerms };
    });
  };

  const togglePermission = (key) => {
    setFormData(prev => {
      const hasKey = prev.permissions.includes(key);
      const configItem = PERMISSION_KEYS.find(p => p.key === key);
      
      let newPerms = [...prev.permissions];
      
      if (configItem && configItem.children) {
        const childKeys = configItem.children.map(c => c.key);
        if (hasKey) {
          // Unchecking the parent module removes access to it and every one of its sub-items —
          // a sub-item checkbox with no parent access would be meaningless.
          newPerms = newPerms.filter(k => k !== key && !childKeys.includes(k));
        } else {
          // Checking the parent only grants that module's own base permission (e.g. the main
          // "Vendors" list). It does NOT auto-grant its sub-items (Manual Assignment, Vendor
          // Bookings, etc.) — those are separately, individually checked below.
          newPerms = [...newPerms, key];
        }
      } else {
        // Child key or standard key
        if (hasKey) {
          newPerms = newPerms.filter(k => k !== key);
          // Parent is left checked even if this was its last remaining checked child — the
          // parent stands for its own base permission and shouldn't be silently revoked.
        } else {
          newPerms = [...newPerms, key];
          // If checking a child, ensure its parent is also checked (a sub-item is meaningless
          // without base access to the module it belongs to).
          const parentItem = PERMISSION_KEYS.find(p => p.children && p.children.some(c => c.key === key));
          if (parentItem && !newPerms.includes(parentItem.key)) {
            newPerms.push(parentItem.key);
          }
        }
      }
      return {
        ...prev,
        permissions: newPerms
      };
    });
  };

  const toggleVendor = (vendorId) => {
    setFormData(prev => ({
      ...prev,
      assignedVendors: prev.assignedVendors.includes(vendorId)
        ? prev.assignedVendors.filter(v => v !== vendorId)
        : [...prev.assignedVendors, vendorId]
    }));
  };

  const toggleZone = (zoneId) => {
    setFormData(prev => ({
      ...prev,
      assignedZones: prev.assignedZones.includes(zoneId)
        ? prev.assignedZones.filter(z => z !== zoneId)
        : [...prev.assignedZones, zoneId]
    }));
  };

  // A vendor belongs to a zone via its own zoneId (single) or zoneIds (array) — match either
  // against the admin's assignedZones. This replaced the old city-name-string matching, which
  // silently broke once the form stopped collecting Assigned Cities.
  const vendorInAssignedZones = (vendor) => {
    if (formData.assignedZones.length === 0) return true;
    const vendorZoneIds = [
      ...(vendor.zoneId ? [typeof vendor.zoneId === 'object' ? vendor.zoneId._id : vendor.zoneId] : []),
      ...((vendor.zoneIds || []).map(z => typeof z === 'object' ? z._id : z))
    ].map(id => id?.toString());
    return vendorZoneIds.some(id => formData.assignedZones.includes(id));
  };

  const handleSelectAllPlatformVendors = () => {
    const allIds = vendors.map(v => v._id);
    if (formData.assignedVendors.length === allIds.length) {
      setFormData(prev => ({ ...prev, assignedVendors: [] }));
    } else {
      setFormData(prev => ({ ...prev, assignedVendors: allIds }));
    }
  };

  const pendingRequests = requests.filter(r => r.status === 'pending');
  const formRole = roles.find(r => r._id === formData.roleId);
  // Zones now live on the Role. Zones / vendors are picked here only for an older admin kept without a role.
  const pickZones = !isSuperRole(formData.role) && !formData.roleId && !!editingAdmin && !editingAdmin.roleId;
  const roleZoneText = (r) => (r.zoneScope === 'assigned'
    ? ((r.zones || []).map(z => z.name || z).join(', ') || 'no zone picked')
    : ZONE_SCOPE_LABEL[r.zoneScope]);
  // the old per-admin switches only apply to an admin without a role
  const oldPermissions = pickZones;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Admin Management</p>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <FiShield className="text-blue-600" />
            {activeTab === 'roles' ? `Roles & Permissions (${roles.length})`
              : activeTab === 'requests' ? 'Pending Proposals'
                : activeTab === 'logs' ? 'Activity Logs'
                  : `Administrators (${admins.length})`}
            {activeTab === 'requests' && pendingRequests.length > 0 && (
              <span className="bg-red-500 text-white text-xs font-bold px-2 py-0.5 rounded-full">{pendingRequests.length} pending</span>
            )}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {activeTab === 'roles' ? 'What each role can see and do'
              : activeTab === 'requests' ? 'Changes zone admins sent for your approval'
                : activeTab === 'logs' ? 'What each zone admin opened, clicked and changed'
                  : 'Super Admins and zone admins, their zones and access'}
          </p>
        </div>
        {activeTab === 'logs' ? null : activeTab === 'roles' ? (
          <button
            onClick={() => setRoleCreateRequest(n => n + 1)}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-semibold hover:bg-blue-700 transition-colors"
          >
            <FiPlus /> Create Role
          </button>
        ) : (
          <button
            onClick={openCreate}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-semibold hover:bg-blue-700 transition-colors"
          >
            <FiPlus /> Create Admin
          </button>
        )}
      </div>


      {activeTab === 'roles' ? (
        <RolesPermissions editorRequest={roleCreateRequest} onEditorClosed={() => { setRoleCreateRequest(0); loadAll(); }} />
      ) : activeTab === 'logs' ? (
        <ActivityLogs embedded />
      ) : loading ? (
        <div className="text-center py-12 text-gray-500 text-sm">Loading...</div>
      ) : activeTab === 'admins' ? (
        /* Admin List */
        <div className="grid gap-4">
          {admins.map(admin => (
            <div key={admin._id} className="bg-white rounded-xl border border-gray-100 p-5 flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <FiUser className="text-blue-500" />
                  <span className="font-bold text-gray-900 text-sm">{admin.name}</span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${admin.role === 'SUPER_ADMIN' || admin.role === 'super_admin' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'}`}>
                    {admin.role === 'SUPER_ADMIN' || admin.role === 'super_admin'
                      ? 'Super Admin'
                      : admin.role === 'ZONE_ADMIN' || admin.role === 'zone_admin' || admin.role === 'CITY_ADMIN' || admin.role === 'city_admin'
                        ? 'Zone Admin'
                        : admin.role === 'SUPPORT_ADMIN' || admin.role === 'support_admin'
                          ? 'Support Admin'
                          : (admin.role || 'Admin').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${admin.isActive ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                    {admin.isActive ? 'Active' : 'Inactive'}
                  </span>
                  {!isSuperRole(admin.role) && admin.roleId && typeof admin.roleId === 'object' && (
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${admin.roleId.isActive === false ? 'bg-red-50 text-red-600 border border-red-200' : 'bg-indigo-50 text-indigo-700 border border-indigo-200'}`}>
                      <FiShield className="w-3 h-3" /> {admin.roleId.name}{admin.roleId.isActive === false ? ' (inactive)' : ''}{admin.roleId.zoneScope && admin.roleId.zoneScope !== 'assigned' ? ` · ${ZONE_SCOPE_LABEL[admin.roleId.zoneScope]}` : ''}
                    </span>
                  )}
                  {!isSuperRole(admin.role) && !admin.roleId && (
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                      admin.zoneAccessMode === 'VIEW' || (admin.canEdit === false && admin.canDelete === false)
                        ? 'bg-purple-100 text-purple-700 border border-purple-200'
                        : admin.zoneAccessMode === 'EDIT' || (admin.canEdit === true && admin.canDelete === false)
                        ? 'bg-blue-100 text-blue-700 border border-blue-200'
                        : admin.zoneAccessMode === 'DELETE' || (admin.canEdit === false && admin.canDelete === true)
                        ? 'bg-rose-100 text-rose-700 border border-rose-200'
                        : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                    }`}>
                      {admin.zoneAccessMode === 'VIEW' || (admin.canEdit === false && admin.canDelete === false) ? (
                        <><FiEye className="w-3 h-3" /> View Only</>
                      ) : admin.zoneAccessMode === 'EDIT' || (admin.canEdit === true && admin.canDelete === false) ? (
                        <><FiEdit className="w-3 h-3" /> Edit Only</>
                      ) : admin.zoneAccessMode === 'DELETE' || (admin.canEdit === false && admin.canDelete === true) ? (
                        <><FiTrash2 className="w-3 h-3" /> Delete Only</>
                      ) : (
                        <><FiZap className="w-3 h-3" /> Full Access</>
                      )}
                    </span>
                  )}
                  {admin.bookingControlEnabled && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">Booking Control ON</span>
                  )}
                  {admin.approvalControlEnabled && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">Approval Control ON</span>
                  )}
                </div>
                <p className="text-xs text-gray-500 mb-2">{admin.email}</p>

                {/* Wallet limit: how much of it this admin used and when it fills up again */}
                {admin.walletLimit && (() => {
                  const w = admin.walletLimit;
                  const pct = w.limit > 0 ? Math.min(100, Math.round((w.used / w.limit) * 100)) : 100;
                  const rs = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
                  return (
                    <div className="mb-2 max-w-md">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="font-semibold text-gray-700">Wallet limit {rs(w.limit)} <span className="font-normal text-gray-500">({w.periodLabel})</span></span>
                        <span className={w.left > 0 ? 'text-gray-600' : 'font-semibold text-red-600'}>{rs(w.used)} used · {rs(w.left)} left</span>
                      </div>
                      <div className="h-1.5 mt-1 rounded-full bg-gray-100 overflow-hidden">
                        <div className={`h-full rounded-full ${pct >= 100 ? 'bg-red-500' : pct >= 75 ? 'bg-amber-500' : 'bg-green-500'}`} style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        {w.resetsAt
                          ? `Fills up again to ${rs(w.limit)} on ${new Date(w.resetsAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`
                          : 'Overall limit: it does not fill up again. Above what is left, every change needs approval.'}
                      </p>
                    </div>
                  );
                })()}

                {/* Assigned Zones — the field that actually scopes this admin's data access */}
                <div className="flex flex-wrap gap-1 mb-2">
                  {(admin.assignedZones || []).map(zone => (
                    <span key={typeof zone === 'object' ? zone._id : zone} className="text-[10px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full flex items-center gap-1">
                      <FiMapPin className="text-[8px]" />
                      {typeof zone === 'object' ? zone.name : zone}
                    </span>
                  ))}
                  {(!admin.assignedZones || admin.assignedZones.length === 0) && !isSuperRole(admin.role) && !(admin.roleId && typeof admin.roleId === 'object' && admin.roleId.zoneScope !== 'assigned') && (
                    <span className="text-[10px] text-red-400 italic">No zones assigned — this admin will see no data</span>
                  )}
                  {admin.assignedVendors && admin.assignedVendors.length > 0 && (
                    <span className="text-[10px] bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full flex items-center gap-1 font-semibold">
                      <FiShield className="text-[8px]" />
                      {vendors.length > 0 && admin.assignedVendors.length >= vendors.length
                        ? `All Vendors (${admin.assignedVendors.length}) Assigned`
                        : `${admin.assignedVendors.length} Vendor(s) Assigned`}
                    </span>
                  )}
                </div>

                {/* Special Permissions */}
                <div className="flex flex-wrap gap-1">
                  {admin.canApproveVendors && (
                    <span className="text-[10px] bg-purple-50 text-purple-700 px-2 py-0.5 rounded-full">Can Approve Vendors</span>
                  )}
                  {admin.canApproveWorkers && (
                    <span className="text-[10px] bg-purple-50 text-purple-700 px-2 py-0.5 rounded-full">Can Approve Workers</span>
                  )}
                  {!admin.roleId && !isSuperRole(admin.role) && (
                    <span className="text-[10px] text-amber-600">
                      No role yet · {(admin.permissions || []).filter(p => p.enabled).length} old permissions — edit to give a role
                    </span>
                  )}
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => handleToggleStatus(admin)}
                  className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${admin.isActive ? 'bg-red-50 text-red-600 hover:bg-red-100' : 'bg-green-50 text-green-600 hover:bg-green-100'}`}
                >
                  {admin.isActive ? 'Deactivate' : 'Activate'}
                </button>
                <button
                  onClick={() => openEdit(admin)}
                  className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                >
                  <FiEdit />
                </button>
                <button
                  onClick={() => handleDelete(admin)}
                  className="p-2 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                >
                  <FiTrash2 />
                </button>
              </div>
            </div>
          ))}

          {admins.length === 0 && (
            <div className="text-center py-12 text-gray-400 text-sm">
              No Admins yet. Create one to get started.
            </div>
          )}
        </div>
      ) : (
        /* Pending Proposals — the single place for reviewing Zone Admin approval requests
           (this used to be duplicated by a standalone Approval Dashboard page; removed). */
        <div className="space-y-5">
          {/* Stat tiles double as filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { key: 'all', label: 'Total Proposals', count: requests.length, active: 'bg-blue-50/50 border-blue-200', icon: <span className="w-8 h-8 rounded-lg bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-xs">∑</span> },
              { key: 'pending', label: 'Pending Approval', count: requests.filter(r => r.status === 'pending').length, active: 'bg-yellow-50/50 border-yellow-200', icon: <span className="w-8 h-8 rounded-lg bg-yellow-100 flex items-center justify-center text-yellow-600"><FiClock className="w-4 h-4" /></span> },
              { key: 'approved', label: 'Approved', count: requests.filter(r => r.status === 'approved').length, active: 'bg-green-50/50 border-green-200', icon: <span className="w-8 h-8 rounded-lg bg-green-100 flex items-center justify-center text-green-600"><FiCheckCircle className="w-4 h-4" /></span> },
              { key: 'rejected', label: 'Rejected', count: requests.filter(r => r.status === 'rejected').length, active: 'bg-red-50/50 border-red-200', icon: <span className="w-8 h-8 rounded-lg bg-red-100 flex items-center justify-center text-red-600"><FiXCircle className="w-4 h-4" /></span> }
            ].map(tile => (
              <div
                key={tile.key}
                onClick={() => setApprovalFilter(tile.key)}
                className={`p-4 rounded-2xl border transition-all cursor-pointer ${approvalFilter === tile.key ? `${tile.active} shadow-md scale-[1.02]` : 'bg-white border-gray-100 hover:border-gray-200 shadow-sm'}`}
              >
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold uppercase tracking-wider text-gray-400">{tile.label}</span>
                  {tile.icon}
                </div>
                <p className="text-2xl font-black text-gray-900 mt-2">{tile.count}</p>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold text-gray-500 flex items-center gap-1.5">
              <FiFilter className="text-gray-400" /> Filter: {approvalFilter.toUpperCase()}
            </span>
            <span className="text-xs text-gray-400 font-semibold">
              {requests.filter(r => approvalFilter === 'all' || r.status === approvalFilter).length} record(s)
            </span>
          </div>

          {requests.filter(r => approvalFilter === 'all' || r.status === approvalFilter).map(req => (
            <div key={req._id} className="bg-white rounded-xl border border-gray-100 p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <span className="p-1 rounded-lg bg-gray-100 shrink-0">
                      {REQUEST_TYPE_ICONS[req.requestType] || <FiLayers className="text-gray-500" />}
                    </span>
                    <span className="text-sm font-bold text-gray-900">
                      {REQUEST_TYPE_LABELS[req.requestType] || req.requestType}
                    </span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                      req.status === 'pending' ? 'bg-yellow-100 text-yellow-700' :
                      req.status === 'approved' ? 'bg-green-100 text-green-700' :
                      'bg-red-100 text-red-700'
                    }`}>
                      {req.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-gray-500 flex-wrap font-medium mb-1">
                    <span className="flex items-center gap-1">
                      <FiUser className="w-3.5 h-3.5" /> By <strong className="text-gray-700">{req.requestedByName}</strong>
                    </span>
                    <span className="flex items-center gap-1">
                      <FiMapPin className="w-3.5 h-3.5" /> Zone: <strong className="text-gray-700">{req.zoneId?.name || req.cityName || 'Unassigned'}</strong>
                    </span>
                    <span>{new Date(req.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>

                  {/* Proposed Data Preview */}
                  <div className="bg-gray-50 rounded-lg p-3 text-xs text-gray-600 max-h-32 overflow-auto mt-2">
                    <strong>Proposed:</strong>
                    <pre className="mt-1 whitespace-pre-wrap font-mono text-[10px]">{JSON.stringify(req.proposedData, null, 2)}</pre>
                  </div>

                  {req.notes && (
                    <p className="text-xs text-gray-500 mt-2 italic">Zone Admin note: {req.notes}</p>
                  )}

                  {req.status === 'rejected' && req.rejectionReason && (
                    <p className="text-xs text-red-500 mt-2">Rejected: {req.rejectionReason}</p>
                  )}
                </div>

                {req.status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleApproveRequest(req)}
                      disabled={approvalActionLoading}
                      className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-green-600 text-white rounded-lg font-semibold hover:bg-green-700 transition-colors disabled:opacity-50"
                    >
                      <FiCheck /> Approve
                    </button>
                    <button
                      onClick={() => openRejectModal(req)}
                      disabled={approvalActionLoading}
                      className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-red-500 text-white rounded-lg font-semibold hover:bg-red-600 transition-colors disabled:opacity-50"
                    >
                      <FiX /> Reject
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}

          {requests.filter(r => approvalFilter === 'all' || r.status === approvalFilter).length === 0 && (
            <div className="text-center py-12 text-gray-400 text-sm">No proposals matching this filter.</div>
          )}
        </div>
      )}

      {/* Reject Reason Modal */}
      <AnimatePresence>
        {isRejectModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl border border-gray-100 shadow-2xl p-6 max-w-md w-full"
            >
              <h3 className="text-base font-black text-gray-900 mb-2">Decline Proposal</h3>
              <p className="text-xs text-gray-500 mb-4">Provide a reason for rejecting this proposal — this will be shown to the Zone Admin who submitted it.</p>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. Invalid slug name / categories mapping is incorrect..."
                rows={4}
                className="w-full border border-gray-300 rounded-xl p-3 text-xs focus:outline-none focus:ring-2 focus:ring-red-500 resize-none font-semibold"
              />
              <div className="flex gap-2 justify-end mt-4">
                <button
                  onClick={() => { setIsRejectModalOpen(false); setRejectReason(''); setRejectingRequest(null); }}
                  className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl"
                >
                  Cancel
                </button>
                <button
                  onClick={handleRejectRequest}
                  disabled={approvalActionLoading}
                  className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl disabled:opacity-50"
                >
                  Decline Proposal
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Create / Edit Modal */}
      <AnimatePresence>
        {showCreateModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 sticky top-0 bg-white z-10">
                <h2 className="font-bold text-gray-900 text-lg flex items-center gap-2">
                  <FiShield className="text-blue-600" />
                  {editingAdmin ? 'Edit Admin' : 'Create Admin'}
                </h2>
                <button onClick={() => setShowCreateModal(false)} className="p-2 text-gray-400 hover:bg-gray-100 rounded-lg">
                  <FiX />
                </button>
              </div>

              <div className="p-6 space-y-6">
                {/* Basic Info */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Name *</label>
                    <input
                      type="text" value={formData.name} onChange={e => setFormData(p => ({...p, name: e.target.value}))}
                      placeholder="Admin name"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Email *</label>
                    <input
                      type="email" value={formData.email} onChange={e => setFormData(p => ({...p, email: e.target.value}))}
                      placeholder="admin@example.com"
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Password {editingAdmin ? '(leave blank to keep)' : '*'}
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? "text" : "password"}
                        value={formData.password}
                        onChange={e => setFormData(p => ({ ...p, password: e.target.value }))}
                        placeholder="Min 6 characters"
                        className="w-full border border-gray-200 rounded-lg px-3 py-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors p-1"
                        tabIndex={-1}
                      >
                        {showPassword ? <FiEyeOff size={16} /> : <FiEye size={16} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Account type *</label>
                    <select
                      value={rolePreset}
                      onChange={e => {
                        const val = e.target.value;
                        setRolePreset(val);
                        setFormData(p => ({ ...p, role: val === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : (isSuperRole(p.role) ? 'ZONE_ADMIN' : p.role) }));
                      }}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
                    >
                      <option value="ZONE_ADMIN">Admin (rights from a Role)</option>
                      <option value="SUPER_ADMIN">Super Admin (everything)</option>
                    </select>
                  </div>
                </div>

                {/* Roles & Permissions: the role decides which pages and actions this admin gets */}
                {!isSuperRole(formData.role) && (() => {
                  const selectedRole = formRole;
                  return (
                    <div className="p-4 rounded-xl border border-indigo-100 bg-indigo-50/40">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="text-xs font-bold text-gray-800 flex items-center gap-1.5"><FiShield className="text-indigo-600" /> Role *</label>
                        <button type="button" onClick={() => { setShowCreateModal(false); navigate('/admin/admin-management/roles'); }} className="text-[11px] font-semibold text-indigo-700 hover:underline">Manage roles</button>
                      </div>
                      <select
                        value={formData.roleId}
                        onChange={e => setFormData(p => ({ ...p, roleId: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold"
                      >
                        <option value="">{editingAdmin && !editingAdmin.roleId ? 'No role — keep old permissions' : 'Select a role'}</option>
                        {roles.map(r => (
                          <option key={r._id} value={r._id}>{r.name}{r.isActive ? '' : ' (inactive)'} — {roleZoneText(r)}</option>
                        ))}
                      </select>
                      {selectedRole ? (
                        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                          <div className="flex items-start gap-1.5 bg-white border border-gray-100 rounded-lg px-2.5 py-2">
                            <FiMapPin className="text-emerald-500 mt-0.5 shrink-0" />
                            <span><span className="block text-gray-500">Zones</span><span className="font-semibold text-gray-800">{roleZoneText(selectedRole)}</span></span>
                          </div>
                          <div className="flex items-start gap-1.5 bg-white border border-gray-100 rounded-lg px-2.5 py-2">
                            <FiShield className="text-indigo-500 mt-0.5 shrink-0" />
                            <span><span className="block text-gray-500">Rights</span><span className="font-semibold text-gray-800">{selectedRole.rights} rights{selectedRole.isActive ? '' : ' · role inactive'}</span>
                              <span className="block text-gray-500 mt-0.5">Approvals: {selectedRole.approvalControlEnabled ? 'apply directly' : 'Super Admin review'}</span></span>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[11px] text-gray-600 mt-1.5">
                          {roles.length === 0
                            ? 'No roles yet. Create a role (with its zones and rights) under Roles & Permissions first.'
                            : editingAdmin && !editingAdmin.roleId
                              ? 'This admin still uses the old permissions below. Pick a role to switch.'
                              : 'The role decides the zones this admin works on, the pages they can open and what they can do there.'}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {/* Assigned Zones — this is the field that actually scopes a Zone Admin's data
                    access; the backend never trusts a client-supplied zoneId, it always derives
                    scope from these assignments on the authenticated admin. */}
                {pickZones && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-2 flex items-center gap-1.5">
                    <FiMapPin className="text-emerald-500" /> Assigned Zones
                  </label>
                  <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto p-2 border border-gray-100 rounded-lg bg-gray-50">
                    {zones.map(zone => (
                      <label key={zone._id} className="flex items-center gap-2 cursor-pointer text-sm text-gray-700 hover:text-gray-900 p-1 rounded-lg hover:bg-white">
                        <input
                          type="checkbox"
                          checked={formData.assignedZones.includes(zone._id)}
                          onChange={() => toggleZone(zone._id)}
                          className="w-3.5 h-3.5 text-emerald-600 rounded"
                        />
                        {zone.name}
                      </label>
                    ))}
                    {zones.length === 0 && <p className="text-xs text-red-500 col-span-2">No zones found — create one under Zone Management first.</p>}
                  </div>
                  <p className="text-[10px] text-gray-500 mt-1 italic">
                    This admin will only see data (bookings, vendors, payments, reports, everything) belonging to the zones checked here. Zero cross-zone access.
                  </p>
                </div>
                )}

                {/* Assigned Vendors */}
                {pickZones && (
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                    <label className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                      <FiShield className="text-indigo-600" /> Assigned Vendors
                      <span className="text-[11px] font-semibold text-indigo-600">
                        ({formData.assignedVendors.length} of {vendors.length} selected)
                      </span>
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSelectAllPlatformVendors}
                        className="text-[11px] px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold rounded-lg transition-colors cursor-pointer"
                      >
                        {formData.assignedVendors.length === vendors.length ? 'Deselect All' : `Select All Vendors (${vendors.length})`}
                      </button>
                    </div>
                  </div>

                  {/* Filter Tabs & Search Bar */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 mb-2">
                    <div className="flex items-center bg-gray-100 rounded-lg p-0.5 text-[11px] font-semibold shrink-0">
                      <button
                        type="button"
                        onClick={() => setVendorFilterTab('all')}
                        className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${vendorFilterTab === 'all' ? 'bg-white shadow-xs text-gray-900 font-bold' : 'text-gray-500 hover:text-gray-700'}`}
                      >
                        All Vendors ({vendors.length})
                      </button>
                      {formData.assignedZones.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setVendorFilterTab('zone')}
                          className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${vendorFilterTab === 'zone' ? 'bg-white shadow-xs text-emerald-700 font-bold' : 'text-gray-500 hover:text-gray-700'}`}
                        >
                          In Assigned Zone ({vendors.filter(vendorInAssignedZones).length})
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={vendorSearch}
                      onChange={e => setVendorSearch(e.target.value)}
                      placeholder="Search vendor by name, store, phone..."
                      className="flex-1 text-xs px-2.5 py-1.5 border border-gray-200 rounded-lg outline-none focus:ring-1 focus:ring-blue-500 bg-gray-50 focus:bg-white"
                    />
                  </div>

                  {/* Vendors Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-2 border border-gray-100 rounded-lg bg-gray-50">
                    {vendors
                      .filter(v => vendorFilterTab === 'all' || vendorInAssignedZones(v))
                      .filter(v => {
                        if (!vendorSearch.trim()) return true;
                        const q = vendorSearch.toLowerCase();
                        return (
                          (v.name && v.name.toLowerCase().includes(q)) ||
                          (v.storeName && v.storeName.toLowerCase().includes(q)) ||
                          (v.phone && v.phone.includes(q)) ||
                          (v.email && v.email.toLowerCase().includes(q))
                        );
                      })
                      .map(vendor => (
                        <label
                          key={vendor._id}
                          className={`flex items-center gap-2 cursor-pointer text-xs p-2 rounded-lg border transition-all ${
                            formData.assignedVendors.includes(vendor._id)
                              ? 'bg-indigo-50/50 border-indigo-200 text-indigo-950 font-medium'
                              : 'bg-white border-transparent hover:border-gray-200 text-gray-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={formData.assignedVendors.includes(vendor._id)}
                            onChange={() => toggleVendor(vendor._id)}
                            className="w-3.5 h-3.5 text-indigo-600 rounded shrink-0 cursor-pointer"
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="font-semibold truncate">{vendor.name || vendor.storeName || 'Vendor'}</span>
                            <span className="text-[10px] text-gray-400 truncate">
                              {vendor.phone || vendor.email || (vendor.address?.city ? `City: ${vendor.address.city}` : 'No City')}
                            </span>
                          </div>
                        </label>
                      ))}
                    {vendors.length === 0 && (
                      <p className="text-xs text-gray-400 col-span-2 p-2">No vendors found in system.</p>
                    )}
                  </div>
                  <p className="text-[10px] text-gray-500 mt-1 italic">
                    Select which vendors this admin can manage. Click "Select All Vendors ({vendors.length})" to grant access to all vendors.
                  </p>
                </div>
                )}

                {/* Zone Admin Action Permission Mode (3 Options: View Only, Edit Only, Delete Only) — old admins without a role */}
                {oldPermissions && (
                <div>
                  <label className="block text-xs font-bold text-gray-800 mb-2 flex items-center gap-1.5">
                    <FiShield className="text-indigo-600" /> Action Permission Mode *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      {
                        mode: 'VIEW',
                        title: 'View Only',
                        Icon: FiEye,
                        desc: 'Read-only access. Cannot edit or delete any existing items.',
                        activeClass: 'border-purple-500 bg-purple-50/50 text-purple-900 ring-2 ring-purple-500/20',
                        iconColor: 'text-purple-600'
                      },
                      {
                        mode: 'EDIT',
                        title: 'Edit Only',
                        Icon: FiEdit,
                        desc: 'Can view & edit existing items. Cannot delete any item.',
                        activeClass: 'border-blue-500 bg-blue-50/50 text-blue-900 ring-2 ring-blue-500/20',
                        iconColor: 'text-blue-600'
                      },
                      {
                        mode: 'DELETE',
                        title: 'Delete Only',
                        Icon: FiTrash2,
                        desc: 'Can view & delete existing items. Cannot edit any item.',
                        activeClass: 'border-rose-500 bg-rose-50/50 text-rose-900 ring-2 ring-rose-500/20',
                        iconColor: 'text-rose-600'
                      }
                    ].map(opt => (
                      <div
                        key={opt.mode}
                        onClick={() => setFormData(p => ({
                          ...p,
                          zoneAccessMode: opt.mode,
                          canEdit: opt.mode === 'EDIT' || opt.mode === 'FULL',
                          canDelete: opt.mode === 'DELETE' || opt.mode === 'FULL'
                        }))}
                        className={`p-3 rounded-xl border cursor-pointer transition-all ${
                          formData.zoneAccessMode === opt.mode
                            ? opt.activeClass
                            : 'border-gray-200 bg-white hover:border-gray-300 text-gray-700'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-xs font-bold flex items-center gap-1.5">
                            <opt.Icon className={`w-3.5 h-3.5 ${opt.iconColor}`} />
                            {opt.title}
                          </span>
                          <input
                            type="radio"
                            name="zoneAccessMode"
                            checked={formData.zoneAccessMode === opt.mode}
                            onChange={() => {}}
                            className="w-3.5 h-3.5 text-indigo-600"
                          />
                        </div>
                        <p className="text-[10px] opacity-80 leading-normal">{opt.desc}</p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center justify-between p-2 bg-gray-50 rounded-lg border border-gray-100">
                    <span className="text-[11px] text-gray-600 font-medium">Or grant full administrative access:</span>
                    <button
                      type="button"
                      onClick={() => setFormData(p => ({ ...p, zoneAccessMode: 'FULL', canEdit: true, canDelete: true }))}
                      className={`text-xs px-2.5 py-1 rounded-lg font-bold transition-all ${
                        formData.zoneAccessMode === 'FULL'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100'
                      }`}
                    >
                      ⚡ Full Access (View, Edit & Delete)
                    </button>
                  </div>
                </div>
                )}

                {/* Booking Control / Approval Control toggles — older admins without a role only
                    (for a role, Approval Control is set on the role) */}
                {oldPermissions && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 border border-gray-100 rounded-xl bg-gray-50">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-gray-700">Booking Control</span>
                      <ToggleSwitch
                        checked={formData.bookingControlEnabled}
                        onChange={(val) => setFormData(p => ({ ...p, bookingControlEnabled: val }))}
                      />
                    </div>
                    <p className="text-[10px] text-gray-500 mt-1">
                      {formData.bookingControlEnabled
                        ? 'ON — every booking in this zone routes to this admin for manual vendor assignment.'
                        : 'OFF (default) — bookings auto-assign to a vendor in this zone, as today.'}
                    </p>
                  </div>
                  <div className="p-3 border border-gray-100 rounded-xl bg-gray-50">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-gray-700">Approval Control</span>
                      <ToggleSwitch
                        checked={formData.approvalControlEnabled}
                        onChange={(val) => setFormData(p => ({ ...p, approvalControlEnabled: val }))}
                      />
                    </div>
                    <p className="text-[10px] text-gray-500 mt-1">
                      {formData.approvalControlEnabled
                        ? 'ON — vendor/KYC/category/brand approvals apply immediately, no Super Admin review.'
                        : 'OFF (default) — approvals are sent to Super Admin for review, as today.'}
                    </p>
                  </div>
                </div>
                )}

                {/* Special Approval Flags — old admins without a role (a role carries approve rights itself) */}
                {oldPermissions && (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-2">Approval Permissions</label>
                  <div className="flex gap-4">
                    <label className="flex items-center gap-2 cursor-pointer text-sm">
                      <input
                        type="checkbox"
                        checked={formData.canApproveVendors}
                        onChange={e => setFormData(p => ({...p, canApproveVendors: e.target.checked}))}
                        className="w-4 h-4 text-purple-600 rounded"
                      />
                      <span className="text-gray-700">Can Approve Vendors</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer text-sm">
                      <input
                        type="checkbox"
                        checked={formData.canApproveWorkers}
                        onChange={e => setFormData(p => ({...p, canApproveWorkers: e.target.checked}))}
                        className="w-4 h-4 text-purple-600 rounded"
                      />
                      <span className="text-gray-700">Can Approve Workers</span>
                    </label>
                  </div>
                </div>
                )}

                {/* Module Permissions — old admins without a role */}
                {oldPermissions && (
                  <div className="space-y-3 pt-1">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-gray-900">Module Permissions</h3>
                        <p className="text-xs text-gray-500 mt-0.5">Select the modules this admin is allowed to see and access.</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSelectAllModules}
                          className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg text-xs font-semibold transition-colors"
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          onClick={handleDeselectAllModules}
                          className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-semibold transition-colors"
                        >
                          Deselect All
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                      {MODULE_SECTIONS.map((sec) => {
                        const secKeys = sec.modules.map(m => m.key);
                        const selectedInSec = secKeys.filter(k => formData.permissions.includes(k)).length;
                        const IconComponent = sec.icon || FiShield;

                        return (
                          <div
                            key={sec.section}
                            className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3 shadow-xs"
                          >
                            {/* Section Header with circular icon, title, desc and selected counter */}
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${sec.iconBg}`}>
                                  <IconComponent className={`w-5 h-5 ${sec.iconColor}`} />
                                </div>
                                <div className="min-w-0">
                                  <h4 className="text-sm font-bold text-gray-900 leading-tight">{sec.title}</h4>
                                  <p className="text-xs text-gray-500 mt-0.5 leading-normal">{sec.desc}</p>
                                </div>
                              </div>
                              <span className="text-xs font-medium text-gray-500 shrink-0 pt-0.5">
                                {selectedInSec}/{secKeys.length} selected
                              </span>
                            </div>

                            {/* Inner container with soft light border */}
                            <div className="rounded-xl border border-gray-100 bg-gray-50/40 p-3.5">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                                {sec.modules.map((perm) => {
                                  const isChecked = formData.permissions.includes(perm.key);
                                  return (
                                    <div key={perm.key} className="space-y-1.5">
                                      <label className="flex items-center gap-2.5 cursor-pointer select-none group">
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={() => togglePermission(perm.key)}
                                          className="w-4 h-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500 transition-colors"
                                        />
                                        <span className="text-sm font-medium text-gray-800 group-hover:text-gray-900 transition-colors">
                                          {perm.label}
                                        </span>
                                      </label>
                                      {/* Sub-items — only meaningful once the parent above is checked;
                                          each is independently granted, checking the parent alone does
                                          NOT grant these anymore. */}
                                      {isChecked && perm.children && perm.children.length > 0 && (
                                        <div className="ml-6 space-y-1.5 border-l-2 border-gray-100 pl-3">
                                          {perm.children.map((child) => {
                                            const childChecked = formData.permissions.includes(child.key);
                                            return (
                                              <label
                                                key={child.key}
                                                className="flex items-center gap-2 cursor-pointer select-none group"
                                              >
                                                <input
                                                  type="checkbox"
                                                  checked={childChecked}
                                                  onChange={() => togglePermission(child.key)}
                                                  className="w-3.5 h-3.5 text-blue-500 rounded border-gray-300 focus:ring-blue-400 transition-colors"
                                                />
                                                <span className="text-xs text-gray-600 group-hover:text-gray-800 transition-colors">
                                                  {child.label}
                                                </span>
                                              </label>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setShowCreateModal(false)}
                    className="flex-1 border border-gray-200 text-gray-700 text-sm font-medium py-2.5 rounded-xl hover:bg-gray-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving}
                    className="flex-1 bg-blue-600 text-white text-sm font-semibold py-2.5 rounded-xl hover:bg-blue-700 transition-colors disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : (editingAdmin ? 'Save Changes' : 'Create Administrator')}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AdminManagement;

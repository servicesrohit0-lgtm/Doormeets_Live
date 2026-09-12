import React, { useState, useEffect } from 'react';
// eslint-disable-next-line no-unused-vars
import { motion, AnimatePresence } from 'framer-motion';
import {
  FiSearch, FiUser, FiPhone, FiMail, FiCheckCircle, FiSlash, FiCheck, FiTrash2,
  FiBriefcase, FiXCircle, FiTrendingUp, FiPlus, FiX, FiEdit2, FiMapPin, FiCamera, FiFileText
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import adminWorkerService from '../../../../services/adminWorkerService';
import { categoryService, zoneService } from '../../../../services/catalogService';

import useAdminRole from '../../hooks/useAdminRole';

const AllWorkers = () => {
  const { canEdit, canDelete } = useAdminRole();
  const [workers, setWorkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all, active, inactive
  const [typeFilter, setTypeFilter] = useState('all'); // all, worker, labour
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalWorkers, setTotalWorkers] = useState(0);

  // Add / Edit Modal State
  const [showModal, setShowModal] = useState(false);
  const [modalMode, setModalMode] = useState('add'); // 'add' | 'edit'
  const [editingWorkerId, setEditingWorkerId] = useState(null);
  const [savingWorker, setSavingWorker] = useState(false);
  const [activeTab, setActiveTab] = useState('basic'); // 'basic' | 'skills' | 'address'

  const initialFormState = {
    name: '',
    phone: '',
    email: '',
    profilePhoto: '',
    vendorId: '',
    zoneId: '',
    zoneIds: [],
    serviceCategories: [],
    addressLine1: '',
    city: '',
    state: '',
    pincode: '',
    aadharNumber: '',
    aadharDocument: '',
    approvalStatus: 'approved',
    isActive: true
  };

  const [workerForm, setWorkerForm] = useState(initialFormState);
  const [categories, setCategories] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [vendorsLoading, setVendorsLoading] = useState(false);
  const [vendorCategories, setVendorCategories] = useState([]);
  const [vendorZones, setVendorZones] = useState([]);
  const [platformZones, setPlatformZones] = useState([]);
  const [loadingVendorCats, setLoadingVendorCats] = useState(false);
  const [zoneSearch, setZoneSearch] = useState('');

  // Debounce search
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 500);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchWorkers = async () => {
    try {
      setLoading(true);
      const params = {
        page,
        limit: 10,
        search: debouncedSearch,
        type: typeFilter !== 'all' ? typeFilter : undefined
      };

      if (statusFilter !== 'all') {
        params.isActive = statusFilter === 'active';
      }

      const response = await adminWorkerService.getAllWorkers(params);
      if (response.success) {
        setWorkers(response.data || []);
        setTotalPages(response.pagination?.pages || 1);
        setTotalWorkers(response.pagination?.total || 0);
      }
    } catch (error) {
      console.error('Error fetching workers:', error);
      toast.error('Failed to load workers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWorkers();
  }, [page, debouncedSearch, statusFilter, typeFilter]);

  useEffect(() => {
    const fetchCategories = async () => {
      try {
        const response = await categoryService.getAll({ status: 'active' });
        if (response.success) {
          setCategories(response.categories || []);
        }
      } catch (err) {
        console.error('Error fetching categories:', err);
      }
    };

    const fetchVendors = async () => {
      try {
        setVendorsLoading(true);
        const response = await adminWorkerService.getVendorsForDropdown();
        if (response.success && Array.isArray(response.data)) {
          setVendors(response.data);
        }
      } catch (err) {
        console.error('Error fetching vendors for dropdown:', err);
      } finally {
        setVendorsLoading(false);
      }
    };

    fetchCategories();
    fetchVendors();

    const fetchZones = async () => {
      try {
        const response = await zoneService.getAll();
        if (response.success && Array.isArray(response.zones)) {
          setPlatformZones(response.zones);
        }
      } catch (err) {
        console.error('Error fetching platform zones:', err);
      }
    };
    fetchZones();
  }, []);

  const handleOpenAddModal = () => {
    setModalMode('add');
    setEditingWorkerId(null);
    setActiveTab('basic');
    setWorkerForm(initialFormState);
    setVendorCategories([]);
    setVendorZones([]);
    setZoneSearch('');
    setShowModal(true);
  };

  const handleOpenEditModal = async (worker) => {
    setModalMode('edit');
    setEditingWorkerId(worker._id);
    setActiveTab('basic');

    const catIds = (worker.serviceCategories || [])
      .map(cat => (typeof cat === 'object' && cat ? cat._id : cat))
      .filter(Boolean);

    const vId = worker.vendorId ? (typeof worker.vendorId === 'object' ? worker.vendorId._id : worker.vendorId) : '';
    const zId = worker.zoneId ? (typeof worker.zoneId === 'object' ? worker.zoneId._id : worker.zoneId) : '';
    const zIds = Array.isArray(worker.zoneIds) && worker.zoneIds.length > 0
      ? worker.zoneIds.map(z => typeof z === 'object' ? z._id : z).filter(Boolean)
      : (zId ? [zId] : []);

    setWorkerForm({
      name: worker.name || '',
      phone: worker.phone || '',
      email: worker.email || '',
      profilePhoto: worker.profilePhoto || '',
      vendorId: vId || '',
      zoneId: zId || '',
      zoneIds: zIds,
      serviceCategories: catIds,
      addressLine1: worker.address?.addressLine1 || '',
      city: worker.address?.city || '',
      state: worker.address?.state || '',
      pincode: worker.address?.pincode || '',
      aadharNumber: worker.aadhar?.number || '',
      aadharDocument: worker.aadhar?.document || '',
      approvalStatus: worker.approvalStatus || 'approved',
      isActive: worker.isActive !== undefined ? worker.isActive : true
    });

    if (vId) {
      try {
        setLoadingVendorCats(true);
        const res = await adminWorkerService.getVendorCategories(vId);
        if (res.success) {
          setVendorCategories(res.categories || []);
          setVendorZones(res.zones || []);
        } else {
          setVendorCategories([]);
          setVendorZones([]);
        }
      } catch (err) {
        console.error('Error loading vendor categories on edit:', err);
        setVendorCategories([]);
        setVendorZones([]);
      } finally {
        setLoadingVendorCats(false);
      }
    } else {
      setVendorCategories([]);
      setVendorZones([]);
    }

    setShowModal(true);
  };

  const handleImageUpload = (e, field) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size must be under 5MB');
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setWorkerForm(prev => ({
        ...prev,
        [field]: reader.result
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleVendorSelect = async (vendorId) => {
    setWorkerForm(prev => ({
      ...prev,
      vendorId,
      zoneId: '',
      zoneIds: [],
      serviceCategories: []
    }));

    if (!vendorId) {
      setVendorCategories([]);
      setVendorZones([]);
      return;
    }

    try {
      setLoadingVendorCats(true);
      const res = await adminWorkerService.getVendorCategories(vendorId);
      if (res.success) {
        setVendorCategories(res.categories || []);
        const vz = res.zones || [];
        setVendorZones(vz);
        // If vendor has zones, auto-select all vendor's zones by default so worker can operate in them
        if (vz.length > 0) {
          const allVzIds = vz.map(z => z._id);
          setWorkerForm(prev => ({
            ...prev,
            zoneId: allVzIds[0],
            zoneIds: allVzIds
          }));
        }
      } else {
        setVendorCategories([]);
        setVendorZones([]);
        toast.error(res.message || 'Failed to load vendor details');
      }
    } catch (err) {
      console.error('Error fetching vendor details:', err);
      setVendorCategories([]);
      setVendorZones([]);
      toast.error('Failed to load details for selected vendor');
    } finally {
      setLoadingVendorCats(false);
    }
  };

  const handleCategoryToggle = (catId) => {
    setWorkerForm(prev => {
      const idx = prev.serviceCategories.indexOf(catId);
      if (idx > -1) {
        return {
          ...prev,
          serviceCategories: prev.serviceCategories.filter(id => id !== catId)
        };
      } else {
        return {
          ...prev,
          serviceCategories: [...prev.serviceCategories, catId]
        };
      }
    });
  };

  const handleZoneToggle = (zoneId) => {
    setWorkerForm(prev => {
      const currentZoneIds = Array.isArray(prev.zoneIds) ? [...prev.zoneIds] : (prev.zoneId ? [prev.zoneId] : []);
      const idx = currentZoneIds.indexOf(zoneId);
      let updatedZoneIds;
      if (idx > -1) {
        updatedZoneIds = currentZoneIds.filter(id => id !== zoneId);
      } else {
        updatedZoneIds = [...currentZoneIds, zoneId];
      }
      return {
        ...prev,
        zoneIds: updatedZoneIds,
        zoneId: updatedZoneIds.length > 0 ? updatedZoneIds[0] : ''
      };
    });
  };

  const handleSelectAllZones = () => {
    const availableZones = workerForm.vendorId ? vendorZones : platformZones;
    const allIds = availableZones.map(z => z._id);
    setWorkerForm(prev => ({
      ...prev,
      zoneIds: allIds,
      zoneId: allIds[0] || ''
    }));
  };

  const handleClearAllZones = () => {
    setWorkerForm(prev => ({
      ...prev,
      zoneIds: [],
      zoneId: ''
    }));
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();

    if (!workerForm.name || workerForm.name.trim().length < 2) {
      toast.error('Please enter a valid name (min 2 chars)');
      setActiveTab('basic');
      return;
    }
    const cleanPhone = workerForm.phone.replace(/\D/g, '').slice(-10);
    if (!cleanPhone || cleanPhone.length !== 10) {
      toast.error('Please enter a valid 10-digit phone number');
      setActiveTab('basic');
      return;
    }
    if (!workerForm.serviceCategories || workerForm.serviceCategories.length === 0) {
      toast.error('Please select at least one skill/category');
      setActiveTab('skills');
      return;
    }

    const cleanZoneIds = Array.isArray(workerForm.zoneIds) && workerForm.zoneIds.length > 0
      ? workerForm.zoneIds
      : (workerForm.zoneId ? [workerForm.zoneId] : []);

    const availableZonesList = workerForm.vendorId ? vendorZones : platformZones;
    if (availableZonesList.length > 0 && cleanZoneIds.length === 0) {
      toast.error('Please select at least one operating zone');
      setActiveTab('skills');
      return;
    }

    try {
      setSavingWorker(true);
      const payload = {
        name: workerForm.name.trim(),
        phone: cleanPhone,
        email: workerForm.email ? workerForm.email.trim() : null,
        vendorId: workerForm.vendorId || null,
        zoneId: cleanZoneIds[0] || null,
        zoneIds: cleanZoneIds,
        serviceCategories: workerForm.serviceCategories,
        profilePhoto: workerForm.profilePhoto || null,
        address: {
          addressLine1: workerForm.addressLine1 || '',
          city: workerForm.city || '',
          state: workerForm.state || '',
          pincode: workerForm.pincode || ''
        },
        aadhar: {
          number: workerForm.aadharNumber || null,
          document: workerForm.aadharDocument || null
        },
        approvalStatus: workerForm.approvalStatus,
        isActive: workerForm.isActive
      };

      if (modalMode === 'edit') {
        const response = await adminWorkerService.updateWorker(editingWorkerId, payload);
        if (response.success) {
          toast.success(response.message || 'Worker profile updated successfully!');
          setShowModal(false);
          fetchWorkers();
        }
      } else {
        const response = await adminWorkerService.createWorker(payload);
        if (response.success) {
          toast.success(response.message || 'Worker created successfully!');
          setShowModal(false);
          fetchWorkers();
        }
      }
    } catch (error) {
      console.error('Save worker error:', error);
      toast.error(error.response?.data?.message || 'Failed to save worker');
    } finally {
      setSavingWorker(false);
    }
  };

  const handleStatusToggle = async (workerId, currentStatus) => {
    if (!window.confirm(`Are you sure you want to ${currentStatus ? 'block' : 'activate'} this worker?`)) {
      return;
    }

    try {
      const response = await adminWorkerService.toggleStatus(workerId, !currentStatus);
      if (response.success) {
        toast.success(response.message || 'Worker status updated successfully');
        setWorkers(workers.map(worker =>
          worker._id === workerId ? { ...worker, isActive: !currentStatus } : worker
        ));
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to update worker status');
    }
  };

  const handleDeleteWorker = async (workerId) => {
    if (!window.confirm('Are you sure you want to delete this worker? This action cannot be undone.')) {
      return;
    }

    try {
      const response = await adminWorkerService.deleteWorker(workerId);
      if (response.success) {
        toast.success(response.message || 'Worker deleted successfully');
        fetchWorkers();
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to delete worker');
    }
  };

  const handleApprovalAction = async (workerId, action) => {
    if (!window.confirm(`Are you sure you want to ${action} this worker's registration?`)) {
      return;
    }

    try {
      let response;
      if (action === 'approve') {
        response = await adminWorkerService.approveWorker(workerId);
      } else if (action === 'reject') {
        response = await adminWorkerService.rejectWorker(workerId, 'Rejected by Admin');
      } else {
        response = await adminWorkerService.suspendWorker(workerId);
      }

      if (response.success) {
        toast.success(response.message || `Worker ${action}d successfully`);
        fetchWorkers();
      }
    } catch (error) {
      toast.error(error.response?.data?.message || `Failed to ${action} worker`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Banner stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between">
          <div>
            <p className="text-gray-400 text-xs font-bold uppercase tracking-wider">Total Workers</p>
            <h3 className="text-2xl font-bold text-gray-800 mt-1">{totalWorkers}</h3>
          </div>
          <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center text-blue-600">
            <FiUser className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between">
          <div>
            <p className="text-gray-400 text-xs font-bold uppercase tracking-wider">Vendor Linked</p>
            <h3 className="text-2xl font-bold text-gray-800 mt-1">
              {workers.filter(w => w.vendorId).length}
            </h3>
          </div>
          <div className="w-10 h-10 rounded-full bg-green-50 flex items-center justify-center text-green-600">
            <FiBriefcase className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between">
          <div>
            <p className="text-gray-400 text-xs font-bold uppercase tracking-wider">Active & Online</p>
            <h3 className="text-2xl font-bold text-gray-800 mt-1">
              {workers.filter(w => w.status === 'ONLINE').length}
            </h3>
          </div>
          <div className="w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center text-amber-600">
            <FiTrendingUp className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-xl p-3 shadow-sm border border-gray-100 flex flex-col md:flex-row gap-3 items-center justify-between">
        <div className="relative w-full md:w-80">
          <FiSearch className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Search workers by name, phone, categories..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 transition-all text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 bg-white border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:border-green-500 cursor-pointer"
          >
            <option value="all">All Types</option>
            <option value="worker">Vendor Associated</option>
            <option value="labour">Independent Labour</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-white border border-gray-200 rounded-lg text-xs text-gray-600 focus:outline-none focus:border-green-500 cursor-pointer"
          >
            <option value="all">All Status</option>
            <option value="active">Active Only</option>
            <option value="inactive">Blocked Only</option>
          </select>

          <div className="px-3 py-2 bg-green-50 rounded-lg border border-green-100">
            <span className="text-xs font-bold text-green-700">{totalWorkers} Workers</span>
          </div>
          {canEdit && (
            <button
              onClick={handleOpenAddModal}
              className="px-3 py-2 bg-green-600 hover:bg-green-500 text-white font-bold rounded-lg flex items-center gap-1.5 transition text-xs shadow-sm hover:shadow cursor-pointer"
            >
              <FiPlus className="w-4 h-4" />
              <span>Add Worker</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Table */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50/50">
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Worker</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Contact</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Association</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Skills/Categories</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Approval</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Status</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {loading ? (
                <tr>
                  <td colSpan="7" className="px-4 py-8 text-center text-xs text-gray-500">Loading workers...</td>
                </tr>
              ) : workers.length === 0 ? (
                <tr>
                  <td colSpan="7" className="px-4 py-8 text-center text-xs text-gray-500">No workers found</td>
                </tr>
              ) : (
                workers.map(worker => (
                  <tr key={worker._id} className="hover:bg-gray-50/50 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-green-100 overflow-hidden flex items-center justify-center text-green-700 font-bold text-xs shrink-0">
                          {worker.profilePhoto ? (
                            <img src={worker.profilePhoto} alt={worker.name} className="w-full h-full object-cover" />
                          ) : (
                            worker.name ? worker.name.charAt(0).toUpperCase() : 'W'
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-bold text-gray-800">{worker.name}</p>
                          <p className="text-[10px] text-gray-400">ID: {worker._id ? worker._id.slice(-6) : ''}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 text-gray-600 text-[11px]">
                          <FiPhone className="w-3 h-3 text-gray-400" />
                          <span>{worker.phone}</span>
                        </div>
                        {worker.email && (
                          <div className="flex items-center gap-1.5 text-gray-500 text-[10px]">
                            <FiMail className="w-3 h-3 text-gray-400" />
                            <span className="truncate max-w-[150px]">{worker.email}</span>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {worker.vendorId || worker.associationType === 'worker' ? (
                        <div className="space-y-0.5">
                          <span className="bg-blue-50 text-blue-700 border border-blue-100 rounded-full px-2 py-0.5 text-[9px] font-bold inline-block">
                            Vendor Worker
                          </span>
                          {worker.vendorId && (
                            <p className="text-[10px] text-gray-500 font-medium truncate max-w-[140px]" title={worker.vendorId.businessName || worker.vendorId.name}>
                              By: {worker.vendorId.businessName || worker.vendorId.name || 'Vendor'}
                            </p>
                          )}
                          {(() => {
                            const zoneNames = [];
                            if (Array.isArray(worker.zoneIds) && worker.zoneIds.length > 0) {
                              worker.zoneIds.forEach(z => {
                                const zName = typeof z === 'object' ? z?.name : null;
                                if (zName && !zoneNames.includes(zName)) zoneNames.push(zName);
                              });
                            }
                            if (zoneNames.length === 0 && worker.zoneId) {
                              const zName = typeof worker.zoneId === 'object' ? worker.zoneId?.name : null;
                              if (zName) zoneNames.push(zName);
                            }
                            if (zoneNames.length === 0) return null;

                            return (
                              <div className="flex flex-wrap items-center gap-1 mt-0.5" title={`Operating Zones: ${zoneNames.join(', ')}`}>
                                <span className="inline-flex items-center gap-0.5 bg-blue-50 text-blue-700 border border-blue-100 rounded px-1.5 py-0.5 text-[9px] font-semibold max-w-[120px] truncate">
                                  <FiMapPin className="w-2.5 h-2.5 shrink-0 text-blue-500" />
                                  <span className="truncate">{zoneNames[0]}</span>
                                </span>
                                {zoneNames.length > 1 && (
                                  <span className="bg-blue-100 text-blue-800 text-[9px] font-bold px-1 py-0.2 rounded cursor-help">
                                    +{zoneNames.length - 1}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      ) : (
                        <div className="space-y-0.5">
                          <span className="bg-purple-50 text-purple-700 border border-purple-100 rounded-full px-2 py-0.5 text-[9px] font-bold inline-block">
                            Independent Labour
                          </span>
                          {(() => {
                            const zoneNames = [];
                            if (Array.isArray(worker.zoneIds) && worker.zoneIds.length > 0) {
                              worker.zoneIds.forEach(z => {
                                const zName = typeof z === 'object' ? z?.name : null;
                                if (zName && !zoneNames.includes(zName)) zoneNames.push(zName);
                              });
                            }
                            if (zoneNames.length === 0 && worker.zoneId) {
                              const zName = typeof worker.zoneId === 'object' ? worker.zoneId?.name : null;
                              if (zName) zoneNames.push(zName);
                            }
                            if (zoneNames.length === 0) return null;

                            return (
                              <div className="flex flex-wrap items-center gap-1 mt-0.5" title={`Operating Zones: ${zoneNames.join(', ')}`}>
                                <span className="inline-flex items-center gap-0.5 bg-purple-50 text-purple-700 border border-purple-100 rounded px-1.5 py-0.5 text-[9px] font-semibold max-w-[120px] truncate">
                                  <FiMapPin className="w-2.5 h-2.5 shrink-0 text-purple-500" />
                                  <span className="truncate">{zoneNames[0]}</span>
                                </span>
                                {zoneNames.length > 1 && (
                                  <span className="bg-purple-100 text-purple-800 text-[9px] font-bold px-1 py-0.2 rounded cursor-help">
                                    +{zoneNames.length - 1}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1 max-w-[200px]">
                        {worker.serviceCategories && worker.serviceCategories.filter(Boolean).length > 0 ? (
                          worker.serviceCategories.filter(Boolean).map((cat, idx) => {
                            const title = typeof cat === 'object'
                              ? (cat.title || cat.name || 'Unknown')
                              : (categories.find(c => String(c._id) === String(cat) || String(c.id) === String(cat))?.title || 'Deleted Category');
                            return (
                              <span key={idx} className="bg-gray-100 text-gray-700 border border-gray-200 rounded-full px-1.5 py-0.5 text-[9px] font-bold">
                                {title}
                              </span>
                            );
                          })
                        ) : (
                          <span className="text-[10px] text-gray-400">No categories</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${worker.approvalStatus === 'approved'
                        ? 'bg-green-100 text-green-700'
                        : worker.approvalStatus === 'rejected'
                        ? 'bg-red-100 text-red-700'
                        : 'bg-amber-100 text-amber-700'
                        }`}>
                        {worker.approvalStatus || 'Pending'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${worker.isActive !== false
                        ? 'bg-green-100 text-green-700'
                        : 'bg-red-100 text-red-700'
                        }`}>
                        {worker.isActive !== false ? 'Active' : 'Blocked'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end items-center gap-1.5">
                        {canEdit && (
                          <button
                            onClick={() => handleOpenEditModal(worker)}
                            className="p-1.5 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
                            title="Edit Worker Profile"
                          >
                            <FiEdit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canEdit && worker.approvalStatus !== 'approved' && (
                          <button
                            onClick={() => handleApprovalAction(worker._id, 'approve')}
                            className="p-1.5 bg-green-50 text-green-600 rounded-lg hover:bg-green-100 transition-colors"
                            title="Approve Worker"
                          >
                            <FiCheckCircle className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canEdit && worker.approvalStatus === 'pending' && (
                          <button
                            onClick={() => handleApprovalAction(worker._id, 'reject')}
                            className="p-1.5 bg-red-50 text-red-600 rounded-lg hover:bg-red-100 transition-colors"
                            title="Reject Worker"
                          >
                            <FiXCircle className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canEdit && (
                          <button
                            onClick={() => handleStatusToggle(worker._id, worker.isActive !== false)}
                            className={`p-1.5 rounded-lg transition-colors ${worker.isActive !== false
                              ? 'text-red-500 hover:bg-red-50'
                              : 'text-green-500 hover:bg-green-50'
                              }`}
                            title={worker.isActive !== false ? 'Block Worker' : 'Activate Worker'}
                          >
                            {worker.isActive !== false ? <FiSlash className="w-3.5 h-3.5" /> : <FiCheck className="w-3.5 h-3.5" />}
                          </button>
                        )}
                        {canDelete && (
                          <button
                            onClick={() => handleDeleteWorker(worker._id)}
                            className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                            title="Delete Worker"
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

        {/* Pagination */}
        {!loading && workers.length > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 bg-gray-50/30">
            <p className="text-[10px] text-gray-500 font-bold uppercase tracking-tight">
              Showing {workers.length} of {totalWorkers} workers
            </p>
            <div className="flex gap-1.5">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 disabled:opacity-50 hover:bg-white transition-all"
              >
                Prev
              </button>
              <button
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs font-bold text-gray-600 disabled:opacity-50 hover:bg-white transition-all"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Worker Profile Modal */}
      <AnimatePresence>
        {showModal && (() => {
          const activeCategories = workerForm.vendorId ? vendorCategories : categories;
          return (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white rounded-2xl shadow-2xl border border-gray-100 max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden"
              >
                {/* Header */}
                <div className="flex justify-between items-center px-6 py-4 border-b border-gray-100 bg-gray-50/50 shrink-0">
                  <div>
                    <h3 className="font-bold text-gray-800 text-base">
                      {modalMode === 'edit' ? 'Edit Worker Profile' : 'Add New Worker'}
                    </h3>
                    <p className="text-xs text-gray-500">
                      {modalMode === 'edit'
                        ? 'Update personal details, vendor association, skills, and verification docs'
                        : 'Create a new labour or vendor-associated worker profile'}
                    </p>
                  </div>
                  <button
                    onClick={() => setShowModal(false)}
                    className="p-1.5 hover:bg-gray-200/60 text-gray-400 hover:text-gray-600 rounded-full transition cursor-pointer"
                  >
                    <FiX className="w-4 h-4" />
                  </button>
                </div>

                {/* Navigation Tabs */}
                <div className="flex border-b border-gray-100 px-6 bg-white gap-6 text-xs font-semibold shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('basic')}
                    className={`py-3 border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'basic' ? 'border-green-600 text-green-700 font-bold' : 'border-transparent text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    <FiUser className="w-3.5 h-3.5" />
                    <span>Basic Info</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('skills')}
                    className={`py-3 border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'skills' ? 'border-green-600 text-green-700 font-bold' : 'border-transparent text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    <FiBriefcase className="w-3.5 h-3.5" />
                    <span>Vendor & Skills ({workerForm.serviceCategories.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('address')}
                    className={`py-3 border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'address' ? 'border-green-600 text-green-700 font-bold' : 'border-transparent text-gray-500 hover:text-gray-800'
                    }`}
                  >
                    <FiMapPin className="w-3.5 h-3.5" />
                    <span>Address & Docs</span>
                  </button>
                </div>

                {/* Form Content */}
                <form onSubmit={handleFormSubmit} className="flex flex-col flex-1 overflow-hidden">
                  <div className="p-6 overflow-y-auto space-y-4 flex-1">
                    {/* TAB 1: BASIC INFO */}
                    {activeTab === 'basic' && (
                      <div className="space-y-4">
                        {/* Profile Photo */}
                        <div className="flex items-center gap-4 bg-gray-50 p-3 rounded-xl border border-gray-100">
                          <div className="w-16 h-16 rounded-full overflow-hidden bg-gray-200 border-2 border-white shadow-sm flex items-center justify-center shrink-0">
                            {workerForm.profilePhoto ? (
                              <img src={workerForm.profilePhoto} alt="Profile preview" className="w-full h-full object-cover" />
                            ) : (
                              <FiUser className="w-8 h-8 text-gray-400" />
                            )}
                          </div>
                          <div>
                            <p className="text-xs font-bold text-gray-700">Profile Photo</p>
                            <p className="text-[11px] text-gray-400 mb-2">Upload avatar photo (JPG, PNG, max 5MB)</p>
                            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-50 transition cursor-pointer shadow-xs">
                              <FiCamera className="w-3.5 h-3.5 text-gray-500" />
                              <span>{workerForm.profilePhoto ? 'Change Photo' : 'Upload Photo'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => handleImageUpload(e, 'profilePhoto')}
                              />
                            </label>
                            {workerForm.profilePhoto && (
                              <button
                                type="button"
                                onClick={() => setWorkerForm(prev => ({ ...prev, profilePhoto: '' }))}
                                className="ml-2 text-xs text-red-500 hover:text-red-700 font-semibold cursor-pointer"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Name */}
                        <div>
                          <label htmlFor="formWorkerName" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                            Full Name *
                          </label>
                          <div className="relative group">
                            <FiUser className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
                            <input
                              id="formWorkerName"
                              type="text"
                              required
                              placeholder="Worker full name"
                              value={workerForm.name}
                              onChange={(e) => setWorkerForm({ ...workerForm, name: e.target.value })}
                              className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition"
                            />
                          </div>
                        </div>

                        {/* Phone */}
                        <div>
                          <label htmlFor="formWorkerPhone" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                            Phone Number *
                          </label>
                          <div className="relative group">
                            <FiPhone className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
                            <input
                              id="formWorkerPhone"
                              type="tel"
                              required
                              maxLength="10"
                              placeholder="10-digit mobile number"
                              value={workerForm.phone}
                              onChange={(e) => setWorkerForm({ ...workerForm, phone: e.target.value.replace(/\D/g, '') })}
                              className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition"
                            />
                          </div>
                        </div>

                        {/* Email */}
                        <div>
                          <label htmlFor="formWorkerEmail" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                            Email Address (Optional)
                          </label>
                          <div className="relative group">
                            <FiMail className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
                            <input
                              id="formWorkerEmail"
                              type="email"
                              placeholder="worker@example.com"
                              value={workerForm.email}
                              onChange={(e) => setWorkerForm({ ...workerForm, email: e.target.value })}
                              className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition"
                            />
                          </div>
                        </div>

                        {/* Status (In Edit Mode) */}
                        {modalMode === 'edit' && (
                          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-gray-100">
                            <div>
                              <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                                Approval Status
                              </label>
                              <select
                                value={workerForm.approvalStatus}
                                onChange={(e) => setWorkerForm({ ...workerForm, approvalStatus: e.target.value })}
                                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500"
                              >
                                <option value="approved">Approved</option>
                                <option value="pending">Pending</option>
                                <option value="rejected">Rejected</option>
                                <option value="suspended">Suspended</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                                Account Active
                              </label>
                              <select
                                value={workerForm.isActive ? 'active' : 'blocked'}
                                onChange={(e) => setWorkerForm({ ...workerForm, isActive: e.target.value === 'active' })}
                                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500"
                              >
                                <option value="active">Active (Allowed)</option>
                                <option value="blocked">Blocked (Restricted)</option>
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* TAB 2: VENDOR & SKILLS */}
                    {activeTab === 'skills' && (
                      <div className="space-y-4">
                        {/* Vendor Dropdown */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label htmlFor="formWorkerVendor" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                              Assign to Vendor (Optional)
                            </label>
                            {workerForm.vendorId && (
                              <button
                                type="button"
                                onClick={() => handleVendorSelect('')}
                                className="text-[10px] text-red-500 hover:text-red-700 font-semibold cursor-pointer"
                              >
                                Reset to Independent
                              </button>
                            )}
                          </div>
                          <div className="relative group">
                            <FiBriefcase className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-3.5 h-3.5 pointer-events-none" />
                            <select
                              id="formWorkerVendor"
                              value={workerForm.vendorId}
                              onChange={(e) => handleVendorSelect(e.target.value)}
                              disabled={vendorsLoading}
                              className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition cursor-pointer"
                            >
                              <option value="">— Independent Labour (No Vendor) —</option>
                              {vendors.map((v) => (
                                <option key={v._id} value={v._id}>
                                  {v.businessName || v.name} {v.phone ? `(${v.phone})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                          {workerForm.vendorId ? (
                            <p className="mt-1 text-[10px] text-blue-600 font-medium flex items-center gap-1">
                              <FiCheckCircle className="w-3 h-3 text-blue-500 shrink-0" />
                              <span>Filtered: Showing only this vendor's assigned services and zones</span>
                            </p>
                          ) : (
                            <p className="mt-1 text-[10px] text-gray-400">
                              Independent Labour has access to all active platform service categories and zones.
                            </p>
                          )}
                        </div>

                        {/* Vendor Assigned Zone Selection */}
                        <div>
                          {(() => {
                            const availableZonesList = workerForm.vendorId ? vendorZones : platformZones;
                            const filteredZones = zoneSearch.trim()
                              ? availableZonesList.filter(z => (z.name || '').toLowerCase().includes(zoneSearch.toLowerCase()))
                              : availableZonesList;

                            return (
                              <>
                                <div className="flex items-center justify-between mb-1.5">
                                  <div className="flex items-center gap-2">
                                    <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                                      Operating Zones * {workerForm.vendorId ? `(Vendor's Zones)` : '(Platform Zones)'}
                                    </label>
                                    {availableZonesList.length > 0 && (
                                      <span className="text-[10px] font-bold text-green-700 bg-green-50 px-2 py-0.5 rounded-full border border-green-200">
                                        {workerForm.zoneIds.length} Selected
                                      </span>
                                    )}
                                  </div>

                                  {availableZonesList.length > 1 && (
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={handleSelectAllZones}
                                        className="text-[10px] font-bold text-green-600 hover:text-green-700 hover:underline cursor-pointer"
                                      >
                                        Select All
                                      </button>
                                      <span className="text-gray-300 text-[10px]">|</span>
                                      <button
                                        type="button"
                                        onClick={handleClearAllZones}
                                        className="text-[10px] font-semibold text-gray-400 hover:text-red-500 cursor-pointer"
                                      >
                                        Clear
                                      </button>
                                    </div>
                                  )}
                                </div>

                                {loadingVendorCats ? (
                                  <div className="p-3 border border-gray-100 rounded-xl bg-gray-50 flex items-center gap-2 text-xs text-gray-500">
                                    <div className="w-3.5 h-3.5 border-2 border-green-500 border-t-transparent rounded-full animate-spin" />
                                    <span>Loading vendor zones...</span>
                                  </div>
                                ) : workerForm.vendorId && vendorZones.length === 0 ? (
                                  <div className="p-3 border border-amber-200 bg-amber-50 rounded-xl text-xs text-amber-800">
                                    <p className="font-semibold">Selected vendor has no zones assigned.</p>
                                    <p className="text-[10px] text-amber-600 mt-0.5">
                                      Please assign zones to this vendor in Edit Vendor Settings, or keep worker as independent.
                                    </p>
                                  </div>
                                ) : (
                                  <div>
                                    {availableZonesList.length > 6 && (
                                      <div className="relative mb-2">
                                        <FiSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
                                        <input
                                          type="text"
                                          placeholder="Filter zones..."
                                          value={zoneSearch}
                                          onChange={(e) => setZoneSearch(e.target.value)}
                                          className="w-full bg-gray-50 border border-gray-200 rounded-lg pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:border-green-500"
                                        />
                                      </div>
                                    )}

                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto border border-gray-100 rounded-xl p-2 bg-gray-50">
                                      {filteredZones.map((z) => {
                                        const isSelected = workerForm.zoneIds.includes(z._id);
                                        return (
                                          <button
                                            key={z._id}
                                            type="button"
                                            onClick={() => handleZoneToggle(z._id)}
                                            className={`p-2 rounded-lg text-left text-xs font-semibold border transition flex items-center justify-between cursor-pointer ${
                                              isSelected
                                                ? 'bg-green-600 text-white border-green-600 shadow-xs'
                                                : 'bg-white text-gray-700 border-gray-200 hover:border-gray-300'
                                            }`}
                                          >
                                            <span className="truncate pr-1 flex items-center gap-1.5">
                                              <FiMapPin className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-white' : 'text-gray-400'}`} />
                                              <span className="truncate">{z.name}</span>
                                            </span>
                                            {isSelected ? (
                                              <FiCheck className="w-3.5 h-3.5 text-white shrink-0 ml-1" />
                                            ) : (
                                              <span className="w-3.5 h-3.5 rounded border border-gray-300 shrink-0 ml-1" />
                                            )}
                                          </button>
                                        );
                                      })}
                                    </div>

                                    {filteredZones.length === 0 && (
                                      <p className="text-center text-xs text-gray-400 py-3">No matching zones found</p>
                                    )}
                                  </div>
                                )}
                              </>
                            );
                          })()}
                        </div>

                        {/* Skills Selection */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                              Skills / Categories * {workerForm.vendorId ? '(Vendor Services)' : '(All Services)'}
                            </label>
                            {activeCategories.length > 0 && (
                              <span className="text-[10px] text-gray-500 font-medium">
                                {workerForm.serviceCategories.length} selected
                              </span>
                            )}
                          </div>

                          {loadingVendorCats ? (
                            <div className="p-5 border border-gray-100 rounded-xl bg-gray-50 flex items-center justify-center gap-2 text-xs text-gray-500">
                              <div className="w-3.5 h-3.5 border-2 border-green-500 border-t-transparent rounded-full animate-spin" />
                              <span>Loading vendor services...</span>
                            </div>
                          ) : activeCategories.length === 0 ? (
                            <div className="p-4 border border-amber-200 bg-amber-50 rounded-xl text-center">
                              <p className="text-xs text-amber-800 font-semibold">
                                {workerForm.vendorId
                                  ? 'No active services configured for this vendor.'
                                  : 'No service categories found.'}
                              </p>
                              {workerForm.vendorId && (
                                <p className="text-[10px] text-amber-600 mt-1">
                                  Please configure services for this vendor first, or assign as Independent Labour.
                                </p>
                              )}
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-52 overflow-y-auto border border-gray-100 rounded-xl p-2 bg-gray-50">
                              {activeCategories.map((cat) => {
                                const catId = cat._id || cat.id;
                                const isSelected = workerForm.serviceCategories.includes(catId);
                                return (
                                  <button
                                    key={catId}
                                    type="button"
                                    onClick={() => handleCategoryToggle(catId)}
                                    className={`p-2 rounded-lg text-left text-xs font-semibold border transition flex items-center justify-between cursor-pointer ${
                                      isSelected
                                        ? 'bg-green-50 text-green-600 border-green-200 shadow-xs'
                                        : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300'
                                    }`}
                                  >
                                    <span className="truncate pr-1">{cat.title}</span>
                                    {isSelected && <FiCheck className="w-3.5 h-3.5 text-green-600 shrink-0" />}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* TAB 3: ADDRESS & VERIFICATION */}
                    {activeTab === 'address' && (
                      <div className="space-y-4">
                        {/* Operating Service Zone (Platform is Zone-based) */}
                        <div className="bg-green-50/70 border border-green-200/80 rounded-xl p-3.5">
                          <div className="flex items-center justify-between mb-1.5">
                            <label htmlFor="formWorkerZoneAddress" className="block text-[10px] font-bold text-green-900 uppercase tracking-wide flex items-center gap-1">
                              <FiMapPin className="w-3.5 h-3.5 text-green-700" />
                              Service Zone * {workerForm.vendorId ? `(Vendor's Zone${vendorZones.length !== 1 ? 's' : ''})` : '(Platform Zones)'}
                            </label>
                            {workerForm.vendorId ? (
                              <span className="text-[10px] font-semibold text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded-md border border-blue-200 flex items-center gap-1">
                                <FiCheckCircle className="w-3 h-3 text-blue-600" />
                                Filtered to Vendor ({vendorZones.length} available)
                              </span>
                            ) : (
                              <span className="text-[10px] text-gray-500 font-medium">Independent Labour</span>
                            )}
                          </div>

                          {loadingVendorCats ? (
                            <div className="p-2.5 bg-white rounded-lg border border-gray-200 flex items-center gap-2 text-xs text-gray-500">
                              <div className="w-3 h-3 border-2 border-green-500 border-t-transparent rounded-full animate-spin" />
                              <span>Loading vendor zones...</span>
                            </div>
                          ) : workerForm.vendorId && vendorZones.length === 0 ? (
                            <div className="p-2.5 bg-amber-50 rounded-lg border border-amber-200 text-xs text-amber-800">
                              Selected vendor has no assigned zones. Please assign zones to the vendor first in Vendor Settings.
                            </div>
                          ) : (
                            <div>
                              <div className="relative group">
                                <FiMapPin className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-3.5 h-3.5 pointer-events-none" />
                                <select
                                  id="formWorkerZoneAddress"
                                  value={workerForm.zoneId}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setWorkerForm(prev => ({
                                      ...prev,
                                      zoneId: val,
                                      zoneIds: val ? [val] : []
                                    }));
                                  }}
                                  className="w-full bg-white border border-gray-300 rounded-lg pl-9 pr-3 py-2 text-xs text-gray-800 focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 font-medium cursor-pointer"
                                >
                                  <option value="">— Select Operating Zone —</option>
                                  {(workerForm.vendorId ? vendorZones : platformZones).map((z) => (
                                    <option key={z._id} value={z._id}>
                                      {z.name}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              {/* Quick Select Buttons if multiple zones */}
                              {(workerForm.vendorId ? vendorZones : platformZones).length > 1 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {(workerForm.vendorId ? vendorZones : platformZones).map((z) => {
                                    const isSelected = workerForm.zoneId === z._id;
                                    return (
                                      <button
                                        key={z._id}
                                        type="button"
                                        onClick={() => setWorkerForm(prev => ({
                                          ...prev,
                                          zoneId: z._id,
                                          zoneIds: [z._id]
                                        }))}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition flex items-center gap-1 cursor-pointer ${
                                          isSelected
                                            ? 'bg-green-600 text-white border-green-600 shadow-xs'
                                            : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400'
                                        }`}
                                      >
                                        <FiMapPin className="w-3 h-3" />
                                        <span>{z.name}</span>
                                        {isSelected && <FiCheck className="w-3 h-3 ml-0.5" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Worker Personal / Residential Address */}
                        <div className="pt-1">
                          <p className="text-xs font-bold text-gray-700">Worker's Residential Address</p>
                          <p className="text-[10px] text-gray-400">Personal address for KYC, police verification & identity records</p>
                        </div>

                        {/* Address Line 1 */}
                        <div>
                          <label htmlFor="formWorkerAddress" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                            Street Address (House / Flat / Area)
                          </label>
                          <input
                            id="formWorkerAddress"
                            type="text"
                            placeholder="Flat/House No., Building, Street Area"
                            value={workerForm.addressLine1}
                            onChange={(e) => setWorkerForm({ ...workerForm, addressLine1: e.target.value })}
                            className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition"
                          />
                        </div>

                        {/* City, State, Pincode */}
                        <div className="grid grid-cols-3 gap-3">
                          <div>
                            <label htmlFor="formWorkerCity" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                              City
                            </label>
                            <input
                              id="formWorkerCity"
                              type="text"
                              placeholder="City"
                              value={workerForm.city}
                              onChange={(e) => setWorkerForm({ ...workerForm, city: e.target.value })}
                              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition"
                            />
                          </div>
                          <div>
                            <label htmlFor="formWorkerState" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                              State
                            </label>
                            <input
                              id="formWorkerState"
                              type="text"
                              placeholder="State"
                              value={workerForm.state}
                              onChange={(e) => setWorkerForm({ ...workerForm, state: e.target.value })}
                              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition"
                            />
                          </div>
                          <div>
                            <label htmlFor="formWorkerPincode" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                              Pincode
                            </label>
                            <input
                              id="formWorkerPincode"
                              type="text"
                              maxLength="6"
                              placeholder="Pincode"
                              value={workerForm.pincode}
                              onChange={(e) => setWorkerForm({ ...workerForm, pincode: e.target.value.replace(/\D/g, '') })}
                              className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition"
                            />
                          </div>
                        </div>

                        {/* Aadhar Details */}
                        <div className="border-t border-gray-100 pt-3">
                          <p className="text-xs font-bold text-gray-700 mb-2">Aadhar Verification Details</p>
                          <div>
                            <label htmlFor="formWorkerAadhar" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                              Aadhar Number
                            </label>
                            <div className="relative group">
                              <FiFileText className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
                              <input
                                id="formWorkerAadhar"
                                type="text"
                                maxLength="12"
                                placeholder="12-digit Aadhar number"
                                value={workerForm.aadharNumber}
                                onChange={(e) => setWorkerForm({ ...workerForm, aadharNumber: e.target.value.replace(/\D/g, '') })}
                                className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition"
                              />
                            </div>
                          </div>

                          <div className="mt-3">
                            <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">
                              Aadhar Card Document
                            </label>
                            <div className="flex items-center gap-3">
                              {workerForm.aadharDocument ? (
                                <div className="relative w-20 h-14 rounded-lg overflow-hidden border border-gray-200 shrink-0 bg-gray-100">
                                  <img src={workerForm.aadharDocument} alt="Aadhar Preview" className="w-full h-full object-cover" />
                                </div>
                              ) : null}
                              <div>
                                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-semibold text-gray-700 hover:bg-gray-50 transition cursor-pointer shadow-xs">
                                  <FiFileText className="w-3.5 h-3.5 text-gray-500" />
                                  <span>{workerForm.aadharDocument ? 'Replace Document' : 'Upload Aadhar Image'}</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={(e) => handleImageUpload(e, 'aadharDocument')}
                                  />
                                </label>
                                {workerForm.aadharDocument && (
                                  <button
                                    type="button"
                                    onClick={() => setWorkerForm(prev => ({ ...prev, aadharDocument: '' }))}
                                    className="ml-2 text-xs text-red-500 hover:text-red-700 font-semibold cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Modal Footer */}
                  <div className="px-6 py-3.5 border-t border-gray-100 bg-gray-50/50 flex justify-between items-center shrink-0">
                    <div className="flex gap-2">
                      {activeTab !== 'basic' && (
                        <button
                          type="button"
                          onClick={() => setActiveTab(activeTab === 'address' ? 'skills' : 'basic')}
                          className="px-3 py-1.5 border border-gray-200 text-gray-600 font-semibold rounded-lg hover:bg-white transition text-xs cursor-pointer"
                        >
                          Back
                        </button>
                      )}
                      {activeTab !== 'address' && (
                        <button
                          type="button"
                          onClick={() => setActiveTab(activeTab === 'basic' ? 'skills' : 'address')}
                          className="px-3 py-1.5 bg-gray-100 text-gray-700 font-semibold rounded-lg hover:bg-gray-200 transition text-xs cursor-pointer"
                        >
                          Next
                        </button>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowModal(false)}
                        className="px-4 py-2 border border-gray-200 text-gray-600 font-semibold rounded-lg hover:bg-white transition text-xs cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingWorker || loadingVendorCats || (workerForm.vendorId && activeCategories.length === 0)}
                        className="px-4 py-2 bg-green-600 hover:bg-green-500 text-white font-semibold rounded-lg transition disabled:opacity-50 text-xs cursor-pointer"
                      >
                        {savingWorker ? 'Saving...' : (modalMode === 'edit' ? 'Update Profile' : 'Save Worker')}
                      </button>
                    </div>
                  </div>
                </form>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>
    </div>
  );
};

export default AllWorkers;

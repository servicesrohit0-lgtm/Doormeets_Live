import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FiSearch, FiUser, FiPhone, FiMail, FiCheckCircle, FiSlash, FiCheck, FiTrash2, FiBriefcase, FiXCircle, FiTrendingUp, FiPlus, FiX } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import adminWorkerService from '../../../../services/adminWorkerService';
import { categoryService } from '../../../../services/catalogService';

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

  const [showAddModal, setShowAddModal] = useState(false);
  const [addingWorker, setAddingWorker] = useState(false);
  const [newWorker, setNewWorker] = useState({
    name: '',
    phone: '',
    serviceCategories: [],
    vendorId: ''
  });
  const [categories, setCategories] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [vendorsLoading, setVendorsLoading] = useState(false);
  const [vendorCategories, setVendorCategories] = useState([]);
  const [loadingVendorCats, setLoadingVendorCats] = useState(false);

  // Debounce search
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 500);
    return () => clearTimeout(timer);
  }, [search]);

  const resetForm = () => {
    setNewWorker({
      name: '',
      phone: '',
      serviceCategories: [],
      vendorId: ''
    });
    setVendorCategories([]);
  };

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
    // The admin categories list (used everywhere else in the panel) — NOT the public/user-facing
    // one, which requires resolving a zone from lat/lng and returns an empty list without it
    // (this form has no location context at all, so that endpoint always came back empty here).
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
  }, []);

  const handleVendorSelect = async (vendorId) => {
    setNewWorker(prev => ({
      ...prev,
      vendorId,
      serviceCategories: []
    }));

    if (!vendorId) {
      setVendorCategories([]);
      return;
    }

    try {
      setLoadingVendorCats(true);
      const res = await adminWorkerService.getVendorCategories(vendorId);
      if (res.success) {
        setVendorCategories(res.categories || []);
      } else {
        setVendorCategories([]);
        toast.error(res.message || 'Failed to load vendor categories');
      }
    } catch (err) {
      console.error('Error fetching vendor categories:', err);
      setVendorCategories([]);
      toast.error('Failed to load categories for selected vendor');
    } finally {
      setLoadingVendorCats(false);
    }
  };

  const handleAddWorkerSubmit = async (e) => {
    e.preventDefault();
    if (!newWorker.name || newWorker.name.length < 2) {
      toast.error('Please enter a valid name (min 2 chars)');
      return;
    }
    if (!newWorker.phone || newWorker.phone.length !== 10) {
      toast.error('Please enter a valid 10-digit phone number');
      return;
    }
    if (newWorker.serviceCategories.length === 0) {
      toast.error('Please select at least one skill/category');
      return;
    }

    try {
      setAddingWorker(true);
      const payload = {
        name: newWorker.name.trim(),
        phone: newWorker.phone.trim(),
        serviceCategories: newWorker.serviceCategories,
        vendorId: newWorker.vendorId || null
      };
      const response = await adminWorkerService.createWorker(payload);
      if (response.success) {
        toast.success(response.message || 'Worker created successfully!');
        setShowAddModal(false);
        resetForm();
        fetchWorkers();
      }
    } catch (error) {
      console.error(error);
      toast.error(error.response?.data?.message || 'Failed to create worker');
    } finally {
      setAddingWorker(false);
    }
  };

  const handleCategoryToggle = (catId) => {
    setNewWorker(prev => {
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
              onClick={() => setShowAddModal(true)}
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
                        <div className="w-8 h-8 rounded-full bg-green-100 flex items-center justify-center text-green-700 font-bold text-xs shrink-0">
                          {worker.name ? worker.name.charAt(0).toUpperCase() : 'W'}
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
                        </div>
                      ) : (
                        <span className="bg-purple-50 text-purple-700 border border-purple-100 rounded-full px-2 py-0.5 text-[9px] font-bold inline-block">
                          Independent Labour
                        </span>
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
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider ${worker.isActive
                        ? 'bg-green-100 text-green-700'
                        : 'bg-red-100 text-red-700'
                        }`}>
                        {worker.isActive ? 'Active' : 'Blocked'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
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
                            onClick={() => handleStatusToggle(worker._id, worker.isActive)}
                            className={`p-1.5 rounded-lg transition-colors ${worker.isActive
                              ? 'text-red-500 hover:bg-red-50'
                              : 'text-green-500 hover:bg-green-50'
                              }`}
                            title={worker.isActive ? 'Block Worker' : 'Activate Worker'}
                          >
                            {worker.isActive ? <FiSlash className="w-3.5 h-3.5" /> : <FiCheck className="w-3.5 h-3.5" />}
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

      {/* Add Worker Modal */}
      <AnimatePresence>
        {showAddModal && (() => {
          const activeCategories = newWorker.vendorId ? vendorCategories : categories;
          return (
            <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white rounded-2xl p-5 shadow-2xl border border-gray-100 max-w-lg w-full"
              >
                <div className="flex justify-between items-center mb-4">
                  <div>
                    <h3 className="font-bold text-gray-800 text-sm">Add New Worker</h3>
                    <p className="text-[11px] text-gray-400">Create a vendor-linked worker or independent labour</p>
                  </div>
                  <button
                    onClick={() => {
                      resetForm();
                      setShowAddModal(false);
                    }}
                    className="p-1 hover:bg-gray-100 text-gray-400 hover:text-gray-600 rounded-full transition cursor-pointer"
                  >
                    <FiX className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleAddWorkerSubmit} className="space-y-3.5">
                  <div>
                    <label htmlFor="workerName" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">Full Name</label>
                    <div className="relative group">
                      <FiUser className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
                      <input
                        id="workerName"
                        type="text"
                        required
                        placeholder="Worker full name"
                        value={newWorker.name}
                        onChange={(e) => setNewWorker({ ...newWorker, name: e.target.value })}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="workerPhone" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1">Phone Number</label>
                    <div className="relative group">
                      <FiPhone className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
                      <input
                        id="workerPhone"
                        type="tel"
                        required
                        maxLength="10"
                        placeholder="10-digit mobile number"
                        value={newWorker.phone}
                        onChange={(e) => setNewWorker({ ...newWorker, phone: e.target.value.replace(/\D/g, '') })}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 text-gray-700 transition"
                      />
                    </div>
                  </div>

                  {/* Vendor Selection Dropdown */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="workerVendor" className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                        Assign to Vendor (Optional)
                      </label>
                      {newWorker.vendorId && (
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
                        id="workerVendor"
                        value={newWorker.vendorId}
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
                    {newWorker.vendorId ? (
                      <p className="mt-1 text-[10px] text-blue-600 font-medium flex items-center gap-1">
                        <FiCheckCircle className="w-3 h-3 text-blue-500 shrink-0" />
                        <span>Showing only this vendor's assigned services</span>
                      </p>
                    ) : (
                      <p className="mt-1 text-[10px] text-gray-400">
                        Select a vendor to restrict skills to that vendor's services, or leave unassigned for independent labour.
                      </p>
                    )}
                  </div>

                  {/* Skills / Categories Selection */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                        Skills / Categories {newWorker.vendorId ? '(Vendor Services)' : '(All Services)'}
                      </label>
                      {activeCategories.length > 0 && (
                        <span className="text-[10px] text-gray-500 font-medium">
                          {newWorker.serviceCategories.length} selected
                        </span>
                      )}
                    </div>

                    {loadingVendorCats ? (
                      <div className="p-4 border border-gray-100 rounded-xl bg-gray-50 flex items-center justify-center gap-2 text-xs text-gray-500">
                        <div className="w-3.5 h-3.5 border-2 border-green-500 border-t-transparent rounded-full animate-spin" />
                        <span>Loading vendor services...</span>
                      </div>
                    ) : activeCategories.length === 0 ? (
                      <div className="p-3.5 border border-amber-200 bg-amber-50 rounded-xl text-center">
                        <p className="text-xs text-amber-800 font-semibold">
                          {newWorker.vendorId
                            ? 'No active services configured for this vendor.'
                            : 'No service categories found.'}
                        </p>
                        {newWorker.vendorId && (
                          <p className="text-[10px] text-amber-600 mt-1">
                            Please configure services for this vendor first, or create as Independent Labour.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 max-h-44 overflow-y-auto border border-gray-100 rounded-xl p-2 bg-gray-50">
                        {activeCategories.map((cat) => {
                          const catId = cat._id || cat.id;
                          const isSelected = newWorker.serviceCategories.includes(catId);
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

                  <div className="pt-2 flex justify-end space-x-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        resetForm();
                        setShowAddModal(false);
                      }}
                      className="px-4 py-2 border border-gray-200 text-gray-600 font-semibold rounded-lg hover:bg-gray-50 transition cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={addingWorker || loadingVendorCats || (newWorker.vendorId && activeCategories.length === 0)}
                      className="px-4 py-2 bg-green-600 hover:bg-green-500 text-white font-semibold rounded-lg transition disabled:opacity-50 cursor-pointer"
                    >
                      {addingWorker ? 'Adding...' : 'Add Worker'}
                    </button>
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

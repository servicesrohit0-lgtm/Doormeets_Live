import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  FiShield,
  FiClock,
  FiCheckCircle,
  FiXCircle,
  FiEdit,
  FiSave,
  FiDownload,
  FiEye,
  FiUser,
  FiExternalLink,
  FiFileText,
  FiUploadCloud,
  FiX,
  FiCheck
} from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import api from '../../../../services/api';
import adminVendorService from '../../../../services/adminVendorService';
import CardShell from '../UserCategories/components/CardShell';
import Modal from '../UserCategories/components/Modal';
import DocumentViewerModal, { isPdfDocument } from '../../components/DocumentViewerModal';
import useAdminRole from '../../hooks/useAdminRole';

const PoliceVerification = () => {
  const { can } = useAdminRole();
  const canEditPV = can('vendors_police', 'edit');
  const canApprovePV = can('vendors_police', 'approve');
  const canConfigurePV = can('vendors_police', 'configure');
  const fileInputRef = useRef(null);
  const [graceDays, setGraceDays] = useState(7);
  const [isSavingDays, setIsSavingDays] = useState(false);
  const [vendors, setVendors] = useState([]);
  const [loadingVendors, setLoadingVendors] = useState(true);
  const [selectedVendor, setSelectedVendor] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);

  // Edit / Replace Document State
  const [isEditMode, setIsEditMode] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [newDocUrl, setNewDocUrl] = useState('');
  const [newDocName, setNewDocName] = useState('');
  const [updateStatus, setUpdateStatus] = useState('submitted');
  const [isSavingDoc, setIsSavingDoc] = useState(false);

  useEffect(() => {
    fetchSettings();
    loadVendors();
  }, []);

  const fetchSettings = async () => {
    try {
      const response = await api.get('/admin/settings');
      if (response.data?.success && response.data?.settings) {
        setGraceDays(response.data.settings.policeVerificationDays || 7);
      }
    } catch (err) {
      console.error('Failed to fetch settings:', err);
    }
  };

  const loadVendors = async () => {
    try {
      setLoadingVendors(true);
      const response = await adminVendorService.getAllVendors();
      if (response.success) {
        setVendors(response.data || []);
      }
    } catch (err) {
      console.error('Failed to load vendors:', err);
    } finally {
      setLoadingVendors(false);
    }
  };

  const openViewModal = (vendor) => {
    setSelectedVendor(vendor);
    setIsEditMode(false);
    setNewDocUrl('');
    setNewDocName('');
    setUpdateStatus(vendor.policeVerification?.status === 'approved' ? 'approved' : 'submitted');
    setIsModalOpen(true);
  };

  const openEditModal = (vendor) => {
    setSelectedVendor(vendor);
    setIsEditMode(true);
    setNewDocUrl('');
    setNewDocName('');
    setUpdateStatus(vendor.policeVerification?.status === 'approved' ? 'approved' : 'submitted');
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setSelectedVendor(null);
    setIsEditMode(false);
    setNewDocUrl('');
    setNewDocName('');
    setUploadingDoc(false);
    setIsSavingDoc(false);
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

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImg = file.type.startsWith('image/');
    if (!isPdf && !isImg) {
      toast.error('Please select an image (JPG, PNG, WebP) or PDF file.');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error('File size must be less than 5MB.');
      return;
    }

    setUploadingDoc(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await api.post('/admin/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.success && res.data?.imageUrl) {
        setNewDocUrl(res.data.imageUrl);
        setNewDocName(file.name);
        toast.success('Document uploaded successfully!');
      } else {
        toast.error('Failed to upload file.');
      }
    } catch (err) {
      console.error('Upload error:', err);
      toast.error(err.response?.data?.message || 'Failed to upload document.');
    } finally {
      setUploadingDoc(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSaveGraceDays = async () => {
    if (!canConfigurePV) {
      toast.error('You do not have permission to change grace period (View Only mode)');
      return;
    }
    if (graceDays < 1) {
      toast.error('Grace days must be at least 1 day.');
      return;
    }
    setIsSavingDays(true);
    try {
      const response = await api.put('/admin/settings', {
        policeVerificationDays: graceDays
      });
      if (response.data?.success) {
        toast.success('Grace period updated successfully!');
      } else {
        toast.error('Failed to update grace period');
      }
    } catch (err) {
      console.error(err);
      toast.error('Error saving settings');
    } finally {
      setIsSavingDays(false);
    }
  };

  const handleSaveNewDocument = async () => {
    if (!canEditPV) {
      toast.error('You do not have permission to edit verification (View Only mode)');
      return;
    }
    if (!selectedVendor) return;
    if (!newDocUrl) {
      toast.error('Please upload or enter a new document first.');
      return;
    }

    setIsSavingDoc(true);
    try {
      const res = await api.put(`/admin/police-verification/${selectedVendor._id}/document`, {
        documentUrl: newDocUrl,
        status: updateStatus
      });
      if (res.data?.success) {
        toast.success(res.data.message || 'Police verification document updated successfully!');
        await loadVendors();
        setSelectedVendor(prev => ({
          ...prev,
          policeVerification: {
            ...prev.policeVerification,
            documentUrl: newDocUrl,
            status: updateStatus,
            submittedAt: new Date()
          }
        }));
        setNewDocUrl('');
        setNewDocName('');
        setIsEditMode(false);
      } else {
        toast.error(res.data?.message || 'Failed to update document.');
      }
    } catch (err) {
      console.error('Save document error:', err);
      toast.error(err.response?.data?.message || 'Failed to update document.');
    } finally {
      setIsSavingDoc(false);
    }
  };

  const handleApprovePV = async (vendorId, documentUrl = null) => {
    if (!canApprovePV) {
      toast.error('You do not have permission to approve verifications (View Only mode)');
      return;
    }
    const vendorObj = vendors.find(v => v._id === vendorId);
    const finalDoc = documentUrl || vendorObj?.policeVerification?.documentUrl;
    if (vendorObj?.policeVerification?.method === 'admin' && !finalDoc) {
      toast.error('Please upload a police verification document first.');
      return;
    }

    if (!window.confirm('Are you sure you want to approve this vendor\'s police verification?')) {
      return;
    }
    try {
      const res = await api.post(`/admin/police-verification/${vendorId}/approve`, {
        documentUrl: finalDoc || undefined
      });
      if (res.data?.success) {
        toast.success(res.data.message || 'Vendor police verification approved!');
        loadVendors();
        closeModal();
      } else {
        toast.error(res.data?.message || 'Failed to approve.');
      }
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Failed to approve verification.');
    }
  };

  const handleRejectPV = async (vendorId) => {
    if (!canApprovePV) {
      toast.error('You do not have permission to reject verifications (View Only mode)');
      return;
    }
    const reason = window.prompt('Enter rejection reason:');
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error('Rejection reason is required.');
      return;
    }

    try {
      const res = await api.post(`/admin/police-verification/${vendorId}/reject`, { reason });
      if (res.data?.success) {
        toast.success('Vendor police verification rejected.');
        loadVendors();
        closeModal();
      } else {
        toast.error(res.data?.message || 'Failed to reject.');
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to reject verification.');
    }
  };

  // Filter vendors with active/pending police verification
  const pvVendors = vendors.filter(v => v.policeVerification);

  const getRemainingDays = (dueDate) => {
    if (!dueDate) return 'N/A';
    const diffTime = new Date(dueDate) - new Date();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays > 0 ? `${diffDays} days` : 'Expired';
  };

  return (
    <div className="space-y-6">
      {/* Configuration Card */}
      <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 max-w-xl">
        <h3 className="text-sm font-black text-gray-800 mb-2 flex items-center gap-2">
          <FiShield className="text-blue-600" />
          Police Verification Grace Period Settings
        </h3>
        <p className="text-xs text-gray-500 mb-6 leading-relaxed">
          Configure the number of days a vendor has to complete their police verification before their application is automatically rejected.
        </p>
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <input
              type="number"
              min="1"
              disabled={!canConfigurePV}
              value={graceDays}
              onChange={(e) => setGraceDays(parseInt(e.target.value) || 1)}
              className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm font-bold text-gray-800 disabled:opacity-75 disabled:cursor-not-allowed"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400">Days</span>
          </div>
          {canConfigurePV && (
            <button
              onClick={handleSaveGraceDays}
              disabled={isSavingDays}
              className="px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-2xl font-semibold transition text-sm cursor-pointer shadow-lg shadow-blue-500/20 active:scale-95 flex items-center gap-2"
            >
              {isSavingDays ? 'Saving...' : 'Save Config'}
              <FiSave />
            </button>
          )}
        </div>
      </div>

      {/* List of PV Vendors */}
      <CardShell
        icon={FiClock}
        title="Police Verifications Queue"
        subtitle="Review and manage police verification documents"
      >
        <div className="overflow-x-auto rounded-xl border border-gray-100">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50/50">
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Vendor</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Method</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Status</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Due Date</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Time Left</th>
                <th className="px-4 py-3 text-[10px] font-bold text-gray-500 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {loadingVendors ? (
                <tr>
                  <td colSpan="6" className="px-4 py-8 text-center text-xs text-gray-500">Loading verification records...</td>
                </tr>
              ) : pvVendors.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-4 py-8 text-center text-xs text-gray-500">No verification records found.</td>
                </tr>
              ) : (
                pvVendors.map((vendor) => {
                  const pv = vendor.policeVerification || {};
                  const diffTime = pv.dueDate ? new Date(pv.dueDate) - new Date() : 0;
                  const isExpired = diffTime <= 0;

                  return (
                    <tr key={vendor._id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3">
                        <div>
                          <p className="font-bold text-gray-900 text-xs">{vendor.name}</p>
                          <p className="text-[10px] text-gray-500">{vendor.phone}</p>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs font-bold capitalize text-gray-700">
                          {pv.method || 'self'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider border ${
                          pv.status === 'approved' ? 'bg-green-50 text-green-700 border-green-100' :
                          pv.status === 'submitted' ? 'bg-blue-50 text-blue-700 border-blue-100' :
                          pv.status === 'rejected' ? 'bg-red-50 text-red-700 border-red-100' :
                          'bg-yellow-50 text-yellow-700 border-yellow-100'
                        }`}>
                          {pv.status || 'pending'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-[10px] text-gray-600 font-medium">
                          {pv.dueDate ? new Date(pv.dueDate).toLocaleDateString() : 'N/A'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`text-[10px] font-bold ${isExpired && pv.status === 'pending' ? 'text-rose-600' : 'text-gray-600'}`}>
                          {getRemainingDays(pv.dueDate)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => openViewModal(vendor)}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                            title="View Certificate"
                          >
                            <FiEye className="w-4 h-4" />
                          </button>
                          {canEditPV && (
                            <button
                              onClick={() => openEditModal(vendor)}
                              className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition cursor-pointer"
                              title="Edit / Change Document"
                            >
                              <FiEdit className="w-4 h-4" />
                            </button>
                          )}
                          {canApprovePV && pv.status !== 'approved' && (
                            <>
                              <button
                                onClick={() => {
                                  if (pv.method === 'admin' && !pv.documentUrl) {
                                    openEditModal(vendor);
                                    toast.error('Please upload the police verification document first.');
                                  } else {
                                    handleApprovePV(vendor._id);
                                  }
                                }}
                                className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg transition cursor-pointer"
                                title="Approve"
                              >
                                <FiCheckCircle className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleRejectPV(vendor._id)}
                                className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                                title="Reject"
                              >
                                <FiXCircle className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CardShell>

      {/* View & Edit Document Modal */}
      {selectedVendor && (
        <Modal
          isOpen={isModalOpen}
          onClose={closeModal}
          title={`Police Verification - ${selectedVendor.name || 'Vendor'}`}
          size="md"
        >
          <div className="space-y-4">
            {/* Vendor Info Bar */}
            <div className="flex items-center justify-between p-3 bg-gray-50 rounded-2xl border border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-xs">
                  {selectedVendor.name ? selectedVendor.name.charAt(0).toUpperCase() : 'V'}
                </div>
                <div>
                  <h4 className="text-xs font-bold text-gray-900 leading-none">{selectedVendor.name}</h4>
                  <p className="text-[10px] text-gray-500 mt-0.5">{selectedVendor.phone} • Method: <span className="capitalize">{selectedVendor.policeVerification?.method || 'self'}</span></p>
                </div>
              </div>
              <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider border ${
                selectedVendor.policeVerification?.status === 'approved' ? 'bg-green-50 text-green-700 border-green-100' :
                selectedVendor.policeVerification?.status === 'submitted' ? 'bg-blue-50 text-blue-700 border-blue-100' :
                selectedVendor.policeVerification?.status === 'rejected' ? 'bg-red-50 text-red-700 border-red-100' :
                'bg-yellow-50 text-yellow-700 border-yellow-100'
              }`}>
                {selectedVendor.policeVerification?.status || 'pending'}
              </span>
            </div>

            {/* Mode Switch Tabs if canEdit */}
            {canEditPV && (
              <div className="flex border-b border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsEditMode(false)}
                  className={`flex-1 py-2 text-xs font-bold border-b-2 transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    !isEditMode
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-gray-400 hover:text-gray-600'
                  }`}
                >
                  <FiEye className="w-3.5 h-3.5" /> View Certificate
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditMode(true)}
                  className={`flex-1 py-2 text-xs font-bold border-b-2 transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    isEditMode
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-gray-400 hover:text-gray-600'
                  }`}
                >
                  <FiEdit className="w-3.5 h-3.5" />
                  {selectedVendor.policeVerification?.documentUrl ? 'Change / Replace Document' : 'Upload Document'}
                </button>
              </div>
            )}

            {/* Content: View Mode */}
            {!isEditMode && (
              <div className="space-y-4 text-center">
                {selectedVendor.policeVerification?.documentUrl ? (
                  <div className="space-y-3">
                    <div
                      onClick={() => setPreviewDoc({
                        url: selectedVendor.policeVerification.documentUrl,
                        title: `Police Verification Certificate - ${selectedVendor.name || 'Vendor'}`,
                        filename: `Police_Verification_${selectedVendor.name || 'Vendor'}`
                      })}
                      className="w-full h-72 rounded-2xl border border-gray-200 overflow-hidden cursor-pointer group relative bg-gray-50 flex items-center justify-center hover:border-blue-500 hover:shadow-md transition"
                      title="Click / Tap to view fullscreen"
                    >
                      {isPdfDocument(selectedVendor.policeVerification.documentUrl) ? (
                        <div className="flex flex-col items-center justify-center p-6 bg-gradient-to-br from-red-50 via-white to-red-50/50 w-full h-full">
                          <div className="w-16 h-16 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mb-2 shadow-sm group-hover:scale-110 transition-transform">
                            <FiFileText className="w-8 h-8" />
                          </div>
                          <span className="text-sm font-bold text-gray-800">Police Verification Certificate</span>
                          <span className="text-xs text-red-600 font-semibold mt-1">Tap to View PDF</span>
                        </div>
                      ) : (
                        <img
                          src={selectedVendor.policeVerification.documentUrl}
                          alt="PV Certificate"
                          className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-200"
                        />
                      )}
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white font-bold text-xs backdrop-blur-[1px]">
                        <FiEye className="w-4 h-4" /> Tap to View Fullscreen
                      </div>
                    </div>

                    <div className="flex items-center justify-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setPreviewDoc({
                          url: selectedVendor.policeVerification.documentUrl,
                          title: `Police Verification Certificate - ${selectedVendor.name || 'Vendor'}`,
                          filename: `Police_Verification_${selectedVendor.name || 'Vendor'}`
                        })}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs text-blue-600 bg-blue-50 hover:bg-blue-600 hover:text-white font-bold transition cursor-pointer"
                      >
                        <FiEye className="w-3.5 h-3.5" />
                        See Fullscreen
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleDownloadDocument(e, selectedVendor.policeVerification.documentUrl, `Police_Verification_${selectedVendor.name || 'Vendor'}.${isPdfDocument(selectedVendor.policeVerification.documentUrl) ? 'pdf' : 'jpg'}`)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs text-red-600 bg-red-50 hover:bg-red-600 hover:text-white font-bold transition cursor-pointer"
                      >
                        <FiDownload className="w-3.5 h-3.5" />
                        Download
                      </button>

                      {canEditPV && (
                        <button
                          type="button"
                          onClick={() => setIsEditMode(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs text-amber-700 bg-amber-50 hover:bg-amber-600 hover:text-white font-bold transition cursor-pointer"
                        >
                          <FiEdit className="w-3.5 h-3.5" />
                          Change / Replace
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="py-10 bg-gray-50 text-gray-500 font-medium text-xs border border-dashed border-gray-200 rounded-2xl flex flex-col items-center justify-center gap-3">
                    <FiShield className="text-4xl text-gray-300" />
                    <span>No certificate document has been uploaded yet.</span>
                    {canEditPV && (
                      <button
                        type="button"
                        onClick={() => setIsEditMode(true)}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl shadow-sm transition cursor-pointer flex items-center gap-1.5"
                      >
                        <FiUploadCloud className="w-4 h-4" /> Upload Document Now
                      </button>
                    )}
                  </div>
                )}

                {/* Footer Buttons for View Mode */}
                <div className="flex justify-end gap-2 pt-4 border-t border-gray-100">
                  {canApprovePV && selectedVendor.policeVerification?.status !== 'approved' && (
                    <>
                      <button
                        onClick={() => handleRejectPV(selectedVendor._id)}
                        className="px-4 py-2 border border-red-200 text-red-600 font-bold rounded-xl text-xs hover:bg-red-50 transition cursor-pointer"
                      >
                        Reject
                      </button>
                      <button
                        onClick={() => handleApprovePV(selectedVendor._id)}
                        className="px-5 py-2 bg-green-600 text-white font-bold rounded-xl text-xs hover:bg-green-500 transition cursor-pointer"
                      >
                        Approve
                      </button>
                    </>
                  )}
                  <button
                    onClick={closeModal}
                    className="px-4 py-2 bg-gray-100 text-gray-700 font-bold rounded-xl text-xs hover:bg-gray-200 transition cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            {/* Content: Edit / Replace Mode */}
            {isEditMode && (
              <div className="space-y-4">
                {/* Existing Document Info Pill */}
                {selectedVendor.policeVerification?.documentUrl && (
                  <div className="flex items-center justify-between p-2.5 bg-blue-50/60 border border-blue-100 rounded-xl text-xs">
                    <div className="flex items-center gap-2 truncate">
                      <FiFileText className="text-blue-600 flex-shrink-0" />
                      <span className="text-gray-700 font-semibold truncate">Current Document on File</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewDoc({
                        url: selectedVendor.policeVerification.documentUrl,
                        title: `Current Certificate - ${selectedVendor.name}`,
                        filename: `Police_Verification_${selectedVendor.name}`
                      })}
                      className="text-blue-600 font-bold hover:underline ml-2 flex-shrink-0 cursor-pointer"
                    >
                      View Current
                    </button>
                  </div>
                )}

                {/* Upload or Selected File Preview */}
                {newDocUrl ? (
                  <div className="relative rounded-2xl overflow-hidden border border-emerald-200 bg-emerald-50/40 p-4 flex flex-col items-center justify-center">
                    <div className="absolute top-2 right-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setNewDocUrl('');
                          setNewDocName('');
                        }}
                        className="p-1.5 bg-red-600 text-white rounded-full hover:bg-red-700 transition cursor-pointer shadow-sm"
                        title="Remove & Pick Another File"
                      >
                        <FiX className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {isPdfDocument(newDocUrl) ? (
                      <div className="flex flex-col items-center justify-center py-6 text-emerald-800">
                        <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mb-2 shadow-sm">
                          <FiFileText className="w-7 h-7" />
                        </div>
                        <span className="text-xs font-bold text-gray-800 text-center px-4 break-all">
                          {newDocName || 'New_Police_Verification.pdf'}
                        </span>
                        <span className="text-[10px] text-emerald-600 font-bold mt-1">PDF ready to be saved</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center">
                        <img
                          src={newDocUrl}
                          alt="New Document Preview"
                          className="max-h-56 object-contain rounded-xl shadow-sm border border-emerald-100"
                        />
                        <span className="text-[11px] text-emerald-700 font-bold mt-2">
                          {newDocName || 'New image ready to be saved'}
                        </span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    onClick={() => !uploadingDoc && fileInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-2xl p-6 text-center relative transition flex flex-col items-center justify-center min-h-[160px] cursor-pointer ${
                      uploadingDoc
                        ? 'bg-blue-50/40 border-blue-300 cursor-wait'
                        : 'border-gray-300 hover:border-blue-500 hover:bg-blue-50/20'
                    }`}
                  >
                    {uploadingDoc ? (
                      <div className="flex flex-col items-center justify-center py-4">
                        <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin mb-2" />
                        <span className="text-xs font-bold text-blue-600">Uploading new document...</span>
                        <span className="text-[10px] text-gray-400 mt-0.5">Please wait while the file is securely saved</span>
                      </div>
                    ) : (
                      <>
                        <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mb-2 shadow-sm">
                          <FiUploadCloud className="w-6 h-6" />
                        </div>
                        <span className="text-xs text-gray-700 font-bold">
                          {selectedVendor.policeVerification?.documentUrl ? 'Upload Replacement Certificate' : 'Upload Police Verification Certificate'}
                        </span>
                        <span className="text-[10px] text-gray-400 mt-1">
                          Click to browse or drop file • JPG, PNG, PDF (Max 5MB)
                        </span>
                      </>
                    )}

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,.pdf"
                      onChange={handleFileUpload}
                      disabled={uploadingDoc}
                      className="hidden"
                    />
                  </div>
                )}

                {/* Status Selection */}
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                  <label className="block text-[11px] font-bold text-gray-700 mb-1.5">
                    Select Verification Status for this document:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label
                      className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer text-xs font-semibold transition ${
                        updateStatus === 'submitted'
                          ? 'border-blue-500 bg-blue-50 text-blue-800'
                          : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="updateStatus"
                        value="submitted"
                        checked={updateStatus === 'submitted'}
                        onChange={(e) => setUpdateStatus(e.target.value)}
                        className="text-blue-600 focus:ring-blue-500"
                      />
                      <span>Submitted (Review)</span>
                    </label>

                    <label
                      className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer text-xs font-semibold transition ${
                        updateStatus === 'approved'
                          ? 'border-green-500 bg-green-50 text-green-800'
                          : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="updateStatus"
                        value="approved"
                        checked={updateStatus === 'approved'}
                        onChange={(e) => setUpdateStatus(e.target.value)}
                        className="text-green-600 focus:ring-green-500"
                      />
                      <span>Approved (Verified)</span>
                    </label>
                  </div>
                </div>

                {/* Footer Buttons for Edit Mode */}
                <div className="flex justify-between items-center pt-3 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditMode(false);
                      setNewDocUrl('');
                      setNewDocName('');
                    }}
                    className="px-4 py-2 text-gray-600 font-bold text-xs hover:bg-gray-100 rounded-xl transition cursor-pointer"
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveNewDocument}
                    disabled={!newDocUrl || isSavingDoc}
                    className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-md shadow-blue-500/20 flex items-center gap-2"
                  >
                    {isSavingDoc ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <FiCheck className="w-4 h-4" />
                        Save & Update Document
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Fullscreen Document (Image & PDF) Viewer Modal */}
      <DocumentViewerModal
        isOpen={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        doc={previewDoc}
      />
    </div>
  );
};

export default PoliceVerification;

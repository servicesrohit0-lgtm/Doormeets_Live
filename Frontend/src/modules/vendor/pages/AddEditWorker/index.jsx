import React, { useState, useEffect, useLayoutEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { FiSave, FiX, FiLink, FiUserPlus, FiSearch, FiChevronDown, FiCamera, FiUpload, FiMapPin, FiCheck } from 'react-icons/fi';
import { vendorTheme as themeColors } from '../../../../theme';
import Header from '../../components/layout/Header';
import BottomNav from '../../components/layout/BottomNav';
import { createWorker, updateWorker, getWorkerById, linkWorker, getMyZones } from '../../services/workerService';
import { vendorCategoryService } from '../../services/vendorCategoryService';
import { toast } from 'react-hot-toast';
import { z } from "zod";

// Zod schemas
const addWorkerSchema = z.object({
  name: z.string().min(2, "Name is required"),
  phone: z.string().regex(/^\d{10}$/, "Enter valid 10-digit phone number"),
  serviceCategories: z.array(z.string()).min(1, "Select at least one category"),
  aadhar: z.object({
    number: z.string().regex(/^\d{12}$/, "Aadhar must be 12 digits"),
    // document: z.any() 
  }),
  // address: z.any().optional() // Make address optional or strict as needed
});

const editWorkerSchema = z.object({
  name: z.string().min(2, "Name is required"),
  phone: z.string().regex(/^\d{10}$/, "Enter valid 10-digit phone number"),
  serviceCategories: z.array(z.string()).min(1, "Select at least one category"),
});

const AddEditWorker = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = !!id;

  const [activeTab, setActiveTab] = useState('new'); // 'new' | 'link'
  const [loading, setLoading] = useState(false);
  const [categories, setCategories] = useState([]);
  const [isCategoryOpen, setIsCategoryOpen] = useState(false);
  const [isServicesOpen, setIsServicesOpen] = useState(false);
  const [zones, setZones] = useState([]);

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    email: '',
    aadhar: {
      number: '',
      document: '' // Base64 string ideally
    },
    serviceCategories: [],
    zoneId: '',
    zoneIds: [],
    address: {
      addressLine1: '',
      city: '',
      state: '',
      pincode: ''
    },
    status: 'active',
    profilePhoto: '', // URL
  });

  const [photoPreview, setPhotoPreview] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [aadharFrontFile, setAadharFrontFile] = useState(null);
  const [aadharBackFile, setAadharBackFile] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [linkPhone, setLinkPhone] = useState('');

  const [errors, setErrors] = useState({});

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
    const initData = async () => {
      try {
        const catRes = await vendorCategoryService.getCategories();
        if (catRes.success) {
          console.log('Loaded Categories:', catRes.categories || []);
          setCategories(catRes.categories || []);
        }

        if (!isEdit) {
          const zoneRes = await getMyZones();
          if (zoneRes.success) {
            const fetchedZones = zoneRes.zones || [];
            setZones(fetchedZones);
            if (fetchedZones.length > 0) {
              setFormData(prev => ({
                ...prev,
                zoneId: fetchedZones[0].id,
                zoneIds: fetchedZones.map(z => z.id)
              }));
            }
          }
        }

        if (isEdit) {
          setLoading(true);
          const res = await getWorkerById(id);
          if (res.success) {
            const w = res.data;
            const mappedServiceCategories = (w.serviceCategories || []).map(cat => {
              if (typeof cat === 'object' && cat !== null) {
                return cat.title || cat.name || '';
              }
              const catObj = (catRes.categories || []).find(c => String(c._id) === String(cat) || String(c.id) === String(cat));
              return catObj ? (catObj.title || catObj.name) : cat;
            }).filter(Boolean);

            const zId = w.zoneId ? (typeof w.zoneId === 'object' ? w.zoneId._id : w.zoneId) : '';
            let zIds = [];
            if (Array.isArray(w.zoneIds) && w.zoneIds.length > 0) {
              zIds = w.zoneIds.map(z => typeof z === 'object' ? z._id : z).filter(Boolean);
            }
            if (zIds.length === 0 && zId) {
              zIds = [zId];
            }

            const zoneRes = await getMyZones();
            if (zoneRes.success) {
              setZones(zoneRes.zones || []);
            }

            setFormData({
              name: w.name || '',
              phone: w.phone || '',
              email: w.email || '',
              aadhar: {
                number: w.aadhar?.number || '',
                frontDocument: w.aadhar?.frontDocument || w.aadhar?.document || '',
                backDocument: w.aadhar?.backDocument || '',
                document: w.aadhar?.document || ''
              },
              serviceCategories: mappedServiceCategories,
              zoneId: zId,
              zoneIds: zIds,
              address: {
                addressLine1: w.address?.addressLine1 || '',
                city: w.address?.city || '',
                state: w.address?.state || '',
                pincode: w.address?.pincode || ''
              },
              status: w.status || 'active',
              profilePhoto: w.profilePhoto || ''
            });

            if (w.profilePhoto) {
              setPhotoPreview(w.profilePhoto);
            }
          }
          setLoading(false);
        }
      } catch (error) {
        console.error('Init error:', error);
        toast.error('Failed to load data');
        setLoading(false);
      }
    };
    initData();
  }, [id, isEdit]);

  // Upload file helper
  const uploadFile = async (file) => {
    const formData = new FormData();
    formData.append('file', file);

    let baseUrl = import.meta.env.VITE_API_BASE_URL || '';
    if (!baseUrl) {
      if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
        baseUrl = 'http://localhost:5000';
      } else {
        baseUrl = window.location.origin;
      }
    }
    baseUrl = baseUrl.replace(/\/api$/, '');
    // /api/image/upload requires auth now (used to be open) — this was a raw fetch() with no
    // Authorization header at all, so every upload here 401'd regardless of what else was filled
    // in on the form.
    const token = sessionStorage.getItem('vendorAccessToken') || localStorage.getItem('vendorAccessToken');
    const response = await fetch(`${baseUrl}/api/image/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: formData,
    });

    const data = await response.json();
    if (!data.success) throw new Error(data.message || 'Upload failed');
    return data.imageUrl;
  };

  const handlePhotoChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 5 * 1024 * 1024) {
        toast.error('File size should be less than 5MB');
        return;
      }
      setPhotoFile(file);
      setPhotoPreview(URL.createObjectURL(file));
    }
  };

  // Aadhaar front/back are handled inline on their own file inputs below. The former
  // shared handler here was unreachable and still called a single setAadharFile setter
  // that was replaced by setAadharFrontFile / setAadharBackFile.

  const handleInputChange = (field, value) => {
    // 1. Full Name: letters & spaces only
    if (field === 'name') {
      const lettersOnly = value.replace(/[^a-zA-Z\s]/g, '');
      setFormData(prev => ({ ...prev, name: lettersOnly }));
      if (errors.name) setErrors(prev => ({ ...prev, name: null }));
      return;
    }

    // 2. Mobile Number: digits only, 10-digits max, starting with 6-9
    if (field === 'phone') {
      const digits = value.replace(/[^0-9]/g, '');
      if (digits.length > 0 && !/^[6-9]/.test(digits)) return;
      const cleanPhone = digits.slice(0, 10);
      setFormData(prev => ({ ...prev, phone: cleanPhone }));
      if (errors.phone) setErrors(prev => ({ ...prev, phone: null }));
      return;
    }

    // 3. Email Address
    if (field === 'email') {
      setFormData(prev => ({ ...prev, email: value.trim() }));
      if (errors.email) setErrors(prev => ({ ...prev, email: null }));
      return;
    }

    // 4. Aadhar Number: 12-digits numeric
    if (field === 'aadhar.number') {
      const numericValue = value.replace(/[^0-9]/g, '').slice(0, 12);
      setFormData(prev => ({
        ...prev,
        aadhar: { ...prev.aadhar, number: numericValue }
      }));
      if (errors['aadhar.number']) setErrors(prev => ({ ...prev, ['aadhar.number']: null }));
      return;
    }

    if (field.includes('.')) {
      const [parent, child] = field.split('.');
      setFormData(prev => ({
        ...prev,
        [parent]: { ...prev[parent], [child]: value }
      }));
    } else {
      setFormData(prev => ({ ...prev, [field]: value }));
    }
    if (errors[field]) setErrors(prev => ({ ...prev, [field]: null }));
  };

  const toggleCategory = (val) => {
    setFormData(prev => {
      const serviceCategories = prev.serviceCategories.includes(val)
        ? prev.serviceCategories.filter(c => c !== val)
        : [...prev.serviceCategories, val];

      if (errors.serviceCategories && serviceCategories.length > 0) {
        setErrors(err => ({ ...err, serviceCategories: null }));
      }

      return {
        ...prev,
        serviceCategories
      };
    });
  };

  // toggleSkill removed


  const handleSubmit = async () => {
    setErrors({});
    const newErrors = {};

    // Validate Name
    if (!formData.name || !/^[a-zA-Z\s]{2,}$/.test(formData.name.trim())) {
      newErrors.name = 'Full Name must contain only letters (min 2 characters)';
    }

    // Validate Phone
    if (!formData.phone || !/^[6-9]\d{9}$/.test(formData.phone)) {
      newErrors.phone = 'Enter valid 10-digit mobile number starting with 6-9';
    }

    // Validate Email (optional)
    if (formData.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Enter a valid email address';
    }

    // Validate Service Categories
    if (!formData.serviceCategories || formData.serviceCategories.length === 0) {
      newErrors.serviceCategories = 'Select at least one work category';
    }

    // Validate Aadhar on new worker
    if (!isEdit) {
      if (!formData.aadhar.number || !/^\d{12}$/.test(formData.aadhar.number)) {
        newErrors['aadhar.number'] = 'Aadhar number must be exactly 12 digits';
      }
      if (!formData.aadhar.frontDocument && !aadharFrontFile) {
        newErrors['aadhar.front'] = 'Aadhar Front Side document is required';
      }
      if (!formData.aadhar.backDocument && !aadharBackFile) {
        newErrors['aadhar.back'] = 'Aadhar Back Side document is required';
      }
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      const firstErrorKey = Object.keys(newErrors)[0];
      toast.error(newErrors[firstErrorKey]);
      return;
    }

    try {
      setLoading(true);
      setUploading(true);

      let photoUrl = formData.profilePhoto;
      let aadharFrontUrl = formData.aadhar.frontDocument;
      let aadharBackUrl = formData.aadhar.backDocument;

      // Upload photo if selected
      if (photoFile) {
        try {
          photoUrl = await uploadFile(photoFile);
        } catch (err) {
          console.error('Photo upload failed:', err);
          toast.error('Failed to upload profile photo');
          setLoading(false);
          setUploading(false);
          return;
        }
      }

      // Upload Aadhar Front if selected
      if (aadharFrontFile) {
        try {
          aadharFrontUrl = await uploadFile(aadharFrontFile);
        } catch (err) {
          console.error('Aadhar Front upload failed:', err);
          toast.error('Failed to upload Aadhar Front Side');
          setLoading(false);
          setUploading(false);
          return;
        }
      }

      // Upload Aadhar Back if selected
      if (aadharBackFile) {
        try {
          aadharBackUrl = await uploadFile(aadharBackFile);
        } catch (err) {
          console.error('Aadhar Back upload failed:', err);
          toast.error('Failed to upload Aadhar Back Side');
          setLoading(false);
          setUploading(false);
          return;
        }
      }

      // Clean payload
      const cleanZoneIds = Array.isArray(formData.zoneIds) && formData.zoneIds.length > 0
        ? formData.zoneIds
        : (formData.zoneId ? [formData.zoneId] : []);

      const payload = {
        ...formData,
        zoneId: cleanZoneIds[0] || null,
        zoneIds: cleanZoneIds,
        profilePhoto: photoUrl,
        aadhar: {
          ...formData.aadhar,
          frontDocument: aadharFrontUrl || 'pending_upload',
          backDocument: aadharBackUrl || 'pending_upload',
          document: aadharFrontUrl || aadharBackUrl || 'pending_upload'
        }
      };

      if (!payload.aadhar.document && !isEdit) {
        // Should have been caught by validation, but double check
        // If still empty and no file, maybe error?
        // For now let backend handle it or user re-try
      }

      if (isEdit) {
        await updateWorker(id, payload);
        toast.success('Worker updated');
      } else {
        await createWorker(payload);
        toast.success('Worker added');
      }
      window.dispatchEvent(new Event('vendorWorkersUpdated'));
      navigate('/vendor/workers');
    } catch (error) {
      console.error('Save error:', error);
      toast.error(error.response?.data?.message || 'Failed to save');
    } finally {
      setLoading(false);
      setUploading(false);
    }
  };

  const handleLinkWorker = async () => {
    if (!linkPhone.trim() || linkPhone.length < 10) {
      toast.error('Enter valid phone number');
      return;
    }
    try {
      setLoading(true);
      await linkWorker(linkPhone);
      toast.success('Worker linked successfully!');
      window.dispatchEvent(new Event('vendorWorkersUpdated'));
      navigate('/vendor/workers');
    } catch (error) {
      console.error('Link error:', error);
      toast.error(error.response?.data?.message || 'Failed to link worker');
    } finally {
      setLoading(false);
    }
  };

  // selectedCategoriesData and allAvailableSkills removed as they are no longer needed

  return (
    <div className="min-h-screen pb-20" style={{ background: themeColors.backgroundGradient }}>
      <Header title={isEdit ? 'Edit Worker' : 'Add Worker'} />

      <main className="px-3.5 pt-4 pb-24 max-w-lg mx-auto">

        {/* Create / Edit Mode */}
          <div className="space-y-4">

            {/* Profile Photo Upload */}
            <div className="flex flex-col items-center justify-center mb-1">
              <div className="relative group">
                <div
                  className="w-20 h-20 rounded-md overflow-hidden border-2 border-white shadow-2xs bg-gray-100"
                >
                  {photoPreview || formData.profilePhoto ? (
                    <img
                      src={photoPreview || formData.profilePhoto}
                      alt="Profile"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gray-100 text-gray-400">
                      <FiUserPlus className="w-7 h-7" />
                    </div>
                  )}
                </div>

                <label
                  htmlFor="worker-photo-upload"
                  className="absolute -bottom-1 -right-1 p-1.5 rounded-md cursor-pointer shadow-2xs transition-transform active:scale-95 hover:scale-105"
                  style={{ background: themeColors.button }}
                >
                  <FiCamera className="w-3.5 h-3.5 text-white" />
                  <input
                    id="worker-photo-upload"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handlePhotoChange}
                  />
                </label>
              </div>
              <p className="text-gray-400 text-[10px] mt-1.5 font-bold">Add Profile Photo</p>
            </div>

            {/* Basic Info */}
            <div className="bg-white rounded-md p-3.5 shadow-2xs border border-gray-100 space-y-3">
              <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wide">Details</h4>

              <div className="space-y-2.5">
                <div>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => handleInputChange('name', e.target.value)}
                    placeholder="Full Name *"
                    className={`w-full px-3.5 py-2 bg-gray-50 rounded-md border text-xs focus:outline-none focus:ring-2 focus:ring-blue-100 ${errors.name ? 'border-red-500' : 'border-gray-100'}`}
                  />
                  {errors.name && <p className="text-red-500 text-[10px] mt-1 font-semibold">{errors.name}</p>}
                </div>

                <div>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={formData.phone}
                    onChange={(e) => handleInputChange('phone', e.target.value)}
                    placeholder="Mobile Number *"
                    className={`w-full px-3.5 py-2 bg-gray-50 rounded-md border text-xs focus:outline-none focus:ring-2 focus:ring-blue-100 ${errors.phone ? 'border-red-500' : 'border-gray-100'}`}
                    maxLength={10}
                  />
                  {errors.phone && <p className="text-red-500 text-[10px] mt-1 font-semibold">{errors.phone}</p>}
                </div>

                <div>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => handleInputChange('email', e.target.value)}
                    placeholder="Email Address (Optional)"
                    className={`w-full px-3.5 py-2 bg-gray-50 rounded-md border text-xs focus:outline-none focus:ring-2 focus:ring-blue-100 ${errors.email ? 'border-red-500' : 'border-gray-100'}`}
                  />
                  {errors.email && <p className="text-red-500 text-[10px] mt-1 font-semibold">{errors.email}</p>}
                </div>
              </div>
            </div>

            {/* Work Profile */}
            <div className="bg-white rounded-md p-3.5 shadow-2xs border border-gray-100 space-y-2">
              <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wide mb-1">Work Profile</h4>

              {/* Category Dropdown */}
              <div>
                <label className="text-[10px] font-bold text-gray-500 mb-1 block uppercase tracking-wide">Category</label>
                <div className="relative">
                  <button
                    onClick={() => setIsCategoryOpen(!isCategoryOpen)}
                    className="w-full px-3.5 py-2 bg-gray-50 rounded-md border border-gray-100 flex items-center justify-between focus:outline-none focus:ring-2 focus:ring-blue-100 text-xs"
                  >
                    <span className={`font-medium truncate ${formData.serviceCategories.length > 0 ? 'text-gray-900' : 'text-gray-400'}`}>
                      {formData.serviceCategories.length > 0
                        ? `${formData.serviceCategories.length} Selected`
                        : 'Select Categories'}
                    </span>
                    <FiChevronDown className={`w-4 h-4 text-gray-500 transition-transform ${isCategoryOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isCategoryOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-10 bg-transparent"
                        onClick={() => setIsCategoryOpen(false)}
                      />
                      <div className="absolute z-20 w-full mt-1.5 bg-white rounded-md shadow-xl border border-gray-100 max-h-56 overflow-y-auto">
                        {categories.length > 0 ? (
                          categories.map((cat, index) => {
                            const catKey = cat._id || cat.id || cat.title || index;
                            const catTitle = typeof cat === 'string' ? cat : (cat.title || cat.name || '');
                            return (
                              <button
                                key={catKey}
                                onClick={() => {
                                  toggleCategory(catTitle);
                                }}
                                className="w-full text-left px-3.5 py-2 hover:bg-gray-50 font-medium text-xs text-gray-700 border-b border-gray-50 last:border-0 flex items-center justify-between"
                              >
                                {catTitle}
                                {formData.serviceCategories.includes(catTitle) && (
                                  <div className="w-2 h-2 rounded-full bg-green-500" />
                                )}
                              </button>
                            );
                          })
                        ) : (
                          <div className="px-3.5 py-2 text-gray-400 text-xs">No categories found</div>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* Selected Categories Tags */}
                {formData.serviceCategories.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {formData.serviceCategories.map((cat, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center px-2 py-0.5 bg-blue-50 text-blue-700 rounded-md text-[10px] font-bold border border-blue-100"
                      >
                        {cat}
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleCategory(cat); }}
                          className="ml-1.5 text-blue-500 hover:text-red-500 focus:outline-none"
                        >
                          <FiX className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {errors.serviceCategories && <p className="text-red-500 text-[10px] mt-1">Required</p>}
              </div>

              {/* Operating Zones Selection */}
              {zones.length > 0 && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wide">
                      Operating Zones ({formData.zoneIds?.length || 0} Selected)
                    </label>
                    {zones.length > 1 && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const allIds = zones.map(z => z.id);
                            setFormData(prev => ({
                              ...prev,
                              zoneIds: allIds,
                              zoneId: allIds[0] || ''
                            }));
                          }}
                          className="text-[10px] font-bold text-blue-600 hover:text-blue-800"
                        >
                          Select All
                        </button>
                        <span className="text-gray-300 text-[10px]">|</span>
                        <button
                          type="button"
                          onClick={() => {
                            setFormData(prev => ({
                              ...prev,
                              zoneIds: [],
                              zoneId: ''
                            }));
                          }}
                          className="text-[10px] font-semibold text-gray-400 hover:text-red-500"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>
                  {zones.length === 1 ? (
                    <div className="w-full px-3.5 py-2 bg-gray-50 rounded-md border border-gray-100 flex items-center gap-1.5 text-xs font-medium text-gray-700">
                      <FiMapPin className="w-3.5 h-3.5 text-gray-400" />
                      {zones[0].name}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {zones.map(z => {
                        const isSelected = formData.zoneIds?.includes(z.id);
                        return (
                          <button
                            key={z.id}
                            type="button"
                            onClick={() => {
                              setFormData(prev => {
                                const current = Array.isArray(prev.zoneIds) ? [...prev.zoneIds] : (prev.zoneId ? [prev.zoneId] : []);
                                const idx = current.indexOf(z.id);
                                const updated = idx > -1 ? current.filter(id => id !== z.id) : [...current, z.id];
                                return {
                                  ...prev,
                                  zoneIds: updated,
                                  zoneId: updated[0] || ''
                                };
                              });
                            }}
                            className={`px-2.5 py-1.5 rounded-md text-xs font-medium border flex items-center gap-1.5 transition cursor-pointer ${
                              isSelected
                                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                : 'bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-300'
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

            {/* Documents (Simplified) */}
            {
              !isEdit && (
                <div className="bg-white rounded-md p-3.5 shadow-2xs border border-gray-100 space-y-2.5">
                  <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wide">Identity Proof (Aadhar)</h4>
                  <div>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={formData.aadhar.number}
                      onChange={(e) => handleInputChange('aadhar.number', e.target.value)}
                      placeholder="Aadhar Number *"
                      className={`w-full px-3.5 py-2 bg-gray-50 rounded-md border text-xs focus:outline-none focus:ring-2 focus:ring-blue-100 ${errors['aadhar.number'] ? 'border-red-500' : 'border-gray-100'}`}
                      maxLength={12}
                    />
                    {errors['aadhar.number'] && <p className="text-red-500 text-[10px] mt-1 font-semibold">{errors['aadhar.number']}</p>}
                  </div>

                  {/* File Upload Grid (Front & Back) */}
                  <div className="grid grid-cols-2 gap-2.5">
                    {/* Front Side Upload */}
                    <div className="border-2 border-dashed border-gray-200 rounded-md p-2.5 text-center transition-colors hover:border-blue-300 bg-gray-50 flex flex-col justify-center items-center min-h-[90px] overflow-hidden">
                      <input
                        id="worker-aadhar-front-upload"
                        type="file"
                        accept="image/*,.pdf"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (file) {
                            if (file.size > 5 * 1024 * 1024) {
                              toast.error('File size should be less than 5MB');
                              return;
                            }
                            setAadharFrontFile(file);
                          }
                        }}
                      />
                      <label htmlFor="worker-aadhar-front-upload" className="cursor-pointer flex flex-col items-center w-full min-w-0 px-1 overflow-hidden">
                        {aadharFrontFile ? (
                          <div className="flex flex-col items-center w-full min-w-0 overflow-hidden">
                            <div className="flex items-center justify-center gap-1 text-green-600 font-medium w-full min-w-0 overflow-hidden">
                              <FiUpload className="w-3.5 h-3.5 flex-shrink-0" />
                              <span className="truncate text-[10px] font-bold min-w-0 block">{aadharFrontFile.name}</span>
                            </div>
                            <span className="text-[9px] text-gray-400 mt-0.5 font-medium">Front Side</span>
                          </div>
                        ) : formData.aadhar?.frontDocument && formData.aadhar.frontDocument !== 'data:image/png;base64,placeholder' ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <p className="text-green-600 font-bold text-xs">Front Uploaded</p>
                            <span className="text-[10px] text-blue-500 underline font-semibold">Update</span>
                          </div>
                        ) : (
                          <>
                            <FiUpload className="w-5 h-5 text-gray-400 mb-1" />
                            <span className="text-xs text-gray-700 font-bold">Front Side</span>
                            <span className="text-[9px] text-gray-400 mt-0.5">Upload Front (Max 5MB)</span>
                          </>
                        )}
                      </label>
                    </div>

                    {/* Back Side Upload */}
                    <div className="border-2 border-dashed border-gray-200 rounded-md p-2.5 text-center transition-colors hover:border-blue-300 bg-gray-50 flex flex-col justify-center items-center min-h-[90px] overflow-hidden">
                      <input
                        id="worker-aadhar-back-upload"
                        type="file"
                        accept="image/*,.pdf"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (file) {
                            if (file.size > 5 * 1024 * 1024) {
                              toast.error('File size should be less than 5MB');
                              return;
                            }
                            setAadharBackFile(file);
                          }
                        }}
                      />
                      <label htmlFor="worker-aadhar-back-upload" className="cursor-pointer flex flex-col items-center w-full min-w-0 px-1 overflow-hidden">
                        {aadharBackFile ? (
                          <div className="flex flex-col items-center w-full min-w-0 overflow-hidden">
                            <div className="flex items-center justify-center gap-1 text-green-600 font-medium w-full min-w-0 overflow-hidden">
                              <FiUpload className="w-3.5 h-3.5 flex-shrink-0" />
                              <span className="truncate text-[10px] font-bold min-w-0 block">{aadharBackFile.name}</span>
                            </div>
                            <span className="text-[9px] text-gray-400 mt-0.5 font-medium">Back Side</span>
                          </div>
                        ) : formData.aadhar?.backDocument && formData.aadhar.backDocument !== 'data:image/png;base64,placeholder' ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <p className="text-green-600 font-bold text-xs">Back Uploaded</p>
                            <span className="text-[10px] text-blue-500 underline font-semibold">Update</span>
                          </div>
                        ) : (
                          <>
                            <FiUpload className="w-5 h-5 text-gray-400 mb-1" />
                            <span className="text-xs text-gray-700 font-bold">Back Side</span>
                            <span className="text-[9px] text-gray-400 mt-0.5">Upload Back (Max 5MB)</span>
                          </>
                        )}
                      </label>
                    </div>
                  </div>
                  {errors['aadhar.document'] && <p className="text-red-500 text-[10px] mt-1">Document is required</p>}
                </div>
              )
            }

            {/* Submit */}
            <button
              onClick={handleSubmit}
              disabled={loading}
              className="w-full py-2.5 text-white rounded-md font-bold text-xs uppercase tracking-wider shadow-xs active:scale-95 transition-all flex items-center justify-center gap-1.5"
              style={{
                background: themeColors.button,
                boxShadow: `0 4px 12px ${themeColors.button}30`
              }}
            >
              {loading ? 'Saving...' : (isEdit ? 'Update Details' : 'Create Worker')}
            </button>
          </div>
      </main >

      <BottomNav />
    </div >
  );
};

export default AddEditWorker;

import React, { useState, useEffect } from 'react';
import { getPlans, createPlan, updatePlan, deletePlan } from '../../services/planService';
import { getSettings, updateSettings } from '../../services/settingsService';
import { categoryService, brandService, serviceService } from '../../../../services/catalogService';
import { FiPlus, FiEdit2, FiTrash2, FiCheck, FiX, FiList, FiChevronRight, FiBriefcase, FiLayers, FiSave, FiEye, FiEyeOff } from 'react-icons/fi';
import { toast } from 'react-hot-toast';
import ImageUploader from '../../components/ImageUploader';
import useAdminRole from '../../hooks/useAdminRole';

const Plans = () => {
  const { can, canDelete } = useAdminRole();
  const canCreatePlan = can('plans', 'create');
  const canEditPlan = can('plans', 'edit');
  const canConfigurePlans = can('plans', 'configure');
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentPlan, setCurrentPlan] = useState(null);
  const [formData, setFormData] = useState({ name: 'Silver', price: '', tagline: '', description: '', status: 'active', validityMonths: 1, freeCategories: [], freeBrands: [], freeServices: [], bonusServices: [] });
  const [fieldErrors, setFieldErrors] = useState({});

  const [activeTab, setActiveTab] = useState('plans');
  const [configSettings, setConfigSettings] = useState({
    bgImageUrl: '/assets/subscription-hero.jpg',
    brandName: 'Doormeets',
    title: 'Premium Membership Plans',
    subtitle: 'Unlock exclusive savings and free doorstep services.',
    bulletPoints: [
      'Access to all premium categories and services',
      'Priority booking with top-rated professionals',
      'Zero visiting charges or platform fees',
      'Exclusive promotions and discounts'
    ],
    buttonText: 'Subscribe Now',
    termsText: 'By continuing, you agree to our Terms of Service and Privacy Policy.',
    restoreText: 'Restore'
  });
  const [configLoading, setConfigLoading] = useState(false);

  const PLAN_TYPES = ['Silver', 'Gold', 'Diamond', 'Platinum'];

  const getCardStyle = (name) => {
    const lower = name.toLowerCase();

    if (lower.includes('platinum')) {
      return {
        container: 'bg-slate-900 text-white border-slate-700 ring-1 ring-slate-700',
        text: 'text-white',
        subtext: 'text-slate-400',
        badge: 'bg-slate-800 text-white',
        price: 'text-white',
        check: 'text-slate-900 bg-white',
        footer: 'bg-slate-800 border-slate-700'
      };
    }
    if (lower.includes('diamond')) {
      return {
        container: 'bg-gradient-to-br from-indigo-500 via-purple-500 to-pink-500 text-white border-transparent shadow-xl ring-0',
        text: 'text-white',
        subtext: 'text-indigo-100',
        badge: 'bg-white/20 text-white',
        price: 'text-white',
        check: 'text-indigo-600 bg-white',
        footer: 'bg-white/10 border-white/20'
      }
    }
    if (lower.includes('gold')) {
      return {
        container: 'bg-gradient-to-br from-amber-100 to-yellow-100 border-amber-200 text-amber-900',
        text: 'text-amber-900',
        subtext: 'text-amber-700',
        badge: 'bg-amber-200 text-amber-800',
        price: 'text-amber-900',
        check: 'text-amber-100 bg-amber-600',
        footer: 'bg-amber-50/80 border-amber-200'
      };
    }
    // Silver / Default
    return {
      container: 'bg-gradient-to-br from-gray-100 to-slate-200 border-gray-300 text-gray-800',
      text: 'text-gray-900',
      subtext: 'text-gray-600',
      badge: 'bg-white/50 text-gray-700',
      price: 'text-gray-900',
      check: 'text-gray-700 bg-white/60',
      footer: 'bg-gray-50 border-gray-200'
    };
  };

  // Catalog State
  const [categories, setCategories] = useState([]);
  const [brandsList, setBrandsList] = useState([]); // All brands
  const [servicesList, setServicesList] = useState([]); // All services
  const [selectedCategoryForService, setSelectedCategoryForService] = useState('');
  const [selectedServiceToAdd, setSelectedServiceToAdd] = useState('');
  const [selectedCategoryForBonus, setSelectedCategoryForBonus] = useState('');
  const [selectedBonusToAdd, setSelectedBonusToAdd] = useState('');

  useEffect(() => {
    fetchInitialData();
  }, []);

  const fetchInitialData = async () => {
    setLoading(true);
    try {
      const [plansRes, catsRes, brandsRes, servsRes, settingsRes] = await Promise.all([
        getPlans(),
        categoryService.getAll(),
        brandService.getAll(),
        serviceService.getAll({ status: 'active' }),
        getSettings()
      ]);

      console.log('DEBUG: catsRes', catsRes);
      console.log('DEBUG: brandsRes', brandsRes);
      console.log('DEBUG: servsRes', servsRes);

      if (plansRes.success) setPlans(plansRes.data);

      // Robust data extraction for categories
      const categoriesData = catsRes.categories || catsRes.data || (Array.isArray(catsRes) ? catsRes : []);
      const finalCats = Array.isArray(categoriesData) ? categoriesData : [];
      console.log('DEBUG: finalCats', finalCats);
      setCategories(finalCats);

      // Robust data extraction for brands
      const brandsData = brandsRes.brands || brandsRes.data || (Array.isArray(brandsRes) ? brandsRes : []);
      const finalBrands = Array.isArray(brandsData) ? brandsData : [];
      console.log('DEBUG: finalBrands', finalBrands);
      setBrandsList(finalBrands);

      // Robust data extraction for services
      const servicesData = servsRes.services || servsRes.data || (Array.isArray(servsRes) ? servsRes : []);
      const finalServices = Array.isArray(servicesData) ? servicesData : [];
      console.log('DEBUG: finalServices', finalServices);
      setServicesList(finalServices);

      if (settingsRes.success && settingsRes.settings?.userPlanPageConfig) {
        setConfigSettings(settingsRes.settings.userPlanPageConfig);
      }

    } catch (error) {
      console.error('DEBUG: fetchInitialData error', error);
      toast.error('Failed to load data');
    } finally {
      setLoading(false);
    }
  };

  const fetchPlans = async () => {
    try {
      const res = await getPlans();
      if (res.success) setPlans(res.data);
    } catch (error) {
      console.error('Refresh plans failed', error);
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    setFieldErrors(prev => ({ ...prev, [name]: '' }));
  };

  const validatePlanForm = () => {
    const errors = {};

    if (!formData.name) errors.name = 'Plan type is required';

    const priceNum = Number(formData.price);
    if (formData.price === '' || formData.price === null || formData.price === undefined) {
      errors.price = 'Price is required';
    } else if (Number.isNaN(priceNum) || priceNum <= 0) {
      errors.price = 'Price must be a number greater than 0';
    }

    const validityNum = Number(formData.validityMonths);
    if (formData.validityMonths === '' || formData.validityMonths === null || formData.validityMonths === undefined) {
      errors.validityMonths = 'Validity is required';
    } else if (!Number.isInteger(validityNum) || validityNum < 1) {
      errors.validityMonths = 'Validity must be a whole number of at least 1 month';
    }

    if (!formData.status) errors.status = 'Status is required';

    const tagline = (formData.tagline || '').trim();
    if (!tagline) errors.tagline = 'Tagline is required';
    else if (tagline.length > 100) errors.tagline = 'Tagline must be under 100 characters';

    const description = (formData.description || '').trim();
    if (!description) errors.description = 'Description is required';
    else if (description.length < 10) errors.description = 'Description must be at least 10 characters';
    else if (description.length > 1000) errors.description = 'Description must be under 1000 characters';

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validatePlanForm()) {
      toast.error('Please fix the highlighted fields');
      return;
    }
    try {
      // Create a clean payload with only IDs for benefit arrays
      const isPlanActive = formData.status === 'active';
      const payload = {
        ...formData,
        status: formData.status || 'active',
        isActive: isPlanActive,
        price: Number(formData.price),
        freeCategories: formData.freeCategories.map(c => String(c?._id || c)),
        freeServices: formData.freeServices.map(s => String(s?._id || s)),
        bonusServices: formData.bonusServices.map(bs => ({
          categoryId: String(bs.categoryId?._id || bs.categoryId),
          serviceId: String(bs.serviceId?._id || bs.serviceId)
        })),
        duration: String(formData.validityMonths || 1)
      };

      if (currentPlan) {
        await updatePlan(currentPlan._id, payload);
        toast.success('Plan updated successfully');
      } else {
        await createPlan(payload);
        toast.success('Plan created successfully');
      }
      setIsModalOpen(false);
      fetchPlans();
    } catch (error) {
      console.error(error);
      toast.error(error.response?.data?.message || 'Error saving plan');
    }
  };

  const handleToggleStatus = async (plan) => {
    if (!canEdit) return;
    const currentActive = plan.status ? plan.status === 'active' : plan.isActive !== false;
    const newStatus = currentActive ? 'hide' : 'active';
    try {
      await updatePlan(plan._id, { status: newStatus, isActive: !currentActive });
      toast.success(`Plan marked as ${newStatus === 'active' ? 'Active' : 'Hidden'}`);
      fetchPlans();
    } catch (error) {
      console.error(error);
      toast.error('Failed to update plan status');
    }
  };

  const handleEdit = (plan) => {
    setCurrentPlan(plan);
    const planStatus = plan.status ? plan.status : (plan.isActive === false ? 'hide' : 'active');
    setFormData({
      name: plan.name,
      tagline: plan.tagline || '',
      description: plan.description || '',
      price: plan.price,
      status: planStatus,
      validityMonths: plan.validityMonths || parseInt(plan.duration) || 1,
      freeCategories: (plan.freeCategories || []).map(c => c._id || c),
      freeServices: (plan.freeServices || []).map(s => s._id || s),
      bonusServices: (plan.bonusServices || []).map(bs => ({
        categoryId: bs.categoryId?._id || bs.categoryId,
        serviceId: bs.serviceId?._id || bs.serviceId
      }))
    });
    setSelectedCategoryForService('');
    setSelectedServiceToAdd('');
    setSelectedCategoryForBonus('');
    setSelectedBonusToAdd('');
    setIsModalOpen(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this plan?')) return;
    try {
      await deletePlan(id);
      toast.success('Plan deleted successfully');
      fetchPlans();
    } catch (error) {
      console.error(error);
      toast.error('Failed to delete plan');
    }
  };

  const handleConfigSave = async (e) => {
    e.preventDefault();
    setConfigLoading(true);
    try {
      await updateSettings({ userPlanPageConfig: configSettings });
      toast.success('Plans page configuration saved successfully');
    } catch (error) {
      toast.error('Failed to save plans page configuration');
    } finally {
      setConfigLoading(false);
    }
  };

  const openCreateModal = () => {
    setCurrentPlan(null);
    setFormData({
      name: 'Silver',
      tagline: '',
      description: '',
      price: '',
      validityMonths: 1,
      freeCategories: [],
      freeServices: [],
      bonusServices: [],
      status: 'active',
      duration: 'Monthly'
    });
    setSelectedCategoryForService('');
    setSelectedServiceToAdd('');
    setSelectedCategoryForBonus('');
    setSelectedBonusToAdd('');
    setIsModalOpen(true);
  };

  return (
    <div className="space-y-4">
      {/* Tab Navigation */}
      <div className="flex justify-between items-center border-b border-gray-200 pb-2">
        <div className="flex gap-4">
          <button
            onClick={() => setActiveTab('plans')}
            className={`px-4 py-2 text-sm font-semibold rounded-lg transition-all ${activeTab === 'plans' ? 'bg-primary-600 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100'
              }`}
          >
            Manage Plans
          </button>
          <button
            onClick={() => setActiveTab('config')}
            className={`px-4 py-2 text-sm font-semibold rounded-lg transition-all ${activeTab === 'config' ? 'bg-primary-600 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100'
              }`}
          >
            Plans Page Management
          </button>
        </div>
        {activeTab === 'plans' && canCreatePlan && (
          <button
            onClick={openCreateModal}
            className="px-3 py-1.5 bg-primary-600 text-white rounded-lg text-sm font-semibold hover:bg-primary-700 flex items-center gap-2 transition-colors shadow-sm"
          >
            <FiPlus className="w-4 h-4" /> Add New Plan
          </button>
        )}
      </div>

      {activeTab === 'plans' && (
        <>
          {loading ? (
            <div className="flex justify-center p-8">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-primary-600"></div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {plans.map(plan => {
                const style = getCardStyle(plan.name);
                const isPlanActive = plan.status ? plan.status === 'active' : plan.isActive !== false;
                return (
                  <div key={plan._id} className={`rounded-xl shadow-sm border overflow-hidden hover:shadow-md transition-all flex flex-col h-full ${style.container}`}>
                    <div className="p-4 flex-1">
                      <div className="flex justify-between items-start mb-3">
                        <h3 className={`text-lg font-bold ${style.text}`}>{plan.name}</h3>
                        <span
                          onClick={() => canEdit && handleToggleStatus(plan)}
                          className={`px-2 py-0.5 text-[10px] rounded-full font-bold cursor-pointer transition-transform active:scale-95 ${isPlanActive ? 'bg-emerald-500 text-white' : 'bg-gray-500 text-white'}`}
                          title={canEdit ? 'Click to toggle Active/Hidden' : ''}
                        >
                          {isPlanActive ? 'Active' : 'Hidden'}
                        </span>
                      </div>
                      <div className={`flex items-baseline gap-2 mb-4 ${style.price}`}>
                        <span className="text-2xl font-bold">₹{plan.price}</span>
                        <span className={`text-[10px] font-medium opacity-60`}>/ {plan.duration || plan.validityMonths || '1'} Months</span>
                      </div>

                      <div className="space-y-2 mb-4">
                        <h4 className={`text-[10px] font-bold uppercase tracking-wider ${style.subtext}`}>Includes</h4>
                        <div className="space-y-1.5">
                          {plan.freeCategories && plan.freeCategories.length > 0 && (
                            <div className={`flex flex-col gap-1 text-xs ${style.text}`}>
                              {plan.freeCategories.map((catRef, idx) => {
                                const catId = String(catRef?._id || catRef);
                                const cat = categories.find(c => String(c.id || c._id) === catId);
                                const displayTitle = cat ? cat.title : (catRef?.title || 'Unlimited Coverage');
                                return (
                                  <div key={`c-v-${idx}`} className="flex items-center gap-2">
                                    <FiCheck className={`w-3.5 h-3.5 ${style.check} rounded-full p-0.5`} />
                                    <span>{displayTitle === 'Unlimited Coverage' ? 'Unlimited Coverage' : `Unlimited ${displayTitle}`}</span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {plan.freeServices && plan.freeServices.length > 0 && (
                            <div className={`flex flex-col gap-1 text-xs ${style.text}`}>
                              {(() => {
                                const groups = new Map();
                                plan.freeServices.forEach(svcRef => {
                                  const svcId = String(svcRef?._id || svcRef);
                                  const svc = servicesList.find(s => String(s.id || s._id) === svcId) || svcRef;
                                  if (!svc || !svc.title) return;

                                  const cid = String(svc.categoryId?._id || svc.categoryId || 'unknown');
                                  const tkey = svc.title.trim().toLowerCase();
                                  const key = `${cid}_${tkey}`;
                                  if (!groups.has(key)) {
                                    groups.set(key, { svc, catTitle: svc.categoryId?.title || '' });
                                  }
                                });

                                return Array.from(groups.values()).map((group, idx) => (
                                  <div key={`s-v-${idx}`} className="flex items-center gap-2">
                                    <FiCheck className={`w-3.5 h-3.5 ${style.check} rounded-full p-0.5`} />
                                    <span className="truncate">
                                      Free {group.catTitle} {group.svc.title}
                                    </span>
                                  </div>
                                ));
                              })()}
                            </div>
                          )}

                          {plan.bonusServices && plan.bonusServices.length > 0 && (
                            <div className={`flex flex-col gap-1 text-xs ${style.text} mt-2`}>
                              <h5 className="text-[9px] font-bold opacity-70 uppercase mb-0.5 whitespace-nowrap overflow-hidden text-ellipsis">Free Benefit from Prev. Plan</h5>
                              {(() => {
                                const groups = new Map();
                                plan.bonusServices.forEach(bs => {
                                  const svc = bs.serviceId;
                                  if (!svc || !svc.title) return;
                                  const cid = String(bs.categoryId?._id || bs.categoryId || svc.categoryId?._id || svc.categoryId || 'unknown');
                                  const tkey = svc.title.trim().toLowerCase();
                                  const key = `${cid}_${tkey}`;
                                  if (!groups.has(key)) {
                                    groups.set(key, { svc, catTitle: bs.categoryId?.title || svc.categoryId?.title || '' });
                                  }
                                });

                                return Array.from(groups.values()).map((group, idx) => (
                                  <div key={`bs-v-${idx}`} className="flex items-center justify-between gap-2 bg-black/5 rounded px-2 py-1">
                                    <div className="flex items-center gap-2">
                                      <FiPlus className={`w-3 h-3 opacity-50`} />
                                      <span className="truncate max-w-[160px] font-medium">{group.svc.title}</span>
                                    </div>
                                    <span className="text-[10px] opacity-40 font-bold">₹</span>
                                  </div>
                                ));
                              })()}
                            </div>
                          )}

                          {(!plan.freeCategories?.length && !plan.freeServices?.length) && (
                            <span className={`text-xs italic ${style.subtext}`}>No benefits configured</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {(canEditPlan || canDelete) && (
                      <div className={`px-4 py-3 flex justify-end gap-2 border-t ${style.footer}`}>
                        {canEditPlan && (
                          <button
                            onClick={() => handleToggleStatus(plan)}
                            className={`p-2 rounded-full transition-all duration-300 ${isPlanActive ? 'bg-amber-50 text-amber-600 hover:bg-amber-600 hover:text-white' : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-600 hover:text-white'}`}
                            title={isPlanActive ? 'Hide Plan' : 'Activate Plan'}
                          >
                            {isPlanActive ? <FiEyeOff className="w-3.5 h-3.5" /> : <FiEye className="w-3.5 h-3.5" />}
                          </button>
                        )}
                        {canEdit && (
                          <button
                            onClick={() => handleEdit(plan)}
                            className="p-2 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white rounded-full transition-all duration-300"
                            title="Edit"
                          >
                            <FiEdit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            onClick={() => handleDelete(plan._id)}
                            className="p-2 bg-red-50 text-red-600 hover:bg-red-600 hover:text-white rounded-full transition-all duration-300"
                            title="Delete"
                          >
                            <FiTrash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {plans.length === 0 && (
                <div className="col-span-full py-12 text-center text-gray-500 bg-white rounded-xl border border-dashed border-gray-300">
                  <p>No plans found. Create one to get started.</p>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {activeTab === 'config' && (
        <div className="bg-white rounded-xl p-8 shadow-sm border border-gray-100">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 bg-primary-50 rounded-lg">
              <FiLayers className="w-5 h-5 text-primary-600" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-800">User Plan Screen Config</h2>
              <p className="text-xs text-gray-500">Customize visual theme and texts shown on user plan subscription screen</p>
            </div>
          </div>

          <form onSubmit={handleConfigSave} className="space-y-6">
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-2">Background Image</label>
              <ImageUploader
                value={configSettings.bgImageUrl}
                onChange={(url) => setConfigSettings(prev => ({ ...prev, bgImageUrl: url }))}
                accent="primary"
                objectFit="cover"
                previewHeight="h-44"
                hint="Drag & drop or click to upload • Aspect Ratio 4:3 or 1:1 (e.g. 1000x800 px) • max 5MB"
                maxSizeMb={5}
              />
              <p className="text-[10px] text-gray-400 mt-1.5 font-medium">Recommended size: 800x600 px or 1000x800 px. JPEG or WebP works best.</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Brand Logo Name</label>
              <input type="text" value={configSettings.brandName}
                onChange={(e) => setConfigSettings(prev => ({ ...prev, brandName: e.target.value }))}
                required
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 outline-none transition-all text-sm font-semibold" />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Headline Title</label>
              <input type="text" value={configSettings.title}
                onChange={(e) => setConfigSettings(prev => ({ ...prev, title: e.target.value }))}
                required
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 outline-none transition-all text-sm font-bold text-gray-800" />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Subtitle Description</label>
              <input type="text" value={configSettings.subtitle}
                onChange={(e) => setConfigSettings(prev => ({ ...prev, subtitle: e.target.value }))}
                required
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 outline-none transition-all text-sm text-gray-700" />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase mb-1.5">Primary Button Text</label>
              <input type="text" value={configSettings.buttonText}
                onChange={(e) => setConfigSettings(prev => ({ ...prev, buttonText: e.target.value }))}
                required
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary-500 outline-none transition-all text-sm font-bold" />
            </div>

            <div className="space-y-3 pt-4 border-t border-gray-100">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider">Features Bullet Points</h3>
                <button type="button" onClick={() => setConfigSettings(prev => ({ ...prev, bulletPoints: [...prev.bulletPoints, ''] }))}
                  className="px-2.5 py-1 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 rounded-lg text-xs font-bold transition-all flex items-center gap-1">
                  <FiPlus /> Add Point
                </button>
              </div>
              <div className="space-y-2">
                {configSettings.bulletPoints.map((point, idx) => (
                  <div key={idx} className="flex gap-2 items-center">
                    <input type="text" value={point}
                      onChange={(e) => {
                        const updated = [...configSettings.bulletPoints];
                        updated[idx] = e.target.value;
                        setConfigSettings(prev => ({ ...prev, bulletPoints: updated }));
                      }}
                      required
                      placeholder={`Point #${idx + 1}`}
                      className="flex-1 px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg outline-none text-xs text-gray-800" />
                    <button type="button" onClick={() => setConfigSettings(prev => ({ ...prev, bulletPoints: prev.bulletPoints.filter((_, i) => i !== idx) }))}
                      className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg text-xs font-bold transition-all">
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {canConfigurePlans && (
              <div className="flex justify-end pt-4 border-t border-gray-100">
                <button type="submit" disabled={configLoading || !canConfigurePlans}
                  className="px-6 py-2.5 bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 flex items-center gap-2 disabled:opacity-60 shadow-lg shadow-primary-500/20 text-xs font-bold uppercase tracking-wider">
                  {configLoading ? 'Saving...' : 'Save Configuration'}
                </button>
              </div>
            )}
          </form>
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden animate-in fade-in zoom-in duration-200 my-8 flex flex-col max-h-[90vh]">

            <div className="px-8 py-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
              <div>
                <h2 className="text-2xl font-bold text-gray-800">{currentPlan ? 'Edit Configuration' : 'Create New Plan'}</h2>
                <p className="text-sm text-gray-500 mt-1">Define plan details and benefits</p>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="bg-white p-2 rounded-full text-gray-400 hover:text-gray-600 shadow-sm border border-gray-200 transition-all hover:rotate-90">
                <FiX className="w-5 h-5" />
              </button>
            </div>

            <div className="p-8 overflow-y-auto custom-scrollbar space-y-8">

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-700">Plan Type</label>
                  <select
                    name="name"
                    value={formData.name}
                    onChange={handleInputChange}
                    className={`w-full px-4 py-3 bg-gray-50 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all font-medium ${fieldErrors.name ? 'border-red-400' : 'border-gray-200 focus:border-primary-500'}`}
                    required
                  >
                    {PLAN_TYPES.map(type => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </select>
                  {fieldErrors.name && <p className="text-red-500 text-xs font-medium">{fieldErrors.name}</p>}
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-700">Monthly Price (₹)</label>
                  <div className="relative">
                    <span className="absolute left-4 top-3.5 text-gray-500 font-bold">₹</span>
                    <input
                      type="number"
                      name="price"
                      value={formData.price}
                      onChange={handleInputChange}
                      className={`w-full pl-8 pr-4 py-3 bg-gray-50 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all font-bold text-gray-800 ${fieldErrors.price ? 'border-red-400' : 'border-gray-200 focus:border-primary-500'}`}
                      required
                      placeholder="999"
                      min="0"
                    />
                  </div>
                  {fieldErrors.price && <p className="text-red-500 text-xs font-medium">{fieldErrors.price}</p>}
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-700">Validity (Months)</label>
                  <input
                    type="number"
                    name="validityMonths"
                    value={formData.validityMonths}
                    onChange={handleInputChange}
                    className={`w-full px-4 py-3 bg-gray-50 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all font-bold text-gray-800 ${fieldErrors.validityMonths ? 'border-red-400' : 'border-gray-200 focus:border-primary-500'}`}
                    required
                    placeholder="1"
                    min="1"
                  />
                  {fieldErrors.validityMonths && <p className="text-red-500 text-xs font-medium">{fieldErrors.validityMonths}</p>}
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-700">Status</label>
                  <select
                    name="status"
                    value={formData.status}
                    onChange={handleInputChange}
                    className={`w-full px-4 py-3 bg-gray-50 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all font-medium ${fieldErrors.status ? 'border-red-400' : 'border-gray-200 focus:border-primary-500'}`}
                    required
                  >
                    <option value="active">Active</option>
                    <option value="hide">Hidden</option>
                  </select>
                  {fieldErrors.status && <p className="text-red-500 text-xs font-medium">{fieldErrors.status}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-700">Tagline</label>
                  <input
                    type="text"
                    name="tagline"
                    value={formData.tagline}
                    onChange={handleInputChange}
                    className={`w-full px-4 py-3 bg-gray-50 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all font-medium ${fieldErrors.tagline ? 'border-red-400' : 'border-gray-200 focus:border-primary-500'}`}
                    placeholder="e.g. Best for small families"
                    maxLength={100}
                  />
                  {fieldErrors.tagline && <p className="text-red-500 text-xs font-medium">{fieldErrors.tagline}</p>}
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-gray-700">Description</label>
                  <textarea
                    name="description"
                    value={formData.description}
                    onChange={handleInputChange}
                    className={`w-full px-4 py-3 bg-gray-50 border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all font-medium min-h-[100px] ${fieldErrors.description ? 'border-red-400' : 'border-gray-200 focus:border-primary-500'}`}
                    placeholder="Describe the plan benefits in detail..."
                    maxLength={1000}
                  />
                  {fieldErrors.description && <p className="text-red-500 text-xs font-medium">{fieldErrors.description}</p>}
                </div>
              </div>

              {/* 1. Unlimited Free Categories Selector */}
              <div className="space-y-2 pt-2 border-t border-gray-100">
                <div className="flex justify-between items-center">
                  <div>
                    <label className="text-sm font-bold text-gray-800">Unlimited Service Categories</label>
                    <p className="text-xs text-gray-500">All services in selected categories will be 100% free</p>
                  </div>
                  <span className="text-xs font-bold text-primary-600 bg-primary-50 px-2 py-0.5 rounded-full">
                    {formData.freeCategories.length} selected
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-2 border border-gray-200 rounded-xl bg-gray-50/50">
                  {categories.map((cat) => {
                    const catId = String(cat._id || cat.id);
                    const isSelected = formData.freeCategories.map(c => String(c?._id || c)).includes(catId);
                    return (
                      <button
                        type="button"
                        key={catId}
                        onClick={() => {
                          setFormData(prev => ({
                            ...prev,
                            freeCategories: isSelected
                              ? prev.freeCategories.filter(c => String(c?._id || c) !== catId)
                              : [...prev.freeCategories, catId]
                          }));
                        }}
                        className={`p-2.5 rounded-lg border text-left text-xs font-semibold flex items-center justify-between transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-primary-50 border-primary-500 text-primary-700 shadow-xs'
                            : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300'
                        }`}
                      >
                        <span className="truncate pr-1">{cat.title || cat.name}</span>
                        {isSelected && <FiCheck className="w-4 h-4 text-primary-600 shrink-0" />}
                      </button>
                    );
                  })}
                  {categories.length === 0 && (
                    <p className="col-span-full text-xs text-gray-400 text-center py-4">No categories found</p>
                  )}
                </div>
              </div>

              {/* 2. Included Free Services Selector */}
              <div className="space-y-3 pt-2 border-t border-gray-100">
                <div>
                  <label className="text-sm font-bold text-gray-800">Plan Inclusive Services</label>
                  <p className="text-xs text-gray-500">Pick specific services offered free exclusively in this tier</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={selectedCategoryForService}
                    onChange={(e) => {
                      setSelectedCategoryForService(e.target.value);
                      setSelectedServiceToAdd('');
                    }}
                    className="w-full sm:w-1/2 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold outline-none focus:ring-1 focus:ring-primary-500"
                  >
                    <option value="">Filter by Category (All)</option>
                    {categories.map(c => (
                      <option key={c._id || c.id} value={c._id || c.id}>{c.title || c.name}</option>
                    ))}
                  </select>

                  <select
                    value={selectedServiceToAdd}
                    onChange={(e) => setSelectedServiceToAdd(e.target.value)}
                    className="w-full sm:w-1/2 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold outline-none focus:ring-1 focus:ring-primary-500"
                  >
                    <option value="">Select Service to Include</option>
                    {servicesList
                      .filter(s => {
                        if (!selectedCategoryForService) return true;
                        const scId = String(s.categoryId?._id || s.categoryId || '');
                        return scId === String(selectedCategoryForService);
                      })
                      .filter(s => !formData.freeServices.map(fs => String(fs?._id || fs)).includes(String(s._id || s.id)))
                      .map(s => (
                        <option key={s._id || s.id} value={s._id || s.id}>{s.title || s.name}</option>
                      ))
                    }
                  </select>

                  <button
                    type="button"
                    disabled={!selectedServiceToAdd}
                    onClick={() => {
                      if (!selectedServiceToAdd) return;
                      setFormData(prev => ({
                        ...prev,
                        freeServices: [...prev.freeServices, selectedServiceToAdd]
                      }));
                      setSelectedServiceToAdd('');
                    }}
                    className="px-4 py-2 bg-primary-600 text-white rounded-xl text-xs font-bold hover:bg-primary-700 disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    + Add
                  </button>
                </div>

                {formData.freeServices.length > 0 && (
                  <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto p-2 border border-gray-200 rounded-xl bg-gray-50/50">
                    {formData.freeServices.map((svcRef, idx) => {
                      const sId = String(svcRef?._id || svcRef);
                      const svc = servicesList.find(s => String(s._id || s.id) === sId);
                      const title = svc?.title || svc?.name || 'Service';
                      return (
                        <span
                          key={idx}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-gray-200 text-gray-800 flex items-center gap-1.5 shadow-xs"
                        >
                          <span>{title}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setFormData(prev => ({
                                ...prev,
                                freeServices: prev.freeServices.filter(s => String(s?._id || s) !== sId)
                              }));
                            }}
                            className="text-gray-400 hover:text-red-500 font-bold ml-1 cursor-pointer"
                          >
                            ✕
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 3. Bonus / Complimentary Services Selector */}
              <div className="space-y-3 pt-2 border-t border-gray-100">
                <div>
                  <label className="text-sm font-bold text-gray-800">Bonus / Inherited Perks</label>
                  <p className="text-xs text-gray-500">Complementary perks from previous tiers or special bonuses</p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={selectedCategoryForBonus}
                    onChange={(e) => {
                      setSelectedCategoryForBonus(e.target.value);
                      setSelectedBonusToAdd('');
                    }}
                    className="w-full sm:w-1/2 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold outline-none focus:ring-1 focus:ring-primary-500"
                  >
                    <option value="">Filter by Category (All)</option>
                    {categories.map(c => (
                      <option key={c._id || c.id} value={c._id || c.id}>{c.title || c.name}</option>
                    ))}
                  </select>

                  <select
                    value={selectedBonusToAdd}
                    onChange={(e) => setSelectedBonusToAdd(e.target.value)}
                    className="w-full sm:w-1/2 px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold outline-none focus:ring-1 focus:ring-primary-500"
                  >
                    <option value="">Select Bonus Service</option>
                    {servicesList
                      .filter(s => {
                        if (!selectedCategoryForBonus) return true;
                        const scId = String(s.categoryId?._id || s.categoryId || '');
                        return scId === String(selectedCategoryForBonus);
                      })
                      .map(s => (
                        <option key={s._id || s.id} value={s._id || s.id}>{s.title || s.name}</option>
                      ))
                    }
                  </select>

                  <button
                    type="button"
                    disabled={!selectedBonusToAdd}
                    onClick={() => {
                      if (!selectedBonusToAdd) return;
                      const svc = servicesList.find(s => String(s._id || s.id) === String(selectedBonusToAdd));
                      const catId = svc?.categoryId?._id || svc?.categoryId || selectedCategoryForBonus;
                      setFormData(prev => ({
                        ...prev,
                        bonusServices: [...prev.bonusServices, { categoryId: catId, serviceId: selectedBonusToAdd }]
                      }));
                      setSelectedBonusToAdd('');
                    }}
                    className="px-4 py-2 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700 disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    + Add
                  </button>
                </div>

                {formData.bonusServices.length > 0 && (
                  <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto p-2 border border-gray-200 rounded-xl bg-gray-50/50">
                    {formData.bonusServices.map((bs, idx) => {
                      const sId = String(bs.serviceId?._id || bs.serviceId);
                      const svc = servicesList.find(s => String(s._id || s.id) === sId);
                      const title = svc?.title || svc?.name || 'Bonus Service';
                      return (
                        <span
                          key={idx}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-amber-200 text-amber-900 flex items-center gap-1.5 shadow-xs"
                        >
                          <span>{title}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setFormData(prev => ({
                                ...prev,
                                bonusServices: prev.bonusServices.filter((_, i) => i !== idx)
                              }));
                            }}
                            className="text-gray-400 hover:text-red-500 font-bold ml-1 cursor-pointer"
                          >
                            ✕
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-8 py-5 border-t border-gray-100 bg-gray-50 flex justify-end gap-3 sticky bottom-0">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-6 py-2.5 bg-white border border-gray-300 text-gray-700 font-medium rounded-xl hover:bg-gray-100 transition-colors shadow-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                className="px-8 py-2.5 bg-primary-600 text-white font-bold rounded-xl hover:bg-primary-700 transition-all shadow-lg shadow-primary-600/20 active:scale-95"
              >
                {currentPlan ? 'Save Changes' : 'Create Plan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Plans;

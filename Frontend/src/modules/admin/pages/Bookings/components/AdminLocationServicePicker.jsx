import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiCheck, FiMinus, FiMapPin, FiPlus, FiX, FiLayers } from 'react-icons/fi';

import adminCatalogService from '../../../../../services/adminCatalogService';
import { buildCartItemData, toAssetUrl } from '../../../../user/components/premium/cartUtils';

const mapService = (service, index = 0) => ({
  id: service.id || service._id || `service-${index}`,
  title: service.title,
  description: service.description || '',
  image: toAssetUrl(service.icon || service.image),
  price: service.price ?? service.basePrice ?? service.discountPrice ?? 0,
  originalPrice: service.basePrice || null,
  brandId: service.brandId,
  brandTitle: service.brand?.title || service.brandName || '',
  subCategoryId: (() => {
    const val = service.subCategoryId || service.subCategory?._id || service.subCategory?.id;
    if (!val) return 'other';
    if (typeof val === 'object') return String(val._id || val.id);
    return String(val);
  })(),
  variants: service.variants || [],
  packages: service.packages || [],
  serviceGroups: service.serviceGroups || [],
  serviceType: service.serviceType || 'package_base',
  workflow: service.workflow || null,
  isConsultation: service.isConsultation || false,
  raw: service
});

const getServiceIdFromCartItem = (item) => {
  if (!item) return null;
  if (typeof item.serviceId === 'object') return item.serviceId._id || item.serviceId.id;
  return item.serviceId || item.id || item._id;
};

const variantKey = (variants = []) => variants.map(v => `${v.variantId || v.title}:${v.quantity || 1}`).sort().join('|');

const buildCartEntry = (service, category, extraDynamicFields = [], selectedVariantList = [], quantity = 1) => {
  const brand = service.brandId
    ? { id: service.brandId, title: service.brandTitle }
    : null;
  const cartItem = buildCartItemData({ service: service.raw || service, category, brand });
  const hasVariants = Array.isArray(selectedVariantList) && selectedVariantList.length > 0;
  const variantExtra = (selectedVariantList || []).reduce((sum, v) => sum + ((Number(v.extraPrice) || 0) * (v.quantity || 1)), 0);
  const unitPrice = hasVariants ? variantExtra : (cartItem.price || 0);
  cartItem.unitPrice = unitPrice;
  cartItem.price = unitPrice * quantity;
  cartItem.serviceCount = quantity;
  if (cartItem.card) {
    cartItem.card.price = unitPrice;
    cartItem.card.originalPrice = cartItem.originalPrice;
  }
  cartItem.dynamicFields = extraDynamicFields;
  cartItem.selectedVariants = (selectedVariantList || []).map(v => ({
    variantId: v._id || v.id,
    title: v.title,
    quantity: v.quantity || 1,
    extraPrice: v.extraPrice || 0
  }));
  return cartItem;
};

export default function AdminLocationServicePicker({
  location,
  cartItems = [],
  onCartChange,
  initialCategoryId = null,
  showCartSummary = true
}) {
  const { lat, lng, zoneId, zoneName } = location || {};

  const [loading, setLoading] = useState(false);
  const [categories, setCategories] = useState([]);
  const [activeCategory, setActiveCategory] = useState(null);
  const [subCategories, setSubCategories] = useState([]);
  const [activeSubCategoryId, setActiveSubCategoryId] = useState('');
  const [brands, setBrands] = useState([]);
  const [services, setServices] = useState([]);
  const [activeBrandId, setActiveBrandId] = useState('');
  const [search, setSearch] = useState('');

  const [variantModal, setVariantModal] = useState(null);
  const [selectedVariants, setSelectedVariants] = useState([]);
  const lastInitialCatIdRef = useRef(null);

  const hasLocation = typeof lat === 'number' && typeof lng === 'number';

  const getTotalQtyForService = (serviceId) => {
    return cartItems.reduce((sum, item) => {
      const id = getServiceIdFromCartItem(item);
      if (String(id) === String(serviceId)) {
        if (Array.isArray(item.selectedVariants) && item.selectedVariants.length > 0) {
          return sum + item.selectedVariants.reduce((vSum, v) => vSum + (v.quantity || 1), 0);
        }
        return sum + (item.serviceCount || 1);
      }
      return sum;
    }, 0);
  };

  const upsertCartItem = (newItem) => {
    const newId = getServiceIdFromCartItem(newItem);
    const newVarKey = variantKey(newItem.selectedVariants);
    const existingIdx = cartItems.findIndex((item) => {
      const id = getServiceIdFromCartItem(item);
      return String(id) === String(newId) && variantKey(item.selectedVariants) === newVarKey;
    });

    let next;
    if (existingIdx >= 0) {
      next = [...cartItems];
      const count = (next[existingIdx].serviceCount || 1) + (newItem.serviceCount || 1);
      const unit = newItem.unitPrice || (newItem.price / (newItem.serviceCount || 1));
      next[existingIdx] = {
        ...next[existingIdx],
        ...newItem,
        serviceCount: count,
        unitPrice: unit,
        price: unit * count
      };
    } else {
      next = [...cartItems, newItem];
    }
    onCartChange?.(next);
  };

  const changeQuantity = (serviceId, delta) => {
    const idx = cartItems.findIndex((item) => {
      const id = getServiceIdFromCartItem(item);
      return String(id) === String(serviceId);
    });
    if (idx < 0) return;

    const item = cartItems[idx];
    const nextCount = (item.serviceCount || 1) + delta;
    if (nextCount <= 0) {
      onCartChange?.(cartItems.filter((_, i) => i !== idx));
      return;
    }
    const unit = item.unitPrice || (item.price / (item.serviceCount || 1));
    const next = [...cartItems];
    next[idx] = { ...item, serviceCount: nextCount, price: unit * nextCount, unitPrice: unit };
    onCartChange?.(next);
  };

  const loadCategories = useCallback(async () => {
    if (!hasLocation) return;
    setLoading(true);
    try {
      const res = await adminCatalogService.getCategories({ lat, lng, zoneId });
      const list = res?.success && Array.isArray(res.categories) ? res.categories : [];
      const mapped = list
        .filter((cat) => cat.isGroupCategory !== true)
        .map((cat) => ({
          id: cat.id || cat._id,
          title: cat.title,
          icon: toAssetUrl(cat.icon || cat.homeIconUrl),
          description: cat.description || ''
        }));
      setCategories(mapped);
      if (mapped.length) {
        setActiveCategory((prev) => {
          if (initialCategoryId) {
            const restored = mapped.find(c => String(c.id) === String(initialCategoryId));
            if (restored) {
              lastInitialCatIdRef.current = restored.id;
              return restored;
            }
          }
          if (prev && mapped.some(c => String(c.id) === String(prev.id))) return prev;
          lastInitialCatIdRef.current = mapped[0].id;
          return mapped[0];
        });
      } else {
        setActiveCategory(null);
        toast.error('No categories available at this location');
      }
    } catch (e) {
      console.error(e);
      toast.error('Failed to load categories for this location');
    } finally {
      setLoading(false);
    }
  }, [hasLocation, lat, lng, zoneId, initialCategoryId]);

  const loadCategoryData = useCallback(async () => {
    if (!hasLocation || !activeCategory?.id) return;
    setLoading(true);
    try {
      const [subRes, brandRes, serviceRes] = await Promise.all([
        adminCatalogService.getSubCategories({ categoryId: activeCategory.id }),
        adminCatalogService.getBrands({ categoryId: activeCategory.id, lat, lng, zoneId }),
        adminCatalogService.getServices({ categoryId: activeCategory.id, lat, lng, zoneId })
      ]);

      const subs = subRes?.success && Array.isArray(subRes.subCategories) ? subRes.subCategories : [];
      setSubCategories(subs.map(s => ({ id: s.id || s._id, title: s.title, iconUrl: s.iconUrl })));

      const brandList = brandRes?.success && Array.isArray(brandRes.brands) ? brandRes.brands : [];
      setBrands(brandList.map(b => ({
        id: b.id || b._id,
        title: b.title || b.businessName,
        icon: toAssetUrl(b.iconUrl || b.icon)
      })));

      if (serviceRes?.success && Array.isArray(serviceRes.services)) {
        setServices(serviceRes.services.map(mapService));
      } else {
        setServices([]);
      }
    } catch (e) {
      console.error(e);
      toast.error('Failed to load services for category');
      setServices([]);
    } finally {
      setLoading(false);
    }
  }, [hasLocation, activeCategory, lat, lng, zoneId]);

  useEffect(() => {
    setCategories([]);
    setActiveCategory(null);
    setSubCategories([]);
    setActiveSubCategoryId('');
    setBrands([]);
    setServices([]);
    setActiveBrandId('');
    if (hasLocation) loadCategories();
  }, [lat, lng, zoneId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (activeCategory?.id) {
      setActiveSubCategoryId('');
      setActiveBrandId('');
      loadCategoryData();
    }
  }, [activeCategory?.id, loadCategoryData]);

  // Sync initialCategoryId once on change without overriding manual clicks
  useEffect(() => {
    if (initialCategoryId && initialCategoryId !== lastInitialCatIdRef.current && categories.length > 0) {
      lastInitialCatIdRef.current = initialCategoryId;
      const match = categories.find(c => String(c.id) === String(initialCategoryId));
      if (match) {
        setActiveCategory(match);
        setActiveSubCategoryId('');
        setActiveBrandId('');
      }
    }
  }, [initialCategoryId, categories]);

  const filteredServices = useMemo(() => {
    return services.filter((s) => {
      if (activeSubCategoryId && String(s.subCategoryId) !== String(activeSubCategoryId)) return false;
      if (activeBrandId && String(s.brandId) !== String(activeBrandId)) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return s.title.toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q);
    });
  }, [services, activeSubCategoryId, activeBrandId, search]);

  const groupedServices = useMemo(() => {
    const groups = {};
    filteredServices.forEach((service) => {
      const subId = service.subCategoryId || 'other';
      if (!groups[subId]) groups[subId] = [];
      groups[subId].push(service);
    });
    return groups;
  }, [filteredServices]);

  const addServiceToCart = (service, extraDynamicFields = [], selectedVariantList = []) => {
    const entry = buildCartEntry(service, activeCategory, extraDynamicFields, selectedVariantList, 1);
    upsertCartItem(entry);
    toast.success(`${service.title} added to cart`);
  };

  const handleAddClick = async (service, e) => {
    e?.stopPropagation?.();
    try {
      const details = await adminCatalogService.getServiceDynamicDetails(service.id, { lat, lng, zoneId });
      const variants = details?.success && Array.isArray(details.variants)
        ? details.variants.filter(v => v.isActive !== false)
        : (service.variants || []).filter(v => v.isActive !== false);

      if (variants.length > 0) {
        // Collect all variants currently in the cart for this service
        const matchingCartItems = cartItems.filter(item => String(getServiceIdFromCartItem(item)) === String(service.id));
        if (matchingCartItems.length > 0) {
          const loadedVariants = [];
          matchingCartItems.forEach(item => {
            (item.selectedVariants || []).forEach(sv => {
              const fullVariant = variants.find(v => (v._id || v.id || v.title) === (sv.variantId || sv.id || sv.title));
              loadedVariants.push({
                ...(fullVariant || {}),
                _id: sv.variantId || sv._id || sv.id,
                title: sv.title,
                quantity: sv.quantity || item.serviceCount || 1,
                extraPrice: Number(sv.extraPrice) || Number(fullVariant?.extraPrice) || 0
              });
            });
          });
          setSelectedVariants(loadedVariants);
        } else {
          setSelectedVariants([]);
        }

        setVariantModal({
          service: { ...service, price: details?.service?.basePrice || service.price },
          variants,
          isEdit: matchingCartItems.length > 0
        });
        return;
      }
    } catch (err) {
      console.error(err);
      if (service.variants && service.variants.length > 0) {
        const matchingCartItems = cartItems.filter(item => String(getServiceIdFromCartItem(item)) === String(service.id));
        if (matchingCartItems.length > 0) {
          const loadedVariants = [];
          matchingCartItems.forEach(item => {
            (item.selectedVariants || []).forEach(sv => {
              loadedVariants.push({
                _id: sv.variantId || sv._id || sv.id,
                title: sv.title,
                quantity: sv.quantity || item.serviceCount || 1,
                extraPrice: Number(sv.extraPrice) || 0
              });
            });
          });
          setSelectedVariants(loadedVariants);
        } else {
          setSelectedVariants([]);
        }

        setVariantModal({
          service,
          variants: service.variants.filter(v => v.isActive !== false),
          isEdit: matchingCartItems.length > 0
        });
        return;
      }
    }
    addServiceToCart(service);
  };

  const handleConfirmVariants = () => {
    if (!variantModal) return;
    const sId = variantModal.service.id;

    // Filter out all previous cart entries for this serviceId
    const otherCartItems = cartItems.filter(item => String(getServiceIdFromCartItem(item)) !== String(sId));

    if (selectedVariants.length === 0) {
      onCartChange?.(otherCartItems);
      toast.success(`${variantModal.service.title} removed from cart`);
      setVariantModal(null);
      setSelectedVariants([]);
      return;
    }

    const categoryObj = activeCategory
      ? { id: activeCategory.id, title: activeCategory.title, icon: activeCategory.icon }
      : null;

    // Create an individual separate cart item for each selected variant
    const newItems = selectedVariants.map((variant) => {
      const brand = variantModal.service.brandId
        ? { id: variantModal.service.brandId, title: variantModal.service.brandTitle }
        : null;
      const cartItem = buildCartItemData({ service: variantModal.service.raw || variantModal.service, category: categoryObj, brand });
      const unitPrice = Number(variant.extraPrice) || 0;
      const qty = variant.quantity || 1;

      cartItem.unitPrice = unitPrice;
      cartItem.price = unitPrice * qty;
      cartItem.serviceCount = qty;
      if (cartItem.card) {
        cartItem.card.price = unitPrice;
        cartItem.card.originalPrice = cartItem.originalPrice;
      }
      cartItem.selectedVariants = [{
        variantId: variant._id || variant.id,
        title: variant.title,
        quantity: qty,
        extraPrice: unitPrice,
        iconUrl: variant.iconUrl || null
      }];
      cartItem.dynamicFields = [{
        name: 'Selected Variant',
        label: 'Variant',
        value: `${variant.title}${qty > 1 ? ` (x${qty})` : ''}`
      }];
      return cartItem;
    });

    const nextCart = [...otherCartItems, ...newItems];
    onCartChange?.(nextCart);
    toast.success(`${variantModal.service.title} updated in cart`);
    setVariantModal(null);
    setSelectedVariants([]);
  };

  const updateVariantQty = (variant, delta, e) => {
    e?.stopPropagation?.();
    const vid = variant._id || variant.id || variant.title;
    setSelectedVariants((prev) => {
      const idx = prev.findIndex(v => (v._id || v.id || v.title) === vid);
      if (idx >= 0) {
        const currentQty = prev[idx].quantity || 1;
        const nextQty = currentQty + delta;
        if (nextQty <= 0) {
          return prev.filter((_, i) => i !== idx);
        }
        const updated = [...prev];
        updated[idx] = { ...updated[idx], quantity: nextQty };
        return updated;
      } else {
        if (delta > 0) {
          return [...prev, { ...variant, quantity: 1 }];
        }
        return prev;
      }
    });
  };

  const renderServiceRow = (service) => {
    const qty = getTotalQtyForService(service.id);
    const hasVariants = Array.isArray(service.variants) && service.variants.length > 0;

    return (
      <div
        key={service.id}
        className={`p-3.5 rounded-2xl border flex gap-3.5 items-center transition-all ${qty > 0 ? 'border-indigo-400 bg-indigo-50/40 shadow-xs' : 'border-gray-200 bg-white hover:border-gray-300'}`}
      >
        {service.image ? (
          <img src={service.image} alt="" className="w-16 h-16 rounded-xl object-cover shrink-0 border border-gray-100" />
        ) : (
          <div className="w-16 h-16 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0 text-indigo-400">
            <FiLayers className="w-6 h-6" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            {service.brandTitle ? (
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md">
                {service.brandTitle}
              </span>
            ) : null}
            {hasVariants && (
              <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                Customisable
              </span>
            )}
          </div>
          <div className="font-bold text-sm text-gray-900 truncate mt-1">{service.title}</div>
          {service.description ? (
            <div className="text-xs text-gray-500 line-clamp-1 mt-0.5">{service.description}</div>
          ) : null}
          <div className="flex items-baseline gap-1.5 mt-1.5">
            <span className="text-sm font-bold text-gray-900">
              {hasVariants ? `Starting ₹${service.price}` : (service.price > 0 ? `₹${service.price}` : 'Price on visit')}
            </span>
            {service.originalPrice && Number(service.originalPrice) > Number(service.price) && (
              <span className="text-xs text-gray-400 line-through">₹{service.originalPrice}</span>
            )}
          </div>
        </div>

        {/* Action button / Qty control */}
        <div className="shrink-0 flex flex-col items-end gap-1.5">
          {qty > 0 && !hasVariants ? (
            <div className="flex items-center border border-indigo-200 rounded-xl overflow-hidden bg-white shadow-xs">
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); changeQuantity(service.id, -1); }}
                className="w-8 h-8 flex items-center justify-center text-indigo-600 hover:bg-indigo-50 cursor-pointer"
              >
                <FiMinus className="w-3.5 h-3.5" />
              </button>
              <span className="w-7 text-center text-xs font-bold text-gray-900">{qty}</span>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); changeQuantity(service.id, 1); }}
                className="w-8 h-8 flex items-center justify-center text-indigo-600 hover:bg-indigo-50 cursor-pointer"
              >
                <FiPlus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => handleAddClick(service, e)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${qty > 0 ? 'bg-indigo-50 text-indigo-700 border border-indigo-300 hover:bg-indigo-100' : 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 active:scale-95'}`}
            >
              <FiPlus className="w-3.5 h-3.5" /> {hasVariants ? (qty > 0 ? `Add (${qty})` : 'Customise') : 'Add'}
            </button>
          )}
        </div>
      </div>
    );
  };

  if (!hasLocation) {
    return (
      <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
        Pehle address select karein — uske baad location ke hisaab se categories aur services dikhengi.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-xs text-gray-600 bg-indigo-50 border border-indigo-100 rounded-xl px-3 py-2">
        <FiMapPin className="text-indigo-600 shrink-0" />
        <span>Zone: <strong>{zoneName || 'Resolving...'}</strong></span>
      </div>

      {loading && <div className="text-xs text-indigo-600 font-semibold animate-pulse">Loading catalog data...</div>}

      {/* Category selection grid */}
      <div>
        <label className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2 block">Categories</label>
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
          {categories.map((cat) => {
            const active = activeCategory?.id === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  lastInitialCatIdRef.current = cat.id;
                  setActiveCategory(cat);
                  setActiveSubCategoryId('');
                  setActiveBrandId('');
                  setSearch('');
                }}
                className={`flex flex-col items-center p-2.5 rounded-2xl border transition-all cursor-pointer ${active ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-200 shadow-sm' : 'border-gray-200 bg-white hover:border-indigo-300 hover:bg-gray-50/50'}`}
              >
                {cat.icon ? (
                  <img src={cat.icon} alt="" className="w-11 h-11 rounded-xl object-cover mb-1.5 shadow-xs" />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-gray-100 mb-1.5 flex items-center justify-center text-xs font-bold text-gray-400">
                    {cat.title?.charAt(0)}
                  </div>
                )}
                <span className={`text-[11px] font-bold text-center line-clamp-2 leading-tight ${active ? 'text-indigo-700' : 'text-gray-700'}`}>
                  {cat.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Subcategories Filter Pills */}
      {subCategories.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <label className="text-xs font-bold uppercase tracking-wider text-gray-500 block">Subcategories</label>
          <div className="flex gap-2 overflow-x-auto pb-1.5 scrollbar-thin">
            <button
              type="button"
              onClick={() => setActiveSubCategoryId('')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-all cursor-pointer ${!activeSubCategoryId ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'}`}
            >
              All ({services.length})
            </button>
            {subCategories.map((sub) => {
              const count = services.filter(s => String(s.subCategoryId) === String(sub.id)).length;
              const isActive = String(activeSubCategoryId) === String(sub.id);
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setActiveSubCategoryId(String(sub.id))}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 flex items-center gap-1.5 transition-all cursor-pointer ${isActive ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'}`}
                >
                  {sub.iconUrl && (
                    <img src={toAssetUrl(sub.iconUrl)} alt="" className="w-4 h-4 rounded object-cover" />
                  )}
                  <span>{sub.title}</span>
                  {count > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${isActive ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-500'}`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Brands Filter */}
      {brands.length > 0 && (
        <div className="flex gap-2 flex-wrap pt-1">
          <button
            type="button"
            onClick={() => setActiveBrandId('')}
            className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer ${!activeBrandId ? 'bg-gray-900 text-white' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}
          >
            All Brands
          </button>
          {brands.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setActiveBrandId(String(b.id))}
              className={`px-3 py-1 rounded-full text-xs font-semibold border flex items-center gap-1.5 transition-all cursor-pointer ${String(activeBrandId) === String(b.id) ? 'bg-gray-900 text-white' : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'}`}
            >
              {b.icon ? <img src={b.icon} alt="" className="w-4 h-4 rounded-full object-cover" /> : null}
              <span>{b.title}</span>
            </button>
          ))}
        </div>
      )}

      {/* Search Input */}
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search services..."
        className="w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 bg-white"
      />

      {/* Services List */}
      <div className="space-y-4 max-h-[520px] overflow-y-auto pr-1">
        {subCategories.length > 0 && !activeSubCategoryId ? (
          subCategories.map((sub) => {
            const subServices = groupedServices[String(sub.id)] || [];
            if (!subServices.length) return null;
            return (
              <div key={sub.id} className="space-y-2">
                <div className="flex items-center gap-2 sticky top-0 bg-white py-1.5 z-10 border-b border-gray-100">
                  {sub.iconUrl && (
                    <img src={toAssetUrl(sub.iconUrl)} alt="" className="w-4 h-4 rounded object-cover" />
                  )}
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                    {sub.title}
                  </h3>
                  <span className="text-[10px] text-gray-400 font-semibold">({subServices.length})</span>
                </div>
                <div className="space-y-2">
                  {subServices.map(renderServiceRow)}
                </div>
              </div>
            );
          })
        ) : (
          filteredServices.map(renderServiceRow)
        )}

        {(groupedServices.other || []).length > 0 && !activeSubCategoryId && (
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase text-gray-500 py-1 border-b border-gray-100">Other Services</h3>
            <div className="space-y-2">{groupedServices.other.map(renderServiceRow)}</div>
          </div>
        )}

        {!loading && filteredServices.length === 0 && (
          <div className="text-sm text-gray-500 text-center py-10 border border-dashed border-gray-300 rounded-2xl bg-white">
            Is category / subcategory me koi service nahi mili.
          </div>
        )}
      </div>

      {showCartSummary && cartItems.length > 0 && (
        <div className="rounded-2xl border border-green-200 bg-green-50 p-4 space-y-2 shadow-xs">
          <div className="text-xs font-bold uppercase text-green-800">Cart ({cartItems.length} item{cartItems.length > 1 ? 's' : ''})</div>
          {cartItems.map((item, idx) => (
            <div key={idx} className="flex justify-between text-sm text-green-900">
              <span className="truncate flex-1">{item.title} × {item.serviceCount || 1}</span>
              <span className="font-bold ml-2">₹{item.price || 0}</span>
            </div>
          ))}
        </div>
      )}

      {/* Variant Selection Modal */}
      {variantModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl w-full max-w-lg p-5 shadow-2xl max-h-[85vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div>
                <h3 className="font-bold text-base text-gray-900">Select Variants & Add-ons</h3>
                <p className="text-xs text-gray-500 mt-0.5">{variantModal.service.title}</p>
              </div>
              <button
                type="button"
                onClick={() => { setVariantModal(null); setSelectedVariants([]); }}
                className="p-2 rounded-full hover:bg-gray-100 text-gray-500 cursor-pointer"
              >
                <FiX className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: Variants Grid */}
            <div className="py-4 overflow-y-auto flex-1 space-y-2.5">
              <p className="text-xs text-gray-500 font-medium">Choose add-ons or variants:</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {variantModal.variants.map((variant, idx) => {
                  const vid = variant._id || variant.id || variant.title;
                  const matched = selectedVariants.find(v => (v._id || v.id || v.title) === vid);
                  const selectedQty = matched ? (matched.quantity || 1) : 0;
                  const variantImg = variant.iconUrl || variant.icon || variant.image || variant.imageUrl
                    ? toAssetUrl(variant.iconUrl || variant.icon || variant.image || variant.imageUrl)
                    : (variantModal.service.image || null);

                  return (
                    <div
                      key={vid || idx}
                      className={`p-3 rounded-2xl border text-center flex flex-col items-center justify-between transition-all relative min-h-[160px] ${selectedQty > 0 ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-200 shadow-xs' : 'border-gray-200 hover:border-indigo-300 bg-white hover:bg-gray-50/50'}`}
                    >
                      {/* Selection Badge if > 0 */}
                      {selectedQty > 0 && (
                        <div className="absolute top-2 right-2 bg-indigo-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full shadow-xs">
                          x{selectedQty}
                        </div>
                      )}

                      {/* Variant Image */}
                      {variantImg ? (
                        <div className="w-14 h-14 rounded-xl overflow-hidden mb-2 bg-gray-50 border border-gray-100 shrink-0 flex items-center justify-center">
                          <img src={variantImg} alt={variant.title} className="w-full h-full object-cover" />
                        </div>
                      ) : (
                        <div className="w-14 h-14 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center mb-2 shrink-0 text-indigo-500">
                          <FiLayers className="w-6 h-6" />
                        </div>
                      )}

                      {/* Variant Title */}
                      <div className="text-xs font-bold text-gray-900 leading-snug line-clamp-2 px-1 mb-1">
                        {variant.title}
                      </div>

                      {/* Variant Description if present */}
                      {variant.description ? (
                        <div className="text-[10px] text-gray-500 line-clamp-1 mb-1">{variant.description}</div>
                      ) : null}

                      {/* Unit Price */}
                      <div className="text-xs font-extrabold text-indigo-600 mb-2">
                        {variant.extraPrice > 0 ? `+₹${variant.extraPrice}` : 'Free / Included'}
                      </div>

                      {/* -, + Quantity Selector inside Card */}
                      {selectedQty > 0 ? (
                        <div
                          className="flex items-center border border-indigo-300 rounded-xl overflow-hidden bg-white shadow-xs mt-auto"
                        >
                          <button
                            type="button"
                            onClick={(e) => updateVariantQty(variant, -1, e)}
                            className="w-7 h-7 flex items-center justify-center text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                          >
                            <FiMinus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-7 text-center text-xs font-bold text-gray-900">{selectedQty}</span>
                          <button
                            type="button"
                            onClick={(e) => updateVariantQty(variant, 1, e)}
                            className="w-7 h-7 flex items-center justify-center text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                          >
                            <FiPlus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => updateVariantQty(variant, 1, e)}
                          className="w-full py-1.5 rounded-xl bg-white border border-gray-300 text-indigo-600 hover:bg-indigo-50 hover:border-indigo-400 text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 mt-auto"
                        >
                          <FiPlus className="w-3.5 h-3.5" /> Add
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Modal Footer: Price Summary & Add to Cart */}
            <div className="pt-3 border-t border-gray-100 space-y-3">
              {(() => {
                const variantExtraTotal = selectedVariants.reduce((sum, v) => sum + ((Number(v.extraPrice) || 0) * (v.quantity || 1)), 0);
                const totalVariantUnits = selectedVariants.reduce((sum, v) => sum + (v.quantity || 1), 0);
                const finalPrice = variantExtraTotal;
                const isEdit = variantModal?.isEdit;

                return (
                  <>
                    <div className="flex items-center justify-between text-xs text-gray-600">
                      {totalVariantUnits > 0 ? (
                        <span>Selected ({totalVariantUnits} item{totalVariantUnits > 1 ? 's' : ''}): <strong>₹{variantExtraTotal}</strong></span>
                      ) : (
                        <span className="text-gray-400">{isEdit ? 'Quantity 0 removes service from cart' : 'Select any variant to continue'}</span>
                      )}
                      <span className="text-sm font-bold text-gray-900">Total: ₹{finalPrice}</span>
                    </div>
                    <button
                      type="button"
                      disabled={!isEdit && totalVariantUnits === 0}
                      onClick={handleConfirmVariants}
                      className={`w-full py-3 rounded-xl font-bold text-sm transition-all shadow-sm ${
                        !isEdit && totalVariantUnits === 0
                          ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                          : isEdit && totalVariantUnits === 0
                            ? 'bg-red-500 text-white hover:bg-red-600 cursor-pointer'
                            : 'bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer'
                      }`}
                    >
                      {totalVariantUnits === 0
                        ? (isEdit ? 'Remove from Cart' : 'Select a variant to add')
                        : (isEdit ? `Update Cart (₹${finalPrice})` : `Add to Cart (₹${finalPrice})`)}
                    </button>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

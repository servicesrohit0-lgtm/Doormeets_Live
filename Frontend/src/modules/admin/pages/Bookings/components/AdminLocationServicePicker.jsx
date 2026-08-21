import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-hot-toast';
import { FiMinus, FiMapPin, FiPlus, FiX } from 'react-icons/fi';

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

const variantKey = (variants = []) => variants.map(v => v.variantId || v.title).sort().join('|');

const buildCartEntry = (service, category, extraDynamicFields = [], selectedVariantList = [], quantity = 1) => {
  const brand = service.brandId
    ? { id: service.brandId, title: service.brandTitle }
    : null;
  const cartItem = buildCartItemData({ service: service.raw || service, category, brand });
  const variantExtra = selectedVariantList.reduce((sum, v) => sum + (Number(v.extraPrice) || 0), 0);
  const unitPrice = (cartItem.price || 0) + variantExtra;
  cartItem.unitPrice = unitPrice;
  cartItem.price = unitPrice * quantity;
  cartItem.serviceCount = quantity;
  if (cartItem.card) {
    cartItem.card.price = unitPrice;
    cartItem.card.originalPrice = cartItem.originalPrice;
  }
  cartItem.dynamicFields = extraDynamicFields;
  cartItem.selectedVariants = selectedVariantList.map(v => ({
    variantId: v._id || v.id,
    title: v.title,
    quantity: 1,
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
  const [brands, setBrands] = useState([]);
  const [services, setServices] = useState([]);
  const [activeBrandId, setActiveBrandId] = useState('');
  const [search, setSearch] = useState('');

  const [variantModal, setVariantModal] = useState(null);
  const [selectedVariants, setSelectedVariants] = useState([]);

  const hasLocation = typeof lat === 'number' && typeof lng === 'number';

  const quantities = useMemo(() => {
    const map = {};
    cartItems.forEach((item) => {
      const id = getServiceIdFromCartItem(item);
      if (!id) return;
      const key = `${id}::${variantKey(item.selectedVariants)}`;
      map[key] = item.serviceCount || 1;
    });
    return map;
  }, [cartItems]);

  const getQtyForService = (serviceId, variants = []) => {
    const key = `${serviceId}::${variantKey(variants)}`;
    return quantities[key] || 0;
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

  const changeQuantity = (serviceId, variants, delta) => {
    const varKey = variantKey(variants);
    const idx = cartItems.findIndex((item) => {
      const id = getServiceIdFromCartItem(item);
      return String(id) === String(serviceId) && variantKey(item.selectedVariants) === varKey;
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
            if (restored) return restored;
          }
          if (prev && mapped.some(c => String(c.id) === String(prev.id))) return prev;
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
    setBrands([]);
    setServices([]);
    setActiveBrandId('');
    if (hasLocation) loadCategories();
  }, [lat, lng, zoneId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (activeCategory?.id) loadCategoryData();
  }, [activeCategory?.id, loadCategoryData]);

  const filteredServices = useMemo(() => {
    return services.filter((s) => {
      if (activeBrandId && String(s.brandId) !== String(activeBrandId)) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return s.title.toLowerCase().includes(q) || (s.description || '').toLowerCase().includes(q);
    });
  }, [services, activeBrandId, search]);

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
    toast.success(`${service.title} added`);
  };

  const handleAddClick = async (service, e) => {
    e?.stopPropagation?.();
    try {
      const details = await adminCatalogService.getServiceDynamicDetails(service.id);
      const variants = details?.success && Array.isArray(details.variants)
        ? details.variants.filter(v => v.isActive !== false)
        : [];
      if (variants.length > 0) {
        setVariantModal({ service, variants });
        setSelectedVariants([]);
        return;
      }
    } catch (err) {
      console.error(err);
    }
    addServiceToCart(service);
  };

  const handleConfirmVariants = () => {
    if (!variantModal) return;
    const dynamicFields = selectedVariants.length > 0 ? [{
      name: 'Selected Variants',
      label: 'Selected Variants',
      value: selectedVariants.map(v => `${v.title}${v.extraPrice > 0 ? ` (+₹${v.extraPrice})` : ''}`).join(', ')
    }] : [];
    addServiceToCart(variantModal.service, dynamicFields, selectedVariants);
    setVariantModal(null);
    setSelectedVariants([]);
  };

  const toggleVariant = (variant) => {
    setSelectedVariants((prev) => {
      const vid = variant._id || variant.id || variant.title;
      const exists = prev.some(v => (v._id || v.id || v.title) === vid);
      if (exists) return prev.filter(v => (v._id || v.id || v.title) !== vid);
      return [...prev, variant];
    });
  };

  const renderQtyControl = (service, variants = []) => {
    const qty = getQtyForService(service.id, variants);
    if (qty <= 0) {
      return (
        <button
          type="button"
          onClick={(e) => handleAddClick(service, e)}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold shrink-0"
        >
          <FiPlus className="w-3.5 h-3.5" /> Add
        </button>
      );
    }
    return (
      <div className="flex items-center border border-indigo-200 rounded-lg overflow-hidden shrink-0">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); changeQuantity(service.id, variants, -1); }}
          className="w-8 h-8 flex items-center justify-center text-indigo-600 hover:bg-indigo-50"
        >
          <FiMinus className="w-3.5 h-3.5" />
        </button>
        <span className="w-8 text-center text-sm font-bold text-gray-900">{qty}</span>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); changeQuantity(service.id, variants, 1); }}
          className="w-8 h-8 flex items-center justify-center text-indigo-600 hover:bg-indigo-50"
        >
          <FiPlus className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  const renderServiceRow = (service) => {
    const qty = getQtyForService(service.id, []);
    return (
      <div
        key={service.id}
        className={`p-3 rounded-xl border flex gap-3 items-center transition-colors ${qty > 0 ? 'border-indigo-400 bg-indigo-50/50' : 'border-gray-200 bg-white'}`}
      >
        {service.image ? (
          <img src={service.image} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" />
        ) : (
          <div className="w-14 h-14 rounded-lg bg-gray-100 shrink-0" />
        )}
        <div className="flex-1 min-w-0">
          {service.brandTitle ? (
            <div className="text-[10px] font-bold uppercase text-indigo-600">{service.brandTitle}</div>
          ) : null}
          <div className="font-semibold text-sm text-gray-900 truncate">{service.title}</div>
          {service.description ? (
            <div className="text-xs text-gray-500 line-clamp-1 mt-0.5">{service.description}</div>
          ) : null}
          <div className="text-sm font-bold text-gray-800 mt-1">
            {service.price > 0 ? `₹${service.price}` : 'Price on visit'}
          </div>
        </div>
        {renderQtyControl(service)}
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

      {loading && <div className="text-sm text-gray-500 animate-pulse">Loading...</div>}

      {/* Category grid */}
      <div>
        <label className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2 block">Categories</label>
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
          {categories.map((cat) => {
            const active = activeCategory?.id === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => { setActiveCategory(cat); setActiveBrandId(''); }}
                className={`flex flex-col items-center p-2.5 rounded-xl border transition-all ${active ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-200' : 'border-gray-200 bg-white hover:border-indigo-300'}`}
              >
                {cat.icon ? (
                  <img src={cat.icon} alt="" className="w-10 h-10 rounded-lg object-cover mb-1.5" />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-gray-100 mb-1.5 flex items-center justify-center text-xs font-bold text-gray-400">
                    {cat.title?.charAt(0)}
                  </div>
                )}
                <span className={`text-[11px] font-semibold text-center line-clamp-2 leading-tight ${active ? 'text-indigo-700' : 'text-gray-700'}`}>
                  {cat.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {activeCategory && (
        <div className="text-sm font-semibold text-gray-800 border-l-4 border-indigo-500 pl-3">
          {activeCategory.title}
        </div>
      )}

      {brands.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveBrandId('')}
            className={`px-3 py-1 rounded-full text-xs font-semibold border ${!activeBrandId ? 'bg-gray-900 text-white' : 'bg-white border-gray-200'}`}
          >
            All Brands
          </button>
          {brands.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setActiveBrandId(String(b.id))}
              className={`px-3 py-1 rounded-full text-xs font-semibold border flex items-center gap-1 ${String(activeBrandId) === String(b.id) ? 'bg-gray-900 text-white' : 'bg-white border-gray-200'}`}
            >
              {b.icon ? <img src={b.icon} alt="" className="w-4 h-4 rounded-full" /> : null}
              {b.title}
            </button>
          ))}
        </div>
      )}

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search services..."
        className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-indigo-400"
      />

      <div className="space-y-4 max-h-[480px] overflow-y-auto pr-1">
        {subCategories.map((sub) => {
          const subServices = groupedServices[String(sub.id)] || [];
          if (!subServices.length) return null;
          return (
            <div key={sub.id}>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2 sticky top-0 bg-white py-1">
                {sub.title}
              </h3>
              <div className="space-y-2">
                {subServices.map(renderServiceRow)}
              </div>
            </div>
          );
        })}

        {(groupedServices.other || []).length > 0 && (
          <div>
            <h3 className="text-xs font-bold uppercase text-gray-500 mb-2">Other</h3>
            <div className="space-y-2">{groupedServices.other.map(renderServiceRow)}</div>
          </div>
        )}

        {!loading && filteredServices.length === 0 && (
          <div className="text-sm text-gray-500 text-center py-8 border border-dashed rounded-xl">
            Is category me koi service nahi mili.
          </div>
        )}
      </div>

      {showCartSummary && cartItems.length > 0 && (
        <div className="rounded-xl border border-green-200 bg-green-50 p-3 space-y-2">
          <div className="text-xs font-bold uppercase text-green-800">Cart ({cartItems.length} item{cartItems.length > 1 ? 's' : ''})</div>
          {cartItems.map((item, idx) => (
            <div key={idx} className="flex justify-between text-sm text-green-900">
              <span className="truncate flex-1">{item.title} × {item.serviceCount || 1}</span>
              <span className="font-bold ml-2">₹{item.price || 0}</span>
            </div>
          ))}
        </div>
      )}

      {variantModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl w-full max-w-lg p-5 shadow-xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="font-bold text-gray-900">Select Variants</h3>
                <p className="text-xs text-gray-500">{variantModal.service.title}</p>
              </div>
              <button type="button" onClick={() => setVariantModal(null)} className="p-2 rounded-full hover:bg-gray-100">
                <FiX />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {variantModal.variants.map((variant, idx) => {
                const vid = variant._id || variant.id || variant.title;
                const isSelected = selectedVariants.some(v => (v._id || v.id || v.title) === vid);
                return (
                  <button
                    key={vid}
                    type="button"
                    onClick={() => toggleVariant(variant)}
                    className={`p-3 rounded-xl border text-left transition-all ${isSelected ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-300' : 'border-gray-200 hover:border-indigo-300'}`}
                  >
                    {variant.iconUrl ? (
                      <img src={toAssetUrl(variant.iconUrl)} alt="" className="w-10 h-10 rounded-lg object-cover mb-1" />
                    ) : null}
                    <div className="text-xs font-semibold text-gray-900 line-clamp-2">{variant.title}</div>
                    {variant.extraPrice > 0 ? (
                      <div className="text-[10px] text-indigo-600 font-bold mt-0.5">+₹{variant.extraPrice}</div>
                    ) : null}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={handleConfirmVariants}
              className="mt-4 w-full py-3 rounded-xl bg-indigo-600 text-white font-bold text-sm"
            >
              Add to Cart
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

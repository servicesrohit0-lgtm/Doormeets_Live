import React, { useMemo, useState, useEffect } from "react";
import useAdminRole from '../../../hooks/useAdminRole';
import { useNavigate } from "react-router-dom";
import { FiGrid, FiPlus, FiTrash2, FiSave, FiEdit2, FiCheck } from "react-icons/fi";
import { toast } from "react-hot-toast";
import CardShell from "../components/CardShell";
import Modal from "../components/Modal";
import ToggleSwitch from "../components/ToggleSwitch"; // Import ToggleSwitch
import { ensureIds, saveCatalog, slugify, toAssetUrl } from "../utils";

import { homeContentService, serviceService, categoryService, publicCatalogService, zoneService } from "../../../../../services/catalogService";
import adminBannerService from "../../../../../services/adminBannerService";

const RedirectionSelector = ({
  targetCategoryId,
  slug,
  targetServiceId,
  onChange,
  label = "Redirection Target",
  categories = [],
  allServices = []
}) => {
  // Local state to manage the UI selections
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedSlug, setSelectedSlug] = useState("");

  // Sync props to state
  useEffect(() => {
    setSelectedSlug(slug || "");

    // Find service by slug or targetServiceId
    const serviceFromSlug = (allServices?.length)
      ? allServices.find(s => (slug && s.slug === slug) || (targetServiceId && String(s.id || s._id) === String(targetServiceId)))
      : null;

    if (serviceFromSlug?.categoryId) {
      const catId = serviceFromSlug.categoryId?._id || serviceFromSlug.categoryId?.id || serviceFromSlug.categoryId;
      setSelectedCategory(typeof catId === 'object' ? String(catId) : String(catId || ""));
      if (!slug && serviceFromSlug.slug) {
        setSelectedSlug(serviceFromSlug.slug);
      }
    } else if (targetCategoryId) {
      const catId = targetCategoryId?._id || targetCategoryId?.id || targetCategoryId;
      setSelectedCategory(typeof catId === 'object' ? String(catId || "") : String(catId || ""));
    } else if (!slug && !targetServiceId) {
      setSelectedCategory("");
    }
  }, [slug, targetCategoryId, targetServiceId, allServices]);

  const handleCategoryChange = (e) => {
    const catId = e.target.value;
    setSelectedCategory(catId);
    setSelectedSlug(""); // Reset service when category changes

    // Notify parent: Only Category selected
    onChange({ targetCategoryId: catId || null, slug: null, targetServiceId: null });
  };

  const handleServiceChange = (e) => {
    const svcSlug = e.target.value;
    setSelectedSlug(svcSlug);

    if (!svcSlug) {
      // User selected "-- Entire Category --"
      onChange({
        targetCategoryId: selectedCategory || null,
        slug: null,
        targetServiceId: null
      });
      return;
    }

    // Notify parent: Service selected (Category implied)
    const svc = allServices.find(s => s.slug === svcSlug || String(s.id || s._id) === String(svcSlug));
    onChange({
      targetCategoryId: selectedCategory || null,
      slug: (svc && svc.slug) ? svc.slug : svcSlug,
      targetServiceId: svc ? (svc.id || svc._id) : null
    });
  };

  const filteredServices = useMemo(() => {
    if (!selectedCategory) return [];
    const selCatStr = String(selectedCategory);
    return (allServices || []).filter(s => {
      const sCatId = s.categoryId?._id || s.categoryId?.id || s.categoryId;
      return sCatId && String(sCatId) === selCatStr;
    });
  }, [selectedCategory, allServices]);

  return (
    <div className="bg-gray-50 p-4 rounded-xl border border-gray-200">
      <label className="block text-sm font-bold text-gray-700 mb-3">{label}</label>

      <div className="space-y-4">
        {/* Step 1: Category Selection */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">
            1. Select Category
          </label>
          <select
            value={selectedCategory}
            onChange={handleCategoryChange}
            className="w-full px-3 py-2.5 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all text-sm"
          >
            <option value="">-- Choose Category --</option>
            {(categories || []).map((c) => (
              <option key={c.id || c._id} value={c.id || c._id}>
                {c.title || c.name || c.categoryName || "Untitled Category"}
              </option>
            ))}
          </select>
        </div>

        {/* Step 2: Service Selection */}
        <div>
          <label className="block text-xs font-semibold text-gray-500 mb-1 uppercase tracking-wide">
            2. Select Service (Optional)
          </label>
          <select
            value={selectedSlug}
            onChange={handleServiceChange}
            disabled={!selectedCategory}
            className={`w-full px-3 py-2.5 border border-gray-300 rounded-lg bg-white transition-all text-sm ${!selectedCategory ? 'bg-gray-100 text-gray-400 cursor-not-allowed' : 'focus:ring-2 focus:ring-blue-500 focus:border-blue-500'
              }`}
          >
            <option value="">-- Entire Category (No specific service) --</option>
            {filteredServices.map((s) => (
              <option key={s.id || s._id} value={s.slug || s.id || s._id}>
                {s.title || "Untitled Service"}
              </option>
            ))}
            {selectedCategory && filteredServices.length === 0 && (
              <option value="" disabled>No services found in this category</option>
            )}
          </select>
          {selectedSlug ? (
            <p className="text-xs text-blue-600 mt-1 font-medium">
              * Will redirect to Service Details page
            </p>
          ) : selectedCategory ? (
            <p className="text-xs text-green-600 mt-1 font-medium">
              * Will redirect to Category page
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
};

/**
 * Per-item zone targeting — identical pattern to the Banners' "All Zones (Global Banner)"
 * checkbox + zone-checkbox grid, reused here for Curated/Noteworthy/Most Booked/Category
 * Sections so all four behave exactly like banners: one shared list, each item independently
 * scoped to specific zones or left global (zoneIds empty = shown everywhere).
 */
const ZoneTargetSelector = ({ allZones, zoneIds, onChange, zonesList = [], label = "All Zones (Global)" }) => (
  <div>
    <label className="flex items-center gap-2 mb-2 cursor-pointer">
      <input
        type="checkbox"
        checked={!!allZones}
        onChange={(e) => onChange({ allZones: e.target.checked, zoneIds: e.target.checked ? [] : (zoneIds || []) })}
        className="w-4 h-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
      />
      <span className="text-sm font-bold text-gray-800">{label}</span>
    </label>
    {!allZones && (
      <div className="flex flex-wrap gap-2 border border-gray-200 rounded-xl p-3 bg-gray-50">
        {zonesList.length === 0 && (
          <span className="text-xs text-gray-500">No zones configured yet.</span>
        )}
        {zonesList.map((z) => {
          const zId = z._id || z.id;
          const isChecked = (zoneIds || []).includes(zId);
          return (
            <label key={zId} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer text-xs font-semibold transition-colors ${isChecked ? 'bg-primary-50 border-primary-400 text-primary-700' : 'bg-white border-gray-200 text-gray-600'}`}>
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => {
                  const current = zoneIds || [];
                  const updated = isChecked ? current.filter((id) => id !== zId) : [...current, zId];
                  onChange({ allZones, zoneIds: updated });
                }}
                className="w-3.5 h-3.5 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
              />
              {z.name}
            </label>
          );
        })}
      </div>
    )}
  </div>
);

/** Compact "🌐 Global" / "📍 Zone, Zone" badge for a list row — same read as the Banners table's
 * "Target Zone(s)" column, condensed to one inline chip so it drops into the existing row layouts
 * without a new table column in each of the four sections. */
const ZoneBadge = ({ zoneIds, zonesList = [] }) => {
  if (!zoneIds || zoneIds.length === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
        🌐 Global
      </span>
    );
  }
  const names = zoneIds.map((id) => zonesList.find((z) => String(z._id || z.id) === String(id))?.name || 'Zone');
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200" title={names.join(', ')}>
      📍 {names.join(', ')}
    </span>
  );
};

// Tab-row zone filter — every zone shown up front as a clickable pill instead of buried inside a
// dropdown, so an admin sees all zones at a glance and one click filters to just that zone's
// items. Shared by the Home Banners and Home Categories sections below (both scope items by the
// same zoneIds convention: empty/absent = global).
const ZoneFilterTabs = ({ value, onChange, zonesList = [], allCount, globalCount, zoneCounts = {}, allLabel = "All", globalLabel = "Global" }) => (
  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mb-1">
    <button
      type="button"
      onClick={() => onChange("all")}
      className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all border ${
        value === "all" ? "bg-blue-600 text-white border-blue-600 shadow-sm" : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
      }`}
    >
      🌐 {allLabel} ({allCount})
    </button>
    <button
      type="button"
      onClick={() => onChange("global")}
      className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all border ${
        value === "global" ? "bg-emerald-600 text-white border-emerald-600 shadow-sm" : "bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50"
      }`}
    >
      ✨ {globalLabel} ({globalCount})
    </button>
    {zonesList.map((z) => {
      const zId = String(z._id || z.id);
      const isActive = value === zId;
      return (
        <button
          key={zId}
          type="button"
          onClick={() => onChange(zId)}
          className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all border ${
            isActive ? "bg-purple-600 text-white border-purple-600 shadow-sm" : "bg-white text-purple-700 border-purple-200 hover:bg-purple-50"
          }`}
        >
          📍 {z.name} ({zoneCounts[zId] || 0})
        </button>
      );
    })}
  </div>
);

// Shared zone-filter math for every "list of items, each with its own zoneIds" section on this
// page (Home Banners, Home Categories, Thoughtful Curations, New & Noteworthy, Most Booked,
// Category Sections) — one filter predicate and two counters instead of six near-duplicate copies.
const filterListByZone = (list, filterValue) => {
  if (filterValue === "all") return list;
  if (filterValue === "global") return list.filter((item) => !item.zoneIds || item.zoneIds.length === 0);
  return list.filter((item) => {
    if (!item.zoneIds || item.zoneIds.length === 0) return true;
    return item.zoneIds.some((zid) => String(zid) === String(filterValue));
  });
};

const countGlobalItems = (list) => list.filter((item) => !item.zoneIds || item.zoneIds.length === 0).length;

const countItemsPerZone = (list, zonesList) => {
  const counts = {};
  zonesList.forEach((z) => {
    const zId = String(z._id || z.id);
    counts[zId] = list.filter((item) => (!item.zoneIds || item.zoneIds.length === 0) || (item.zoneIds || []).map(String).includes(zId)).length;
  });
  return counts;
};

// Inline editable section title component for Home page sections
const EditableSectionTitle = ({
  titleKey,
  subtitleKey = null,
  defaultTitle,
  titleClassName = "text-lg font-bold text-gray-900",
  sectionHeaders = {},
  onSave,
  isSyncing
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [tempTitle, setTempTitle] = useState("");
  const [tempSubtitle, setTempSubtitle] = useState("");

  const handleStartEditing = () => {
    setTempTitle(sectionHeaders?.[titleKey] || "");
    if (subtitleKey) {
      setTempSubtitle(sectionHeaders?.[subtitleKey] || "");
    }
    setIsEditing(true);
  };

  const handleCancel = () => {
    setIsEditing(false);
  };

  const handleSave = async () => {
    await onSave({
      [titleKey]: tempTitle.trim(),
      ...(subtitleKey ? { [subtitleKey]: tempSubtitle.trim() } : {})
    });
    setIsEditing(false);
  };

  const currentTitle = sectionHeaders?.[titleKey] || defaultTitle;
  const currentSubtitle = subtitleKey ? sectionHeaders?.[subtitleKey] : null;

  if (isEditing) {
    return (
      <div className="flex flex-col sm:flex-row sm:items-center gap-2 py-1 max-w-xl">
        <div className="flex-1 space-y-1">
          <input
            type="text"
            value={tempTitle}
            onChange={(e) => setTempTitle(e.target.value)}
            placeholder={`Title (default: ${defaultTitle})`}
            className="w-full px-3 py-1.5 text-sm md:text-base font-bold border-2 border-blue-500 rounded-lg text-gray-900 focus:outline-none shadow-sm"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter" && !subtitleKey) handleSave();
              if (e.key === "Escape") handleCancel();
            }}
          />
          {subtitleKey && (
            <input
              type="text"
              value={tempSubtitle}
              onChange={(e) => setTempSubtitle(e.target.value)}
              placeholder="Subtitle (optional)"
              className="w-full px-3 py-1 text-xs text-gray-600 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSave();
                if (e.key === "Escape") handleCancel();
              }}
            />
          )}
        </div>
        <div className="flex items-center gap-1.5 self-start sm:self-center">
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleSave}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow flex items-center gap-1 transition-all"
            title="Save title"
          >
            <FiCheck className="w-3.5 h-3.5" />
            <span>{isSyncing ? "Saving..." : "Save"}</span>
          </button>
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleCancel}
            className="px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-medium rounded-lg transition-all"
            title="Cancel"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-2 group">
        <div className={titleClassName}>
          {currentTitle}
        </div>
        <button
          type="button"
          onClick={handleStartEditing}
          className="p-1.5 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
          title="Edit section title"
        >
          <FiEdit2 className="w-3.5 h-3.5" />
        </button>
      </div>
      {currentSubtitle && (
        <p className="text-xs text-gray-500 mt-0.5">{currentSubtitle}</p>
      )}
    </div>
  );
};

const HomePage = ({ catalog, setCatalog, selectedCity, selectedZone }) => {
  // Roles & Permissions: a role without any right to change this page sees it read-only
  const { can: canDo } = useAdminRole();
  const mayChange = canDo('home_main', 'create') || canDo('home_main', 'edit') || canDo('home_main', 'delete');

  const navigate = useNavigate();
  // `selectedZone` comes from the shared zone picker in UserCategories/index.jsx (same prop
  // every sibling page — CategoriesPage, ServicesPage, etc. — already consumes). This page used
  // to shadow it with its own dead local state that nothing ever set, so home content (banners,
  // bottomSection, promos, ...) always read/wrote the global document no matter which zone was
  // selected in the toolbar above it.
  const [zonesList, setZonesList] = useState([]);

  useEffect(() => {
    const fetchZones = async () => {
      try {
        const res = await zoneService.getAll();
        if (res.success) {
          setZonesList(res.zones || res.data || []);
        }
      } catch (err) {
        console.error('Failed to fetch zones:', err);
      }
    };
    fetchZones();
  }, []);

  const [isBannerModalOpen, setIsBannerModalOpen] = useState(false);
  const [bannerForm, setBannerForm] = useState({ imageUrl: "", text: "", targetCategoryId: "", slug: "", targetServiceId: "", scrollToSection: "", allZones: true, zoneIds: [] });
  const [editingBannerId, setEditingBannerId] = useState(null);
  const [bannerZoneFilter, setBannerZoneFilter] = useState(() => selectedZone || "all");

  useEffect(() => {
    if (selectedZone) {
      setBannerZoneFilter(selectedZone);
    }
  }, [selectedZone]);

  const [isPromoModalOpen, setIsPromoModalOpen] = useState(false);
  const [promoForm, setPromoForm] = useState({ title: "", subtitle: "", buttonText: "Explore", gradientClass: "from-blue-600 to-blue-800", imageUrl: "", targetCategoryId: "", slug: "", targetServiceId: "", scrollToSection: "" });
  const [editingPromoId, setEditingPromoId] = useState(null);

  const [isCuratedModalOpen, setIsCuratedModalOpen] = useState(false);
  const [curatedForm, setCuratedForm] = useState({ title: "", gifUrl: "", youtubeUrl: "", allZones: true, zoneIds: [] });
  const [editingCuratedId, setEditingCuratedId] = useState(null);

  const [isNoteworthyModalOpen, setIsNoteworthyModalOpen] = useState(false);
  const [noteworthyForm, setNoteworthyForm] = useState({ title: "", imageUrl: "", targetCategoryId: "", slug: "", targetServiceId: "", allZones: true, zoneIds: [] });
  const [editingNoteworthyId, setEditingNoteworthyId] = useState(null);

  const [isBookedModalOpen, setIsBookedModalOpen] = useState(false);
  const [bookedForm, setBookedForm] = useState({ title: "", rating: "", reviews: "", price: "", originalPrice: "", discount: "", imageUrl: "", targetCategoryId: "", slug: "", targetServiceId: "", allZones: true, zoneIds: [] });
  const [editingBookedId, setEditingBookedId] = useState(null);

  const [isCategorySectionModalOpen, setIsCategorySectionModalOpen] = useState(false);
  const [categorySectionForm, setCategorySectionForm] = useState({ title: "", seeAllTargetCategoryId: "", seeAllSlug: "", seeAllTargetServiceId: "", cards: [], allZones: true, zoneIds: [] });
  const [editingCategorySectionId, setEditingCategorySectionId] = useState(null);

  const [isCardModalOpen, setIsCardModalOpen] = useState(false);
  const [cardForm, setCardForm] = useState({
    title: "",
    imageUrl: "",
    rating: "",
    reviews: "",
    price: "",
    originalPrice: "",
    discount: "",
    targetCategoryId: "",
    slug: "",
    targetServiceId: ""
  });
  const [editingCardId, setEditingCardId] = useState(null);

  const renderArrangementControls = (sectionKey) => {
    const defaultOrder = [
      'banners',
      'promos',
      'trustItems',
      'categories',
      'popularServices',
      'upcomingCategories',
      'orderAgain',
      'featuredSections',
      'curated',
      'noteworthy',
      'booked',
      'ctaBanner',
      'categorySections',
      'bottomSection'
    ];
    const currentOrder = home?.sectionOrder && home.sectionOrder.length > 0 ? home.sectionOrder : defaultOrder;
    const idx = currentOrder.indexOf(sectionKey);
    if (idx === -1) return null;

    return (
      <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-2 py-1 shrink-0 shadow-sm">
        <span className="text-[11px] font-bold text-gray-500 whitespace-nowrap">
          Order: {idx + 1}/{currentOrder.length}
        </span>
        <div className="flex items-center gap-0.5 border-l border-gray-200 pl-1.5">
          <button
            type="button"
            disabled={idx === 0}
            onClick={() => {
              const newOrder = [...currentOrder];
              const temp = newOrder[idx];
              newOrder[idx] = newOrder[idx - 1];
              newOrder[idx - 1] = temp;
              patchHome({ sectionOrder: newOrder });
            }}
            className={`p-1 rounded-md transition-all ${
              idx === 0
                ? 'text-gray-300 cursor-not-allowed bg-gray-100/50'
                : 'text-gray-600 hover:bg-gray-200 active:scale-95'
            }`}
            title="Move Up"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
            </svg>
          </button>
          <button
            type="button"
            disabled={idx === currentOrder.length - 1}
            onClick={() => {
              const newOrder = [...currentOrder];
              const temp = newOrder[idx];
              newOrder[idx] = newOrder[idx + 1];
              newOrder[idx + 1] = temp;
              patchHome({ sectionOrder: newOrder });
            }}
            className={`p-1 rounded-md transition-all ${
              idx === currentOrder.length - 1
                ? 'text-gray-300 cursor-not-allowed bg-gray-100/50'
                : 'text-gray-600 hover:bg-gray-200 active:scale-95'
            }`}
            title="Move Down"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
            </svg>
          </button>
        </div>
      </div>
    );
  };

  // Uploading state for all modals
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  // Trust Section
  const [isTrustModalOpen, setIsTrustModalOpen] = useState(false);
  const [howItWorksForm, setHowItWorksForm] = useState({ title: '', steps: [] });

  const [trustForm, setTrustForm] = useState({ icon: '✓', title: '', description: '', color: '#2874F0' });
  const [editingTrustId, setEditingTrustId] = useState(null);

  // CTA Banner
  const [ctaBannerForm, setCtaBannerForm] = useState({ title: '', subtitle: '', buttonText: 'Book Now', imageUrl: '', targetCategoryId: '', slug: '' });

  // Bottom Section
  const [bottomSectionForm, setBottomSectionForm] = useState({ title: '', subtitle: '', description: '', isVisible: true });

  // Section Headers
  const [sectionHeaders, setSectionHeaders] = useState({ promoTitle: '', promoSubtitle: '', curatedTitle: '', curatedSubtitle: '', noteworthyTitle: '', bookedTitle: '', sectionsTitle: '', trustTitle: '' });

  // Home Categories Pagination States
  const [categoriesPage, setCategoriesPage] = useState(1);
  const [categoriesPerPage, setCategoriesPerPage] = useState(10);
  // Same tab-row zone filter as Home Banners below — see ZoneFilterTabs. Independent of the
  // page-wide selectedZone toolbar picker so an admin can browse every zone's categories from
  // this one table without switching the whole page's context back and forth.
  const [categoryZoneFilter, setCategoryZoneFilter] = useState("all");

  const categories = useMemo(() => {
    const list = ensureIds(catalog).categories || [];
    return [...list].sort((a, b) => {
      const ao = Number.isFinite(a.homeOrder) ? a.homeOrder : 0;
      const bo = Number.isFinite(b.homeOrder) ? b.homeOrder : 0;
      return ao - bo;
    });
  }, [catalog]);

  const globalCategoriesCount = useMemo(() => {
    return categories.filter(c => !c.zoneIds || c.zoneIds.length === 0).length;
  }, [categories]);

  const categoryZoneCounts = useMemo(() => {
    const counts = {};
    zonesList.forEach((z) => {
      const zId = String(z._id || z.id);
      counts[zId] = categories.filter(c => (!c.zoneIds || c.zoneIds.length === 0) || (c.zoneIds || []).map(String).includes(zId)).length;
    });
    return counts;
  }, [categories, zonesList]);

  const displayedCategories = useMemo(() => {
    if (categoryZoneFilter === "all") return categories;
    if (categoryZoneFilter === "global") {
      return categories.filter(c => !c.zoneIds || c.zoneIds.length === 0);
    }
    return categories.filter(c => {
      if (!c.zoneIds || c.zoneIds.length === 0) return true;
      return c.zoneIds.some(zid => String(zid) === String(categoryZoneFilter));
    });
  }, [categories, categoryZoneFilter]);

  const paginatedCategories = useMemo(() => {
    const start = (categoriesPage - 1) * categoriesPerPage;
    return displayedCategories.slice(start, start + categoriesPerPage);
  }, [displayedCategories, categoriesPage, categoriesPerPage]);

  const categoriesTotalPages = Math.ceil(displayedCategories.length / categoriesPerPage);

  // Reset page when the filtered category count or categoriesPerPage changes
  useEffect(() => {
    setCategoriesPage(1);
  }, [displayedCategories.length, categoriesPerPage]);

  const home = ensureIds(catalog).home;

  const allBannersList = useMemo(() => home?.banners || [], [home?.banners]);

  const globalBannersCount = useMemo(() => {
    return allBannersList.filter(b => !b.zoneIds || b.zoneIds.length === 0).length;
  }, [allBannersList]);

  const zoneSpecificBannersCount = useMemo(() => {
    return allBannersList.filter(b => b.zoneIds && b.zoneIds.length > 0).length;
  }, [allBannersList]);

  const bannerZoneCounts = useMemo(() => {
    const counts = {};
    zonesList.forEach((z) => {
      const zId = String(z._id || z.id);
      counts[zId] = allBannersList.filter(b => (!b.zoneIds || b.zoneIds.length === 0) || (b.zoneIds || []).map(String).includes(zId)).length;
    });
    return counts;
  }, [allBannersList, zonesList]);

  const displayedBanners = useMemo(() => {
    if (bannerZoneFilter === "all") return allBannersList;
    if (bannerZoneFilter === "global") {
      return allBannersList.filter(b => !b.zoneIds || b.zoneIds.length === 0);
    }
    return allBannersList.filter(b => {
      if (!b.zoneIds || b.zoneIds.length === 0) return true;
      return b.zoneIds.some(zid => String(zid) === String(bannerZoneFilter));
    });
  }, [allBannersList, bannerZoneFilter]);

  // Same zone-tab filter as Home Banners/Home Categories above, for the remaining four
  // zone-scoped sections — each item already carries its own zoneIds (empty/absent = global),
  // just like a banner does, so filterListByZone/countGlobalItems/countItemsPerZone apply as-is.
  const [curatedZoneFilter, setCuratedZoneFilter] = useState("all");
  const [noteworthyZoneFilter, setNoteworthyZoneFilter] = useState("all");
  const [bookedZoneFilter, setBookedZoneFilter] = useState("all");
  const [categorySectionZoneFilter, setCategorySectionZoneFilter] = useState("all");

  const curatedList = useMemo(() => home?.curatedServices || [], [home?.curatedServices]);
  const globalCuratedCount = useMemo(() => countGlobalItems(curatedList), [curatedList]);
  const curatedZoneCounts = useMemo(() => countItemsPerZone(curatedList, zonesList), [curatedList, zonesList]);
  const displayedCurated = useMemo(() => filterListByZone(curatedList, curatedZoneFilter), [curatedList, curatedZoneFilter]);

  const noteworthyList = useMemo(() => home?.newAndNoteworthy || [], [home?.newAndNoteworthy]);
  const globalNoteworthyCount = useMemo(() => countGlobalItems(noteworthyList), [noteworthyList]);
  const noteworthyZoneCounts = useMemo(() => countItemsPerZone(noteworthyList, zonesList), [noteworthyList, zonesList]);
  const displayedNoteworthy = useMemo(() => filterListByZone(noteworthyList, noteworthyZoneFilter), [noteworthyList, noteworthyZoneFilter]);

  const bookedList = useMemo(() => home?.mostBooked || [], [home?.mostBooked]);
  const globalBookedCount = useMemo(() => countGlobalItems(bookedList), [bookedList]);
  const bookedZoneCounts = useMemo(() => countItemsPerZone(bookedList, zonesList), [bookedList, zonesList]);
  const displayedBooked = useMemo(() => filterListByZone(bookedList, bookedZoneFilter), [bookedList, bookedZoneFilter]);

  const categorySectionList = useMemo(() => home?.categorySections || [], [home?.categorySections]);
  const globalCategorySectionCount = useMemo(() => countGlobalItems(categorySectionList), [categorySectionList]);
  const categorySectionZoneCounts = useMemo(() => countItemsPerZone(categorySectionList, zonesList), [categorySectionList, zonesList]);
  const displayedCategorySections = useMemo(() => filterListByZone(categorySectionList, categorySectionZoneFilter), [categorySectionList, categorySectionZoneFilter]);

  // Fetch home content and categories from API on mount or city change
  useEffect(() => {
    const fetchHomeData = async () => {
      try {
        const params = {};
        if (selectedCity) params.cityId = selectedCity;
        if (selectedZone) params.zoneId = selectedZone;

        // Categories are fetched WITHOUT the zoneId filter (city only) — same as banners just
        // below, which have never been scoped by the page-wide zone toolbar. The Home Categories
        // table filters by zone locally via its own tab row (categoryZoneFilter), so it needs
        // every zone's categories in hand at once, each carrying its own zoneIds, rather than only
        // whichever single zone the toolbar above happens to be set to.
        const catParams = { ...params };
        delete catParams.zoneId;

        const [homeRes, catRes, bannerRes] = await Promise.all([
          homeContentService.get(params),
          categoryService.getAll(catParams),
          adminBannerService.getBanners().catch(() => ({ success: false, data: [] }))
        ]);

        let next = ensureIds(catalog);

        if (homeRes.success && homeRes.homeContent) {
          const hc = homeRes.homeContent;

          // Helper function to add IDs to items if they don't have them and convert ObjectIds to strings
          const addIds = (items) => {
            return items.map((item, idx) => ({
              ...item,
              id: item.id || (item._id ? item._id.toString() : `item-${Date.now()}-${idx}`),
              targetCategoryId: item.targetCategoryId ? (typeof item.targetCategoryId === 'object' ? item.targetCategoryId.toString() : item.targetCategoryId) : item.targetCategoryId,
              targetServiceId: item.targetServiceId ? (typeof item.targetServiceId === 'object' ? item.targetServiceId.toString() : item.targetServiceId) : item.targetServiceId,
              seeAllTargetCategoryId: item.seeAllTargetCategoryId ? (typeof item.seeAllTargetCategoryId === 'object' ? item.seeAllTargetCategoryId.toString() : item.seeAllTargetCategoryId) : item.seeAllTargetCategoryId,
              seeAllTargetServiceId: item.seeAllTargetServiceId ? (typeof item.seeAllTargetServiceId === 'object' ? item.seeAllTargetServiceId.toString() : item.seeAllTargetServiceId) : item.seeAllTargetServiceId,
              // For category sections cards
              cards: item.cards ? item.cards.map((card, cIdx) => ({
                ...card,
                id: card.id || (card._id ? card._id.toString() : `hcard-${Date.now()}-${idx}-${cIdx}`),
                targetCategoryId: card.targetCategoryId ? (typeof card.targetCategoryId === 'object' ? card.targetCategoryId.toString() : card.targetCategoryId) : card.targetCategoryId,
                targetServiceId: card.targetServiceId ? (typeof card.targetServiceId === 'object' ? card.targetServiceId.toString() : card.targetServiceId) : card.targetServiceId,
              })) : item.cards
            }));
          };

          next.home = {
            banners: bannerRes.success && bannerRes.data ? bannerRes.data.map(b => ({
              id: b._id || b.id,
              imageUrl: b.imageUrl,
              text: (b.title && b.title.trim().toLowerCase() !== 'offer banner') ? b.title : '',
              link: b.link || '',
              targetCategoryId: b.targetCategoryId || b.categoryId || null,
              slug: b.slug || null,
              priority: b.priority || 0,
              isActive: b.isActive !== false,
              zoneIds: (b.zoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)))
            })) : [],
            promoCarousel: addIds(hc.promos || []), // API returns 'promos', component expects 'promoCarousel'
            curatedServices: addIds(hc.curated || []), // API returns 'curated', component expects 'curatedServices'
            newAndNoteworthy: addIds(hc.noteworthy || []), // API returns 'noteworthy', component expects 'newAndNoteworthy'
            mostBooked: addIds(hc.booked || []), // API returns 'booked', component expects 'mostBooked'
            categorySections: addIds(hc.categorySections || []),
            popularServices: (hc.popularServices || []).map(p => typeof p === 'object' ? (p.id || p._id) : p),
            isPopularServicesVisible: hc.isPopularServicesVisible ?? true,
            isBannersVisible: hc.isBannersVisible ?? true,
            isPromosVisible: hc.isPromosVisible ?? true,
            isCuratedVisible: hc.isCuratedVisible ?? true,
            isNoteworthyVisible: hc.isNoteworthyVisible ?? true,
            isBookedVisible: hc.isBookedVisible ?? true,
            isCategorySectionsVisible: hc.isCategorySectionsVisible ?? true,
            isHowItWorksVisible: hc.isHowItWorksVisible ?? true,
            isCategoriesVisible: hc.isCategoriesVisible ?? true,
            trustItems: addIds(hc.trustItems || []),
            ctaBanner: hc.ctaBanner || {},
            bottomSection: hc.bottomSection || { title: '', subtitle: '', description: '', isVisible: true },
            sectionHeaders: hc.sectionHeaders || {},
            sectionOrder: hc.sectionOrder || []
          };

          // Seed local form states from fetched data
          if (hc.ctaBanner) {
            setCtaBannerForm(prev => ({ ...prev, ...hc.ctaBanner }));
          }
          if (hc.bottomSection) {
            setBottomSectionForm(prev => ({ ...prev, ...hc.bottomSection }));
          }
          if (hc.sectionHeaders) {
            setSectionHeaders(prev => ({ ...prev, ...hc.sectionHeaders }));
          }
        }

        if (catRes.success && catRes.categories) {
          next.categories = catRes.categories.map(cat => ({
            id: cat.id,
            title: cat.title,
            slug: cat.slug,
            homeIconUrl: cat.homeIconUrl || "",
            homeBadge: cat.homeBadge || "",
            hasSaleBadge: cat.hasSaleBadge || false,
            hasBrands: cat.hasBrands ?? true,
            showOnHome: cat.showOnHome !== false,
            categoryType: cat.categoryType || "service",
            vendorId: cat.vendorId || null,
            status: cat.status || "active",
            interestedCount: cat.interestedCount || 0,
            homeOrder: cat.homeOrder !== undefined ? cat.homeOrder : 0,
            zoneIds: (cat.zoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)))
          }));
        }

        setCatalog(next);
        saveCatalog(next);
      } catch (error) {
        console.error("Error fetching home content or categories:", error);
        toast.error("Failed to load home page data");
      }
    };
    fetchHomeData();
  }, [selectedCity, selectedZone]); // Re-fetch on city or zone change

  const handleStatusChange = async (categoryId, newStatus) => {
    try {
      const category = categories.find(c => c.id === categoryId);
      if (!category) return;

      const response = await categoryService.update(categoryId, {
        status: newStatus,
        updateCityIds: category.cityIds || (selectedCity ? [selectedCity] : [])
      });

      if (response.success) {
        // Update local state
        const next = ensureIds(catalog);
        next.categories = next.categories.map(c => 
          c.id === categoryId ? { ...c, status: newStatus } : c
        );
        setCatalog(next);
        saveCatalog(next);
        publicCatalogService.invalidateCache();
        toast.success(`Status updated to ${newStatus === 'active' ? 'Active' : newStatus === 'coming_soon' ? 'Coming Soon' : 'Deactive'}`);
      } else {
        throw new Error(response.message || 'Failed to update status');
      }
    } catch (error) {
      console.error('Update status error:', error);
      toast.error(error.message || 'Failed to update status');
    }
  };

  const handleShowOnHomeToggle = async (categoryId, currentValue) => {
    const newValue = !currentValue;
    // Optimistic update
    const next = ensureIds(catalog);
    next.categories = next.categories.map(c =>
      c.id === categoryId ? { ...c, showOnHome: newValue } : c
    );
    setCatalog(next);
    saveCatalog(next);

    try {
      const response = await categoryService.update(categoryId, { showOnHome: newValue });
      if (response.success) {
        publicCatalogService.invalidateCache();
        toast.success(newValue ? 'Category shown on home' : 'Category hidden from home');
      } else {
        throw new Error(response.message || 'Failed to update');
      }
    } catch (error) {
      // Revert on failure
      const revert = ensureIds(catalog);
      revert.categories = revert.categories.map(c =>
        c.id === categoryId ? { ...c, showOnHome: currentValue } : c
      );
      setCatalog(revert);
      saveCatalog(revert);
      toast.error('Failed to update visibility');
    }
  };

  const patchHome = async (patch) => {
    const next = ensureIds(catalog);
    next.home = { ...(next.home || {}), ...patch };
    setCatalog(next);
    saveCatalog(next);

    try {
      const payload = { ...patch };

      if (patch.curatedServices !== undefined) {
        payload.curated = patch.curatedServices;
        delete payload.curatedServices;
      }
      if (patch.newAndNoteworthy !== undefined) {
        payload.noteworthy = patch.newAndNoteworthy;
        delete payload.newAndNoteworthy;
      }
      if (patch.mostBooked !== undefined) {
        payload.booked = patch.mostBooked;
        delete payload.mostBooked;
      }
      if (patch.promoCarousel !== undefined) {
        payload.promos = patch.promoCarousel;
        delete payload.promoCarousel;
      }

      if (selectedCity) payload.cityId = selectedCity;
      if (selectedZone) payload.zoneId = selectedZone;
      const res = await homeContentService.update(payload, { cityId: selectedCity, zoneId: selectedZone });
      if (res.success && res.homeContent) {
        const hc = res.homeContent;
        const addIds = (items) => (items || []).map((item, idx) => ({
          ...item,
          id: item.id || (item._id ? item._id.toString() : `item-${Date.now()}-${idx}`)
        }));

        const updatedHome = {
          ...next.home,
          ...(hc.curated ? { curatedServices: addIds(hc.curated) } : {}),
          ...(hc.noteworthy ? { newAndNoteworthy: addIds(hc.noteworthy) } : {}),
          ...(hc.booked ? { mostBooked: addIds(hc.booked) } : {}),
          ...(hc.promos ? { promoCarousel: addIds(hc.promos) } : {}),
          ...(hc.sectionHeaders ? { sectionHeaders: hc.sectionHeaders } : {}),
          ...(hc.categorySections ? {
            categorySections: (hc.categorySections || []).map((sec, sIdx) => ({
              ...sec,
              id: sec.id || (sec._id ? sec._id.toString() : `hsec-${Date.now()}-${sIdx}`),
              cards: (sec.cards || []).map((c, cIdx) => ({
                ...c,
                id: c.id || (c._id ? c._id.toString() : `hcard-${Date.now()}-${cIdx}`)
              }))
            }))
          } : {})
        };
        const updatedCatalog = { ...next, home: updatedHome };
        setCatalog(updatedCatalog);
        saveCatalog(updatedCatalog);
        if (hc.sectionHeaders) {
          setSectionHeaders(prev => ({ ...prev, ...hc.sectionHeaders }));
        }

        publicCatalogService.invalidateCache();
        toast.success("Saved successfully!");
      } else if (res.success) {
        publicCatalogService.invalidateCache();
        toast.success("Saved successfully!");
      } else {
        throw new Error(res.message || "Failed to save");
      }
    } catch (err) {
      console.error("Failed to update home content:", err);
      toast.error(err.message || "Failed to save changes");
    }
  };

  // ── Trust Section handlers ───────────────────────────────────────────────
  const resetTrustForm = () => {
    setEditingTrustId(null);
    setTrustForm({ icon: '✓', title: '', description: '', color: '#2874F0' });
    setIsTrustModalOpen(false);
  };

  const saveTrust = async () => {
    if (!trustForm.title.trim()) { toast.error('Title is required'); return; }
    try {
      const items = home?.trustItems || [];
      if (editingTrustId) {
        await patchHome({ trustItems: items.map(t => t.id === editingTrustId ? { ...t, ...trustForm } : t) });
      } else {
        await patchHome({ trustItems: [...items, { id: `htrust-${Date.now()}`, ...trustForm }] });
      }
      resetTrustForm();
    } catch (error) {}
  };

  // ── CTA Banner save ──────────────────────────────────────────────────────
  const saveCtaBanner = async () => {
    try {
      await patchHome({ ctaBanner: ctaBannerForm });
      toast.success('CTA Banner saved!');
    } catch (error) {}
  };

  // ── Section Headers save ─────────────────────────────────────────────────
  const saveSectionHeaders = async () => {
    try {
      await patchHome({ sectionHeaders });
      toast.success('Section headers saved!');
    } catch (error) {}
  };

  const handleUpdateSectionHeader = async (patch) => {
    try {
      const nextHeaders = { ...sectionHeaders, ...patch };
      setSectionHeaders(nextHeaders);
      await patchHome({ sectionHeaders: nextHeaders });
    } catch (error) {}
  };

  // ── Bottom Section save ──────────────────────────────────────────────────
  const saveBottomSection = async () => {
    try {
      await patchHome({ bottomSection: bottomSectionForm });
      toast.success('Bottom Section saved!');
    } catch (error) {}
  };

  const getCategoryTitle = (id) => {
    const found = categories.find((c) => String(c.id || c._id) === String(id));
    return found?.title || found?.name || found?.categoryName || "";
  };



  // Fetch services for redirection selector
  const [allServices, setAllServices] = useState([]);

  useEffect(() => {
    const fetchServices = async () => {
      try {
        const params = {};
        if (selectedCity) params.cityId = selectedCity;

        const response = await serviceService.getAll(params);
        if (response.success) {
          setAllServices(response.services || []);
        }
      } catch (error) {
        console.error("Failed to fetch services", error);
      }
    };
    fetchServices();
  }, [selectedCity]);

  const updateCategory = (id, patch) => {
    const next = ensureIds(catalog);
    next.categories = next.categories.map((c) => (c.id === id ? { ...c, ...patch } : c));
    setCatalog(next);
    saveCatalog(next);
  };

  const moveCategory = (id, dir) => {
    const next = ensureIds(catalog);
    const list = [...next.categories].sort((a, b) => (a.homeOrder || 0) - (b.homeOrder || 0));
    const idx = list.findIndex((c) => c.id === id);
    if (idx < 0) return;
    const targetIdx = dir === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const a = list[idx];
    const b = list[targetIdx];
    const aOrder = a.homeOrder || 0;
    const bOrder = b.homeOrder || 0;
    next.categories = next.categories.map((c) => {
      if (c.id === a.id) return { ...c, homeOrder: bOrder };
      if (c.id === b.id) return { ...c, homeOrder: aOrder };
      return c;
    });
    setCatalog(next);
    saveCatalog(next);
  };

  const removeCategory = async (id) => {
    if (!window.confirm("Delete this category? This will also delete its subcategories and services. Continue?")) return;

    try {
      const response = await categoryService.delete(id);
      if (response.success) {
        const next = { ...catalog, categories: catalog.categories.filter((c) => c.id !== id) };
        setCatalog(next);
        saveCatalog(next);
        publicCatalogService.invalidateCache();
        toast.success("Category deleted successfully");
      } else {
        throw new Error(response.message || 'Failed to delete category');
      }
    } catch (error) {
      console.error('Delete category error:', error);
      toast.error(error.message || 'Failed to delete category.');
    }
  };

  const syncHomeToBackend = async (homeData) => {
    setIsSyncing(true);
    try {
      const payload = {
        banners: homeData.banners,
        promos: homeData.promoCarousel,
        curated: homeData.curatedServices,
        noteworthy: homeData.newAndNoteworthy,
        booked: homeData.mostBooked,
        categorySections: homeData.categorySections,
        popularServices: homeData.popularServices || [],
        isPopularServicesVisible: homeData.isPopularServicesVisible !== false,
        isBannersVisible: homeData.isBannersVisible,
        isPromosVisible: homeData.isPromosVisible,
        isCuratedVisible: homeData.isCuratedVisible,
        isNoteworthyVisible: homeData.isNoteworthyVisible,
        isBookedVisible: homeData.isBookedVisible,
        isCategorySectionsVisible: homeData.isCategorySectionsVisible,
        isCategoriesVisible: homeData.isCategoriesVisible,
        trustItems: homeData.trustItems || [],
        ctaBanner: homeData.ctaBanner || {},
        bottomSection: homeData.bottomSection || {},
        sectionHeaders: homeData.sectionHeaders || {},
        sectionOrder: homeData.sectionOrder || []
      };
      await homeContentService.update(payload, { cityId: selectedCity, zoneId: selectedZone });
      publicCatalogService.invalidateCache();
      toast.success('Home page updated successfully!');
    } catch (error) {
      console.error('Failed to sync home content:', error);
      const msg = error.response?.data?.message || error.message || 'Failed to save changes to server';
      toast.error(msg);
      throw error; // Rethrow to allow callers to handle it
    } finally {
      setIsSyncing(false);
    }
  };

  const setHomeBanners = async (newBanners) => {
    const currentBanners = home?.banners || [];
    const deleted = currentBanners.find(cb => !newBanners.some(nb => nb.id === cb.id));
    if (deleted) {
      try {
        setIsSyncing(true);
        await adminBannerService.deleteBanner(deleted.id);
        toast.success('Banner deleted');
      } catch (err) {
        toast.error('Failed to delete banner');
        setIsSyncing(false);
        return;
      }
    }
    try {
      const response = await adminBannerService.getBanners();
      if (response.success) {
        const next = ensureIds(catalog);
        next.home.banners = response.data.map(b => ({
          id: b._id || b.id,
          imageUrl: b.imageUrl,
          text: b.title,
          link: b.link || '',
          targetCategoryId: b.targetCategoryId || b.categoryId || null,
          slug: b.slug || null,
          priority: b.priority || 0,
          isActive: b.isActive !== false,
          zoneIds: (b.zoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)))
        }));
        setCatalog(next);
        saveCatalog(next);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsSyncing(false);
    }
  };

  // Banner handlers
  const resetBannerForm = () => {
    setEditingBannerId(null);
    setBannerForm({
      imageUrl: "", text: "", targetCategoryId: "", slug: "", targetServiceId: "", scrollToSection: "",
      allZones: !selectedZone,
      zoneIds: selectedZone ? [selectedZone] : []
    });
    setIsBannerModalOpen(false);
  };

  const saveBanner = async () => {
    try {
      setIsSyncing(true);
      let response;
      let targetLink = bannerForm.link || '';
      if (bannerForm.slug) {
        targetLink = `/user/service/${bannerForm.slug}`;
      } else if (bannerForm.targetCategoryId) {
        const foundCat = categories.find(c => String(c.id || c._id) === String(bannerForm.targetCategoryId));
        if (foundCat) {
          targetLink = `/user/category/${foundCat.slug || foundCat.id}`;
        }
      }

      const payload = {
        title: bannerForm.text ? bannerForm.text.trim() : '',
        link: targetLink,
        targetCategoryId: bannerForm.targetCategoryId || null,
        slug: bannerForm.slug || null,
        priority: bannerForm.priority || 0,
        image: bannerForm.imageUrl,
        // Empty = global (shown in every zone), same "All Zones vs specific zones" convention
        // used for categories — see OfferBanner.zoneIds.
        zoneIds: bannerForm.allZones ? [] : (bannerForm.zoneIds || [])
      };

      if (editingBannerId) {
        response = await adminBannerService.updateBanner(editingBannerId, payload);
      } else {
        response = await adminBannerService.addBanner(payload);
      }

      if (response.success) {
        toast.success(editingBannerId ? 'Banner updated' : 'Banner added');
        resetBannerForm();
        const bannerRes = await adminBannerService.getBanners();
        if (bannerRes.success) {
          const next = ensureIds(catalog);
          next.home.banners = bannerRes.data.map(b => ({
            id: b._id || b.id,
            imageUrl: b.imageUrl,
            text: (b.title && b.title.trim().toLowerCase() !== 'offer banner') ? b.title : '',
            link: b.link || '',
            targetCategoryId: b.targetCategoryId || b.categoryId || null,
            slug: b.slug || null,
            priority: b.priority || 0,
            isActive: b.isActive !== false,
            zoneIds: (b.zoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)))
          }));
          setCatalog(next);
          saveCatalog(next);
        }
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to save banner');
    } finally {
      setIsSyncing(false);
    }
  };

  // Promo handlers
  const resetPromoForm = () => {
    setEditingPromoId(null);
    setPromoForm({ title: "", subtitle: "", buttonText: "Explore", gradientClass: "from-blue-600 to-blue-800", imageUrl: "", targetCategoryId: "", slug: "", targetServiceId: "", scrollToSection: "" });
    setIsPromoModalOpen(false);
  };

  const savePromo = async () => {
    try {
      const promos = home?.promoCarousel || [];
      if (editingPromoId) {
        await patchHome({ promoCarousel: promos.map((p) => (p.id === editingPromoId ? { ...p, ...promoForm } : p)) });
      } else {
        await patchHome({ promoCarousel: [...promos, { id: `hprm-${Date.now()}`, ...promoForm }] });
      }
      resetPromoForm();
    } catch (error) { }
  };

  // Curated handlers
  const resetCuratedForm = () => {
    setEditingCuratedId(null);
    setCuratedForm({ title: "", gifUrl: "", youtubeUrl: "", allZones: !selectedZone, zoneIds: selectedZone ? [selectedZone] : [] });
    setIsCuratedModalOpen(false);
  };

  const saveCurated = async () => {
    try {
      const curated = home?.curatedServices || [];
      if (editingCuratedId) {
        await patchHome({ curatedServices: curated.map((c) => (c.id === editingCuratedId ? { ...c, ...curatedForm } : c)) });
      } else {
        await patchHome({ curatedServices: [...curated, { id: `hcur-${Date.now()}`, ...curatedForm }] });
      }
      resetCuratedForm();
    } catch (error) { }
  };

  // Noteworthy handlers
  const resetNoteworthyForm = () => {
    setEditingNoteworthyId(null);
    setNoteworthyForm({ title: "", imageUrl: "", targetCategoryId: "", slug: "", targetServiceId: "", allZones: !selectedZone, zoneIds: selectedZone ? [selectedZone] : [] });
    setIsNoteworthyModalOpen(false);
  };

  const saveNoteworthy = async () => {
    try {
      const noteworthy = home?.newAndNoteworthy || [];
      if (editingNoteworthyId) {
        await patchHome({ newAndNoteworthy: noteworthy.map((n) => (n.id === editingNoteworthyId ? { ...n, ...noteworthyForm } : n)) });
      } else {
        await patchHome({ newAndNoteworthy: [...noteworthy, { id: `hnnw-${Date.now()}`, ...noteworthyForm }] });
      }
      resetNoteworthyForm();
    } catch (error) { }
  };

  // Most Booked handlers
  const resetBookedForm = () => {
    setEditingBookedId(null);
    setBookedForm({ title: "", rating: "", reviews: "", price: "", originalPrice: "", discount: "", imageUrl: "", targetCategoryId: "", slug: "", targetServiceId: "", allZones: !selectedZone, zoneIds: selectedZone ? [selectedZone] : [] });
    setIsBookedModalOpen(false);
  };

  const saveBooked = async () => {
    try {
      const booked = home?.mostBooked || [];
      if (editingBookedId) {
        await patchHome({ mostBooked: booked.map((b) => (b.id === editingBookedId ? { ...b, ...bookedForm } : b)) });
      } else {
        await patchHome({ mostBooked: [...booked, { id: `hmb-${Date.now()}`, ...bookedForm }] });
      }
      resetBookedForm();
    } catch (error) { }
  };

  // Category Section handlers
  const resetCategorySectionForm = () => {
    setEditingCategorySectionId(null);
    setCategorySectionForm({ title: "", seeAllTargetCategoryId: "", seeAllSlug: "", seeAllTargetServiceId: "", cards: [], allZones: !selectedZone, zoneIds: selectedZone ? [selectedZone] : [] });
    setIsCategorySectionModalOpen(false);
  };

  const saveCategorySection = async () => {
    try {
      const title = categorySectionForm.title.trim();
      if (!title) return alert("Section title required");

      const sectionData = {
        ...categorySectionForm,
        title,
        seeAllTargetCategoryId: categorySectionForm.seeAllTargetCategoryId || null,
        seeAllSlug: categorySectionForm.seeAllSlug || "",
        seeAllTargetServiceId: categorySectionForm.seeAllTargetServiceId || null
      };

      const sections = home?.categorySections || [];
      if (editingCategorySectionId) {
        await patchHome({
          categorySections: sections.map((s) =>
            s.id === editingCategorySectionId ? { ...s, ...sectionData } : s
          ),
        });
      } else {
        await patchHome({
          categorySections: [
            ...sections,
            { id: `hsec-${Date.now()}`, ...sectionData },
          ],
        });
      }
      resetCategorySectionForm();
    } catch (error) { }
  };

  // Card handlers for category sections
  const resetCardForm = () => {
    setEditingCardId(null);
    setCardForm({
      title: "",
      imageUrl: "",
      rating: "",
      reviews: "",
      price: "",
      originalPrice: "",
      discount: "",
      targetCategoryId: "",
      slug: "",
      targetServiceId: ""
    });
    setIsCardModalOpen(false);
  };

  const saveCard = () => {
    const title = cardForm.title.trim();
    if (!title) {
      toast.error("Card title is required");
      return;
    }

    const cardData = {
      ...cardForm,
      title,
      targetCategoryId: cardForm.targetCategoryId || null,
      slug: cardForm.slug || "",
      targetServiceId: cardForm.targetServiceId || null
    };

    const cards = categorySectionForm.cards || [];
    if (editingCardId) {
      setCategorySectionForm((prev) => ({
        ...prev,
        cards: (prev.cards || []).map((c) => (c.id === editingCardId ? { ...c, ...cardData } : c)),
      }));
    } else {
      setCategorySectionForm((prev) => ({
        ...prev,
        cards: [...(prev.cards || []), { id: `hcard-${Date.now()}`, ...cardData }],
      }));
    }
    resetCardForm();
  };

  const removeCardFromSection = (cardId) => {
    setCategorySectionForm((prev) => ({
      ...prev,
      cards: prev.cards.filter((c) => c.id !== cardId),
    }));
  };

  return (
    <fieldset disabled={!mayChange} className="contents">
    <div className="space-y-4">
      <CardShell icon={FiGrid}>
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between border-b border-gray-100 pb-3 gap-3">
            <div className="flex items-center gap-3">
              <div className="w-1.5 h-6 bg-gradient-to-b from-primary-500 to-primary-600 rounded-full"></div>
              <div>
                <span className="text-lg font-bold text-gray-900">Home Banners</span>
                <p className="text-xs text-gray-500 font-medium">Manage zone-wise and global marketing banners</p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-gray-100 text-gray-700">
                Total: {allBannersList.length}
              </span>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                🌐 Global: {globalBannersCount}
              </span>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 border border-purple-200">
                📍 Zone Specific: {zoneSpecificBannersCount}
              </span>
              {renderArrangementControls('banners')}
            </div>
          </div>

          <div className="flex flex-col gap-3 bg-gray-50 p-3 rounded-2xl border border-gray-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider whitespace-nowrap">
                Filter Banners By Zone:
              </label>
              <div className="flex items-center gap-3 self-end sm:self-auto">
                <ToggleSwitch
                  label="Show Banners"
                  checked={home?.isBannersVisible !== false}
                  onChange={() => patchHome({ isBannersVisible: !home?.isBannersVisible })}
                />
                <button
                  type="button"
                  onClick={() => {
                    setEditingBannerId(null);
                    const activeZoneToUse = (bannerZoneFilter !== 'all' && bannerZoneFilter !== 'global') ? bannerZoneFilter : (selectedZone || null);
                    const hasSpecificZone = !!activeZoneToUse;
                    setBannerForm({
                      imageUrl: "", text: "", targetCategoryId: "", slug: "", targetServiceId: "", scrollToSection: "",
                      allZones: !hasSpecificZone,
                      zoneIds: hasSpecificZone ? [activeZoneToUse] : []
                    });
                    setIsBannerModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-xl text-white transition-all flex items-center gap-2 text-sm font-semibold shadow-md hover:shadow-lg relative z-10"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    background: 'linear-gradient(to right, #2874F0, #1e5fd4)',
                    border: 'none',
                    cursor: 'pointer'
                  }}
                >
                  <FiPlus className="w-4 h-4" style={{ display: 'block', color: '#ffffff' }} />
                  <span>Add Banner</span>
                </button>
              </div>
            </div>
            <ZoneFilterTabs
              value={bannerZoneFilter}
              onChange={setBannerZoneFilter}
              zonesList={zonesList}
              allCount={allBannersList.length}
              globalCount={globalBannersCount}
              zoneCounts={bannerZoneCounts}
              allLabel="All Banners"
              globalLabel="Global Banners Only"
            />
          </div>

          {displayedBanners.length === 0 ? (
            <div className="text-center py-8 bg-gray-50 rounded-xl border border-dashed border-gray-300">
              <p className="text-sm font-medium text-gray-500">
                {bannerZoneFilter === 'all'
                  ? "No home banners added yet."
                  : bannerZoneFilter === 'global'
                  ? "No global banners found."
                  : "No banners configured for the selected zone."}
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingBannerId(null);
                  const activeZoneToUse = (bannerZoneFilter !== 'all' && bannerZoneFilter !== 'global') ? bannerZoneFilter : (selectedZone || null);
                  const hasSpecificZone = !!activeZoneToUse;
                  setBannerForm({
                    imageUrl: "", text: "", targetCategoryId: "", slug: "", targetServiceId: "", scrollToSection: "",
                    allZones: !hasSpecificZone,
                    zoneIds: hasSpecificZone ? [activeZoneToUse] : []
                  });
                  setIsBannerModalOpen(true);
                }}
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-800"
              >
                <FiPlus className="w-3.5 h-3.5" />
                <span>Create Banner for this Zone</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b-2 border-gray-200">
                    <th className="text-left py-2 px-3 text-sm font-bold text-gray-700 w-12">#</th>
                    <th className="text-left py-2 px-3 text-sm font-bold text-gray-700 w-24">Image</th>
                    <th className="text-left py-2 px-3 text-sm font-bold text-gray-700">Text / Title</th>
                    <th className="text-left py-2 px-3 text-sm font-bold text-gray-700">Redirect Target</th>
                    <th className="text-left py-2 px-3 text-sm font-bold text-gray-700">Target Zone(s)</th>
                    <th className="text-center py-2 px-3 text-sm font-bold text-gray-700 w-32">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedBanners.map((b, idx) => {
                    const isGlobal = !b.zoneIds || b.zoneIds.length === 0;
                    return (
                      <tr key={b.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                        <td className="py-2.5 px-3 text-sm font-semibold text-gray-600">{idx + 1}</td>
                        <td className="py-2.5 px-3">
                          {b.imageUrl ? (
                            <img src={b.imageUrl} alt="Banner" className="h-14 w-20 object-cover rounded-lg border border-gray-200 shadow-sm" />
                          ) : (
                            <div className="h-14 w-20 bg-gray-100 rounded-lg border border-gray-200 flex items-center justify-center">
                              <span className="text-[10px] text-gray-400">No img</span>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-sm font-semibold text-gray-900">
                            {b.text && b.text.trim().toLowerCase() !== 'offer banner' ? (
                              b.text
                            ) : (
                              <span className="text-xs text-gray-400 font-normal italic">No text</span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-xs text-gray-600 font-medium">
                            {(() => {
                              if (b.slug) return <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">Service: {b.slug}</span>;
                              if (b.targetCategoryId) {
                                const found = (categories || []).find(c => String(c.id || c._id) === String(b.targetCategoryId));
                                return found
                                  ? <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">Category: {found.title}</span>
                                  : <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700">Cat ID: {b.targetCategoryId}</span>;
                              }
                              return b.link ? <span className="text-gray-500 underline">{b.link}</span> : "—";
                            })()}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          {isGlobal ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                              🌐 Global (All Zones)
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {b.zoneIds.map((zid) => {
                                const zoneObj = zonesList.find(z => String(z._id || z.id) === String(zid));
                                return (
                                  <span key={zid} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-purple-100 text-purple-800 border border-purple-300 shadow-sm">
                                    📍 {zoneObj ? zoneObj.name : 'Zone'}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBannerId(b.id);
                                const existingZoneIds = (b.zoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)));
                                const cleanText = (b.text && b.text.trim().toLowerCase() !== 'offer banner') ? b.text : '';
                                setBannerForm({ ...b, text: cleanText, allZones: existingZoneIds.length === 0, zoneIds: existingZoneIds });
                                setIsBannerModalOpen(true);
                              }}
                              className="p-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                              title="Edit Banner"
                            >
                              <FiEdit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setHomeBanners((home.banners || []).filter((x) => x.id !== b.id))}
                              className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                              title="Delete Banner"
                            >
                              <FiTrash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CardShell>

      <CardShell icon={FiGrid}>
        <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3 pb-2 mb-3 border-b border-gray-200">
            <EditableSectionTitle
              titleKey="curatedTitle"
              subtitleKey="curatedSubtitle"
              defaultTitle="Thoughtful Curations"
              titleClassName="text-lg font-bold text-gray-900"
              sectionHeaders={sectionHeaders}
              onSave={handleUpdateSectionHeader}
              isSyncing={isSyncing}
            />
            {renderArrangementControls('curated')}
          </div>
          <div className="flex items-center gap-4">
            <ToggleSwitch
              label="Show Curated"
              checked={home?.isCuratedVisible !== false}
              onChange={() => patchHome({ isCuratedVisible: !home?.isCuratedVisible })}
            />
            <button
              type="button"
              onClick={() => {
                resetCuratedForm();
                setIsCuratedModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl text-white transition-all flex items-center gap-2 text-sm font-semibold shadow-md hover:shadow-lg"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'linear-gradient(to right, #2874F0, #1e5fd4)',
                border: 'none',
                cursor: 'pointer'
              }}
            >
              <FiPlus className="w-4 h-4" style={{ display: 'block', color: '#ffffff' }} />
              <span>Add</span>
            </button>
          </div>
          <div className="mt-3 pt-3 border-t border-gray-100">
            <ZoneFilterTabs
              value={curatedZoneFilter}
              onChange={setCuratedZoneFilter}
              zonesList={zonesList}
              allCount={curatedList.length}
              globalCount={globalCuratedCount}
              zoneCounts={curatedZoneCounts}
              allLabel="All Curations"
              globalLabel="Global Only"
            />
          </div>
        </div>
        {displayedCurated.length === 0 ? (
          <div className="text-base text-gray-500">{curatedZoneFilter === "all" ? "No items" : "No items for the selected zone."}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b-2 border-gray-200">
                  <th className="text-left py-2 px-3 text-sm font-bold text-gray-700 w-12">#</th>
                  <th className="text-left py-2 px-3 text-sm font-bold text-gray-700 w-24">Media</th>
                  <th className="text-left py-2 px-3 text-sm font-bold text-gray-700">Title</th>
                  <th className="text-left py-2 px-3 text-sm font-bold text-gray-700">Redirect</th>
                  <th className="text-center py-2 px-3 text-sm font-bold text-gray-700 w-32">Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayedCurated.map((s, idx) => (
                  <tr key={s.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                    <td className="py-2.5 px-3 text-sm font-semibold text-gray-600">{idx + 1}</td>
                    <td className="py-2.5 px-3">
                      {s.gifUrl ? (
                        s.gifUrl.match(/\.(gif|webp)$/i) ? (
                          <img src={s.gifUrl} alt="Preview" className="h-14 w-14 object-cover rounded-lg border border-gray-200" />
                        ) : (
                          <video src={s.gifUrl} className="h-14 w-14 object-cover rounded-lg border border-gray-200" controls />
                        )
                      ) : (
                        <div className="h-14 w-14 bg-gray-100 rounded-lg border border-gray-200 flex items-center justify-center">
                          <span className="text-[10px] text-gray-400">No media</span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-sm font-semibold text-gray-900">{s.title || "—"}</div>
                      <div className="mt-1"><ZoneBadge zoneIds={s.zoneIds} zonesList={zonesList} /></div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-sm text-gray-600">
                        {s.slug
                          ? `Service: ${allServices.find(svc => svc.slug === s.slug)?.title || s.slug}`
                          : (s.targetCategoryId ? getCategoryTitle(s.targetCategoryId) : "—")
                        }
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCuratedId(s.id);
                            setCuratedForm({ ...s, allZones: !(s.zoneIds?.length > 0), zoneIds: s.zoneIds || [] });
                            setIsCuratedModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                          title="Edit"
                        >
                          <FiEdit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => patchHome({ curatedServices: (home.curatedServices || []).filter((x) => x.id !== s.id) })}
                          className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                          title="Delete"
                        >
                          <FiTrash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* New & Noteworthy */}
        <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-gray-200">
            <EditableSectionTitle
              titleKey="noteworthyTitle"
              defaultTitle="New & Noteworthy"
              titleClassName="text-xl font-bold text-gray-900"
              sectionHeaders={sectionHeaders}
              onSave={handleUpdateSectionHeader}
              isSyncing={isSyncing}
            />
            {renderArrangementControls('noteworthy')}
          </div>
          <div className="flex items-center gap-4">
            <ToggleSwitch
              label="Show Noteworthy"
              checked={home?.isNoteworthyVisible !== false}
              onChange={() => patchHome({ isNoteworthyVisible: !home?.isNoteworthyVisible })}
            />
            <button
              type="button"
              onClick={() => {
                resetNoteworthyForm();
                setIsNoteworthyModalOpen(true);
              }}
              className="px-5 py-3 rounded-xl text-white transition-all flex items-center gap-2 text-sm font-semibold shadow-md hover:shadow-lg"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'linear-gradient(to right, #2874F0, #1e5fd4)',
                border: 'none',
                cursor: 'pointer'
              }}
            >
              <FiPlus className="w-4 h-4" style={{ display: 'block', color: '#ffffff' }} />
              <span>Add</span>
            </button>
          </div>
          <div className="mt-3 pt-3 border-t border-gray-100">
            <ZoneFilterTabs
              value={noteworthyZoneFilter}
              onChange={setNoteworthyZoneFilter}
              zonesList={zonesList}
              allCount={noteworthyList.length}
              globalCount={globalNoteworthyCount}
              zoneCounts={noteworthyZoneCounts}
              allLabel="All Noteworthy"
              globalLabel="Global Only"
            />
          </div>
          {
            displayedNoteworthy.length === 0 ? (
              <div className="text-base text-gray-500">{noteworthyZoneFilter === "all" ? "No items" : "No items for the selected zone."}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b-2 border-gray-200">
                      <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-12">#</th>
                      <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-24">Image</th>
                      <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Title</th>
                      <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Redirect</th>
                      <th className="text-center py-3 px-4 text-sm font-bold text-gray-700 w-32">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedNoteworthy.map((s, idx) => (
                      <tr key={s.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                        <td className="py-4 px-4 text-sm font-semibold text-gray-600">{idx + 1}</td>
                        <td className="py-4 px-4">
                          {s.imageUrl ? (
                            <img src={s.imageUrl} alt="Preview" className="h-16 w-16 object-cover rounded-lg border border-gray-200" />
                          ) : (
                            <div className="h-16 w-16 bg-gray-100 rounded-lg border border-gray-200 flex items-center justify-center">
                              <span className="text-xs text-gray-400">No img</span>
                            </div>
                          )}
                        </td>
                        <td className="py-4 px-4">
                          <div className="text-sm font-semibold text-gray-900">{s.title || "—"}</div>
                          <div className="mt-1"><ZoneBadge zoneIds={s.zoneIds} zonesList={zonesList} /></div>
                        </td>
                        <td className="py-4 px-4">
                          <div className="text-sm text-gray-600">
                            {s.slug
                              ? `Service: ${allServices.find(svc => svc.slug === s.slug)?.title || s.slug}`
                              : (s.targetCategoryId ? getCategoryTitle(s.targetCategoryId) : "—")
                            }
                          </div>
                        </td>
                        <td className="py-4 px-4">
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteworthyId(s.id);
                                setNoteworthyForm({ ...s, allZones: !(s.zoneIds?.length > 0), zoneIds: s.zoneIds || [] });
                                setIsNoteworthyModalOpen(true);
                              }}
                              className="p-2 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                              title="Edit"
                            >
                              <FiEdit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => patchHome({ newAndNoteworthy: (home.newAndNoteworthy || []).filter((x) => x.id !== s.id) })}
                              className="p-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                              title="Delete"
                            >
                              <FiTrash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }

          {/* Most Booked */}
          <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3 pb-3 mb-4 border-b border-gray-200">
              <EditableSectionTitle
                titleKey="bookedTitle"
                defaultTitle="Most Booked Services"
                titleClassName="text-xl font-bold text-gray-900"
                sectionHeaders={sectionHeaders}
                onSave={handleUpdateSectionHeader}
                isSyncing={isSyncing}
              />
              {renderArrangementControls('booked')}
            </div>
            <div className="flex items-center gap-4">
              <ToggleSwitch
                label="Show Most Booked"
                checked={home?.isBookedVisible !== false}
                onChange={() => patchHome({ isBookedVisible: !home?.isBookedVisible })}
              />
              <button
                type="button"
                onClick={() => {
                  resetBookedForm();
                  setIsBookedModalOpen(true);
                }}
                className="px-5 py-3 rounded-xl text-white transition-all flex items-center gap-2 text-sm font-semibold shadow-md hover:shadow-lg"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: 'linear-gradient(to right, #2874F0, #1e5fd4)',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                <FiPlus className="w-4 h-4" style={{ display: 'block', color: '#ffffff' }} />
                <span>Add</span>
              </button>
            </div>
            <div className="mt-3 pt-3 border-t border-gray-100">
              <ZoneFilterTabs
                value={bookedZoneFilter}
                onChange={setBookedZoneFilter}
                zonesList={zonesList}
                allCount={bookedList.length}
                globalCount={globalBookedCount}
                zoneCounts={bookedZoneCounts}
                allLabel="All Booked"
                globalLabel="Global Only"
              />
            </div>
          </div>
          {displayedBooked.length === 0 ? (
            <div className="text-base text-gray-500">{bookedZoneFilter === "all" ? "No items" : "No items for the selected zone."}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b-2 border-gray-200">
                    <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-12">#</th>
                    <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-24">Image</th>
                    <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Title</th>
                    <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Rating</th>
                    <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Reviews</th>
                    <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Price</th>
                    <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Original</th>
                    <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Discount</th>
                    <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Redirect</th>
                    <th className="text-center py-3 px-4 text-sm font-bold text-gray-700 w-32">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedBooked.map((s, idx) => (
                    <tr key={s.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                      <td className="py-4 px-4 text-sm font-semibold text-gray-600">{idx + 1}</td>
                      <td className="py-4 px-4">
                        {s.imageUrl ? (
                          <img src={s.imageUrl} alt="Preview" className="h-16 w-16 object-cover rounded-lg border border-gray-200" />
                        ) : (
                          <div className="h-16 w-16 bg-gray-100 rounded-lg border border-gray-200 flex items-center justify-center">
                            <span className="text-xs text-gray-400">No img</span>
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <div className="text-sm font-semibold text-gray-900">{s.title || "—"}</div>
                        <div className="mt-1"><ZoneBadge zoneIds={s.zoneIds} zonesList={zonesList} /></div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="text-sm text-gray-600">{s.rating || "—"}</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="text-sm text-gray-600">{s.reviews || "—"}</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="text-sm font-semibold text-gray-900">{s.price ? `₹${s.price}` : "—"}</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="text-sm text-gray-500 line-through">{s.originalPrice ? `₹${s.originalPrice}` : "—"}</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="text-sm text-gray-600">{s.discount || "—"}</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="text-sm text-gray-600">
                          {s.slug
                            ? `Service: ${allServices.find(svc => svc.slug === s.slug)?.title || s.slug}`
                            : (s.targetCategoryId ? getCategoryTitle(s.targetCategoryId) : "—")
                          }
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBookedId(s.id);
                              setBookedForm({ ...s, allZones: !(s.zoneIds?.length > 0), zoneIds: s.zoneIds || [] });
                              setIsBookedModalOpen(true);
                            }}
                            className="p-2 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                            title="Edit"
                          >
                            <FiEdit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => patchHome({ mostBooked: (home.mostBooked || []).filter((x) => x.id !== s.id) })}
                            className="p-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                            title="Delete"
                          >
                            <FiTrash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Category Sections (Cleaning essentials style) */}
          {/* Category Sections (Modern Card Grid) */}
          <div className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
            <div className="flex items-center justify-between gap-4 pb-4 mb-6 border-b border-gray-100">
              <div>
                <h3 className="text-xl font-bold text-gray-900">Category Sections</h3>
                <p className="text-sm text-gray-500 mt-1">Horizontal scrollable sections like "Cleaning Essentials"</p>
              </div>
              {renderArrangementControls('categorySections')}
            </div>
            <div className="flex items-center gap-4">
              <ToggleSwitch
                label="Show Sections"
                checked={home?.isCategorySectionsVisible !== false}
                onChange={() => patchHome({ isCategorySectionsVisible: !home?.isCategorySectionsVisible })}
              />
              <button
                type="button"
                onClick={() => {
                  resetCategorySectionForm();
                  setIsCategorySectionModalOpen(true);
                }}
                className="px-5 py-2.5 text-white rounded-xl font-semibold shadow-md hover:shadow-lg transition-all flex items-center gap-2"
                style={{ backgroundColor: '#2874F0' }}
                onMouseEnter={(e) => e.target.style.backgroundColor = '#1e5fd4'}
                onMouseLeave={(e) => e.target.style.backgroundColor = '#2874F0'}
              >
                <FiPlus className="w-5 h-5" />
                <span>Add Section</span>
              </button>
            </div>
            <div className="mt-4 pt-4 border-t border-gray-100">
              <ZoneFilterTabs
                value={categorySectionZoneFilter}
                onChange={setCategorySectionZoneFilter}
                zonesList={zonesList}
                allCount={categorySectionList.length}
                globalCount={globalCategorySectionCount}
                zoneCounts={categorySectionZoneCounts}
                allLabel="All Sections"
                globalLabel="Global Only"
              />
            </div>
          </div>

          {
            displayedCategorySections.length === 0 ? (
              <div className="text-center py-12 bg-gray-50 rounded-xl border border-dashed border-gray-200">
                <FiGrid className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                <p className="text-gray-500 font-medium">
                  {categorySectionZoneFilter === "all" ? "No category sections added yet" : "No category sections for the selected zone."}
                </p>
                <button
                  onClick={() => setIsCategorySectionModalOpen(true)}
                  className="mt-2 font-semibold hover:underline text-sm"
                  style={{ color: '#2874F0' }}
                >
                  Create one now
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {displayedCategorySections.map((sec) => (
                  <div
                    key={sec.id}
                    className="group bg-white rounded-xl border border-gray-200 hover:shadow-md transition-all duration-300 flex flex-col overflow-hidden relative"
                    style={{ borderColor: 'transparent' }}
                  >
                    <div className="absolute inset-0 pointer-events-none border border-gray-200 group-hover:border-blue-400 rounded-xl transition-colors duration-300"></div>

                    <div className="p-4 flex-1 relative z-10">
                      <div className="flex justify-between items-start mb-3">
                        <div>
                          <h4 className="font-bold text-lg text-gray-900 line-clamp-1" title={sec.title}>{sec.title || "Untitled"}</h4>
                          <div className="mt-1"><ZoneBadge zoneIds={sec.zoneIds} zonesList={zonesList} /></div>
                        </div>
                        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={() => {
                              setEditingCategorySectionId(sec.id);
                              setCategorySectionForm({
                                title: sec.title || "",
                                seeAllTargetCategoryId: sec.seeAllTargetCategoryId || "",
                                seeAllSlug: sec.seeAllSlug || "",
                                seeAllTargetServiceId: sec.seeAllTargetServiceId || "",
                                cards: sec.cards || [],
                                allZones: !(sec.zoneIds?.length > 0),
                                zoneIds: sec.zoneIds || []
                              });
                              setIsCategorySectionModalOpen(true);
                            }}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Edit"
                          >
                            <FiEdit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() =>
                              patchHome({
                                categorySections: (home.categorySections || []).filter((x) => x.id !== sec.id),
                              })
                            }
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Delete"
                          >
                            <FiTrash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div className="flex items-center gap-2 text-sm text-gray-600">
                          <span className="px-2 py-0.5 bg-gray-100 rounded text-xs font-semibold text-gray-500 uppercase tracking-wider">Redirect</span>
                          <span className="truncate flex-1 font-medium text-gray-800">
                            {sec.seeAllTargetCategoryId ? getCategoryTitle(sec.seeAllTargetCategoryId) : "None"}
                          </span>
                        </div>

                        <div>
                          <div className="flex justify-between items-center mb-2">
                            <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Content Preview</span>
                            <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded-md text-xs font-bold">{(sec.cards || []).length} Cards</span>
                          </div>
                          <div className="flex -space-x-2 overflow-hidden py-1 h-12 items-center">
                            {(sec.cards || []).length === 0 && (
                              <span className="text-xs text-gray-400 italic pl-1">No content</span>
                            )}
                            {(sec.cards || []).slice(0, 5).map((c, i) => (
                              <div key={i} className="relative w-10 h-10 rounded-full border-2 border-white bg-gray-100 flex-shrink-0">
                                {c.imageUrl ? (
                                  <img src={c.imageUrl} alt="" className="w-full h-full rounded-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-[10px] text-gray-400 font-bold">?</div>
                                )}
                              </div>
                            ))}
                            {(sec.cards || []).length > 5 && (
                              <div className="w-10 h-10 rounded-full border-2 border-white bg-gray-50 flex items-center justify-center text-xs font-bold text-gray-500 z-10">
                                +{(sec.cards || []).length - 5}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          }
        </div>
      </CardShell>
      <CardShell icon={FiGrid} title="Home Categories" action={renderArrangementControls('categories')}>
        <div className="flex flex-col gap-3 bg-gray-50 p-3 rounded-2xl border border-gray-200 mb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm text-gray-600">
              {displayedCategories.length} categories (showing {Math.min(displayedCategories.length - (categoriesPage - 1) * categoriesPerPage, categoriesPerPage)} on page {categoriesPage})
            </div>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-1.5 text-xs text-gray-500 font-semibold">
                <span>Show:</span>
                <select
                  value={categoriesPerPage}
                  onChange={(e) => setCategoriesPerPage(Number(e.target.value))}
                  className="px-2 py-1 border border-gray-200 rounded bg-white text-gray-700 outline-none focus:ring-1 focus:ring-blue-500"
                >
                  <option value={10}>10</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                </select>
              </div>
              <ToggleSwitch
                label="Show Home Categories"
                checked={home?.isCategoriesVisible !== false}
                onChange={() => patchHome({ isCategoriesVisible: !home?.isCategoriesVisible })}
              />
            </div>
          </div>
          <ZoneFilterTabs
            value={categoryZoneFilter}
            onChange={setCategoryZoneFilter}
            zonesList={zonesList}
            allCount={categories.length}
            globalCount={globalCategoriesCount}
            zoneCounts={categoryZoneCounts}
            allLabel="All Categories"
            globalLabel="Global Categories Only"
          />
        </div>
        {displayedCategories.length === 0 ? (
          <div className="text-center py-8 text-gray-500">
            {categoryZoneFilter === "all" ? "No categories yet" : "No categories configured for the selected zone."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b-2 border-gray-200">
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-12">#</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-20">Icon</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Name</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Slug</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Zone(s)</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Badge</th>
                  <th className="text-center py-3 px-4 text-sm font-bold text-gray-700 w-32">Status</th>
                  <th className="text-center py-3 px-4 text-sm font-bold text-gray-700 w-28">Show on Home</th>
                  <th className="text-center py-3 px-4 text-sm font-bold text-gray-700 w-40">Order</th>
                  <th className="text-center py-3 px-4 text-sm font-bold text-gray-700 w-24">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedCategories.map((c, idx) => {
                  const absoluteIndex = (categoriesPage - 1) * categoriesPerPage + idx + 1;
                  return (
                    <tr key={c.id} className={`border-b border-gray-100 hover:bg-gray-50 transition-colors ${c.showOnHome === false ? 'opacity-50 bg-gray-50' : ''}`}>
                      <td className="py-4 px-4 text-sm font-semibold text-gray-600">{absoluteIndex}</td>
                      <td className="py-4 px-4">
                        {c.homeIconUrl ? (
                          <img src={c.homeIconUrl} alt={c.title} className="h-12 w-12 object-cover rounded-lg border border-gray-200" />
                        ) : (
                          <div className="h-12 w-12 bg-gray-100 rounded-lg border border-gray-200 flex items-center justify-center">
                            <span className="text-xs text-gray-400">No icon</span>
                          </div>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <div className="font-bold text-gray-900">{c.title || "Untitled"}</div>
                      </td>
                      <td className="py-4 px-4">
                        <div className="text-sm text-gray-600">{c.slug || "—"}</div>
                      </td>
                      <td className="py-4 px-4">
                        <ZoneBadge zoneIds={c.zoneIds} zonesList={zonesList} />
                      </td>
                      <td className="py-4 px-4">
                        {c.homeBadge ? (
                          <span className="inline-block px-2 py-1 text-xs font-semibold bg-blue-100 text-blue-700 rounded">{c.homeBadge}</span>
                        ) : (
                          <span className="text-sm text-gray-400">—</span>
                        )}
                      </td>
                      <td className="py-4 px-4 text-center">
                        <select
                          value={c.status || "active"}
                          onChange={(e) => handleStatusChange(c.id, e.target.value)}
                          className={`px-2 py-1 text-xs font-bold rounded border border-transparent cursor-pointer focus:outline-none focus:ring-2 focus:ring-offset-2 ${
                            c.status === "active" ? "bg-green-500 text-white focus:ring-green-500" :
                            c.status === "coming_soon" ? "bg-amber-500 text-white focus:ring-amber-500" :
                            "bg-gray-300 text-gray-700 focus:ring-gray-400"
                          }`}
                        >
                          <option value="active" className="bg-white text-gray-800">ACTIVE</option>
                          <option value="inactive" className="bg-white text-gray-800">DEACTIVE</option>
                          <option value="coming_soon" className="bg-white text-gray-800">COMING SOON</option>
                        </select>
                        {c.status === "coming_soon" && (
                          <button
                            type="button"
                            onClick={() => navigate(`/admin/user-categories/category-interests/${c.id}`)}
                            className="text-[10px] text-blue-600 hover:text-blue-800 hover:underline mt-1 font-semibold cursor-pointer"
                            title="View who is interested, with their location"
                          >
                            {c.interestedCount || 0} Interested
                          </button>
                        )}
                      </td>
                      <td className="py-4 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => handleShowOnHomeToggle(c.id, c.showOnHome !== false)}
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none ${
                            c.showOnHome !== false ? 'bg-green-500' : 'bg-gray-300'
                          }`}
                          title={c.showOnHome !== false ? 'Visible on home — click to hide' : 'Hidden from home — click to show'}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                              c.showOnHome !== false ? 'translate-x-[18px]' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                        <div className="text-[10px] text-gray-400 mt-0.5">
                          {c.showOnHome !== false ? 'Visible' : 'Hidden'}
                        </div>
                      </td>
                      <td className="py-2 px-4">
                        <div className="flex items-center justify-center gap-2">
                          <input
                            type="number"
                            min="0"
                            className="w-16 px-2 py-1 text-sm text-center border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-primary-500"
                            defaultValue={c.homeOrder !== undefined ? c.homeOrder : 0}
                            key={`${c.id}-${c.homeOrder}`}
                            onKeyDown={async (e) => {
                              if (e.key === "Enter") {
                                e.target.blur();
                              }
                            }}
                            onBlur={async (e) => {
                              const val = parseInt(e.target.value, 10);
                              const newOrder = isNaN(val) ? 0 : Math.max(0, val);
                              if (newOrder === c.homeOrder) return;

                              // Optimistic update
                              const next = ensureIds(catalog);
                              next.categories = next.categories.map((cat) =>
                                cat.id === c.id ? { ...cat, homeOrder: newOrder } : cat
                              );
                              setCatalog(next);

                              try {
                                const response = await categoryService.updateOrder(c.id, newOrder);
                                if (response.success) {
                                  saveCatalog(next);
                                  toast.success("Order updated!");
                                } else {
                                  throw new Error(response.message || 'Failed to update order');
                                }
                              } catch (err) {
                                console.error('Failed to update category order inline:', err);
                                toast.error('Failed to save order change');
                                window.location.reload();
                              }
                            }}
                          />
                        </div>
                      </td>
                      <td className="py-4 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => removeCategory(c.id)}
                          className="p-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                          title="Delete"
                        >
                          <FiTrash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Pagination Controls */}
            {categoriesTotalPages > 1 && (
              <div className="flex items-center justify-between border-t border-gray-200 bg-white px-4 py-3 sm:px-6 mt-4 select-none">
                <div className="flex flex-1 justify-between sm:hidden">
                  <button
                    onClick={() => setCategoriesPage(p => Math.max(1, p - 1))}
                    disabled={categoriesPage === 1}
                    className="relative inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setCategoriesPage(p => Math.min(categoriesTotalPages, p + 1))}
                    disabled={categoriesPage === categoriesTotalPages}
                    className="relative ml-3 inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
                <div className="hidden sm:flex sm:flex-1 sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs text-gray-500 font-medium">
                      Showing <span className="font-bold">{(categoriesPage - 1) * categoriesPerPage + 1}</span> to{' '}
                      <span className="font-bold">{Math.min(categoriesPage * categoriesPerPage, displayedCategories.length)}</span> of{' '}
                      <span className="font-bold">{displayedCategories.length}</span> categories
                    </p>
                  </div>
                  <div>
                    <nav className="isolate inline-flex -space-x-px rounded-md shadow-sm border border-gray-300" aria-label="Pagination">
                      <button
                        onClick={() => setCategoriesPage(p => Math.max(1, p - 1))}
                        disabled={categoriesPage === 1}
                        className="relative inline-flex items-center rounded-l-md px-2 py-2 text-gray-400 hover:bg-gray-50 focus:z-20 disabled:opacity-50 cursor-pointer"
                      >
                        <span className="sr-only">Previous</span>
                        &larr;
                      </button>
                      {Array.from({ length: categoriesTotalPages }).map((_, i) => (
                        <button
                          key={i}
                          onClick={() => setCategoriesPage(i + 1)}
                          className={`relative inline-flex items-center px-3 py-1.5 text-xs font-semibold focus:z-20 border-r border-gray-300 last:border-r-0 cursor-pointer ${
                            categoriesPage === i + 1
                              ? 'bg-blue-600 text-white'
                              : 'text-gray-900 bg-white hover:bg-gray-50'
                          }`}
                        >
                          {i + 1}
                        </button>
                      ))}
                      <button
                        onClick={() => setCategoriesPage(p => Math.min(categoriesTotalPages, p + 1))}
                        disabled={categoriesPage === categoriesTotalPages}
                        className="relative inline-flex items-center rounded-r-md px-2 py-2 text-gray-400 hover:bg-gray-50 focus:z-20 disabled:opacity-50 cursor-pointer"
                      >
                        <span className="sr-only">Next</span>
                        &rarr;
                      </button>
                    </nav>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </CardShell>

      {/* ── Trust Section ──────────────────────────────────────────────────── */}

      <CardShell icon={FiGrid} title="Trust Section" action={renderArrangementControls('trustItems')}>
        <div className="flex items-center justify-between mb-4">
          <div className="text-sm text-gray-500">Items shown in the "Why Choose Us" strip</div>
          <button
            type="button"
            onClick={() => { resetTrustForm(); setIsTrustModalOpen(true); }}
            className="px-4 py-2 rounded-xl text-white text-sm font-semibold flex items-center gap-2 shadow-md hover:shadow-lg"
            style={{ background: 'linear-gradient(to right, #2874F0, #1e5fd4)' }}
          >
            <FiPlus className="w-4 h-4" />
            <span>Add Item</span>
          </button>
        </div>
        {(home?.trustItems || []).length === 0 ? (
          <div className="text-center py-8 text-gray-400">No trust items yet. Add one to show on the home page.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b-2 border-gray-200">
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-12">#</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-16">Icon</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Title</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Description</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-20">Color</th>
                  <th className="text-center py-3 px-4 text-sm font-bold text-gray-700 w-24">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(home.trustItems || []).map((t, idx) => (
                  <tr key={t.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                    <td className="py-3 px-4 text-sm font-semibold text-gray-600">{idx + 1}</td>
                    <td className="py-3 px-4 text-2xl">{t.icon || '✓'}</td>
                    <td className="py-3 px-4 font-semibold text-gray-900">{t.title || '—'}</td>
                    <td className="py-3 px-4 text-sm text-gray-600 max-w-xs truncate">{t.description || '—'}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-full border border-gray-200" style={{ backgroundColor: t.color || '#2874F0' }} />
                        <span className="text-xs text-gray-500">{t.color || '—'}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => { setEditingTrustId(t.id); setTrustForm({ icon: t.icon || '✓', title: t.title || '', description: t.description || '', color: t.color || '#2874F0' }); setIsTrustModalOpen(true); }}
                          className="p-1.5 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                          title="Edit"
                        >
                          <FiEdit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => patchHome({ trustItems: (home.trustItems || []).filter(x => x.id !== t.id) })}
                          className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                          title="Delete"
                        >
                          <FiTrash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardShell>

      {/* ── CTA Banner ─────────────────────────────────────────────────────── */}
      <CardShell icon={FiGrid} title="CTA Banner" action={renderArrangementControls('ctaBanner')}>
        <div className="space-y-4">
          <p className="text-sm text-gray-500">The full-width call-to-action banner shown on the home page.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Title</label>
              <input
                value={ctaBannerForm.title}
                onChange={e => setCtaBannerForm(p => ({ ...p, title: e.target.value }))}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm bg-white"
                placeholder="Book Your First Service Today"
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Subtitle</label>
              <input
                value={ctaBannerForm.subtitle}
                onChange={e => setCtaBannerForm(p => ({ ...p, subtitle: e.target.value }))}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm bg-white"
                placeholder="Professional services at your doorstep"
              />
            </div>
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between mb-1.5 gap-1">
              <label className="block text-sm font-bold text-gray-700">Background Image</label>
              <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-100">
                Recommended Size: 1000 × 400 px
              </span>
            </div>
            <div className="space-y-3">
              <input
                type="file"
                accept="image/*"
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setUploading(true);
                    setUploadProgress(0);
                    try {
                      const response = await serviceService.uploadImage(file, 'cta', (progress) => {
                        setUploadProgress(progress);
                      });
                      if (response.success) {
                        setCtaBannerForm((p) => ({ ...p, imageUrl: response.imageUrl }));
                        toast.success("Background image uploaded!");
                      } else {
                        toast.error(response.message || "Failed to upload background image");
                      }
                    } catch (error) {
                      console.error('CTA Banner upload error:', error);
                      const msg = error.response?.data?.message || error.message || "Failed to upload background image";
                      toast.error(msg);
                    } finally {
                      setUploading(false);
                      setUploadProgress(0);
                    }
                  }
                }}
                className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm bg-white file:mr-4 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 disabled:opacity-50 disabled:cursor-not-allowed"
              />
              {uploading && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-blue-600 text-sm font-medium">
                    <div className="flex items-center gap-2">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                      Uploading...
                    </div>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full bg-blue-100 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-blue-600 h-full transition-all duration-300 ease-out"
                      style={{ width: `${uploadProgress}%` }}
                    ></div>
                  </div>
                </div>
              )}
              {ctaBannerForm.imageUrl && !uploading && (
                <div className="relative inline-block group">
                  <img src={ctaBannerForm.imageUrl} alt="CTA Preview" className="h-24 w-auto object-cover rounded-lg border border-gray-200 shadow-sm" />
                  <button
                    onClick={() => setCtaBannerForm(p => ({ ...p, imageUrl: "" }))}
                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Remove image"
                  >
                    <FiTrash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Button Text</label>
            <input
              value={ctaBannerForm.buttonText}
              onChange={e => setCtaBannerForm(p => ({ ...p, buttonText: e.target.value }))}
              className="w-full px-3 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm bg-white"
              placeholder="Book Now"
            />
          </div>
          <RedirectionSelector
            categories={categories}
            allServices={allServices}
            targetCategoryId={ctaBannerForm.targetCategoryId}
            slug={ctaBannerForm.slug}
            onChange={patch => setCtaBannerForm(p => ({ ...p, ...patch }))}
            label="Button Redirect"
          />
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={saveCtaBanner}
              disabled={isSyncing}
              className="px-6 py-2.5 rounded-xl text-white text-sm font-semibold flex items-center gap-2 shadow-md hover:shadow-lg disabled:opacity-50"
              style={{ background: isSyncing ? '#cbd5e1' : 'linear-gradient(to right, #2874F0, #1e5fd4)' }}
            >
              {isSyncing ? <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" /> : <FiSave className="w-4 h-4" />}
              {isSyncing ? 'Saving...' : 'Save CTA Banner'}
            </button>
          </div>
        </div>
      </CardShell>

      {/* ── System Generated / Automatic Sections ─────────────────────────── */}
      <CardShell icon={FiGrid} title="Popular Services List" action={renderArrangementControls('popularServices')}>
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-500">Automatically showcases top demanded/booked services based on booking activity.</p>
          <ToggleSwitch
            label="Show Section"
            checked={home?.isPopularServicesVisible !== false}
            onChange={() => patchHome({ isPopularServicesVisible: !home?.isPopularServicesVisible })}
          />
        </div>
      </CardShell>

      <CardShell icon={FiGrid} title="Upcoming Services Stack" action={renderArrangementControls('upcomingCategories')}>
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-500">Displays services flagged with "COMING SOON" status to generate pre-launch user interest.</p>
          <ToggleSwitch
            label="Show Section"
            checked={home?.isUpcomingCategoriesVisible !== false}
            onChange={() => patchHome({ isUpcomingCategoriesVisible: !home?.isUpcomingCategoriesVisible })}
          />
        </div>
      </CardShell>

      <CardShell icon={FiGrid} title="Order Again (Past Bookings)" action={renderArrangementControls('orderAgain')}>
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-500">Displays previous bookings to returning users to allow quick re-ordering.</p>
          <ToggleSwitch
            label="Show Section"
            checked={home?.isOrderAgainVisible !== false}
            onChange={() => patchHome({ isOrderAgainVisible: !home?.isOrderAgainVisible })}
          />
        </div>
      </CardShell>

      <CardShell icon={FiGrid} title="Featured Brands / Sections" action={renderArrangementControls('featuredSections')}>
        <div className="flex items-center justify-between">
          <p className="text-sm text-gray-500">Curated showcase area featuring premium partner brands or service packages.</p>
          <ToggleSwitch
            label="Show Section"
            checked={home?.isFeaturedSectionsVisible !== false}
            onChange={() => patchHome({ isFeaturedSectionsVisible: !home?.isFeaturedSectionsVisible })}
          />
        </div>
      </CardShell>

      {/* ── Section Header Manager ─────────────────────────────────────────── */}
      <CardShell icon={FiGrid} title="Section Headers">
        <div className="space-y-4">
          <p className="text-sm text-gray-500">Customise the title and subtitle displayed above each home page section.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              { key: 'curatedTitle', sub: 'curatedSubtitle', label: 'Thoughtful Curations' },
              { key: 'noteworthyTitle', sub: null, label: 'New & Noteworthy' },
              { key: 'bookedTitle', sub: null, label: 'Most Booked' },
              { key: 'sectionsTitle', sub: null, label: 'Category Sections' },
              { key: 'trustTitle', sub: null, label: 'Trust Section' },
            ].map(({ key, sub, label }) => (
              <div key={key} className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">{label}</p>
                <input
                  value={sectionHeaders[key] || ''}
                  onChange={e => setSectionHeaders(p => ({ ...p, [key]: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder={`${label} title`}
                />
                {sub && (
                  <input
                    value={sectionHeaders[sub] || ''}
                    onChange={e => setSectionHeaders(p => ({ ...p, [sub]: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-500"
                    placeholder={`${label} subtitle`}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={saveSectionHeaders}
              disabled={isSyncing}
              className="px-6 py-2.5 rounded-xl text-white text-sm font-semibold flex items-center gap-2 shadow-md hover:shadow-lg disabled:opacity-50"
              style={{ background: isSyncing ? '#cbd5e1' : 'linear-gradient(to right, #2874F0, #1e5fd4)' }}
            >
              {isSyncing ? <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" /> : <FiSave className="w-4 h-4" />}
              {isSyncing ? 'Saving...' : 'Save Headers'}
            </button>
          </div>
        </div>
      </CardShell>

      {/* ── Bottom Section Manager ─────────────────────────────────────────── */}
      <CardShell icon={FiGrid} title="Bottom Section" action={renderArrangementControls('bottomSection')}>
        <div className="space-y-4">
          <p className="text-sm text-gray-500">Configure a dynamic heading, subheading, and description to display at the end of the homepage.</p>
          <div className="flex items-center gap-4 mb-2">
            <ToggleSwitch
              label="Show Bottom Section"
              checked={bottomSectionForm.isVisible}
              onChange={() => setBottomSectionForm(p => ({ ...p, isVisible: !p.isVisible }))}
            />
          </div>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1 uppercase tracking-wide">Heading</label>
              <input
                value={bottomSectionForm.title}
                onChange={e => setBottomSectionForm(p => ({ ...p, title: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Heading title (e.g. Why Choose Doormeets?)"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1 uppercase tracking-wide">Subheading</label>
              <input
                value={bottomSectionForm.subtitle}
                onChange={e => setBottomSectionForm(p => ({ ...p, subtitle: e.target.value }))}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Subheading description (e.g. Your premium partner for all home services)"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1 uppercase tracking-wide">Description</label>
              <textarea
                value={bottomSectionForm.description}
                onChange={e => setBottomSectionForm(p => ({ ...p, description: e.target.value }))}
                rows={4}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                placeholder="Announcements, SEO keywords, descriptive text, etc."
              />
            </div>
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={saveBottomSection}
              disabled={isSyncing}
              className="px-6 py-2.5 rounded-xl text-white text-sm font-semibold flex items-center gap-2 shadow-md hover:shadow-lg disabled:opacity-50"
              style={{ background: isSyncing ? '#cbd5e1' : 'linear-gradient(to right, #2874F0, #1e5fd4)' }}
            >
              {isSyncing ? <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" /> : <FiSave className="w-4 h-4" />}
              {isSyncing ? 'Saving...' : 'Save Section'}
            </button>
          </div>
        </div>
      </CardShell>

      {/* ── Trust Section Modal ────────────────────────────────────────────── */}
      <Modal
        isOpen={isTrustModalOpen}
        onClose={resetTrustForm}
        title={editingTrustId ? 'Edit Trust Item' : 'Add Trust Item'}
      >
        <div className="space-y-4">
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Icon (emoji)</label>
            <input
              value={trustForm.icon}
              onChange={e => setTrustForm(p => ({ ...p, icon: e.target.value }))}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white text-2xl"
              placeholder="✓"
              maxLength={4}
            />
          </div>
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Title *</label>
            <input
              value={trustForm.title}
              onChange={e => setTrustForm(p => ({ ...p, title: e.target.value }))}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
              placeholder="Verified Professionals"
            />
          </div>
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Description</label>
            <textarea
              value={trustForm.description}
              onChange={e => setTrustForm(p => ({ ...p, description: e.target.value }))}
              rows={3}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white resize-none"
              placeholder="All our professionals are background-checked and trained."
            />
          </div>
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Accent Color</label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={trustForm.color}
                onChange={e => setTrustForm(p => ({ ...p, color: e.target.value }))}
                className="w-12 h-12 rounded-lg border border-gray-300 cursor-pointer p-1"
              />
              <input
                value={trustForm.color}
                onChange={e => setTrustForm(p => ({ ...p, color: e.target.value }))}
                className="flex-1 px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white font-mono text-sm"
                placeholder="#2874F0"
              />
              <div className="flex gap-2">
                {['#2874F0', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'].map(c => (
                  <button key={c} type="button" onClick={() => setTrustForm(p => ({ ...p, color: c }))}
                    className="w-7 h-7 rounded-full border-2 transition-transform hover:scale-110"
                    style={{ backgroundColor: c, borderColor: trustForm.color === c ? '#1f2937' : 'transparent' }}
                  />
                ))}
              </div>
            </div>
          </div>
          <div className="flex gap-3 pt-4">
            <button
              onClick={saveTrust}
              disabled={isSyncing}
              className={`flex-1 py-3.5 text-white rounded-xl font-semibold transition-all flex items-center justify-center gap-2 shadow-md hover:shadow-lg ${isSyncing ? 'opacity-50 cursor-not-allowed' : ''}`}
              style={{ backgroundColor: isSyncing ? '#cbd5e1' : '#2874F0' }}
            >
              {isSyncing ? <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white" /> : <FiSave className="w-5 h-5" />}
              {isSyncing ? 'Saving...' : (editingTrustId ? 'Update Item' : 'Add Item')}
            </button>
            <button
              onClick={resetTrustForm}
              disabled={isSyncing}
              className="px-6 py-3.5 text-gray-700 rounded-xl font-medium hover:bg-gray-100 transition-all border border-gray-200 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={isBannerModalOpen}
        onClose={resetBannerForm}
        title={editingBannerId ? "Edit Banner" : "Add Banner"}
      >
        <div className="space-y-4">
          <div>
            <div className="flex flex-wrap items-center justify-between mb-2 gap-1">
              <label className="block text-base font-bold text-gray-900">Image</label>
              <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-100">
                Recommended Size: 1000 × 400 px
              </span>
            </div>
            <div className="space-y-3">
              <input
                type="file"
                accept="image/*"
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setUploading(true);
                    setUploadProgress(0);
                    try {
                      const response = await serviceService.uploadImage(file, 'banners', (progress) => {
                        setUploadProgress(progress);
                      });
                      if (response.success) {
                        setBannerForm((p) => ({ ...p, imageUrl: response.imageUrl }));
                        toast.success("Image uploaded!");
                      }
                    } catch (error) {
                      console.error('Banner upload error:', error);
                      const msg = error.response?.data?.message || error.message || "Failed to upload image";
                      toast.error(msg);
                    } finally {
                      setUploading(false);
                      setUploadProgress(0);
                    }
                  }
                }}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-primary-50 file:text-primary-700 hover:file:bg-primary-100 disabled:opacity-50 disabled:cursor-not-allowed"
              />
              {uploading && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-blue-600 text-sm font-medium">
                    <div className="flex items-center gap-2">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                      Uploading...
                    </div>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full bg-blue-100 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-blue-600 h-full transition-all duration-300 ease-out"
                      style={{ width: `${uploadProgress}%` }}
                    ></div>
                  </div>
                </div>
              )}
              {bannerForm.imageUrl && !uploading && (
                <div className="relative inline-block group">
                  <img src={bannerForm.imageUrl} alt="Preview" className="h-24 w-auto object-cover rounded-lg border border-gray-200 shadow-sm" />
                  <button
                    onClick={() => setBannerForm(p => ({ ...p, imageUrl: "" }))}
                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Remove image"
                  >
                    <FiTrash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Text (optional)</label>
            <input
              value={bannerForm.text}
              onChange={(e) => setBannerForm((p) => ({ ...p, text: e.target.value }))}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
              placeholder="Winter offers"
            />
          </div>
          <RedirectionSelector
            categories={categories}
            allServices={allServices}
            targetCategoryId={bannerForm.targetCategoryId}
            slug={bannerForm.slug}
            onChange={(patch) => setBannerForm((p) => ({ ...p, ...patch }))}
            label="Redirect to..."
          />

          <div>
            <label className="flex items-center gap-2 mb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={!!bannerForm.allZones}
                onChange={(e) => setBannerForm((p) => ({ ...p, allZones: e.target.checked, zoneIds: e.target.checked ? [] : p.zoneIds }))}
                className="w-4 h-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
              />
              <span className="text-sm font-bold text-gray-800">All Zones (Global Banner)</span>
            </label>
            {!bannerForm.allZones && (
              <div className="flex flex-wrap gap-2 border border-gray-200 rounded-xl p-3 bg-gray-50">
                {zonesList.length === 0 && (
                  <span className="text-xs text-gray-500">No zones configured yet.</span>
                )}
                {zonesList.map((z) => {
                  const zId = z._id || z.id;
                  const isChecked = (bannerForm.zoneIds || []).includes(zId);
                  return (
                    <label key={zId} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer text-xs font-semibold transition-colors ${isChecked ? 'bg-primary-50 border-primary-400 text-primary-700' : 'bg-white border-gray-200 text-gray-600'}`}>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          const current = bannerForm.zoneIds || [];
                          const updated = isChecked ? current.filter((id) => id !== zId) : [...current, zId];
                          setBannerForm((p) => ({ ...p, zoneIds: updated }));
                        }}
                        className="w-3.5 h-3.5 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                      />
                      {z.name}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex gap-3 pt-4">
            <button
              onClick={saveBanner}
              disabled={uploading || isSyncing}
              className={`flex-1 py-3.5 text-white rounded-xl font-semibold transition-all flex items-center justify-center gap-2 shadow-md hover:shadow-lg ${(uploading || isSyncing) ? 'opacity-50 cursor-not-allowed bg-gray-400' : ''}`}
              style={{ backgroundColor: (uploading || isSyncing) ? '#cbd5e1' : '#2874F0' }}
            >
              {(uploading || isSyncing) ? (
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
              ) : <FiSave className="w-5 h-5" />}
              {uploading ? "Uploading..." : isSyncing ? "Saving..." : (editingBannerId ? "Update Banner" : "Add Banner")}
            </button>
            <button
              onClick={resetBannerForm}
              disabled={isSyncing}
              className="px-6 py-3.5 text-gray-700 rounded-xl font-medium hover:bg-gray-100 transition-all border border-gray-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={isPromoModalOpen}
        onClose={resetPromoForm}
        title={editingPromoId ? "Edit Promo" : "Add Promo"}
      >
        <div className="space-y-4">
          <div>
            <div className="flex flex-wrap items-center justify-between mb-2 gap-1">
              <label className="block text-base font-bold text-gray-900">Image</label>
              <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-100">
                Recommended Size: 800 × 450 px (16:9)
              </span>
            </div>
            <div className="space-y-3">
              <input
                type="file"
                accept="image/*"
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setUploading(true);
                    setUploadProgress(0);
                    try {
                      const response = await serviceService.uploadImage(file, 'promos', (progress) => {
                        setUploadProgress(progress);
                      });
                      if (response.success) {
                        setPromoForm((p) => ({ ...p, imageUrl: response.imageUrl }));
                        toast.success("Image uploaded!");
                      }
                    } catch (error) {
                      console.error('Promo upload error:', error);
                      const msg = error.response?.data?.message || error.message || "Failed to upload image";
                      toast.error(msg);
                    } finally {
                      setUploading(false);
                      setUploadProgress(0);
                    }
                  }
                }}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-primary-50 file:text-primary-700 hover:file:bg-primary-100 disabled:opacity-50 disabled:cursor-not-allowed"
              />
              {uploading && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-blue-600 text-sm font-medium">
                    <div className="flex items-center gap-2">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                      Uploading...
                    </div>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full bg-blue-100 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-blue-600 h-full transition-all duration-300 ease-out"
                      style={{ width: `${uploadProgress}%` }}
                    ></div>
                  </div>
                </div>
              )}
              {promoForm.imageUrl && !uploading && (
                <div className="relative inline-block group">
                  <img src={promoForm.imageUrl} alt="Preview" className="h-24 w-auto object-cover rounded-lg border border-gray-200 shadow-sm" />
                  <button
                    onClick={() => setPromoForm(p => ({ ...p, imageUrl: "" }))}
                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Remove image"
                  >
                    <FiTrash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Title</label>
              <input
                value={promoForm.title}
                onChange={(e) => setPromoForm((p) => ({ ...p, title: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="Title"
              />
            </div>
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Subtitle</label>
              <input
                value={promoForm.subtitle}
                onChange={(e) => setPromoForm((p) => ({ ...p, subtitle: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="Subtitle"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Button Text</label>
              <input
                value={promoForm.buttonText}
                onChange={(e) => setPromoForm((p) => ({ ...p, buttonText: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="Explore"
              />
            </div>
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Gradient Class</label>
              <input
                value={promoForm.gradientClass}
                onChange={(e) => setPromoForm((p) => ({ ...p, gradientClass: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="from-blue-600 to-blue-800"
              />
            </div>
          </div>
          <RedirectionSelector
            categories={categories}
            allServices={allServices}
            targetCategoryId={promoForm.targetCategoryId}
            slug={promoForm.slug}
            onChange={(patch) => setPromoForm((p) => ({ ...p, ...patch }))}
            label="Redirect to..."
          />
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Scroll To Section (optional)</label>
            <input
              value={promoForm.scrollToSection}
              onChange={(e) => setPromoForm((p) => ({ ...p, scrollToSection: e.target.value }))}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
              placeholder="Waxing & threading"
            />
          </div>
          <div className="flex gap-3 pt-4">
            <button
              onClick={savePromo}
              disabled={uploading || isSyncing}
              className={`flex-1 py-3.5 text-white rounded-xl font-semibold transition-all flex items-center justify-center gap-2 shadow-md hover:shadow-lg ${(uploading || isSyncing) ? 'opacity-50 cursor-not-allowed bg-gray-400' : ''}`}
              style={{ backgroundColor: (uploading || isSyncing) ? '#cbd5e1' : '#2874F0' }}
            >
              {(uploading || isSyncing) ? (
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
              ) : <FiSave className="w-5 h-5" />}
              {uploading ? "Uploading..." : isSyncing ? "Saving..." : (editingPromoId ? "Update Promo" : "Add Promo")}
            </button>
            <button
              onClick={resetPromoForm}
              disabled={isSyncing}
              className="px-6 py-3.5 text-gray-700 rounded-xl font-medium hover:bg-gray-100 transition-all border border-gray-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={isCuratedModalOpen}
        onClose={resetCuratedForm}
        title={editingCuratedId ? "Edit Curated Service" : "Add Curated Service"}
      >
        <div className="space-y-4">
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Title</label>
            <input
              value={curatedForm.title}
              onChange={(e) => setCuratedForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
              placeholder="Bathroom Deep Cleaning"
            />
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between mb-2 gap-1">
              <label className="block text-base font-bold text-gray-900">GIF/Video</label>
              <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-100">
                Recommended Size: 400 × 600 px (2:3)
              </span>
            </div>
            <div className="space-y-3">
              <input
                type="file"
                accept="image/gif,video/*"
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setUploading(true);
                    setUploadProgress(0);
                    try {
                      const response = await serviceService.uploadImage(file, 'curated', (progress) => {
                        setUploadProgress(progress);
                      });
                      if (response.success) {
                        setCuratedForm((p) => ({ ...p, gifUrl: response.imageUrl }));
                        toast.success("Media uploaded!");
                      } else {
                        toast.error(response.message || "Failed to upload media");
                      }
                    } catch (error) {
                      console.error('Curated upload error:', error);
                      toast.error("Failed to upload image/video");
                    } finally {
                      setUploading(false);
                      setUploadProgress(0);
                    }
                  }
                }}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-primary-50 file:text-primary-700 hover:file:bg-primary-100 disabled:opacity-50 disabled:cursor-not-allowed"
              />
              {uploading && (
                <div className="space-y-2 mt-2">
                  <div className="flex items-center justify-between text-blue-600 text-sm font-medium">
                    <div className="flex items-center gap-2">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                      Uploading...
                    </div>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full bg-blue-100 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-blue-600 h-full transition-all duration-300 ease-out"
                      style={{ width: `${uploadProgress}%` }}
                    ></div>
                  </div>
                </div>
              )}
              {curatedForm.gifUrl && !uploading && (
                <div className="mt-3 relative inline-block group">
                  {curatedForm.gifUrl.match(/\.(gif|webp)$/i) ? (
                    <img src={curatedForm.gifUrl} alt="Preview" className="h-32 w-auto object-cover rounded-lg border border-gray-200" />
                  ) : (
                    <video src={curatedForm.gifUrl} className="h-32 w-auto object-cover rounded-lg border border-gray-200" controls />
                  )}
                  <button
                    onClick={() => setCuratedForm(p => ({ ...p, gifUrl: "" }))}
                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Remove media"
                  >
                    <FiTrash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <RedirectionSelector
            categories={categories}
            allServices={allServices}
            targetCategoryId={curatedForm.targetCategoryId}
            slug={curatedForm.slug}
            onChange={(patch) => setCuratedForm((p) => ({ ...p, ...patch }))}
            label="Redirect to..."
          />

          <ZoneTargetSelector
            allZones={curatedForm.allZones}
            zoneIds={curatedForm.zoneIds}
            onChange={(patch) => setCuratedForm((p) => ({ ...p, ...patch }))}
            zonesList={zonesList}
          />

          <div className="flex gap-3 pt-4">
            <button
              onClick={saveCurated}
              disabled={uploading || isSyncing}
              className={`flex-1 py-3.5 text-white rounded-xl font-semibold transition-all flex items-center justify-center gap-2 shadow-md hover:shadow-lg ${(uploading || isSyncing) ? 'opacity-50 cursor-not-allowed bg-gray-400' : ''}`}
              style={{ backgroundColor: (uploading || isSyncing) ? '#cbd5e1' : '#2874F0' }}
            >
              {(uploading || isSyncing) ? (
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
              ) : <FiSave className="w-5 h-5" />}
              {uploading ? "Uploading..." : isSyncing ? "Saving..." : (editingCuratedId ? "Update Curated Service" : "Add Curated Service")}
            </button>
            <button
              onClick={resetCuratedForm}
              disabled={isSyncing}
              className="px-6 py-3.5 text-gray-700 rounded-xl font-medium hover:bg-gray-100 transition-all border border-gray-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={isNoteworthyModalOpen}
        onClose={resetNoteworthyForm}
        title={editingNoteworthyId ? "Edit New & Noteworthy" : "Add New & Noteworthy"}
      >
        <div className="space-y-4">
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Title</label>
            <input
              value={noteworthyForm.title}
              onChange={(e) => setNoteworthyForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
              placeholder="Bathroom & Kitchen Cleaning"
            />
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between mb-2 gap-1">
              <label className="block text-base font-bold text-gray-900">Image</label>
              <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-100">
                Recommended Size: 500 × 500 px (1:1)
              </span>
            </div>
            <div className="space-y-3">
              <input
                type="file"
                accept="image/*"
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setUploading(true);
                    setUploadProgress(0);
                    try {
                      const response = await serviceService.uploadImage(file, 'noteworthy', (progress) => {
                        setUploadProgress(progress);
                      });
                      if (response.success) {
                        setNoteworthyForm((p) => ({ ...p, imageUrl: response.imageUrl }));
                        toast.success("Image uploaded!");
                      } else {
                        toast.error(response.message || "Failed to upload image");
                      }
                    } catch (error) {
                      console.error('Noteworthy upload error:', error);
                      const msg = error.response?.data?.message || error.message || "Failed to upload image";
                      toast.error(msg);
                    } finally {
                      setUploading(false);
                      setUploadProgress(0);
                    }
                  }
                }}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-primary-50 file:text-primary-700 hover:file:bg-primary-100 disabled:opacity-50 disabled:cursor-not-allowed"
              />
              {uploading && (
                <div className="space-y-2 mt-2">
                  <div className="flex items-center justify-between text-blue-600 text-sm font-medium">
                    <div className="flex items-center gap-2">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                      Uploading...
                    </div>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full bg-blue-100 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-blue-600 h-full transition-all duration-300 ease-out"
                      style={{ width: `${uploadProgress}%` }}
                    ></div>
                  </div>
                </div>
              )}
              {noteworthyForm.imageUrl && !uploading && (
                <div className="relative inline-block group">
                  <img src={noteworthyForm.imageUrl} alt="Preview" className="h-24 w-auto object-cover rounded-lg border border-gray-200 shadow-sm" />
                  <button
                    onClick={() => setNoteworthyForm(p => ({ ...p, imageUrl: "" }))}
                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Remove image"
                  >
                    <FiTrash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <RedirectionSelector
            categories={categories}
            allServices={allServices}
            targetCategoryId={noteworthyForm.targetCategoryId}
            slug={noteworthyForm.slug}
            onChange={(patch) => setNoteworthyForm((p) => ({ ...p, ...patch }))}
            label="Redirect to..."
          />

          <ZoneTargetSelector
            allZones={noteworthyForm.allZones}
            zoneIds={noteworthyForm.zoneIds}
            onChange={(patch) => setNoteworthyForm((p) => ({ ...p, ...patch }))}
            zonesList={zonesList}
          />

          <div className="flex gap-3 pt-4">
            <button
              onClick={saveNoteworthy}
              disabled={uploading || isSyncing}
              className={`flex-1 py-3.5 text-white rounded-xl font-semibold transition-all flex items-center justify-center gap-2 shadow-md hover:shadow-lg ${(uploading || isSyncing) ? 'opacity-50 cursor-not-allowed bg-gray-400' : ''}`}
              style={{ backgroundColor: (uploading || isSyncing) ? '#cbd5e1' : '#2874F0' }}
            >
              {(uploading || isSyncing) ? (
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
              ) : <FiSave className="w-5 h-5" />}
              {uploading ? "Uploading..." : isSyncing ? "Saving..." : (editingNoteworthyId ? "Update" : "Add")}
            </button>
            <button
              onClick={resetNoteworthyForm}
              disabled={isSyncing}
              className="px-6 py-3.5 text-gray-700 rounded-xl font-medium hover:bg-gray-100 transition-all border border-gray-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={isBookedModalOpen}
        onClose={resetBookedForm}
        title={editingBookedId ? "Edit Most Booked" : "Add Most Booked"}
        size="lg"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Title</label>
            <input
              value={bookedForm.title}
              onChange={(e) => setBookedForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
              placeholder="Intense cleaning (2 bathrooms)"
            />
          </div>
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Image</label>
            <div className="space-y-3">
              <input
                type="file"
                accept="image/*"
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setUploading(true);
                    setUploadProgress(0);
                    try {
                      const response = await serviceService.uploadImage(file, 'booked', (progress) => {
                        setUploadProgress(progress);
                      });
                      if (response.success) {
                        setBookedForm((p) => ({ ...p, imageUrl: response.imageUrl }));
                        toast.success("Image uploaded!");
                      } else {
                        toast.error(response.message || "Failed to upload image");
                      }
                    } catch (error) {
                      console.error('Booked upload error:', error);
                      const msg = error.response?.data?.message || error.message || "Failed to upload image";
                      toast.error(msg);
                    } finally {
                      setUploading(false);
                      setUploadProgress(0);
                    }
                  }
                }}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-primary-50 file:text-primary-700 hover:file:bg-primary-100 disabled:opacity-50 disabled:cursor-not-allowed"
              />
              {uploading && (
                <div className="space-y-2 mt-2">
                  <div className="flex items-center justify-between text-blue-600 text-sm font-medium">
                    <div className="flex items-center gap-2">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                      Uploading...
                    </div>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full bg-blue-100 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-blue-600 h-full transition-all duration-300 ease-out"
                      style={{ width: `${uploadProgress}%` }}
                    ></div>
                  </div>
                </div>
              )}
              {bookedForm.imageUrl && !uploading && (
                <div className="relative inline-block group">
                  <img src={bookedForm.imageUrl} alt="Preview" className="h-24 w-auto object-cover rounded-lg border border-gray-200 shadow-sm" />
                  <button
                    onClick={() => setBookedForm(p => ({ ...p, imageUrl: "" }))}
                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Remove image"
                  >
                    <FiTrash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Rating</label>
              <input
                value={bookedForm.rating}
                onChange={(e) => setBookedForm((p) => ({ ...p, rating: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="4.79"
              />
            </div>
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Reviews</label>
              <input
                value={bookedForm.reviews}
                onChange={(e) => setBookedForm((p) => ({ ...p, reviews: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="3.7M"
              />
            </div>
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Price</label>
              <input
                value={bookedForm.price}
                onChange={(e) => {
                  const newPrice = e.target.value;
                  let newDiscount = bookedForm.discount;

                  // Auto-calculate discount
                  if (newPrice && bookedForm.originalPrice) {
                    const priceVal = parseFloat(newPrice.toString().replace(/[^0-9.]/g, ''));
                    const originalVal = parseFloat(bookedForm.originalPrice.toString().replace(/[^0-9.]/g, ''));

                    if (!isNaN(priceVal) && !isNaN(originalVal) && originalVal > priceVal) {
                      const discountVal = Math.round(((originalVal - priceVal) / originalVal) * 100);
                      newDiscount = `${discountVal}% OFF`;
                    }
                  }

                  setBookedForm((p) => ({ ...p, price: newPrice, discount: newDiscount }));
                }}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="950"
              />
            </div>
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Original Price</label>
              <input
                value={bookedForm.originalPrice}
                onChange={(e) => {
                  const newOriginalPrice = e.target.value;
                  let newDiscount = bookedForm.discount;

                  // Auto-calculate discount
                  if (bookedForm.price && newOriginalPrice) {
                    const priceVal = parseFloat(bookedForm.price.toString().replace(/[^0-9.]/g, ''));
                    const originalVal = parseFloat(newOriginalPrice.toString().replace(/[^0-9.]/g, ''));

                    if (!isNaN(priceVal) && !isNaN(originalVal) && originalVal > priceVal) {
                      const discountVal = Math.round(((originalVal - priceVal) / originalVal) * 100);
                      newDiscount = `${discountVal}% OFF`;
                    }
                  }

                  setBookedForm((p) => ({ ...p, originalPrice: newOriginalPrice, discount: newDiscount }));
                }}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="1,038"
              />
            </div>
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Discount (auto)</label>
              <input
                value={bookedForm.discount}
                onChange={(e) => setBookedForm((p) => ({ ...p, discount: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-gray-50 text-gray-600"
                placeholder="8% OFF"
              />
            </div>
          </div>
          <RedirectionSelector
            categories={categories}
            allServices={allServices}
            targetCategoryId={bookedForm.targetCategoryId}
            slug={bookedForm.slug}
            onChange={(patch) => setBookedForm((p) => ({ ...p, ...patch }))}
            label="Redirect to..."
          />
          <ZoneTargetSelector
            allZones={bookedForm.allZones}
            zoneIds={bookedForm.zoneIds}
            onChange={(patch) => setBookedForm((p) => ({ ...p, ...patch }))}
            zonesList={zonesList}
          />
          <div className="flex gap-3 pt-4">
            <button
              onClick={saveBooked}
              disabled={uploading || isSyncing}
              className={`flex-1 py-3.5 text-white rounded-xl font-semibold transition-all flex items-center justify-center gap-2 shadow-md hover:shadow-lg ${(uploading || isSyncing) ? 'opacity-50 cursor-not-allowed bg-gray-400' : ''}`}
              style={{ backgroundColor: (uploading || isSyncing) ? '#cbd5e1' : '#2874F0' }}
            >
              {(uploading || isSyncing) ? (
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
              ) : <FiSave className="w-5 h-5" />}
              {uploading ? "Uploading..." : isSyncing ? "Saving..." : (editingBookedId ? "Update" : "Add")}
            </button>
            <button
              onClick={resetBookedForm}
              disabled={isSyncing}
              className="px-6 py-3.5 text-gray-700 rounded-xl font-medium hover:bg-gray-100 transition-all border border-gray-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* Category Section Modal */}
      <Modal
        isOpen={isCategorySectionModalOpen}
        onClose={resetCategorySectionForm}
        title={editingCategorySectionId ? "Edit Category Section" : "Add Category Section"}
        size="lg"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Section Title</label>
            <input
              value={categorySectionForm.title}
              onChange={(e) => setCategorySectionForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
              placeholder="e.g. Cleaning Essentials"
            />
          </div>
          <RedirectionSelector
            categories={categories}
            allServices={allServices}
            targetCategoryId={categorySectionForm.seeAllTargetCategoryId}
            slug={categorySectionForm.seeAllSlug}
            targetServiceId={categorySectionForm.seeAllTargetServiceId}
            onChange={(patch) => setCategorySectionForm((p) => ({
              ...p,
              seeAllTargetCategoryId: patch.targetCategoryId,
              seeAllSlug: patch.slug,
              seeAllTargetServiceId: patch.targetServiceId
            }))}
            label="See All Redirect"
          />

          <div>
            <div className="flex items-center justify-between mb-3">
              <label className="block text-base font-bold text-gray-900">Cards ({categorySectionForm.cards.length})</label>
              <button
                type="button"
                onClick={() => {
                  resetCardForm();
                  setIsCardModalOpen(true);
                }}
                className="px-4 py-2 rounded-xl text-white transition-all flex items-center gap-2 text-sm font-semibold shadow-md hover:shadow-lg"
                style={{
                  background: 'linear-gradient(to right, #2874F0, #1e5fd4)',
                  border: 'none',
                  cursor: 'pointer'
                }}
              >
                <FiPlus className="w-4 h-4" />
                <span>Add Card</span>
              </button>
            </div>
            {categorySectionForm.cards.length === 0 ? (
              <div className="text-sm text-gray-500 text-center py-4 border border-gray-200 rounded-lg">
                No cards added. Select a category above to add.
              </div>
            ) : (
              <div className="space-y-2 border border-gray-200 rounded-lg p-3 max-h-96 overflow-y-auto">
                {categorySectionForm.cards.map((card) => {
                  const category = categories.find((c) => c.id === card.targetCategoryId);
                  return (
                    <div key={card.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors">
                      <div className="flex items-center gap-3 flex-1">
                        {card.imageUrl ? (
                          <img src={card.imageUrl} alt={card.title} className="h-12 w-12 object-cover rounded-lg border border-gray-200" />
                        ) : (
                          <div className="h-12 w-12 bg-gray-200 rounded-lg border border-gray-200 flex items-center justify-center">
                            <span className="text-xs text-gray-400">No img</span>
                          </div>
                        )}
                        <div className="flex-1">
                          <div className="text-sm font-semibold text-gray-900">{card.title || "Untitled"}</div>
                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            {card.rating && (
                              <span className="text-xs text-gray-600">⭐ {card.rating}</span>
                            )}
                            {card.reviews && (
                              <span className="text-xs text-gray-500">{card.reviews}</span>
                            )}
                            {card.price && (
                              <span className="text-xs font-semibold text-gray-900">₹{card.price}</span>
                            )}
                            {card.originalPrice && (
                              <span className="text-xs text-gray-400 line-through">₹{card.originalPrice}</span>
                            )}
                            {card.discount && (
                              <span className="text-xs font-semibold text-green-600">{card.discount} off</span>
                            )}
                            {card.slug ? (
                              <span className="text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-100 font-semibold">
                                Service: {allServices.find(s => s.slug === card.slug)?.title || card.slug}
                              </span>
                            ) : card.targetCategoryId ? (
                              <span className="text-[10px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100 font-semibold">
                                Category: {categories.find(c => String(c.id || c._id) === String(card.targetCategoryId))?.title || "Category"}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCardId(card.id);
                            setCardForm({
                              id: card.id,
                              title: card.title || "",
                              imageUrl: card.imageUrl || "",
                              rating: card.rating || "",
                              reviews: card.reviews || "",
                              price: card.price || "",
                              originalPrice: card.originalPrice || "",
                              discount: card.discount || "",
                              targetCategoryId: card.targetCategoryId || "",
                              slug: card.slug || "",
                              targetServiceId: card.targetServiceId || ""
                            });
                            setIsCardModalOpen(true);
                          }}
                          className="p-2 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                          title="Edit"
                        >
                          <FiEdit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCardFromSection(card.id)}
                          className="p-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                          title="Remove"
                        >
                          <FiTrash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <ZoneTargetSelector
            allZones={categorySectionForm.allZones}
            zoneIds={categorySectionForm.zoneIds}
            onChange={(patch) => setCategorySectionForm((p) => ({ ...p, ...patch }))}
            zonesList={zonesList}
          />
          <div className="flex gap-3 pt-4">
            <button
              onClick={saveCategorySection}
              disabled={isSyncing}
              className={`flex-1 py-3.5 text-white rounded-xl font-semibold transition-all flex items-center justify-center gap-2 shadow-md hover:shadow-lg ${isSyncing ? 'opacity-50 cursor-not-allowed bg-gray-400' : ''}`}
              style={{ backgroundColor: isSyncing ? '#cbd5e1' : '#2874F0' }}
              onMouseEnter={(e) => !isSyncing && (e.target.style.backgroundColor = '#1e5fd4')}
              onMouseLeave={(e) => !isSyncing && (e.target.style.backgroundColor = '#2874F0')}
            >
              {isSyncing ? (
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
              ) : <FiSave className="w-5 h-5" />}
              {isSyncing ? "Saving..." : (editingCategorySectionId ? "Update Section" : "Add Section")}
            </button>
            <button
              onClick={resetCategorySectionForm}
              disabled={isSyncing}
              className="px-6 py-3.5 text-gray-700 rounded-xl font-medium hover:bg-gray-100 transition-all border border-gray-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* Card Modal for Category Sections */}
      <Modal
        isOpen={isCardModalOpen}
        onClose={resetCardForm}
        title={editingCardId ? "Edit Card" : "Add Card"}
      >
        <div className="space-y-4">
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Card Title *</label>
            <input
              value={cardForm.title}
              onChange={(e) => setCardForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
              placeholder="e.g. Salon for Women"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between mb-2 gap-1">
              <label className="block text-base font-bold text-gray-900">Image</label>
              <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-0.5 rounded-full border border-indigo-100">
                Recommended Size: 600 × 450 px (4:3)
              </span>
            </div>
            <div className="space-y-3">
              <input
                type="file"
                accept="image/*,video/*"
                disabled={uploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setUploading(true);
                    setUploadProgress(0);
                    try {
                      const response = await serviceService.uploadImage(file, 'cards', (progress) => {
                        setUploadProgress(progress);
                      });
                      if (response.success) {
                        setCardForm((p) => ({ ...p, imageUrl: response.imageUrl }));
                        toast.success("Media uploaded!");
                      }
                    } catch (error) {
                      console.error('Card upload error:', error);
                      toast.error("Failed to upload media");
                    } finally {
                      setUploading(false);
                      setUploadProgress(0);
                    }
                  }
                }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 file:mr-2 file:py-1 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-primary-50 file:text-primary-700 hover:file:bg-primary-100 disabled:opacity-50 disabled:cursor-not-allowed"
              />
              {uploading && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-blue-600 text-sm font-medium">
                    <div className="flex items-center gap-2">
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                      Uploading...
                    </div>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full bg-blue-100 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-blue-600 h-full transition-all duration-300 ease-out"
                      style={{ width: `${uploadProgress}%` }}
                    ></div>
                  </div>
                </div>
              )}
              {cardForm.imageUrl && !uploading && (
                <div className="relative inline-block group">
                  <img src={cardForm.imageUrl} alt="Preview" className="h-24 w-auto object-cover rounded-lg border border-gray-200 shadow-sm" />
                  <button
                    onClick={() => setCardForm(p => ({ ...p, imageUrl: "" }))}
                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Remove image"
                  >
                    <FiTrash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
            <input
              type="text"
              value={cardForm.imageUrl}
              onChange={(e) => setCardForm((p) => ({ ...p, imageUrl: e.target.value }))}
              className="w-full mt-2 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="Or paste image URL"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Rating (optional)</label>
              <input
                type="text"
                value={cardForm.rating}
                onChange={(e) => setCardForm((p) => ({ ...p, rating: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="e.g. 4.79"
              />
            </div>
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Reviews (optional)</label>
              <input
                type="text"
                value={cardForm.reviews}
                onChange={(e) => setCardForm((p) => ({ ...p, reviews: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="e.g. 3.7M"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Price *</label>
              <input
                type="text"
                value={cardForm.price}
                onChange={(e) => {
                  const newPrice = e.target.value;
                  let newDiscount = cardForm.discount;

                  // Auto-calculate discount
                  if (newPrice && cardForm.originalPrice) {
                    const priceVal = parseFloat(newPrice.toString().replace(/[^0-9.]/g, ''));
                    const originalVal = parseFloat(cardForm.originalPrice.toString().replace(/[^0-9.]/g, ''));

                    if (!isNaN(priceVal) && !isNaN(originalVal) && originalVal > priceVal) {
                      const discountVal = Math.round(((originalVal - priceVal) / originalVal) * 100);
                      newDiscount = `${discountVal}% OFF`;
                    }
                  }

                  setCardForm((p) => ({ ...p, price: newPrice, discount: newDiscount }));
                }}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="e.g. 950"
              />
            </div>
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Original Price (optional)</label>
              <input
                type="text"
                value={cardForm.originalPrice}
                onChange={(e) => {
                  const newOriginalPrice = e.target.value;
                  let newDiscount = cardForm.discount;

                  // Auto-calculate discount
                  if (cardForm.price && newOriginalPrice) {
                    const priceVal = parseFloat(cardForm.price.toString().replace(/[^0-9.]/g, ''));
                    const originalVal = parseFloat(newOriginalPrice.toString().replace(/[^0-9.]/g, ''));

                    if (!isNaN(priceVal) && !isNaN(originalVal) && originalVal > priceVal) {
                      const discountVal = Math.round(((originalVal - priceVal) / originalVal) * 100);
                      newDiscount = `${discountVal}% OFF`;
                    }
                  }

                  setCardForm((p) => ({ ...p, originalPrice: newOriginalPrice, discount: newDiscount }));
                }}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-white"
                placeholder="e.g. 1,038"
              />
            </div>
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Discount (auto)</label>
              <input
                type="text"
                value={cardForm.discount}
                onChange={(e) => setCardForm((p) => ({ ...p, discount: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 transition-all bg-gray-50 text-gray-600"
                placeholder="e.g. 8% OFF"
              />
            </div>
          </div>
          <RedirectionSelector
            categories={categories}
            allServices={allServices}
            targetCategoryId={cardForm.targetCategoryId}
            slug={cardForm.slug}
            targetServiceId={cardForm.targetServiceId}
            onChange={(patch) => setCardForm((p) => ({ ...p, ...patch }))}
            label="Redirect to..."
          />
          <div className="flex gap-3 pt-4">
            <button
              onClick={saveCard}
              disabled={uploading || isSyncing}
              className={`flex-1 py-3.5 text-white rounded-xl font-semibold transition-all flex items-center justify-center gap-2 shadow-md hover:shadow-lg ${(uploading || isSyncing) ? 'opacity-50 cursor-not-allowed bg-gray-400' : ''}`}
              style={{ backgroundColor: (uploading || isSyncing) ? '#cbd5e1' : '#2874F0' }}
            >
              {uploading ? (
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
              ) : <FiSave className="w-5 h-5" />}
              {uploading ? "Uploading..." : (editingCardId ? "Update Card" : "Add Card")}
            </button>
            <button
              onClick={resetCardForm}
              className="px-6 py-3.5 text-gray-700 rounded-xl font-medium hover:bg-gray-100 transition-all border border-gray-200"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>
    </div>
    </fieldset>
  );
};

export default HomePage;

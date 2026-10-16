import React, { useEffect, useMemo, useState } from "react";
import { FiGrid, FiPlus, FiEdit2, FiTrash2, FiSave, FiChevronUp, FiChevronDown, FiMove, FiX } from "react-icons/fi";
import DynamicIcon from "../../../../../components/DynamicIcon";
import { toast } from "react-hot-toast";
import CardShell from "../components/CardShell";
import Modal from "../components/Modal";
import ModeSelector from "../components/ModeSelector";
import { ensureIds, saveCatalog, slugify, toAssetUrl } from "../utils";

import { categoryService, serviceService, professionService, publicCatalogService, categoryTemplateService, zoneService } from "../../../../../services/catalogService";
import { z } from "zod";
import useAdminRole from "../../../hooks/useAdminRole";

// Define Zod schema
const categorySchema = z.object({
  title: z.string().min(2, "Category title must be at least 2 characters").max(50, "Category title cannot exceed 50 characters"),
  slug: z.string().optional(),
  homeIconUrl: z.string().optional(),
  bannerImage: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  homeBadge: z.string().optional(),
  hasSaleBadge: z.boolean(),
  showOnHome: z.boolean(),
  hasBrands: z.boolean().default(true),
  hasSubCategory: z.boolean().default(true),
  hasBrand: z.boolean().default(true),
  categoryType: z.enum(["service", "product"]).default("service"),
  status: z.enum(["active", "inactive", "coming_soon"]).default("active"),
  templateId: z.string().optional().nullable(),
  enableBrands: z.boolean().default(false),
  brandRequired: z.boolean().default(false),
  enableConsultantBooking: z.boolean().default(false),
  enableWarranty: z.boolean().default(false),
  enableMultiVisit: z.boolean().default(false),
  enablePricingMatrix: z.boolean().default(true),
  minWalletBalance: z.number().nonnegative("Minimum wallet balance cannot be negative").optional().default(0),
  minCartAmount: z.number().nonnegative("Minimum cart amount cannot be negative").optional().default(0),
  minCartServiceCharge: z.number().nonnegative("Minimum cart service charge cannot be negative").optional().default(0),
  minCartServiceChargeAdminShare: z.number().nonnegative("Service charge admin share cannot be negative").optional().default(0),
  minCartServiceChargeVendorShare: z.number().nonnegative("Service charge vendor share cannot be negative").optional().default(0),
  sacCode: z.string().optional().nullable(),
});

const CategoriesPage = ({ catalog, setCatalog, selectedZone, zones: propZones = [], filterTemplateId, filterTemplateCode }) => {
  const { canEdit, canDelete } = useAdminRole();
  const [editingId, setEditingId] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [zones, setZones] = useState([]);
  const [form, setForm] = useState({
    title: "",
    slug: "",
    homeIconUrl: "",
    bannerImage: "",
    description: "",
    homeBadge: "",
    hasSaleBadge: false,
    hasBrands: true,
    hasSubCategory: false,
    hasBrand: false,
    templateId: filterTemplateId || "",
    enableBrands: false,
    brandRequired: false,
    enableConsultantBooking: false,
    enableWarranty: false,
    enableMultiVisit: false,
    enablePricingMatrix: true,
    showOnHome: true,
    categoryType: "service",
    professionId: "",
    status: "active",
    allCities: true,        // true = available in all cities
    cityIds: [],            // specific city IDs when allCities is false
    allZones: true,         // true = available in all zones
    zoneIds: [],            // specific zone IDs when allZones is false
    comingSoonZoneIds: [],  // zones where this category is "Coming Soon" (stays active elsewhere)
    isGroupCategory: false, // Group category toggle
    mappedCategories: [],   // IDs of mapped child categories
    minWalletBalance: 0,
    minCartAmount: 0,
    minCartServiceCharge: 0,
    minCartServiceChargeAdminShare: 0,
    minCartServiceChargeVendorShare: 0,
    sacCode: "",
  });
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [showReorderModal, setShowReorderModal] = useState(false);
  const [draggedItem, setDraggedItem] = useState(null);
  const [errors, setErrors] = useState({});

  const [interestedModalOpen, setInterestedModalOpen] = useState(false);
  const [interestedUsers, setInterestedUsers] = useState([]);
  const [interestedCategoryTitle, setInterestedCategoryTitle] = useState("");
  const [loadingInterested, setLoadingInterested] = useState(false);

  const categories = (catalog.categories || []).sort((a, b) => (a.homeOrder || 0) - (b.homeOrder || 0));
  const editing = useMemo(() => categories.find((c) => c.id === editingId) || null, [categories, editingId]);

  const [professions, setProfessions] = useState([]);
  const [fetching, setFetching] = useState(false);
  const [loading, setLoading] = useState(false);

  // Fetch categories & zones from API on mount
  useEffect(() => {
    const fetchCategories = async () => {
      try {
        setFetching(true);
        const params = {};
        if (selectedZone) params.zoneId = selectedZone;

        const response = await categoryService.getAll(params);
        const profRes = await professionService.getAll();
        const tempRes = await categoryTemplateService.getAll();
        const zoneRes = await zoneService.getAll();

        if (profRes.success) {
          setProfessions(profRes.data || []);
        }

        if (tempRes.success) {
          setTemplates(tempRes.templates || []);
        }

        if (zoneRes.success) {
          const fetchedZones = zoneRes.zones || zoneRes.data || [];
          setZones(fetchedZones.length > 0 ? fetchedZones : (propZones || []));
        } else {
          setZones(propZones || []);
        }

        if (response.success && response.categories) {
          // Map backend format to frontend format
          const mappedCategories = response.categories.map(cat => ({
            id: cat.id,
            title: cat.title,
            slug: cat.slug,
            homeIconUrl: cat.homeIconUrl || "",
            bannerImage: cat.bannerImage || "",
            description: cat.description || "",
            homeBadge: cat.homeBadge || "",
            hasSaleBadge: cat.hasSaleBadge || false,
            hasBrands: cat.hasBrands ?? true,
            hasSubCategory: cat.hasSubCategory ?? true,
            hasBrand: cat.hasBrand ?? true,
            templateId: cat.templateId
              ? (typeof cat.templateId === 'object' ? (cat.templateId._id || cat.templateId.id || cat.templateId.toString()) : String(cat.templateId))
              : null,
            enableBrands: cat.enableBrands || false,
            brandRequired: cat.brandRequired || false,
            enableConsultantBooking: cat.enableConsultantBooking || false,
            enableWarranty: cat.enableWarranty || false,
            enableMultiVisit: cat.enableMultiVisit || false,
            enablePricingMatrix: cat.enablePricingMatrix !== false,
            showOnHome: cat.showOnHome !== false,
            categoryType: cat.categoryType || "service",
            vendorId: cat.vendorId || null,
            status: cat.status || "active",
            interestedCount: cat.interestedCount || 0,
            homeOrder: cat.homeOrder || 0,
            cityIds: (cat.cityIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id))),
            zoneIds: (cat.zoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id))),
            comingSoonZoneIds: (cat.comingSoonZoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id))),
            isGroupCategory: cat.isGroupCategory || false,
            mappedCategories: (cat.mappedCategories || []).map(id => typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)),
            minWalletBalance: cat.minWalletBalance || 0,
            minCartAmount: cat.minCartAmount || 0,
            minCartServiceCharge: cat.minCartServiceCharge || 0,
            minCartServiceChargeAdminShare: cat.minCartServiceChargeAdminShare || 0,
            minCartServiceChargeVendorShare: cat.minCartServiceChargeVendorShare || 0,
            sacCode: cat.sacCode || "",
          }));

          // Update catalog with fetched categories
          const next = { ...catalog, categories: mappedCategories };
          setCatalog(next);
          saveCatalog(next); // Also save to localStorage for backward compatibility
        }
      } catch (error) {
        console.error('Failed to fetch categories:', error);
        toast.error('Failed to load categories. Using cached data.');
      } finally {
        setFetching(false);
      }
    };

    fetchCategories();
  }, [filterTemplateId, selectedZone]); // Fetch when template or selectedZone changes

  useEffect(() => {
    if (!editing) {
      setForm({
        title: "",
        slug: "",
        homeIconUrl: "",
        bannerImage: "",
        description: "",
        homeBadge: "",
        hasSaleBadge: false,
        hasBrands: true,
        hasSubCategory: true,
        hasBrand: true,
        templateId: filterTemplateId || "",
        enableBrands: false,
        brandRequired: false,
        enableConsultantBooking: false,
        enableWarranty: false,
        enableMultiVisit: false,
        enablePricingMatrix: true,
        showOnHome: true,
        categoryType: "service",
        professionId: "",
        status: "active",
        allZones: !selectedZone,
        zoneIds: selectedZone ? [selectedZone] : [],
        isGroupCategory: false,
        mappedCategories: [],
        minWalletBalance: 0,
        minCartAmount: 0,
        minCartServiceCharge: 0,
        minCartServiceChargeAdminShare: 0,
        minCartServiceChargeVendorShare: 0,
        sacCode: "",
      });
      return;
    }
    const safe = ensureIds({ ...catalog, categories: [editing] }).categories[0];
    const existingZoneIds = (safe.zoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)));
    setForm({
      title: safe.title || "",
      slug: safe.slug || "",
      homeIconUrl: safe.homeIconUrl || "",
      bannerImage: safe.bannerImage || "",
      description: safe.description || "",
      homeBadge: safe.homeBadge || "",
      hasSaleBadge: Boolean(safe.hasSaleBadge),
      hasBrands: safe.hasBrands ?? true,
      hasSubCategory: safe.hasSubCategory ?? true,
      hasBrand: safe.hasBrand ?? true,
      templateId: safe.templateId || filterTemplateId || "",
      enableBrands: safe.enableBrands || false,
      brandRequired: safe.brandRequired || false,
      enableConsultantBooking: safe.enableConsultantBooking || false,
      enableWarranty: safe.enableWarranty || false,
      enableMultiVisit: safe.enableMultiVisit || false,
      enablePricingMatrix: safe.enablePricingMatrix !== false,
      showOnHome: safe.showOnHome !== false,
      categoryType: safe.categoryType || "service",
      professionId: "",
      status: safe.status || "active",
      allZones: existingZoneIds.length === 0,
      zoneIds: existingZoneIds.length > 0 ? existingZoneIds : (selectedZone ? [selectedZone] : []),
      comingSoonZoneIds: (safe.comingSoonZoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id))),
      isGroupCategory: safe.isGroupCategory || false,
      mappedCategories: (safe.mappedCategories || []).map(id => typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)),
      minWalletBalance: safe.minWalletBalance || 0,
      minCartAmount: safe.minCartAmount || 0,
      minCartServiceCharge: safe.minCartServiceCharge || 0,
      minCartServiceChargeAdminShare: safe.minCartServiceChargeAdminShare || 0,
      minCartServiceChargeVendorShare: safe.minCartServiceChargeVendorShare || 0,
      sacCode: safe.sacCode || "",
    });
  }, [editing, selectedZone]);

  const [isModalOpen, setIsModalOpen] = useState(false);

  const reset = () => {
    setEditingId(null);
    setErrors({});
    setForm({
      title: "",
      slug: "",
      homeIconUrl: "",
      bannerImage: "",
      description: "",
      homeBadge: "",
      hasSaleBadge: false,
      hasBrands: true,
      hasSubCategory: true,
      hasBrand: true,
      templateId: filterTemplateId || "",
      enableBrands: false,
      brandRequired: false,
      enableConsultantBooking: false,
      enableWarranty: false,
      enableMultiVisit: false,
      enablePricingMatrix: true,
      showOnHome: true,
      categoryType: "service",
      professionId: "",
      status: "active",
      allZones: !selectedZone,
      zoneIds: selectedZone ? [selectedZone] : [],
      isGroupCategory: false,
      mappedCategories: [],
      minWalletBalance: 0,
      minCartAmount: 0,
      minCartServiceCharge: 0,
      minCartServiceChargeAdminShare: 0,
      minCartServiceChargeVendorShare: 0,
      sacCode: "",
    });
    setIsModalOpen(false);
  };

  const handleShowInterested = async (categoryId) => {
    try {
      setLoadingInterested(true);
      setInterestedModalOpen(true);
      setInterestedUsers([]);

      const response = await categoryService.getInterestedUsers(categoryId);
      if (response.success) {
        setInterestedUsers(response.interestedUsers || []);
        setInterestedCategoryTitle(response.categoryTitle || "Category");
      } else {
        toast.error(response.message || "Failed to load interested users");
      }
    } catch (error) {
      console.error("Fetch interested users error:", error);
      toast.error("Failed to fetch interested users");
    } finally {
      setLoadingInterested(false);
    }
  };

  const upsert = async () => {
    // Defensive string handling
    const titleVal = (form.title || '').trim();
    const homeIconUrlVal = (form.homeIconUrl || '').trim();
    const homeBadgeVal = (form.homeBadge || '').trim();

    // Clear previous errors
    setErrors({});

    if (!titleVal || titleVal.length < 2) {
      setErrors(p => ({ ...p, title: 'Category title must be at least 2 characters' }));
      toast.error('Category title must be at least 2 characters');
      return;
    }

    // Validate form with Zod
    const validationResult = categorySchema.safeParse({
      title: titleVal,
      slug: slugify(titleVal),
      homeIconUrl: homeIconUrlVal,
      bannerImage: form.bannerImage || null,
      description: form.description || null,
      homeBadge: homeBadgeVal,
      hasSaleBadge: Boolean(form.hasSaleBadge),
      hasBrands: Boolean(form.hasBrands),
      hasSubCategory: Boolean(form.hasSubCategory),
      hasBrand: Boolean(form.hasBrand),
      showOnHome: Boolean(form.showOnHome),
      categoryType: form.categoryType || 'service',
      status: form.status || 'active',
      templateId: form.templateId || null,
      enableBrands: Boolean(form.enableBrands),
      brandRequired: Boolean(form.brandRequired),
      enableConsultantBooking: Boolean(form.enableConsultantBooking),
      enableWarranty: Boolean(form.enableWarranty),
      enableMultiVisit: Boolean(form.enableMultiVisit),
      enablePricingMatrix: Boolean(form.enablePricingMatrix),
      minWalletBalance: Number(form.minWalletBalance) || 0,
      minCartAmount: Number(form.minCartAmount) || 0,
      minCartServiceCharge: Number(form.minCartServiceCharge) || 0,
      minCartServiceChargeAdminShare: Number(form.minCartServiceChargeAdminShare) || 0,
      minCartServiceChargeVendorShare: Number(form.minCartServiceChargeVendorShare) || 0,
      sacCode: form.sacCode || null,
    });

    if (!validationResult.success) {
      const fieldErrors = {};
      validationResult.error.errors.forEach(err => {
        const path = err.path[0];
        if (path) {
          fieldErrors[path] = err.message;
        }
      });
      setErrors(fieldErrors);
      const firstError = validationResult.error.errors[0];
      toast.error(firstError.message);
      return;
    }

    const { title, slug, homeIconUrl, bannerImage, description, homeBadge, hasSaleBadge, hasBrands, hasSubCategory, hasBrand, templateId, enableBrands, brandRequired, enableConsultantBooking, enableWarranty, enableMultiVisit, enablePricingMatrix, showOnHome, categoryType, status, minWalletBalance, minCartAmount, minCartServiceCharge, minCartServiceChargeAdminShare, minCartServiceChargeVendorShare, sacCode } = validationResult.data;

    // Admin Share + Vendor Share must equal the total service charge whenever a charge is set —
    // mirrors the server-side validateMinCartShareSplit guard in categoryController.js.
    if (minCartServiceCharge > 0 && Math.abs(minCartServiceChargeAdminShare + minCartServiceChargeVendorShare - minCartServiceCharge) > 0.01) {
      toast.error(`Admin Share (₹${minCartServiceChargeAdminShare}) + Vendor Share (₹${minCartServiceChargeVendorShare}) must equal the Minimum Cart Service Charge (₹${minCartServiceCharge})`);
      return;
    }

    // Empty zone list means "all zones", so a category whose zones all became Coming Soon would silently go global.
    if (!form.allZones && (form.zoneIds || []).length === 0 && (form.comingSoonZoneIds || []).length > 0 && !selectedZone) {
      toast.error('Pick at least one Active zone (or tick Global / All Zones). The zones marked Coming Soon are separate.');
      return;
    }

    try {
      setLoading(true);

      // Determine homeOrder for new categories
      let homeOrder = 0;
      if (editingId && editingId.startsWith('ucat-')) {
        // New category - find the highest order and add 1
        const maxOrder = Math.max(...categories.map(c => c.homeOrder || 0), 0);
        homeOrder = maxOrder + 1;
      } else if (editingId) {
        // Existing category - keep current order
        const existingCategory = categories.find(c => c.id === editingId);
        homeOrder = existingCategory?.homeOrder || 0;
      } else {
        // New category (fallback)
        const maxOrder = Math.max(...categories.map(c => c.homeOrder || 0), 0);
        homeOrder = maxOrder + 1;
      }

      // Determine zoneIds from form
      let finalZoneIds = form.allZones ? [] : (form.zoneIds || []);
      if (selectedZone && !form.allZones && finalZoneIds.length === 0) {
        finalZoneIds = [selectedZone];
      }

      const categoryData = {
        title,
        slug,
        homeIconUrl: homeIconUrl || null,
        bannerImage: bannerImage || null,
        description: (description || '').trim() || null,
        homeBadge: homeBadge || null,
        hasSaleBadge,
        hasBrands,
        hasSubCategory,
        hasBrand,
        templateId: templateId || null,
        enableBrands: Boolean(enableBrands),
        brandRequired: Boolean(brandRequired),
        enableConsultantBooking: Boolean(enableConsultantBooking),
        enableWarranty: Boolean(enableWarranty),
        enableMultiVisit: Boolean(enableMultiVisit),
        enablePricingMatrix: Boolean(enablePricingMatrix),
        showOnHome,
        homeOrder,
        categoryType,
        status,
        cityIds: [],
        updateCityIds: [],
        zoneIds: finalZoneIds,
        updateZoneIds: finalZoneIds,
        comingSoonZoneIds: form.comingSoonZoneIds || [],
        isGroupCategory: Boolean(form.isGroupCategory),
        mappedCategories: form.isGroupCategory ? (form.mappedCategories || []) : [],
        minWalletBalance: Number(minWalletBalance) || 0,
        minCartAmount: Number(minCartAmount) || 0,
        minCartServiceCharge: Number(minCartServiceCharge) || 0,
        minCartServiceChargeAdminShare: Number(minCartServiceChargeAdminShare) || 0,
        minCartServiceChargeVendorShare: Number(minCartServiceChargeVendorShare) || 0,
        sacCode: sacCode || null,
      };


      const mapSavedCategory = (cat) => {
        // Merge with existing local category to preserve fields missing from API response
        const existing = categories.find(c => c.id === (cat.id || String(cat._id)));
        return {
          id: cat.id || String(cat._id),
          title: cat.title || existing?.title || "",
          slug: cat.slug || existing?.slug || "",
          homeIconUrl: cat.homeIconUrl ?? existing?.homeIconUrl ?? "",
          bannerImage: cat.bannerImage ?? existing?.bannerImage ?? "",
          description: cat.description ?? existing?.description ?? "",
          homeBadge: cat.homeBadge ?? existing?.homeBadge ?? "",
          hasSaleBadge: cat.hasSaleBadge !== undefined ? cat.hasSaleBadge : (existing?.hasSaleBadge || false),
          hasBrands: cat.hasBrands !== undefined ? cat.hasBrands : (existing?.hasBrands ?? true),
          hasSubCategory: cat.hasSubCategory !== undefined ? cat.hasSubCategory : (existing?.hasSubCategory ?? true),
          hasBrand: cat.hasBrand !== undefined ? cat.hasBrand : (existing?.hasBrand ?? true),
          templateId: cat.templateId !== undefined ? cat.templateId : (existing?.templateId || null),
          enableBrands: cat.enableBrands !== undefined ? cat.enableBrands : (existing?.enableBrands || false),
          brandRequired: cat.brandRequired !== undefined ? cat.brandRequired : (existing?.brandRequired || false),
          enableConsultantBooking: cat.enableConsultantBooking !== undefined ? cat.enableConsultantBooking : (existing?.enableConsultantBooking || false),
          enableWarranty: cat.enableWarranty !== undefined ? cat.enableWarranty : (existing?.enableWarranty || false),
          enableMultiVisit: cat.enableMultiVisit !== undefined ? cat.enableMultiVisit : (existing?.enableMultiVisit || false),
          enablePricingMatrix: cat.enablePricingMatrix !== undefined ? cat.enablePricingMatrix : (existing?.enablePricingMatrix !== false),
          showOnHome: cat.showOnHome !== undefined ? cat.showOnHome !== false : (existing?.showOnHome !== false),
          homeOrder: cat.homeOrder ?? existing?.homeOrder ?? 0,
          categoryType: cat.categoryType || existing?.categoryType || "service",
          vendorId: cat.vendorId ?? existing?.vendorId ?? null,
          status: cat.status || existing?.status || "active",
          interestedCount: cat.interestedCount ?? existing?.interestedCount ?? 0,
          cityIds: (cat.cityIds || []).filter(Boolean).map(id => typeof id === 'object' ? (id._id || String(id)) : String(id)),
          zoneIds: form.allZones ? [] : ((cat.zoneIds && cat.zoneIds.length > 0) ? cat.zoneIds : (categoryData.zoneIds || [])).filter(Boolean).map(id => typeof id === 'object' ? (id._id || String(id)) : String(id)),
          comingSoonZoneIds: ((cat.comingSoonZoneIds !== undefined ? cat.comingSoonZoneIds : (categoryData.comingSoonZoneIds || []))).filter(Boolean).map(id => typeof id === 'object' ? (id._id || String(id)) : String(id)),
          isGroupCategory: cat.isGroupCategory !== undefined ? cat.isGroupCategory : (existing?.isGroupCategory || false),
          mappedCategories: (cat.mappedCategories || existing?.mappedCategories || []).map(id => typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)),
          minWalletBalance: cat.minWalletBalance !== undefined ? cat.minWalletBalance : (existing?.minWalletBalance || 0),
          minCartAmount: cat.minCartAmount !== undefined ? cat.minCartAmount : (existing?.minCartAmount || 0),
          minCartServiceCharge: cat.minCartServiceCharge !== undefined ? cat.minCartServiceCharge : (existing?.minCartServiceCharge || 0),
          minCartServiceChargeAdminShare: cat.minCartServiceChargeAdminShare !== undefined ? cat.minCartServiceChargeAdminShare : (existing?.minCartServiceChargeAdminShare || 0),
          minCartServiceChargeVendorShare: cat.minCartServiceChargeVendorShare !== undefined ? cat.minCartServiceChargeVendorShare : (existing?.minCartServiceChargeVendorShare || 0),
          sacCode: cat.sacCode ?? existing?.sacCode ?? "",
        };
      };


      let savedCategory;
      if (editingId && editingId.startsWith('ucat-')) {
        const response = await categoryService.create(categoryData);
        if (response.success) {
          savedCategory = mapSavedCategory(response.category);
        } else {
          throw new Error(response.message || 'Failed to create category');
        }
      } else if (editingId) {
        const response = await categoryService.update(editingId, categoryData);
        if (response.success) {
          savedCategory = mapSavedCategory(response.category);
        } else {
          throw new Error(response.message || 'Failed to update category');
        }
      } else {
        const response = await categoryService.create(categoryData);
        if (response.success) {
          savedCategory = mapSavedCategory(response.category);
        } else {
          throw new Error(response.message || 'Failed to create category');
        }
      }

      // Link to Profession if selected
      if (form.professionId && savedCategory) {
        const prof = professions.find(p => (p.id || p._id) === form.professionId);
        if (prof) {
          const catIds = prof.categories ? prof.categories.map(c => c._id || c) : [];
          if (!catIds.includes(savedCategory.id)) {
            await professionService.update(prof.id || prof._id, {
              categories: [...catIds, savedCategory.id]
            });
            setProfessions(professions.map(p => (p.id || p._id) === form.professionId ? { ...p, categories: [...catIds, savedCategory.id] } : p));
          }
        }
      }

      // Update local state
      const next = ensureIds(catalog);
      const exists = next.categories.find((c) => c.id === editingId || c.id === savedCategory.id);

      if (exists && editingId) {
        next.categories = next.categories.map((c) =>
          (c.id === editingId || c.id === savedCategory.id) ? savedCategory : c
        );
      } else {
        next.categories = [...next.categories, savedCategory];
      }

      setCatalog(next);
      saveCatalog(next);
      publicCatalogService.invalidateCache();

      // Refetch updated categories from API to ensure DB state sync
      try {
        const freshParams = {};
        if (selectedZone) freshParams.zoneId = selectedZone;
        const freshRes = await categoryService.getAll(freshParams);
        if (freshRes.success && freshRes.categories) {
          const freshMapped = freshRes.categories.map(cat => ({
            id: cat.id,
            title: cat.title,
            slug: cat.slug,
            homeIconUrl: cat.homeIconUrl || "",
            bannerImage: cat.bannerImage || "",
            description: cat.description || "",
            homeBadge: cat.homeBadge || "",
            hasSaleBadge: cat.hasSaleBadge || false,
            hasBrands: cat.hasBrands ?? true,
            hasSubCategory: cat.hasSubCategory ?? true,
            hasBrand: cat.hasBrand ?? true,
            templateId: cat.templateId
              ? (typeof cat.templateId === 'object' ? (cat.templateId._id || cat.templateId.id || cat.templateId.toString()) : String(cat.templateId))
              : null,
            enableBrands: cat.enableBrands || false,
            brandRequired: cat.brandRequired || false,
            enableConsultantBooking: cat.enableConsultantBooking || false,
            enableWarranty: cat.enableWarranty || false,
            enableMultiVisit: cat.enableMultiVisit || false,
            enablePricingMatrix: cat.enablePricingMatrix !== false,
            showOnHome: cat.showOnHome !== false,
            categoryType: cat.categoryType || "service",
            vendorId: cat.vendorId || null,
            status: cat.status || "active",
            interestedCount: cat.interestedCount || 0,
            homeOrder: cat.homeOrder || 0,
            cityIds: (cat.cityIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id))),
            zoneIds: (cat.zoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id))),
            comingSoonZoneIds: (cat.comingSoonZoneIds || []).filter(Boolean).map(id => (typeof id === 'object' ? (id._id || id.id || String(id)) : String(id))),
            isGroupCategory: cat.isGroupCategory || false,
            mappedCategories: (cat.mappedCategories || []).map(id => typeof id === 'object' ? (id._id || id.id || String(id)) : String(id)),
            minWalletBalance: cat.minWalletBalance || 0,
            minCartAmount: cat.minCartAmount || 0,
            minCartServiceCharge: cat.minCartServiceCharge || 0,
            minCartServiceChargeAdminShare: cat.minCartServiceChargeAdminShare || 0,
            minCartServiceChargeVendorShare: cat.minCartServiceChargeVendorShare || 0,
            sacCode: cat.sacCode || "",
          }));
          const freshNext = { ...catalog, categories: freshMapped };
          setCatalog(freshNext);
          saveCatalog(freshNext);
        }
      } catch (rErr) {
        console.error('Refetch categories post update error:', rErr);
      }

      toast.success(editingId ? "Category updated successfully" : "Category created successfully");
      reset();
    } catch (error) {
      console.error('Upsert category error:', error);
      const apiMessage = error.response?.data?.message;
      toast.error(apiMessage || error.message || 'Failed to save category');
    } finally {
      setLoading(false);
    }
  };

  const remove = async (id) => {
    if (!window.confirm("Delete this category?")) return;

    if (id.startsWith('ucat-')) {
      const next = { ...catalog, categories: categories.filter((c) => c.id !== id) };
      setCatalog(next);
      saveCatalog(next);
      publicCatalogService.invalidateCache();
      if (editingId === id) reset();
      return;
    }

    try {
      setLoading(true);
      const response = await categoryService.delete(id);

      if (response.success) {
        const next = { ...catalog, categories: categories.filter((c) => c.id !== id) };
        setCatalog(next);
        saveCatalog(next);
        publicCatalogService.invalidateCache();
        if (editingId === id) reset();
        toast.success("Category deleted successfully");
      } else {
        throw new Error(response.message || 'Failed to delete category');
      }
    } catch (error) {
      console.error('Delete category error:', error);
      toast.error(error.message || 'Failed to delete category. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (categoryId, newStatus) => {
    try {
      const category = categories.find(c => c.id === categoryId);
      if (!category) return;

      // Status-only update. updateCityIds is deliberately omitted: the API overwrites
      // category.cityIds whenever the field is present, so sending a fallback here
      // would silently clear the category's city assignments.
      const response = await categoryService.update(categoryId, {
        status: newStatus
      });

      if (response.success) {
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

  const moveCategoryUp = async (categoryId, currentIndex) => {
    if (currentIndex === 0) return;

    try {
      setLoading(true);
      const category = categories[currentIndex];
      const previousCategory = categories[currentIndex - 1];

      await categoryService.updateOrder(category.id, currentIndex - 1);
      await categoryService.updateOrder(previousCategory.id, currentIndex);

      const updatedCategories = [...categories];
      [updatedCategories[currentIndex], updatedCategories[currentIndex - 1]] =
        [updatedCategories[currentIndex - 1], updatedCategories[currentIndex]];

      setCatalog(prev => ({ ...prev, categories: updatedCategories }));
      saveCatalog({ ...catalog, categories: updatedCategories });
      publicCatalogService.invalidateCache();

      toast.success("Category moved up successfully");
    } catch (error) {
      console.error('Move category up error:', error);
      toast.error('Failed to reorder category');
    } finally {
      setLoading(false);
    }
  };

  const moveCategoryDown = async (categoryId, currentIndex) => {
    if (currentIndex === categories.length - 1) return;

    try {
      setLoading(true);
      const category = categories[currentIndex];
      const nextCategory = categories[currentIndex + 1];

      await categoryService.updateOrder(category.id, currentIndex + 1);
      await categoryService.updateOrder(nextCategory.id, currentIndex);

      const updatedCategories = [...categories];
      [updatedCategories[currentIndex], updatedCategories[currentIndex + 1]] =
        [updatedCategories[currentIndex + 1], updatedCategories[currentIndex]];

      setCatalog(prev => ({ ...prev, categories: updatedCategories }));
      saveCatalog({ ...catalog, categories: updatedCategories });
      publicCatalogService.invalidateCache();

      toast.success("Category moved down successfully");
    } catch (error) {
      console.error('Move category down error:', error);
      toast.error('Failed to reorder category');
    } finally {
      setLoading(false);
    }
  };

  const handleDragStart = (e, index) => {
    setDraggedItem(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e, dropIndex) => {
    e.preventDefault();
    const draggedIndex = draggedItem;

    if (draggedIndex === null || draggedIndex === dropIndex) {
      setDraggedItem(null);
      return;
    }

    const newCategories = [...categories];
    const [draggedCategory] = newCategories.splice(draggedIndex, 1);
    newCategories.splice(dropIndex, 0, draggedCategory);

    const bulkUpdates = newCategories.map((cat, index) =>
      categoryService.updateOrder(cat.id, index)
    );

    Promise.all(bulkUpdates)
      .then(() => {
        setCatalog(prev => ({ ...prev, categories: newCategories }));
        saveCatalog({ ...catalog, categories: newCategories });
        publicCatalogService.invalidateCache();
        toast.success("Categories reordered successfully");
      })
      .catch((error) => {
        console.error('Bulk reorder error:', error);
        toast.error('Failed to reorder categories');
      })
      .finally(() => {
        setDraggedItem(null);
      });
  };

  const handleDragEnd = () => {
    setDraggedItem(null);
  };

  // Filter categories strictly by template ID if provided (checking both templateId and template fields), excluding group categories
  let filteredCategories = categories.filter(c => c.isGroupCategory !== true);
  if (filterTemplateId) {
    const filterIdStr = String(filterTemplateId);
    filteredCategories = filteredCategories.filter(c => {
      const tId = c.templateId || c.template;
      if (!tId) return false;
      const catTemplateId = typeof tId === 'object'
        ? String(tId._id || tId.id || tId.toString())
        : String(tId);
      return catTemplateId === filterIdStr;
    });
  }
  if (selectedZone) {
    filteredCategories = filteredCategories.filter(c => {
      if (!c.zoneIds || c.zoneIds.length === 0) return true;
      return c.zoneIds.some(id => String(id) === String(selectedZone) || String(id._id) === String(selectedZone));
    });
  }

  return (
    <div className="space-y-6">
      <CardShell icon={FiGrid}>
        {fetching && (
          <div className="text-center py-4 text-gray-500">Loading categories...</div>
        )}



        <div className="flex items-center justify-between mb-4">
          <div className="text-sm text-gray-600">{filteredCategories.length} categories</div>
          <div className="flex items-center gap-2">
            {canEdit && (
              <>
                <button
                  onClick={() => setShowReorderModal(true)}
                  disabled={categories.length < 2}
                  className="px-4 py-2 bg-purple-600 text-white rounded-lg font-semibold transition-all flex items-center gap-2 shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <FiMove className="w-4 h-4" />
                  <span>Reorder</span>
                </button>
                <button
                  onClick={() => {
                    setEditingId(null);
                    setForm({
                      title: "",
                      slug: "",
                      homeIconUrl: "",
                      bannerImage: "",
                      description: "",
                      homeBadge: "",
                      hasSaleBadge: false,
                      hasBrands: true,
                      hasSubCategory: true,
                      hasBrand: true,
                      templateId: filterTemplateId || "",
                      enableBrands: false,
                      brandRequired: false,
                      enableConsultantBooking: false,
                      enableWarranty: false,
                      enableMultiVisit: false,
                      enablePricingMatrix: true,
                      showOnHome: true,
                      categoryType: "service",
                      professionId: "",
                      status: "active",
                      allZones: !selectedZone,
                      zoneIds: selectedZone ? [selectedZone] : [],
                      isGroupCategory: false,
                      mappedCategories: [],
                      minWalletBalance: 0,
                      minCartAmount: 0,
                      minCartServiceCharge: 0,
                      minCartServiceChargeAdminShare: 0,
                      minCartServiceChargeVendorShare: 0,
                      sacCode: "",
                    });
                    setIsModalOpen(true);
                  }}
                  className="px-4 py-2 text-white rounded-lg font-semibold transition-all flex items-center gap-2 shadow-md hover:shadow-lg relative z-10"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    backgroundColor: '#2874F0',
                    border: 'none',
                    cursor: 'pointer'
                  }}
                  onMouseEnter={(e) => e.target.style.backgroundColor = '#1e5fd4'}
                  onMouseLeave={(e) => e.target.style.backgroundColor = '#2874F0'}
                >
                  <FiPlus className="w-4 h-4" style={{ display: 'block', color: '#ffffff' }} />
                  <span>Add Category</span>
                </button>
              </>
            )}
          </div>
        </div>

        {filteredCategories.length === 0 ? (
          <div className="text-center py-8 text-gray-500">
            {selectedZone ? 'No categories for this zone. Try "All Zones" or add one.' : 'No categories yet'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b-2 border-gray-200">
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-12">#</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700 w-20">Icon</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Name</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Zones</th>
                  <th className="text-left py-3 px-4 text-sm font-bold text-gray-700">Badge</th>
                  <th className="text-center py-3 px-4 text-sm font-bold text-gray-700 w-20">
                    Order
                    {canEdit && (
                      <button
                        onClick={() => setShowReorderModal(true)}
                        className="ml-2 text-purple-600 hover:text-purple-800 text-xs"
                        title="Bulk reorder"
                      >
                        <FiMove className="w-3 h-3 inline" />
                      </button>
                    )}
                  </th>
                  <th className="text-center py-3 px-4 text-sm font-bold text-gray-700 w-32">Status</th>
                  <th className="text-center py-3 px-4 text-sm font-bold text-gray-700 w-32">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredCategories.map((c, idx) => (
                  <tr key={c.id} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                    <td className="py-4 px-4 text-sm font-semibold text-gray-600">{idx + 1}</td>
                    <td className="py-4 px-4">
                      <div className="flex justify-center">
                        {c.homeIconUrl ? (
                          <DynamicIcon icon={c.homeIconUrl} alt={c.title} className="h-10 w-10 object-contain rounded bg-gray-50 border border-gray-100" />
                        ) : (
                          <div className="h-10 w-10 rounded bg-gray-50 border border-gray-100 flex items-center justify-center">
                            <span className="text-xs text-gray-400">No icon</span>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      <div className="flex flex-col">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-gray-900">{c.title || "Untitled"}</span>
                          {c.vendorId && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-600 text-white shadow-sm" title={c.vendorId.name || 'Vendor'}>
                              {c.vendorId.businessName || c.vendorId.name || 'Vendor Created'}
                            </span>
                          )}
                          {c.isGroupCategory && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-orange-500 text-white shadow-sm">
                              <svg className="w-2.5 h-2.5" fill="currentColor" viewBox="0 0 20 20"><path d="M5 3a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 00-2-2H5zM5 11a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2v-2a2 2 0 00-2-2H5zM11 5a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V5zM14 11a1 1 0 011 1v1h1a1 1 0 110 2h-1v1a1 1 0 11-2 0v-1h-1a1 1 0 110-2h1v-1a1 1 0 011-1z" /></svg>
                              Group ({(c.mappedCategories || []).length})
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    {/* Zones column */}
                    <td className="py-4 px-4">
                      <div className="flex flex-wrap gap-1 max-w-[160px]">
                        {(!c.zoneIds || c.zoneIds.length === 0)
                          ? <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-green-100 text-green-700 border border-green-200">Global (All Zones)</span>
                          : c.zoneIds.filter(Boolean).map(zid => {
                            const idStr = typeof zid === 'object' ? (zid._id || zid.id || String(zid)) : String(zid);
                            const availableZones = zones.length > 0 ? zones : propZones;
                            const zoneObj = availableZones.find(z => String(z._id || z.id) === idStr) || (typeof zid === 'object' ? zid : null);
                            return (
                              <span key={idStr} className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-700 border border-purple-200">
                                {zoneObj?.name || `Zone (${idStr.slice(-4)})`}
                              </span>
                            );
                          })
                        }
                        {(c.comingSoonZoneIds || []).filter(Boolean).map(zid => {
                          const idStr = typeof zid === 'object' ? (zid._id || zid.id || String(zid)) : String(zid);
                          const availableZones = zones.length > 0 ? zones : propZones;
                          const zoneObj = availableZones.find(z => String(z._id || z.id) === idStr);
                          return (
                            <span key={`cs-${idStr}`} className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                              Coming soon: {zoneObj?.name || `Zone (${idStr.slice(-4)})`}
                            </span>
                          );
                        })}
                      </div>
                    </td>
                    <td className="py-4 px-4">
                      {c.homeBadge ? (
                        <span className="inline-block px-2 py-1 text-xs font-semibold bg-blue-100 text-blue-700 rounded">{c.homeBadge}</span>
                      ) : (
                        <span className="text-sm text-gray-400">—</span>
                      )}
                      {(c.hasSubCategory || c.hasBrand) && (
                        <div className="mt-1 flex flex-col gap-1">
                          {c.hasSubCategory && (
                            <span className="inline-block px-2 py-0.5 text-[9px] font-semibold rounded uppercase tracking-wider bg-purple-100 text-purple-700">
                              Subcategory
                            </span>
                          )}
                          {c.hasBrand && (
                            <span className="inline-block px-2 py-0.5 text-[9px] font-semibold rounded uppercase tracking-wider bg-indigo-100 text-indigo-700">
                              Brand
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-4 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {canEdit && (
                          <button
                            onClick={() => moveCategoryUp(c.id, idx)}
                            disabled={idx === 0 || loading}
                            className="p-1 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                            title="Move Up"
                          >
                            <FiChevronUp className="w-4 h-4" />
                          </button>
                        )}
                        <span className="text-xs font-semibold text-gray-600 mx-1">{idx + 1}</span>
                        {canEdit && (
                          <button
                            onClick={() => moveCategoryDown(c.id, idx)}
                            disabled={idx === categories.length - 1 || loading}
                            className="p-1 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                            title="Move Down"
                          >
                            <FiChevronDown className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-4 px-4 text-center">
                      <select
                        value={c.status || "active"}
                        onChange={(e) => handleStatusChange(c.id, e.target.value)}
                        disabled={!canEdit}
                        className={`px-2 py-1 text-xs font-bold rounded border border-transparent focus:outline-none focus:ring-2 focus:ring-offset-2 ${!canEdit ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'} ${c.status === "active" ? "bg-green-500 text-white focus:ring-green-500" :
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
                          onClick={() => handleShowInterested(c.id)}
                          className="text-[10px] text-blue-600 hover:text-blue-800 hover:underline mt-1 font-bold block mx-auto cursor-pointer focus:outline-none"
                        >
                          {c.interestedCount || 0} Interested
                        </button>
                      )}
                    </td>
                    <td className="py-4 px-4">
                      <div className="flex items-center justify-center gap-2">
                        {canEdit && (
                          <button
                            onClick={() => {
                              setEditingId(c.id);
                              setIsModalOpen(true);
                            }}
                            className="p-2 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"
                            title="Edit"
                          >
                            <FiEdit2 className="w-4 h-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            onClick={() => remove(c.id)}
                            className="p-2 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors"
                            title="Delete"
                          >
                            <FiTrash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardShell>

      <Modal
        isOpen={isModalOpen}
        onClose={reset}
        title={editing ? "Edit Category" : "Add Category"}
      >


        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-base font-bold text-gray-900">Title</label>
              <span className={`text-xs ${form.title?.length >= 50 ? 'text-red-500 font-bold' : 'text-gray-400'}`}>
                {form.title?.length || 0}/50
              </span>
            </div>
            <input
              maxLength={50}
              value={form.title}
              onChange={(e) => {
                const title = e.target.value.replace(/[^a-zA-Z0-9\s&/.-]/g, '').slice(0, 50);
                setForm((p) => ({ ...p, title, slug: slugify(title) }));
              }}
              placeholder="e.g. Electricity, Salon for Women"
              className={`w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 ${errors.title ? 'border-red-500 focus:ring-red-500' : 'border-gray-300 focus:ring-primary-500'}`}
            />
            {errors.title && (
              <p className="text-xs text-red-500 mt-1 font-semibold">{errors.title}</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">Category Icon / Image</label>
            <div className={`flex items-center gap-4 bg-gray-50 p-3.5 rounded-xl border ${errors.homeIconUrl ? 'border-red-500' : 'border-gray-200'}`}>
              <div className="h-16 w-16 bg-white rounded-lg border border-gray-200 flex items-center justify-center overflow-hidden shrink-0">
                {form.homeIconUrl ? (
                  <DynamicIcon icon={form.homeIconUrl} alt="Preview" className="w-full h-full object-contain p-1" />
                ) : (
                  <div className="text-gray-400 text-xs font-semibold">No Image</div>
                )}
              </div>
              <div className="flex-1">
                <input
                  type="file"
                  accept="image/*,.svg"
                  disabled={uploadingIcon}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setUploadingIcon(true);
                      try {
                        const categorySlug = form.slug || form.title?.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
                        const folder = `Doormeets/${categorySlug}/icons`;
                        const response = await serviceService.uploadImage(file, folder);
                        if (response.success && response.imageUrl) {
                          setForm((p) => ({ ...p, homeIconUrl: response.imageUrl }));
                          setErrors(p => ({ ...p, homeIconUrl: undefined }));
                          toast.success("Icon uploaded successfully");
                        } else {
                          toast.error("Upload failed");
                        }
                      } catch (error) {
                        toast.error("Failed to upload image");
                      } finally {
                        setUploadingIcon(false);
                      }
                    }
                  }}
                  className="w-full text-xs text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                />
                <p className="text-[10px] text-gray-400 mt-1">Recommended size: 256 × 256 px (1:1). PNG, JPG, SVG up to 2MB.</p>
              </div>
            </div>
            {errors.homeIconUrl && (
              <p className="text-xs text-red-500 mt-1 font-semibold">{errors.homeIconUrl}</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">Banner / Cover Image (for category page)</label>
            <div className="flex items-center gap-4 bg-gray-50 p-3.5 rounded-xl border border-gray-200">
              <div className="h-16 w-24 bg-white rounded-lg border border-gray-200 flex items-center justify-center overflow-hidden shrink-0">
                {form.bannerImage ? (
                  <img src={toAssetUrl(form.bannerImage)} alt="Banner Preview" className="w-full h-full object-cover" />
                ) : (
                  <div className="text-gray-400 text-xs font-semibold text-center">No Banner</div>
                )}
              </div>
              <div className="flex-1">
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingBanner}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setUploadingBanner(true);
                      try {
                        const categorySlug = form.slug || form.title?.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
                        const folder = `Doormeets/${categorySlug}/banners`;
                        const response = await serviceService.uploadImage(file, folder);
                        if (response.success && response.imageUrl) {
                          setForm((p) => ({ ...p, bannerImage: response.imageUrl }));
                          toast.success("Banner image uploaded successfully");
                        } else {
                          toast.error("Upload failed");
                        }
                      } catch (error) {
                        toast.error("Failed to upload banner image");
                      } finally {
                        setUploadingBanner(false);
                      }
                    }
                  }}
                  className="w-full text-xs text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-purple-50 file:text-purple-700 hover:file:bg-purple-100 cursor-pointer"
                />
                <p className="text-[10px] text-gray-500 mt-1">Recommended size: 1000 × 400 px. Shown as cover on category page.</p>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">Description (shown on category page)</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="e.g. Our painting services provide premium quality with certified experts..."
              rows={3}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 resize-none text-sm"
            />
          </div>

          {!filterTemplateId && (
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Category Template</label>
              <select
                value={form.templateId}
                onChange={(e) => setForm((p) => ({ ...p, templateId: e.target.value }))}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg bg-white text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                <option value="">-- No Inherited Template --</option>
                {templates.map((temp) => (
                  <option key={temp._id} value={temp._id}>
                    {temp.name} ({temp.code})
                  </option>
                ))}
              </select>
            </div>
          )}






          {/* Zone Assignment */}
          <div className="border border-purple-200 rounded-xl p-4 bg-purple-50/50">
            <label className="block text-base font-bold text-gray-900 mb-3">📍 Zone Specificity (Geofencing)</label>
            <div className="flex items-center gap-3 mb-3">
              <input
                id="allZonesToggle"
                type="checkbox"
                checked={form.allZones}
                onChange={(e) => {
                  const isChecked = e.target.checked;
                  setForm(p => ({
                    ...p,
                    allZones: isChecked,
                    zoneIds: isChecked ? [] : (selectedZone ? [selectedZone] : p.zoneIds)
                  }));
                }}
                className="h-4 w-4 accent-purple-600"
              />
              <label htmlFor="allZonesToggle" className="text-sm font-semibold text-gray-800">
                Global / All Zones (no geofence restriction)
              </label>
            </div>
            {!form.allZones && (
              <div className="space-y-2">
                <p className="text-xs text-gray-500 mb-2">Select specific Zones where this category will render:</p>
                {zones.length === 0 ? (
                  <p className="text-xs text-gray-400 font-medium">No zones configured yet in Vendors Zone manager.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {zones.map(zone => {
                      const zid = String(zone._id || zone.id);
                      const isSelected = (form.zoneIds || []).some(id => String(id) === zid);
                      return (
                        <button
                          key={zid}
                          type="button"
                          onClick={() => {
                            setForm(p => {
                              const newZoneIds = isSelected
                                ? (p.zoneIds || []).filter(id => String(id) !== zid)
                                : [...(p.zoneIds || []), zid];
                              return {
                                ...p,
                                allZones: newZoneIds.length === 0,
                                zoneIds: newZoneIds,
                                // a zone is either served or coming soon, never both
                                comingSoonZoneIds: isSelected ? (p.comingSoonZoneIds || []) : (p.comingSoonZoneIds || []).filter(id => String(id) !== zid)
                              };
                            });
                          }}
                          className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-all ${isSelected
                              ? 'bg-purple-600 text-white border-purple-600 shadow-md'
                              : 'bg-white text-gray-600 border-gray-300 hover:border-purple-400'
                            }`}
                        >
                          {isSelected ? '✓ ' : ''}{zone.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Zone-wise Coming Soon */}
          <div className="border border-amber-200 rounded-xl p-4 bg-amber-50/60">
            <label className="block text-base font-bold text-gray-900 mb-1">⏳ Coming Soon in specific zones</label>
            <p className="text-xs text-gray-500 mb-3">
              The category stays Active everywhere else. Customers in the zones picked here see it as "Coming Soon" (with "I'm interested"), and cannot book it there until you remove the zone. Works even if the zone is not in the zone list above.
            </p>
            {zones.length === 0 ? (
              <p className="text-xs text-gray-400 font-medium">No zones configured yet in Vendors Zone manager.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {zones.map(zone => {
                  const zid = String(zone._id || zone.id);
                  const isSelected = (form.comingSoonZoneIds || []).some(id => String(id) === zid);
                  return (
                    <button
                      key={`cs-${zid}`}
                      type="button"
                      onClick={() => setForm(p => ({
                        ...p,
                        comingSoonZoneIds: isSelected
                          ? (p.comingSoonZoneIds || []).filter(id => String(id) !== zid)
                          : [...(p.comingSoonZoneIds || []), zid],
                        // a zone is either served or coming soon, never both
                        zoneIds: isSelected ? p.zoneIds : (p.zoneIds || []).filter(id => String(id) !== zid)
                      }))}
                      className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-all ${isSelected
                          ? 'bg-amber-500 text-white border-amber-500 shadow-md'
                          : 'bg-white text-gray-600 border-gray-300 hover:border-amber-400'
                        }`}
                    >
                      {isSelected ? '✓ ' : ''}{zone.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Category Status</label>
            <select
              value={form.status}
              onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg bg-white text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary-500"
            >
              <option value="active">Active</option>
              <option value="inactive">Deactive</option>
              <option value="coming_soon">Coming Soon</option>
            </select>
          </div>

          {/* Minimum Wallet Balance input */}
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">Minimum Wallet Balance (₹)</label>
            <input
              type="number"
              min="0"
              value={form.minWalletBalance === 0 ? '' : (form.minWalletBalance ?? '')}
              onChange={(e) => {
                const v = e.target.value.replace(/^0+/, '');
                setForm((p) => ({ ...p, minWalletBalance: v === '' ? '' : Number(v) }));
              }}
              placeholder="e.g. 500"
              className={`w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 font-semibold ${errors.minWalletBalance ? 'border-red-500 focus:ring-red-500' : 'border-gray-300 focus:ring-primary-500'}`}
            />
            {errors.minWalletBalance && (
              <p className="text-xs text-red-500 mt-1 font-semibold">{errors.minWalletBalance}</p>
            )}
            <p className="text-xs text-gray-500 mt-1">Minimum wallet balance required for vendors to receive bookings in this category.</p>
          </div>

          {/* Minimum Cart Amount + Service Charge — category-wise "minimum order value". Below
              this, checkout still allows the booking but tops the total up to this amount and
              adds the service charge. 0 on either disables the feature for this category. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Minimum Cart Amount (₹)</label>
              <input
                type="number"
                min="0"
                value={form.minCartAmount === 0 ? '' : (form.minCartAmount ?? '')}
                onChange={(e) => {
                  const v = e.target.value.replace(/^0+/, '');
                  setForm((p) => ({ ...p, minCartAmount: v === '' ? '' : Number(v) }));
                }}
                placeholder="e.g. 200"
                className={`w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 font-semibold ${errors.minCartAmount ? 'border-red-500 focus:ring-red-500' : 'border-gray-300 focus:ring-primary-500'}`}
              />
              {errors.minCartAmount && (
                <p className="text-xs text-red-500 mt-1 font-semibold">{errors.minCartAmount}</p>
              )}
              <p className="text-xs text-gray-500 mt-1">0 = no minimum for this category. Carts below this are topped up to this amount at checkout.</p>
            </div>
            <div>
              <label className="block text-base font-bold text-gray-900 mb-2">Minimum Cart Service Charge (₹)</label>
              <input
                type="number"
                min="0"
                value={form.minCartServiceCharge === 0 ? '' : (form.minCartServiceCharge ?? '')}
                onChange={(e) => {
                  const v = e.target.value.replace(/^0+/, '');
                  setForm((p) => ({ ...p, minCartServiceCharge: v === '' ? '' : Number(v) }));
                }}
                placeholder="e.g. 40"
                className={`w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 font-semibold ${errors.minCartServiceCharge ? 'border-red-500 focus:ring-red-500' : 'border-gray-300 focus:ring-primary-500'}`}
              />
              {errors.minCartServiceCharge && (
                <p className="text-xs text-red-500 mt-1 font-semibold">{errors.minCartServiceCharge}</p>
              )}
              <p className="text-xs text-gray-500 mt-1">Extra flat fee charged only when the cart is below the minimum above.</p>
            </div>
          </div>

          {/* Service Charge Split — Admin Share + Vendor Share must sum to the charge above.
              Admin's share is taxed at the platform GST rate; vendor's share at their own
              registration-type tax — both computed at job completion, never here. */}
          {Number(form.minCartServiceCharge) > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-base font-bold text-gray-900 mb-2">Service Charge — Admin Share (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={form.minCartServiceChargeAdminShare === 0 ? '' : (form.minCartServiceChargeAdminShare ?? '')}
                  onChange={(e) => {
                    const v = e.target.value;
                    setForm((p) => ({ ...p, minCartServiceChargeAdminShare: v === '' ? '' : Number(v) }));
                  }}
                  placeholder="e.g. 40"
                  className={`w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 font-semibold ${errors.minCartServiceChargeAdminShare ? 'border-red-500 focus:ring-red-500' : 'border-gray-300 focus:ring-primary-500'}`}
                />
                {errors.minCartServiceChargeAdminShare && (
                  <p className="text-xs text-red-500 mt-1 font-semibold">{errors.minCartServiceChargeAdminShare}</p>
                )}
              </div>
              <div>
                <label className="block text-base font-bold text-gray-900 mb-2">Service Charge — Vendor Share (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={form.minCartServiceChargeVendorShare === 0 ? '' : (form.minCartServiceChargeVendorShare ?? '')}
                  onChange={(e) => {
                    const v = e.target.value;
                    setForm((p) => ({ ...p, minCartServiceChargeVendorShare: v === '' ? '' : Number(v) }));
                  }}
                  placeholder="e.g. 60"
                  className={`w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 font-semibold ${errors.minCartServiceChargeVendorShare ? 'border-red-500 focus:ring-red-500' : 'border-gray-300 focus:ring-primary-500'}`}
                />
                {errors.minCartServiceChargeVendorShare && (
                  <p className="text-xs text-red-500 mt-1 font-semibold">{errors.minCartServiceChargeVendorShare}</p>
                )}
              </div>
              {Math.abs((Number(form.minCartServiceChargeAdminShare) || 0) + (Number(form.minCartServiceChargeVendorShare) || 0) - Number(form.minCartServiceCharge)) > 0.01 && (
                <p className="sm:col-span-2 text-xs font-semibold text-red-600">
                  Admin Share + Vendor Share must equal the Service Charge (₹{Number(form.minCartServiceCharge)}) — currently ₹{((Number(form.minCartServiceChargeAdminShare) || 0) + (Number(form.minCartServiceChargeVendorShare) || 0)).toFixed(2)}.
                </p>
              )}
            </div>
          )}

          {/* SAC Code input */}
          <div>
            <label className="block text-base font-bold text-gray-900 mb-2">SAC Code</label>
            <input
              type="text"
              value={form.sacCode || ""}
              onChange={(e) => setForm((p) => ({ ...p, sacCode: e.target.value }))}
              placeholder="e.g. 998599"
              className={`w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 font-semibold ${errors.sacCode ? 'border-red-500 focus:ring-red-500' : 'border-gray-300 focus:ring-primary-500'}`}
            />
            {errors.sacCode && (
              <p className="text-xs text-red-500 mt-1 font-semibold">{errors.sacCode}</p>
            )}
            <p className="text-xs text-gray-500 mt-1">SAC Code used for invoicing services in this category (falls back to global setting if blank).</p>
          </div>

          <div className="flex items-center gap-3 pt-2">
            <input
              id="hasSubCategory"
              type="checkbox"
              checked={form.hasSubCategory}
              onChange={(e) => setForm((p) => ({ ...p, hasSubCategory: e.target.checked }))}
              className="h-4 w-4"
            />
            <label htmlFor="hasSubCategory" className="text-base font-semibold text-gray-800">
              Has Subcategory
            </label>
          </div>



          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={upsert}
              disabled={loading}
              className="flex-1 py-3.5 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 transition-all flex items-center justify-center gap-2 shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FiSave className="w-5 h-5" />
              {loading ? "Saving..." : (editing ? "Update Category" : "Add Category")}
            </button>
            <button
              onClick={reset}
              className="px-6 py-3.5 text-gray-700 rounded-xl font-medium hover:bg-gray-100 transition-all border border-gray-200"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* Reorder Categories Modal */}
      <Modal
        isOpen={showReorderModal}
        onClose={() => setShowReorderModal(false)}
        title="Reorder Categories"
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Drag and drop categories to reorder them. The new order will be saved automatically.
          </p>

          <div className="max-h-96 overflow-y-auto space-y-2">
            {categories.map((category, index) => (
              <div
                key={category.id}
                draggable
                onDragStart={(e) => handleDragStart(e, index)}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, index)}
                onDragEnd={handleDragEnd}
                className={`
                  flex items-center gap-3 p-3 border rounded-lg cursor-move transition-all
                  ${draggedItem === index ? 'opacity-50 bg-blue-50 border-blue-300' : 'bg-white border-gray-200 hover:border-blue-300'}
                  ${draggedItem !== null && draggedItem !== index ? 'hover:bg-gray-50' : ''}
                `}
              >
                <div className="flex items-center justify-center w-8 h-8 bg-gray-100 rounded-full text-sm font-semibold text-gray-600">
                  {index + 1}
                </div>

                {category.homeIconUrl ? (
                  <DynamicIcon
                    icon={category.homeIconUrl}
                    className="w-8 h-8 object-cover"
                  />
                ) : (
                  <div className="w-8 h-8 bg-gray-200 rounded flex items-center justify-center">
                    <span className="text-xs text-gray-500">?</span>
                  </div>
                )}

                <div className="flex-1">
                  <div className="font-medium text-gray-900">{category.title}</div>
                </div>

                <FiMove className="w-4 h-4 text-gray-400" />
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t">
            <button
              onClick={() => setShowReorderModal(false)}
              className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </Modal>

      {/* Interested Users Modal */}
      <Modal
        isOpen={interestedModalOpen}
        onClose={() => setInterestedModalOpen(false)}
        title={`Interested Users - ${interestedCategoryTitle}`}
      >
        <div className="space-y-4">
          {loadingInterested ? (
            <div className="flex flex-col items-center justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mb-2"></div>
              <span className="text-sm text-gray-500 font-medium">Loading interested users...</span>
            </div>
          ) : interestedUsers.length === 0 ? (
            <div className="text-center py-8 text-gray-500 font-medium">
              No users have registered interest in this category yet.
            </div>
          ) : (
            <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
              <p className="text-sm text-gray-600 font-semibold mb-2">
                Total {interestedUsers.length} user{interestedUsers.length > 1 ? 's' : ''} interested:
              </p>
              {interestedUsers.map((user, index) => (
                <div
                  key={user._id || user.id || index}
                  className="flex items-center gap-3 p-3 border border-gray-100 rounded-xl bg-gray-50 hover:bg-white hover:shadow-sm transition-all"
                >
                  <div className="w-10 h-10 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center font-bold text-base shadow-inner">
                    {user.profilePhoto ? (
                      <img
                        src={toAssetUrl(user.profilePhoto)}
                        alt={user.name}
                        className="w-full h-full object-cover rounded-full"
                      />
                    ) : (
                      user.name ? user.name.slice(0, 2).toUpperCase() : 'U'
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-gray-900 truncate">{user.name || 'Unnamed User'}</h4>
                    <p className="text-xs text-gray-500 truncate">{user.email || 'No email provided'}</p>
                    <p className="text-xs text-gray-700 font-semibold mt-0.5">{user.phone || 'No phone number'}</p>
                    <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                      {user.zoneName ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                          📍 {user.zoneName}
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-400">
                          Area not recorded
                        </span>
                      )}
                      {user.registeredAt && (
                        <span className="text-[10px] text-gray-400 font-medium">
                          {new Date(user.registeredAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t mt-4">
            <button
              onClick={() => setInterestedModalOpen(false)}
              className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold rounded-lg transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default CategoriesPage;

import React, { useEffect, useMemo, useState } from "react";
import useAdminRole from '../../../hooks/useAdminRole';
import { FiImage, FiPlus, FiEdit2, FiTrash2, FiSave, FiLayers, FiSliders } from "react-icons/fi";
import { toast } from "react-hot-toast";
import CardShell from "../components/CardShell";
import Modal from "../components/Modal";
import ToggleSwitch from "../components/ToggleSwitch";
import { serviceService, publicCatalogService } from "../../../../../services/catalogService";
import { adminImageBoxService, adminInteriorBannerService } from "../../../../../services/imageBoxService";

const EMPTY_BOX_FORM = {
  title: "",
  imageUrl: "",
  categoryId: "",
  priority: 0,
  isActive: true,
  allZones: true,
  zoneIds: []
};

const EMPTY_BANNER_FORM = {
  tag: "PREMIUM INTERIORS",
  headline: "",
  subheadline: "",
  imageUrl: "",
  ctaText: "Book a Consultation",
  targetCategoryId: "",
  consultationPrice: 49,
  priority: 0,
  isActive: true,
  allZones: true,
  zoneIds: [],
  features: [
    { icon: "shield", title: "1-Year Warranty" },
    { icon: "truck", title: "2-Day Delivery" },
    { icon: "tool", title: "Professional Installation" }
  ]
};

const idOf = (v) => (v && typeof v === "object" ? String(v._id || v.id) : v ? String(v) : "");

const ImageBoxesPage = ({ zones = [] }) => {
  // Roles & Permissions: buttons follow this page's rights
  const { can: canDo } = useAdminRole();
  const mayCreate = canDo('home_image_boxes', 'create');
  const mayEdit = canDo('home_image_boxes', 'edit');
  const mayDelete = canDo('home_image_boxes', 'delete');

  const [activeTab, setActiveTab] = useState("boxes"); // 'boxes' | 'banners'

  // Image Boxes State
  const [boxes, setBoxes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [fetchingBoxes, setFetchingBoxes] = useState(false);
  const [savingBox, setSavingBox] = useState(false);
  const [isBoxModalOpen, setIsBoxModalOpen] = useState(false);
  const [editingBoxId, setEditingBoxId] = useState(null);
  const [boxForm, setBoxForm] = useState(EMPTY_BOX_FORM);

  // Interior Storefront Banners State
  const [banners, setBanners] = useState([]);
  const [fetchingBanners, setFetchingBanners] = useState(false);
  const [savingBanner, setSavingBanner] = useState(false);
  const [isBannerModalOpen, setIsBannerModalOpen] = useState(false);
  const [editingBannerId, setEditingBannerId] = useState(null);
  const [bannerForm, setBannerForm] = useState(EMPTY_BANNER_FORM);

  const [uploading, setUploading] = useState(false);

  const zoneName = useMemo(() => {
    const map = {};
    zones.forEach((z) => { map[String(z._id || z.id)] = z.name; });
    return map;
  }, [zones]);

  const loadBoxes = async () => {
    try {
      setFetchingBoxes(true);
      const [boxRes, catRes] = await Promise.all([
        adminImageBoxService.getAll(),
        adminImageBoxService.getCategories()
      ]);
      if (boxRes.success) setBoxes(boxRes.data || []);
      if (catRes.success) setCategories(catRes.data || []);
    } catch (error) {
      console.error("Failed to load image boxes:", error);
      toast.error("Failed to load image boxes");
    } finally {
      setFetchingBoxes(false);
    }
  };

  const loadBanners = async () => {
    try {
      setFetchingBanners(true);
      const bannerRes = await adminInteriorBannerService.getAll();
      if (bannerRes.success) setBanners(bannerRes.data || []);
    } catch (error) {
      console.error("Failed to load interior banners:", error);
      toast.error("Failed to load interior banners");
    } finally {
      setFetchingBanners(false);
    }
  };

  useEffect(() => {
    loadBoxes();
    loadBanners();
  }, []);

  // --- Image Box Handlers ---
  const closeBoxModal = () => {
    setIsBoxModalOpen(false);
    setEditingBoxId(null);
    setBoxForm(EMPTY_BOX_FORM);
  };

  const openAddBox = () => {
    setEditingBoxId(null);
    setBoxForm({ ...EMPTY_BOX_FORM, priority: boxes.length + 1 });
    setIsBoxModalOpen(true);
  };

  const openEditBox = (box) => {
    const zoneIds = (box.zoneIds || []).map(idOf).filter(Boolean);
    setEditingBoxId(box._id);
    setBoxForm({
      title: box.title || "",
      imageUrl: box.imageUrl || "",
      categoryId: idOf(box.categoryId),
      priority: box.priority || 0,
      isActive: box.isActive !== false,
      allZones: zoneIds.length === 0,
      zoneIds
    });
    setIsBoxModalOpen(true);
  };

  const handleBoxUpload = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const response = await serviceService.uploadImage(file, "Doormeets/image-boxes");
      if (response.success && response.imageUrl) {
        setBoxForm((p) => ({ ...p, imageUrl: response.imageUrl }));
        toast.success("Image uploaded");
      } else {
        toast.error("Failed to upload image");
      }
    } catch (err) {
      toast.error("Failed to upload image");
    } finally {
      setUploading(false);
    }
  };

  const saveBox = async () => {
    if (!boxForm.imageUrl) return toast.error("Please upload an image");
    if (!boxForm.categoryId) return toast.error("Please assign a category");
    if (!boxForm.allZones && boxForm.zoneIds.length === 0) {
      return toast.error("Turn on at least one zone, or enable All zones");
    }

    const payload = {
      title: boxForm.title.trim(),
      imageUrl: boxForm.imageUrl,
      categoryId: boxForm.categoryId,
      priority: Number(boxForm.priority) || 0,
      isActive: boxForm.isActive,
      zoneIds: boxForm.allZones ? [] : boxForm.zoneIds
    };

    try {
      setSavingBox(true);
      const res = editingBoxId
        ? await adminImageBoxService.update(editingBoxId, payload)
        : await adminImageBoxService.create(payload);
      if (!res.success) throw new Error(res.message || "Failed to save");
      toast.success(editingBoxId ? "Image box updated" : "Image box created");
      closeBoxModal();
      loadBoxes();
      publicCatalogService.invalidateCache();
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || "Failed to save image box");
    } finally {
      setSavingBox(false);
    }
  };

  const toggleBoxActive = async (box, isActive) => {
    try {
      const res = await adminImageBoxService.update(box._id, { isActive });
      if (!res.success) throw new Error(res.message);
      setBoxes((prev) => prev.map((b) => (b._id === box._id ? { ...b, isActive } : b)));
      publicCatalogService.invalidateCache();
    } catch (error) {
      toast.error("Failed to update status");
    }
  };

  const removeBox = async (box) => {
    if (!window.confirm("Delete this image box?")) return;
    try {
      const res = await adminImageBoxService.remove(box._id);
      if (!res.success) throw new Error(res.message);
      toast.success("Image box deleted");
      loadBoxes();
      publicCatalogService.invalidateCache();
    } catch (error) {
      toast.error("Failed to delete image box");
    }
  };

  // --- Interior Banner Handlers ---
  const closeBannerModal = () => {
    setIsBannerModalOpen(false);
    setEditingBannerId(null);
    setBannerForm(EMPTY_BANNER_FORM);
  };

  const openAddBanner = () => {
    setEditingBannerId(null);
    setBannerForm({ ...EMPTY_BANNER_FORM, priority: banners.length + 1 });
    setIsBannerModalOpen(true);
  };

  const openEditBanner = (banner) => {
    const zoneIds = (banner.zoneIds || []).map(idOf).filter(Boolean);
    setEditingBannerId(banner._id);
    setBannerForm({
      tag: banner.tag || "PREMIUM INTERIORS",
      headline: banner.headline || "",
      subheadline: banner.subheadline || "",
      imageUrl: banner.imageUrl || "",
      ctaText: banner.ctaText || "Book a Consultation",
      targetCategoryId: idOf(banner.targetCategoryId),
      consultationPrice: banner.consultationPrice || 49,
      priority: banner.priority || 0,
      isActive: banner.isActive !== false,
      allZones: zoneIds.length === 0,
      zoneIds,
      features: Array.isArray(banner.features) && banner.features.length > 0 ? banner.features : [
        { icon: "shield", title: "1-Year Warranty" },
        { icon: "truck", title: "2-Day Delivery" },
        { icon: "tool", title: "Professional Installation" }
      ]
    });
    setIsBannerModalOpen(true);
  };

  const handleBannerUpload = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const response = await serviceService.uploadImage(file, "Doormeets/interior-banners");
      if (response.success && response.imageUrl) {
        setBannerForm((p) => ({ ...p, imageUrl: response.imageUrl }));
        toast.success("Banner image uploaded");
      } else {
        toast.error("Failed to upload banner image");
      }
    } catch (err) {
      toast.error("Failed to upload banner image");
    } finally {
      setUploading(false);
    }
  };

  const handleBadgeIconUpload = async (file, index) => {
    if (!file) return;
    setUploading(true);
    try {
      const response = await serviceService.uploadImage(file, "Doormeets/badge-icons");
      if (response.success && response.imageUrl) {
        const next = [...(bannerForm.features || [])];
        next[index] = { ...next[index], icon: response.imageUrl, iconUrl: response.imageUrl };
        setBannerForm((p) => ({ ...p, features: next }));
        toast.success(`Badge #${index + 1} icon uploaded`);
      } else {
        toast.error("Failed to upload badge icon");
      }
    } catch (err) {
      toast.error("Failed to upload badge icon");
    } finally {
      setUploading(false);
    }
  };

  const saveBanner = async () => {
    if (!bannerForm.imageUrl) return toast.error("Please upload a banner image");
    if (!bannerForm.headline.trim()) return toast.error("Please enter a headline");
    if (!bannerForm.allZones && bannerForm.zoneIds.length === 0) {
      return toast.error("Turn on at least one zone, or enable All zones");
    }

    const payload = {
      tag: bannerForm.tag.trim(),
      headline: bannerForm.headline.trim(),
      subheadline: bannerForm.subheadline.trim(),
      imageUrl: bannerForm.imageUrl,
      ctaText: bannerForm.ctaText.trim(),
      targetCategoryId: bannerForm.targetCategoryId || null,
      consultationPrice: Number(bannerForm.consultationPrice) || 49,
      priority: Number(bannerForm.priority) || 0,
      isActive: bannerForm.isActive,
      zoneIds: bannerForm.allZones ? [] : bannerForm.zoneIds,
      features: bannerForm.features || []
    };

    try {
      setSavingBanner(true);
      const res = editingBannerId
        ? await adminInteriorBannerService.update(editingBannerId, payload)
        : await adminInteriorBannerService.create(payload);
      if (!res.success) throw new Error(res.message || "Failed to save");
      toast.success(editingBannerId ? "Interior banner updated" : "Interior banner created");
      closeBannerModal();
      loadBanners();
      publicCatalogService.invalidateCache();
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || "Failed to save interior banner");
    } finally {
      setSavingBanner(false);
    }
  };

  const toggleBannerActive = async (banner, isActive) => {
    try {
      const res = await adminInteriorBannerService.update(banner._id, { isActive });
      if (!res.success) throw new Error(res.message);
      setBanners((prev) => prev.map((b) => (b._id === banner._id ? { ...b, isActive } : b)));
      publicCatalogService.invalidateCache();
    } catch (error) {
      toast.error("Failed to update banner status");
    }
  };

  const removeBanner = async (banner) => {
    if (!window.confirm("Delete this interior banner?")) return;
    try {
      const res = await adminInteriorBannerService.remove(banner._id);
      if (!res.success) throw new Error(res.message);
      toast.success("Interior banner deleted");
      loadBanners();
      publicCatalogService.invalidateCache();
    } catch (error) {
      toast.error("Failed to delete interior banner");
    }
  };

  const zoneLabel = (item) => {
    const ids = (item.zoneIds || []).map(idOf).filter(Boolean);
    if (ids.length === 0) return "All zones";
    return ids.map((id) => zoneName[id] || "Zone").join(", ");
  };

  return (
    <div className="space-y-6">
      
      {/* ── TOP NAVIGATION TABS ─────────────────────────────────────────── */}
      <div className="flex items-center gap-2 p-1.5 bg-gray-100/80 rounded-2xl w-fit border border-gray-200">
        <button
          onClick={() => setActiveTab("boxes")}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all duration-200 ${
            activeTab === "boxes"
              ? "bg-white text-blue-700 shadow-sm border border-gray-200/60"
              : "text-gray-600 hover:text-gray-900"
          }`}
        >
          <FiImage className="w-4 h-4" />
          <span>Home Image Boxes</span>
          <span className="ml-1 px-2 py-0.5 rounded-full text-xs bg-blue-50 text-blue-700">
            {boxes.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("banners")}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all duration-200 ${
            activeTab === "banners"
              ? "bg-white text-indigo-700 shadow-sm border border-gray-200/60"
              : "text-gray-600 hover:text-gray-900"
          }`}
        >
          <FiSliders className="w-4 h-4" />
          <span>Interior Storefront Banners</span>
          <span className="ml-1 px-2 py-0.5 rounded-full text-xs bg-indigo-50 text-indigo-700">
            {banners.length}
          </span>
        </button>
      </div>

      {/* ── TAB 1: HOME IMAGE BOXES ─────────────────────────────────────── */}
      {activeTab === "boxes" && (
        <CardShell icon={FiImage}>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-bold text-gray-900">Home Screen Image Boxes</h2>
              <p className="text-xs text-gray-500 mt-1">
                Image-based boxes shown on the user home screen below category boxes. Each box opens its assigned category or Interior Storefront.
              </p>
            </div>
            <button disabled={!(mayCreate)} data-perm-locked={!(mayCreate) || undefined}
              onClick={openAddBox}
              className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl font-semibold shadow hover:bg-blue-700 transition-all text-sm"
            >
              <FiPlus className="w-4 h-4" />
              <span>Add Image Box</span>
            </button>
          </div>

          {fetchingBoxes ? (
            <div className="text-center py-8 text-gray-500">Loading image boxes...</div>
          ) : boxes.length === 0 ? (
            <div className="text-center py-12 text-gray-400 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
              No image boxes yet. Click "Add Image Box" to create one.
            </div>
          ) : (
            <div className="overflow-x-auto border border-gray-100 rounded-2xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-16">Order</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-24">Image</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Title</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Category</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Zones</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-24 text-center">Active</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-28 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {boxes.map((box) => (
                    <tr key={box._id} className="hover:bg-gray-50 transition-colors">
                      <td className="py-4 px-4 text-sm font-semibold text-gray-600">{box.priority}</td>
                      <td className="py-4 px-4">
                        <div className="h-14 w-14 bg-gray-50 rounded-lg border border-gray-200 overflow-hidden">
                          <img src={box.imageUrl} alt={box.title} className="w-full h-full object-cover" />
                        </div>
                      </td>
                      <td className="py-4 px-4 font-bold text-gray-900">{box.title || <span className="text-gray-300">—</span>}</td>
                      <td className="py-4 px-4">
                        {box.categoryId?.title ? (
                          <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded-lg text-xs font-semibold border border-blue-100">
                            {box.categoryId.title}
                          </span>
                        ) : (
                          <span className="text-xs text-red-500 font-semibold">⚠️ Category missing</span>
                        )}
                      </td>
                      <td className="py-4 px-4 text-xs text-gray-600 max-w-xs">{zoneLabel(box)}</td>
                      <td className="py-4 px-4">
                        <div className="flex justify-center">
                          <ToggleSwitch checked={box.isActive !== false} onChange={(v) => toggleBoxActive(box, v)} />
                        </div>
                      </td>
                      <td className="py-4 px-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button disabled={!(mayEdit)} data-perm-locked={!(mayEdit) || undefined}
                            onClick={() => openEditBox(box)}
                            className="p-2 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg transition-all"
                            title="Edit"
                          >
                            <FiEdit2 className="w-4 h-4" />
                          </button>
                          <button disabled={!(mayDelete)} data-perm-locked={!(mayDelete) || undefined}
                            onClick={() => removeBox(box)}
                            className="p-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg transition-all"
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
        </CardShell>
      )}

      {/* ── TAB 2: INTERIOR STOREFRONT HERO BANNERS ─────────────────────── */}
      {activeTab === "banners" && (
        <CardShell icon={FiSliders}>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-bold text-gray-900">Interior Storefront Hero Banners</h2>
              <p className="text-xs text-gray-500 mt-1">
                Manage the dynamic luxury hero slider banners shown at the top of the Interior Storefront (/user/interior).
              </p>
            </div>
            <button disabled={!(mayCreate)} data-perm-locked={!(mayCreate) || undefined}
              onClick={openAddBanner}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl font-semibold shadow hover:bg-indigo-700 transition-all text-sm"
            >
              <FiPlus className="w-4 h-4" />
              <span>Add Interior Banner</span>
            </button>
          </div>

          {fetchingBanners ? (
            <div className="text-center py-8 text-gray-500">Loading interior banners...</div>
          ) : banners.length === 0 ? (
            <div className="text-center py-12 text-gray-400 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
              No custom banners added yet. The Interior Storefront is currently showing default/category banners. Click "Add Interior Banner" to add custom hero slides.
            </div>
          ) : (
            <div className="overflow-x-auto border border-gray-100 rounded-2xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-16">Order</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-36">Banner</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Headline & Tag</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Subheadline</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Target Category</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider">Zones</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-24 text-center">Active</th>
                    <th className="py-4 px-4 text-xs font-bold text-gray-500 uppercase tracking-wider w-28 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white">
                  {banners.map((banner) => (
                    <tr key={banner._id} className="hover:bg-gray-50 transition-colors">
                      <td className="py-4 px-4 text-sm font-semibold text-gray-600">{banner.priority}</td>
                      <td className="py-4 px-4">
                        <div className="h-16 w-28 bg-gray-900 rounded-lg border border-gray-200 overflow-hidden relative shadow-xs">
                          <img src={banner.imageUrl} alt={banner.headline} className="w-full h-full object-cover" />
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 uppercase tracking-wider mb-1">
                          {banner.tag || "PREMIUM INTERIORS"}
                        </span>
                        <div className="font-bold text-gray-900 text-sm">{banner.headline}</div>
                      </td>
                      <td className="py-4 px-4 text-xs text-gray-500 max-w-xs truncate">
                        {banner.subheadline || <span className="text-gray-300">—</span>}
                      </td>
                      <td className="py-4 px-4">
                        {banner.targetCategoryId?.title ? (
                          <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded-lg text-xs font-semibold border border-blue-100">
                            {banner.targetCategoryId.title}
                          </span>
                        ) : (
                          <span className="text-gray-400 text-xs">All Interior Categories</span>
                        )}
                      </td>
                      <td className="py-4 px-4 text-xs text-gray-600 max-w-xs">{zoneLabel(banner)}</td>
                      <td className="py-4 px-4">
                        <div className="flex justify-center">
                          <ToggleSwitch checked={banner.isActive !== false} onChange={(v) => toggleBannerActive(banner, v)} />
                        </div>
                      </td>
                      <td className="py-4 px-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button disabled={!(mayEdit)} data-perm-locked={!(mayEdit) || undefined}
                            onClick={() => openEditBanner(banner)}
                            className="p-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 rounded-lg transition-all"
                            title="Edit"
                          >
                            <FiEdit2 className="w-4 h-4" />
                          </button>
                          <button disabled={!(mayDelete)} data-perm-locked={!(mayDelete) || undefined}
                            onClick={() => removeBanner(banner)}
                            className="p-2 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg transition-all"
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
        </CardShell>
      )}

      {/* ── MODAL: IMAGE BOX ────────────────────────────────────────────── */}
      <Modal isOpen={isBoxModalOpen} onClose={closeBoxModal} title={editingBoxId ? "Edit Image Box" : "Add Image Box"}>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Box Image</label>
            <div className="flex items-center gap-4 bg-gray-50 p-3 rounded-xl border border-gray-200">
              <div className="h-20 w-20 bg-white rounded-lg border border-gray-200 flex items-center justify-center overflow-hidden shrink-0">
                {boxForm.imageUrl ? (
                  <img src={boxForm.imageUrl} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <div className="text-gray-400 text-[10px] font-bold">No Image</div>
                )}
              </div>
              <div className="flex-1">
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploading}
                  onChange={(e) => handleBoxUpload(e.target.files?.[0])}
                  className="w-full text-xs text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100 cursor-pointer"
                />
                <p className="text-[10px] text-gray-400 mt-1">
                  {uploading ? "Uploading..." : "Square image recommended (1:1), PNG or JPG."}
                </p>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Title (shown under the image, optional)</label>
            <input
              value={boxForm.title}
              onChange={(e) => setBoxForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="e.g. Interior service"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Assign Category</label>
            <select
              value={boxForm.categoryId}
              onChange={(e) => setBoxForm((p) => ({ ...p, categoryId: e.target.value }))}
              className="w-full px-3 py-2.5 border border-gray-300 rounded-xl bg-white text-sm"
            >
              <option value="">Select an image-based category…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
            <p className="text-[10px] text-gray-400 mt-1">Only image-based categories can be assigned here.</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Display Order</label>
              <input
                type="number"
                value={boxForm.priority}
                onChange={(e) => setBoxForm((p) => ({ ...p, priority: e.target.value }))}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm"
              />
            </div>
            <div className="flex items-end pb-2">
              <ToggleSwitch label="Active" checked={boxForm.isActive} onChange={(v) => setBoxForm((p) => ({ ...p, isActive: v }))} />
            </div>
          </div>

          <div className="border border-blue-100 bg-blue-50/50 p-4 rounded-xl space-y-3">
            <ToggleSwitch
              label="Show in all zones"
              checked={boxForm.allZones}
              onChange={(v) => setBoxForm((p) => ({ ...p, allZones: v }))}
            />
            {!boxForm.allZones && (
              <div className="space-y-1 max-h-48 overflow-y-auto bg-white border border-gray-200 rounded-lg p-2">
                <p className="text-xs text-gray-500 px-1 pb-1">Turn on the zones where this box should show:</p>
                {zones.length === 0 && <p className="text-xs text-gray-400 px-1">No zones available.</p>}
                {zones.map((z) => {
                  const zid = String(z._id || z.id);
                  return (
                    <div key={zid} className="px-2 py-1.5 rounded-lg hover:bg-gray-50">
                      <ToggleSwitch
                        label={z.name}
                        checked={boxForm.zoneIds.includes(zid)}
                        onChange={(v) => {
                          const on = !boxForm.zoneIds.includes(zid);
                          setBoxForm((p) => ({
                            ...p,
                            zoneIds: on ? [...new Set([...p.zoneIds, zid])] : p.zoneIds.filter((z) => z !== zid)
                          }));
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-2">
            <button data-perm-locked={!(mayCreate || mayEdit) || undefined}
              onClick={saveBox}
              disabled={!(mayCreate || mayEdit) || (savingBox || uploading)}
              className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl font-bold transition-all shadow hover:bg-blue-700 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <FiSave className="w-4 h-4" />
              {savingBox ? "Saving..." : "Save Image Box"}
            </button>
            <button
              onClick={closeBoxModal}
              className="px-5 py-2.5 border border-gray-300 rounded-xl font-medium hover:bg-gray-100 transition-all text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* ── MODAL: INTERIOR STOREFRONT HERO BANNER ──────────────────────── */}
      <Modal isOpen={isBannerModalOpen} onClose={closeBannerModal} title={editingBannerId ? "Edit Interior Banner" : "Add Interior Banner"}>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Banner Image</label>
            <div className="flex items-center gap-4 bg-gray-50 p-3 rounded-xl border border-gray-200">
              <div className="h-20 w-32 bg-gray-900 rounded-lg border border-gray-200 flex items-center justify-center overflow-hidden shrink-0">
                {bannerForm.imageUrl ? (
                  <img src={bannerForm.imageUrl} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <div className="text-gray-400 text-[10px] font-bold">No Image</div>
                )}
              </div>
              <div className="flex-1">
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploading}
                  onChange={(e) => handleBannerUpload(e.target.files?.[0])}
                  className="w-full text-xs text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 cursor-pointer"
                />
                <p className="text-[10px] text-gray-400 mt-1">
                  {uploading ? "Uploading..." : "Recommended size: 1200 x 600 px (16:9 or 2:1 ratio)."}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Top Tag</label>
              <input
                value={bannerForm.tag}
                onChange={(e) => setBannerForm((p) => ({ ...p, tag: e.target.value }))}
                placeholder="e.g. PREMIUM WALL PANELS"
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">CTA Button Text</label>
              <input
                value={bannerForm.ctaText}
                onChange={(e) => setBannerForm((p) => ({ ...p, ctaText: e.target.value }))}
                placeholder="e.g. Book a Consultation"
                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Headline</label>
            <input
              value={bannerForm.headline}
              onChange={(e) => setBannerForm((p) => ({ ...p, headline: e.target.value }))}
              placeholder="e.g. Walls That Define You"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-medium"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Subheadline (optional)</label>
            <input
              value={bannerForm.subheadline}
              onChange={(e) => setBannerForm((p) => ({ ...p, subheadline: e.target.value }))}
              placeholder="e.g. Stylish. Durable. Hassle-free."
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Target Room Category (optional)</label>
            <select
              value={bannerForm.targetCategoryId}
              onChange={(e) => setBannerForm((p) => ({ ...p, targetCategoryId: e.target.value }))}
              className="w-full px-3 py-2.5 border border-gray-300 rounded-xl bg-white text-sm"
            >
              <option value="">All Categories / General Interior Storefront</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Display Order</label>
              <input
                type="number"
                value={bannerForm.priority}
                onChange={(e) => setBannerForm((p) => ({ ...p, priority: e.target.value }))}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm"
              />
            </div>
            <div className="flex items-end pb-2">
              <ToggleSwitch label="Active" checked={bannerForm.isActive} onChange={(v) => setBannerForm((p) => ({ ...p, isActive: v }))} />
            </div>
          </div>

          {/* Trust Badges / Features under CTA */}
          <div className="border border-indigo-100 bg-indigo-50/40 p-3.5 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider">
                Trust Badges (Shown under "Book a Consultation")
              </label>
              <span className="text-[10px] text-gray-500 font-medium">Upload Icon or Select Preset</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(bannerForm.features || []).map((feat, idx) => {
                const isCustomImage = feat.iconUrl || (feat.icon && (feat.icon.startsWith('http') || feat.icon.startsWith('/')));

                return (
                  <div key={idx} className="bg-white p-2.5 rounded-lg border border-gray-200 space-y-2 shadow-xs">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-bold text-gray-700">Badge #{idx + 1}</span>
                      {isCustomImage && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = [...(bannerForm.features || [])];
                            next[idx] = { ...next[idx], icon: 'shield', iconUrl: '' };
                            setBannerForm((p) => ({ ...p, features: next }));
                          }}
                          className="text-[10px] text-red-500 hover:underline font-medium"
                        >
                          Reset Icon
                        </button>
                      )}
                    </div>

                    {/* Icon Preview + Upload Input */}
                    <div className="flex items-center gap-2 bg-gray-50 p-1.5 rounded-md border border-gray-100">
                      <div className="w-8 h-8 rounded bg-white border border-gray-200 flex items-center justify-center shrink-0 overflow-hidden shadow-2xs">
                        {isCustomImage ? (
                          <img src={feat.iconUrl || feat.icon} alt="" className="w-5 h-5 object-contain" />
                        ) : (
                          <span className="text-base">
                            {feat.icon === 'truck' ? '🚚' : feat.icon === 'tool' ? '🔧' : feat.icon === 'star' ? '⭐' : feat.icon === 'check' ? '✅' : '🛡️'}
                          </span>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <label className="cursor-pointer inline-flex items-center justify-center w-full px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded text-[10.5px] font-semibold transition-colors border border-indigo-200 text-center">
                          <span>{uploading ? "Uploading..." : "Upload Icon"}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={uploading}
                            className="hidden"
                            onChange={(e) => handleBadgeIconUpload(e.target.files?.[0], idx)}
                          />
                        </label>
                      </div>
                    </div>

                    {/* Preset Dropdown if not custom */}
                    {!isCustomImage && (
                      <div>
                        <select
                          value={feat.icon || "shield"}
                          onChange={(e) => {
                            const next = [...(bannerForm.features || [])];
                            next[idx] = { ...next[idx], icon: e.target.value, iconUrl: '' };
                            setBannerForm((p) => ({ ...p, features: next }));
                          }}
                          className="w-full text-xs border border-gray-200 rounded px-1.5 py-1 bg-gray-50 text-gray-700"
                        >
                          <option value="shield">🛡️ Shield (Warranty)</option>
                          <option value="truck">🚚 Truck (Delivery)</option>
                          <option value="tool">🔧 Tool (Installation)</option>
                          <option value="star">⭐ Star (Rating)</option>
                          <option value="check">✅ Check (Verified)</option>
                        </select>
                      </div>
                    )}

                    {/* Badge Title Input */}
                    <input
                      value={feat.title || ""}
                      onChange={(e) => {
                        const next = [...(bannerForm.features || [])];
                        next[idx] = { ...next[idx], title: e.target.value };
                        setBannerForm((p) => ({ ...p, features: next }));
                      }}
                      placeholder={`e.g. 1-Year Warranty`}
                      className="w-full px-2 py-1 border border-gray-200 rounded-md text-xs font-medium"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border border-indigo-100 bg-indigo-50/50 p-4 rounded-xl space-y-3">
            <ToggleSwitch
              label="Show in all zones"
              checked={bannerForm.allZones}
              onChange={(v) => setBannerForm((p) => ({ ...p, allZones: v }))}
            />
            {!bannerForm.allZones && (
              <div className="space-y-1 max-h-48 overflow-y-auto bg-white border border-gray-200 rounded-lg p-2">
                <p className="text-xs text-gray-500 px-1 pb-1">Turn on the zones where this banner should show:</p>
                {zones.length === 0 && <p className="text-xs text-gray-400 px-1">No zones available.</p>}
                {zones.map((z) => {
                  const zid = String(z._id || z.id);
                  return (
                    <div key={zid} className="px-2 py-1.5 rounded-lg hover:bg-gray-50">
                      <ToggleSwitch
                        label={z.name}
                        checked={bannerForm.zoneIds.includes(zid)}
                        onChange={(v) => {
                          const on = !bannerForm.zoneIds.includes(zid);
                          setBannerForm((p) => ({
                            ...p,
                            zoneIds: on ? [...new Set([...p.zoneIds, zid])] : p.zoneIds.filter((z) => z !== zid)
                          }));
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-2">
            <button data-perm-locked={!(mayCreate || mayEdit) || undefined}
              onClick={saveBanner}
              disabled={!(mayCreate || mayEdit) || (savingBanner || uploading)}
              className="flex-1 py-2.5 bg-indigo-600 text-white rounded-xl font-bold transition-all shadow hover:bg-indigo-700 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <FiSave className="w-4 h-4" />
              {savingBanner ? "Saving..." : "Save Interior Banner"}
            </button>
            <button
              onClick={closeBannerModal}
              className="px-5 py-2.5 border border-gray-300 rounded-xl font-medium hover:bg-gray-100 transition-all text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
};

export default ImageBoxesPage;

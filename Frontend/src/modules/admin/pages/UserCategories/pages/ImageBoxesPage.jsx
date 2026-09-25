import React, { useEffect, useMemo, useState } from "react";
import { FiImage, FiPlus, FiEdit2, FiTrash2, FiSave } from "react-icons/fi";
import { toast } from "react-hot-toast";
import CardShell from "../components/CardShell";
import Modal from "../components/Modal";
import ToggleSwitch from "../components/ToggleSwitch";
import { serviceService, publicCatalogService } from "../../../../../services/catalogService";
import { adminImageBoxService } from "../../../../../services/imageBoxService";

const EMPTY_FORM = {
  title: "",
  imageUrl: "",
  categoryId: "",
  priority: 0,
  isActive: true,
  allZones: true,
  zoneIds: []
};

const idOf = (v) => (v && typeof v === "object" ? String(v._id || v.id) : v ? String(v) : "");

const ImageBoxesPage = ({ zones = [] }) => {
  const [boxes, setBoxes] = useState([]);
  const [categories, setCategories] = useState([]);
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const zoneName = useMemo(() => {
    const map = {};
    zones.forEach((z) => { map[String(z._id || z.id)] = z.name; });
    return map;
  }, [zones]);

  const load = async () => {
    try {
      setFetching(true);
      const [boxRes, catRes] = await Promise.all([
        adminImageBoxService.getAll(),
        adminImageBoxService.getCategories()
      ]);
      if (boxRes.success) setBoxes(boxRes.data || []);
      // Only image-based categories can be assigned to an image box.
      if (catRes.success) setCategories(catRes.data || []);
    } catch (error) {
      console.error("Failed to load image boxes:", error);
      toast.error("Failed to load image boxes");
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const openAdd = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, priority: boxes.length + 1 });
    setIsModalOpen(true);
  };

  const openEdit = (box) => {
    const zoneIds = (box.zoneIds || []).map(idOf).filter(Boolean);
    setEditingId(box._id);
    setForm({
      title: box.title || "",
      imageUrl: box.imageUrl || "",
      categoryId: idOf(box.categoryId),
      priority: box.priority || 0,
      isActive: box.isActive !== false,
      allZones: zoneIds.length === 0,
      zoneIds
    });
    setIsModalOpen(true);
  };

  const toggleZone = (zoneId, on) => {
    setForm((p) => ({
      ...p,
      zoneIds: on ? [...new Set([...p.zoneIds, zoneId])] : p.zoneIds.filter((z) => z !== zoneId)
    }));
  };

  const handleUpload = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const response = await serviceService.uploadImage(file, "Doormeets/image-boxes");
      if (response.success && response.imageUrl) {
        setForm((p) => ({ ...p, imageUrl: response.imageUrl }));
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

  const save = async () => {
    if (!form.imageUrl) return toast.error("Please upload an image");
    if (!form.categoryId) return toast.error("Please assign a category");
    if (!form.allZones && form.zoneIds.length === 0) {
      return toast.error("Turn on at least one zone, or enable All zones");
    }

    const payload = {
      title: form.title.trim(),
      imageUrl: form.imageUrl,
      categoryId: form.categoryId,
      priority: Number(form.priority) || 0,
      isActive: form.isActive,
      zoneIds: form.allZones ? [] : form.zoneIds
    };

    try {
      setSaving(true);
      const res = editingId
        ? await adminImageBoxService.update(editingId, payload)
        : await adminImageBoxService.create(payload);
      if (!res.success) throw new Error(res.message || "Failed to save");
      toast.success(editingId ? "Image box updated" : "Image box created");
      closeModal();
      load();
      publicCatalogService.invalidateCache();
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || "Failed to save image box");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (box, isActive) => {
    try {
      const res = await adminImageBoxService.update(box._id, { isActive });
      if (!res.success) throw new Error(res.message);
      setBoxes((prev) => prev.map((b) => (b._id === box._id ? { ...b, isActive } : b)));
      publicCatalogService.invalidateCache();
    } catch (error) {
      toast.error("Failed to update status");
    }
  };

  const remove = async (box) => {
    if (!window.confirm("Delete this image box?")) return;
    try {
      const res = await adminImageBoxService.remove(box._id);
      if (!res.success) throw new Error(res.message);
      toast.success("Image box deleted");
      load();
      publicCatalogService.invalidateCache();
    } catch (error) {
      toast.error("Failed to delete image box");
    }
  };

  const zoneLabel = (box) => {
    const ids = (box.zoneIds || []).map(idOf).filter(Boolean);
    if (ids.length === 0) return "All zones";
    return ids.map((id) => zoneName[id] || "Zone").join(", ");
  };

  return (
    <div className="space-y-6">
      <CardShell icon={FiImage}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Image Boxes</h2>
            <p className="text-xs text-gray-500 mt-1">
              Image-based boxes shown on the user home screen below the category boxes. Each box opens the category
              you assign, and can be switched on or off per zone.
            </p>
          </div>
          <button
            onClick={openAdd}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-xl font-semibold shadow hover:bg-blue-700 transition-all text-sm"
          >
            <FiPlus className="w-4 h-4" />
            <span>Add Image Box</span>
          </button>
        </div>

        {fetching ? (
          <div className="text-center py-8 text-gray-500">Loading image boxes...</div>
        ) : boxes.length === 0 ? (
          <div className="text-center py-12 text-gray-400 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
            No image boxes yet.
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
                        <ToggleSwitch checked={box.isActive !== false} onChange={(v) => toggleActive(box, v)} />
                      </div>
                    </td>
                    <td className="py-4 px-4 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => openEdit(box)}
                          className="p-2 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg transition-all"
                          title="Edit"
                        >
                          <FiEdit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => remove(box)}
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

      <Modal isOpen={isModalOpen} onClose={closeModal} title={editingId ? "Edit Image Box" : "Add Image Box"}>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Box Image</label>
            <div className="flex items-center gap-4 bg-gray-50 p-3 rounded-xl border border-gray-200">
              <div className="h-20 w-20 bg-white rounded-lg border border-gray-200 flex items-center justify-center overflow-hidden shrink-0">
                {form.imageUrl ? (
                  <img src={form.imageUrl} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <div className="text-gray-400 text-[10px] font-bold">No Image</div>
                )}
              </div>
              <div className="flex-1">
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploading}
                  onChange={(e) => handleUpload(e.target.files?.[0])}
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
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="e.g. Deep Cleaning"
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-700 mb-1.5">Assign Category</label>
            <select
              value={form.categoryId}
              onChange={(e) => setForm((p) => ({ ...p, categoryId: e.target.value }))}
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
                value={form.priority}
                onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-xl text-sm"
              />
            </div>
            <div className="flex items-end pb-2">
              <ToggleSwitch label="Active" checked={form.isActive} onChange={(v) => setForm((p) => ({ ...p, isActive: v }))} />
            </div>
          </div>

          <div className="border border-blue-100 bg-blue-50/50 p-4 rounded-xl space-y-3">
            <ToggleSwitch
              label="Show in all zones"
              checked={form.allZones}
              onChange={(v) => setForm((p) => ({ ...p, allZones: v }))}
            />
            {!form.allZones && (
              <div className="space-y-1 max-h-48 overflow-y-auto bg-white border border-gray-200 rounded-lg p-2">
                <p className="text-xs text-gray-500 px-1 pb-1">Turn on the zones where this box should show:</p>
                {zones.length === 0 && <p className="text-xs text-gray-400 px-1">No zones available.</p>}
                {zones.map((z) => {
                  const zid = String(z._id || z.id);
                  return (
                    <div key={zid} className="px-2 py-1.5 rounded-lg hover:bg-gray-50">
                      <ToggleSwitch
                        label={z.name}
                        checked={form.zoneIds.includes(zid)}
                        onChange={(v) => toggleZone(zid, v)}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex gap-2 pt-2">
            <button
              onClick={save}
              disabled={saving || uploading}
              className="flex-1 py-2.5 bg-blue-600 text-white rounded-xl font-bold transition-all shadow hover:bg-blue-700 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <FiSave className="w-4 h-4" />
              {saving ? "Saving..." : "Save Image Box"}
            </button>
            <button
              onClick={closeModal}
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

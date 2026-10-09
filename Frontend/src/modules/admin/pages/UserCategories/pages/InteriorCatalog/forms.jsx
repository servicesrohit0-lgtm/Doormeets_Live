import React, { useEffect, useState } from "react";
import { FiCheck } from "react-icons/fi";
import { toast } from "react-hot-toast";
import Modal from "../../components/Modal";
import { catalogApi, apiError } from "./api";
import { Field, inputCls, btnPrimary, btnSecondary, SingleImageInput, MultiImageInput, Toggle, idOf } from "./ui";

// Add / edit forms of the three libraries. They only hold the basics; the page design lives in
// the Page Builder.

const FormFooter = ({ onClose, saving, label = "Save" }) => (
  <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
    <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
    <button type="submit" disabled={saving} className={btnPrimary}>{saving ? "Saving…" : label}</button>
  </div>
);

const Chip = ({ on, onClick, children }) => (
  <button type="button" onClick={onClick}
    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition ${on ? "bg-indigo-600 border-indigo-600 text-white" : "bg-white border-slate-200 text-slate-600 hover:border-indigo-300"}`}>
    {on && <FiCheck className="w-3 h-3" />}{children}
  </button>
);

// ── Master Product ────────────────────────────────────────────────────────────────────────────
export const MasterProductForm = ({ isOpen, onClose, master, zones = [], nextOrder = 0, onSaved }) => {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const zoneIds = (master?.zoneIds || []).map(idOf).filter(Boolean);
    setForm({
      title: master?.title || "",
      description: master?.description || "",
      imageUrl: master?.imageUrl || "",
      displayOrder: master?.displayOrder ?? nextOrder,
      isActive: master ? master.isActive !== false : true,
      allZones: zoneIds.length === 0,
      zoneIds
    });
  }, [isOpen, master, nextOrder]);

  if (!form) return null;
  const set = (patch) => setForm((p) => ({ ...p, ...patch }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return toast.error("Name is required");
    if (!form.allZones && form.zoneIds.length === 0) return toast.error("Pick at least one zone, or show it in all zones");
    const body = {
      title: form.title, description: form.description, imageUrl: form.imageUrl,
      displayOrder: Number(form.displayOrder) || 0, isActive: form.isActive,
      zoneIds: form.allZones ? [] : form.zoneIds
    };
    try {
      setSaving(true);
      const res = master ? await catalogApi.updateMaster(master._id, body) : await catalogApi.createMaster(body);
      toast.success(master ? "Master product updated" : "Master product created");
      onSaved(res.data);
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={master ? "Edit Master Product" : "New Master Product"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Image" hint="Shown as the tile on the customer's Interior page.">
          <SingleImageInput value={form.imageUrl} onChange={(imageUrl) => set({ imageUrl })} />
        </Field>
        <Field label="Name">
          <input className={inputCls} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. TV Wall" autoFocus />
        </Field>
        <Field label="Short description">
          <input className={inputCls} value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder="e.g. Make a statement in your living space." />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Display order">
            <input type="number" className={inputCls} value={form.displayOrder} onChange={(e) => set({ displayOrder: e.target.value })} />
          </Field>
          <Field label="Status">
            <div className="pt-1.5"><Toggle checked={form.isActive} onChange={(isActive) => set({ isActive })} label={form.isActive ? "Active" : "Hidden"} /></div>
          </Field>
        </div>
        <Field label="Zones">
          <div className="space-y-2">
            <Toggle checked={form.allZones} onChange={(allZones) => set({ allZones })} label="Show in all zones" />
            {!form.allZones && (
              <div className="flex flex-wrap gap-2">
                {zones.length === 0 && <span className="text-xs text-slate-400">No zones available.</span>}
                {zones.map((z) => {
                  const zid = String(z._id || z.id);
                  const on = form.zoneIds.includes(zid);
                  return <Chip key={zid} on={on} onClick={() => set({ zoneIds: on ? form.zoneIds.filter((x) => x !== zid) : [...form.zoneIds, zid] })}>{z.name}</Chip>;
                })}
              </div>
            )}
          </div>
        </Field>
        <FormFooter onClose={onClose} saving={saving} />
      </form>
    </Modal>
  );
};

// ── Product ───────────────────────────────────────────────────────────────────────────────────
export const ProductForm = ({ isOpen, onClose, product, masters = [], defaultMasterIds = [], nextOrder = 0, onSaved }) => {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setForm({
      title: product?.title || "",
      cover: product?.images?.[0] || "",
      masterProductIds: product ? (product.masterProductIds || []).map(idOf) : defaultMasterIds.map(String),
      displayOrder: product?.displayOrder ?? nextOrder,
      isActive: product ? product.isActive !== false : true
    });
  }, [isOpen, product]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!form) return null;
  const set = (patch) => setForm((p) => ({ ...p, ...patch }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) return toast.error("Name is required");
    // The cover is the first hero image; the rest of the images are kept as they are.
    const rest = (product?.images || []).slice(1);
    const body = {
      title: form.title,
      images: form.cover ? [form.cover, ...rest.filter((u) => u !== form.cover)] : rest,
      masterProductIds: form.masterProductIds,
      displayOrder: Number(form.displayOrder) || 0,
      isActive: form.isActive
    };
    try {
      setSaving(true);
      const res = product ? await catalogApi.updateProduct(product._id, body) : await catalogApi.createProduct(body);
      toast.success(product ? "Product updated" : "Product created");
      onSaved(res.data);
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={product ? "Edit Product" : "New Product"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Cover image" hint="More photos, texts and FAQs are added in the Page Builder.">
          <SingleImageInput value={form.cover} onChange={(cover) => set({ cover })} />
        </Field>
        <Field label="Name">
          <input className={inputCls} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Fluted Oak TV Wall" autoFocus />
        </Field>
        <Field label="Show under these Master Products" hint="Tick one or more. You can change this any time.">
          <div className="flex flex-wrap gap-2">
            {masters.length === 0 && <span className="text-xs text-slate-400">No master products yet.</span>}
            {masters.map((m) => {
              const on = form.masterProductIds.includes(String(m._id));
              return (
                <Chip key={m._id} on={on} onClick={() => set({ masterProductIds: on ? form.masterProductIds.filter((x) => x !== String(m._id)) : [...form.masterProductIds, String(m._id)] })}>
                  {m.title}
                </Chip>
              );
            })}
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Display order">
            <input type="number" className={inputCls} value={form.displayOrder} onChange={(e) => set({ displayOrder: e.target.value })} />
          </Field>
          <Field label="Status">
            <div className="pt-1.5"><Toggle checked={form.isActive} onChange={(isActive) => set({ isActive })} label={form.isActive ? "Active" : "Hidden"} /></div>
          </Field>
        </div>
        <FormFooter onClose={onClose} saving={saving} />
      </form>
    </Modal>
  );
};

// ── Element ───────────────────────────────────────────────────────────────────────────────────
export const PRICE_UNITS = ["piece", "set", "sq ft", "running ft", "unit"];

export const ElementForm = ({ isOpen, onClose, element, nextOrder = 0, onSaved }) => {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setForm({
      name: element?.name || "",
      elementCode: element?.elementCode || "",
      priceUnit: element?.priceUnit || "piece",
      price: element ? element.price ?? 0 : "",
      images: element?.images || [],
      displayOrder: element?.displayOrder ?? nextOrder,
      isActive: element ? element.isActive !== false : true
    });
  }, [isOpen, element]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!form) return null;
  const set = (patch) => setForm((p) => ({ ...p, ...patch }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return toast.error("Name is required");
    const body = {
      name: form.name, elementCode: form.elementCode, priceUnit: form.priceUnit, images: form.images,
      displayOrder: Number(form.displayOrder) || 0, isActive: form.isActive,
      ...(element ? {} : { price: Number(form.price) || 0 })
    };
    try {
      setSaving(true);
      const res = element ? await catalogApi.updateElement(element._id, body) : await catalogApi.createElement(body);
      toast.success(element ? "Element updated" : "Element created");
      onSaved(res.data);
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={element ? "Edit Element" : "New Element"}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Images" hint="The first image is the cover.">
          <MultiImageInput value={form.images} onChange={(images) => set({ images })} asObjects folder="consultant_products" />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Name">
            <input className={inputCls} value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Oak Fluted Panel" autoFocus />
          </Field>
          <Field label="Element ID (optional)">
            <input className={inputCls} value={form.elementCode} onChange={(e) => set({ elementCode: e.target.value })} placeholder="e.g. DM-WP-OF-001" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Sold per">
            <select className={inputCls} value={form.priceUnit} onChange={(e) => set({ priceUnit: e.target.value })}>
              {PRICE_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
          {!element ? (
            <Field label="Default price (₹)" hint="0 = Included in the product.">
              <input type="number" min="0" className={inputCls} value={form.price} onChange={(e) => set({ price: e.target.value })} placeholder="0" />
            </Field>
          ) : (
            <Field label="Status">
              <div className="pt-1.5"><Toggle checked={form.isActive} onChange={(isActive) => set({ isActive })} label={form.isActive ? "Active" : "Hidden"} /></div>
            </Field>
          )}
        </div>
        <FormFooter onClose={onClose} saving={saving} />
      </form>
    </Modal>
  );
};

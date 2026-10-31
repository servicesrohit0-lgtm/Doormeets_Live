import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiPlus, FiEdit2, FiTrash2, FiArrowLeft, FiChevronRight, FiChevronUp, FiChevronDown, FiList, FiX, FiLayout, FiTag } from "react-icons/fi";
import { toast } from "react-hot-toast";
import { catalogApi, apiError } from "./api";
import { ProductForm, ElementForm } from "./forms";
import { SectionHeader, Card, Empty, Thumb, StatusBadge, PickerModal, ConfirmModal, SearchBox, Toggle, btnPrimary, btnSecondary, inputCls, inr, idOf } from "./ui";
import { joinLines, buildPricing } from "../../../../../../utils/interiorPricing";

const ICON_OPTIONS = [
  { id: "base", label: "Wall / panel" },
  { id: "tv", label: "TV / unit" },
  { id: "led", label: "Lighting" },
  { id: "install", label: "Installation" },
  { id: "sofa", label: "Furniture" },
  { id: "custom", label: "Other" }
];

const newLine = (elementId) => ({ elementId, quantity: 1, isOptional: false, lineTitle: "", shortNote: "", lineIcon: "base" });

// Step 2 — Products. The product library; opening a product shows the elements it is made of,
// with quantity / add-on per element, and its price worked out from them.
const ProductsTab = ({ openProductId, onOpenProductChange, onOpenBuilder }) => {
  const [products, setProducts] = useState([]);
  const [masters, setMasters] = useState([]);
  const [elements, setElements] = useState([]);
  const [filters, setFilters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [newFilterName, setNewFilterName] = useState("");
  const [filterPicker, setFilterPicker] = useState(false);
  const [filterBusy, setFilterBusy] = useState(false);

  const [form, setForm] = useState({ open: false, product: null });
  const [elementForm, setElementForm] = useState(false);
  const [picker, setPicker] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const [lines, setLines] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [savingLines, setSavingLines] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, m, e, f] = await Promise.all([catalogApi.getProducts(), catalogApi.getMasters(), catalogApi.getElements(), catalogApi.getProductFilters()]);
      setProducts(p.data || []);
      setMasters(m.data || []);
      setElements(e.data || []);
      setFilters(f.data || []);
    } catch (e) {
      toast.error(apiError(e, "Failed to load products"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const open = products.find((p) => p._id === openProductId) || null;
  useEffect(() => {
    setLines(open ? (open.elements || []).map((l) => ({ ...newLine(idOf(l.elementId)), ...l, elementId: idOf(l.elementId) })) : []);
    setDirty(false);
  }, [open?._id, open?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const masterTitle = useMemo(() => Object.fromEntries(masters.map((m) => [m._id, m.title])), [masters]);
  const elementById = useMemo(() => new Map(elements.map((e) => [String(e._id), e])), [elements]);
  const pricing = useMemo(() => buildPricing(joinLines(lines, elementById)), [lines, elementById]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const matchesSearch = !q || p.title.toLowerCase().includes(q);
      const matchesFilter = !activeFilter || (p.filterIds || []).includes(activeFilter);
      return matchesSearch && matchesFilter;
    });
  }, [products, search, activeFilter]);

  const selectedFilter = filters.find((filter) => filter.id === activeFilter) || null;

  const addFilter = async () => {
    const name = newFilterName.trim();
    if (!name) return;
    try {
      setFilterBusy(true);
      const response = await catalogApi.createProductFilter(name);
      setNewFilterName("");
      setActiveFilter(response.data?.id || "");
      toast.success("Filter created");
      await load();
    } catch (e) {
      toast.error(apiError(e, "Failed to create filter"));
    } finally {
      setFilterBusy(false);
    }
  };

  const saveFilterProducts = async (ids) => {
    try {
      setFilterBusy(true);
      await catalogApi.setProductFilterProducts(activeFilter, ids);
      setFilterPicker(false);
      toast.success("Filter products saved");
      await load();
    } catch (e) {
      toast.error(apiError(e, "Failed to save filter products"));
    } finally {
      setFilterBusy(false);
    }
  };

  const deleteFilter = async () => {
    if (!selectedFilter || !window.confirm(`Delete “${selectedFilter.name}” filter? Products will not be deleted.`)) return;
    try {
      setFilterBusy(true);
      await catalogApi.deleteProductFilter(selectedFilter.id);
      setActiveFilter("");
      toast.success("Filter deleted");
      await load();
    } catch (e) {
      toast.error(apiError(e, "Failed to delete filter"));
    } finally {
      setFilterBusy(false);
    }
  };

  const updateLine = (i, patch) => { setLines((ls) => ls.map((l, n) => (n === i ? { ...l, ...patch } : l))); setDirty(true); };
  const moveLine = (i, dir) => {
    setLines((ls) => {
      const j = i + dir;
      if (j < 0 || j >= ls.length) return ls;
      const next = ls.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setDirty(true);
  };

  const applyPicker = (ids) => {
    setLines((ls) => [...ls.filter((l) => ids.includes(l.elementId)), ...ids.filter((id) => !ls.some((l) => l.elementId === id)).map(newLine)]);
    setDirty(true);
    setPicker(false);
  };

  const saveLines = async () => {
    try {
      setSavingLines(true);
      await catalogApi.setProductElements(open._id, lines);
      toast.success("Elements saved");
      load();
    } catch (e) {
      toast.error(apiError(e));
    } finally {
      setSavingLines(false);
    }
  };

  const runConfirm = async () => {
    try {
      setBusy(true);
      await catalogApi.deleteProduct(confirm._id);
      toast.success("Product deleted");
      if (openProductId === confirm._id) onOpenProductChange(null);
      setConfirm(null);
      load();
    } catch (e) {
      toast.error(apiError(e));
    } finally {
      setBusy(false);
    }
  };

  // ── Detail: elements of one product ──
  if (open) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => onOpenProductChange(null)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-indigo-600">
          <FiArrowLeft className="w-4 h-4" /> All products
        </button>
        <Card className="p-4 flex items-center gap-4 flex-wrap">
          <Thumb src={open.images?.[0]} className="h-16 w-16" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900">{open.title}</h2>
              <StatusBadge active={open.isActive} />
            </div>
            <p className="text-sm text-slate-500">
              Shown under: {(open.masterProductIds || []).map(idOf).map((id) => masterTitle[id]).filter(Boolean).join(", ") || "no master product yet"}
            </p>
          </div>
          <button type="button" onClick={() => setForm({ open: true, product: open })} className={btnSecondary}><FiEdit2 className="w-4 h-4" /> Edit</button>
          <button type="button" onClick={() => onOpenBuilder("product", open._id)} className={btnSecondary}><FiLayout className="w-4 h-4" /> Design page</button>
        </Card>

        <SectionHeader
          title="Elements in this product"
          description="Product price = sum of element price × quantity. Add-ons are shown as “+ ₹” and are not part of the “Starts at” price."
          actions={<>
            <button type="button" onClick={() => setPicker(true)} className={btnSecondary}><FiList className="w-4 h-4" /> Add / remove elements</button>
            <button type="button" onClick={() => setElementForm(true)} className={btnSecondary}><FiPlus className="w-4 h-4" /> New element</button>
          </>}
        />

        {lines.length === 0 ? (
          <Empty title="No elements yet" text="Tick elements from the library, or create a new one." />
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full text-sm min-w-[860px]">
              <thead>
                <tr className="text-left text-xs font-semibold text-slate-500 border-b border-slate-100">
                  <th className="px-4 py-2.5">Element</th>
                  <th className="px-2 py-2.5 w-20">Qty</th>
                  <th className="px-2 py-2.5">Row title / note (price details)</th>
                  <th className="px-2 py-2.5 w-32">Icon</th>
                  <th className="px-2 py-2.5 w-24">Add-on</th>
                  <th className="px-2 py-2.5 w-28 text-right">Line total</th>
                  <th className="px-2 py-2.5 w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((l, i) => {
                  const el = elementById.get(l.elementId);
                  const unit = Number(el?.price) || 0;
                  return (
                    <tr key={l.elementId} className="align-top">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Thumb src={el?.images?.[0]?.url} className="h-10 w-10" />
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 truncate">{el?.name || "Missing element"}</p>
                            <p className="text-xs text-slate-500">{unit > 0 ? `${inr(unit)} / ${el?.priceUnit || "piece"}` : "Included (₹0)"}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-3"><input type="number" min="1" className={inputCls} value={l.quantity} onChange={(e) => updateLine(i, { quantity: e.target.value })} /></td>
                      <td className="px-2 py-3 space-y-1.5">
                        <input className={inputCls} value={l.lineTitle} onChange={(e) => updateLine(i, { lineTitle: e.target.value })} placeholder={el?.name || "Row title"} />
                        <input className={inputCls} value={l.shortNote} onChange={(e) => updateLine(i, { shortNote: e.target.value })} placeholder="Note, e.g. Includes oak fluted panel" />
                      </td>
                      <td className="px-2 py-3">
                        <select className={inputCls} value={l.lineIcon} onChange={(e) => updateLine(i, { lineIcon: e.target.value })}>
                          {ICON_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                        </select>
                      </td>
                      <td className="px-2 py-3 pt-4"><Toggle checked={!!l.isOptional} onChange={(isOptional) => updateLine(i, { isOptional })} /></td>
                      <td className="px-2 py-3 pt-4 text-right font-semibold text-slate-800">{unit === 0 ? "Included" : `${l.isOptional ? "+ " : ""}${inr(unit * (Number(l.quantity) || 1))}`}</td>
                      <td className="px-2 py-3">
                        <div className="flex items-center justify-end gap-0.5">
                          <button type="button" title="Move up" onClick={() => moveLine(i, -1)} className="p-1.5 rounded text-slate-400 hover:bg-slate-100"><FiChevronUp className="w-4 h-4" /></button>
                          <button type="button" title="Move down" onClick={() => moveLine(i, 1)} className="p-1.5 rounded text-slate-400 hover:bg-slate-100"><FiChevronDown className="w-4 h-4" /></button>
                          <button type="button" title="Remove" onClick={() => { setLines((ls) => ls.filter((_, n) => n !== i)); setDirty(true); }} className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"><FiX className="w-4 h-4" /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}

        <Card className="p-4 flex items-center justify-between gap-3 flex-wrap sticky bottom-3">
          <div className="text-sm text-slate-600">
            Starts at <span className="font-bold text-slate-900">{inr(pricing.startsAt)}</span>
            <span className="mx-2 text-slate-300">|</span>
            Estimated total <span className="font-bold text-slate-900">{inr(pricing.estimatedTotal)}</span>
            <span className="ml-2 text-xs text-slate-400">(default prices)</span>
          </div>
          <div className="flex items-center gap-2">
            {dirty && <span className="text-xs font-semibold text-amber-600">Unsaved changes</span>}
            <button type="button" disabled={!dirty || savingLines} onClick={saveLines} className={btnPrimary}>{savingLines ? "Saving…" : "Save elements"}</button>
          </div>
        </Card>

        <PickerModal
          isOpen={picker}
          onClose={() => setPicker(false)}
          title={`Elements in ${open.title}`}
          description="Tick the elements this product is made of. Remember to press “Save elements” after."
          items={elements.map((e) => ({ id: String(e._id), title: e.name, subtitle: `${Number(e.price) > 0 ? `${inr(e.price)} / ${e.priceUnit}` : "Included"}${e.isActive === false ? " · hidden" : ""}`, image: e.images?.[0]?.url }))}
          selectedIds={lines.map((l) => l.elementId)}
          onSave={applyPicker}
          emptyText="No elements yet. Use “New element”."
        />
        <ElementForm
          isOpen={elementForm}
          onClose={() => setElementForm(false)}
          nextOrder={elements.length + 1}
          onSaved={(saved) => {
            setElementForm(false);
            if (saved?._id) {
              setElements((es) => [saved, ...es]);
              setLines((ls) => [...ls, newLine(String(saved._id))]);
              setDirty(true);
            }
          }}
        />
        <ProductForm isOpen={form.open} product={form.product} masters={masters} onClose={() => setForm({ open: false, product: null })} onSaved={() => { setForm({ open: false, product: null }); load(); }} />
      </div>
    );
  }

  // ── List ──
  return (
    <div className="space-y-4">
      <SectionHeader
        title="Products"
        description="Designs such as “Fluted Oak TV Wall”. Tick the master products each one shows under, then open it to add its elements."
        actions={<>
          <SearchBox value={search} onChange={setSearch} placeholder="Search products…" />
          <button type="button" onClick={() => setForm({ open: true, product: null })} className={btnPrimary}><FiPlus className="w-4 h-4" /> New product</button>
        </>}
      />

      {loading ? (
        <Empty title="Loading…" />
      ) : shown.length === 0 ? (
        <Empty title={products.length === 0 ? "No products yet" : "No product matches"} text={products.length === 0 ? "Create a product and tick where it should show." : ""} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500 border-b border-slate-100">
                <th className="px-4 py-2.5">Product</th>
                <th className="px-2 py-2.5">Master products</th>
                <th className="px-2 py-2.5 w-24">Elements</th>
                <th className="px-2 py-2.5 w-40">Price</th>
                <th className="px-2 py-2.5 w-24">Status</th>
                <th className="px-2 py-2.5 w-36" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((p) => {
                const ms = (p.masterProductIds || []).map(idOf).map((id) => masterTitle[id]).filter(Boolean);
                return (
                  <tr key={p._id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => onOpenProductChange(p._id)} className="flex items-center gap-3 text-left group">
                        <Thumb src={p.images?.[0]} className="h-10 w-10" />
                        <span className="font-semibold text-slate-800 group-hover:text-indigo-600">{p.title}</span>
                      </button>
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex flex-wrap gap-1">
                        {ms.length === 0 ? <span className="text-xs text-amber-600 font-semibold">Not shown anywhere</span> : ms.map((t) => <span key={t} className="text-[11px] font-semibold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">{t}</span>)}
                      </div>
                    </td>
                    <td className="px-2 py-3 text-slate-600">{p.elementCount}</td>
                    <td className="px-2 py-3 text-slate-600">
                      <span className="font-semibold text-slate-800">{inr(p.startsAt)}</span>
                      {p.estimatedTotal !== p.startsAt && <span className="text-xs text-slate-400"> · total {inr(p.estimatedTotal)}</span>}
                    </td>
                    <td className="px-2 py-3"><StatusBadge active={p.isActive} /></td>
                    <td className="px-2 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button type="button" onClick={() => onOpenProductChange(p._id)} className={btnSecondary}>Elements <FiChevronRight className="w-4 h-4" /></button>
                        <button type="button" title="Edit" onClick={() => setForm({ open: true, product: p })} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"><FiEdit2 className="w-4 h-4" /></button>
                        <button type="button" title="Delete" onClick={() => setConfirm(p)} className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50"><FiTrash2 className="w-4 h-4" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      <ProductForm
        isOpen={form.open}
        product={form.product}
        masters={masters}
        nextOrder={products.length + 1}
        onClose={() => setForm({ open: false, product: null })}
        onSaved={(saved) => { const wasNew = !form.product; setForm({ open: false, product: null }); load(); if (wasNew && saved?._id) onOpenProductChange(saved._id); }}
      />
      <ConfirmModal
        isOpen={!!confirm}
        onClose={() => setConfirm(null)}
        title="Delete product"
        text={confirm ? `Delete “${confirm.title}”? Its elements stay in the library.` : ""}
        onConfirm={runConfirm}
        busy={busy}
      />
    </div>
  );
};

export default ProductsTab;

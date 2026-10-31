import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiPlus, FiEdit2, FiTrash2, FiArrowLeft, FiChevronRight, FiList, FiX } from "react-icons/fi";
import { toast } from "react-hot-toast";
import { catalogApi, apiError } from "./api";
import { MasterProductForm, ProductForm } from "./forms";
import { SectionHeader, Card, Empty, Thumb, StatusBadge, PickerModal, ConfirmModal, btnPrimary, btnSecondary, inr, idOf } from "./ui";

// Step 1 — Master Products. A card per master product; opening one lists the products ticked
// into it, with "Add / remove products" (tick picker) and "New product".
const MasterProductsTab = ({ zones = [], onOpenProduct }) => {
  const [masters, setMasters] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState(null);

  const [form, setForm] = useState({ open: false, master: null });
  const [productForm, setProductForm] = useState(false);
  const [picker, setPicker] = useState(false);
  const [pickerSaving, setPickerSaving] = useState(false);
  const [confirm, setConfirm] = useState(null); // { kind: 'master' | 'unlink', item }
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [m, p] = await Promise.all([catalogApi.getMasters(), catalogApi.getProducts()]);
      setMasters(m.data || []);
      setProducts(p.data || []);
    } catch (e) {
      toast.error(apiError(e, "Failed to load master products"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const open = masters.find((m) => m._id === openId) || null;
  const zoneName = useMemo(() => Object.fromEntries(zones.map((z) => [String(z._id || z.id), z.name])), [zones]);
  const inOpen = useMemo(
    () => (open ? products.filter((p) => (p.masterProductIds || []).map(idOf).includes(open._id)) : []),
    [open, products]
  );

  const saveTicks = async (ids) => {
    try {
      setPickerSaving(true);
      await catalogApi.setMasterProducts(open._id, ids);
      toast.success("Products updated");
      setPicker(false);
      load();
    } catch (e) {
      toast.error(apiError(e));
    } finally {
      setPickerSaving(false);
    }
  };

  const runConfirm = async () => {
    try {
      setBusy(true);
      if (confirm.kind === "master") {
        await catalogApi.deleteMaster(confirm.item._id);
        toast.success("Master product deleted");
        if (openId === confirm.item._id) setOpenId(null);
      } else {
        await catalogApi.setMasterProducts(open._id, inOpen.filter((p) => p._id !== confirm.item._id).map((p) => p._id));
        toast.success("Removed from this master product");
      }
      setConfirm(null);
      load();
    } catch (e) {
      toast.error(apiError(e));
    } finally {
      setBusy(false);
    }
  };

  // ── Detail: products of one master product ──
  if (open) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => setOpenId(null)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-indigo-600">
          <FiArrowLeft className="w-4 h-4" /> All master products
        </button>
        <Card className="p-4 flex items-center gap-4">
          <Thumb src={open.imageUrl} className="h-16 w-16" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900">{open.title}</h2>
              <StatusBadge active={open.isActive} />
            </div>
            <p className="text-sm text-slate-500">{open.description || "No description"}</p>
          </div>
          <button type="button" onClick={() => setForm({ open: true, master: open })} className={btnSecondary}><FiEdit2 className="w-4 h-4" /> Edit</button>
        </Card>

        <SectionHeader
          title={`Products in ${open.title}`}
          description="These products show when a customer opens this master product."
          actions={<>
            <button type="button" onClick={() => setPicker(true)} className={btnSecondary}><FiList className="w-4 h-4" /> Add / remove products</button>
            <button type="button" onClick={() => setProductForm(true)} className={btnPrimary}><FiPlus className="w-4 h-4" /> New product</button>
          </>}
        />

        {inOpen.length === 0 ? (
          <Empty title="No products here yet" text="Tick existing products, or create a new one." />
        ) : (
          <Card className="divide-y divide-slate-100">
            {inOpen.map((p) => (
              <div key={p._id} className="flex items-center gap-3 px-4 py-3">
                <Thumb src={p.images?.[0]} />
                <button type="button" onClick={() => onOpenProduct(p._id)} className="min-w-0 flex-1 text-left group">
                  <p className="text-sm font-semibold text-slate-800 group-hover:text-indigo-600 truncate">{p.title}</p>
                  <p className="text-xs text-slate-500">{p.elementCount} element{p.elementCount === 1 ? "" : "s"} · Starts at {inr(p.startsAt)}</p>
                </button>
                <StatusBadge active={p.isActive} />
                <button type="button" onClick={() => onOpenProduct(p._id)} className={btnSecondary}>Elements <FiChevronRight className="w-4 h-4" /></button>
                <button type="button" title="Remove from this master product" onClick={() => setConfirm({ kind: "unlink", item: p })} className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"><FiX className="w-4 h-4" /></button>
              </div>
            ))}
          </Card>
        )}

        <PickerModal
          isOpen={picker}
          onClose={() => setPicker(false)}
          title={`Products in ${open.title}`}
          description="Tick the products to show under this master product."
          items={products.map((p) => ({ id: p._id, title: p.title, subtitle: `${p.elementCount} elements · Starts at ${inr(p.startsAt)}`, image: p.images?.[0] }))}
          selectedIds={inOpen.map((p) => p._id)}
          onSave={saveTicks}
          saving={pickerSaving}
          emptyText="No products yet. Use “New product”."
        />
        <ProductForm
          isOpen={productForm}
          onClose={() => setProductForm(false)}
          masters={masters}
          defaultMasterIds={[open._id]}
          nextOrder={products.length + 1}
          onSaved={() => { setProductForm(false); load(); }}
        />
        <MasterProductForm isOpen={form.open} master={form.master} zones={zones} onClose={() => setForm({ open: false, master: null })} onSaved={() => { setForm({ open: false, master: null }); load(); }} />
        <ConfirmModal
          isOpen={!!confirm}
          onClose={() => setConfirm(null)}
          title="Remove product"
          text={confirm ? `Remove “${confirm.item.title}” from ${open.title}? The product itself is not deleted.` : ""}
          confirmLabel="Remove"
          onConfirm={runConfirm}
          busy={busy}
        />
      </div>
    );
  }

  // ── List ──
  return (
    <div className="space-y-4">
      <SectionHeader
        title="Master Products"
        description="Tiles on the customer's Interior page, e.g. TV Wall or Mandir. Open one to choose its products."
        actions={<button type="button" onClick={() => setForm({ open: true, master: null })} className={btnPrimary}><FiPlus className="w-4 h-4" /> New master product</button>}
      />

      {loading ? (
        <Empty title="Loading…" />
      ) : masters.length === 0 ? (
        <Empty title="No master products yet" text="Create the first one, e.g. “TV Wall”." />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {masters.map((m) => {
            const zoneIds = (m.zoneIds || []).map(idOf);
            return (
              <Card key={m._id} className="overflow-hidden flex flex-col hover:shadow-md transition">
                <button type="button" onClick={() => setOpenId(m._id)} className="text-left">
                  <div className="aspect-[16/9] bg-slate-100">
                    {m.imageUrl ? <img src={m.imageUrl} alt="" className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-3xl font-black text-slate-300">{m.title.charAt(0)}</div>}
                  </div>
                  <div className="px-4 pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-slate-900 truncate">{m.title}</p>
                      <StatusBadge active={m.isActive} />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {m.productCount} product{m.productCount === 1 ? "" : "s"} · {zoneIds.length === 0 ? "All zones" : zoneIds.map((z) => zoneName[z] || "Zone").join(", ")}
                    </p>
                  </div>
                </button>
                <div className="px-4 py-3 mt-auto flex items-center gap-2">
                  <button type="button" onClick={() => setOpenId(m._id)} className={`${btnSecondary} flex-1`}>Products <FiChevronRight className="w-4 h-4" /></button>
                  <button type="button" title="Edit" onClick={() => setForm({ open: true, master: m })} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"><FiEdit2 className="w-4 h-4" /></button>
                  <button type="button" title="Delete" onClick={() => setConfirm({ kind: "master", item: m })} className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50"><FiTrash2 className="w-4 h-4" /></button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <MasterProductForm
        isOpen={form.open}
        master={form.master}
        zones={zones}
        nextOrder={masters.length + 1}
        onClose={() => setForm({ open: false, master: null })}
        onSaved={(saved) => { setForm({ open: false, master: null }); load(); if (!form.master && saved?._id) setOpenId(saved._id); }}
      />
      <ConfirmModal
        isOpen={!!confirm}
        onClose={() => setConfirm(null)}
        title="Delete master product"
        text={confirm ? `Delete “${confirm.item.title}”? Its products are not deleted; they are only removed from it.` : ""}
        onConfirm={runConfirm}
        busy={busy}
      />
    </div>
  );
};

export default MasterProductsTab;

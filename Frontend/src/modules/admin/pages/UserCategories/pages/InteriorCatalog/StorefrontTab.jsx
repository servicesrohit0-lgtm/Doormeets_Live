import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiChevronUp, FiChevronDown, FiAlertCircle } from "react-icons/fi";
import { toast } from "react-hot-toast";
import api from "../../../../../../services/api";
import InteriorBannerManager from "../InteriorBannerManager";
import { catalogApi, apiError } from "./api";
import { SectionHeader, Card, Empty, Field, Toggle, Thumb, inputCls, btnPrimary, btnSecondary, inr } from "./ui";
import PageSectionsEditor from "./PageSectionsEditor";

// Step 5 — Storefront: everything on the customer's Interior page (/user/interior) that is not a
// Master Product tile: the top banners, the highlights strip ("Premium Materials" ...), the section
// headings, the consultation card, and which products appear in "Inspired Spaces".

const HIGHLIGHT_ICONS = [
  { value: "leaf", label: "Leaf" }, { value: "drop", label: "Water drop" }, { value: "diamond", label: "Diamond" },
  { value: "home", label: "Home" }, { value: "shield", label: "Shield" }, { value: "truck", label: "Delivery" },
  { value: "tool", label: "Tool" }, { value: "clock", label: "Calendar" }, { value: "star", label: "Star" }
];

const SubHeading = ({ n, title, text }) => (
  <div>
    <h3 className="text-base font-bold text-slate-900"><span className="text-indigo-600 mr-1.5">{n}.</span>{title}</h3>
    {text && <p className="text-sm text-slate-500 mt-0.5">{text}</p>}
  </div>
);

// ── Page texts ───────────────────────────────────────────────────────────────────────────────
const PageTexts = () => {
  const [cfg, setCfg] = useState(null);
  const [products, setProducts] = useState([]);
  const [elements, setElements] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get("/admin/interior-storefront-config"),
      catalogApi.getProducts(),
      catalogApi.getElements()
    ])
      .then(([configRes, productRes, elementRes]) => {
        setCfg(configRes.data?.data || null);
        setProducts(productRes.data || []);
        setElements(elementRes.data || []);
      })
      .catch(() => toast.error("Could not load the page texts"));
  }, []);

  if (!cfg) return <Empty title="Loading…" />;
  const set = (patch) => setCfg((c) => ({ ...c, ...patch }));
  const setHighlight = (i, patch) => set({ highlights: cfg.highlights.map((h, n) => (n === i ? { ...h, ...patch } : h)) });

  const save = async () => {
    try {
      setSaving(true);
      const res = await api.put("/admin/interior-storefront-config", cfg);
      setCfg((c) => ({ ...c, ...(res.data?.data || {}) }));
      toast.success("Page texts saved");
    } catch (e) {
      toast.error(apiError(e, "Could not save"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-5 space-y-5">
      <Field label="Highlights strip (up to 4)" hint="The row under the banner, e.g. Premium Materials. Leave it empty to hide the strip.">
        <div className="space-y-2">
          {cfg.highlights.map((h, i) => (
            <div key={i} className="grid grid-cols-[150px_1fr_auto] gap-2 items-center">
              <select className={inputCls} value={h.icon} onChange={(e) => setHighlight(i, { icon: e.target.value })}>
                {HIGHLIGHT_ICONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <input className={inputCls} maxLength={40} value={h.title} onChange={(e) => setHighlight(i, { title: e.target.value })} placeholder="e.g. Premium Materials" />
              <button type="button" onClick={() => set({ highlights: cfg.highlights.filter((_, n) => n !== i) })} className="px-3 py-2 rounded-lg text-red-600 hover:bg-red-50 text-sm font-semibold">Remove</button>
            </div>
          ))}
          {cfg.highlights.length < 4 && (
            <button type="button" onClick={() => set({ highlights: [...cfg.highlights, { icon: "leaf", title: "" }] })} className={btnSecondary}>+ Add item</button>
          )}
        </div>
      </Field>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Master products heading"><input className={inputCls} maxLength={60} value={cfg.roomsTitle} onChange={(e) => set({ roomsTitle: e.target.value })} /></Field>
        <Field label="Inspired Spaces heading"><input className={inputCls} maxLength={60} value={cfg.inspiredTitle} onChange={(e) => set({ inspiredTitle: e.target.value })} /></Field>
      </div>

      <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-3">
        <p className="text-sm font-semibold text-slate-700">Consultation card (bottom of the page)</p>
        <input className={inputCls} maxLength={80} value={cfg.offerTitle} onChange={(e) => set({ offerTitle: e.target.value })} placeholder="Title" />
        <input className={inputCls} maxLength={160} value={cfg.offerSubtitle} onChange={(e) => set({ offerSubtitle: e.target.value })} placeholder="Short text" />
        <input className={inputCls} maxLength={40} value={cfg.offerCta} onChange={(e) => set({ offerCta: e.target.value })} placeholder="Button text" />
      </div>

      <PageSectionsEditor
        kind="storefront"
        sections={cfg.pageSections || []}
        products={products}
        elements={elements}
        onChange={(pageSections) => set({ pageSections })}
      />

      <div className="flex justify-end">
        <button type="button" disabled={saving} onClick={save} className={btnPrimary}>{saving ? "Saving…" : "Save texts"}</button>
      </div>
    </Card>
  );
};

// ── Inspired Spaces ──────────────────────────────────────────────────────────────────────────
const InspiredSpaces = () => {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const [p, e] = await Promise.all([catalogApi.getProducts(), catalogApi.getElements()]);
      const elementImage = new Map((e.data || []).map((el) => [String(el._id), el.images?.[0]?.url]));
      setProducts((p.data || []).map((prod) => ({
        ...prod,
        cover: prod.images?.[0] || (prod.elements || []).map((l) => elementImage.get(String(l.elementId))).find(Boolean) || ""
      })));
    } catch (err) {
      toast.error(apiError(err, "Failed to load products"));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(
    () => products.filter((p) => p.showInInspired).sort((a, b) => (a.inspiredOrder || 0) - (b.inspiredOrder || 0)),
    [products]
  );
  const others = useMemo(() => products.filter((p) => !p.showInInspired), [products]);

  const update = async (prod, body) => {
    try {
      setBusyId(prod._id);
      await catalogApi.updateProduct(prod._id, body);
      await load();
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setBusyId(null);
    }
  };

  const toggle = (prod, on) => update(prod, { showInInspired: on, inspiredOrder: on ? shown.length + 1 : 0 });

  const move = async (index, dir) => {
    const a = shown[index];
    const b = shown[index + dir];
    if (!a || !b) return;
    try {
      setBusyId(a._id);
      // Re-number the whole list so ties/gaps never leave the order ambiguous.
      const order = shown.map((p) => p._id);
      [order[index], order[index + dir]] = [order[index + dir], order[index]];
      await Promise.all(order.map((id, n) => catalogApi.updateProduct(id, { inspiredOrder: n + 1 })));
      await load();
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <Empty title="Loading…" />;
  if (products.length === 0) return <Empty title="No products yet" text="Create products first, then pick the ones to show here." />;

  const Row = ({ prod, index }) => (
    <div className="flex items-center gap-3 px-4 py-3">
      <Thumb src={prod.cover} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-800 truncate">{prod.title}</p>
        <p className="text-xs text-slate-500">Starts at {inr(prod.startsAt)} · {prod.elementCount} element{prod.elementCount === 1 ? "" : "s"}</p>
        {prod.showInInspired && !prod.cover && (
          <p className="text-[11px] text-amber-600 font-semibold flex items-center gap-1 mt-0.5"><FiAlertCircle className="w-3 h-3" /> No photo yet — it will not show until the product or an element has an image.</p>
        )}
        {prod.showInInspired && !(prod.masterProductIds || []).length && (
          <p className="text-[11px] text-amber-600 font-semibold flex items-center gap-1 mt-0.5"><FiAlertCircle className="w-3 h-3" /> Not under any master product — customers will not see it.</p>
        )}
      </div>
      {prod.showInInspired && (
        <div className="flex items-center">
          <button type="button" disabled={index === 0 || busyId} onClick={() => move(index, -1)} className="p-1.5 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"><FiChevronUp className="w-4 h-4" /></button>
          <button type="button" disabled={index === shown.length - 1 || busyId} onClick={() => move(index, 1)} className="p-1.5 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"><FiChevronDown className="w-4 h-4" /></button>
        </div>
      )}
      <Toggle checked={!!prod.showInInspired} onChange={(on) => !busyId && toggle(prod, on)} />
    </div>
  );

  return (
    <div className="space-y-4">
      {shown.length === 0 && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3">Nothing is ticked, so the Inspired Spaces strip is hidden on the Interior page.</p>
      )}
      <Card className="divide-y divide-slate-100">
        {shown.map((p, i) => <Row key={p._id} prod={p} index={i} />)}
        {others.map((p) => <Row key={p._id} prod={p} index={-1} />)}
      </Card>
    </div>
  );
};

const StorefrontTab = () => (
  <div className="space-y-8">
    <SectionHeader title="Storefront" description="What customers see on the Interior page (/user/interior), apart from the Master Product tiles." />

    <div className="space-y-3">
      <SubHeading n={1} title="Top banners" text="Photo, heading, button and badges of the banner slider." />
      <InteriorBannerManager />
    </div>

    <div className="space-y-3">
      <SubHeading n={2} title="Highlights, page texts & sections" text="Edit page text and add ordered galleries, details, offers, warranty or reels." />
      <PageTexts />
    </div>

    <div className="space-y-3">
      <SubHeading n={3} title="Inspired Spaces" text="Tick the products to show in the strip, and set their order. Tapping a card opens that product." />
      <InspiredSpaces />
    </div>
  </div>
);

export default StorefrontTab;

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiPlus, FiTrash2, FiSave } from "react-icons/fi";
import { toast } from "react-hot-toast";
import { catalogApi, apiError } from "./api";
import DesignFields from "./DesignFields";
import { Card, Empty, Field, Toggle, MultiImageInput, inputCls, btnPrimary, btnSecondary } from "./ui";
import InteriorProductView from "../../../../../../components/interior/InteriorProductView";
import ConsultantElementDetailRenderer from "../../../../../../components/consultant/ConsultantElementDetailRenderer";
import { joinLines, buildPricing } from "../../../../../../utils/interiorPricing";

// Step 4 — Page Builder. Pick a product or an element, fill its page on the left and see exactly
// what the customer sees on the right.

const SPEC_ICONS = [
  { id: "material", label: "Material" },
  { id: "size", label: "Size" },
  { id: "color", label: "Colour" },
  { id: "profile", label: "Profile" },
  { id: "surface", label: "Surface" },
  { id: "application", label: "Application" },
  { id: "warranty", label: "Warranty" },
  { id: "box", label: "Other" }
];

const PRODUCT_FIELDS = ["title", "images", "conceptBadge", "dimensionNote", "extraCostNote", "description", "estimatedTotalNote", "consultationNote", "showMaterialSampleBanner", "materialSampleText", "faqs"];
const ELEMENT_FIELDS = ["name", "images", "badge", "breadcrumb", "subtitle", "deliveryNote", "specifications", "includedItems", "accordions", "disclaimer"];
const pick = (obj, keys) => Object.fromEntries(keys.map((k) => [k, obj[k]]));

// Fixed-position bars inside the preview stick to the phone frame (transform makes the frame
// their containing block) instead of the admin window.
const PhonePreview = ({ children }) => (
  <div className="mx-auto w-[360px] max-w-full">
    <div className="relative h-[700px] rounded-[2.2rem] border-[10px] border-slate-900 bg-white overflow-hidden shadow-xl" style={{ transform: "translateZ(0)" }}>
      <div className="h-full overflow-y-auto overflow-x-hidden">{children}</div>
    </div>
    <p className="text-center text-xs text-slate-400 mt-2">Live preview · default prices</p>
  </div>
);

const ListEditor = ({ items = [], onChange, empty, render, add, addLabel }) => (
  <div className="space-y-2">
    {items.length === 0 && <p className="text-xs text-slate-400">{empty}</p>}
    {items.map((it, i) => (
      <div key={i} className="flex items-start gap-2">
        <div className="flex-1 min-w-0">{render(it, (patch) => onChange(items.map((x, n) => (n === i ? (typeof patch === "object" && !Array.isArray(patch) && typeof x === "object" ? { ...x, ...patch } : patch) : x))))}</div>
        <button type="button" title="Remove" onClick={() => onChange(items.filter((_, n) => n !== i))} className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"><FiTrash2 className="w-4 h-4" /></button>
      </div>
    ))}
    <button type="button" onClick={() => onChange([...items, add()])} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"><FiPlus className="w-3.5 h-3.5" /> {addLabel}</button>
  </div>
);

const Section = ({ title, children }) => (
  <div className="space-y-3">
    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">{title}</h4>
    {children}
  </div>
);

const PageBuilderTab = ({ target, onTargetChange }) => {
  // Layout of every Product / Element page (which sections show, headings, button texts). Editable
  // here in the "Layout" tab; the preview always reflects it, saved or not.
  const [design, setDesignState] = useState(null);
  const [designDirty, setDesignDirty] = useState(false);
  const [designSaving, setDesignSaving] = useState(false);
  const [mode, setMode] = useState("content"); // "content" (this item) | "layout" (all pages)
  const loadDesign = useCallback(() => catalogApi.getPageDesign().then((r) => { setDesignState(r.data); setDesignDirty(false); }).catch(() => {}), []);
  useEffect(() => { loadDesign(); }, [loadDesign]);
  const changeDesign = (k, patch) => { setDesignState((d) => ({ ...d, [k]: { ...d[k], ...patch } })); setDesignDirty(true); };
  const saveDesign = async () => {
    try {
      setDesignSaving(true);
      const res = await catalogApi.savePageDesign(design);
      setDesignState(res.data);
      setDesignDirty(false);
      toast.success("Layout saved — every product and element page uses it now");
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setDesignSaving(false);
    }
  };
  const [products, setProducts] = useState([]);
  const [elements, setElements] = useState([]);
  const [draft, setDraft] = useState(null);
  // Which item the draft belongs to ("kind:id"). Switching product <-> element renders once before
  // the new draft loads; the form must not render the previous item's draft in the other layout.
  const [draftKey, setDraftKey] = useState(null);
  const [productDetail, setProductDetail] = useState(null); // product incl. elementDocs (for the preview)
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const kind = target?.kind || "product";

  // Open with something selected instead of an empty screen.
  useEffect(() => {
    if (target?.id) return;
    const first = kind === "product" ? products[0]?._id : elements[0]?._id;
    if (first) onTargetChange({ kind, id: first });
  }, [target?.id, kind, products, elements]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadLists = useCallback(async () => {
    try {
      const [p, e] = await Promise.all([catalogApi.getProducts(), catalogApi.getElements()]);
      setProducts(p.data || []);
      setElements(e.data || []);
    } catch (err) {
      toast.error(apiError(err, "Failed to load"));
    }
  }, []);
  useEffect(() => { loadLists(); }, [loadLists]);

  // Load the picked item into the draft.
  useEffect(() => {
    setDirty(false);
    if (!target?.id) { setDraft(null); setProductDetail(null); return; }
    if (target.kind === "product") {
      catalogApi.getProduct(target.id)
        .then((res) => {
          const p = res.data;
          setProductDetail(p);
          setDraft({ ...pick(p, PRODUCT_FIELDS), images: p.images || [], faqs: p.faqs || [] });
          setDraftKey(`product:${target.id}`);
        })
        .catch((err) => toast.error(apiError(err, "Failed to load product")));
    } else {
      const el = elements.find((e) => e._id === target.id);
      if (el) {
        setProductDetail(null);
        setDraft({
          ...pick(el, ELEMENT_FIELDS),
          images: el.images || [], specifications: el.specifications || [],
          includedItems: el.includedItems || [], accordions: el.accordions || []
        });
        setDraftKey(`element:${target.id}`);
      }
    }
  }, [target?.kind, target?.id, elements.length, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = !!draft && !!target?.id && draftKey === `${kind}:${target.id}`;

  const set = (patch) => { setDraft((d) => ({ ...d, ...patch })); setDirty(true); };

  const save = async () => {
    try {
      setSaving(true);
      if (kind === "product") {
        await catalogApi.updateProduct(target.id, { ...draft, faqs: (draft.faqs || []).filter((f) => f.q && f.a) });
      } else {
        await catalogApi.updateElement(target.id, { ...draft, includedItems: draft.includedItems.filter((i) => i.trim()) });
      }
      toast.success("Page saved");
      setDirty(false);
      loadLists();
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setSaving(false);
    }
  };

  // Preview data for a product page.
  const productPreview = useMemo(() => {
    if (kind !== "product" || !ready || !productDetail) return null;
    const byId = new Map((productDetail.elementDocs || []).map((e) => [String(e._id), e]));
    const joined = joinLines(productDetail.elements, byId);
    const { priceDetails, startsAt, estimatedTotal } = buildPricing(joined);
    return { product: { ...draft, startsAt, estimatedTotal }, priceDetails, elements: joined };
  }, [kind, ready, draft, productDetail]);

  const options = kind === "product"
    ? products.map((p) => ({ id: p._id, title: p.title }))
    : elements.map((e) => ({ id: e._id, title: e.name }));

  const switchKind = (k) => onTargetChange({ kind: k, id: (k === "product" ? products[0]?._id : elements[0]?._id) || null });

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Page Design</h2>
          <p className="text-sm text-slate-500">Pick any product or element, edit its page and see it exactly as customers will. “Layout” sets the look of all pages.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            {["product", "element"].map((k) => (
              <button key={k} type="button" onClick={() => switchKind(k)}
                className={`px-3 py-1.5 rounded-md text-sm font-semibold transition ${kind === k ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
                {k === "product" ? "Products" : "Elements"}
              </button>
            ))}
          </div>
          <select className={`${inputCls} w-64`} value={target?.id || ""} onChange={(e) => onTargetChange({ kind, id: e.target.value || null })}>
            <option value="">Select {kind === "product" ? "a product" : "an element"}…</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
          </select>
        </div>
      </div>

      {!ready ? (
        target?.id ? (
          <Empty title="Loading…" />
        ) : (
          <Empty title={`Select a ${kind} to design`} text={options.length === 0 ? `Create a ${kind} first.` : ""} />
        )
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-6 items-start">
          <Card className="p-5 space-y-6">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {[["content", `This ${kind}'s content`], ["layout", "Layout (all pages)"]].map(([m, label]) => (
                <button key={m} type="button" onClick={() => setMode(m)} className={`px-3 py-1.5 rounded-md text-sm font-semibold transition ${mode === m ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>{label}</button>
              ))}
            </div>

            {mode === "layout" && design && <DesignFields kind={kind} design={design} onChange={changeDesign} />}

            {mode === "content" && (kind === "product" ? (
              <>
                <Section title="Top of the page">
                  <Field label="Hero images" hint="The first image is the cover; customers can swipe through all of them.">
                    <MultiImageInput value={draft.images} onChange={(images) => set({ images })} />
                  </Field>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Tag above the name"><input className={inputCls} value={draft.conceptBadge} onChange={(e) => set({ conceptBadge: e.target.value })} placeholder="COMPLETE WALL CONCEPT" /></Field>
                    <Field label="Name"><input className={inputCls} value={draft.title} onChange={(e) => set({ title: e.target.value })} /></Field>
                    <Field label="Size note (next to the price)"><input className={inputCls} value={draft.dimensionNote} onChange={(e) => set({ dimensionNote: e.target.value })} placeholder="for up to 8 × 10 ft wall" /></Field>
                    <Field label="Extra cost note"><input className={inputCls} value={draft.extraCostNote} onChange={(e) => set({ extraCostNote: e.target.value })} placeholder="TV unit & LED lighting cost extra" /></Field>
                  </div>
                  <Field label="Description"><textarea rows={2} className={inputCls} value={draft.description} onChange={(e) => set({ description: e.target.value })} /></Field>
                </Section>
                <Section title="Price details">
                  <p className="text-xs text-slate-500">Rows come from the product's elements (Products step) and their prices.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Note under estimated total"><input className={inputCls} value={draft.estimatedTotalNote} onChange={(e) => set({ estimatedTotalNote: e.target.value })} placeholder="Final quotation after site measurement…" /></Field>
                    <Field label="Note in the booking bar"><input className={inputCls} value={draft.consultationNote} onChange={(e) => set({ consultationNote: e.target.value })} placeholder="Adjusted in final bill" /></Field>
                  </div>
                </Section>
                <Section title="More">
                  <Toggle checked={!!draft.showMaterialSampleBanner} onChange={(v) => set({ showMaterialSampleBanner: v })} label="Show material samples banner" />
                  {draft.showMaterialSampleBanner && (
                    <input className={inputCls} value={draft.materialSampleText} onChange={(e) => set({ materialSampleText: e.target.value })} placeholder="Touch & feel material samples at home" />
                  )}
                  <Field label="FAQ">
                    <ListEditor
                      items={draft.faqs}
                      onChange={(faqs) => set({ faqs })}
                      empty="No questions yet."
                      addLabel="Add question"
                      add={() => ({ q: "", a: "" })}
                      render={(f, upd) => (
                        <div className="space-y-1.5">
                          <input className={inputCls} value={f.q} onChange={(e) => upd({ q: e.target.value })} placeholder="Question" />
                          <textarea rows={2} className={inputCls} value={f.a} onChange={(e) => upd({ a: e.target.value })} placeholder="Answer" />
                        </div>
                      )}
                    />
                  </Field>
                </Section>
              </>
            ) : (
              <>
                <Section title="Top of the page">
                  <Field label="Images" hint="The first image is the cover.">
                    <MultiImageInput value={draft.images} onChange={(images) => set({ images })} asObjects folder="consultant_products" />
                  </Field>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Name"><input className={inputCls} value={draft.name} onChange={(e) => set({ name: e.target.value })} /></Field>
                    <Field label="Badge"><input className={inputCls} value={draft.badge} onChange={(e) => set({ badge: e.target.value })} placeholder="Included in this design" /></Field>
                    <Field label="Breadcrumb" hint="Empty = “<product> > Element”."><input className={inputCls} value={draft.breadcrumb} onChange={(e) => set({ breadcrumb: e.target.value })} /></Field>
                    <Field label="Price note"><input className={inputCls} value={draft.deliveryNote} onChange={(e) => set({ deliveryNote: e.target.value })} placeholder="Delivery & other charges included" /></Field>
                  </div>
                  <Field label="Short description"><textarea rows={2} className={inputCls} value={draft.subtitle} onChange={(e) => set({ subtitle: e.target.value })} placeholder="Natural-oak vertical fluted panel with a clean architectural finish." /></Field>
                </Section>
                <Section title="Product specifications">
                  <ListEditor
                    items={draft.specifications}
                    onChange={(specifications) => set({ specifications })}
                    empty="No specifications yet."
                    addLabel="Add specification"
                    add={() => ({ icon: "box", label: "", value: "" })}
                    render={(s, upd) => (
                      <div className="grid grid-cols-[120px_1fr_1fr] gap-2">
                        <select className={inputCls} value={s.icon} onChange={(e) => upd({ icon: e.target.value })}>
                          {SPEC_ICONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                        </select>
                        <input className={inputCls} value={s.label} onChange={(e) => upd({ label: e.target.value })} placeholder="Label (Material)" />
                        <input className={inputCls} value={s.value} onChange={(e) => upd({ value: e.target.value })} placeholder="Value (WPC)" />
                      </div>
                    )}
                  />
                </Section>
                <Section title="Included with this element">
                  <ListEditor
                    items={draft.includedItems}
                    onChange={(includedItems) => set({ includedItems })}
                    empty="Nothing listed yet."
                    addLabel="Add item"
                    add={() => ""}
                    render={(item, upd) => <input className={inputCls} value={item} onChange={(e) => upd(e.target.value)} placeholder="e.g. Product delivery" />}
                  />
                </Section>
                <Section title="Expandable sections">
                  <ListEditor
                    items={draft.accordions}
                    onChange={(accordions) => set({ accordions })}
                    empty="No sections yet."
                    addLabel="Add section"
                    add={() => ({ title: "", content: "" })}
                    render={(a, upd) => (
                      <div className="space-y-1.5">
                        <input className={inputCls} value={a.title} onChange={(e) => upd({ title: e.target.value })} placeholder="Title (Product & care details)" />
                        <textarea rows={2} className={inputCls} value={a.content} onChange={(e) => upd({ content: e.target.value })} placeholder="Content" />
                      </div>
                    )}
                  />
                </Section>
                <Field label="Disclaimer"><input className={inputCls} value={draft.disclaimer} onChange={(e) => set({ disclaimer: e.target.value })} placeholder="Actual product colour may vary slightly…" /></Field>
              </>
            ))}

            {mode === "content" ? (
              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100 sticky bottom-0 bg-white">
                {dirty && <span className="text-xs font-semibold text-amber-600 mr-auto">Unsaved changes</span>}
                <button type="button" disabled={!dirty} onClick={() => setReloadKey((k) => k + 1)} className={btnSecondary}>Discard</button>
                <button type="button" disabled={!dirty || saving} onClick={save} className={btnPrimary}><FiSave className="w-4 h-4" /> {saving ? "Saving…" : `Save ${kind}`}</button>
              </div>
            ) : (
              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100 sticky bottom-0 bg-white">
                {designDirty && <span className="text-xs font-semibold text-amber-600 mr-auto">Unsaved layout changes</span>}
                <button type="button" disabled={!designDirty} onClick={loadDesign} className={btnSecondary}>Discard</button>
                <button type="button" disabled={!designDirty || designSaving} onClick={saveDesign} className={btnPrimary}><FiSave className="w-4 h-4" /> {designSaving ? "Saving…" : "Save layout"}</button>
              </div>
            )}
          </Card>

          <div className="xl:sticky xl:top-4">
            <PhonePreview>
              {kind === "product" && productPreview ? (
                <InteriorProductView
                  product={productPreview.product}
                  priceDetails={productPreview.priceDetails}
                  elements={productPreview.elements}
                  consultation={{ fee: 0, note: draft.consultationNote }}
                  design={design?.product}
                />
              ) : kind === "element" ? (
                <ConsultantElementDetailRenderer
                  product={{ ...draft, price: elements.find((e) => e._id === target.id)?.price || 0, priceUnit: elements.find((e) => e._id === target.id)?.priceUnit }}
                  categoryName="Product"
                  design={design?.element}
                />
              ) : null}
            </PhonePreview>
          </div>
        </div>
      )}
    </div>
  );
};

export default PageBuilderTab;

import React, { useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { catalogApi, apiError } from "./api";
import { SectionHeader, Card, Empty, Toggle, inputCls, btnPrimary, btnSecondary } from "./ui";
import InteriorProductView from "../../../../../../components/interior/InteriorProductView";
import ConsultantElementDetailRenderer from "../../../../../../components/consultant/ConsultantElementDetailRenderer";
import { buildPricing } from "../../../../../../utils/interiorPricing";

// Step 4 — Page Design. ONE design for every Product page and every Element page: which sections
// show and what their headings / buttons say. The preview uses sample content; each real
// product/element then fills the same design with its own photos, texts and prices (those are
// edited from the Products / Elements steps with "Edit content").

const SAMPLE_ELEMENTS = [
  { _id: "s1", name: "Oak Fluted Panel", price: 1200, priceUnit: "piece", line: { quantity: 20, lineTitle: "Base wall design", shortNote: "Includes oak fluted panel", lineIcon: "base" }, images: [] },
  { _id: "s2", name: "Floating TV Unit", price: 7500, priceUnit: "piece", line: { quantity: 1, isOptional: true, lineTitle: "Floating TV unit", shortNote: "6 ft unit", lineIcon: "tv" }, images: [] },
  { _id: "s3", name: "Installation & Finishing", price: 0, priceUnit: "set", line: { quantity: 1, lineTitle: "Installation & finishing", lineIcon: "install" }, images: [] }
];
const SAMPLE_PRODUCT = {
  title: "Sample Product",
  conceptBadge: "COMPLETE WALL CONCEPT",
  dimensionNote: "for up to 8 × 10 ft wall",
  extraCostNote: "TV unit & LED lighting cost extra",
  description: "A short description of the product appears here.",
  estimatedTotalNote: "Final quotation after site measurement and material selection.",
  showMaterialSampleBanner: true,
  materialSampleText: "Touch & feel material samples at home",
  faqs: [{ q: "How long does installation take?", a: "Usually a single day." }],
  images: []
};
const SAMPLE_ELEMENT = {
  _id: "s1", name: "Oak Fluted Panel", elementCode: "DM-WP-OF-001", badge: "Included in this design",
  subtitle: "Natural-oak vertical fluted panel with a clean architectural finish.", price: 1200, priceUnit: "piece",
  deliveryNote: "Delivery & other charges included",
  specifications: [{ icon: "material", label: "Material", value: "WPC" }, { icon: "color", label: "Colour", value: "Natural Oak" }],
  includedItems: ["Product delivery", "Installation in selected wall area"],
  accordions: [{ title: "Product & care details", content: "Clean with a soft, dry cloth." }],
  disclaimer: "Actual product colour may vary slightly from screen and physical samples.", images: []
};

const PhonePreview = ({ children }) => (
  <div className="mx-auto w-[360px] max-w-full">
    <div className="relative h-[700px] rounded-[2.2rem] border-[10px] border-slate-900 bg-white overflow-hidden shadow-xl" style={{ transform: "translateZ(0)" }}>
      <div className="h-full overflow-y-auto overflow-x-hidden">{children}</div>
    </div>
    <p className="text-center text-xs text-slate-400 mt-2">Sample content · your real products use this design</p>
  </div>
);

const Section = ({ title, children }) => (
  <div className="space-y-2.5">
    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">{title}</h4>
    {children}
  </div>
);

// A section on/off switch with (optionally) the heading text it shows.
const Row = ({ label, on, onToggle, text, onText, placeholder }) => (
  <div className="flex items-center gap-3">
    <div className="w-56 shrink-0"><Toggle checked={on} onChange={onToggle} label={label} /></div>
    {onText && <input className={`${inputCls} ${on ? "" : "opacity-50"}`} disabled={!on} maxLength={60} value={text} onChange={(e) => onText(e.target.value)} placeholder={placeholder} />}
  </div>
);

const TextRow = ({ label, value, onChange }) => (
  <div className="flex items-center gap-3">
    <span className="w-56 shrink-0 text-sm text-slate-700">{label}</span>
    <input className={inputCls} maxLength={60} value={value} onChange={(e) => onChange(e.target.value)} />
  </div>
);

const PageDesignTab = () => {
  const [design, setDesign] = useState(null);
  const [kind, setKind] = useState("product");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = () => catalogApi.getPageDesign().then((r) => { setDesign(r.data); setDirty(false); }).catch((e) => toast.error(apiError(e, "Failed to load the design")));
  useEffect(() => { load(); }, []);

  if (!design) return <Empty title="Loading…" />;

  const p = design.product;
  const e = design.element;
  const setP = (patch) => { setDesign((d) => ({ ...d, product: { ...d.product, ...patch } })); setDirty(true); };
  const setE = (patch) => { setDesign((d) => ({ ...d, element: { ...d.element, ...patch } })); setDirty(true); };

  const save = async () => {
    try {
      setSaving(true);
      const res = await catalogApi.savePageDesign(design);
      setDesign(res.data);
      setDirty(false);
      toast.success("Design saved — all product and element pages use it now");
    } catch (err) {
      toast.error(apiError(err));
    } finally {
      setSaving(false);
    }
  };

  const pricing = buildPricing(SAMPLE_ELEMENTS);

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Page Design"
        description="Design the Product page and the Element page once. Every product and element you add shows up in this design with its own photos, texts and prices."
        actions={
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            {["product", "element"].map((k) => (
              <button key={k} type="button" onClick={() => setKind(k)} className={`px-3 py-1.5 rounded-md text-sm font-semibold transition ${kind === k ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-50"}`}>
                {k === "product" ? "Product page" : "Element page"}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-6 items-start">
        <Card className="p-5 space-y-6">
          {kind === "product" ? (
            <>
              <Section title="Top of the page">
                <Row label="Tag above the name" on={p.showTag} onToggle={(v) => setP({ showTag: v })} />
                <Row label="Size note" on={p.showSizeNote} onToggle={(v) => setP({ showSizeNote: v })} />
                <Row label="Extra cost note" on={p.showExtraNote} onToggle={(v) => setP({ showExtraNote: v })} />
                <Row label="Description" on={p.showDescription} onToggle={(v) => setP({ showDescription: v })} />
              </Section>
              <Section title="Price details">
                <Row label="Show price details" on={p.showPriceDetails} onToggle={(v) => setP({ showPriceDetails: v })} text={p.priceDetailsTitle} onText={(v) => setP({ priceDetailsTitle: v })} placeholder="Heading" />
                <Row label="Show estimated total" on={p.showEstimatedTotal} onToggle={(v) => setP({ showEstimatedTotal: v })} text={p.estimatedTotalLabel} onText={(v) => setP({ estimatedTotalLabel: v })} placeholder="Label" />
              </Section>
              <Section title="Elements">
                <Row label="Show element grid" on={p.showElements} onToggle={(v) => setP({ showElements: v })} text={p.elementsTitle} onText={(v) => setP({ elementsTitle: v })} placeholder="Heading" />
                <div className="flex items-center gap-3">
                  <span className="w-56 shrink-0 text-sm text-slate-700">Cards per row</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    {[2, 3].map((n) => (
                      <button key={n} type="button" onClick={() => setP({ elementColumns: n })} className={`px-3 py-1 rounded-md text-sm font-semibold ${p.elementColumns === n ? "bg-indigo-600 text-white" : "text-slate-600"}`}>{n}</button>
                    ))}
                  </div>
                </div>
              </Section>
              <Section title="More sections">
                <Row label="Material samples banner" on={p.showMaterialBanner} onToggle={(v) => setP({ showMaterialBanner: v })} />
                <Row label="FAQ" on={p.showFaq} onToggle={(v) => setP({ showFaq: v })} text={p.faqTitle} onText={(v) => setP({ faqTitle: v })} placeholder="Heading" />
              </Section>
              <Section title="Booking bar">
                <TextRow label="Fee label" value={p.consultationLabel} onChange={(v) => setP({ consultationLabel: v })} />
                <TextRow label="Button text" value={p.bookButtonLabel} onChange={(v) => setP({ bookButtonLabel: v })} />
              </Section>
            </>
          ) : (
            <>
              <Section title="Top of the page">
                <Row label="Breadcrumb" on={e.showBreadcrumb} onToggle={(v) => setE({ showBreadcrumb: v })} />
                <Row label="Element ID" on={e.showElementId} onToggle={(v) => setE({ showElementId: v })} />
                <Row label="Badge" on={e.showBadge} onToggle={(v) => setE({ showBadge: v })} />
              </Section>
              <Section title="Price box">
                <TextRow label="Price label" value={e.priceLabel} onChange={(v) => setE({ priceLabel: v })} />
                <Row label="Delivery note" on={e.showDeliveryNote} onToggle={(v) => setE({ showDeliveryNote: v })} />
              </Section>
              <Section title="Sections">
                <Row label="Specifications" on={e.showSpecs} onToggle={(v) => setE({ showSpecs: v })} text={e.specsTitle} onText={(v) => setE({ specsTitle: v })} placeholder="Heading" />
                <Row label="Included items" on={e.showIncluded} onToggle={(v) => setE({ showIncluded: v })} text={e.includedTitle} onText={(v) => setE({ includedTitle: v })} placeholder="Heading" />
                <Row label="Expandable sections" on={e.showAccordions} onToggle={(v) => setE({ showAccordions: v })} />
                <Row label="Disclaimer" on={e.showDisclaimer} onToggle={(v) => setE({ showDisclaimer: v })} />
              </Section>
              <Section title="Bottom bar">
                <TextRow label="Back link text" value={e.backLabel} onChange={(v) => setE({ backLabel: v })} />
                <TextRow label="Button text" value={e.buttonLabel} onChange={(v) => setE({ buttonLabel: v })} />
              </Section>
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
            {dirty && <span className="text-xs font-semibold text-amber-600 mr-auto">Unsaved changes</span>}
            <button type="button" disabled={!dirty} onClick={load} className={btnSecondary}>Discard</button>
            <button type="button" disabled={!dirty || saving} onClick={save} className={btnPrimary}>{saving ? "Saving…" : "Save design"}</button>
          </div>
        </Card>

        <div className="xl:sticky xl:top-4">
          <PhonePreview>
            {kind === "product" ? (
              <InteriorProductView
                product={{ ...SAMPLE_PRODUCT, startsAt: pricing.startsAt, estimatedTotal: pricing.estimatedTotal }}
                priceDetails={pricing.priceDetails}
                elements={SAMPLE_ELEMENTS}
                consultation={{ fee: 49, note: "Adjusted in final bill" }}
                design={p}
              />
            ) : (
              <ConsultantElementDetailRenderer product={SAMPLE_ELEMENT} categoryName="Sample Product" consultationFee={49} consultationNote="Adjusted in final bill" design={e} />
            )}
          </PhonePreview>
        </div>
      </div>
    </div>
  );
};

export default PageDesignTab;

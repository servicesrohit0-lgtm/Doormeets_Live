import React from "react";
import { Toggle, inputCls } from "./ui";

// The Layout form of the Page Design: which sections the Product page / Element page show, and the
// text of their headings and buttons. onChange(kind, patch) with kind "product" | "element".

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

const DesignFields = ({ kind, design, onChange }) => {
  const p = design.product;
  const e = design.element;
  return (
    <>
          {kind === "product" ? (
            <>
              <Section title="Top of the page">
                <div className="flex items-center gap-3">
                  <span className="w-56 shrink-0 text-sm text-slate-700">Hero image fit</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    {[
                      { id: "contain", label: "Fit full image (Contain)" },
                      { id: "cover", label: "Fill frame (Cover)" }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChange("product", { imageFit: opt.id })}
                        className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                          (p.imageFit || "contain") === opt.id ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-56 shrink-0 text-sm text-slate-700">Image aspect ratio</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    {[
                      { id: "4/3", label: "4:3 (Standard)" },
                      { id: "1/1", label: "1:1 (Square)" },
                      { id: "16/9", label: "16:9 (Wide)" }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChange("product", { imageAspectRatio: opt.id })}
                        className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                          (p.imageAspectRatio || "4/3") === opt.id ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <Row label="Tag above the name" on={p.showTag} onToggle={(v) => onChange("product", { showTag: v })} />
                <Row label="Size note" on={p.showSizeNote} onToggle={(v) => onChange("product", { showSizeNote: v })} />
                <Row label="Extra cost note" on={p.showExtraNote} onToggle={(v) => onChange("product", { showExtraNote: v })} />
                <Row label="Description" on={p.showDescription} onToggle={(v) => onChange("product", { showDescription: v })} />
              </Section>
              <Section title="Price details">
                <Row label="Show price details" on={p.showPriceDetails} onToggle={(v) => onChange("product", { showPriceDetails: v })} text={p.priceDetailsTitle} onText={(v) => onChange("product", { priceDetailsTitle: v })} placeholder="Heading" />
                <Row label="Show estimated total" on={p.showEstimatedTotal} onToggle={(v) => onChange("product", { showEstimatedTotal: v })} text={p.estimatedTotalLabel} onText={(v) => onChange("product", { estimatedTotalLabel: v })} placeholder="Label" />
              </Section>
              <Section title="Elements">
                <Row label="Show element grid" on={p.showElements} onToggle={(v) => onChange("product", { showElements: v })} text={p.elementsTitle} onText={(v) => onChange("product", { elementsTitle: v })} placeholder="Heading" />
                <div className="flex items-center gap-3">
                  <span className="w-56 shrink-0 text-sm text-slate-700">Cards per row</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    {[2, 3].map((n) => (
                      <button key={n} type="button" onClick={() => onChange("product", { elementColumns: n })} className={`px-3 py-1 rounded-md text-sm font-semibold ${p.elementColumns === n ? "bg-indigo-600 text-white" : "text-slate-600"}`}>{n}</button>
                    ))}
                  </div>
                </div>
              </Section>
              <Section title="More sections">
                <Row label="Material samples banner" on={p.showMaterialBanner} onToggle={(v) => onChange("product", { showMaterialBanner: v })} />
                <Row label="FAQ" on={p.showFaq} onToggle={(v) => onChange("product", { showFaq: v })} text={p.faqTitle} onText={(v) => onChange("product", { faqTitle: v })} placeholder="Heading" />
              </Section>
              <Section title="Booking bar">
                <TextRow label="Fee label" value={p.consultationLabel} onChange={(v) => onChange("product", { consultationLabel: v })} />
                <TextRow label="Button text" value={p.bookButtonLabel} onChange={(v) => onChange("product", { bookButtonLabel: v })} />
              </Section>
            </>
          ) : (
            <>
              <Section title="Top of the page">
                <div className="flex items-center gap-3">
                  <span className="w-56 shrink-0 text-sm text-slate-700">Hero image fit</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    {[
                      { id: "contain", label: "Fit full image (Contain)" },
                      { id: "cover", label: "Fill frame (Cover)" }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChange("element", { imageFit: opt.id })}
                        className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                          (e.imageFit || "contain") === opt.id ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="w-56 shrink-0 text-sm text-slate-700">Image aspect ratio</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    {[
                      { id: "4/3", label: "4:3 (Standard)" },
                      { id: "1/1", label: "1:1 (Square)" },
                      { id: "16/9", label: "16:9 (Wide)" }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChange("element", { imageAspectRatio: opt.id })}
                        className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                          (e.imageAspectRatio || "4/3") === opt.id ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <Row label="Breadcrumb" on={e.showBreadcrumb} onToggle={(v) => onChange("element", { showBreadcrumb: v })} />
                <Row label="Element ID" on={e.showElementId} onToggle={(v) => onChange("element", { showElementId: v })} />
                <Row label="Badge" on={e.showBadge} onToggle={(v) => onChange("element", { showBadge: v })} />
              </Section>
              <Section title="Price box">
                <TextRow label="Price label" value={e.priceLabel} onChange={(v) => onChange("element", { priceLabel: v })} />
                <Row label="Delivery note" on={e.showDeliveryNote} onToggle={(v) => onChange("element", { showDeliveryNote: v })} />
              </Section>
              <Section title="Sections">
                <Row label="Specifications" on={e.showSpecs} onToggle={(v) => onChange("element", { showSpecs: v })} text={e.specsTitle} onText={(v) => onChange("element", { specsTitle: v })} placeholder="Heading" />
                <Row label="Included items" on={e.showIncluded} onToggle={(v) => onChange("element", { showIncluded: v })} text={e.includedTitle} onText={(v) => onChange("element", { includedTitle: v })} placeholder="Heading" />
                <Row label="Expandable sections" on={e.showAccordions} onToggle={(v) => onChange("element", { showAccordions: v })} />
                <Row label="Disclaimer" on={e.showDisclaimer} onToggle={(v) => onChange("element", { showDisclaimer: v })} />
              </Section>
              <Section title="Bottom bar">
                <TextRow label="Back link text" value={e.backLabel} onChange={(v) => onChange("element", { backLabel: v })} />
                <TextRow label="Button text" value={e.buttonLabel} onChange={(v) => onChange("element", { buttonLabel: v })} />
              </Section>
            </>
          )}
    </>
  );
};

export default DesignFields;

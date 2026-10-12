import React, { useEffect, useState } from "react";
import { FiGrid, FiBox, FiLayers, FiLayout, FiHome, FiDollarSign, FiSettings, FiAlertCircle } from "react-icons/fi";
import { catalogApi } from "./api";
import MasterProductsTab from "./MasterProductsTab";
import ProductsTab from "./ProductsTab";
import ElementsTab from "./ElementsTab";
import PageBuilderTab from "./PageBuilderTab";
import PageDesignTab from "./PageDesignTab";
import StorefrontTab from "./StorefrontTab";
import ConsultationFeeTab from "./ConsultationFeeTab";
import SettingsTab from "./SettingsTab";

// Admin -> Management -> Image based.
//   1 Master Products  ->  2 Products  ->  3 Elements  ->  4 Page Design  ->  5 Storefront  ->  6 Consultation Fee
// The three libraries are linked by ticking; Settings holds the one-time consultation setup.

const STEPS = [
  { id: "master_products", label: "Master Products", hint: "Tiles customers see", icon: FiGrid },
  { id: "products", label: "Products", hint: "Designs + their elements", icon: FiBox },
  { id: "elements", label: "Elements", hint: "Parts library", icon: FiLayers },
  { id: "page_design", label: "Page Design", hint: "Product & element page", icon: FiLayout },
  { id: "storefront", label: "Storefront", hint: "Banners, texts, Inspired", icon: FiHome },
  { id: "consultation_fee", label: "Consultation Fee", hint: "Consultant fee by zone", icon: FiDollarSign }
];

// Old ?tab= links (e.g. from the Interior Storefront page) point at screens now under Settings.
const LEGACY_TABS = { categories: "categories", subcategories: "categories", services: "services", products: "categories", page_builder: "page_design" };

const initialFromUrl = () => {
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (STEPS.some((s) => s.id === tab) || tab === "settings") return { tab, legacy: null };
  if (tab && LEGACY_TABS[tab]) return { tab: "settings", legacy: LEGACY_TABS[tab] };
  return { tab: "master_products", legacy: null };
};

const InteriorCatalogManager = ({ template, catalog, setCatalog, selectedZone, zones = [] }) => {
  const [{ tab: initialTab, legacy }] = useState(initialFromUrl);
  const [tab, setTab] = useState(initialTab);
  const [openProductId, setOpenProductId] = useState(null);
  const [builderTarget, setBuilderTarget] = useState({ kind: "product", id: null });
  const [needsSettings, setNeedsSettings] = useState(false);
  const [backTab, setBackTab] = useState("products"); // where "Edit content" returns to

  const checkSettings = () => {
    catalogApi.getSettings().then((res) => setNeedsSettings(!res.data?.consultationCategoryId)).catch(() => {});
  };
  useEffect(() => { checkSettings(); }, []);

  const openProduct = (id) => { setOpenProductId(id); setTab("products"); };
  const openBuilder = (kind, id) => { setBuilderTarget({ kind, id }); setBackTab(tab); setTab("content"); };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Image based</p>
          <h1 className="text-2xl font-bold text-slate-900 mt-0.5">Interior Catalog</h1>
          <p className="text-sm text-slate-500 mt-1">Master Product → Product → Element. Build the catalog left to right.</p>
        </div>
        <button type="button" onClick={() => setTab("settings")}
          className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-semibold transition ${tab === "settings" ? "bg-slate-900 border-slate-900 text-white" : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
          <FiSettings className="w-4 h-4" /> Settings
          {needsSettings && <span className="w-2 h-2 rounded-full bg-amber-500" />}
        </button>
      </div>

      {needsSettings && tab !== "settings" && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <FiAlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">One-time setup: pick the consultation booking category in Settings.</span>
          <button type="button" onClick={() => setTab("settings")} className="font-semibold underline">Open Settings</button>
        </div>
      )}

      {/* Stepper */}
      <nav className="bg-white border border-slate-200 rounded-xl p-1.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          const active = tab === s.id;
          return (
            <button key={s.id} type="button" onClick={() => setTab(s.id)}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${active ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-50"}`}>
              <span className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-bold ${active ? "bg-white/20" : "bg-slate-100 text-slate-500"}`}>{i + 1}</span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-sm font-semibold leading-tight"><Icon className="w-3.5 h-3.5 shrink-0" />{s.label}</span>
                <span className={`block text-[11px] leading-tight mt-0.5 ${active ? "text-indigo-100" : "text-slate-400"}`}>{s.hint}</span>
              </span>
            </button>
          );
        })}
      </nav>

      {/* Content */}
      <div>
        {tab === "master_products" && <MasterProductsTab zones={zones} onOpenProduct={openProduct} />}
        {tab === "products" && <ProductsTab openProductId={openProductId} onOpenProductChange={setOpenProductId} onOpenBuilder={openBuilder} />}
        {tab === "elements" && <ElementsTab onOpenBuilder={openBuilder} needsSettings={needsSettings} onGoSettings={() => setTab("settings")} />}
        {tab === "page_design" && <PageDesignTab />}
        {tab === "content" && <PageBuilderTab target={builderTarget} onTargetChange={setBuilderTarget} onBack={() => setTab(backTab)} />}
        {tab === "storefront" && <StorefrontTab />}
        {tab === "consultation_fee" && <ConsultationFeeTab onGoSettings={() => setTab("settings")} />}
        {tab === "settings" && (
          <SettingsTab
            template={template}
            catalog={catalog}
            setCatalog={setCatalog}
            selectedZone={selectedZone}
            zones={zones}
            initialSection={legacy}
            onSaved={checkSettings}
          />
        )}
      </div>
    </div>
  );
};

export default InteriorCatalogManager;

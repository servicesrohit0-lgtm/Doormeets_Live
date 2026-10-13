import React, { useState } from "react";
import { FiGrid, FiBox, FiLayers, FiLayout, FiHome, FiDollarSign } from "react-icons/fi";
import MasterProductsTab from "./MasterProductsTab";
import ProductsTab from "./ProductsTab";
import ElementsTab from "./ElementsTab";
import PageBuilderTab from "./PageBuilderTab";
import StorefrontTab from "./StorefrontTab";
import ConsultationFeeTab from "./ConsultationFeeTab";

// Admin -> Management -> Image based.
//   1 Master Products  ->  2 Products  ->  3 Elements  ->  4 Page Design  ->  5 Storefront  ->  6 Consultation Fee

const STEPS = [
  { id: "master_products", label: "Master Products", hint: "Tiles customers see", icon: FiGrid },
  { id: "products", label: "Products", hint: "Designs + their elements", icon: FiBox },
  { id: "elements", label: "Elements", hint: "Parts library", icon: FiLayers },
  { id: "page_design", label: "Page Design", hint: "Product & element page", icon: FiLayout },
  { id: "storefront", label: "Storefront", hint: "Banners, texts, Inspired", icon: FiHome },
  { id: "consultation_fee", label: "Consultation Fee", hint: "Consultant fee by zone", icon: FiDollarSign }
];

const LEGACY_TABS = {
  categories: "master_products",
  subcategories: "master_products",
  services: "consultation_fee",
  products: "products",
  page_builder: "page_design"
};

const initialFromUrl = () => {
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (STEPS.some((s) => s.id === tab)) return tab;
  if (tab && LEGACY_TABS[tab]) return LEGACY_TABS[tab];
  return "master_products";
};

const InteriorCatalogManager = ({ template, catalog, setCatalog, selectedZone, zones = [] }) => {
  const [tab, setTab] = useState(initialFromUrl);
  const [openProductId, setOpenProductId] = useState(null);
  const [builderTarget, setBuilderTarget] = useState({ kind: "product", id: null });

  const openProduct = (id) => { setOpenProductId(id); setTab("products"); };
  const openBuilder = (kind, id) => { setBuilderTarget({ kind, id }); setTab("page_design"); };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Image based</p>
          <h1 className="text-2xl font-bold text-slate-900 mt-0.5">Interior Catalog</h1>
          <p className="text-sm text-slate-500 mt-1">Master Product → Product → Element. Build the catalog left to right.</p>
        </div>
      </div>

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
        {tab === "elements" && <ElementsTab onOpenBuilder={openBuilder} />}
        {tab === "page_design" && <PageBuilderTab target={builderTarget} onTargetChange={setBuilderTarget} />}
        {tab === "storefront" && <StorefrontTab />}
        {tab === "consultation_fee" && <ConsultationFeeTab />}
      </div>
    </div>
  );
};

export default InteriorCatalogManager;

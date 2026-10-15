import React, { useState } from "react";
import { FiGrid, FiLayers, FiHome, FiLayout, FiDollarSign, FiFileText } from "react-icons/fi";
import PaintingCategoriesTab from "./PaintingCategoriesTab";
import BrandRatesPage from "./BrandRatesPage";
import PropertyTemplatesPage from "./PropertyTemplatesPage";
import PropertyPagesTab from "./PropertyPagesTab";
import PaintingConsultationFeeTab from "./PaintingConsultationFeeTab";
import PaintingQuotationsPage from "./PaintingQuotationsPage";

// Admin -> Management -> Painting. The same left-to-right flow as Image based:
//   1 Categories  ->  2 Brands & Rates  ->  3 Properties  ->  4 Page Design  ->  5 Consultation Fee  ->  6 Quotations

const STEPS = [
  { id: "categories", label: "Categories", hint: "Painting boxes + zones", icon: FiGrid },
  { id: "brands", label: "Brands & Rates", hint: "₹ per sq ft + extras", icon: FiLayers },
  { id: "properties", label: "Properties", hint: "2BHK, 3BHK… rooms", icon: FiHome },
  { id: "page_design", label: "Page Design", hint: "Page Builder, per property", icon: FiLayout },
  { id: "consultation_fee", label: "Consultation Fee", hint: "Survey fee by zone", icon: FiDollarSign },
  { id: "quotations", label: "Quotations", hint: "What vendors send", icon: FiFileText }
];

const initialFromUrl = () => {
  const tab = new URLSearchParams(window.location.search).get("tab");
  return STEPS.some((s) => s.id === tab) ? tab : "categories";
};

const PaintingCatalogManager = () => {
  const [tab, setTab] = useState(initialFromUrl);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Painting</p>
          <h1 className="text-2xl font-bold text-slate-900 mt-0.5">Painting Catalog</h1>
          <p className="text-sm text-slate-500 mt-1">Category → Brand rates → Properties → Pages → Fee. Build it left to right.</p>
        </div>
      </div>

      {/* Stepper */}
      <nav className="bg-white border border-slate-200 rounded-xl p-1.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          const active = tab === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setTab(s.id)}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${active ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-50"}`}
            >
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
        {tab === "categories" && <PaintingCategoriesTab />}
        {tab === "brands" && <BrandRatesPage />}
        {tab === "properties" && <PropertyTemplatesPage />}
        {tab === "page_design" && <PropertyPagesTab />}
        {tab === "consultation_fee" && <PaintingConsultationFeeTab />}
        {tab === "quotations" && <PaintingQuotationsPage />}
      </div>
    </div>
  );
};

export default PaintingCatalogManager;

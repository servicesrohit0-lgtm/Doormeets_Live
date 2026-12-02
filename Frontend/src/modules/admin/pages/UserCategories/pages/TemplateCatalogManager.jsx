import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { FiInfo, FiArrowLeft, FiGrid,FiList, FiSliders, FiTag, FiLayout, FiToggleLeft, FiToggleRight, FiChevronUp, FiChevronDown, FiSave, FiClock, FiPackage, FiCamera, FiRefreshCw, FiFeather, FiCheckCircle, FiLayers, FiFileText } from "react-icons/fi";
import { FaRupeeSign } from 'react-icons/fa';
import { toast } from "react-hot-toast";
import api from "../../../../../services/api";
import CategoriesPage from "./CategoriesPage";
import SubCategoriesPage from "./SubCategoriesPage";
import BrandsPage from "./BrandsPage";
import ServicesPage from "./ServicesPage";
import InteriorCatalogManager from "./InteriorCatalog";
import EstimateTab from "./PaintingCatalog/EstimateTab";
import BrandRatesPage from "./PaintingCatalog/BrandRatesPage";
import PaintingConsultationFeeTab from "./PaintingCatalog/PaintingConsultationFeeTab";
import PaintingQuotationsPage from "./PaintingCatalog/PaintingQuotationsPage";
import PaintingJobsPage from "./PaintingCatalog/PaintingJobsPage";
import PaintColorsPage from "./PaintingCatalog/PaintColorsPage";

const TemplateCatalogManager = ({ catalog, setCatalog, selectedZone, zones }) => {
  const { code } = useParams();
  const navigate = useNavigate();
  const [template, setTemplate] = useState(null);
  const [loading, setLoading] = useState(true);
  // Distinct from "template genuinely doesn't exist" — any network/auth/server failure was
  // previously swallowed into the same generic "not found or disabled" screen (see the catch
  // block below), which made a real production issue (expired token, backend down, CORS, a
  // route missing on an older deployed build) indistinguishable from actual missing data.
  const [fetchError, setFetchError] = useState(null);
  // ?tab=products|page_builder|services opens that step directly (used by the Interior Storefront page).
  const [activeTab, setActiveTab] = useState(() => new URLSearchParams(window.location.search).get("tab") || "categories"); // categories, subcategories, brands, services, pricing, layout
  const [saving, setSaving] = useState(false);

  const handleSaveLayout = async () => {
    if (!template) return;
    try {
      setSaving(true);
      const res = await api.put(`/admin/category-templates/${template._id}`, {
        schema: template.schema,
        blocks: template.blocks
      });
      if (res.data.success) {
        toast.success(`Layout updated successfully`);
        setTemplate(res.data.template);
      }
    } catch (error) {
      console.error('Save template error:', error);
      toast.error('Failed to save layout configuration');
    } finally {
      setSaving(false);
    }
  };

  const moveBlock = (index, direction) => {
    if (!template || !template.blocks) return;
    const blocks = [...template.blocks];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= blocks.length) return;

    const tempVal = blocks[index];
    blocks[index] = blocks[targetIndex];
    blocks[targetIndex] = tempVal;

    setTemplate({
      ...template,
      blocks
    });
  };

  const toggleBlock = (index) => {
    if (!template || !template.blocks) return;
    const blocks = [...template.blocks];
    blocks[index] = {
      ...blocks[index],
      enabled: !blocks[index].enabled
    };
    setTemplate({
      ...template,
      blocks
    });
  };

  useEffect(() => {
    const fetchTemplate = async () => {
      try {
        setLoading(true);
        setFetchError(null);
        const res = await api.get(`/admin/category-templates/${code}`);
        if (res.data.success) {
          setTemplate(res.data.template);
        } else {
          setFetchError(res.data.message || 'Server returned success:false with no message.');
        }
      } catch (err) {
        console.error("Error fetching template details:", err);
        if (err.response) {
          // The server actually answered — show what it said instead of guessing.
          setFetchError(`${err.response.status}: ${err.response.data?.message || err.message}`);
        } else if (err.request) {
          // Request left the browser but no response ever came back — the real backend
          // couldn't be reached at all (wrong API base URL, backend down, CORS block).
          setFetchError(`Could not reach the server (${err.message}). Check that the backend is deployed/running and VITE_API_BASE_URL points to it.`);
        } else {
          setFetchError(err.message);
        }
      } finally {
        setLoading(false);
      }
    };
    fetchTemplate();
  }, [code]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (!template) {
    return (
      <div className="p-8 text-center bg-white rounded-2xl border border-red-100 shadow-sm space-y-4">
        <p className="text-gray-500 font-semibold">
          {fetchError ? 'Failed to load this template.' : 'Template not found or has been disabled.'}
        </p>
        {fetchError && (
          <p className="text-red-500 text-sm font-mono bg-red-50 border border-red-100 rounded-lg px-3 py-2 inline-block max-w-full break-words">
            {fetchError}
          </p>
        )}
        <button
          onClick={() => navigate("/admin/user-categories/home")}
          className="px-4 py-2 bg-blue-600 text-white rounded-xl font-bold flex items-center gap-2 mx-auto"
        >
          <FiArrowLeft /> Back to Templates
        </button>
      </div>
    );
  }

  // Image based has its own Master Product -> Product -> Element manager (see ./InteriorCatalog).
  if (template.code === "IMAGE_CONSULTANT") {
    return <InteriorCatalogManager template={template} catalog={catalog} setCatalog={setCatalog} selectedZone={selectedZone} zones={zones} />;
  }

  // Painting: the same Categories -> Subcategories -> Services as every service category, plus its own
  // estimate setup, quote rates (₹ per sq ft for the vendor's quotation), consultation fee and quotations.
  const isPainting = template.code === "PAINTING";
  const tabItems = isPainting
    ? [
      { id: "categories", label: "Categories", icon: FiGrid },
      { id: "subcategories", label: "Subcategories", icon: FiList },
      { id: "services", label: "Services", icon: FiSliders },
      { id: "estimate", label: "Estimate", icon: FiLayers },
      { id: "rates", label: "Quote Rates", icon: FaRupeeSign },
      { id: "colors", label: "Colours", icon: FiFeather },
      { id: "fee", label: "Consultation Fee", icon: FiClock },
      { id: "quotations", label: "Quotations", icon: FiFileText },
      { id: "jobs", label: "Painting Jobs", icon: FiPackage }
    ]
    : [
      { id: "categories", label: "Categories", icon: FiGrid },
      { id: "subcategories", label: "Subcategories", icon: FiList },
      { id: "brands", label: "Brands", icon: FiTag },
      { id: "services", label: "Services", icon: FiSliders }
    ];

  if (template.code === "SERVICE_PAGE") {
    tabItems.push({ id: "layout", label: "Page Layout", icon: FiLayout });
  }


  // Map template keys to SVG icon components
  const templateIcons = {
    MINUTE_BASED: { Icon: FiClock, color: "text-blue-600", bg: "bg-blue-50 border-blue-100" },
    NORMAL_SERVICE: { Icon: FiSliders, color: "text-indigo-600", bg: "bg-indigo-50 border-indigo-100" },
    SUBSCRIPTION_BASED: { Icon: FiCheckCircle, color: "text-violet-600", bg: "bg-violet-50 border-violet-100" },
    PACKAGE_BASED: { Icon: FiPackage, color: "text-emerald-600", bg: "bg-emerald-50 border-emerald-100" },
    IMAGE_CONSULTANT: { Icon: FiCamera, color: "text-purple-600", bg: "bg-purple-50 border-purple-100" },
    PAINTING: { Icon: FiFeather, color: "text-rose-600", bg: "bg-rose-50 border-rose-100" },
    MULTI_VISIT: { Icon: FiRefreshCw, color: "text-orange-600", bg: "bg-orange-50 border-orange-100" },
    SERVICE_PAGE: { Icon: FiFeather, color: "text-pink-600", bg: "bg-pink-50 border-pink-100" }
  };
  const templateMeta = templateIcons[template.code] || { Icon: FiLayout, color: "text-gray-600", bg: "bg-gray-50 border-gray-100" };
  const TemplateIcon = templateMeta.Icon;

  return (
    <div className="space-y-5">
      {/* Template Catalog Header */}
      <div className="bg-white border border-slate-200/80 rounded-2xl px-6 py-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className={`hidden sm:flex w-11 h-11 shrink-0 rounded-xl border items-center justify-center ${templateMeta.bg} ${templateMeta.color}`}>
            <TemplateIcon className="w-5 h-5" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Category Template
              </span>
              <span className="text-slate-300">•</span>
              <span className="text-[11px] font-mono font-medium text-slate-600 bg-slate-100 border border-slate-200/70 px-2 py-0.5 rounded-md">
                {template.code}
              </span>
            </div>
            <h1 className="text-xl md:text-2xl font-bold mt-1 tracking-tight text-slate-900">
              {template.name} Catalog
            </h1>
            <p className="text-[13px] text-slate-500 mt-0.5 max-w-2xl leading-relaxed">
              {template.description || `Manage all categories, services, and pricing specific to ${template.name}.`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-200/80 shrink-0 self-start md:self-center">
          <div className="w-8 h-8 rounded-lg bg-white border border-slate-200/80 flex items-center justify-center text-slate-600 shrink-0 shadow-2xs">
            <FiSliders className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <p className="text-xs font-semibold text-slate-800 leading-none">Scoped Template Mode</p>
            </div>
            <p className="text-[11px] text-slate-500 mt-1 leading-none">
              Filtering only items bound to this template
            </p>
          </div>
        </div>
      </div>

      {/* Sub-tab Navigation */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-1.5 shadow-sm flex items-center gap-1 flex-wrap">
        {tabItems.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`group px-3.5 py-2 rounded-xl text-[13px] transition-all duration-150 flex items-center gap-2 cursor-pointer ${
                isActive
                  ? 'bg-indigo-600 text-white font-semibold shadow-sm shadow-indigo-600/25'
                  : 'text-slate-600 font-medium hover:text-slate-900 hover:bg-slate-100/80'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 transition-colors ${
                  isActive ? 'text-indigo-100' : 'text-slate-400 group-hover:text-slate-600'
                }`}
              />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <motion.div
        key={activeTab}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
      >
        {activeTab === "categories" && (
          <CategoriesPage
            catalog={catalog}
            setCatalog={setCatalog}
            selectedZone={selectedZone}
            zones={zones}
            filterTemplateId={template._id}
            filterTemplateCode={template.code}
          />
        )}
        {activeTab === "subcategories" && (
          <SubCategoriesPage
            selectedZone={selectedZone}
            filterTemplateId={template._id}
            hideBrands={isPainting}
          />
        )}
        {activeTab === "brands" && (
          <BrandsPage
            catalog={catalog}
            setCatalog={setCatalog}
            selectedZone={selectedZone}
            filterTemplateId={template._id}
          />
        )}
        {activeTab === "services" && (
          <ServicesPage
            catalog={catalog}
            setCatalog={setCatalog}
            selectedZone={selectedZone}
            zones={zones}
            filterTemplateId={template._id}
          />
        )}
        {isPainting && activeTab === "estimate" && <EstimateTab templateId={template._id} />}
        {isPainting && activeTab === "rates" && <BrandRatesPage />}
        {isPainting && activeTab === "colors" && <PaintColorsPage />}
        {isPainting && activeTab === "fee" && <PaintingConsultationFeeTab templateId={template._id} />}
        {isPainting && activeTab === "quotations" && <PaintingQuotationsPage />}
        {isPainting && activeTab === "jobs" && <PaintingJobsPage />}
        {activeTab === "layout" && template.code === "SERVICE_PAGE" && (
          <div className="bg-white rounded-2xl border border-gray-150 shadow-sm p-6 space-y-6">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Drag & Drop Blocks Order</h3>
                <p className="text-xs text-gray-500 mt-1">Use Up/Down arrows to reorder blocks displayed on the category service page.</p>
              </div>
              <button
                onClick={handleSaveLayout}
                disabled={saving}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold shadow-md hover:shadow-lg transition-all flex items-center gap-2 disabled:opacity-50"
              >
                <FiSave />
                <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
              </button>
            </div>
            <div className="space-y-2 border border-gray-100 rounded-xl p-3 bg-gray-50">
              {(template.blocks || []).map((block, idx) => (
                <div
                  key={block.id}
                  className={`flex items-center justify-between p-3.5 rounded-xl border bg-white shadow-sm transition-all ${
                    block.enabled ? 'border-gray-200' : 'opacity-60 border-dashed border-gray-300 bg-gray-50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => toggleBlock(idx)}
                      className="text-xl transition-colors focus:outline-none"
                      title={block.enabled ? 'Disable block' : 'Enable block'}
                    >
                      {block.enabled ? (
                        <FiToggleRight className="text-green-500" />
                      ) : (
                        <FiToggleLeft className="text-gray-400" />
                      )}
                    </button>
                    <div>
                      <div className="text-sm font-bold text-gray-800">{block.name}</div>
                      <div className="text-xs text-gray-400">ID: {block.id}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveBlock(idx, 'up')}
                      className="p-1.5 rounded hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent text-gray-500 transition-colors"
                    >
                      <FiChevronUp />
                    </button>
                    <button
                      type="button"
                      disabled={idx === (template.blocks || []).length - 1}
                      onClick={() => moveBlock(idx, 'down')}
                      className="p-1.5 rounded hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent text-gray-500 transition-colors"
                    >
                      <FiChevronDown />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
};

export default TemplateCatalogManager;

import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { FiInfo, FiArrowLeft, FiGrid,FiList, FiSliders, FiTag, FiLayout, FiToggleLeft, FiToggleRight, FiChevronUp, FiChevronDown, FiSave, FiClock, FiPackage, FiCamera, FiRefreshCw, FiFeather, FiCheckCircle } from "react-icons/fi";
import { FaRupeeSign } from 'react-icons/fa';
import { toast } from "react-hot-toast";
import api from "../../../../../services/api";
import CategoriesPage from "./CategoriesPage";
import SubCategoriesPage from "./SubCategoriesPage";
import BrandsPage from "./BrandsPage";
import ServicesPage from "./ServicesPage";
import ConsultantProductsPage from "./ConsultantProductsPage";
import ConsultantPageBuilder from "./ConsultantPageBuilder";

// Plain-language guide shown above each step of the Image based (Consultant) setup.
const IMAGE_CONSULTANT_STEPS = {
  categories: {
    short: 'Create the service category customers open from the home screen.',
    title: 'Step 1 — Categories',
    detail: 'A category is the entry point of this service (for example "TV Unit Design" or "Sofa Design"). Create it first; the other steps all work inside a category.',
    customer: 'a tile on the home screen that opens this category\'s page.'
  },
  subcategories: {
    short: 'Optional: split a category into groups customers pick from.',
    title: 'Step 2 — Subcategories (optional)',
    detail: 'Add subcategories under a category (for example Sofa Set → "L-Shape", "3-Seater"). Upload a photo for each one. If a category has none, customers go straight to its page.',
    customer: 'a page of photo cards between the Interior page and the category page; tapping a card opens the category page.'
  },
  products: {
    short: 'Add the pieces customers can pick as a reference.',
    title: 'Step 3 — Products',
    detail: 'Add individual items (for example a 2-seater sofa or a fluted panel) with photos and an indicative price. Customers choose them as a reference for the consultant — they are not charged for these items, only the consultation fee.',
    customer: 'the "Explore Element Images" grid, where each item shows its price or "Included".'
  },
  page_builder: {
    short: 'Design the customer page: photos, price details, fee and FAQs.',
    title: 'Step 4 — Page Builder',
    detail: 'Pick a category, fill the sections from top to bottom, then press "Publish / Save Changes". Nothing goes live until you save.',
    customer: 'one scrolling page: hero photos and title, starting price, price details, products, consultation fee and the Book button.'
  },
  services: {
    short: 'Create the bookable consultation service and its fee.',
    title: 'Step 5 — Services',
    detail: 'Create the consultation service for a category and set the consultation fee per zone in its pricing. This is what customers actually book and pay for.',
    customer: 'the "Book at-home Consultation" bar with the fee for their zone.'
  }
};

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

  const tabItems = [
    { id: "categories", label: "Categories", icon: FiGrid },
    { id: "subcategories", label: "Subcategories", icon: FiList },
    { id: "brands", label: "Brands", icon: FiTag },
    { id: "services", label: "Services", icon: FiSliders }
  ].filter(tab => {
    if (template.code === "IMAGE_CONSULTANT") {
      return tab.id !== "brands";
    }
    return true;
  });

  if (template.code === "SERVICE_PAGE") {
    tabItems.push({ id: "layout", label: "Page Layout", icon: FiLayout });
  }

  if (template.code === "IMAGE_CONSULTANT") {
    // Catalog order: Category → Subcategories → Products → Page Builder → Service
    const byId = Object.fromEntries(tabItems.map(t => [t.id, t]));
    tabItems.length = 0;
    tabItems.push(
      byId.categories,
      byId.subcategories,
      { id: "products", label: "Products", icon: FiCamera },
      { id: "page_builder", label: "Page Builder", icon: FiLayout },
      byId.services
    );
  }

  // Map template keys to SVG icon components
  const templateIcons = {
    MINUTE_BASED: { Icon: FiClock, color: "text-blue-600", bg: "bg-blue-50 border-blue-100" },
    NORMAL_SERVICE: { Icon: FiSliders, color: "text-indigo-600", bg: "bg-indigo-50 border-indigo-100" },
    SUBSCRIPTION_BASED: { Icon: FiCheckCircle, color: "text-violet-600", bg: "bg-violet-50 border-violet-100" },
    PACKAGE_BASED: { Icon: FiPackage, color: "text-emerald-600", bg: "bg-emerald-50 border-emerald-100" },
    IMAGE_CONSULTANT: { Icon: FiCamera, color: "text-purple-600", bg: "bg-purple-50 border-purple-100" },
    MULTI_VISIT: { Icon: FiRefreshCw, color: "text-orange-600", bg: "bg-orange-50 border-orange-100" },
    SERVICE_PAGE: { Icon: FiFeather, color: "text-pink-600", bg: "bg-pink-50 border-pink-100" }
  };
  const templateMeta = templateIcons[template.code] || { Icon: FiLayout, color: "text-gray-600", bg: "bg-gray-50 border-gray-100" };
  const TemplateIcon = templateMeta.Icon;

  return (
    <div className="space-y-6">
      {/* Template Catalog Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 to-indigo-950 p-6 rounded-3xl text-white shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-widest bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 px-3 py-1 rounded-full">
              Category Template
            </span>
            <span className="text-xs font-mono text-slate-400">({template.code})</span>
          </div>
          <h1 className="text-2xl font-black mt-2 tracking-tight">{template.name} Catalog</h1>
          <p className="text-xs text-slate-400 mt-1 max-w-xl">
            {template.description || `Manage all categories, services, and pricing specific to ${template.name}.`}
          </p>
        </div>

        <div className="flex items-center gap-3 bg-white/10 p-3 rounded-2xl border border-white/10 backdrop-blur-md">
          <FiSliders className="w-5 h-5 text-indigo-400" />
          <div className="text-xs">
            <p className="font-bold text-slate-200">Scoped Template Mode</p>
            <p className="text-[10px] text-slate-400">Filtering only items bound to this template</p>
          </div>
        </div>
      </div>

      {/* IMAGE_CONSULTANT: numbered setup steps + a plain-language guide for the open step. */}
      {template.code === "IMAGE_CONSULTANT" && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {tabItems.map((tab, i) => {
              const Icon = tab.icon;
              const guide = IMAGE_CONSULTANT_STEPS[tab.id] || {};
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`text-left rounded-2xl border p-3.5 transition-all cursor-pointer flex items-start gap-3 ${
                    isActive
                      ? 'bg-indigo-600 border-indigo-600 text-white shadow-lg shadow-indigo-600/20'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-indigo-300 hover:shadow-sm'
                  }`}
                >
                  <span className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-black ${
                    isActive ? 'bg-white/20 text-white' : 'bg-indigo-50 text-indigo-600'
                  }`}>
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-sm font-extrabold leading-tight">
                      <Icon className="w-4 h-4 shrink-0" />
                      {tab.label}
                    </span>
                    <span className={`block text-[11px] mt-1 leading-snug ${isActive ? 'text-indigo-100' : 'text-slate-500'}`}>
                      {guide.short}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {IMAGE_CONSULTANT_STEPS[activeTab] && (
            <div className="flex items-start gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/60 px-4 py-3">
              <FiInfo className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
              <div className="text-xs leading-relaxed text-slate-700">
                <p className="font-bold text-slate-900">{IMAGE_CONSULTANT_STEPS[activeTab].title}</p>
                <p className="mt-0.5">{IMAGE_CONSULTANT_STEPS[activeTab].detail}</p>
                <p className="mt-1 text-slate-500">
                  <span className="font-semibold text-slate-600">Customer sees: </span>
                  {IMAGE_CONSULTANT_STEPS[activeTab].customer}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sub-tab Navigation (other templates) */}
      <div className={`${template.code === "IMAGE_CONSULTANT" ? 'hidden' : 'flex'} gap-2 border-b border-slate-200 pb-3 flex-wrap`}>
        {tabItems.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center gap-2 cursor-pointer ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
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
        {activeTab === "products" && template.code === "IMAGE_CONSULTANT" && (
          <ConsultantProductsPage filterTemplateId={template._id} zones={zones} />
        )}
        {activeTab === "page_builder" && template.code === "IMAGE_CONSULTANT" && (
          <ConsultantPageBuilder filterTemplateId={template._id} zones={zones} />
        )}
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

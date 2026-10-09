import React, { useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { catalogApi, apiError } from "./api";
import { SectionHeader, Card, Field, inputCls, btnPrimary } from "./ui";
import CategoriesPage from "../CategoriesPage";
import ServicesPage from "../ServicesPage";
import ConsultantPageBuilder from "../ConsultantPageBuilder";

// Settings — set once: which image-based category (and its consultation Service) every catalog
// consultation books through. The older category-based screens live here too, unchanged.
const LEGACY = [
  { id: "categories", label: "Consultation categories" },
  { id: "services", label: "Consultation service & fee" },
  { id: "page_builder", label: "Legacy page builder" }
];

const SettingsTab = ({ template, catalog, setCatalog, selectedZone, zones, initialSection, onSaved }) => {
  const [settings, setSettings] = useState({ consultationCategoryId: "", categories: [] });
  const [categoryId, setCategoryId] = useState("");
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState(initialSection || "categories");

  const load = async () => {
    try {
      const res = await catalogApi.getSettings();
      setSettings(res.data);
      setCategoryId(res.data.consultationCategoryId || "");
    } catch (e) {
      toast.error(apiError(e, "Failed to load settings"));
    }
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    if (!categoryId) return toast.error("Select a category");
    try {
      setSaving(true);
      await catalogApi.saveSettings({ consultationCategoryId: categoryId });
      toast.success("Settings saved");
      load();
      onSaved?.();
    } catch (e) {
      toast.error(apiError(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader title="Settings" description="Set up once. Customers book an at-home consultation from any product; this decides the fee, vendors and zones of that booking." />

      <Card className="p-5 space-y-4 max-w-2xl">
        <Field
          label="Consultation booking category"
          hint="An image-based category with an active consultation service. Its service price (per zone) is the consultation fee customers pay."
        >
          <select className={inputCls} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Select a category…</option>
            {settings.categories.map((c) => <option key={c.id} value={c.id}>{c.title}{c.status !== "active" ? ` (${c.status})` : ""}</option>)}
          </select>
        </Field>
        <div className="flex justify-end">
          <button type="button" disabled={saving || categoryId === settings.consultationCategoryId} onClick={save} className={btnPrimary}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </Card>

      <div className="space-y-3">
        <div className="flex items-center gap-1 border-b border-slate-200">
          {LEGACY.map((t) => (
            <button key={t.id} type="button" onClick={() => setSection(t.id)}
              className={`px-3 py-2 text-sm font-semibold border-b-2 -mb-px transition ${section === t.id ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
              {t.label}
            </button>
          ))}
        </div>
        {section === "categories" && (
          <CategoriesPage catalog={catalog} setCatalog={setCatalog} selectedZone={selectedZone} zones={zones} filterTemplateId={template._id} filterTemplateCode={template.code} />
        )}
        {section === "services" && (
          <ServicesPage catalog={catalog} setCatalog={setCatalog} selectedZone={selectedZone} zones={zones} filterTemplateId={template._id} />
        )}
        {section === "page_builder" && <ConsultantPageBuilder filterTemplateId={template._id} zones={zones} />}
      </div>
    </div>
  );
};

export default SettingsTab;

import React, { useEffect, useState } from "react";
import useAdminRole from '../../../hooks/useAdminRole';
import { FiShield, FiSave } from "react-icons/fi";
import { toast } from "react-hot-toast";
import CardShell from "../components/CardShell";
import ToggleSwitch from "../components/ToggleSwitch";
import vendorPrivacyPolicyService from "../../../../../services/vendorPrivacyPolicyService";

const VendorPrivacyPolicyPage = () => {
  // Roles & Permissions: buttons follow this page's rights
  const { can: canDo } = useAdminRole();
  const mayEdit = canDo('home_vendor_privacy', 'edit');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(null);
  const [form, setForm] = useState({
    title: "Privacy Policy",
    content: "",
    isActive: true
  });

  useEffect(() => {
    (async () => {
      try {
        const res = await vendorPrivacyPolicyService.get();
        if (res.success && res.data) {
          const p = res.data;
          setForm({
            title: p.title || "Privacy Policy",
            content: p.content || "",
            isActive: p.isActive !== false
          });
          setVersion(p.version || 1);
        }
      } catch (error) {
        toast.error("Failed to load privacy policy");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async () => {
    if (!form.content.trim()) return toast.error("Please write the privacy policy content");
    try {
      setSaving(true);
      const res = await vendorPrivacyPolicyService.save({
        title: form.title.trim() || "Privacy Policy",
        content: form.content,
        isActive: form.isActive
      });
      if (!res.success) throw new Error(res.message || "Failed to save");
      setVersion(res.data?.version || version);
      toast.success("Privacy policy saved");
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || "Failed to save privacy policy");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <CardShell icon={FiShield}>
        <div className="mb-4">
          <h2 className="text-lg font-bold text-gray-900">Vendor Privacy Policy</h2>
          <p className="text-xs text-gray-500 mt-1">
            Shown to a vendor right after registration, with an "I agree" checkbox, before they continue to document
            verification.
            {version ? ` Current version: v${version}.` : ""}
          </p>
        </div>

        {loading ? (
          <div className="text-center py-8 text-gray-500">Loading...</div>
        ) : (
          <div className="space-y-4">
            <ToggleSwitch
              label="Show this page to vendors"
              checked={form.isActive}
              onChange={(v) => setForm((p) => ({ ...p, isActive: v }))}
            />

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Page Title</label>
              <input
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 mb-1.5">Privacy Policy Content</label>
              <textarea
                value={form.content}
                onChange={(e) => setForm((p) => ({ ...p, content: e.target.value }))}
                rows={14}
                placeholder="Write or paste the privacy policy vendors must agree to..."
                className="w-full px-4 py-3 border border-gray-300 rounded-xl text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <p className="text-[10px] text-gray-400 mt-1">Line breaks are kept as typed. Editing the text bumps the policy version.</p>
            </div>

            <button data-perm-locked={!(mayEdit) || undefined}
              onClick={save}
              disabled={!(mayEdit) || (saving)}
              className="px-6 py-2.5 bg-blue-600 text-white rounded-xl font-bold shadow hover:bg-blue-700 flex items-center gap-2 disabled:opacity-50"
            >
              <FiSave className="w-4 h-4" />
              {saving ? "Saving..." : "Save Privacy Policy"}
            </button>
          </div>
        )}
      </CardShell>
    </div>
  );
};

export default VendorPrivacyPolicyPage;

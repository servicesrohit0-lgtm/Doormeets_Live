import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import api from "../../../../../../services/api";
import { apiError } from "../InteriorCatalog/api";
import { SectionHeader, Card, Empty, btnPrimary, btnSecondary, inr } from "../InteriorCatalog/ui";

// Step 5 — Consultation Fee. Element and product prices are set when the elements are created;
// the only price set here is the consultation: what the customer pays to book the survey and
// what the consultant earns, per zone. Rows are the same PricingConfig rows the other services use
// (Backend: /admin/pricing), so booking, vendor payout and settlement need nothing extra.

const numOrEmpty = (v) => (v === null || v === undefined ? "" : String(v));

const FeeInput = ({ value, onChange, placeholder }) => (
  <input
    type="number"
    min="0"
    value={value}
    placeholder={placeholder}
    onChange={(e) => onChange(e.target.value)}
    className="w-28 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-sm text-right focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
  />
);

const PaintingConsultationFeeTab = ({ templateId }) => {
  const categoryIdRef = React.useRef("");
  const [loading, setLoading] = useState(true);
  const [categoryId, setCategoryId] = useState("");
  const [paintingCats, setPaintingCats] = useState([]);
  const [service, setService] = useState(null);
  const [zones, setZones] = useState([]);
  const [rows, setRows] = useState([]); // saved PricingConfig rows of the service (no variant)
  const [edits, setEdits] = useState({}); // zoneKey -> { fee, payout }
  const [savingKey, setSavingKey] = useState(null);

  const load = useCallback(async () => {
    try {
      const catsRes = await api.get("/admin/categories").catch(() => null);
      const cats = (catsRes?.data?.categories || catsRes?.data?.data || [])
        .filter((c) => String(c.templateId?._id || c.templateId || "") === String(templateId) && c.status !== "inactive")
        .map((c) => ({ ...c, _id: c.id || c._id }));
      setPaintingCats(cats);
      const target = await api.get("/admin/painting/consultation-service", { params: { categoryId: categoryIdRef.current || undefined } });
      const catId = target.data?.data?.categoryId || "";
      setCategoryId(catId);
      categoryIdRef.current = catId;
      const zoneRes = await api.get("/admin/zones").catch(() => null);
      const found = target.data?.data ? { _id: target.data.data.serviceId, title: target.data.data.title } : null;
      setService(found);
      setZones((zoneRes?.data?.zones || zoneRes?.data?.data || []).filter((z) => z.isActive !== false));
      if (found) {
        const res = await api.get(`/admin/pricing?serviceId=${found._id}`);
        const all = res.data.data || res.data.pricings || [];
        // Only the consultation fee rows: no variant (variant rows are per-item display prices).
        setRows(all.filter((r) => !r.variantId));
      } else {
        setRows([]);
      }
      setEdits({});
    } catch (e) {
      toast.error(e?.response?.data?.message || apiError(e, "Failed to load consultation fee"));
    } finally {
      setLoading(false);
    }
  }, [templateId]);
  useEffect(() => { load(); }, [load]);

  const zoneRowOf = (zoneId) => rows.find((r) => String(r.zoneId?._id || r.zoneId || "") === String(zoneId || ""));
  const rowKeys = useMemo(() => ["", ...zones.map((z) => String(z._id || z.id))], [zones]);

  const valueOf = (key, field) => {
    if (edits[key] && edits[key][field] !== undefined) return edits[key][field];
    const row = zoneRowOf(key);
    return row ? numOrEmpty(field === "fee" ? row.customerPrice : row.vendorPayoutBase) : "";
  };
  const setEdit = (key, patch) => setEdits((e) => ({ ...e, [key]: { ...e[key], ...patch } }));
  const isDirty = (key) => !!edits[key] && Object.keys(edits[key]).length > 0;

  // Remove a saved fee row. Removing the Default row leaves only the zones that have their own fee
  // bookable; every other zone then shows "not available" to customers (see utils/consultantFee.js).
  const remove = async (key) => {
    const row = zoneRowOf(key);
    if (!row) { setEdits((e) => { const n = { ...e }; delete n[key]; return n; }); return; }
    try {
      setSavingKey(key);
      await api.delete(`/admin/pricing/${row._id}`);
      toast.success(key ? "Zone fee removed" : "Default fee removed — only zones with their own fee are bookable");
      await load();
    } catch (e) {
      toast.error(apiError(e, "Failed to remove"));
    } finally {
      setSavingKey(null);
    }
  };

  const save = async (key) => {
    const fee = Number(valueOf(key, "fee"));
    const payout = Number(valueOf(key, "payout") || 0);
    if (valueOf(key, "fee") === "" || !Number.isFinite(fee) || fee < 0) return toast.error("Enter the consultation fee");
    if (payout > fee) return toast.error("Consultant payout cannot be more than the fee");
    const existing = zoneRowOf(key);
    const body = {
      ...(existing ? {
        subCategoryId: existing.subCategoryId?._id || existing.subCategoryId || null,
        gstPercentage: existing.gstPercentage,
        gstIncluded: existing.gstIncluded,
        vendorSgstPercentage: existing.vendorSgstPercentage,
        vendorCgstPercentage: existing.vendorCgstPercentage,
        codEnabled: existing.codEnabled,
        codAdvanceAmount: existing.codAdvanceAmount,
        vendorAcceptanceFee: existing.vendorAcceptanceFee,
        isActive: existing.isActive !== false
      } : { isActive: true, codEnabled: true }),
      categoryId,
      serviceId: service._id,
      zoneId: key || null,
      variantId: null,
      pricingType: "fixed",
      customerPrice: fee,
      vendorPayoutBase: payout
    };
    try {
      setSavingKey(key);
      if (existing) await api.put(`/admin/pricing/${existing._id}`, body);
      else await api.post("/admin/pricing", key ? { ...body, zoneIds: [key] } : body);
      toast.success("Fee saved");
      await load();
    } catch (e) {
      toast.error(e?.response?.data?.errors?.map((x) => x.msg).join(", ") || apiError(e, "Failed to save fee"));
    } finally {
      setSavingKey(null);
    }
  };

  if (loading) return <Empty title="Loading…" />;

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Painting Survey Fee"
        description="What the customer pays to book the painting site survey, and what the painter earns for doing it — per zone. A zone with no row of its own uses the Default row; with no Default row, only zones with their own fee can book the survey."
      />

      {paintingCats.length > 1 && (
        <div className="max-w-sm">
          <label className="block text-xs font-bold text-slate-500 mb-1.5">Painting category</label>
          <select
            value={categoryId}
            onChange={(e) => { categoryIdRef.current = e.target.value; setLoading(true); load(); }}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm"
          >
            {paintingCats.map((c) => <option key={c._id} value={c._id}>{c.title}</option>)}
          </select>
        </div>
      )}

      {!categoryId ? (
        <Empty title="No Painting category yet" text="Create the Painting category in User Categories first, then set the survey fee here." />
      ) : !service ? (
        <Empty title="No survey service yet" text="The survey service could not be prepared. Reload the page." />
      ) : (
        <Card className="overflow-x-auto">
          <div className="px-4 py-3 border-b border-slate-100 text-sm text-slate-500">
            Service: <span className="font-semibold text-slate-800">{service.title}</span> · A zone without its own fee uses the Default row; with no Default row it is not bookable.
          </div>
          <table className="w-full text-sm min-w-[620px]">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500 border-b border-slate-100 bg-slate-50/60">
                <th className="px-4 py-2.5">Zone</th>
                <th className="px-2 py-2.5 text-right">Customer pays (₹)</th>
                <th className="px-2 py-2.5 text-right">Painter earns (₹)</th>
                <th className="px-2 py-2.5 w-44" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rowKeys.map((key) => {
                const zone = zones.find((z) => String(z._id || z.id) === key);
                const saved = zoneRowOf(key);
                return (
                  <tr key={key || "default"}>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-slate-800">{key ? zone?.name : "Default (all zones)"}</p>
                      {!saved && key && (zoneRowOf("")
                        ? <p className="text-[11px] text-slate-400">Uses default ({inr(zoneRowOf("").customerPrice)})</p>
                        : <p className="text-[11px] text-amber-600 font-medium">No fee set — consultation not available here</p>)}
                      {!key && !saved && <p className="text-[11px] text-slate-400">Not set — only zones with their own fee are bookable</p>}
                    </td>
                    <td className="px-2 py-2.5 text-right"><FeeInput value={valueOf(key, "fee")} onChange={(v) => setEdit(key, { fee: v })} placeholder="0" /></td>
                    <td className="px-2 py-2.5 text-right"><FeeInput value={valueOf(key, "payout")} onChange={(v) => setEdit(key, { payout: v })} placeholder="0" /></td>
                    <td className="px-2 py-2.5">
                      <div className="flex items-center justify-end gap-1.5">
                        {(saved || isDirty(key)) && (
                          <button type="button" disabled={savingKey === key} onClick={() => remove(key)} title={saved ? "Remove this fee" : "Discard"} className="px-2 py-1.5 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50">
                            {saved ? "Remove" : "Discard"}
                          </button>
                        )}
                        <button type="button" disabled={!isDirty(key) || savingKey === key} onClick={() => save(key)} className={isDirty(key) ? btnPrimary : btnSecondary}>
                          {savingKey === key ? "Saving…" : "Save"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
};

export default PaintingConsultationFeeTab;

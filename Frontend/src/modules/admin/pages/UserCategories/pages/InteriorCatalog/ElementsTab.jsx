import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FiPlus, FiEdit2, FiTrash2, FiLayout } from "react-icons/fi";
import { toast } from "react-hot-toast";
import { catalogApi, apiError } from "./api";
import { ElementForm } from "./forms";
import { SectionHeader, Card, Empty, Thumb, StatusBadge, ConfirmModal, SearchBox, btnPrimary, btnSecondary, inr, idOf, inputCls } from "./ui";

// Step 3 — Elements. The element library (e.g. Oak Fluted Panel, Warm LED). One element can be
// used in many products; its page is designed in the Page Builder.
const ElementsTab = ({ onOpenBuilder }) => {
  const [elements, setElements] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [productFilter, setProductFilter] = useState("");
  const [form, setForm] = useState({ open: false, element: null });
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [elementRes, productRes] = await Promise.all([
        catalogApi.getElements(),
        catalogApi.getProducts()
      ]);
      setElements(elementRes.data || []);
      setProducts(productRes.data || []);
    } catch (e) {
      toast.error(apiError(e, "Failed to load elements"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const selectedProduct = products.find((product) => idOf(product) === productFilter);
    const linkedElementIds = productFilter
      ? new Set((selectedProduct?.elements || []).map((line) => idOf(line.elementId)))
      : null;

    return elements.filter((element) => {
      const matchesSearch = !q
        || element.name.toLowerCase().includes(q)
        || (element.elementCode || "").toLowerCase().includes(q);
      const matchesProduct = !linkedElementIds || linkedElementIds.has(idOf(element));
      return matchesSearch && matchesProduct;
    });
  }, [elements, products, productFilter, search]);

  const runConfirm = async () => {
    try {
      setBusy(true);
      await catalogApi.deleteElement(confirm._id);
      toast.success("Element deleted");
      setConfirm(null);
      load();
    } catch (e) {
      toast.error(apiError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Elements"
        description="The parts products are made of. Create an element once and use it in any number of products."
        actions={<>
          <select
            value={productFilter}
            onChange={(event) => setProductFilter(event.target.value)}
            className={`${inputCls} w-full sm:w-56`}
            aria-label="Filter elements by product"
          >
            <option value="">All products</option>
            {products.map((product) => (
              <option key={idOf(product)} value={idOf(product)}>{product.title}</option>
            ))}
          </select>
          <SearchBox value={search} onChange={setSearch} placeholder="Search elements…" />
          <button type="button" onClick={() => setForm({ open: true, element: null })} className={btnPrimary}><FiPlus className="w-4 h-4" /> New element</button>
        </>}
      />

      {loading ? (
        <Empty title="Loading…" />
      ) : shown.length === 0 ? (
        <Empty title={elements.length === 0 ? "No elements yet" : "No element matches"} text={elements.length === 0 ? "Create elements such as “Oak Fluted Panel”." : ""} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <thead>
              <tr className="text-left text-xs font-semibold text-slate-500 border-b border-slate-100">
                <th className="px-4 py-2.5">Element</th>
                <th className="px-2 py-2.5 w-36">Default price</th>
                <th className="px-2 py-2.5 w-32">Used in</th>
                <th className="px-2 py-2.5 w-24">Status</th>
                <th className="px-2 py-2.5 w-44" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((el) => (
                <tr key={el._id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Thumb src={el.images?.[0]?.url} className="h-10 w-10" />
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 truncate">{el.name}</p>
                        {el.elementCode && <p className="text-xs text-slate-400">{el.elementCode}</p>}
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-3 text-slate-700">{Number(el.price) > 0 ? <>{inr(el.price)} <span className="text-xs text-slate-400">/ {el.priceUnit}</span></> : <span className="text-emerald-700 font-semibold">Included</span>}</td>
                  <td className="px-2 py-3 text-slate-600">{el.usedIn} product{el.usedIn === 1 ? "" : "s"}</td>
                  <td className="px-2 py-3"><StatusBadge active={el.isActive} /></td>
                  <td className="px-2 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" onClick={() => onOpenBuilder("element", el._id)} className={btnSecondary}><FiLayout className="w-4 h-4" /> Design page</button>
                      <button type="button" title="Edit" onClick={() => setForm({ open: true, element: el })} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"><FiEdit2 className="w-4 h-4" /></button>
                      <button type="button" title="Delete" onClick={() => setConfirm(el)} className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50"><FiTrash2 className="w-4 h-4" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <ElementForm
        isOpen={form.open}
        element={form.element}
        nextOrder={elements.length + 1}
        onClose={() => setForm({ open: false, element: null })}
        onSaved={() => { setForm({ open: false, element: null }); load(); }}
      />
      <ConfirmModal
        isOpen={!!confirm}
        onClose={() => setConfirm(null)}
        title="Delete element"
        text={confirm ? (confirm.usedIn > 0 ? `“${confirm.name}” is used in ${confirm.usedIn} product(s). Remove it from them first.` : `Delete “${confirm.name}”?`) : ""}
        onConfirm={runConfirm}
        busy={busy}
      />
    </div>
  );
};

export default ElementsTab;

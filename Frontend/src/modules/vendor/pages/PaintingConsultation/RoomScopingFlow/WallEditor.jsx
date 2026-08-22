import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FiX, FiPlus, FiTrash2, FiDroplet } from 'react-icons/fi';
import { SHADE_OPTIONS, REPAIR_OPTIONS, WATERPROOFING_TYPES, area } from './constants';

const NumberField = ({ label, value, onChange, suffix = 'ft' }) => (
  <div>
    <label className="block text-[11px] font-bold text-gray-500 mb-1">{label}</label>
    <div className="relative">
      <input
        type="number"
        min="0"
        step="0.1"
        value={value || ''}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="w-full border-2 border-gray-200 rounded-xl px-3 py-2.5 text-sm font-bold text-gray-900 focus:outline-none focus:border-orange-400"
        placeholder="0"
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 font-semibold">{suffix}</span>
    </div>
  </div>
);

/** One row of a deduction category — a single door/window/cupboard entry with W x H. */
const DeductionRow = ({ item, onChange, onRemove }) => (
  <div className="flex items-center gap-2 bg-gray-50 rounded-xl p-2">
    <input
      type="number" min="0" step="0.1" value={item.width || ''}
      onChange={(e) => onChange({ ...item, width: Number(e.target.value) || 0 })}
      placeholder="W"
      className="w-16 border border-gray-200 rounded-lg px-2 py-1.5 text-xs font-bold text-center"
    />
    <span className="text-gray-300">×</span>
    <input
      type="number" min="0" step="0.1" value={item.height || ''}
      onChange={(e) => onChange({ ...item, height: Number(e.target.value) || 0 })}
      placeholder="H"
      className="w-16 border border-gray-200 rounded-lg px-2 py-1.5 text-xs font-bold text-center"
    />
    <span className="text-xs text-gray-400 flex-1">= {area(item.width, item.height)} sqft</span>
    <button onClick={onRemove} className="w-7 h-7 rounded-lg bg-red-50 text-red-500 flex items-center justify-center shrink-0">
      <FiTrash2 className="w-3 h-3" />
    </button>
  </div>
);

const DeductionSection = ({ label, items, onAdd, onChangeItem, onRemoveItem }) => (
  <div>
    <div className="flex items-center justify-between mb-1.5">
      <p className="text-xs font-bold text-gray-600">{label}</p>
      <button onClick={onAdd} className="text-[11px] font-bold text-orange-600 flex items-center gap-1">
        <FiPlus className="w-3 h-3" /> Add
      </button>
    </div>
    <div className="space-y-1.5">
      {items.map((item, idx) => (
        <DeductionRow
          key={idx}
          item={item}
          onChange={(next) => onChangeItem(idx, next)}
          onRemove={() => onRemoveItem(idx)}
        />
      ))}
      {items.length === 0 && <p className="text-[11px] text-gray-300 italic px-1">None</p>}
    </div>
  </div>
);

/**
 * Full per-wall configuration — dimensions, three deduction buckets (doors/windows/cupboards),
 * current shade, repair type, the painting-required toggle, and waterproofing. Slides up as a
 * sheet rather than a separate route, since a vendor may open/close several walls in one room in
 * quick succession.
 */
const WallEditor = ({ wall, onChange, onClose, onDelete }) => {
  const [wpDraft, setWpDraft] = useState({ type: WATERPROOFING_TYPES[0].value, length: 0, width: 0 });
  // The toggle is its own bit of UI state, independent from `wall.waterproofing` — a vendor can
  // flip "damp? yes" before adding the first treatment, and the panel should stay open rather
  // than snapping shut because the array is still empty.
  const [dampOpen, setDampOpen] = useState((wall.waterproofing || []).length > 0);

  const grossArea = area(wall.width, wall.height);
  const deductionArea = useMemo(() => {
    const sum = (arr) => (arr || []).reduce((s, d) => s + area(d.width, d.height), 0);
    return sum(wall.deductions?.doors) + sum(wall.deductions?.windows) + sum(wall.deductions?.cupboards);
  }, [wall.deductions]);
  const netArea = Math.max(0, Math.round((grossArea - deductionArea) * 100) / 100);

  const setDeductions = (key, items) => {
    onChange({ ...wall, deductions: { ...wall.deductions, [key]: items } });
  };
  const addDeduction = (key) => setDeductions(key, [...(wall.deductions?.[key] || []), { width: 0, height: 0 }]);
  const changeDeduction = (key, idx, next) => {
    const items = [...(wall.deductions?.[key] || [])];
    items[idx] = next;
    setDeductions(key, items);
  };
  const removeDeduction = (key, idx) => {
    setDeductions(key, (wall.deductions?.[key] || []).filter((_, i) => i !== idx));
  };

  const toggleDamp = () => {
    const next = !dampOpen;
    setDampOpen(next);
    if (!next && (wall.waterproofing || []).length > 0) {
      // Turning it off clears any treatments already added — "no damp" should mean no
      // waterproofing charge on the quote, not a hidden line the vendor forgot was there.
      onChange({ ...wall, waterproofing: [] });
    }
  };

  const addWaterproofing = () => {
    if (wpDraft.length <= 0 || wpDraft.width <= 0) return;
    onChange({ ...wall, waterproofing: [...(wall.waterproofing || []), { ...wpDraft }] });
    setWpDraft({ type: WATERPROOFING_TYPES[0].value, length: 0, width: 0 });
  };
  const removeWaterproofing = (idx) => {
    onChange({ ...wall, waterproofing: (wall.waterproofing || []).filter((_, i) => i !== idx) });
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/50 z-50 flex items-end"
        onClick={onClose}
      >
        <motion.div
          initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
          transition={{ type: 'spring', damping: 28, stiffness: 300 }}
          onClick={(e) => e.stopPropagation()}
          className="bg-white rounded-t-3xl w-full max-h-[92vh] overflow-y-auto"
        >
          <div className="sticky top-0 bg-white z-10 flex items-center justify-between p-4 border-b border-gray-100">
            <input
              value={wall.name}
              onChange={(e) => onChange({ ...wall, name: e.target.value })}
              className="font-black text-lg text-gray-900 outline-none flex-1"
            />
            <button onClick={onClose} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center">
              <FiX />
            </button>
          </div>

          <div className="p-4 space-y-5">
            {/* Dimensions */}
            <div className="grid grid-cols-2 gap-3">
              <NumberField label="Wall Length" value={wall.width} onChange={(v) => onChange({ ...wall, width: v })} />
              <NumberField label="Wall Height" value={wall.height} onChange={(v) => onChange({ ...wall, height: v })} />
            </div>

            <div className="bg-orange-50 border border-orange-100 rounded-xl p-3 flex items-center justify-between text-sm">
              <span className="text-orange-700 font-semibold">Gross {grossArea} sqft − {deductionArea} sqft deducted</span>
              <span className="font-black text-orange-800">= {netArea} sqft</span>
            </div>

            {/* Painting required toggle */}
            <div className="flex items-center justify-between bg-gray-50 rounded-xl p-3">
              <span className="text-sm font-bold text-gray-700">Painting Service Required</span>
              <button
                onClick={() => onChange({ ...wall, paintingRequired: !wall.paintingRequired })}
                className={`w-12 h-7 rounded-full relative transition-colors ${wall.paintingRequired ? 'bg-orange-500' : 'bg-gray-300'}`}
              >
                <span className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow transition-transform ${wall.paintingRequired ? 'translate-x-5' : 'translate-x-0.5'}`} />
              </button>
            </div>

            {/* Deductions */}
            <div className="space-y-4">
              <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Deduct Non-Paintable Areas</p>
              <DeductionSection
                label="Doors" items={wall.deductions?.doors || []}
                onAdd={() => addDeduction('doors')}
                onChangeItem={(idx, next) => changeDeduction('doors', idx, next)}
                onRemoveItem={(idx) => removeDeduction('doors', idx)}
              />
              <DeductionSection
                label="Windows" items={wall.deductions?.windows || []}
                onAdd={() => addDeduction('windows')}
                onChangeItem={(idx, next) => changeDeduction('windows', idx, next)}
                onRemoveItem={(idx) => removeDeduction('windows', idx)}
              />
              <DeductionSection
                label="Cupboards" items={wall.deductions?.cupboards || []}
                onAdd={() => addDeduction('cupboards')}
                onChangeItem={(idx, next) => changeDeduction('cupboards', idx, next)}
                onRemoveItem={(idx) => removeDeduction('cupboards', idx)}
              />
            </div>

            {/* Shade & repair */}
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Current Shade</p>
              <div className="flex gap-2">
                {SHADE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => onChange({ ...wall, shade: opt.value })}
                    className={`flex-1 py-2.5 rounded-xl text-sm font-bold border-2 transition-all ${
                      wall.shade === opt.value ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-200 text-gray-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Type of Repair</p>
              <div className="space-y-2">
                {REPAIR_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => onChange({ ...wall, repairType: opt.value })}
                    className={`w-full text-left p-3 rounded-xl border-2 transition-all ${
                      wall.repairType === opt.value ? 'border-orange-400 bg-orange-50' : 'border-gray-200'
                    }`}
                  >
                    <p className="font-bold text-sm text-gray-800">{opt.label}</p>
                    <p className="text-xs text-gray-400">{opt.hint}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Waterproofing */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Damp / Waterproofing</p>
                <button
                  onClick={toggleDamp}
                  className={`w-11 h-6 rounded-full relative transition-colors ${dampOpen ? 'bg-blue-500' : 'bg-gray-300'}`}
                >
                  <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${dampOpen ? 'translate-x-5' : 'translate-x-0.5'}`} />
                </button>
              </div>

              {dampOpen && (
                <div className="space-y-2">
                  {(wall.waterproofing || []).map((wp, idx) => (
                    <div key={idx} className="flex items-center gap-2 bg-blue-50 rounded-xl p-2.5">
                      <FiDroplet className="text-blue-500 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-blue-800 truncate">
                          {WATERPROOFING_TYPES.find((t) => t.value === wp.type)?.label || wp.type}
                        </p>
                        <p className="text-[11px] text-blue-500">{wp.length}ft × {wp.width}ft = {area(wp.length, wp.width)} sqft</p>
                      </div>
                      <button onClick={() => removeWaterproofing(idx)} className="w-7 h-7 rounded-lg bg-white text-red-500 flex items-center justify-center shrink-0">
                        <FiTrash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}

                  <div className="bg-gray-50 rounded-xl p-3 space-y-2">
                    <select
                      value={wpDraft.type}
                      onChange={(e) => setWpDraft({ ...wpDraft, type: e.target.value })}
                      className="w-full border-2 border-gray-200 rounded-lg px-3 py-2 text-xs font-bold text-gray-700"
                    >
                      {WATERPROOFING_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </select>
                    <div className="flex items-center gap-2">
                      <input
                        type="number" min="0" step="0.1" value={wpDraft.length || ''}
                        onChange={(e) => setWpDraft({ ...wpDraft, length: Number(e.target.value) || 0 })}
                        placeholder="Length (ft)"
                        className="flex-1 border-2 border-gray-200 rounded-lg px-2 py-2 text-xs font-bold"
                      />
                      <input
                        type="number" min="0" step="0.1" value={wpDraft.width || ''}
                        onChange={(e) => setWpDraft({ ...wpDraft, width: Number(e.target.value) || 0 })}
                        placeholder="Width (ft)"
                        className="flex-1 border-2 border-gray-200 rounded-lg px-2 py-2 text-xs font-bold"
                      />
                      <button
                        onClick={addWaterproofing}
                        className="px-3 py-2 bg-blue-500 text-white rounded-lg text-xs font-bold flex items-center gap-1 shrink-0"
                      >
                        <FiPlus className="w-3 h-3" /> Add
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={onDelete}
              className="w-full py-3 text-red-600 font-bold text-sm flex items-center justify-center gap-2 border-t border-gray-100 pt-4"
            >
              <FiTrash2 /> Delete This Wall
            </button>
          </div>

          <div className="sticky bottom-0 bg-white border-t border-gray-100 p-4">
            <button
              onClick={onClose}
              className="w-full py-3.5 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl"
            >
              Done
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default WallEditor;

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { FiArrowLeft, FiPlus, FiChevronRight, FiTrash2 } from 'react-icons/fi';
import WallEditor from './WallEditor';
import { FURNISHING_OPTIONS, SHADE_OPTIONS, REPAIR_OPTIONS, createEmptyWall, area } from './constants';

const Toggle = ({ on, onClick }) => (
  <button onClick={onClick} className={`w-12 h-7 rounded-full relative transition-colors ${on ? 'bg-orange-500' : 'bg-gray-300'}`}>
    <span className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
  </button>
);

/**
 * Screen 3 — configure one room in full: furnishing, door/window counts, the ceiling card, and
 * the wall-by-wall list (each wall opens WallEditor). Net paintable area for the room is derived
 * live for the header chip, purely for vendor feedback — the authoritative figure is always
 * recomputed server-side (paintingRoomCalculator) when the quote is saved.
 */
const RoomScopingStep = ({ room, onChange, onBack, onDone }) => {
  const [openWallId, setOpenWallId] = useState(null);

  const updateRoom = (patch) => onChange({ ...room, ...patch });
  const updateCeiling = (patch) => onChange({ ...room, ceiling: { ...room.ceiling, ...patch } });

  const updateWall = (localId, nextWall) => {
    onChange({ ...room, walls: room.walls.map((w) => (w._localId === localId ? nextWall : w)) });
  };
  const addWall = () => {
    const wall = createEmptyWall(`Wall ${room.walls.length + 1}`);
    onChange({ ...room, walls: [...room.walls, wall] });
    setOpenWallId(wall._localId);
  };
  const deleteWall = (localId) => {
    onChange({ ...room, walls: room.walls.filter((w) => w._localId !== localId) });
    setOpenWallId(null);
  };

  const wallNetArea = (wall) => {
    const gross = area(wall.width, wall.height);
    const sum = (arr) => (arr || []).reduce((s, d) => s + area(d.width, d.height), 0);
    const ded = sum(wall.deductions?.doors) + sum(wall.deductions?.windows) + sum(wall.deductions?.cupboards);
    return Math.max(0, Math.round((gross - ded) * 100) / 100);
  };
  const ceilingArea = room.ceiling?.included ? area(room.ceiling.length, room.ceiling.width) : 0;
  const roomTotalArea = Math.round(
    (room.walls.reduce((s, w) => s + (w.paintingRequired !== false ? wallNetArea(w) : 0), 0) + ceilingArea) * 100
  ) / 100;

  const openWall = room.walls.find((w) => w._localId === openWallId);

  return (
    <div className="min-h-screen bg-gray-50 pb-28">
      <div className="bg-gradient-to-r from-orange-500 to-amber-500 px-5 pt-10 pb-6 flex items-center gap-3">
        <button onClick={onBack} className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center text-white shrink-0">
          <FiArrowLeft />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-orange-100 text-xs font-semibold uppercase tracking-widest">Step 3 of 4</p>
          <input
            value={room.name}
            onChange={(e) => updateRoom({ name: e.target.value })}
            placeholder="Room name"
            className="w-full bg-transparent text-white text-xl font-black outline-none border-b border-white/30 focus:border-white placeholder-white/60"
          />
        </div>
        <div className="text-right shrink-0">
          <p className="text-white font-black text-lg">{roomTotalArea}</p>
          <p className="text-orange-100 text-[10px] font-bold uppercase">sqft</p>
        </div>
      </div>

      <div className="px-4 pt-5 space-y-4">
        {/* Furnishing */}
        <div className="bg-white rounded-2xl border-2 border-gray-100 p-4">
          <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">Type of Furnishing</p>
          <div className="flex gap-2">
            {FURNISHING_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => updateRoom({ furnishing: opt.value })}
                className={`flex-1 py-2.5 rounded-xl text-sm font-bold border-2 transition-all ${
                  room.furnishing === opt.value ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-200 text-gray-500'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Windows & doors count */}
        <div className="bg-white rounded-2xl border-2 border-gray-100 p-4 grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Doors</label>
            <input
              type="number" min="0" value={room.doorsCount || ''}
              onChange={(e) => updateRoom({ doorsCount: Number(e.target.value) || 0 })}
              className="w-full border-2 border-gray-200 rounded-xl px-3 py-2.5 text-sm font-bold text-center"
              placeholder="0"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-1.5">Windows</label>
            <input
              type="number" min="0" value={room.windowsCount || ''}
              onChange={(e) => updateRoom({ windowsCount: Number(e.target.value) || 0 })}
              className="w-full border-2 border-gray-200 rounded-xl px-3 py-2.5 text-sm font-bold text-center"
              placeholder="0"
            />
          </div>
        </div>

        {/* Ceiling */}
        <div className="bg-white rounded-2xl border-2 border-gray-100 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="font-bold text-sm text-gray-800">Ceiling</p>
            <Toggle on={!!room.ceiling?.included} onClick={() => updateCeiling({ included: !room.ceiling?.included })} />
          </div>

          {room.ceiling?.included && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 mb-1">Length (ft)</label>
                  <input
                    type="number" min="0" step="0.1" value={room.ceiling.length || ''}
                    onChange={(e) => updateCeiling({ length: Number(e.target.value) || 0 })}
                    className="w-full border-2 border-gray-200 rounded-xl px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 mb-1">Width (ft)</label>
                  <input
                    type="number" min="0" step="0.1" value={room.ceiling.width || ''}
                    onChange={(e) => updateCeiling({ width: Number(e.target.value) || 0 })}
                    className="w-full border-2 border-gray-200 rounded-xl px-3 py-2 text-sm font-bold"
                  />
                </div>
              </div>
              <p className="text-xs text-gray-400">= {area(room.ceiling.length, room.ceiling.width)} sqft</p>

              <div>
                <p className="text-[11px] font-bold text-gray-500 mb-1.5">Current Shade</p>
                <div className="flex gap-2">
                  {SHADE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => updateCeiling({ shade: opt.value })}
                      className={`flex-1 py-2 rounded-lg text-xs font-bold border-2 ${
                        room.ceiling.shade === opt.value ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-200 text-gray-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-bold text-gray-500 mb-1.5">Type of Repair</p>
                <div className="flex gap-2">
                  {REPAIR_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      onClick={() => updateCeiling({ repairType: opt.value })}
                      className={`flex-1 py-2 rounded-lg text-[11px] font-bold border-2 ${
                        room.ceiling.repairType === opt.value ? 'border-orange-400 bg-orange-50 text-orange-700' : 'border-gray-200 text-gray-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-bold text-gray-600">Painting Service Required</span>
                <Toggle
                  on={room.ceiling.paintingRequired !== false}
                  onClick={() => updateCeiling({ paintingRequired: room.ceiling.paintingRequired === false })}
                />
              </div>
            </>
          )}
        </div>

        {/* Walls */}
        <div>
          <div className="flex items-center justify-between mb-2 px-1">
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Walls</p>
            <button onClick={addWall} className="text-xs font-bold text-orange-600 flex items-center gap-1">
              <FiPlus className="w-3.5 h-3.5" /> Add Wall
            </button>
          </div>
          <div className="space-y-2">
            {room.walls.map((wall) => {
              const net = wallNetArea(wall);
              return (
                <motion.div
                  key={wall._localId}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                  className="bg-white rounded-2xl border-2 border-gray-100 flex items-center overflow-hidden"
                >
                  <button onClick={() => setOpenWallId(wall._localId)} className="flex-1 flex items-center gap-3 p-3.5 text-left">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black shrink-0 ${
                      wall.paintingRequired === false ? 'bg-gray-100 text-gray-400' : 'bg-orange-100 text-orange-600'
                    }`}>
                      {net}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-gray-900 truncate">{wall.name}</p>
                      <p className="text-[11px] text-gray-400">
                        {wall.width || 0}ft × {wall.height || 0}ft
                        {wall.paintingRequired === false && ' · not painted'}
                        {(wall.waterproofing || []).length > 0 && ' · 💧 waterproofing'}
                      </p>
                    </div>
                    <FiChevronRight className="text-gray-300 shrink-0" />
                  </button>
                  {room.walls.length > 1 && (
                    <button
                      onClick={() => deleteWall(wall._localId)}
                      className="w-11 h-11 flex items-center justify-center text-red-400 shrink-0 border-l border-gray-100"
                    >
                      <FiTrash2 className="w-4 h-4" />
                    </button>
                  )}
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>

      {openWall && (
        <WallEditor
          wall={openWall}
          onChange={(next) => updateWall(openWall._localId, next)}
          onClose={() => setOpenWallId(null)}
          onDelete={() => deleteWall(openWall._localId)}
        />
      )}

      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 p-4">
        <button
          onClick={onDone}
          className="w-full py-4 bg-orange-500 hover:bg-orange-600 text-white font-bold rounded-xl shadow-lg shadow-orange-200"
        >
          Save &amp; Back to Areas
        </button>
      </div>
    </div>
  );
};

export default RoomScopingStep;

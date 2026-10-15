import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { FiCheck, FiPlus, FiTrash2, FiArrowRight } from 'react-icons/fi';
import { DEFAULT_INTERIOR_ROOMS, DEFAULT_EXTERIOR_ZONES, createEmptyRoom } from './constants';

/**
 * Screen 2 of the flow — pick which rooms/areas need painting. Interiors and Exteriors are
 * separate tabs (spec: "Switch between Interiors and Exteriors tabs to scope balconies, fences,
 * metal grills... using the same dimension-deduction and service-selection logic" — i.e. an
 * exterior "room" like a Balcony is scoped with the identical wall/deduction editor as a Bedroom,
 * just tagged `scope: 'EXTERIOR'`).
 *
 * The catalog prefers the admin-managed PropertyTemplate room library (`templateRooms` prop,
 * fed by PropertyLayoutsPage in the admin panel) and falls back to a sensible default list so the
 * screen still works before any template has been published.
 */
const AddAreasStep = ({ rooms, onAddRoom, onRemoveRoom, onOpenRoom, templateRooms, templateName, onContinue }) => {
  const [tab, setTab] = useState('INTERIOR');

  const catalog = tab === 'INTERIOR'
    ? (templateRooms?.interior?.length ? templateRooms.interior : DEFAULT_INTERIOR_ROOMS)
    : (templateRooms?.exterior?.length ? templateRooms.exterior : DEFAULT_EXTERIOR_ZONES);

  const roomsInTab = rooms.filter((r) => r.scope === tab);
  const isMeasured = (r) => (r.walls || []).some((w) => Number(w.width) > 0 && Number(w.height) > 0);
  const unmeasured = rooms.filter((r) => !isMeasured(r)).length;

  const handleAdd = (typeDef) => {
    onAddRoom(createEmptyRoom(typeDef, tab));
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-32">
      <div className="bg-gradient-to-r from-orange-500 to-amber-500 px-5 pt-10 pb-6">
        <p className="text-orange-100 text-xs font-semibold uppercase tracking-widest">Step 2 of 4</p>
        <h1 className="text-white text-2xl font-black mt-1">Add Areas to Paint</h1>
        <p className="text-orange-100 text-sm mt-1">Tap a room or area to add it, then configure its walls.</p>
      </div>

      {templateName && (
        <div className="px-4 -mt-3 mb-3">
          <div className="bg-white border border-orange-200 rounded-xl px-3.5 py-2.5 text-xs text-orange-800 font-semibold flex items-center justify-between gap-2">
            <span>Rooms loaded from the <span className="font-black">{templateName}</span> template. Tap a room to enter its wall sizes.</span>
            {unmeasured > 0 && <span className="shrink-0 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[10px] font-black">{unmeasured} to measure</span>}
          </div>
        </div>
      )}

      {/* Interiors / Exteriors tabs */}
      <div className="px-4 -mt-4">
        <div className="bg-white rounded-2xl shadow-lg p-1.5 flex border border-gray-100">
          {['INTERIOR', 'EXTERIOR'].map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-all ${
                tab === t ? 'bg-orange-500 text-white shadow' : 'text-gray-500'
              }`}
            >
              {t === 'INTERIOR' ? 'Interiors' : 'Exteriors'}
              {rooms.filter((r) => r.scope === t).length > 0 && (
                <span className={`ml-1.5 text-xs ${tab === t ? 'text-orange-100' : 'text-gray-400'}`}>
                  ({rooms.filter((r) => r.scope === t).length})
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Room type grid */}
      <div className="px-4 pt-5">
        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">
          {tab === 'INTERIOR' ? 'Rooms' : 'Exterior Areas'}
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          {catalog.map((typeDef) => (
            <button
              key={typeDef.code}
              onClick={() => handleAdd(typeDef)}
              className="bg-white border-2 border-gray-100 hover:border-orange-300 rounded-2xl p-3 flex flex-col items-center gap-1.5 transition-all active:scale-95"
            >
              <span className="text-2xl">{typeDef.icon || '🏠'}</span>
              <span className="text-[11px] font-bold text-gray-700 text-center leading-tight">{typeDef.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Selected rooms list */}
      <div className="px-4 pt-6">
        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">
          Added ({roomsInTab.length})
        </p>
        {roomsInTab.length === 0 ? (
          <div className="bg-white border-2 border-dashed border-gray-200 rounded-2xl p-6 text-center text-sm text-gray-400">
            No {tab === 'INTERIOR' ? 'rooms' : 'areas'} added yet. Tap one above to start.
          </div>
        ) : (
          <div className="space-y-2">
            {roomsInTab.map((room) => {
              const wallCount = room.walls?.length || 0;
              const configured = wallCount > 0 && room.walls.some((w) => Number(w.width) > 0 && Number(w.height) > 0);
              return (
                <motion.div
                  key={room._localId}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="bg-white rounded-2xl border-2 border-gray-100 p-3.5 flex items-center gap-3"
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      configured ? 'bg-green-100 text-green-600' : 'bg-amber-100 text-amber-600'
                    }`}
                  >
                    {configured ? <FiCheck /> : <FiPlus />}
                  </div>
                  <button onClick={() => onOpenRoom(room)} className="flex-1 text-left">
                    <p className="font-bold text-sm text-gray-900">{room.name}</p>
                    <p className="text-xs text-gray-400">
                      {configured ? `${wallCount} wall${wallCount === 1 ? '' : 's'} configured` : 'Tap to configure'}
                    </p>
                  </button>
                  <button
                    onClick={() => onRemoveRoom(room._localId)}
                    className="w-8 h-8 rounded-lg bg-red-50 text-red-500 flex items-center justify-center hover:bg-red-100"
                  >
                    <FiTrash2 className="w-3.5 h-3.5" />
                  </button>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* Continue */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 p-4">
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={onContinue}
          disabled={rooms.length === 0}
          className={`w-full py-4 rounded-xl font-bold flex items-center justify-center gap-2 ${
            rooms.length > 0
              ? 'bg-orange-500 hover:bg-orange-600 text-white shadow-lg shadow-orange-200'
              : 'bg-gray-200 text-gray-400 cursor-not-allowed'
          }`}
        >
          Continue <FiArrowRight />
        </motion.button>
      </div>
    </div>
  );
};

export default AddAreasStep;

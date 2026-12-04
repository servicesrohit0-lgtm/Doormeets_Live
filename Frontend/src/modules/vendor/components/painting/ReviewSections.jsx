import React, { useState } from 'react';
import { FiHome, FiSun, FiChevronDown, FiEdit2 } from 'react-icons/fi';
import { paintSections, roomCostLines } from '../../../../utils/paintingSections';

/**
 * Review step of the site survey: the quotation as an Interior and an Exterior card. A card shows its area
 * and amount; opened, it lists every room with each wall's size and work, and what the amount is made of.
 * `rooms` are the rooms as the server priced them.
 */

const RED = '#B33A35';
const money = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const coats = (n) => `${n} coat${n === 1 ? '' : 's'}`;
const unitText = (u, v) => (u === 'pack' ? (v === 1 ? 'pack' : 'packs') : u);

const Tag = ({ children, tone = 'bg-gray-100 text-gray-600' }) => <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${tone}`}>{children}</span>;

/** One wall (or the ceiling): size on the first line, the work on it as small tags. */
const SurfaceRow = ({ name, item, length, width, net, extraFinishes }) => {
  const painted = item.paintingRequired !== false;
  const gross = r2((Number(length) || 0) * (Number(width) || 0));
  const removed = painted && gross > net ? r2(gross - net) : 0;
  const openingPaints = ['doors', 'windows'].flatMap((k) => item.deductions?.[k] || []).filter((d) => d.paintName);
  return (
    <li className={`py-2.5 ${painted ? '' : 'opacity-60'}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 text-xs font-bold text-gray-900">
          {name}
          {gross > 0 && <span className="ml-2 font-medium text-gray-500 tabular-nums">{length} × {width} ft{removed ? ` − ${removed} sq ft` : ''}</span>}
        </p>
        <span className="shrink-0 text-xs font-bold text-gray-900 tabular-nums">{painted ? `${net} sq ft` : '—'}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {!painted ? <Tag>Not painted</Tag> : (
          <>
            {item.puttyCoats > 0 && <Tag>Putty {coats(item.puttyCoats)}</Tag>}
            {item.primerCoats > 0 && <Tag>Primer {coats(item.primerCoats)}</Tag>}
            {(extraFinishes || []).filter((f) => item.extraCoats?.[f._id]).map((f) => <Tag key={f._id}>{f.name} {coats(item.extraCoats[f._id])}</Tag>)}
            <Tag>Paint {coats(Number(item.paintCoats) || 2)}</Tag>
            {item.colorName && (
              <Tag><span className="h-2.5 w-2.5 rounded-sm border border-black/10" style={item.colorImage ? { backgroundImage: `url(${item.colorImage})`, backgroundSize: 'cover' } : { background: item.colorHex || '#e5e7eb' }} />{item.colorName}</Tag>
            )}
          </>
        )}
        {item.seepage?.enabled && <Tag tone="bg-amber-50 text-amber-700">Seepage {r2(item.seepage.area)} sq ft</Tag>}
        {openingPaints.map((d, i) => <Tag key={i} tone="bg-sky-50 text-sky-700">{d.paintName} · {r2(d.area)} sq ft</Tag>)}
      </div>
    </li>
  );
};

const RoomCard = ({ room, extraFinishes }) => {
  const [showMaterial, setShowMaterial] = useState(false);
  const walls = (room.walls || []).filter((w) => Number(w.netArea) > 0 || (Number(w.width) > 0 && Number(w.height) > 0));
  const ceiling = room.ceiling?.included && Number(room.ceiling.length) > 0 && Number(room.ceiling.width) > 0 ? room.ceiling : null;
  const lines = roomCostLines(room);
  const material = room.materialList?.rows || [];
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-3 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-bold text-gray-900">{room.name}</p>
          <p className="text-[11px] text-gray-500">{r2(room.pricing?.area || room.sqft)} sq ft{room.pricing?.brandName ? ` · ${room.pricing.brandName}${room.blockType === 'EXTERIOR' ? '' : ` ${room.pricing.tierName}`} @ ₹${room.pricing.ratePerSqft}${room.pricing.coats && room.pricing.coats !== 1 ? ` × ${room.pricing.coats} coat${room.pricing.coats === 1 ? '' : 's'}` : ''}` : ''}</p>
        </div>
        <span className="shrink-0 text-sm font-bold text-gray-900 tabular-nums">{money(room.cost?.total)}</span>
      </div>

      <ul className="divide-y divide-gray-100 px-3">
        {walls.map((w, i) => (
          <SurfaceRow key={i} name={w.name || `Wall ${i + 1}`} item={w} length={w.width} width={w.height} net={r2(w.netArea)} extraFinishes={extraFinishes} />
        ))}
        {ceiling && <SurfaceRow name="Ceiling" item={ceiling} length={ceiling.length} width={ceiling.width} net={r2(ceiling.area || ceiling.length * ceiling.width)} extraFinishes={extraFinishes} />}
      </ul>

      {lines.length > 0 && (
        <dl className="space-y-1 border-t border-gray-100 bg-gray-50 px-3 py-2.5">
          {lines.map(([label, value]) => (
            <div key={label} className={`flex justify-between gap-3 text-xs ${label === 'Labour' ? 'font-bold text-emerald-700' : 'text-gray-600'}`}>
              <dt>{label}</dt><dd className={`tabular-nums ${label === 'Labour' ? '' : 'font-semibold text-gray-900'}`}>{money(value)}</dd>
            </div>
          ))}
        </dl>
      )}

      {material.length > 0 && (
        <div className="border-t border-gray-100">
          <button type="button" onClick={() => setShowMaterial((v) => !v)} aria-expanded={showMaterial} className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-bold text-gray-600">
            Material for this {room.blockType === 'EXTERIOR' ? 'area' : 'room'}
            <FiChevronDown className={`transition-transform ${showMaterial ? 'rotate-180' : ''}`} />
          </button>
          {showMaterial && (
            <ul className="space-y-1 px-3 pb-2.5">
              {material.map((m) => (
                <li key={m.key} className="flex justify-between gap-3 text-[11px] text-gray-600">
                  <span className="min-w-0">{m.name}</span>
                  <span className="shrink-0 font-bold text-gray-900">{m.quantity == null ? <span className="text-amber-600">coverage not set</span> : `${m.quantity} ${unitText(m.unit, m.quantity)}`}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

const ReviewSections = ({ rooms, extraFinishes, onEditSizes, onEditFinish }) => {
  const [open, setOpen] = useState(null);
  const sections = paintSections(rooms);
  return (
    <div className="space-y-2.5">
      {sections.map((s) => {
        const isOpen = open === s.title;
        const exterior = s.title === 'Exterior';
        const wallCount = s.rooms.reduce((t, r) => t + (r.walls || []).filter((w) => Number(w.netArea) > 0).length, 0);
        return (
          <section key={s.title} className={`overflow-hidden rounded-2xl border bg-white ${isOpen ? 'border-[#B33A35]/60 shadow-sm' : 'border-gray-200'}`}>
            <button type="button" onClick={() => setOpen(isOpen ? null : s.title)} aria-expanded={isOpen} className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-gray-50">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: '#FBEEED', color: RED }}>{exterior ? <FiSun className="h-5 w-5" /> : <FiHome className="h-5 w-5" />}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-bold text-gray-900">{s.title}</span>
                <span className="block text-[11px] text-gray-500">{exterior ? `${wallCount} side${wallCount === 1 ? '' : 's'}` : `${s.rooms.length} room${s.rooms.length === 1 ? '' : 's'}`} · {s.area} sq ft</span>
              </span>
              <span className="shrink-0 text-base font-bold text-gray-900 tabular-nums">{money(s.total)}</span>
              <FiChevronDown className={`shrink-0 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {isOpen && (
              <div className="space-y-2.5 border-t border-gray-100 bg-gray-50/70 p-3">
                {s.rooms.map((r, i) => <RoomCard key={r._id || i} room={r} extraFinishes={extraFinishes} />)}
                {(onEditSizes || onEditFinish) && (
                  <div className="flex flex-wrap justify-center gap-2">
                    {onEditSizes && <button type="button" onClick={() => onEditSizes(s.title.toLowerCase())} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 active:bg-gray-50"><FiEdit2 className="h-3.5 w-3.5" /> {exterior ? 'Edit paint, sizes & coats' : 'Edit sizes'}</button>}
                    {onEditFinish && !exterior && <button type="button" onClick={onEditFinish} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 active:bg-gray-50"><FiEdit2 className="h-3.5 w-3.5" /> Edit finish &amp; colour</button>}
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};

export default ReviewSections;

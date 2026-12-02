import React, { useState } from 'react';
import { FiHome, FiSun, FiChevronDown } from 'react-icons/fi';
import BrandNotes from '../../../../components/painting/BrandNotes';
import { money, sqft, Row, paintSections, roomCostLines } from './quoteParts';

/**
 * The customer's quotation split into an Interior and an Exterior card. A card shows its area and amount;
 * tapped, it opens everything behind that amount: the paint, then each room (or the exterior) with what
 * it costs and what is done on every wall. Amounts are the ones the server priced (room.cost).
 */

const coats = (n) => `${n} coat${n === 1 ? '' : 's'}`;
const OPENINGS = [['doors', 'door'], ['windows', 'window'], ['cupboards', 'cupboard']];

/** One wall (or the ceiling): its size and the work on it. */
const Surface = ({ name, item, size }) => {
  const painted = item.paintingRequired !== false;
  const work = painted ? [
    item.puttyCoats ? `Putty ${coats(item.puttyCoats)}` : '',
    item.primerCoats ? `Primer ${coats(item.primerCoats)}` : '',
    `Paint ${coats(Number(item.paintCoats) || 2)}`
  ].filter(Boolean).join(' · ') : 'Not painted';
  const openings = OPENINGS.map(([key, label]) => {
    const n = item.deductions?.[key]?.length || 0;
    return n ? `${n} ${label}${n === 1 ? '' : 's'}` : '';
  }).filter(Boolean).join(', ');
  return (
    <li className={`py-2 ${painted ? '' : 'opacity-60'}`}>
      <div className="flex justify-between gap-3">
        <span className="text-xs font-semibold text-dark-text">{name}</span>
        <span className="text-[11px] text-gray-500 shrink-0">{size}</span>
      </div>
      <p className="text-[11px] text-gray-500">{work}</p>
      {item.colorName && (
        <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-gray-600">
          <span className="w-3.5 h-3.5 rounded-sm border border-black/10 shrink-0" style={item.colorImage ? { backgroundImage: `url(${item.colorImage})`, backgroundSize: 'cover' } : { background: item.colorHex || '#e5e7eb' }} />
          <span className="truncate">{item.colorName}{item.colorCode ? ` (${item.colorCode})` : ''}</span>
        </p>
      )}
      {openings && <p className="text-[11px] text-gray-400">Left out of the area: {openings}</p>}
    </li>
  );
};

const RoomBlock = ({ room }) => {
  const walls = (room.walls || []).filter((w) => Number(w.netArea) > 0 || (Number(w.width) > 0 && Number(w.height) > 0));
  const ceiling = room.ceiling?.included && Number(room.ceiling.length) > 0 && Number(room.ceiling.width) > 0 ? room.ceiling : null;
  const lines = roomCostLines(room);
  return (
    <div className="bg-white rounded-md border border-border-color overflow-hidden">
      <div className="px-3 py-2 flex items-start justify-between gap-3 border-b border-border-color">
        <div className="min-w-0">
          <p className="text-xs font-bold text-dark-text truncate">{room.name}</p>
          <p className="text-[11px] text-gray-500">{sqft(room.pricing?.area || room.sqft)}</p>
        </div>
        {room.cost?.total > 0 && <span className="text-xs font-bold text-dark-text shrink-0">{money(room.cost.total)}</span>}
      </div>

      {(walls.length > 0 || ceiling) && (
        <ul className="px-3 divide-y divide-border-color">
          {walls.map((w, i) => (
            <Surface key={i} name={w.name || `Wall ${i + 1}`} item={w}
              size={Number(w.width) > 0 ? `${w.width} × ${w.height} ft · ${sqft(w.paintingRequired === false ? 0 : w.netArea)}` : sqft(w.netArea)} />
          ))}
          {ceiling && <Surface name="Ceiling" item={ceiling} size={`${ceiling.length} × ${ceiling.width} ft`} />}
        </ul>
      )}

      {lines.length > 0 && (
        <div className="border-t border-border-color bg-card-bg px-3 py-2 space-y-1">
          {lines.map(([label, value]) => <Row key={label} label={label} value={money(value)} />)}
        </div>
      )}
    </div>
  );
};

const SectionCard = ({ icon, section, open, onToggle }) => {
  const { title, rooms, area, total } = section;
  // the paint of this section, one entry per brand + tier
  const paints = [...new Map(rooms.filter((r) => r.pricing?.brandName).map((r) => [`${r.pricing.brandName}|${r.pricing.tierName}`, r.pricing])).values()];
  const isExterior = title === 'Exterior';
  return (
    <div className={`rounded-md border bg-white overflow-hidden transition-colors ${open ? 'border-brand' : 'border-border-color'}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full flex items-center gap-3 px-3 py-3 text-left active:bg-card-bg">
        <span className="w-9 h-9 rounded-md bg-brand/10 text-brand flex items-center justify-center shrink-0">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs md:text-sm font-bold text-dark-text">{title}</span>
          <span className="block text-[11px] text-gray-500">{isExterior ? '' : `${rooms.length} room${rooms.length === 1 ? '' : 's'} · `}{sqft(area)}</span>
        </span>
        <span className="text-right shrink-0">
          {total > 0 && <span className="block text-xs md:text-sm font-bold text-dark-text">{money(total)}</span>}
          <span className="block text-[10px] font-bold text-brand">{open ? 'Hide details' : 'View details'}</span>
        </span>
        <FiChevronDown className={`text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="border-t border-border-color bg-card-bg p-3 space-y-3">
          {paints.length > 0 && (
            <div className="bg-white rounded-md border border-border-color px-3 py-2 space-y-1">
              <p className="text-xs font-bold text-dark-text">Paint used</p>
              {paints.map((p) => <Row key={`${p.brandName}${p.tierName}`} label={isExterior ? p.brandName : `${p.brandName} ${p.tierName}`} value={`₹${p.ratePerSqft}/sq ft`} />)}
            </div>
          )}
          <BrandNotes rooms={rooms} />
          {rooms.map((r, i) => <RoomBlock key={r._id || i} room={r} />)}
        </div>
      )}
    </div>
  );
};

const PaintingSections = ({ rooms }) => {
  const [open, setOpen] = useState(null);
  const sections = paintSections(rooms);
  if (!sections.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs font-bold text-dark-text">Work details</p>
      {sections.map((s) => (
        <SectionCard key={s.title} section={s} open={open === s.title} onToggle={() => setOpen((o) => (o === s.title ? null : s.title))}
          icon={s.title === 'Exterior' ? <FiSun className="w-4 h-4" /> : <FiHome className="w-4 h-4" />} />
      ))}
    </div>
  );
};

export default PaintingSections;

import React from 'react';
import { money, sqft, Row, AreaSummary } from './quoteParts';

const count = (list) => (Array.isArray(list) ? list.length : 0);

const STATUS_LABEL = {
  SUBMITTED_TO_ADMIN: ['Sent for approval', 'bg-amber-50 text-amber-700 border-amber-200'],
  UNDER_REVIEW: ['Being checked by our team', 'bg-amber-50 text-amber-700 border-amber-200'],
  ADMIN_APPROVED: ['Approved', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
  CUSTOMER_ACCEPTED: ['Accepted', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
  CONVERTED_TO_ORDER: ['Confirmed', 'bg-emerald-50 text-emerald-700 border-emerald-200']
};

// The customer's copy of the quotation once they have accepted it: which paint, which rooms, the
// add-ons they chose, the bill and the area it was worked out from. Read-only.
const QuotationDetails = ({ consultation }) => {
  const quotation = consultation?.quotationId;
  if (!quotation || typeof quotation !== 'object') return null;

  const vendor = consultation?.vendorId || {};
  const summary = quotation.summary || {};
  const breakdown = quotation.categoryBreakdown || null;
  const addOns = quotation.addOns || [];
  const addOnTotal = addOns.reduce((s, a) => s + (Number(a.cost) || 0), 0);
  // The property template pre-fills every room (Bedroom 1, Kitchen, Bathroom ...) on the painter's form;
  // only the ones he actually measured are part of this job.
  const isMeasured = (r) => Number(r.pricing?.area) > 0 || Number(r.sqft) > 0
    || (r.walls || []).some((w) => w.paintingRequired !== false && ((Number(w.netArea) > 0) || (Number(w.width) > 0 && Number(w.height) > 0)))
    || (r.ceiling?.included && Number(r.ceiling.length) > 0 && Number(r.ceiling.width) > 0);
  const rooms = (quotation.rooms || []).filter(isMeasured);
  const grandTotal = summary.grandTotal || quotation.calculation?.grandTotal || 0;
  const start = quotation.jobStartDate ? new Date(quotation.jobStartDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const [statusText, statusClass] = STATUS_LABEL[quotation.status] || ['Accepted', 'bg-emerald-50 text-emerald-700 border-emerald-200'];

  // Paint brand + tier used (one entry each, with where it is used)
  const paints = [];
  rooms.forEach((r) => {
    if (!r.pricing?.brandName) return;
    const label = `${r.pricing.brandName} ${r.pricing.tierName}`.trim();
    if (!paints.some((p) => p.label === label)) paints.push({ label, rate: r.pricing.ratePerSqft });
  });

  const lines = breakdown
    ? [['Interiors', breakdown.interiors], ['Exteriors', breakdown.exteriors], ['Waterproofing & others', breakdown.others], ['Delivery', breakdown.delivery]]
    : [['Paint & materials', summary.materialCost], ['Labour', summary.labourCost], ['Other charges', (Number(summary.additionalCharges) || 0) - addOnTotal]];

  const waterproofing = [];
  rooms.forEach((r) => (r.walls || []).forEach((w) => (w.waterproofing || []).forEach((wp) => {
    if (Number(wp.area) > 0) waterproofing.push({ room: r.name, type: String(wp.type || '').replace(/_/g, ' ').toLowerCase(), area: wp.area, cost: wp.cost });
  })));

  return (
    <section className="bg-card-bg rounded-md shadow-xs border border-border-color overflow-hidden">
      <div className="px-4 py-3 border-b border-border-color flex items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-xs md:text-sm text-dark-text">Your Painting Quotation</h3>
          <p className="text-[11px] text-gray-500">{vendor.businessName || vendor.name ? `Prepared by ${vendor.businessName || vendor.name}` : 'Prepared by your painter'}</p>
        </div>
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusClass}`}>{statusText}</span>
      </div>

      <div className="p-4 space-y-4">
        <div className="flex items-end justify-between">
          <span className="text-xs text-gray-500">Total payable (incl. GST)</span>
          <span className="text-2xl font-bold text-brand">{money(grandTotal)}</span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ['Rooms', rooms.length || '—'],
            ['Painter days', quotation.painterDays || '—'],
            ['Start date', start || '—']
          ].map(([k, v]) => (
            <div key={k} className="bg-white rounded-md border border-border-color py-2 px-1">
              <p className="text-sm font-bold text-dark-text truncate">{v}</p>
              <p className="text-[10px] text-gray-500">{k}</p>
            </div>
          ))}
        </div>

        {paints.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-dark-text">Paint</p>
            {paints.map((p) => <Row key={p.label} label={p.label} value={`₹${p.rate}/sq ft`} />)}
          </div>
        )}

        {rooms.length > 0 && (
          <div>
            <p className="text-xs font-bold text-dark-text mb-1.5">Rooms</p>
            <div className="bg-white rounded-md border border-border-color divide-y divide-border-color">
              {rooms.map((r, i) => {
                const doors = (r.walls || []).reduce((n, w) => n + count(w.deductions?.doors), 0);
                const windows = (r.walls || []).reduce((n, w) => n + count(w.deductions?.windows), 0);
                const extras = [
                  r.scope === 'EXTERIOR' ? 'Exterior' : 'Interior',
                  (r.walls || []).length ? `${r.walls.length} wall${r.walls.length === 1 ? '' : 's'}` : '',
                  r.ceiling?.included ? 'ceiling' : '',
                  doors ? `${doors} door${doors === 1 ? '' : 's'}` : '',
                  windows ? `${windows} window${windows === 1 ? '' : 's'}` : ''
                ].filter(Boolean).join(' · ');
                return (
                  <div key={i} className="flex items-start justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-dark-text truncate">{r.name || `Room ${i + 1}`}</p>
                      <p className="text-[11px] text-gray-500">{extras}</p>
                      {r.pricing?.brandName && (
                        <p className="text-[11px] text-gray-500">{sqft(r.pricing.area)} · {r.pricing.brandName} {r.pricing.tierName} · ₹{r.pricing.ratePerSqft}/sq ft</p>
                      )}
                    </div>
                    {r.pricing?.cost > 0 && <span className="text-xs font-bold text-dark-text shrink-0">{money(r.pricing.cost)}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {waterproofing.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-dark-text">Waterproofing</p>
            {waterproofing.map((w, i) => <Row key={i} label={`${w.room}: ${w.type} (${sqft(w.area)})`} value={money(w.cost)} />)}
          </div>
        )}

        {addOns.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-dark-text">Add-ons you chose</p>
            {addOns.map((a) => <Row key={a.addOnId} label={`${a.name} (₹${a.pricePerSqft}/sq ft × ${sqft(a.area)})`} value={money(a.cost)} />)}
          </div>
        )}

        <div className="space-y-1.5">
          <p className="text-xs font-bold text-dark-text">Bill</p>
          {lines.filter(([, v]) => Number(v) > 0).map(([label, v]) => <Row key={label} label={label} value={money(v)} />)}
          {addOns.map((a) => <Row key={`bill-${a.addOnId}`} label={`${a.name} (add-on)`} value={money(a.cost)} />)}
          {Number(summary.discount) > 0 && <Row label="Discount" value={`− ${money(summary.discount)}`} />}
          <Row label={`GST (${quotation.gst?.gstPercentage || 18}%) included`} value={money(summary.gst)} />
          <div className="border-t border-border-color pt-2 mt-1">
            <Row label="Total" value={money(grandTotal)} strong />
          </div>
        </div>

        <AreaSummary area={quotation.areaSummary} />

        {quotation.vendorNotes && (
          <p className="text-xs text-gray-600 bg-white border border-border-color rounded-md px-3 py-2">
            <span className="font-bold text-dark-text">Painter's note: </span>{quotation.vendorNotes}
          </p>
        )}
      </div>
    </section>
  );
};

export default QuotationDetails;

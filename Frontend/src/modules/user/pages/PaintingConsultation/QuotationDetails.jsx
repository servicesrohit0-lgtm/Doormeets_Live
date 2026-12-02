import React from 'react';
import { money, Row, AreaSummary, sectionBill, paintSections } from './quoteParts';
import PaintingSections from './PaintingSections';

const STATUS_LABEL = {
  SUBMITTED_TO_ADMIN: ['Sent for approval', 'bg-amber-50 text-amber-700 border-amber-200'],
  UNDER_REVIEW: ['Being checked by our team', 'bg-amber-50 text-amber-700 border-amber-200'],
  ADMIN_APPROVED: ['Approved', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
  CUSTOMER_ACCEPTED: ['Accepted', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
  CONVERTED_TO_ORDER: ['Confirmed', 'bg-emerald-50 text-emerald-700 border-emerald-200']
};

// The customer's copy of the quotation once they have accepted it: the Interior / Exterior details, the
// bill and the area it was worked out from. Read-only.
const QuotationDetails = ({ consultation }) => {
  const quotation = consultation?.quotationId;
  if (!quotation || typeof quotation !== 'object') return null;

  const vendor = consultation?.vendorId || {};
  const summary = quotation.summary || {};
  const breakdown = quotation.categoryBreakdown || null;
  const addOns = quotation.addOns || [];
  const addOnTotal = addOns.reduce((s, a) => s + (Number(a.cost) || 0), 0);
  const grandTotal = summary.grandTotal || quotation.calculation?.grandTotal || 0;
  const start = quotation.jobStartDate ? new Date(quotation.jobStartDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const [statusText, statusClass] = STATUS_LABEL[quotation.status] || ['Accepted', 'bg-emerald-50 text-emerald-700 border-emerald-200'];

  const bySection = sectionBill(quotation, { grandTotal, discount: summary.discount, addOns });
  const oldLines = breakdown
    ? [['Interiors', breakdown.interiors], ['Exteriors', breakdown.exteriors], ['Waterproofing & others', breakdown.others], ['Delivery', breakdown.delivery]]
    : [['Paint & materials', summary.materialCost], ['Labour', summary.labourCost], ['Other charges', (Number(summary.additionalCharges) || 0) - addOnTotal]];
  const lines = bySection || [...oldLines, ...addOns.map((a) => [`${a.name} (add-on)`, a.cost])];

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
            ['Rooms', paintSections(quotation.rooms).find((s) => s.title === 'Interior')?.rooms.length || '—'], // the exterior is not a room
            ['Painter days', quotation.painterDays || '—'],
            ['Start date', start || '—']
          ].map(([k, v]) => (
            <div key={k} className="bg-white rounded-md border border-border-color py-2 px-1">
              <p className="text-sm font-bold text-dark-text truncate">{v}</p>
              <p className="text-[10px] text-gray-500">{k}</p>
            </div>
          ))}
        </div>

        <PaintingSections rooms={quotation.rooms} />

        <div className="space-y-1.5">
          <p className="text-xs font-bold text-dark-text">Bill</p>
          {lines.filter(([, v]) => Number(v) > 0).map(([label, v]) => <Row key={label} label={label} value={money(v)} />)}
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

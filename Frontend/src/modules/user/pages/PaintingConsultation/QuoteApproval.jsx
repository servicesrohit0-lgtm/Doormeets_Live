import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import { quoteAction } from '../../services/paintingConsultationService';

const money = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

const Row = ({ label, value, strong }) => (
  <div className={`flex justify-between gap-3 text-xs ${strong ? 'font-bold text-dark-text' : 'text-gray-500'}`}>
    <span>{label}</span>
    <span className={strong ? '' : 'font-semibold text-dark-text'}>{value}</span>
  </div>
);

const QuoteApproval = ({ consultation, onActionComplete }) => {
  const [processing, setProcessing] = useState(false);

  const quotation = consultation?.quotationId || {};
  const vendor = consultation?.vendorId || {};
  const summary = quotation.summary || {};
  const breakdown = quotation.categoryBreakdown || null;
  const pricedRooms = (quotation.rooms || []).filter((r) => r.pricing?.brandName);
  const brand = pricedRooms[0]?.pricing?.brandName || '';
  const grandTotal = summary.grandTotal || quotation.calculation?.grandTotal || 0;
  const days = quotation.painterDays || 0;
  const start = quotation.jobStartDate ? new Date(quotation.jobStartDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

  // Simple quote: Interiors / Exteriors / Others / Delivery. Older quotes: material / labour / extra charges.
  const lines = breakdown
    ? [['Interiors', breakdown.interiors], ['Exteriors', breakdown.exteriors], ['Waterproofing & others', breakdown.others], ['Delivery', breakdown.delivery]]
    : [['Paint & materials', summary.materialCost], ['Labour', summary.labourCost], ['Other charges', summary.additionalCharges]];

  const handleAction = async (action) => {
    try {
      setProcessing(true);
      await quoteAction(consultation._id, action);
      toast.success(action === 'ACCEPT' ? 'Quotation accepted' : 'Quotation declined');
      if (onActionComplete) onActionComplete();
    } catch (err) {
      console.error(err);
      toast.error('Action failed. Try again.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <section className="bg-card-bg rounded-md shadow-xs border border-border-color overflow-hidden">
      <div className="px-4 py-3 border-b border-border-color flex items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-xs md:text-sm text-dark-text">Painting Quotation</h3>
          <p className="text-[11px] text-gray-500">{vendor.businessName || vendor.name ? `Prepared by ${vendor.businessName || vendor.name}` : 'Prepared by your painter'}</p>
        </div>
        <span className="text-[10px] font-bold text-brand bg-brand/10 px-2 py-0.5 rounded-full">Needs your approval</span>
      </div>

      <div className="p-4 space-y-4">
        <div className="flex items-end justify-between">
          <span className="text-xs text-gray-500">Total payable (incl. GST)</span>
          <span className="text-2xl font-bold text-brand">{money(grandTotal)}</span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ['Rooms', pricedRooms.length || (quotation.rooms || []).length || '—'],
            ['Painter days', days || '—'],
            ['Brand', brand || '—']
          ].map(([k, v]) => (
            <div key={k} className="bg-white rounded-md border border-border-color py-2 px-1">
              <p className="text-sm font-bold text-dark-text truncate">{v}</p>
              <p className="text-[10px] text-gray-500">{k}</p>
            </div>
          ))}
        </div>
        {start && <Row label="Work starts on" value={start} />}

        {pricedRooms.length > 0 && (
          <div>
            <p className="text-xs font-bold text-dark-text mb-1.5">Room-wise price</p>
            <div className="bg-white rounded-md border border-border-color divide-y divide-border-color">
              {pricedRooms.map((r, i) => (
                <div key={i} className="flex items-start justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-dark-text truncate">{r.name}</p>
                    <p className="text-[11px] text-gray-500">{r.pricing.area} sq ft · {r.pricing.tierName} · ₹{r.pricing.ratePerSqft}/sq ft</p>
                  </div>
                  <span className="text-xs font-bold text-dark-text shrink-0">{money(r.pricing.cost)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <p className="text-xs font-bold text-dark-text">Price details</p>
          {lines.filter(([, v]) => Number(v) > 0).map(([label, v]) => <Row key={label} label={label} value={money(v)} />)}
          <Row label={`GST (${quotation.gst?.gstPercentage || 18}%)`} value={money(summary.gst)} />
          <div className="border-t border-border-color pt-2 mt-1">
            <Row label="Total" value={money(grandTotal)} strong />
          </div>
        </div>

        {quotation.vendorNotes && (
          <p className="text-xs text-gray-600 bg-white border border-border-color rounded-md px-3 py-2">
            <span className="font-bold text-dark-text">Painter's note: </span>{quotation.vendorNotes}
          </p>
        )}

        <div className="space-y-2 pt-1">
          <button
            onClick={() => handleAction('ACCEPT')}
            disabled={processing}
            className="w-full py-2.5 bg-brand text-white rounded-md font-bold text-xs shadow-xs active:scale-95 transition-all hover:bg-brand-light disabled:opacity-60"
          >
            {processing ? 'Please wait…' : 'Accept Quotation'}
          </button>
          <button
            onClick={() => handleAction('DECLINE')}
            disabled={processing}
            className="w-full py-2.5 border border-border-color text-gray-600 rounded-md font-bold text-xs hover:bg-white transition-all disabled:opacity-60"
          >
            Decline
          </button>
        </div>
      </div>
    </section>
  );
};

export default QuoteApproval;

import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { quoteAction, previewQuote } from '../../services/paintingConsultationService';
import { money, sqft, Row, AreaSummary } from './quoteParts';

const QuoteApproval = ({ consultation, onActionComplete }) => {
  const [processing, setProcessing] = useState(false);
  const [picked, setPicked] = useState([]);
  const [preview, setPreview] = useState(null);
  // when the customer wants the work to start (admin plans the visits from it)
  const todayStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0];
  const [startDate, setStartDate] = useState('');
  const [note, setNote] = useState('');

  const quotation = consultation?.quotationId || {};
  const vendor = consultation?.vendorId || {};
  // A quote the painter just sent: the customer chooses add-ons here and confirms the final bill.
  // (An older quote admin already approved has no add-on step and keeps the plain accept screen.)
  const chooseAddOns = quotation.status === 'SENT_TO_CUSTOMER';

  useEffect(() => {
    if (!chooseAddOns || !consultation?._id) return undefined;
    let cancelled = false;
    previewQuote(consultation._id, picked)
      .then((res) => { if (!cancelled) setPreview(res.data); })
      .catch(() => { if (!cancelled) toast.error('Could not update the bill. Try again.'); });
    return () => { cancelled = true; };
  }, [chooseAddOns, consultation?._id, picked]);

  const summary = (chooseAddOns && preview?.summary) || quotation.summary || {};
  const gst = (chooseAddOns && preview?.gst) || quotation.gst || {};
  const selected = chooseAddOns ? (preview?.selected || []) : [];
  const addOnTotal = selected.reduce((s, a) => s + (Number(a.cost) || 0), 0);
  const area = (chooseAddOns && preview?.areaSummary) || quotation.areaSummary || null;
  const breakdown = quotation.categoryBreakdown || null;
  const pricedRooms = (quotation.rooms || []).filter((r) => r.pricing?.brandName);
  const brand = pricedRooms[0]?.pricing?.brandName || '';
  const grandTotal = summary.grandTotal || quotation.calculation?.grandTotal || 0;
  const days = quotation.painterDays || 0;
  const start = quotation.jobStartDate ? new Date(quotation.jobStartDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

  // Simple quote: Interiors / Exteriors / Others / Delivery. Older quotes: material / labour / extra charges.
  const lines = breakdown
    ? [['Interiors', breakdown.interiors], ['Exteriors', breakdown.exteriors], ['Putty, colours, doors/windows & others', breakdown.others], ['Delivery', breakdown.delivery]]
    : [['Paint & materials', summary.materialCost], ['Labour', summary.labourCost], ['Other charges', (Number(summary.additionalCharges) || 0) - addOnTotal]];

  const toggle = (id) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const handleAction = async (action) => {
    if (action === 'ACCEPT' && !startDate) {
      toast.error('Choose when you want the painting work to start');
      return;
    }
    try {
      setProcessing(true);
      await quoteAction(consultation._id, action, action === 'ACCEPT'
        ? { ...(chooseAddOns ? { addOnIds: picked } : {}), expectedStartDate: startDate, note: note.trim() }
        : {});
      toast.success(
        action === 'ACCEPT'
          ? (Number(consultation.advancePercent) > 0 ? 'Confirmed! Pay the advance to book your painting.' : (chooseAddOns ? 'Final bill confirmed and sent for approval' : 'Quotation accepted'))
          : 'Quotation declined'
      );
      if (onActionComplete) onActionComplete();
    } catch (err) {
      console.error(err);
      toast.error(err?.response?.data?.message || 'Action failed. Try again.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <section className="bg-card-bg rounded-md shadow-xs border border-border-color overflow-hidden">
      <div className="px-4 py-3 border-b border-border-color flex items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-xs md:text-sm text-dark-text">{chooseAddOns ? 'Your Painting Bill' : 'Painting Quotation'}</h3>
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

        {chooseAddOns && (
          <div>
            <p className="text-xs font-bold text-dark-text mb-1.5">Add to your painting</p>
            {!preview ? (
              <p className="text-[11px] text-gray-500">Loading options…</p>
            ) : preview.addOns.length === 0 ? (
              <p className="text-[11px] text-gray-500">No extras available. Your bill is below.</p>
            ) : (
              <div className="bg-white rounded-md border border-border-color divide-y divide-border-color">
                {preview.addOns.map((a) => (
                  <label key={a._id} className="flex items-start gap-3 px-3 py-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={picked.includes(a._id)}
                      onChange={() => toggle(a._id)}
                      className="mt-0.5 w-4 h-4 accent-[#B33A35]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-dark-text">{a.name}</p>
                      <p className="text-[11px] text-gray-500">
                        ₹{a.pricePerSqft}/sq ft × {sqft(preview.area)}
                        {a.description ? ` · ${a.description}` : ''}
                      </p>
                    </div>
                    <span className="text-xs font-bold text-dark-text shrink-0">+ {money(a.cost)}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        {pricedRooms.length > 0 && (
          <div>
            <p className="text-xs font-bold text-dark-text mb-1.5">Room-wise price</p>
            <div className="bg-white rounded-md border border-border-color divide-y divide-border-color">
              {pricedRooms.map((r, i) => (
                <div key={i} className="flex items-start justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-dark-text truncate">{r.name}</p>
                    <p className="text-[11px] text-gray-500">{r.pricing.area} sq ft · {r.pricing.tierName} · ₹{r.pricing.ratePerSqft}/sq ft</p>
                    {(() => {
                      const finishes = [...(r.walls || []).map((w) => ({ n: w.name, ...w })), ...(r.ceiling?.included ? [{ n: 'Ceiling', ...r.ceiling }] : [])]
                        .filter((w) => w.paintingRequired !== false && ((w.netArea || w.area) > 0) && (w.colorName || w.puttyCoats));
                      if (!finishes.length) return null;
                      return (
                        <ul className="mt-1.5 space-y-1">
                          {finishes.map((w, i) => (
                            <li key={i} className="flex items-center gap-1.5 text-[11px] text-gray-600">
                              <span className="w-3.5 h-3.5 rounded-sm border border-black/10 shrink-0" style={w.colorImage ? { backgroundImage: `url(${w.colorImage})`, backgroundSize: 'cover' } : { background: w.colorHex || '#e5e7eb' }} />
                              <span className="truncate">{w.n}: {[w.colorName, w.puttyCoats ? `putty ${w.puttyCoats === 1 ? 'single' : 'double'} hath` : ''].filter(Boolean).join(' · ')}</span>
                            </li>
                          ))}
                        </ul>
                      );
                    })()}
                  </div>
                  <span className="text-xs font-bold text-dark-text shrink-0">{money(r.pricing.cost)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <p className="text-xs font-bold text-dark-text">{chooseAddOns ? 'Final bill' : 'Price details'}</p>
          {lines.filter(([, v]) => Number(v) > 0).map(([label, v]) => <Row key={label} label={label} value={money(v)} />)}
          {selected.map((a) => <Row key={a.addOnId} label={`${a.name} (add-on)`} value={money(a.cost)} />)}
          {Number(summary.discount) > 0 && <Row label="Discount" value={`− ${money(summary.discount)}`} />}
          <Row label={`GST (${gst.gstPercentage || 18}%) included`} value={money(summary.gst)} />
          <div className="border-t border-border-color pt-2 mt-1">
            <Row label="Total" value={money(grandTotal)} strong />
          </div>
        </div>

        <AreaSummary area={area} />

        {quotation.vendorNotes && (
          <p className="text-xs text-gray-600 bg-white border border-border-color rounded-md px-3 py-2">
            <span className="font-bold text-dark-text">Painter's note: </span>{quotation.vendorNotes}
          </p>
        )}

        {Number(consultation.advancePercent) > 0 && (
          <div className="rounded-md border border-brand/30 bg-brand/5 px-3 py-2.5 space-y-1">
            <Row label={`Advance to pay after you confirm (${consultation.advancePercent}%)`} value={money(Math.round((grandTotal * consultation.advancePercent) / 100))} strong />
            <Row label="Balance after the work is done" value={money(grandTotal - Math.round((grandTotal * consultation.advancePercent) / 100))} />
          </div>
        )}

        <div className="bg-white rounded-md border border-border-color p-3 space-y-2">
          <p className="text-xs font-bold text-dark-text">When should the work start? <span className="text-red-500">*</span></p>
          <input
            type="date"
            min={todayStr}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full border border-border-color rounded-md px-3 py-2 text-xs font-semibold text-dark-text bg-white focus:outline-none focus:border-brand"
          />
          <textarea
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Anything we should know? (optional — e.g. work only after 10 AM)"
            className="w-full border border-border-color rounded-md px-3 py-2 text-xs text-dark-text bg-white focus:outline-none focus:border-brand resize-none"
          />
          <p className="text-[10px] text-gray-500">We confirm the exact painting days after {Number(consultation.advancePercent) > 0 ? 'you pay the advance' : 'reviewing your order'}.</p>
        </div>

        <div className="space-y-2 pt-1">
          <button
            onClick={() => handleAction('ACCEPT')}
            disabled={processing || (chooseAddOns && !preview)}
            className="w-full py-2.5 bg-brand text-white rounded-md font-bold text-xs shadow-xs active:scale-95 transition-all hover:bg-brand-light disabled:opacity-60"
          >
            {processing ? 'Please wait…' : (chooseAddOns ? 'Confirm Final Bill' : 'Accept Quotation')}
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

import React from 'react';

/**
 * The money split of one painting job (server: utils/paintingPayoutSplit.js): the labour split, then
 * line by line what the vendor and the admin end up with. Shown in the settlement of a job.
 */

const inr =(n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
// jobs settled before a rate was recorded have no %
const pct = (v) => (v === null || v === undefined ? '' : ` (${v}%)`);

export const SRow = ({ label, hint, value, strong, tone }) => (
  <div className={`flex items-start justify-between gap-4 py-2 ${strong ? 'font-bold text-gray-900' : 'text-gray-600'}`}>
    <span className="min-w-0 text-sm">{label}{hint && <span className="block text-[11px] font-normal text-gray-400">{hint}</span>}</span>
    <span className={`tabular-nums whitespace-nowrap text-sm ${tone === 'green' ? 'text-emerald-700 font-bold' : tone === 'red' ? 'text-red-600 font-semibold' : strong ? '' : 'font-semibold text-gray-900'}`}>{value}</span>
  </div>
);

export const SBlock = ({ title, children, accent }) => (
  <div className={`rounded-lg border ${accent || 'border-gray-200'} bg-white`}>
    <p className="px-4 pt-3 text-[10px] font-bold uppercase tracking-wider text-gray-400">{title}</p>
    <div className="px-4 pb-2 divide-y divide-gray-100">{children}</div>
  </div>
);

const PaintingSplit = ({ split }) => {
  if (!split) return null;
  const { total, platform: p, vendor: v, taxes, material, vendorReceives } = split;
  const labourInBill = r2(v.share + p.labourShare);
  return (
    <div className="space-y-3">
      <SBlock title={`Labour cost ${inr(v.labour)}`}>
        <SRow label={`Vendor's part (${v.labourPercent}%)`} value={inr(v.share)} />
        <SRow label={`Admin's part (${p.labourPercent}%)`} value={inr(p.labourShare)} />
        {v.labour > labourInBill && <SRow label="Labour above the job total (not counted)" value={inr(r2(v.labour - labourInBill))} tone="red" />}
      </SBlock>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <SBlock title="Vendor" accent="border-emerald-200">
          <SRow label="Vendor share" hint={`${v.labourPercent}% of the labour · ${v.percent}% of the bill`} value={inr(v.share)} strong />
          <SRow label={`SGST${pct(v.sgstPercent)}`} value={`− ${inr(v.sgst)}`} />
          <SRow label={`CGST${pct(v.cgstPercent)}`} value={`− ${inr(v.cgst)}`} />
          <SRow label={`Platform commission${pct(v.platformCommissionPercent)}`} value={`− ${inr(v.platformCommission)}`} />
          <SRow label={`Level commission${v.level ? ` ${v.level}` : ''}${pct(v.levelCommissionPercent)}`} value={`− ${inr(v.levelCommission)}`} />
          <SRow label={`TDS${pct(v.tdsPercent)}`} value={`− ${inr(v.tds)}`} />
          <SRow label="Vendor earning" value={inr(v.netPayout)} strong tone="green" />
          <SRow label="Material money for the shop" hint="not a profit, no tax" value={`+ ${inr(material)}`} />
          <SRow label="Vendor receives" hint="earning + material money" value={inr(vendorReceives)} strong />
        </SBlock>
        <SBlock title="Admin (platform)" accent="border-blue-200">
          <SRow label="Admin's part of the labour" value={inr(p.labourShare)} />
          <SRow label="Other charges" hint="door & window paint, seepage, crack seal, add-ons, delivery, less any discount" value={inr(p.otherShare)} />
          <SRow label="Admin share" hint={`${p.percent}% of the bill`} value={inr(p.share)} strong />
          <SRow label={`GST${pct(p.gstPercent)}`} hint="included in the admin share" value={`− ${inr(p.gst)}`} />
          <SRow label="Commissions from the vendor" hint="platform + level, no GST on them" value={`+ ${inr(p.commission)}`} />
          <SRow label="Admin net profit" value={inr(p.netProfit)} strong tone="green" />
        </SBlock>
      </div>

      {taxes && (
        <SBlock title="Where the job total goes">
          <SRow label="Vendor earning" value={inr(v.netPayout)} />
          <SRow label="Material (paid to the shop through the vendor)" hint="no tax" value={inr(material)} />
          <SRow label="Admin net profit" value={inr(p.netProfit)} />
          <SRow label="Taxes to the government" hint={`GST ${inr(taxes.platformGst)} + SGST ${inr(taxes.vendorSgst)} + CGST ${inr(taxes.vendorCgst)} + TDS ${inr(taxes.tds)}`} value={inr(taxes.total)} />
          <SRow label="Job total" value={inr(total)} strong />
        </SBlock>
      )}
    </div>
  );
};

export default PaintingSplit;

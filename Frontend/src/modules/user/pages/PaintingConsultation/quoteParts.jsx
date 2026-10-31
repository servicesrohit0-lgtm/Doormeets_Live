import React from 'react';

// Small pieces shared by the quotation screens (the one the customer approves and the read-only copy
// shown on their booking afterwards).

export const money = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
export const sqft = (n) => `${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN')} sq ft`;

export const Row = ({ label, value, strong }) => (
  <div className={`flex justify-between gap-3 text-xs ${strong ? 'font-bold text-dark-text' : 'text-gray-500'}`}>
    <span>{label}</span>
    <span className={strong ? '' : 'font-semibold text-dark-text'}>{value}</span>
  </div>
);

// "Total size, minus the doors and windows, = the size you pay for" — the last thing on the bill.
export const AreaSummary = ({ area }) => {
  if (!area) return null;
  const minus = [
    ['Doors', area.doors],
    ['Windows', area.windows],
    ['Cupboards', area.cupboards]
  ].filter(([, v]) => v && (v.count > 0 || v.area > 0));

  return (
    <div className="bg-white rounded-md border border-border-color px-3 py-2.5 space-y-1.5">
      <p className="text-xs font-bold text-dark-text">Area on this bill</p>
      <Row label={area.ceilingArea > 0 ? `Total area (walls ${sqft(area.wallArea)} + ceiling ${sqft(area.ceilingArea)})` : 'Total area'} value={sqft(area.totalArea)} />
      {minus.map(([label, v]) => (
        <Row key={label} label={`Minus ${v.count} ${label.toLowerCase()}`} value={`− ${sqft(v.area)}`} />
      ))}
      <div className="border-t border-border-color pt-1.5">
        <Row label="Area you pay for" value={sqft(area.netArea)} strong />
      </div>
    </div>
  );
};

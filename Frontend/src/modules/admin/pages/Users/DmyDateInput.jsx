import React from 'react';

/**
 * A date field that always shows DD/MM/YYYY. The browser's own <input type="date"> shows the date in the
 * browser's language (a US setting shows 4 Nov as 11/04/2026), so the real input is kept invisible on top
 * and the date is drawn here. value / onChange stay 'YYYY-MM-DD', same as the native input.
 */
const toDmy = (key) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};

const DmyDateInput = ({ value, onChange, className = '', title, ...rest }) => (
  <div className="relative">
    <div className={`${className} flex items-center whitespace-nowrap select-none`} title={title}>
      {toDmy(value) || <span className="text-gray-400">DD/MM/YYYY</span>}
    </div>
    <input
      type="date"
      value={value || ''}
      onChange={onChange}
      title={title}
      onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* older browsers: the native click still works */ } }}
      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      {...rest}
    />
  </div>
);

export default DmyDateInput;

const calculateGST = (amount, percent) => {
  const gst = (amount * percent) / 100;

  return {
    baseAmount: parseFloat(amount.toFixed(2)),
    gstPercent: percent,
    cgst: parseFloat((gst / 2).toFixed(2)),
    sgst: parseFloat((gst / 2).toFixed(2)),
    igst: 0, // default to 0 for regional/domestic distribution
    totalGST: parseFloat(gst.toFixed(2)),
    totalAmount: parseFloat((amount + gst).toFixed(2))
  };
};

/**
 * Break an amount that already includes GST into its taxable value and GST.
 * For example, Rs.200 inclusive of 18% GST becomes Rs.169.50 + Rs.30.50 GST.
 */
const calculateInclusiveGST = (totalAmount, percent) => {
  const total = Math.max(0, Number(totalAmount) || 0);
  const gstPercent = Math.max(0, Number(percent) || 0);
  const divisor = 100 + gstPercent;
  const baseAmount = divisor === 0 ? total : (total * 100) / divisor;
  const roundedTotalAmount = parseFloat(total.toFixed(2));
  // Display equal domestic tax heads. Any one-paisa rounding difference is absorbed by the
  // taxable base, so CGST/SGST stay equal and the final amount still reconciles exactly.
  const cgst = parseFloat(((roundedTotalAmount - baseAmount) / 2).toFixed(2));
  const sgst = cgst;
  const totalGST = parseFloat((cgst + sgst).toFixed(2));
  const roundedBaseAmount = parseFloat((roundedTotalAmount - totalGST).toFixed(2));

  return {
    baseAmount: roundedBaseAmount,
    gstPercent,
    cgst,
    sgst,
    igst: 0,
    totalGST,
    totalAmount: roundedTotalAmount
  };
};

/**
 * Extract separately reported CGST and SGST from a tax-inclusive amount. The individual heads
 * are apportioned from the rounded total tax so they always reconcile to the gross amount.
 */
const calculateInclusiveTaxSplit = (totalAmount, { cgstPct = 0, sgstPct = 0 } = {}) => {
  const cgstRate = Math.max(0, Number(cgstPct) || 0);
  const sgstRate = Math.max(0, Number(sgstPct) || 0);
  const totalRate = cgstRate + sgstRate;
  const gst = calculateInclusiveGST(totalAmount, totalRate);
  const cgst = totalRate === 0 ? 0 : parseFloat((gst.totalGST * (cgstRate / totalRate)).toFixed(2));
  const sgst = parseFloat((gst.totalGST - cgst).toFixed(2));

  return {
    taxableAmount: gst.baseAmount,
    totalTax: gst.totalGST,
    cgst,
    sgst,
    totalAmount: gst.totalAmount
  };
};

module.exports = {
  calculateGST,
  calculateInclusiveGST,
  calculateInclusiveTaxSplit
};

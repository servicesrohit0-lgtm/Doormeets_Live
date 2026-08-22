import html2pdf from 'html2pdf.js';

/**
 * Two-document tax invoice, laid out to match the Urban Company format.
 *
 * Page 1 — PLATFORM invoice. The company bills the customer for the convenience and platform fee
 *          (SAC 999799, 18% GST). Supplier is the company's own registered state.
 * Page 2 — PARTNER invoice. The service partner bills the customer for the work itself
 *          (SAC 998539, 5% GST), issued by the platform on the partner's behalf under the
 *          Electronic Commerce Operator provision, Section 9(5) of the CGST Act.
 *
 * The two pages are NOT the same invoice styled twice: they have different suppliers, different
 * SAC codes, different tax rates, and therefore can land on different sides of the inter-state
 * test. Page 1 commonly shows IGST (company registered in one state, customer in another) while
 * page 2 shows CGST+SGST (partner works in the customer's own state) — exactly what the Urban
 * reference does.
 */

// Official GST state codes. The invoice prints "<State> <code>", so an unmapped state would
// silently print 00 and make the inter-state test wrong — hence the full list, not a short one.
const STATE_CODES = {
  'jammu and kashmir': '01', 'himachal pradesh': '02', 'punjab': '03', 'chandigarh': '04',
  'uttarakhand': '05', 'haryana': '06', 'delhi': '07', 'rajasthan': '08', 'uttar pradesh': '09',
  'bihar': '10', 'sikkim': '11', 'arunachal pradesh': '12', 'nagaland': '13', 'manipur': '14',
  'mizoram': '15', 'tripura': '16', 'meghalaya': '17', 'assam': '18', 'west bengal': '19',
  'jharkhand': '20', 'odisha': '21', 'orissa': '21', 'chhattisgarh': '22', 'madhya pradesh': '23',
  'gujarat': '24', 'daman and diu': '25', 'dadra and nagar haveli': '26',
  'dadra and nagar haveli and daman and diu': '26', 'maharashtra': '27', 'karnataka': '29',
  'goa': '30', 'lakshadweep': '31', 'kerala': '32', 'tamil nadu': '33', 'puducherry': '34',
  'pondicherry': '34', 'andaman and nicobar islands': '35', 'telangana': '36',
  'andhra pradesh': '37', 'ladakh': '38', 'other territory': '97'
};

const getStateCode = (stateName) => {
  if (!stateName) return '';
  return STATE_CODES[String(stateName).toLowerCase().trim()] || '';
};

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

const belowThousand = (n) => {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  if (n < 100) {
    const rest = n % 10;
    return TENS[Math.floor(n / 10)] + (rest ? ` ${ONES[rest]}` : '');
  }
  const rest = n % 100;
  // "one hundred and twenty two", not "one hundred twenty two" — the reference invoice includes
  // the "and", and this string is printed verbatim under every amount.
  return `${ONES[Math.floor(n / 100)]} hundred${rest ? ` and ${belowThousand(rest)}` : ''}`;
};

const integerToWords = (n) => {
  if (n === 0) return 'zero';
  let words = '';
  const crore = Math.floor(n / 10000000);
  if (crore) { words += `${belowThousand(crore)} crore `; n %= 10000000; }
  const lakh = Math.floor(n / 100000);
  if (lakh) { words += `${belowThousand(lakh)} lakh `; n %= 100000; }
  const thousand = Math.floor(n / 1000);
  if (thousand) { words += `${belowThousand(thousand)} thousand `; n %= 1000; }
  words += belowThousand(n);
  return words.trim();
};

/**
 * "122.03" -> "one hundred and twenty two point zero three only"
 *
 * The paise are read digit by digit, so .03 is "zero three" and not "three" — reading it as a
 * number would drop the leading zero and change the stated amount.
 */
const numberToWords = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  const [intPart, decPart] = Math.abs(num).toFixed(2).split('.');

  let words = integerToWords(parseInt(intPart, 10));
  if (decPart !== '00') {
    words += ` point ${decPart.split('').map((d) => ONES[Number(d)]).join(' ')}`;
  }
  return `${words} only`;
};

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * Whole rupees print without decimals ("Rs. 144"), fractional amounts keep both places
 * ("Rs. 122.03") — the same mix the reference invoice uses. Never rounds a real amount away.
 */
const money = (value) => {
  const n = round2(value || 0);
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
};

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * Presents a taxable value and its tax as the invoice's tax lines.
 *
 * Inter-state supply is one IGST line; intra-state is CGST + SGST. When the ledger already
 * recorded the two heads separately they are used verbatim rather than halved, because each head
 * is rounded and remitted independently — re-splitting the total can move a paisa off what was
 * actually paid to each government.
 */
const makeSplit = ({ taxable, tax, cgst, sgst, isInterState }) => {
  const t = round2(taxable);
  const totalTax = round2(tax ?? (cgst || 0) + (sgst || 0));
  const base = { taxable: t, tax: totalTax, total: round2(t + totalTax), isInterState };

  if (isInterState) return { ...base, igst: totalTax, cgst: 0, sgst: 0 };
  if (cgst != null && sgst != null) return { ...base, igst: 0, cgst: round2(cgst), sgst: round2(sgst) };
  const half = round2(totalTax / 2);
  return { ...base, igst: 0, cgst: half, sgst: round2(totalTax - half) };
};

/**
 * Back-derives taxable value out of a tax-inclusive amount, so taxable + tax ties exactly to the
 * amount charged. Used when the booking predates the taxBreakdown snapshot.
 */
const splitInclusive = (inclusiveTotal, ratePercent, isInterState) => {
  const total = round2(inclusiveTotal);
  const taxable = round2(total / (1 + ratePercent / 100));
  return makeSplit({ taxable, tax: round2(total - taxable), isInterState });
};

// ── Shared markup pieces ─────────────────────────────────────────────────────────
const S = {
  page: 'padding:34px 38px;height:268mm;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;position:relative;',
  label: 'font-size:9.5px;font-weight:700;color:#111;margin-bottom:3px;',
  value: 'font-size:9.5px;color:#333;line-height:1.45;word-break:break-word;',
  rule: 'border-bottom:1px solid #dcdcdc;margin:7px 0 11px 0;',
  sectionHead: 'font-size:10px;font-weight:700;color:#111;letter-spacing:0.4px;margin-bottom:14px;',
  band: 'background:#f1f1f1;padding:9px 12px;',
  bandText: 'font-size:10.5px;font-weight:700;color:#111;',
  ledgerLabel: 'font-size:9.5px;color:#333;padding:13px 0 0 0;vertical-align:top;',
  ledgerValue: 'font-size:9.5px;color:#111;padding:13px 0 0 0;text-align:right;vertical-align:top;white-space:nowrap;',
  words: 'font-size:8px;color:#8a8a8a;line-height:1.35;text-align:right;padding-top:2px;'
};

/** One "Label / value / rule" stack from the reference layout's left and right columns. */
const field = (label, value) => `
  <div>
    <div style="${S.label}">${escapeHtml(label)}</div>
    <div style="${S.value}">${value || '&nbsp;'}</div>
    <div style="${S.rule}"></div>
  </div>`;

/** A ledger row, optionally with the amount spelled out underneath as the reference does. */
const ledgerRow = (label, amount, { words = false, prefix = 'Rs. ' } = {}) => `
  <tr>
    <td style="${S.ledgerLabel}">${escapeHtml(label)}</td>
    <td style="${S.ledgerValue}">
      ${prefix}${money(amount)}
      ${words ? `<div style="${S.words}">(${numberToWords(amount)})</div>` : ''}
    </td>
  </tr>`;

const taxRows = (split, ratePercent) => {
  if (split.isInterState) {
    return ledgerRow(`IGST @${ratePercent}%`, split.igst, { words: true });
  }
  const half = ratePercent / 2;
  return ledgerRow(`CGST @${half}%`, split.cgst, { words: true })
    + ledgerRow(`SGST @${half}%`, split.sgst, { words: true });
};

/**
 * The common body of both documents: the two detail columns, the items band, the ledger and the
 * total band. Only the header, the supplier and the footnotes differ between the two pages.
 */
const documentBody = ({ customer, supplier, item, split, ratePercent, discount }) => `
  <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
    <tr>
      <td style="width:47%;vertical-align:top;padding-right:34px;">
        ${field('Customer Name', escapeHtml(customer.name))}
        ${field('Invoice no.', escapeHtml(customer.invoiceNumber))}
        ${field('Delivery Address', escapeHtml(customer.address))}
        ${field('Invoice Date', escapeHtml(customer.date))}
        ${field('State Name & Code', escapeHtml(customer.state))}
        ${field('Place of Supply', escapeHtml(customer.placeOfSupply))}
        ${customer.gstin ? field('Customer GSTIN', escapeHtml(customer.gstin)) : ''}
      </td>
      <td style="width:53%;vertical-align:top;padding-left:34px;">
        <div style="${S.sectionHead}">DELIVERY SERVICE PROVIDER</div>
        ${field('Business GSTIN', escapeHtml(supplier.gstin))}
        ${field('Business Name', escapeHtml(supplier.name))}
        ${field('Address', escapeHtml(supplier.address))}
        ${field('State Name & Code', escapeHtml(supplier.state))}
      </td>
    </tr>
  </table>

  <table style="width:100%;border-collapse:collapse;margin-top:22px;">
    <tr>
      <td style="${S.band}"><span style="${S.bandText}">Items</span></td>
      <td style="${S.band}text-align:right;"><span style="${S.bandText}">Taxable Value</span></td>
    </tr>
  </table>

  <table style="width:100%;border-collapse:collapse;table-layout:fixed;margin-top:16px;">
    <tr>
      <td style="width:44%;vertical-align:top;padding:13px 12px 0 12px;">
        ${Array.isArray(item.items) && item.items.length > 0
          ? item.items.map((it) => `
            <div style="margin-bottom:7px;">
              <div style="font-size:9.5px;font-weight:700;color:#111;line-height:1.35;">
                ${escapeHtml(it.title)}${Number(it.quantity) > 1 ? ` <span style="font-weight:400;color:#666;">&times;${Number(it.quantity)}</span>` : ''}
              </div>
            </div>`).join('')
          : `<div style="font-size:10px;font-weight:700;color:#111;line-height:1.4;">${escapeHtml(item.title)}</div>`}
        <div style="font-size:9px;color:#555;margin-top:4px;">SAC: ${escapeHtml(item.sac)}</div>
      </td>
      <td style="width:56%;vertical-align:top;padding-right:12px;">
        <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
          <colgroup><col style="width:52%;" /><col style="width:48%;" /></colgroup>
          ${ledgerRow('Gross Amount', split.taxable + discount)}
          ${ledgerRow('Discount', discount, { prefix: '- Rs. ' })}
          ${ledgerRow('Taxable Value', split.taxable, { words: true })}
          ${taxRows(split, ratePercent)}
        </table>
      </td>
    </tr>
  </table>

  <table style="width:100%;border-collapse:collapse;margin-top:26px;">
    <tr>
      <td style="${S.band}"><span style="${S.bandText}">TOTAL AMOUNT</span></td>
      <td style="${S.band}text-align:right;"><span style="${S.bandText}">Rs. ${money(split.total)}</span></td>
    </tr>
  </table>`;

const signatureBlock = (name) => `
  <div style="text-align:right;">
    <div style="font-family:'Segoe Script','Brush Script MT',cursive;font-size:22px;color:#1a3fa0;line-height:1;">
      ${escapeHtml(name)}
    </div>
  </div>`;

export const downloadInvoice = (booking, companyDetails = {}) => {
  if (!booking) return;

  // ── Amounts ────────────────────────────────────────────────────────────────
  const grandTotal = round2(booking.bill?.grandTotal ?? booking.finalAmount ?? booking.totalAmount ?? 0);

  const platformRate = Number(companyDetails.platformGstPercentage) || 18;
  const partnerRate = round2(
    (Number(companyDetails.vendorCgstPercentage) || 2.5) + (Number(companyDetails.vendorSgstPercentage) || 2.5)
  );

  // ── Parties and the inter-state test ──────────────────────────────────────
  const customerState = booking.address?.state || '';
  const customerStateCode = getStateCode(customerState);
  const placeOfSupply = `${customerState} ${customerStateCode}`.trim();

  const companyState = companyDetails.companyState || '';
  const companyStateCode = getStateCode(companyState);

  const vendor = booking.vendorId || booking.assignedTo || {};
  const vendorState = vendor.address?.state || vendor.state || customerState;
  const vendorStateCode = getStateCode(vendorState);

  // Each document is tested against ITS OWN supplier. The platform can be registered in another
  // state (IGST) while the partner works in the customer's state (CGST+SGST) — treating both the
  // same way is what makes a split invoice charge the wrong tax head.
  const platformInterState = Boolean(companyStateCode) && companyStateCode !== customerStateCode;
  const partnerInterState = Boolean(vendorStateCode) && vendorStateCode !== customerStateCode;

  /**
   * `booking.taxBreakdown` is the snapshot commissionService wrote at completion — the rates
   * actually applied and the tax actually remitted by each side. Preferring it over anything
   * re-derived here means the invoice can never drift from the money that really moved.
   *
   * `rates.gstIncluded` decides how the figures are presented, and it is the difference between
   * two legitimate pricing models:
   *   false — tax is added on top of the base. Taxable = base, total = base + tax.
   *   true  — tax is carved out of the customer's price. Taxable = base - tax, total = base,
   *           so the two documents still sum to exactly what the customer was charged.
   */
  const tb = booking.taxBreakdown || null;
  const gstAddedOnTop = tb?.rates?.gstIncluded === false;

  let platformSplit;
  if (tb?.admin) {
    const gross = round2(tb.admin.marginGross);
    const gst = round2(tb.admin.gstOnMargin);
    platformSplit = makeSplit({
      taxable: gstAddedOnTop ? gross : round2(gross - gst),
      tax: gst,
      isInterState: platformInterState
    });
  } else {
    platformSplit = splitInclusive(booking.adminCommission ?? grandTotal * 0.4, platformRate, platformInterState);
  }

  let partnerSplit;
  if (tb?.vendor?.totals) {
    const { base, cgst, sgst } = tb.vendor.totals;
    const partsPayout = round2(tb.vendor.partsPayout || 0);
    const taxTotal = round2((cgst || 0) + (sgst || 0));
    // Parts are a pass-through payout with no separate tax head of their own, so they ride along
    // in the taxable value rather than being dropped off the customer's copy entirely.
    const grossBase = round2(round2(base) + partsPayout);
    partnerSplit = makeSplit({
      taxable: gstAddedOnTop ? grossBase : round2(grossBase - taxTotal),
      tax: taxTotal,
      cgst: round2(cgst),
      sgst: round2(sgst),
      isInterState: partnerInterState
    });
  } else {
    const fallbackTotal = booking.vendorShare ?? round2(grandTotal - (booking.adminCommission ?? grandTotal * 0.4));
    partnerSplit = splitInclusive(fallbackTotal, partnerRate, partnerInterState);
  }

  // Promo, voucher and loyalty discounts are platform-funded — the Booking model keeps the vendor
  // payout protected from them — so they belong on the platform document, not the partner's.
  const platformDiscount = round2(
    (booking.promoDiscountAmount || 0) + (booking.voucherDiscountAmount || 0) + (booking.loyaltyDiscountAmount || 0)
  );

  const addressLine = [
    booking.address?.addressLine1,
    booking.address?.addressLine2,
    booking.address?.city,
    customerState && customerStateCode ? `${customerState} ${booking.address?.pincode || ''}`.trim() : booking.address?.pincode,
    'India',
    booking.address?.landmark
  ].filter(Boolean).join(', ');

  const customerBase = {
    name: booking.userId?.name || 'Customer',
    address: addressLine,
    // "16 May, 2026" — the reference invoice separates the year with a comma, which no
    // en-IN locale pattern produces, so it is assembled explicitly.
    date: (() => {
      const d = new Date(booking.createdAt);
      if (Number.isNaN(d.getTime())) return '';
      return `${d.getDate()} ${d.toLocaleDateString('en-IN', { month: 'long' })}, ${d.getFullYear()}`;
    })(),
    state: placeOfSupply,
    placeOfSupply,
    gstin: booking.userGstNumber || ''
  };

  const companyName = companyDetails.companyName || 'Doormeets';
  // Admins routinely type the city into the free-text address line as well as the City field,
  // which printed "…, Gondia" then "Gondia, Maharashtra, 441614" right underneath. Drop the
  // repeat rather than making them re-key the address.
  const companyCity = companyDetails.companyCity || '';
  const addressLineHasCity = companyCity
    && new RegExp(`${companyCity.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i').test(String(companyDetails.companyAddress || '').trim());
  const companyAddressLines = [
    companyDetails.companyAddress,
    [addressLineHasCity ? '' : companyCity, companyDetails.companyState, companyDetails.companyPincode]
      .filter(Boolean).join(', ')
  ].filter(Boolean);

  const serviceName = booking.serviceName || 'Service';
  // Every distinct service/part the customer actually booked, so the invoice reads as an
  // itemised bill rather than one generic "Service Charges" line — the tax lines below stay
  // aggregate (GST is computed on the whole taxable value, not per line), only the item list
  // itself is broken out.
  const bookedItemsList = Array.isArray(booking.bookedItems)
    ? booking.bookedItems
      .map((it) => ({ title: it.card?.title || it.title || it.serviceName, quantity: Number(it.quantity) || 1 }))
      .filter((it) => it.title)
    : [];
  // Every label and code below is admin-managed (Settings → Billing & Company Details). A
  // category may override the SAC when its supply is classified differently.
  const platformSac = String(booking.categoryId?.platformSacCode || companyDetails.platformSacCode || '999799').trim();
  const partnerSac = String(booking.categoryId?.sacCode || companyDetails.sacCode || '998539').trim();
  const platformItemTitle = companyDetails.invoiceTitle || 'Convenience and Platform Fee';
  const partnerItemTitle = companyDetails.partnerInvoiceTitle || 'Service Charges';
  const platformInvoiceNo = `${companyDetails.invoicePrefix || 'INV'}${booking.bookingNumber || ''}`;
  const partnerInvoiceNo = `${companyDetails.partnerInvoicePrefix || 'PIM'}${booking.bookingNumber || ''}`;
  const logoSrc = companyDetails.companyLogo || '/doormeets-logo.png';

  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;color:#111;background:#fff;box-sizing:border-box;">

    <!-- ════════ PAGE 1 — PLATFORM (COMPANY) INVOICE ════════ -->
    <div style="${S.page}">
      <div>
        <table style="width:100%;border-collapse:collapse;margin-bottom:26px;">
          <tr>
            <td style="vertical-align:top;width:60%;">
              <img src="${logoSrc}" alt="${escapeHtml(companyName)}" style="height:30px;display:block;margin-bottom:12px;" />
              <div style="font-size:8px;color:#333;line-height:1.65;">
                <div>${escapeHtml(companyName)}</div>
                ${companyDetails.companyAddress ? '<div>Registered Office</div>' : ''}
                ${companyAddressLines.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}
                ${companyDetails.companyEmail ? `<div>Email: ${escapeHtml(companyDetails.companyEmail)}</div>` : ''}
                ${companyDetails.companyPhone ? `<div>Telephone: ${escapeHtml(companyDetails.companyPhone)}</div>` : ''}
                ${companyDetails.companyCIN ? `<div>CIN ${escapeHtml(companyDetails.companyCIN)}</div>` : ''}
                ${companyDetails.companyWebsite ? `<div>${escapeHtml(companyDetails.companyWebsite)}</div>` : ''}
              </div>
            </td>
            <td style="vertical-align:top;text-align:right;">
              <div style="font-size:17px;font-weight:700;letter-spacing:0.3px;">TAX INVOICE</div>
            </td>
          </tr>
        </table>

        ${documentBody({
          customer: { ...customerBase, invoiceNumber: platformInvoiceNo },
          supplier: {
            gstin: companyDetails.companyGSTIN || '',
            name: companyName,
            address: companyAddressLines.join(', '),
            state: `${companyState} ${companyStateCode}`.trim()
          },
          item: { title: `${platformItemTitle} - ${serviceName}`, sac: platformSac, items: bookedItemsList },
          split: platformSplit,
          ratePercent: platformRate,
          discount: platformDiscount
        })}
      </div>

      ${signatureBlock(companyName)}
    </div>

    <div class="html2pdf__page-break"></div>

    <!-- ════════ PAGE 2 — SERVICE PARTNER INVOICE ════════ -->
    <div style="${S.page}">
      <div>
        <table style="width:100%;border-collapse:collapse;margin-bottom:26px;">
          <tr>
            <td style="vertical-align:top;width:52%;">
              <img src="${logoSrc}" alt="${escapeHtml(companyName)}" style="height:30px;display:block;margin-bottom:12px;" />
              <div style="font-size:8px;color:#333;line-height:1.65;">
                ${companyAddressLines.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}
                ${companyDetails.companyGSTIN ? `<div>GSTIN: ${escapeHtml(companyDetails.companyGSTIN)}</div>` : ''}
              </div>
            </td>
            <td style="vertical-align:top;text-align:right;">
              <div style="font-size:15px;font-weight:700;line-height:1.35;">
                TAX INVOICE/ORIGINAL TAX INVOICE<br/>(${escapeHtml(companyName.toUpperCase())} PARTNER INVOICE)
              </div>
            </td>
          </tr>
        </table>

        ${documentBody({
          customer: { ...customerBase, invoiceNumber: partnerInvoiceNo },
          supplier: {
            gstin: vendor.gstin || vendor.businessGst || '',
            name: vendor.businessName || vendor.name || 'Service Partner',
            address: vendor.address?.fullAddress
              || [vendor.address?.city, vendor.address?.state, 'India'].filter(Boolean).join(', ')
              || 'India',
            state: `${vendorState} ${vendorStateCode}`.trim()
          },
          item: { title: `${partnerItemTitle} - ${serviceName}`, sac: partnerSac, items: bookedItemsList },
          split: partnerSplit,
          ratePercent: partnerRate,
          discount: 0
        })}
      </div>

      <div>
        ${signatureBlock(companyName)}
        <div style="text-align:right;font-size:8px;color:#333;margin-top:4px;">
          Signature of supplier/authorized representative
        </div>
        <div style="font-size:7px;color:#444;line-height:1.6;margin-top:14px;border-top:1px solid #e5e5e5;padding-top:8px;">
          <div>*Under reverse charge applicability</div>
          <div>*1. This invoice is issued on behalf of the Service Provider. ${escapeHtml(companyName)} acts in the capacity of an Electronic Commerce operator as per Section 9(5) of the CGST Act, 2017.</div>
          <div>*2. This invoice has been signed by ${escapeHtml(companyName)} for limited purposes of complying with as Electronic Commerce Operator.</div>
        </div>
      </div>
    </div>

  </div>`;

  return html2pdf()
    .from(html)
    .set({
      margin: 8,
      filename: `TaxInvoice-${booking.bookingNumber || 'booking'}.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      pagebreak: { mode: ['css', 'legacy'] }
    })
    .save();
};

// Exported for unit tests — the tax split and the spelled-out amounts are the parts that must be
// exactly right on a document a customer files with their accounts.
export const __invoiceInternals = { numberToWords, makeSplit, splitInclusive, getStateCode, money, round2 };

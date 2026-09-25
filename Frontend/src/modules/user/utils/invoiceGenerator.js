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

// "doormeets.com" / "https://doormeets.com" / "Doormeets.Com" -> "www.doormeets.com" — however an
// admin typed it into Settings, the printed invoice always reads the same normalized way.
const formatWebsite = (site) => {
  if (!site) return '';
  let s = String(site).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!s) return '';
  return s.startsWith('www.') ? s : `www.${s}`;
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

/**
 * Folds an extra amount (e.g. one side's share of the instant-booking fee) into an already-known
 * {taxable, tax} pair, taxing the extra amount at the same rate and the same GST-inclusive/
 * -exclusive convention as the rest of the line — so the added amount goes through the exact same
 * tax treatment as everything else on that invoice page, and simply widens the Gross Amount/
 * Taxable Value/tax lines rather than being tacked on as an unexplained flat extra.
 */
const foldInExtra = (taxable, tax, extraGross, ratePercent, gstIncluded) => {
  if (!extraGross) return { taxable: round2(taxable), tax: round2(tax) };
  let extraTaxable, extraTax;
  if (gstIncluded) {
    extraTaxable = round2(extraGross / (1 + ratePercent / 100));
    extraTax = round2(extraGross - extraTaxable);
  } else {
    extraTaxable = round2(extraGross);
    extraTax = round2(extraGross * (ratePercent / 100));
  }
  return { taxable: round2(taxable + extraTaxable), tax: round2(tax + extraTax) };
};

/**
 * Fallback for a booking with no persisted booking.taxBreakdown but that DOES have a generated
 * VendorBill (booking.bill) — every number needed is already sitting on the bill, just shaped
 * differently. This used to fall through to a generic splitInclusive() guess against
 * booking.adminCommission/vendorShare at a flat default rate, which numerically already included
 * the instant-booking-fee split (vendorBillController.js folds it into
 * bill.vendorTotalEarning/bill.companyRevenue) but never itemized it and used the wrong effective
 * GST rate — which is why the fee looked "missing" from the invoice even though the money was
 * technically in the total.
 *
 * Ported from — and MUST be kept in sync with — deriveBreakdownFromBill in
 * Frontend/src/modules/admin/pages/Bookings/BookingDetails.jsx, which already renders these exact
 * numbers correctly on the admin Pricing & Settlement panel. See that function's own comment for
 * why the instant fee's admin share has to be derived as a residual rather than read off one
 * dedicated field (bill.adminMarginGross already has it folded in for bills generated after
 * vendorBillController.js's own instant-markup fix; the residual is 0 in that case and only
 * non-zero for older bills).
 */
const deriveBreakdownFromBill = (booking) => {
  const bill = booking?.bill || booking?.vendorBill;
  if (!bill) return null;

  const vendorNet = bill.vendorTotalEarning || 0;
  const sgst = bill.vendorServiceSgst || 0;
  const cgst = bill.vendorServiceCgst || 0;
  const platformCommission = bill.platformCommissionAmount || 0;
  const levelCommission = bill.levelCommissionAmount || 0;
  const vendorGrossBase = round2(vendorNet + sgst + cgst + platformCommission + levelCommission);

  const adminGrossShare = bill.companyRevenue !== undefined && bill.companyRevenue !== null
    ? bill.companyRevenue
    : round2((bill.grandTotal || 0) - vendorNet);
  const taxWithheld = round2(sgst + cgst);
  const commissionCollected = round2(platformCommission + levelCommission);
  // Newer bills already carry the vendor's platform + level commission inside adminMarginGross
  // (GST-free) — strip it back out for the residual, which is defined against the service margin.
  const includesCommission = bill.adminMarginIncludesCommission === true;
  const serviceOnlyMarginGross = round2((bill.adminMarginGross || 0) - (includesCommission ? commissionCollected : 0));
  const instantAdminShare = round2(Math.max(0, adminGrossShare - taxWithheld - commissionCollected - serviceOnlyMarginGross));
  const marginGross = round2((bill.adminMarginGross || 0) + instantAdminShare);
  const marginGst = bill.adminMarginGst || 0;

  return {
    rates: { gstIncluded: true },
    vendor: {
      totals: { base: vendorGrossBase, cgst, sgst, platformCommission, levelCommission },
      partsPayout: bill.vendorPartsEarning || 0
    },
    admin: { marginGross, gstOnMargin: marginGst, includesCommission }
  };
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
  // white-space:normal explicitly overrides the ledgerValue cell's nowrap above — without it, this
  // div inherits nowrap too, and the long spelled-out amount ("...one thousand one hundred and
  // ninety point four eight only") had nowhere to wrap, so it ran straight off the right edge of
  // the page instead of breaking onto a second line inside its own cell.
  words: 'font-size:8px;color:#8a8a8a;line-height:1.35;text-align:right;padding-top:2px;white-space:normal;'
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
                ${escapeHtml(it.title)}${Number(it.quantity) > 1 ? ` <span style="font-weight:400;color:#666;">&times; ${Number(it.quantity)}</span>` : ''}
              </div>
            </div>`).join('')
          : `<div style="font-size:10px;font-weight:700;color:#111;line-height:1.4;">${escapeHtml(item.title)}${Number(item.quantity) > 1 ? ` <span style="font-weight:400;color:#666;">&times; ${Number(item.quantity)}</span>` : ''}</div>`}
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

// Uses the admin-uploaded signature image (Settings → Billing → Company Signature) when there is
// one; otherwise falls back to the company name in a script font.
const signatureBlock = (name, imageSrc = '') => imageSrc ? `
  <div style="width:100%;text-align:right;">
    <img src="${imageSrc}" alt="Signature" style="display:block;margin-left:auto;max-height:60px;max-width:180px;object-fit:contain;" />
  </div>` : `
  <div style="text-align:right;">
    <div style="font-family:'Segoe Script','Brush Script MT',cursive;font-size:22px;color:#1a3fa0;line-height:1;">
      ${escapeHtml(name)}
    </div>
  </div>`;

/**
 * Converts an image URL to a data URI before it goes into the invoice HTML. The logo is usually a
 * Cloudinary URL — turning it into a data URI up front means the PDF-rendering pipeline never has
 * to fetch it itself (belt-and-suspenders against any cross-origin/CORS hiccup), and — together
 * with preloadImage below — it also means the exact same URL string is what gets decoded during
 * preload AND what every internal clone the PDF library makes ends up pointing at, so they all
 * share one already-decoded bitmap instead of each silently racing its own fetch.
 */
const toDataUri = (url) => new Promise((resolve) => {
  if (!url || url.startsWith('data:')) { resolve(url || ''); return; }
  fetch(url)
    .then((res) => res.blob())
    .then((blob) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => resolve(url); // best effort — fall back to the plain URL, not nothing
      reader.readAsDataURL(blob);
    })
    .catch(() => resolve(url));
});

/**
 * Forces the browser to fully load AND decode an image before it's ever referenced in the invoice
 * HTML. html2pdf clones the invoice DOM (via an internal `deepCloneBasic` helper) before handing
 * it to html2canvas, and that clone happens on a brand-new, never-before-attached <img> — even
 * with a data: URI (no network fetch left to do), the browser still has to decode those bytes
 * into a paintable bitmap, and html2pdf only waits a fixed 10ms after cloning before it snapshots.
 * That's often not enough for a fresh decode, which is exactly why the logo could still render
 * blank even after switching to a data URI. Pre-decoding it here, on an Image element the browser
 * already has cached and ready, means every later <img> pointing at that same data: URI (including
 * html2pdf's internal clones) reuses the already-decoded bitmap instead of decoding from scratch.
 */
const preloadImage = (src) => new Promise((resolve) => {
  if (!src) { resolve(); return; }
  const img = new Image();
  img.onload = () => {
    if (img.decode) {
      img.decode().then(resolve).catch(resolve);
    } else {
      resolve();
    }
  };
  img.onerror = () => resolve(); // never block the whole invoice over one bad image
  img.src = src;
});

export const downloadInvoice = async (booking, companyDetails = {}) => {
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

  // Standard place-of-supply test for services: the recipient's (customer's) real state vs the
  // supplier's registered state. Company registered in Maharashtra + customer booking from Madhya
  // Pradesh = inter-state = IGST; CGST+SGST only when the customer is booking from Maharashtra too.
  const platformInterState = Boolean(companyStateCode) && companyStateCode !== customerStateCode;

  // Page 2 (the partner's own invoice) runs the same test against its own supplier: partner's
  // registered state vs the customer's actual address.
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
  const bill = booking?.bill || booking?.vendorBill;
  const derivedTb = deriveBreakdownFromBill({ ...booking, bill });

  let tb = booking.taxBreakdown;
  if (!tb) {
    tb = derivedTb;
  } else if (derivedTb) {
    const storedVendorBase = round2(tb.vendor?.totals?.base || 0);
    const billVendorBase = round2(derivedTb.vendor?.totals?.base || 0);
    if (billVendorBase > storedVendorBase) {
      tb = {
        ...tb,
        vendor: {
          ...tb.vendor,
          totals: {
            ...tb.vendor?.totals,
            base: billVendorBase,
            cgst: derivedTb.vendor.totals.cgst,
            sgst: derivedTb.vendor.totals.sgst,
            platformCommission: derivedTb.vendor.totals.platformCommission,
            levelCommission: derivedTb.vendor.totals.levelCommission
          },
          partsPayout: derivedTb.vendor.partsPayout ?? tb.vendor?.partsPayout
        }
      };
    }
    const storedAdminMargin = round2(tb.admin?.marginGross || 0);
    const billAdminMargin = round2(derivedTb.admin?.marginGross || 0);
    if (billAdminMargin > storedAdminMargin) {
      tb = {
        ...tb,
        admin: {
          ...tb.admin,
          marginGross: billAdminMargin,
          gstOnMargin: derivedTb.admin.gstOnMargin
        }
      };
    }
  }
  const gstAddedOnTop = tb?.rates?.gstIncluded === false;
  const gstIncluded = !gstAddedOnTop;

  // Instant-booking fee split — computed fresh from the flat total actually charged
  // (booking.instantMarkupCharged) and the currently-configured vendor share (Settings →
  // instantBookingVendorShare), for the FALLBACK branches below only (no taxBreakdown/bill at
  // all — booking.adminCommission/vendorShare's crude 40/60 percentage guess never accounted
  // for the instant fee). Folded into each page's Gross Amount through the exact same GST
  // treatment as the rest of that page's figure, instead of being a separate unlabeled line.
  //
  // When tb.admin/tb.vendor.totals ARE present, this must NOT be folded in again: buildTaxBreakdown
  // (commissionService.js) and deriveBreakdownFromBill above already fold the instant fee's
  // admin/vendor shares into tb.admin.marginGross and tb.vendor.totals.base respectively — see
  // vendorBillController.js's adminMarginGross (includes adminInstantMarkupShare) and
  // buildTaxBreakdown's `totals = sumDeductions(service, instant)`. Re-adding it here on top used
  // to double-count the instant fee across the two invoice pages, inflating TOTAL AMOUNT by an
  // extra ₹99 (or whatever the fee was) beyond bill.grandTotal.
  const isInstantBooking = booking.bookingType === 'instant' && Number(booking.instantMarkupCharged) > 0;
  const instantMarkupTotal = isInstantBooking ? round2(Number(booking.instantMarkupCharged) || 0) : 0;
  const vendorInstantShare = isInstantBooking
    ? Math.min(instantMarkupTotal, round2(Number(companyDetails.instantBookingVendorShare) || 50))
    : 0;
  const adminInstantShare = isInstantBooking ? round2(instantMarkupTotal - vendorInstantShare) : 0;

  // Promo, voucher and loyalty discounts are platform-funded — the Booking model keeps the vendor
  // payout protected from them — so they belong on the platform document, not the partner's.
  // Computed here (rather than after platformSplit, where it used to live) because it must actually
  // reduce platformSplit's taxable/total below, not just appear as a cosmetic "Gross Amount minus
  // Discount" pair that both still landed on the same Taxable Value — that display bug left the
  // invoice's TOTAL AMOUNT (and so grandTotal-page1 + page2) higher than what the customer was
  // actually charged/booking.finalAmount by the full discount amount. Subtracted flat, same as
  // vendorBillController.js's own priorReductions subtraction from grandTotal (no GST recompute).
  const platformDiscount = round2(
    (booking.promoDiscountAmount || 0) + (booking.voucherDiscountAmount || 0) + (booking.loyaltyDiscountAmount || 0)
  );

  let platformSplit;
  {
    let baseTaxable, baseTax, foldInstant = true;
    if (tb?.admin) {
      const gross = round2(tb.admin.marginGross);
      const gst = round2(tb.admin.gstOnMargin);
      baseTaxable = gstAddedOnTop ? gross : round2(gross - gst);
      baseTax = gst;
      foldInstant = false;
    } else {
      const fallback = splitInclusive(booking.adminCommission ?? grandTotal * 0.4, platformRate, platformInterState);
      baseTaxable = fallback.taxable;
      baseTax = fallback.tax;
    }
    const folded = foldInstant
      ? foldInExtra(baseTaxable, baseTax, adminInstantShare, platformRate, gstIncluded)
      : { taxable: baseTaxable, tax: baseTax };
    const afterDiscount = round2(Math.max(0, folded.taxable - platformDiscount));
    platformSplit = makeSplit({ taxable: afterDiscount, tax: folded.tax, isInterState: platformInterState });
  }

  let partnerSplit;
  {
    let baseTaxable, baseTax, baseCgst, baseSgst, foldInstant = true;
    if (tb?.vendor?.totals) {
      const { base, cgst, sgst } = tb.vendor.totals;
      const partsPayout = round2(tb.vendor.partsPayout || 0);
      const taxTotal = round2((cgst || 0) + (sgst || 0));
      // Parts are a pass-through payout with no separate tax head of their own, so they ride along
      // in the taxable value rather than being dropped off the customer's copy entirely.
      // The vendor's platform + level commission is billed on the platform invoice (page 1) when the
      // admin margin includes it — take it off the partner's invoice so page 1 + page 2 add up to
      // exactly what the customer paid instead of counting the commission twice.
      const commissionOnPlatformInvoice = tb.admin?.includesCommission
        ? round2((tb.vendor.totals.platformCommission || 0) + (tb.vendor.totals.levelCommission || 0))
        : 0;
      const grossBase = round2(round2(base) + partsPayout - commissionOnPlatformInvoice);
      baseTaxable = gstAddedOnTop ? grossBase : round2(grossBase - taxTotal);
      baseTax = taxTotal;
      baseCgst = round2(cgst);
      baseSgst = round2(sgst);
      foldInstant = false;
    } else {
      const fallbackTotal = booking.vendorShare ?? round2(grandTotal - (booking.adminCommission ?? grandTotal * 0.4));
      const fallback = splitInclusive(fallbackTotal, partnerRate, partnerInterState);
      baseTaxable = fallback.taxable;
      baseTax = fallback.tax;
      baseCgst = fallback.cgst;
      baseSgst = fallback.sgst;
    }
    const folded = foldInstant
      ? foldInExtra(baseTaxable, baseTax, vendorInstantShare, partnerRate, gstIncluded)
      : { taxable: baseTaxable, tax: baseTax };
    // Split the newly-added tax evenly across cgst/sgst, matching makeSplit's own halving
    // convention for intra-state supply (ignored by makeSplit anyway when isInterState is true).
    const extraTax = round2(folded.tax - baseTax);
    const halfExtra = round2(extraTax / 2);
    partnerSplit = makeSplit({
      taxable: folded.taxable,
      tax: folded.tax,
      cgst: round2(baseCgst + halfExtra),
      sgst: round2(baseSgst + (extraTax - halfExtra)),
      isInterState: partnerInterState
    });
  }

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
  // Every label and code below is admin-managed (Settings → Billing & Company Details). A
  // category may override the SAC when its supply is classified differently.
  const platformSac = String(booking.categoryId?.platformSacCode || companyDetails.platformSacCode || '999799').trim();
  const partnerSac = String(booking.categoryId?.sacCode || companyDetails.sacCode || '998539').trim();
  const platformItemTitle = companyDetails.invoiceTitle || 'Convenience and Platform Fee';
  const partnerItemTitle = companyDetails.partnerInvoiceTitle || 'Service Charges';
  const platformInvoiceNo = `${companyDetails.invoicePrefix || 'INV'}${booking.bookingNumber || ''}`;
  const partnerInvoiceNo = `${companyDetails.partnerInvoicePrefix || 'PART'}${booking.bookingNumber || ''}`;
  const logoSrc = await toDataUri(companyDetails.companyLogo || '/doormeets-logo.png');
  await preloadImage(logoSrc);
  const signatureSrc = companyDetails.companySignature ? await toDataUri(companyDetails.companySignature) : '';
  if (signatureSrc) await preloadImage(signatureSrc);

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
                ${companyDetails.companyWebsite ? `<div>${escapeHtml(formatWebsite(companyDetails.companyWebsite))}</div>` : ''}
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
          // Page 1 bills the platform's own convenience fee as one line item.
          item: { title: `${platformItemTitle} - ${serviceName}`, sac: platformSac },
          split: platformSplit,
          ratePercent: platformRate,
          discount: platformDiscount
        })}
      </div>

      <div style="display:flex;justify-content:space-between;align-items:flex-end;">
        <div style="font-size:8px;color:#111;">**Reverse Charge mechanism not applicable</div>
        <div>
          ${signatureBlock(companyName, signatureSrc)}
          <div style="text-align:right;font-size:8px;color:#333;margin-top:4px;">
            Signature of supplier/authorized representative
          </div>
        </div>
      </div>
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
          // If the bill contains multiple services (e.g. original service + add-on services),
          // itemise each one so that add-ons are clearly shown on the partner invoice.
          item: (() => {
            const billServices = (bill?.services || []).filter(Boolean);
            const originalBookingQuantity = (() => {
              if (Array.isArray(booking.bookedItems) && booking.bookedItems.length > 0) {
                const sum = booking.bookedItems.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0);
                if (sum > 0) return sum;
              }
              return Number(booking.quantity) || 1;
            })();

            if (billServices.length > 1) {
              return {
                items: billServices.map((s) => ({
                  title: s.isOriginal ? `${partnerItemTitle} - ${s.name}` : `Add-on - ${s.name}`,
                  quantity: s.isOriginal ? (Number(s.quantity) > 1 ? Number(s.quantity) : originalBookingQuantity) : (Number(s.quantity) || 1)
                })),
                sac: partnerSac
              };
            }
            return {
              title: `${partnerItemTitle} - ${serviceName}`,
              quantity: originalBookingQuantity,
              sac: partnerSac
            };
          })(),
          split: partnerSplit,
          ratePercent: partnerRate,
          discount: 0
        })}
      </div>

      <div>
        ${signatureBlock(companyName, signatureSrc)}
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

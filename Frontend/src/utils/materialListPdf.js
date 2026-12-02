/**
 * Downloads the material list of a painting quotation as a PDF: how many litres of paint, kg of putty / primer ...
 * the job needs, material by material. Built from the `materialList` the server worked out (utils/paintingMaterials.js).
 */
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const qty = (r) => (r.quantity == null ? '—' : `${r.quantity} ${r.unit}`);
const packs = (r) => (r.coverageMissing ? 'Coverage not set' : (r.packs || []).map((p) => `${p.count} × ${p.label}`).join(' + ') || '—');
const TD = 'padding:7px 8px;border-bottom:1px solid #e5e7eb';
// the colour's square; only a plain hex code goes into the style
const swatch = (r) => (/^#[0-9a-f]{3,8}$/i.test(r.colorHex || '') ? `<span style="display:inline-block;width:10px;height:10px;margin-right:5px;border:1px solid #9ca3af;background:${r.colorHex}"></span>` : '');

/** "Doormeets" across the middle of every page, faint enough to read the list through it. */
export const addWatermark = (pdf, text = 'Doormeets') => {
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const angle = 45;
  const rad = (angle * Math.PI) / 180;
  for (let page = 1; page <= pdf.internal.getNumberOfPages(); page += 1) {
    pdf.setPage(page);
    pdf.saveGraphicsState();
    pdf.setGState(new pdf.GState({ opacity: 0.1 }));
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(96);
    pdf.setTextColor(179, 58, 53);
    // jsPDF rotates around the start of the text, so start half the text length before the centre
    const half = pdf.getTextWidth(text) / 2;
    pdf.text(text, width / 2 - half * Math.cos(rad), height / 2 + half * Math.sin(rad), { angle });
    pdf.restoreGraphicsState();
  }
};

export const buildMaterialListHtml = (list, meta = {}) => {
  const rows = list?.rows || [];
  const totals = Object.entries(list?.totals || {}).map(([u, v]) => `${v} ${u === 'L' ? 'litres' : u === 'pack' ? (v === 1 ? 'pack' : 'packs') : 'kg'}`).join(' · ');
  const metaLines = [meta.customer && `Customer: ${meta.customer}`, meta.address && `Site: ${meta.address}`, meta.vendor && `Painter: ${meta.vendor}`, meta.reference && `Quotation: ${meta.reference}`]
    .filter(Boolean).map((l) => `<div>${esc(l)}</div>`).join('');
  let lastGroup = '';
  const body = rows.map((r) => {
    const head = r.groupLabel !== lastGroup
      ? `<tr><td colspan="5" style="background:#f3f4f6;font-weight:700;padding:6px 8px;font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#374151">${esc(r.groupLabel)}</td></tr>`
      : '';
    lastGroup = r.groupLabel;
    return `${head}<tr>
      <td style="${TD}">${swatch(r)}<b>${esc(r.name)}</b><div style="color:#6b7280;font-size:10px">${esc(r.detail)}</div></td>
      <td style="${TD};text-align:right">${esc(r.areaSqft)} sq ft</td>
      <td style="${TD};font-size:10px;color:#6b7280">${esc(r.coverageNote || '')}</td>
      <td style="${TD};text-align:right;font-weight:700">${esc(qty(r))}</td>
      <td style="${TD}">${esc(packs(r))}</td></tr>`;
  }).join('');
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#111827;font-size:12px;padding:24px;width:760px">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #B33A35;padding-bottom:10px">
      <div><div style="font-size:20px;font-weight:800;color:#B33A35">Material list</div><div style="color:#6b7280;margin-top:2px">Painting work · Doormeets</div></div>
      <div style="text-align:right;color:#374151;font-size:11px">${metaLines}<div>Date: ${esc(new Date().toLocaleDateString('en-IN'))}</div></div>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-top:14px">
      <thead><tr style="background:#B33A35;color:#fff;text-align:left;font-size:11px">
        <th style="padding:7px 8px">Material</th><th style="padding:7px 8px;text-align:right">Area to cover</th><th style="padding:7px 8px">Coverage</th><th style="padding:7px 8px;text-align:right">Quantity needed</th><th style="padding:7px 8px">Packs to buy</th>
      </tr></thead>
      <tbody>${body || '<tr><td colspan="5" style="padding:14px;color:#6b7280">No material to list.</td></tr>'}</tbody>
    </table>
    ${totals ? `<div style="margin-top:12px;padding:10px 12px;background:#fdf2f1;border-radius:8px;font-weight:700">Total: ${esc(totals)}</div>` : ''}
    <div style="margin-top:12px;color:#6b7280;font-size:10px;line-height:1.5">Area to cover = painted area × number of coats. Quantity = area ÷ coverage of one litre / kg. Packs are a suggested mix that covers the area; buy a little extra for wastage.</div>
  </div>`;
};

export const downloadMaterialListPdf = async (list, meta = {}, fileName = 'material-list') => {
  const { default: html2pdf } = await import('html2pdf.js');
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff';
  holder.innerHTML = buildMaterialListHtml(list, meta);
  document.body.appendChild(holder);
  try {
    await html2pdf().set({
      margin: 8, filename: `${fileName}.pdf`, image: { type: 'jpeg', quality: 0.95 },
      html2canvas: { scale: 2, useCORS: true }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    }).from(holder.firstElementChild).toPdf().get('pdf').then((pdf) => addWatermark(pdf)).save();
  } finally {
    document.body.removeChild(holder);
  }
};

/**
 * Doormeets: Google Sheet sync (Apps Script web app).
 *
 * How to set it up (once):
 *  1. Open the Google Sheet. Extensions > Apps Script. Delete what is there and paste this whole file.
 *  2. Change SECRET below to a long random password (the same value goes on the server as SHEET_SYNC_SECRET).
 *  3. Save. Deploy > New deployment > type "Web app". Execute as: Me. Who has access: Anyone. Deploy, and Allow.
 *  4. Copy the Web app URL (it ends in /exec). That goes on the server as SHEET_SYNC_URL.
 *
 * The server sends rows; this script finds the row with the same Phone and updates it, or adds a new row. Nothing is
 * ever deleted. Anyone without the SECRET gets "unauthorized".
 */
var SECRET = 'PASTE_THE_SECRET_HERE';

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    var body = JSON.parse(e.postData.contents);
    if (!body || body.secret !== SECRET || SECRET === 'PASTE_THE_SECRET_HERE') return out_({ ok: false, error: 'unauthorized' });
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    // no tab = the first tab (users / customers); a tab name (e.g. "Vendors") is created if it does not exist yet
    var sheet = body.tab ? (ss.getSheetByName(body.tab) || ss.insertSheet(body.tab)) : ss.getSheets()[0];
    var headers = body.headers || [];
    var width = headers.length || 8;

    // header row + phone column as plain text (so 0-leading / long numbers are never changed)
    if (sheet.getLastRow() < 1) {
      sheet.getRange(1, 1, 1, width).setValues([headers]).setFontWeight('bold');
      sheet.getRange(2, 2, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('@');
      sheet.setFrozenRows(1);
    }

    // one-time tab name (a brand new sheet's first tab is called "Sheet1")
    if (body.sheetName && !body.tab && sheet.getName() === 'Sheet1') sheet.setName(body.sheetName);

    // the header row follows what the server sends (so a new column such as Tags appears without touching the rows)
    if (headers.length && sheet.getLastRow() >= 1) sheet.getRange(1, 1, 1, width).setValues([headers]);

    if (body.action === 'upsert') {
      var rows = body.rows || [];
      var last = sheet.getLastRow();
      var data = last > 1 ? sheet.getRange(2, 1, last - 1, width).getValues() : [];
      var byPhone = {};
      for (var i = 0; i < data.length; i++) byPhone[String(data[i][1]).replace(/\D/g, '').slice(-10)] = i;
      var added = [], addedAt = {}, updated = 0;
      for (var r = 0; r < rows.length; r++) {
        var key = String(rows[r][1]).replace(/\D/g, '').slice(-10);
        if (!key) continue;
        if (byPhone.hasOwnProperty(key)) { data[byPhone[key]] = rows[r]; updated++; }
        else if (addedAt.hasOwnProperty(key)) { added[addedAt[key]] = rows[r]; }
        else { addedAt[key] = added.length; added.push(rows[r]); }
      }
      if (data.length) sheet.getRange(2, 1, data.length, width).setValues(data);
      if (added.length) sheet.getRange(data.length + 2, 1, added.length, width).setValues(added);
      style_(sheet, headers, width);
      return out_({ ok: true, updated: updated, added: added.length });
    }
    return out_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// Makes the sheet easy to read: coloured header, sensible column widths, filter, and colours for Type / Status.
function style_(sheet, headers, width) {
  var last = Math.max(sheet.getLastRow(), 2);
  var head = sheet.getRange(1, 1, 1, width);
  head.setBackground('#B33A35').setFontColor('#FFFFFF').setFontWeight('bold').setFontStyle('normal').setFontLine('none')
      .setFontSize(11).setVerticalAlignment('middle').setHorizontalAlignment('left');
  sheet.setRowHeight(1, 34);
  sheet.setFrozenRows(1);
  sheet.setFrozenColumns(1);

  var body = sheet.getRange(2, 1, Math.max(last - 1, 1), width);
  body.setFontSize(10).setVerticalAlignment('middle').setHorizontalAlignment('left').setFontLine('none').setFontStyle('normal').setWrap(false);

  var widths = { 'Name': 200, 'Phone': 125, 'Business name': 190, 'Email': 240, 'City': 120, 'Zone': 160, 'Profession': 200,
                 'Type': 95, 'Status': 120, 'Joined on': 105, 'Customer since': 125, 'Last updated': 150, 'Tags': 280 };
  for (var c = 0; c < width; c++) sheet.setColumnWidth(c + 1, widths[headers[c]] || 130);

  // centre the short columns
  for (var k = 0; k < width; k++) {
    var h = headers[k];
    if (h === 'Type' || h === 'Status' || h === 'Joined on' || h === 'Customer since' || h === 'Last updated') {
      sheet.getRange(2, k + 1, Math.max(last - 1, 1), 1).setHorizontalAlignment('center');
    }
  }

  // filter on the header row (sort / filter by Type, Status, Zone ...)
  var existing = sheet.getFilter();
  if (existing) existing.remove();
  sheet.getRange(1, 1, last, width).createFilter();

  // colours for Type (users sheet) and Status (vendors sheet): set once
  if (sheet.getConditionalFormatRules().length === 0) {
    var col = headers.indexOf('Type') >= 0 ? headers.indexOf('Type') + 1 : (headers.indexOf('Status') >= 0 ? headers.indexOf('Status') + 1 : 0);
    if (col) {
      var rng = sheet.getRange(2, col, sheet.getMaxRows() - 1, 1);
      var rule = function (text, bg, fg) {
        return SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(text).setBackground(bg).setFontColor(fg).setRanges([rng]).build();
      };
      sheet.setConditionalFormatRules([
        rule('Customer', '#DCFCE7', '#166534'), rule('User', '#E0F2FE', '#075985'),
        rule('Approved', '#DCFCE7', '#166534'), rule('Signup only', '#FEF3C7', '#92400E'), rule('Under review', '#E0F2FE', '#075985'),
        rule('Rejected', '#FEE2E2', '#991B1B'), rule('Suspended', '#FEE2E2', '#991B1B'), rule('Training failed', '#FEE2E2', '#991B1B')
      ]);
    }
  }
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

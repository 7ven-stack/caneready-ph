import { HPCO_LOGO_JPEG_HEX, HPCO_LOGO_W, HPCO_LOGO_H } from './hpcoLogoPdf.js';
import { DEFAULT_YIELD_TC_HA } from './caneCalculations.js';
const PDF_LOGO_H_PT = 26;
const PDF_LOGO_W_PT = PDF_LOGO_H_PT * (HPCO_LOGO_W / HPCO_LOGO_H);

// Format PH mobile numbers (e.g. 0928-521-1953) so Excel never turns them into 9.28E+09
export function formatPhoneReadable(raw) {
  if (!raw || raw === 'Not provided' || raw === '—') return '—';
  const cleaned = String(raw).replace(/^['"`’‘]+|['"`]+$/g, '').trim();
  if (!cleaned) return '—';
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('09')) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10 && digits.startsWith('9')) {
    return `0${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 12 && digits.startsWith('639')) {
    return `0${digits.slice(2, 5)}-${digits.slice(5, 8)}-${digits.slice(8)}`;
  }
  return cleaned;
}

// Format YYYY-MM-DD as "Nov 2, 2026"
export function formatDateReadable(rawDate) {
  if (!rawDate) return 'Unscheduled';
  const parts = String(rawDate).trim().split('-').map(Number);
  const d =
    parts.length === 3 && parts.every(Number.isFinite)
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date(rawDate);
  if (Number.isNaN(d.getTime())) return String(rawDate);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

// Strip auto-generated KML import text so only real planter notes appear
export function cleanFieldNotes(rawNotes) {
  if (!rawNotes) return '';
  const str = String(rawNotes).trim();
  if (/^Imported (from KML|& merged \d+ KML slices)/i.test(str)) {
    return '';
  }
  return str;
}

const REPORT_COLUMNS = [
  { key: 'number', title: 'No.', width: 6, decimals: 0 },
  { key: 'planter', title: 'Planter Name', width: 30 },
  { key: 'contact', title: 'Contact Number', width: 19 },
  { key: 'association', title: 'Association', width: 16 },
  { key: 'hacienda', title: 'Hacienda', width: 24 },
  { key: 'barangay', title: 'Barangay', width: 21 },
  { key: 'city', title: 'City / Municipality', width: 21 },
  { key: 'area', title: 'Hectarage (ha)', width: 15, decimals: 2 },
  { key: 'progress', title: 'Harvest Progress (%)', width: 15, decimals: 0 },
  { key: 'netCane', title: 'Net Cane (MT)', width: 15, decimals: 2 },
  { key: 'lkgTc', title: 'LKG/TC', width: 11, decimals: 3 },
  { key: 'estimatedCane', title: 'Est. Cane (MT)', width: 15, decimals: 0 },
  { key: 'harvestDate', title: 'Target Harvest Date', width: 23 },
  { key: 'status', title: 'Schedule Status', width: 22 },
  { key: 'timeline', title: 'Harvest Timeline', width: 34 },
  { key: 'latitude', title: 'Latitude', width: 13, decimals: 5 },
  { key: 'longitude', title: 'Longitude', width: 13, decimals: 5 },
  { key: 'notes', title: 'Planter Notes / Remarks', width: 42 },
];

export const REPORT_HEADERS = REPORT_COLUMNS.map(({ title }) => title);

const reportOrder = new Intl.Collator('en-PH', { sensitivity: 'base', numeric: true });

function roundNumber(value, decimals) {
  if (value == null || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? Number(number.toFixed(decimals)) : null;
}

export function buildReportData(lots = []) {
  const sorted = [...lots].sort((a, b) =>
    reportOrder.compare(a.planter || '', b.planter || '') ||
    reportOrder.compare(a.hacienda || '', b.hacienda || '')
  );
  const rows = sorted.map((lot, index) => {
    const area = roundNumber(lot.areaHa, 2) ?? 0;
    return {
      number: index + 1,
      planter: lot.planter || '',
      contact: lot.contactNumber ? formatPhoneReadable(lot.contactNumber) : '',
      association: lot.association || 'Private',
      hacienda: lot.hacienda || '',
      barangay: lot.barangay || '',
      city: lot.city || '',
      area,
      progress: roundNumber(lot.harvestProgress, 0) ?? 0,
      netCane: roundNumber(lot.tonsNetCane ?? lot.tons_net_cane, 2),
      lkgTc: roundNumber(lot.lkgTc ?? lot.lkg_tc, 3),
      estimatedCane: roundNumber(lot.estimatedTons, 0) ??
        roundNumber(area * (roundNumber(lot.expectedTcHa, 2) ?? DEFAULT_YIELD_TC_HA), 0) ?? 0,
      harvestDate: lot.formattedHarvestDate || formatDateReadable(lot.plannedHarvestDate),
      status: lot.statusBadgeLabel || lot.status || 'Unscheduled',
      timeline: lot.harvestTimelineLabel || (lot.plannedHarvestDate ? '' : 'No date set'),
      latitude: roundNumber(lot.latitude, 5),
      longitude: roundNumber(lot.longitude, 5),
      notes: cleanFieldNotes(lot.harvestNotes),
    };
  });
  const totals = {
    planter: `TOTAL (${rows.length} Planter Lots)`,
    area: roundNumber(rows.reduce((sum, row) => sum + row.area, 0), 2),
    netCane: rows.some((row) => row.netCane !== null)
      ? roundNumber(rows.reduce((sum, row) => sum + (row.netCane ?? 0), 0), 2)
      : null,
    estimatedCane: rows.reduce((sum, row) => sum + row.estimatedCane, 0),
  };
  return { rows, totals };
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------
// 1. CSV Exporter (.csv)
// ---------------------------------------------------------------------------
export function exportReportCsv(lots = [], baseFilename = 'HPCO_Harvest_Profile') {
  const { rows, totals } = buildReportData(lots);

  const escapeCsvField = (value) => {
    let str = String(value ?? '');
    if (typeof value === 'string' && /^(?:\s*[=+@-]|[\t\r\n])/.test(str)) str = "'" + str;
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  };

  const csvRows = [REPORT_HEADERS.map(escapeCsvField).join(',')];
  for (const row of [...rows, totals]) {
    csvRows.push(REPORT_COLUMNS.map(({ key, decimals }) =>
      typeof row[key] === 'number' ? row[key].toFixed(decimals) : escapeCsvField(row[key])
    ).join(','));
  }

  const blob = new Blob(['\uFEFF', csvRows.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, `${baseFilename}.csv`);
}

// ---------------------------------------------------------------------------
// 2. Native Excel Workbook Exporter (.xlsx) — Zero external dependencies
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBlob(files, mimeType) {
  const encoder = new TextEncoder();
  const entries = files.map((f) => {
    const nameBytes = encoder.encode(f.name);
    const dataBytes =
      typeof f.content === 'string' ? encoder.encode(f.content) : f.content;
    return {
      nameBytes,
      dataBytes,
      crc: crc32(dataBytes),
    };
  });

  let offset = 0;
  const localParts = [];
  const centralParts = [];

  for (const entry of entries) {
    const { nameBytes, dataBytes, crc } = entry;
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // STORE (no compression)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, eocd], { type: mimeType });
}

function escapeXml(val) {
  return String(val ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colIndexToLetter(colIdx) {
  let n = colIdx + 1;
  let str = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    str = String.fromCharCode(65 + rem) + str;
    n = Math.floor((n - 1) / 26);
  }
  return str;
}

export function exportReportXlsx(lots = [], baseFilename = 'HPCO_Harvest_Profile') {
  const { rows, totals } = buildReportData(lots);
  const colsXml = REPORT_COLUMNS.map(({ width }, index) =>
    `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`
  ).join('');
  const numericStyles = { 0: 2, 2: 3, 3: 8, 5: 4 };

  const makeCellXml = (colIndex, rowNumber, value, style) => {
    const ref = `${colIndexToLetter(colIndex)}${rowNumber}`;
    if (typeof value === 'number') {
      return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
    }
    if (value == null || value === '') return `<c r="${ref}" s="${style}"/>`;
    return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
  };

  const header = REPORT_HEADERS.map((title, index) => makeCellXml(index, 1, title, 1)).join('');
  const dataRows = rows.map((row, index) => {
    const rowNumber = index + 2;
    const cells = REPORT_COLUMNS.map(({ key, decimals }, col) =>
      makeCellXml(col, rowNumber, row[key], numericStyles[decimals] ?? 0)
    ).join('');
    return `<row r="${rowNumber}">${cells}</row>`;
  }).join('');

  const totalRow = rows.length + 2;
  const totalCells = REPORT_COLUMNS.map(({ key, decimals }, col) => {
    const value = totals[key];
    const style = typeof value === 'number' ? (decimals === 0 ? 7 : 6) : 5;
    return makeCellXml(col, totalRow, value, style);
  }).join('');
  const lastCol = colIndexToLetter(REPORT_COLUMNS.length - 1);

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <cols>${colsXml}</cols>
  <sheetData>
    <row r="1" ht="30" customHeight="1">${header}</row>
    ${dataRows}
    <row r="${totalRow}" ht="27" customHeight="1">${totalCells}</row>
  </sheetData>
  ${rows.length > 0 ? `<autoFilter ref="A1:${lastCol}${totalRow - 1}"/>` : ''}
</worksheet>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="164" formatCode="#,##0.00"/>
    <numFmt numFmtId="165" formatCode="0.00000"/>
    <numFmt numFmtId="166" formatCode="0.000"/>
  </numFmts>
  <fonts count="3">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="10.5"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10.5"/><color rgb="FF065F46"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF065F46"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom></border>
    <border><top style="medium"><color rgb="FF059669"/></top><bottom style="double"><color rgb="FF059669"/></bottom></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="9">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="3" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews><workbookView/></bookViews>
  <sheets><sheet name="Harvest Schedule" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const xlsxBlob = buildZipBlob(
    [
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
      { name: 'xl/styles.xml', content: stylesXml },
      { name: 'xl/worksheets/sheet1.xml', content: sheetXml },
    ],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );

  triggerBlobDownload(xlsxBlob, `${baseFilename}.xlsx`);
}

// ---------------------------------------------------------------------------
// 3. Native Landscape A4 PDF Exporter (.pdf) — Zero external dependencies
// ---------------------------------------------------------------------------
const WIN_ANSI_PUNCTUATION = '€�‚ƒ„…†‡ˆ‰Š‹Œ�Ž��‘’“”•–—˜™š›œ�žŸ';

function pdfEscapeText(value) {
  return String(value ?? '').normalize('NFC').replace(/[^\x20-\x7E]|[\\()]/gu, (char) => {
    if ('\\()'.includes(char)) return '\\' + char;
    const code = char.codePointAt(0);
    if (code >= 160 && code <= 255) return '\\' + code.toString(8);
    const index = WIN_ANSI_PUNCTUATION.indexOf(char);
    return index >= 0 && char !== '�' ? '\\' + (128 + index).toString(8) : '?';
  });
}

function wrapPdfText(text, width, measure) {
  const lines = [];
  for (const paragraph of String(text ?? '').split(/\r\n|\r|\n/)) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      const combined = line ? line + ' ' + word : word;
      if (measure(combined) <= width) {
        line = combined;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (line && measure(line + char) > width) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

export function exportReportPdf(lots = [], baseFilename = 'HPCO_Harvest_Profile') {
  const { rows, totals } = buildReportData(lots);
  const pageW = 842;
  const pageH = 595;
  const margin = 24;
  const tableW = pageW - margin * 2;
  const tableTop = pageH - 68;
  const headerHeight = 27;
  const totalsHeight = 24;
  const lineHeight = 11;
  const rowPadding = 8;
  const fontSize = 8;
  const bodyTop = tableTop - headerHeight;
  const bodyHeight = bodyTop - margin - totalsHeight;
  const maxRowLines = Math.floor((bodyHeight - rowPadding) / lineHeight);

  const columns = [
    { title: 'No.', width: 22, value: (row) => row.number },
    { title: 'Planter / Contact', width: 112, bold: true, value: (row) => [row.planter, row.contact].filter(Boolean).join('\n') },
    { title: 'Assoc.', width: 64, value: (row) => row.association },
    { title: 'Hacienda / Location', width: 122, value: (row) => [row.hacienda, row.barangay, row.city].filter(Boolean).join('\n') },
    { title: 'Hectarage / Cut', width: 75, value: (row) => `${row.area.toFixed(2)} ha\n${row.progress}% cut` },
    {
      title: 'Cane / LKG/TC',
      width: 84,
      value: (row) => [
        row.netCane === null ? '' : `Net ${row.netCane.toFixed(2)} MT`,
        `Est. ${row.estimatedCane.toLocaleString('en-PH')} MT`,
        row.lkgTc === null ? '' : `LKG/TC ${row.lkgTc.toFixed(3)}`,
      ].filter(Boolean).join('\n'),
    },
    { title: 'Harvest Date / Status', width: 113, value: (row) => [...new Set([row.harvestDate, row.status, row.timeline])].filter(Boolean).join('\n') },
    {
      title: 'Lat. / Long.',
      width: 66,
      value: (row) => row.latitude === null && row.longitude === null
        ? ''
        : [row.latitude?.toFixed(5) ?? '—', row.longitude?.toFixed(5) ?? '—'].join('\n'),
    },
    { title: 'Planter Notes / Remarks', width: 136, value: (row) => row.notes },
  ];

  const canvas = document.createElement('canvas');
  const context = canvas.getContext?.('2d');
  const measure = (value, bold = false) => {
    if (!context) return value.length * fontSize * 0.6;
    context.font = `${bold ? 'bold ' : ''}${fontSize}px Arial`;
    return context.measureText(value).width;
  };

  const pages = [[]];
  let usedHeight = 0;
  for (const row of rows) {
    const cells = columns.map(({ value, width, bold }) =>
      wrapPdfText(value(row), width - 9, (value) => measure(value, bold))
    );
    const lineCount = Math.max(...cells.map((cell) => cell.length));
    let offset = 0;
    while (offset < lineCount) {
      let availableLines = Math.floor((bodyHeight - usedHeight - rowPadding) / lineHeight);
      if (availableLines < 1 || (lineCount <= maxRowLines && lineCount > availableLines)) {
        pages.push([]);
        usedHeight = 0;
        availableLines = maxRowLines;
      }
      const linesOnPage = Math.min(availableLines, lineCount - offset);
      const height = linesOnPage * lineHeight + rowPadding;
      const pageCells = cells.map((cell) => cell.slice(offset, offset + linesOnPage));
      if (offset > 0) {
        pageCells[0] = [String(row.number)];
        if (!pageCells[1].length) pageCells[1] = ['(continued)'];
      }
      pages.at(-1).push({ cells: pageCells, height });
      usedHeight += height;
      offset += linesOnPage;
    }
  }

  const generated = new Date().toLocaleDateString('en-PH', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila',
  });
  const pageStreams = pages.map((page, index) => {
    const cmds = [];
    const text = (value, x, y, size, font, color) => {
      if (value === '') return;
      cmds.push(`BT ${font} ${size} Tf ${color} rg ${x} ${y} Td (${pdfEscapeText(value)}) Tj ET`);
    };
    const rect = (x, y, width, height, color) => {
      cmds.push(`${color} rg ${x} ${y} ${width} ${height} re f`);
    };

    rect(margin, pageH - 58, tableW, 36, '0.024 0.373 0.275');
    rect(margin + 5, pageH - 55, 30, 30, '1 1 1');
    cmds.push(
      `q ${PDF_LOGO_W_PT.toFixed(2)} 0 0 ${PDF_LOGO_H_PT} ${(margin + 5 + (30 - PDF_LOGO_W_PT) / 2).toFixed(2)} ${(pageH - 55 + (30 - PDF_LOGO_H_PT) / 2).toFixed(2)} cm /Im1 Do Q`
    );
    text('HPCO Harvest Profile | Planter Harvest Schedule', margin + 46, pageH - 38, 13, '/F2', '1 1 1');
    text(
      `Generated ${generated}  |  ${rows.length} lots  |  ${totals.area.toFixed(2)} ha  |  Page ${index + 1} of ${pages.length}`,
      margin + 46, pageH - 51, 8.5, '/F1', '0.82 0.98 0.90'
    );

    rect(margin, bodyTop, tableW, headerHeight, '0.059 0.090 0.165');
    let columnX = margin;
    const columnPositions = columns.map(({ title, width }) => {
      const x = columnX + 4;
      text(title, x, tableTop - 16, 7.5, '/F2', '1 1 1');
      columnX += width;
      return x;
    });

    let y = bodyTop;
    for (const [rowIndex, { cells, height }] of page.entries()) {
      const bottom = y - height;
      if (rowIndex % 2) rect(margin, bottom, tableW, height, '0.96 0.97 0.98');
      cells.forEach((lines, col) => {
        lines.forEach((line, i) => {
          text(line, columnPositions[col], y - 12 - i * lineHeight, fontSize, columns[col].bold ? '/F2' : '/F1', '0.06 0.09 0.16');
        });
      });
      cmds.push(`0.88 0.91 0.94 RG 0.5 w ${margin} ${bottom} m ${margin + tableW} ${bottom} l S`);
      y = bottom;
    }

    if (index === pages.length - 1) {
      rect(margin, y - totalsHeight, tableW, totalsHeight, '0.92 0.99 0.96');
      const green = '0.024 0.373 0.275';
      text(totals.planter, columnPositions[1], y - 15, 8, '/F2', green);
      text(`${totals.area.toFixed(2)} ha`, columnPositions[4], y - 15, 8, '/F2', green);
      if (totals.netCane !== null) {
        text(`Net ${totals.netCane.toFixed(2)} MT`, columnPositions[5], y - 10, 8, '/F2', green);
      }
      text(`Est. ${totals.estimatedCane.toLocaleString('en-PH')} MT`, columnPositions[5], y - 20, 8, '/F2', green);
    }

    return cmds.join('\n');
  });

  // Assemble valid PDF-1.4 document
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  const fontRegularId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  );
  const fontBoldId = addObj(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  );

  const logoImageId = addObj(
    `<< /Type /XObject /Subtype /Image /Width ${HPCO_LOGO_W} /Height ${HPCO_LOGO_H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${HPCO_LOGO_JPEG_HEX.length + 1} >>\nstream\n${HPCO_LOGO_JPEG_HEX}>\nendstream`
  );

  const pagesRootId = addObj(''); // placeholder for Pages catalog
  const pageIds = [];

  for (const stream of pageStreams) {
    const contentId = addObj(
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
    );
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesRootId} 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> /XObject << /Im1 ${logoImageId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[pagesRootId - 1] = `<< /Type /Pages /Kids [${pageIds
    .map((id) => `${id} 0 R`)
    .join(' ')}] /Count ${pageIds.length} >>`;

  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesRootId} 0 R >>`);

  let pdfText = '%PDF-1.4\n';
  const offsets = [0];

  objects.forEach((body, idx) => {
    offsets.push(pdfText.length);
    pdfText += `${idx + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = pdfText.length;
  pdfText += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdfText += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  pdfText += `trailer\n<< /Size ${
    objects.length + 1
  } /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const pdfBlob = new Blob([pdfText], { type: 'application/pdf' });
  triggerBlobDownload(pdfBlob, `${baseFilename}.pdf`);
}

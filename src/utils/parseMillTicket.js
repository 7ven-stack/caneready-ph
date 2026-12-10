const LIMITS = { netTons: 500, lkgTc: 10 };
const NET_LABEL = /\b(?:net\s+(?:cane\s+)?(?:weight|wgt|wt|ton(?:ne)?s?|mt)|(?:cane\s+)?net)\b/i;
const YIELD_LABEL = /\b(?:[l1i]k[gs]\s*(?:\/|per|:)?\s*t[c0o]|sugar\s+yield|yield(?:\s*\(?[l1i]kg\s*\/\s*t[c0o]\)?)?|[l1i]kg)\b/i;
const READING = /^\s*[:=|\s-]*\s*(?:\(?\s*(?:MT|ton(?:ne)?s?|[l1i]kg\s*\/\s*tc)\s*\)?\s*[:=|]*\s*)?([0-9Oil]+(?:[.,][0-9Oil]+)*)(?![\p{L}\p{N}])/iu;
const REPORT_ROW = /^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})[^\p{L}\p{N}]+(\d{3,6})[^\p{L}\p{N}]+(\d{5,9})[^\p{L}\p{N}]+\d{1,3}(?!\d)/u;
const REPORT_VALUE = /^[^\p{L}\p{N}+\-]*([0-9OILS]+(?:[.,][0-9OILS]+)?)(?![\p{L}\p{N}])/iu;
const SPREADSHEET_HEADER = /\b[l1i]kg\s*\/\s*t[c0o]\b.*\bnet\s+cane\s*[^\p{L}\p{N}]*ton(?:ne)?s?\b.*\bdate\b/iu;
const SPREADSHEET_ROW = /(?:^|[\s|])(\d+[.,]\d{1,3})[\s|]+(\d+[.,]\d{1,3})[\s|]+(\d{4}-\d{2}-\d{2})\s*\|?\s*$/;

function cleanLines(text) {
  return String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function readMeasurement(line, limit) {
  if (/^\s*[:=|\s]*-\s*[0-9oil]/i.test(line)) return null;
  const match = READING.exec(line);
  if (!match) return null;
  let token = match[1].replace(/o/gi, '0').replace(/[il]/gi, '1');
  if (token.includes(',') && token.includes('.')) {
    const commaIsDecimal = token.lastIndexOf(',') > token.lastIndexOf('.');
    token = commaIsDecimal ? token.replaceAll('.', '').replace(',', '.') : token.replaceAll(',', '');
  } else {
    token = token.replace(',', '.');
  }
  const value = Number(token);
  return Number.isFinite(value) && value > 0 && value <= limit ? value : null;
}

export function parseMillTicket(text, limits = LIMITS) {
  const lines = cleanLines(text);
  const result = { netTons: null, lkgTc: null };
  for (const [field, label] of [['netTons', NET_LABEL], ['lkgTc', YIELD_LABEL]]) {
    for (const [index, line] of lines.entries()) {
      const match = label.exec(line);
      if (!match) continue;
      const following = line.slice(match.index + match[0].length);
      const limit = limits[field] ?? LIMITS[field];
      const value = readMeasurement(following, limit)
        ?? (/^\s*[:=|()\s-]*\s*(?:MT|ton(?:ne)?s?|\/[ ]*TC)?\s*[:=|()\s-]*$/i.test(following)
          ? readMeasurement(lines[index + 1] ?? '', limit) : null);
      if (value !== null) {
        result[field] = value;
        break;
      }
    }
  }
  return result;
}

function readReportColumns(tail) {
  const values = [];
  for (const decimals of [3, 2, 2]) {
    const match = REPORT_VALUE.exec(tail);
    if (!match) return null;
    const token = match[1].replace(/o/gi, '0').replace(/[il]/gi, '1').replace(/s/gi, '5').replace(',', '.');
    // This report prints weight to three decimals and the next two columns to two.
    const value = token.includes('.') ? Number(token)
      : token.length > decimals ? Number(token) / 10 ** decimals : 0;
    if (!(value > 0)) return null;
    values.push(value);
    tail = tail.slice(match[0].length);
  }
  return values;
}

function isReportDate(date) {
  const parsed = new Date(date);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function parseSpreadsheetMillReport(text, limits = LIMITS) {
  const lines = cleanLines(text);
  const header = lines.findIndex((line) => SPREADSHEET_HEADER.test(line));
  if (header === -1) return null;

  return lines.slice(header + 1).flatMap((line, index) => {
    const match = SPREADSHEET_ROW.exec(line);
    if (!match) return [];
    const [, rate, tons, date] = match;
    const lkgTc = readMeasurement(rate, limits.lkgTc ?? LIMITS.lkgTc);
    const netTons = readMeasurement(tons, limits.netTons ?? LIMITS.netTons);
    if (lkgTc === null || netTons === null || !isReportDate(date)) return [];
    return [{ id: `row:${index}`, date, netTons, lkgTc }];
  });
}

// Null identifies a single ticket. An empty array identifies a report with no reliable rows.
export function parseWeeklyMillReport(text, limits = LIMITS) {
  const lines = cleanLines(text);
  const rows = new Map();
  let hasDeliveryTable = /\bweekly\s+report\b/i.test(text)
    || (/\btwoc\b/i.test(text) && /\bnet\s+tons\b/i.test(text));

  for (const line of lines) {
    const match = REPORT_ROW.exec(line);
    if (!match) continue;
    hasDeliveryTable = true;
    const [, month, day, year, car, ticket] = match;
    const date = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
    if (!isReportDate(date)) continue;
    const values = readReportColumns(line.slice(match[0].length));
    if (!values) continue;
    const [netTons, sugar, lkgTc] = values;
    if (netTons > (limits.netTons ?? LIMITS.netTons) || lkgTc > (limits.lkgTc ?? LIMITS.lkgTc)) continue;
    // Cross-check the printed rate against its neighboring columns to catch OCR shifts and misplaced decimals.
    if (Math.abs(sugar / netTons - lkgTc) > 0.005 + 0.005 / netTons) continue;
    const id = date + ':' + ticket;
    if (!rows.has(id)) rows.set(id, { id, date, car, ticket, netTons, lkgTc });
  }

  return hasDeliveryTable ? [...rows.values()] : null;
}

// Remove long table lines that OCR can mistake for digits or punctuation.
export function removeMillReportRules(pixels, width, height) {
  const linePixels = new Uint8Array(width * height);
  const minLength = Math.max(36, Math.round(Math.min(width, height) * 0.035));

  function markRules(lineCount, length, lineStride, step) {
    for (let line = 0; line < lineCount; line++) {
      const offset = line * lineStride;
      let start = -1;
      let lastDark = -1;
      for (let position = 0; position <= length; position++) {
        const pixel = (offset + position * step) * 4;
        if (position < length && pixels[pixel] + pixels[pixel + 1] + pixels[pixel + 2] < 450) {
          if (start < 0) start = position;
          lastDark = position;
        } else if (start >= 0 && (position === length || position - lastDark > 2)) {
          if (lastDark - start + 1 >= minLength) {
            for (let rule = start; rule <= lastDark; rule++) linePixels[offset + rule * step] = 1;
          }
          start = -1;
        }
      }
    }
  }

  markRules(height, width, width, 1);
  markRules(width, height, 1, width);
  for (let index = 0; index < linePixels.length; index++) {
    if (linePixels[index]) {
      const pixel = index * 4;
      pixels[pixel] = pixels[pixel + 1] = pixels[pixel + 2] = 255;
    }
  }
}

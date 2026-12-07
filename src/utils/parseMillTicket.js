const LIMITS = { netTons: 500, lkgTc: 10 };
const NET_LABEL = /\b(?:net\s+(?:cane\s+)?(?:weight|wgt|wt|ton(?:ne)?s?|mt)|(?:cane\s+)?net)\b/i;
const YIELD_LABEL = /\b(?:[l1i]k[gs]\s*(?:\/|per|:)?\s*t[c0o]|sugar\s+yield|yield(?:\s*\(?[l1i]kg\s*\/\s*t[c0o]\)?)?|[l1i]kg)\b/i;
const READING = /^\s*[:=|\s-]*\s*(?:\(?\s*(?:MT|ton(?:ne)?s?|[l1i]kg\s*\/\s*tc)\s*\)?\s*[:=|]*\s*)?([0-9Oil]+(?:[.,][0-9Oil]+)*)(?![\p{L}\p{N}])/iu;
const REPORT_DATE = /^\|?\s*([0-9OIL]{1,2})\s*[/.-]\s*([0-9OIL]{1,2})\s*[/.-]\s*([0-9OIL]{4})(?![\p{L}\p{N}])/iu;
const REPORT_IDS = /^[^\p{L}\p{N}]+([0-9OIL]{3,6})[^\p{L}\p{N}]+([0-9OIL]{5,9})[^\p{L}\p{N}]+[0-9OIL]{1,3}(?![\p{L}\p{N}])/iu;
const REPORT_VALUE = /^[^\p{L}\p{N}+\-]*([0-9OILS]+(?:[.,][0-9OILS]+)?)(?![\p{L}\p{N}])/iu;
const SPREADSHEET_HEADER = /\b[l1i]kg\s*\/\s*t[c0o]\b.*\bnet\s+cane\s*[^\p{L}\p{N}]*ton(?:ne)?s?\b.*\bdate\b/iu;
const SPREADSHEET_DATE = /(?:^|[\s|])(\d{4}-\d{2}-\d{2})\s*\|?\s*$/;
const SPREADSHEET_VALUES = /(?:^|[\s|])([0-9Oil]+[.,][0-9Oil]{1,3})[\s|]+([0-9Oil]+[.,][0-9Oil]{1,3})[\s|]*$/i;
const DELIVERY_ID_PREFIX = 'mill-ticket-';

function correctDigits(token) {
  return token.replace(/o/gi, '0').replace(/[il]/gi, '1');
}

export function isMillDelivery(entry) {
  return entry.id.startsWith(DELIVERY_ID_PREFIX);
}

function cleanLines(text) {
  return String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

function readMeasurement(line, limit) {
  if (/^\s*[:=|\s]*-\s*[0-9oil]/i.test(line)) return null;
  const match = READING.exec(line);
  if (!match) return null;
  let token = correctDigits(match[1]);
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
    const token = correctDigits(match[1]).replace(/s/gi, '5').replace(',', '.');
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

export function parseMillReport(text, limits = LIMITS) {
  const lines = cleanLines(text);
  const header = lines.findIndex((line) => SPREADSHEET_HEADER.test(line));
  if (header === -1) return parseWeeklyMillReport(text, limits);

  const rows = [];
  const occurrences = new Map();
  let rowCount = 0;
  for (const line of lines.slice(header + 1)) {
    const dateMatch = SPREADSHEET_DATE.exec(line);
    if (!dateMatch) continue;
    rowCount += 1;
    const [, date] = dateMatch;
    const values = SPREADSHEET_VALUES.exec(line.slice(0, dateMatch.index));
    if (!values || !isReportDate(date)) continue;
    const lkgTc = readMeasurement(values[1], limits.lkgTc ?? LIMITS.lkgTc);
    const netTons = readMeasurement(values[2], limits.netTons ?? LIMITS.netTons);
    if (lkgTc === null || netTons === null) continue;

    // Spreadsheet rows lack ticket numbers. Keep identical deliveries separate while recognizing repeat scans.
    const key = `${DELIVERY_ID_PREFIX}spreadsheet-${date}-${netTons}-${lkgTc}`;
    const occurrence = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occurrence);
    rows.push({ id: `${key}-${occurrence}`, date, netTons, lkgTc });
  }

  return { rows, rowCount, spreadsheet: true };
}

// Null identifies a single ticket. Keep the number of visible row starts for the scan review.
export function parseWeeklyMillReport(text, limits = LIMITS) {
  const rows = [];
  let rowCount = 0;
  const hasReportHeader = /\bweekly\s+report\b/i.test(text)
    || (/\btwoc\b/i.test(text) && /\bnet\s+tons\b/i.test(text));

  for (const line of cleanLines(text)) {
    const dateMatch = REPORT_DATE.exec(line);
    if (!dateMatch) continue;
    const idsMatch = REPORT_IDS.exec(line.slice(dateMatch[0].length));
    if (!hasReportHeader && !idsMatch) continue;
    rowCount += 1;
    if (!idsMatch) continue;
    const [month, day, year] = dateMatch.slice(1).map(correctDigits);
    const [car, ticket] = idsMatch.slice(1).map(correctDigits);
    const date = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
    if (!isReportDate(date)) continue;
    const values = readReportColumns(line.slice(dateMatch[0].length + idsMatch[0].length));
    if (!values) continue;
    const [netTons, sugar, lkgTc] = values;
    if (netTons > (limits.netTons ?? LIMITS.netTons) || lkgTc > (limits.lkgTc ?? LIMITS.lkgTc)) continue;
    // Cross-check the printed rate against its neighboring columns to catch OCR shifts and misplaced decimals.
    if (Math.abs(sugar / netTons - lkgTc) > 0.005 + 0.005 / netTons) continue;
    const id = DELIVERY_ID_PREFIX + date + '-' + ticket;
    rows.push({ id, date, car, ticket, netTons, lkgTc });
  }

  return hasReportHeader || rowCount ? { rows, rowCount } : null;
}

export function combineMillReports(...reports) {
  // A changed reading in a spreadsheet pass would produce a different ID for the same row.
  // Use the most complete spreadsheet pass as a whole, preferring the detailed pass on ties.
  let spreadsheet = null;
  for (const report of reports) {
    if (report?.spreadsheet && (!spreadsheet || report.rows.length >= spreadsheet.rows.length)) {
      spreadsheet = report;
    }
  }
  if (spreadsheet) {
    const rowCount = Math.max(...reports.filter((report) => report?.spreadsheet).map((report) => report.rowCount));
    return { rows: spreadsheet.rows, hasUnreadRows: rowCount > spreadsheet.rows.length };
  }

  const rows = new Map();
  let rowCount = 0;
  for (const report of reports) {
    if (!report) continue;
    rowCount = Math.max(rowCount, report.rowCount);
    for (const row of report.rows) {
      const previous = rows.get(row.id);
      const conflict = previous && (previous.conflict || previous.car !== row.car
        || previous.netTons !== row.netTons || previous.lkgTc !== row.lkgTc);
      rows.set(row.id, conflict ? { ...previous, conflict: true } : row);
    }
  }
  return {
    rows: [...rows.values()].sort((a, b) => a.id.localeCompare(b.id)),
    hasUnreadRows: rowCount > rows.size,
  };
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

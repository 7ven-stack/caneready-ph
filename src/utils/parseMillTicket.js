const LIMITS = { netTons: 500, lkgTc: 10 };
const NET_LABEL = /\b(?:net\s+(?:cane\s+)?(?:weight|wgt|wt|ton(?:ne)?s?|mt)|(?:cane\s+)?net)\b/i;
const YIELD_LABEL = /\b(?:[l1i]kg\s*(?:\/|per|:)\s*t[c0o]|sugar\s+yield|yield(?:\s*\(?[l1i]kg\s*\/\s*t[c0o]\)?)?|[l1i]kg)\b/i;
const READING = /^\s*[:=|\s-]*\s*(?:\(?\s*(?:MT|ton(?:ne)?s?|[l1i]kg\s*\/\s*tc)\s*\)?\s*[:=|]*\s*)?([0-9Oil]+(?:[.,][0-9Oil]+)*)(?![\p{L}\p{N}])/iu;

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
  const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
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

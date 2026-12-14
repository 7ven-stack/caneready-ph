/**
 * Smart Municipality / City canonicalizer and spelling corrector for sugarcane lots.
 *
 * Handles:
 * - City vs bare-name duplicates ("Silay" + "Silay City" -> "Silay City", "Cadiz" -> "Cadiz City")
 * - Initials & historical aliases ("E.B. Magalona", "EB Magalona", "Saravia" -> "Enrique B. Magalona")
 * - Administrative & province noise ("City of Talisay, Negros Occidental" -> "Talisay City")
 * - Common typos & letter transpositions ("Sialy City", "Silay Ctiy", "E.B. Magallona", "Victorais")
 * - Dynamic stem clustering for unknown non-gazetteer places ("Ormoc" + "Ormoc City" -> "Ormoc City")
 */

const PLACEHOLDER_TOKENS = new Set([
  '',
  '-',
  '--',
  '—',
  'na',
  'n/a',
  'none',
  'null',
  'undefined',
  'unknown',
  'unassigned',
  'tbd',
  'nocity',
]);

/**
 * Official LGU gazetteer: [canonicalDisplayName, aliases[], allowFuzzy]
 * Includes all 13 Cities & 19 Municipalities of Negros Occidental,
 * plus neighboring Negros Oriental & Panay sugarcane mill district LGUs.
 */
const LGU_GAZETTEER = [
  // Negros Occidental — 13 Official Cities
  ['Silay City', ['silay'], true],
  ['Talisay City', ['talisay'], true],
  ['Bacolod City', ['bacolod'], true],
  ['Bacolod City', ['bcd'], false],
  ['Victorias City', ['victorias', 'victoria', 'vicmico'], true],
  ['Cadiz City', ['cadiz'], true],
  ['Sagay City', ['sagay'], true],
  ['Bago City', ['bago'], true],
  ['La Carlota City', ['lacarlota', 'carlota'], true],
  ['Escalante City', ['escalante'], true],
  ['San Carlos City', ['sancarlos', 'stcarlos'], true],
  ['Himamaylan City', ['himamaylan'], true],
  ['Kabankalan City', ['kabankalan', 'kabangkalan'], true],
  ['Sipalay City', ['sipalay'], true],

  // Negros Occidental — 19 Official Municipalities (never append "City")
  [
    'Enrique B. Magalona',
    [
      'enriquebmagalona',
      'enriquemagalona',
      'ebmagalona',
      'emagalona',
      'magalona',
      'saravia',
    ],
    true,
  ],
  ['Enrique B. Magalona', ['ebm'], false],
  ['Manapla', ['manapla'], true],
  ['Murcia', ['murcia', 'mursia'], true],
  ['Salvador Benedicto', ['salvadorbenedicto', 'donsalvadorbenedicto'], true],
  ['Salvador Benedicto', ['dsb'], false],
  ['Calatrava', ['calatrava'], true],
  ['Toboso', ['toboso'], true],
  ['Valladolid', ['valladolid'], true],
  ['Pulupandan', ['pulupandan'], true],
  ['San Enrique', ['sanenrique', 'stenrique'], true],
  ['Pontevedra', ['pontevedra'], true],
  ['Hinigaran', ['hinigaran'], true],
  ['La Castellana', ['lacastellana', 'castellana'], true],
  ['Moises Padilla', ['moisespadilla', 'magallon'], true],
  ['Isabela', ['isabela'], true],
  ['Binalbagan', ['binalbagan'], true],
  ['Ilog', ['ilog'], true],
  ['Cauayan', ['cauayan', 'cawayan'], true],
  ['Candoni', ['candoni'], true],
  ['Hinoba-an', ['hinobaan'], true],

  // Negros Oriental & Panay neighboring sugarcane cities / municipalities
  ['Bais City', ['bais'], true],
  ['Tanjay City', ['tanjay'], true],
  ['Bayawan City', ['bayawan', 'tolong'], true],
  ['Canlaon City', ['canlaon', 'kanlaon'], true],
  ['Guihulngan City', ['guihulngan'], true],
  ['Dumaguete City', ['dumaguete'], true],
  ['Mabinay', ['mabinay'], true],
  ['Manjuyod', ['manjuyod'], true],
  ['Pamplona', ['pamplona'], true],
  ['Santa Catalina', ['santacatalina', 'stacatalina'], true],
  ['Bindoy', ['bindoy'], true],
  ['La Libertad', ['lalibertad'], true],
  ['Vallehermoso', ['vallehermoso'], true],
  ['Passi City', ['passi'], true],
  ['Iloilo City', ['iloilo'], true],
  ['Roxas City', ['roxas'], true],
];

const EXACT_STEM_MAP = new Map();
const FUZZY_CANDIDATES = [];

for (const [canonical, stems, allowFuzzy] of LGU_GAZETTEER) {
  for (const stem of stems) {
    EXACT_STEM_MAP.set(stem, canonical);
    if (allowFuzzy && stem.length >= 4) {
      FUZZY_CANDIDATES.push({ stem, canonical });
    }
  }
}

const LOWERCASE_PARTICLES = new Set(['of', 'de', 'del', 'dela', 'la', 'las', 'los']);

function stripAccents(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function toAlphaNumStem(value) {
  return stripAccents(value).toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Optimal String Alignment (Damerau-Levenshtein) distance:
 * counts single-char insertion, deletion, substitution, or adjacent transposition as 1 edit.
 */
function damerauLevenshtein(a, b) {
  const lenA = a.length;
  const lenB = b.length;
  if (a === b) return 0;
  if (!lenA) return lenB;
  if (!lenB) return lenA;

  const dp = Array.from({ length: lenA + 1 }, () => new Array(lenB + 1).fill(0));
  for (let i = 0; i <= lenA; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lenB; j += 1) dp[0][j] = j;

  for (let i = 1; i <= lenA; i += 1) {
    for (let j = 1; j <= lenB; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = best;
    }
  }
  return dp[lenA][lenB];
}

function formatTitleCase(text) {
  const words = text.trim().replace(/\s+/g, ' ').split(' ');
  return words
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && LOWERCASE_PARTICLES.has(lower)) return lower;
      return lower.replace(/(^|[-'.])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
    })
    .join(' ');
}

const CITY_WORD_RE = /^(?:city|ctiy|ciyt|citi|cityy|cty)$/i;
const MUN_WORD_RE = /^(?:municipality|muncipality|municpality|municipalty|mun\.?)$/i;

function extractCorePlace(raw) {
  let text = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return { core: '', stem: '', hadCityWord: false, hadMunWord: false };

  const compactCheck = stripAccents(text).toLowerCase().replace(/\s+/g, '');
  if (PLACEHOLDER_TOKENS.has(compactCheck) || PLACEHOLDER_TOKENS.has(toAlphaNumStem(text))) {
    return { core: '', stem: '', hadCityWord: false, hadMunWord: false };
  }

  // Remove parenthetical province/region tags like "(Negros Occidental)" or "(Neg. Occ.)".
  text = text.replace(/\((?:[^)]*(?:negros|neg\.?\s*occ|neg\.?\s*or|nir|visayas|philippines)[^)]*)\)/gi, ' ');

  // Remove trailing province/region/country qualifiers.
  text = text.replace(
    /(?:[,\-/]|\s+)\b(?:negros\s+occidental|neg\.?\s*occ\.?|negros\s+oriental|neg\.?\s*or\.?|western\s+visayas|region\s*(?:6|vi)|nir|philippines|ph)\b.*$/i,
    ''
  ).trim();

  // If someone included a barangay/hacienda prefix ("Brgy. E. Lopez, Silay City"), keep the trailing city segment.
  if (text.includes(',')) {
    const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && /^(?:brgy\.?|barangay|hda\.?|hacienda|sitio|purok|zone)\b/i.test(parts[0])) {
      text = parts[parts.length - 1];
    }
  }

  let hadCityWord = false;
  let hadMunWord = false;

  // Strip leading "City of ..." / "Municipality of ..." and trailing "... City" / "... Municipality".
  const leadMatch = text.match(/^([A-Za-z.]+)\s+(?:of\s+)?(.+)$/i);
  if (leadMatch) {
    if (CITY_WORD_RE.test(leadMatch[1])) {
      hadCityWord = true;
      text = leadMatch[2].trim();
    } else if (MUN_WORD_RE.test(leadMatch[1])) {
      hadMunWord = true;
      text = leadMatch[2].trim();
    }
  }

  const tokens = text.split(/\s+/).filter(Boolean);
  while (tokens.length > 1) {
    const last = tokens[tokens.length - 1].replace(/[.,]+$/, '');
    if (CITY_WORD_RE.test(last)) {
      hadCityWord = true;
      tokens.pop();
    } else if (MUN_WORD_RE.test(last)) {
      hadMunWord = true;
      tokens.pop();
    } else {
      break;
    }
  }

  const core = tokens.join(' ').replace(/^[,.\-\s]+|[,.\-\s]+$/g, '');
  const stem = toAlphaNumStem(core);
  if (!stem || PLACEHOLDER_TOKENS.has(stem)) {
    return { core: '', stem: '', hadCityWord: false, hadMunWord: false };
  }

  return { core, stem, hadCityWord, hadMunWord };
}

function findFuzzyGazetteerMatch(stem) {
  const len = stem.length;
  if (len < 4) return null;

  let bestCanonical = null;
  let bestDist = Infinity;
  let secondBestDist = Infinity;

  // Evaluate best edit distance per canonical LGU so multiple aliases of the same LGU don't self-tie.
  const distByCanonical = new Map();
  for (const candidate of FUZZY_CANDIDATES) {
    if (Math.abs(candidate.stem.length - len) > 3) continue;
    const dist = damerauLevenshtein(stem, candidate.stem);
    const prev = distByCanonical.get(candidate.canonical);
    if (prev === undefined || dist < prev) {
      distByCanonical.set(candidate.canonical, dist);
    }
  }

  for (const [canonical, dist] of distByCanonical.entries()) {
    if (dist < bestDist) {
      secondBestDist = bestDist;
      bestDist = dist;
      bestCanonical = canonical;
    } else if (dist < secondBestDist) {
      secondBestDist = dist;
    }
  }

  if (!bestCanonical || bestDist >= secondBestDist) return null;

  if (len === 4) {
    return bestDist === 1 && secondBestDist >= 3 ? bestCanonical : null;
  }
  if (len <= 6) {
    return bestDist <= 1 ? bestCanonical : null;
  }
  if (len === 7) {
    return bestDist <= 1 || (bestDist === 2 && secondBestDist >= 4) ? bestCanonical : null;
  }
  if (len <= 12) {
    return bestDist <= 2 ? bestCanonical : null;
  }
  return bestDist <= 3 ? bestCanonical : null;
}

const singleValueCache = new Map();

/**
 * Returns the canonical Municipality / City display name for a single raw string,
 * or `""` when the input is blank / unassigned.
 */
export function canonicalizeCityName(rawCity) {
  const rawKey = String(rawCity ?? '');
  if (singleValueCache.has(rawKey)) return singleValueCache.get(rawKey);

  const resolved = (() => {
    const { core, stem, hadCityWord, hadMunWord } = extractCorePlace(rawKey);
    if (!stem) return '';

    const exact = EXACT_STEM_MAP.get(stem);
    if (exact) return exact;

    const fuzzy = findFuzzyGazetteerMatch(stem);
    if (fuzzy) return fuzzy;

    const baseTitle = formatTitleCase(core);
    if (hadCityWord && !hadMunWord && !/\bCity$/i.test(baseTitle)) {
      return `${baseTitle} City`;
    }
    return baseTitle;
  })();

  if (singleValueCache.size > 2000) singleValueCache.clear();
  singleValueCache.set(rawKey, resolved);
  return resolved;
}

/**
 * Builds a dataset-aware resolver across an array of lots (or raw city values).
 * In addition to gazetteer & spelling correction, dynamically merges unknown places
 * that appear both with and without "City" (e.g. "Ormoc" + "Ormoc City" -> "Ormoc City")
 * or rare 1-edit typos of a frequent non-gazetteer city in the same dataset.
 */
export function buildDatasetCityResolver(lotsOrValues = []) {
  const rawCounts = new Map();
  for (const item of lotsOrValues) {
    const raw = typeof item === 'string' ? item : String(item?.city ?? '');
    rawCounts.set(raw, (rawCounts.get(raw) || 0) + 1);
  }

  const unknownClusters = new Map();
  const preliminaryMap = new Map();

  for (const [raw, count] of rawCounts.entries()) {
    const canonical = canonicalizeCityName(raw);
    preliminaryMap.set(raw, canonical);
    if (!canonical) continue;

    const { stem, hadCityWord } = extractCorePlace(raw);
    const isGazetteerKnown = EXACT_STEM_MAP.has(stem) || Boolean(findFuzzyGazetteerMatch(stem));
    if (isGazetteerKnown || !stem) continue;

    if (!unknownClusters.has(stem)) {
      unknownClusters.set(stem, {
        stem,
        totalCount: 0,
        hasCityVariant: false,
        labelCounts: new Map(),
      });
    }
    const cluster = unknownClusters.get(stem);
    cluster.totalCount += count;
    if (hadCityWord || /\bCity$/i.test(canonical)) cluster.hasCityVariant = true;
    cluster.labelCounts.set(canonical, (cluster.labelCounts.get(canonical) || 0) + count);
  }

  // Pick best label per unknown stem cluster (preferring "<Name> City" if any lot specified City).
  const stemToLabel = new Map();
  const clusters = [...unknownClusters.values()];
  for (const cluster of clusters) {
    let bestLabel = '';
    let bestCount = -1;
    for (const [label, count] of cluster.labelCounts.entries()) {
      const bonus = cluster.hasCityVariant && /\bCity$/i.test(label) ? 1e6 : 0;
      if (count + bonus > bestCount) {
        bestCount = count + bonus;
        bestLabel = label;
      }
    }
    if (cluster.hasCityVariant && bestLabel && !/\bCity$/i.test(bestLabel)) {
      bestLabel = `${bestLabel} City`;
    }
    stemToLabel.set(cluster.stem, bestLabel);
  }

  // Merge rare 1-edit unknown typo stems into dominant unknown stems in the same dataset.
  for (const minor of clusters) {
    if (minor.stem.length < 5 || minor.totalCount > 2) continue;
    let matchStem = null;
    let ambiguous = false;
    for (const major of clusters) {
      if (major.stem === minor.stem || major.totalCount < 3) continue;
      if (damerauLevenshtein(minor.stem, major.stem) === 1) {
        if (matchStem) {
          ambiguous = true;
          break;
        }
        matchStem = major.stem;
      }
    }
    if (matchStem && !ambiguous) {
      stemToLabel.set(minor.stem, stemToLabel.get(matchStem));
    }
  }

  const finalMap = new Map();
  for (const [raw, canonical] of preliminaryMap.entries()) {
    if (!canonical) {
      finalMap.set(raw, '');
      continue;
    }
    const { stem } = extractCorePlace(raw);
    finalMap.set(raw, stemToLabel.get(stem) || canonical);
  }

  return (rawCity) => {
    const key = String(rawCity ?? '');
    return finalMap.has(key) ? finalMap.get(key) : canonicalizeCityName(key);
  };
}

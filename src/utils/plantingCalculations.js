import { computeCentroidLatLng, computePolygonAreaHa } from './caneCalculations.js';

export const PLANTING_TO_HARVEST_MONTHS = 12;

/**
 * Single-hue teal ramp for newly planted field age bands.
 * Kept visually distinct from the 6 harvest status colors (orange, amber, blue,
 * purple, green, pink) in src/utils/statusColors.js.
 */
export const PLANTING_AGE_BANDS = [
  {
    key: '0-3',
    label: '0–2 mo · Newly planted',
    shortLabel: '0–2 mo',
    minMonths: 0,
    maxMonths: 2,
    fill: '#5eead4',
    stroke: '#f0fdfa',
    light: { fill: '#5eead4', stroke: '#0f766e' },
    dark: { fill: '#99f6e4', stroke: '#f0fdfa' },
    dotClass: 'bg-teal-300 dark:bg-teal-200',
    badgeClass:
      'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 border-teal-200 dark:border-teal-800',
  },
  {
    key: '3-6',
    label: '3–5 mo · Vegetative',
    shortLabel: '3–5 mo',
    minMonths: 3,
    maxMonths: 5,
    fill: '#2dd4bf',
    stroke: '#ccfbf1',
    light: { fill: '#2dd4bf', stroke: '#115e59' },
    dark: { fill: '#2dd4bf', stroke: '#f0fdfa' },
    dotClass: 'bg-teal-400 dark:bg-teal-400',
    badgeClass:
      'bg-teal-100/80 dark:bg-teal-900/60 text-teal-900 dark:text-teal-100 border-teal-300 dark:border-teal-700',
  },
  {
    key: '6-9',
    label: '6–8 mo · Grand growth',
    shortLabel: '6–8 mo',
    minMonths: 6,
    maxMonths: 8,
    fill: '#0d9488',
    stroke: '#ccfbf1',
    light: { fill: '#0d9488', stroke: '#042f2e' },
    dark: { fill: '#14b8a6', stroke: '#ccfbf1' },
    dotClass: 'bg-teal-600 dark:bg-teal-500',
    badgeClass:
      'bg-teal-100 dark:bg-teal-900/80 text-teal-950 dark:text-teal-100 border-teal-400 dark:border-teal-600',
  },
  {
    key: '9+',
    label: '9+ mo · Maturing / Ready',
    shortLabel: '9+ mo',
    minMonths: 9,
    maxMonths: Infinity,
    fill: '#0f766e',
    stroke: '#5eead4',
    light: { fill: '#0f766e', stroke: '#ccfbf1' },
    dark: { fill: '#0f766e', stroke: '#5eead4' },
    dotClass: 'bg-teal-700 dark:bg-teal-700',
    badgeClass:
      'bg-teal-200/80 dark:bg-teal-950 text-teal-950 dark:text-teal-50 border-teal-500 dark:border-teal-500',
  },
  {
    key: 'no-date',
    label: 'No date · Needs review',
    shortLabel: 'No date',
    minMonths: null,
    maxMonths: null,
    fill: '#94a3b8',
    stroke: '#f8fafc',
    light: { fill: '#64748b', stroke: '#f8fafc' },
    dark: { fill: '#94a3b8', stroke: '#f8fafc' },
    dotClass: 'bg-slate-500 dark:bg-slate-400',
    badgeClass:
      'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600',
  },
];

const AGE_BAND_MAP = new Map(PLANTING_AGE_BANDS.map((band) => [band.key, band]));

function parseIsoDateParts(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return {
      year: value.getFullYear(),
      month: value.getMonth() + 1,
      day: value.getDate(),
    };
  }
  const str = String(value).trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const maxDay = new Date(year, month, 0).getDate();
  if (day > maxDay) return null;
  return { year, month, day };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Whole calendar months elapsed since plantingDate as of today.
 * Handles month-end dates accurately (e.g., Jan 31 -> Feb 28 counts as 1 full month).
 */
export function ageInMonths(plantingDate, today = new Date()) {
  const planted = parseIsoDateParts(plantingDate);
  const ref = parseIsoDateParts(today);
  if (!planted || !ref) return null;

  let months = (ref.year - planted.year) * 12 + (ref.month - planted.month);
  const daysInRefMonth = new Date(ref.year, ref.month, 0).getDate();
  const anniversaryDay = Math.min(planted.day, daysInRefMonth);
  if (ref.day < anniversaryDay) {
    months -= 1;
  }
  return Math.max(0, months);
}

/**
 * Computes default expected harvest date = plantingDate + PLANTING_TO_HARVEST_MONTHS.
 * Clamps day to target month length (e.g., 2024-02-29 + 12m -> 2025-02-28).
 */
export function expectedHarvestDate(plantingDate, monthsToAdd = PLANTING_TO_HARVEST_MONTHS) {
  const planted = parseIsoDateParts(plantingDate);
  if (!planted) return null;

  const totalMonths = planted.month - 1 + monthsToAdd;
  const year = planted.year + Math.floor(totalMonths / 12);
  const month = ((totalMonths % 12) + 12) % 12 + 1;
  const maxDay = new Date(year, month, 0).getDate();
  const day = Math.min(planted.day, maxDay);
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Maps an age in whole months to its age-band descriptor ('0-3', '3-6', '6-9', '9+', 'no-date').
 */
export function ageBand(months) {
  if (months == null || months === '') return AGE_BAND_MAP.get('no-date');
  const m = Number(months);
  if (!Number.isFinite(m)) return AGE_BAND_MAP.get('no-date');
  if (m < 3) return AGE_BAND_MAP.get('0-3');
  if (m < 6) return AGE_BAND_MAP.get('3-6');
  if (m < 9) return AGE_BAND_MAP.get('6-9');
  return AGE_BAND_MAP.get('9+');
}

export function getAgeBandByKey(key) {
  return AGE_BAND_MAP.get(key) || AGE_BAND_MAP.get('no-date');
}

/**
 * Optional legend mode driven by months remaining until expected harvest.
 * Shares the same distinct teal ramp as PLANTING_AGE_BANDS, ordered from
 * soonest expected harvest (darkest) to earliest growth stage (lightest).
 */
export const PLANTING_HARVEST_HORIZON_BANDS = [
  {
    key: 'due-soon',
    label: '0–3 mo to harvest',
    shortLabel: '≤3 mo left',
    minMonths: -Infinity,
    maxMonths: 2,
    fill: '#134e4a',
    stroke: '#5eead4',
    light: { fill: '#134e4a', stroke: '#ccfbf1' },
    dark: { fill: '#115e59', stroke: '#5eead4' },
    dotClass: 'bg-teal-900 dark:bg-teal-600',
    badgeClass:
      'bg-teal-200/80 dark:bg-teal-950 text-teal-950 dark:text-teal-50 border-teal-500 dark:border-teal-500',
  },
  {
    key: 'mid-horizon',
    label: '3–6 mo to harvest',
    shortLabel: '3–6 mo left',
    minMonths: 3,
    maxMonths: 5,
    fill: '#0f766e',
    stroke: '#99f6e4',
    light: { fill: '#0f766e', stroke: '#042f2e' },
    dark: { fill: '#0d9488', stroke: '#99f6e4' },
    dotClass: 'bg-teal-700 dark:bg-teal-500',
    badgeClass:
      'bg-teal-100 dark:bg-teal-900/80 text-teal-950 dark:text-teal-100 border-teal-400 dark:border-teal-600',
  },
  {
    key: 'growing',
    label: '6–9 mo to harvest',
    shortLabel: '6–9 mo left',
    minMonths: 6,
    maxMonths: 8,
    fill: '#14b8a6',
    stroke: '#ccfbf1',
    light: { fill: '#14b8a6', stroke: '#115e59' },
    dark: { fill: '#2dd4bf', stroke: '#ccfbf1' },
    dotClass: 'bg-teal-500 dark:bg-teal-400',
    badgeClass:
      'bg-teal-100/80 dark:bg-teal-900/60 text-teal-900 dark:text-teal-100 border-teal-300 dark:border-teal-700',
  },
  {
    key: 'early',
    label: '9+ mo to harvest',
    shortLabel: '9+ mo left',
    minMonths: 9,
    maxMonths: Infinity,
    fill: '#5eead4',
    stroke: '#ccfbf1',
    light: { fill: '#5eead4', stroke: '#0f766e' },
    dark: { fill: '#99f6e4', stroke: '#ccfbf1' },
    dotClass: 'bg-teal-300 dark:bg-teal-300',
    badgeClass:
      'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 border-teal-200 dark:border-teal-800',
  },
  {
    key: 'no-date',
    label: 'No planting date',
    shortLabel: 'No date',
    minMonths: null,
    maxMonths: null,
    fill: '#94a3b8',
    stroke: '#e2e8f0',
    light: { fill: '#64748b', stroke: '#f8fafc' },
    dark: { fill: '#94a3b8', stroke: '#e2e8f0' },
    dotClass: 'bg-slate-400 dark:bg-slate-400',
    badgeClass:
      'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600',
  },
];

const HORIZON_BAND_MAP = new Map(
  PLANTING_HARVEST_HORIZON_BANDS.map((band) => [band.key, band])
);

export const PLANTING_LEGEND_CONFIG = {
  age: {
    mode: 'age',
    label: 'Status Legend',
    subtitle: 'By planting age',
    bands: PLANTING_AGE_BANDS,
  },
  expectedHarvest: {
    mode: 'expectedHarvest',
    label: 'Status Legend',
    subtitle: 'Months to expected harvest',
    bands: PLANTING_HARVEST_HORIZON_BANDS,
  },
};

/**
 * Whole months remaining from `today` until `targetDate` (clamped at 0 if due/past).
 */
export function monthsUntilExpectedHarvest(targetDate, today = new Date()) {
  if (!targetDate) return null;
  const elapsed = ageInMonths(today, targetDate);
  if (elapsed == null) return null;
  return Math.max(0, elapsed);
}

export function harvestHorizonBand(monthsRemaining) {
  if (monthsRemaining == null || monthsRemaining === '') return HORIZON_BAND_MAP.get('no-date');
  const m = Number(monthsRemaining);
  if (!Number.isFinite(m)) return HORIZON_BAND_MAP.get('no-date');
  if (m >= 9) return HORIZON_BAND_MAP.get('early');
  if (m >= 6) return HORIZON_BAND_MAP.get('growing');
  if (m >= 3) return HORIZON_BAND_MAP.get('mid-horizon');
  return HORIZON_BAND_MAP.get('due-soon');
}

export function getPlantingLegendConfig(mode = 'age') {
  return PLANTING_LEGEND_CONFIG[mode] || PLANTING_LEGEND_CONFIG.age;
}

export function getFieldLegendBand(field, mode = 'age') {
  if (mode === 'expectedHarvest') {
    return field?.horizonBand || harvestHorizonBand(field?.monthsToExpectedHarvest);
  }
  return field?.ageBand || getAgeBandByKey(field?.ageBandKey);
}

/**
 * Reuses computePolygonAreaHa from caneCalculations.js (read-only) for single
 * or multi-ring Leaflet [lat, lng] coordinates.
 */
export function computePlantingFieldAreaHa(coordinates = null, multiCoordinates = null) {
  if (Array.isArray(multiCoordinates) && multiCoordinates.length > 0) {
    let total = 0;
    for (const ring of multiCoordinates) {
      total += computePolygonAreaHa(ring);
    }
    return Number(total.toFixed(2));
  }
  if (Array.isArray(coordinates) && coordinates.length >= 3) {
    return computePolygonAreaHa(coordinates);
  }
  return 0;
}

export function computePlantingFieldCentroid(coordinates = null, latitude = null, longitude = null) {
  return computeCentroidLatLng({ coordinates, latitude, longitude });
}

/**
 * Whole calendar days from `today` until `targetDate` (negative if already past).
 */
export function daysUntilExpectedHarvest(targetDate, today = new Date()) {
  const target = parseIsoDateParts(targetDate);
  const ref = parseIsoDateParts(today);
  if (!target || !ref) return null;
  const targetUtc = Date.UTC(target.year, target.month - 1, target.day);
  const refUtc = Date.UTC(ref.year, ref.month - 1, ref.day);
  return Math.round((targetUtc - refUtc) / 86400000);
}

/**
 * Summary KPIs for the Planting Table view:
 * total fields, total ha, average crop age (months), and due-in-30/60/90d buckets.
 */
export function computePlantingTableKpis(fields = [], today = new Date()) {
  const list = Array.isArray(fields) ? fields : [];
  let totalHa = 0;
  let ageSum = 0;
  let datedCount = 0;
  const buckets = {
    DUE_30: { count: 0, ha: 0 },
    DUE_60: { count: 0, ha: 0 },
    DUE_90: { count: 0, ha: 0 },
  };

  for (const field of list) {
    const ha = Number(field?.areaHa) || 0;
    totalHa += ha;

    const months =
      field?.ageMonths != null ? Number(field.ageMonths) : ageInMonths(field?.plantingDate, today);
    if (months != null && Number.isFinite(months)) {
      ageSum += months;
      datedCount += 1;
    }

    const days =
      field?.daysToExpectedHarvest != null
        ? Number(field.daysToExpectedHarvest)
        : daysUntilExpectedHarvest(field?.expectedHarvestDate, today);
    if (days != null && Number.isFinite(days)) {
      if (days <= 30) {
        buckets.DUE_30.count += 1;
        buckets.DUE_30.ha += ha;
      } else if (days <= 60) {
        buckets.DUE_60.count += 1;
        buckets.DUE_60.ha += ha;
      } else if (days <= 90) {
        buckets.DUE_90.count += 1;
        buckets.DUE_90.ha += ha;
      }
    }
  }

  const pct = (ha) => (totalHa > 0 ? Number(((ha / totalHa) * 100).toFixed(1)) : 0);

  return {
    totalFields: list.length,
    totalHa: Number(totalHa.toFixed(2)),
    datedCount,
    avgAgeMonths: datedCount > 0 ? Number((ageSum / datedCount).toFixed(1)) : null,
    due30: { count: buckets.DUE_30.count, ha: Number(buckets.DUE_30.ha.toFixed(2)), pct: pct(buckets.DUE_30.ha) },
    due60: { count: buckets.DUE_60.count, ha: Number(buckets.DUE_60.ha.toFixed(2)), pct: pct(buckets.DUE_60.ha) },
    due90: { count: buckets.DUE_90.count, ha: Number(buckets.DUE_90.ha.toFixed(2)), pct: pct(buckets.DUE_90.ha) },
  };
}

export function evaluatePlantingField(field, today = new Date()) {
  const months = ageInMonths(field.plantingDate, today);
  const band = ageBand(months);
  const autoExpected = expectedHarvestDate(field.plantingDate);
  const resolvedExpected = field.expectedHarvestDate || autoExpected || null;
  const monthsToExpected = monthsUntilExpectedHarvest(resolvedExpected, today);
  const daysToExpected = daysUntilExpectedHarvest(resolvedExpected, today);
  const hBand = harvestHorizonBand(monthsToExpected);
  const areaHa =
    Number.isFinite(Number(field.areaHa)) && Number(field.areaHa) > 0
      ? Number(Number(field.areaHa).toFixed(2))
      : computePlantingFieldAreaHa(field.coordinates, field.multiCoordinates);

  return {
    ...field,
    areaHa,
    ageMonths: months,
    ageBandKey: band.key,
    ageBand: band,
    expectedHarvestDate: resolvedExpected,
    expectedHarvestEdited: Boolean(field.expectedHarvestEdited),
    monthsToExpectedHarvest: monthsToExpected,
    daysToExpectedHarvest: daysToExpected,
    horizonBandKey: hBand.key,
    horizonBand: hBand,
  };
}

function normalizePlaceToken(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function formatPlaceDisplay(raw) {
  const cleaned = normalizePlaceToken(raw);
  if (!cleaned) return '';
  if (cleaned === cleaned.toLowerCase() || cleaned === cleaned.toUpperCase()) {
    return cleaned
      .toLowerCase()
      .replace(/(^|[\s.-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
  }
  return cleaned;
}

function normalizeBarangayForGrouping(rawBarangay) {
  const cleaned = normalizePlaceToken(rawBarangay);
  if (!cleaned) {
    return { key: 'all brgy.', display: 'All Brgy.' };
  }
  const body = normalizePlaceToken(cleaned.replace(/^(?:brgy\.?|barangay)[,\s]*/i, ''));
  if (!body) {
    return { key: 'all brgy.', display: 'All Brgy.' };
  }
  return {
    key: `brgy. ${body.toLowerCase()}`,
    display: `Brgy. ${formatPlaceDisplay(body)}`,
  };
}

function isLegacyKmlFolderName(raw) {
  const text = normalizePlaceToken(raw);
  if (!text) return false;
  return /^\d{1,2}\s*[-–]\s*/.test(text) || /\(\s*\d+\s+plots?\b/i.test(text) || /\bdays?\s+old\b/i.test(text);
}

export function isPlantingFieldNeedsReview(field) {
  if (!field) return true;
  const rawCity = normalizePlaceToken(field.city);
  const rawBrgy = normalizePlaceToken(field.barangay);
  const rawPlanter = normalizePlaceToken(field.planterName);
  const rawHacienda = normalizePlaceToken(field.hacienda);
  const hasDate = Boolean(parseIsoDateParts(field.plantingDate));
  if (!rawCity || !rawBrgy || !rawPlanter || !hasDate) return true;
  if (isLegacyKmlFolderName(rawHacienda)) return true;
  return false;
}

export function groupPlantingFieldsForSidebar(fields = []) {
  const cityMap = new Map();
  const needsReviewFields = [];

  for (const field of fields || []) {
    if (!field) continue;
    if (isPlantingFieldNeedsReview(field)) {
      needsReviewFields.push(field);
      continue;
    }
    const rawCity = normalizePlaceToken(field.city);
    const cityKey = `city:${rawCity.toLowerCase()}`;
    const cityName = formatPlaceDisplay(rawCity);
    const brgy = normalizeBarangayForGrouping(field.barangay);
    const brgyKey = `${cityKey}|${brgy.key}`;

    if (!cityMap.has(cityKey)) {
      cityMap.set(cityKey, {
        key: cityKey,
        name: cityName,
        isCityGroup: true,
        subMap: new Map(),
        fields: [],
      });
    }
    const cityEntry = cityMap.get(cityKey);
    cityEntry.fields.push(field);
    if (!cityEntry.subMap.has(brgyKey)) {
      cityEntry.subMap.set(brgyKey, {
        key: brgyKey,
        name: brgy.display,
        fields: [],
      });
    }
    cityEntry.subMap.get(brgyKey).fields.push(field);
  }

  const sumHa = (list) =>
    Number(list.reduce((sum, f) => sum + (Number(f.areaHa) || 0), 0).toFixed(2));

  const groups = Array.from(cityMap.values())
    .map((entry) => ({
      key: entry.key,
      name: entry.name,
      isCityGroup: true,
      isNeedsReview: false,
      fields: entry.fields,
      totalHa: sumHa(entry.fields),
      subgroups: Array.from(entry.subMap.values())
        .map((sub) => ({
          key: sub.key,
          name: sub.name,
          fields: sub.fields,
          totalHa: sumHa(sub.fields),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (needsReviewFields.length > 0) {
    groups.push({
      key: 'needs-review',
      name: 'Needs review',
      isCityGroup: false,
      isNeedsReview: true,
      fields: needsReviewFields,
      totalHa: sumHa(needsReviewFields),
      subgroups: [],
    });
  }

  return groups;
}

export function matchesPlantingFieldQuery(field, rawQuery = '') {
  if (!field) return false;
  const cleaned = String(rawQuery || '')
    .trim()
    .toLowerCase()
    .replace(/,/g, ' ');
  if (!cleaned) return true;
  const tokens = cleaned
    .split(/\s+/)
    .map((tok) => tok.replace(/^brgy\.?$/, 'barangay'))
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const brgyRaw = String(field.barangay || '').trim();
  const brgyAlias = brgyRaw ? `barangay brgy ${brgyRaw}` : '';
  const coordStr =
    Number.isFinite(field.latitude) && Number.isFinite(field.longitude)
      ? `${field.latitude.toFixed(5)} ${field.longitude.toFixed(5)} ${field.latitude.toFixed(3)} ${field.longitude.toFixed(3)}`
      : '';
  const hay = `${field.id || ''} ${field.planterName || ''} ${field.hacienda || ''} ${field.variety || ''} ${brgyAlias} ${field.city || ''} ${coordStr}`
    .toLowerCase();
  return tokens.every((tok) => hay.includes(tok));
}

export function findMatchingPlantingFields(fields = [], rawQuery = '') {
  const q = String(rawQuery || '').trim();
  if (!q) return [];
  return (fields || []).filter((field) => matchesPlantingFieldQuery(field, q));
}

export function findMatchingPlantingField(fields = [], rawQuery = '') {
  return findMatchingPlantingFields(fields, rawQuery)[0] || null;
}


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
    label: '0–3 months',
    shortLabel: '0–3 mo',
    minMonths: 0,
    maxMonths: 2,
    fill: '#5eead4',
    stroke: '#ccfbf1',
    light: { fill: '#5eead4', stroke: '#0f766e' },
    dark: { fill: '#99f6e4', stroke: '#ccfbf1' },
    dotClass: 'bg-teal-300 dark:bg-teal-300',
    badgeClass:
      'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 border-teal-200 dark:border-teal-800',
  },
  {
    key: '3-6',
    label: '3–6 months',
    shortLabel: '3–6 mo',
    minMonths: 3,
    maxMonths: 5,
    fill: '#14b8a6',
    stroke: '#ccfbf1',
    light: { fill: '#14b8a6', stroke: '#115e59' },
    dark: { fill: '#2dd4bf', stroke: '#ccfbf1' },
    dotClass: 'bg-teal-500 dark:bg-teal-400',
    badgeClass:
      'bg-teal-100/80 dark:bg-teal-900/60 text-teal-900 dark:text-teal-100 border-teal-300 dark:border-teal-700',
  },
  {
    key: '6-9',
    label: '6–9 months',
    shortLabel: '6–9 mo',
    minMonths: 6,
    maxMonths: 8,
    fill: '#0f766e',
    stroke: '#99f6e4',
    light: { fill: '#0f766e', stroke: '#042f2e' },
    dark: { fill: '#0d9488', stroke: '#99f6e4' },
    dotClass: 'bg-teal-700 dark:bg-teal-500',
    badgeClass:
      'bg-teal-100 dark:bg-teal-900/80 text-teal-950 dark:text-teal-100 border-teal-400 dark:border-teal-600',
  },
  {
    key: '9+',
    label: '9+ months',
    shortLabel: '9+ mo',
    minMonths: 9,
    maxMonths: Infinity,
    fill: '#134e4a',
    stroke: '#5eead4',
    light: { fill: '#134e4a', stroke: '#ccfbf1' },
    dark: { fill: '#115e59', stroke: '#5eead4' },
    dotClass: 'bg-teal-900 dark:bg-teal-600',
    badgeClass:
      'bg-teal-200/80 dark:bg-teal-950 text-teal-950 dark:text-teal-50 border-teal-500 dark:border-teal-500',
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
 * Maps an age in whole months to its age-band descriptor ('0-3', '3-6', '6-9', '9+').
 */
export function ageBand(months) {
  const m = Number(months);
  if (!Number.isFinite(m) || m < 3) return AGE_BAND_MAP.get('0-3');
  if (m < 6) return AGE_BAND_MAP.get('3-6');
  if (m < 9) return AGE_BAND_MAP.get('6-9');
  return AGE_BAND_MAP.get('9+');
}

export function getAgeBandByKey(key) {
  return AGE_BAND_MAP.get(key) || AGE_BAND_MAP.get('0-3');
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

export function evaluatePlantingField(field, today = new Date()) {
  const months = ageInMonths(field.plantingDate, today);
  const band = ageBand(months);
  const autoExpected = expectedHarvestDate(field.plantingDate);
  const resolvedExpected = field.expectedHarvestDate || autoExpected || null;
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
  };
}


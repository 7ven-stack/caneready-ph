import { getCanonicalStatusBucket, getKpiStatusBucket } from './caneCalculations.js';

/**
 * Single source of truth for harvest status colors across the app.
 * Reuses getKpiStatusBucket / getCanonicalStatusBucket from caneCalculations.js.
 *
 * Unified 7-bucket palette (light/dark text shades adjusted for WCAG AA contrast):
 * - Partial cut           : Orange  (#f97316)
 * - Ongoing (0% cut)      : Rose    (#e11d48 / #fb7185 dark)
 * - Harvest due (<=7d)    : Amber   (#eab308)
 * - Upcoming (8-30d)      : Blue    (#3b82f6)
 * - Planned later (>30d)  : Purple  (#a855f7)
 * - Fully harvested       : Green   (#10b981)
 * - No date set           : Slate   (#64748b / #94a3b8 dark)
 */
const PARTIALLY_HARVESTED = {
  key: 'Partially Harvested',
  label: 'Partial cut',
  cssVar: '--cr-status-partial',
  light: {
    solid: '#f97316',
    softBg: '#fff7ed',
    border: '#fdba74',
    text: '#9a3412',
  },
  dark: {
    solid: '#fb923c',
    softBg: 'rgba(154, 52, 18, 0.35)',
    border: '#9a3412',
    text: '#fed7aa',
  },
  map: {
    fill: '#f97316',
    stroke: '#ffedd5',
  },
  bar: 'bg-orange-500 dark:bg-orange-400',
  dot: 'bg-orange-500 dark:bg-orange-400',
  bellBadge: 'bg-orange-600 text-slate-50 dark:bg-orange-400 dark:text-slate-950',
  badge:
    'bg-orange-50 dark:bg-orange-950/70 text-orange-800 dark:text-orange-200 border-orange-300 dark:border-orange-800',
  icon: 'text-orange-700 dark:text-orange-300',
  text: 'text-orange-800 dark:text-orange-200',
  chip: 'bg-orange-100 text-orange-800 dark:bg-orange-900/70 dark:text-orange-200',
  cardTint:
    'border-orange-200 bg-gradient-to-r from-orange-50 to-slate-50 dark:border-orange-900 dark:from-orange-950/60 dark:to-slate-900',
};

const HARVEST_ONGOING = {
  key: 'Harvest Ongoing',
  label: 'Ongoing',
  cssVar: '--cr-status-ongoing',
  light: {
    solid: '#e11d48',
    softBg: '#fff1f2',
    border: '#fda4af',
    text: '#be123c',
  },
  dark: {
    solid: '#fb7185',
    softBg: 'rgba(159, 18, 57, 0.35)',
    border: '#9f1239',
    text: '#fda4af',
  },
  map: {
    fill: '#e11d48',
    stroke: '#ffe4e6',
  },
  bar: 'bg-rose-600 dark:bg-rose-400',
  dot: 'bg-rose-600 dark:bg-rose-400',
  bellBadge: 'bg-rose-600 text-slate-50 dark:bg-rose-400 dark:text-slate-950',
  badge:
    'bg-rose-50 dark:bg-rose-950/70 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-800',
  icon: 'text-rose-700 dark:text-rose-300',
  text: 'text-rose-800 dark:text-rose-200',
  chip: 'bg-rose-100 text-rose-800 dark:bg-rose-900/70 dark:text-rose-200',
  cardTint:
    'border-rose-200 bg-gradient-to-r from-rose-50 to-slate-50 dark:border-rose-900 dark:from-rose-950/60 dark:to-slate-900',
};

const HARVEST_DUE = {
  key: 'Harvest Due',
  label: 'Harvest due (≤7d)',
  cssVar: '--cr-status-due',
  light: {
    solid: '#eab308',
    softBg: '#fefce8',
    border: '#fde047',
    text: '#854d0e',
  },
  dark: {
    solid: '#facc15',
    softBg: 'rgba(133, 77, 14, 0.38)',
    border: '#854d0e',
    text: '#fef08a',
  },
  map: {
    fill: '#eab308',
    stroke: '#fef08a',
  },
  bar: 'bg-yellow-500 dark:bg-yellow-400',
  dot: 'bg-yellow-500 dark:bg-yellow-400',
  bellBadge: 'bg-yellow-500 text-slate-950 dark:bg-yellow-400 dark:text-slate-950',
  badge:
    'bg-yellow-50 dark:bg-yellow-950/70 text-yellow-800 dark:text-yellow-200 border-yellow-300 dark:border-yellow-800',
  icon: 'text-yellow-700 dark:text-yellow-300',
  text: 'text-yellow-800 dark:text-yellow-200',
  chip: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/70 dark:text-yellow-200',
  cardTint:
    'border-yellow-300 bg-gradient-to-r from-yellow-50 to-slate-50 dark:border-yellow-800/80 dark:from-yellow-950/60 dark:to-slate-900',
};

const UPCOMING = {
  key: 'Upcoming',
  label: 'Upcoming (8–30d)',
  cssVar: '--cr-status-upcoming',
  light: {
    solid: '#3b82f6',
    softBg: '#eff6ff',
    border: '#93c5fd',
    text: '#1e40af',
  },
  dark: {
    solid: '#60a5fa',
    softBg: 'rgba(30, 64, 175, 0.35)',
    border: '#1e40af',
    text: '#bfdbfe',
  },
  map: {
    fill: '#3b82f6',
    stroke: '#dbeafe',
  },
  bar: 'bg-blue-500 dark:bg-blue-400',
  dot: 'bg-blue-500 dark:bg-blue-400',
  bellBadge: 'bg-blue-600 text-slate-50 dark:bg-blue-400 dark:text-slate-950',
  badge:
    'bg-blue-50 dark:bg-blue-950/70 text-blue-800 dark:text-blue-200 border-blue-300 dark:border-blue-800',
  icon: 'text-blue-700 dark:text-blue-300',
  text: 'text-blue-800 dark:text-blue-200',
  chip: 'bg-blue-100 text-blue-800 dark:bg-blue-900/70 dark:text-blue-200',
  cardTint:
    'border-blue-200 bg-gradient-to-r from-blue-50 to-slate-50 dark:border-blue-900 dark:from-blue-950/60 dark:to-slate-900',
};

const PLANNED_LATER = {
  key: 'Planned Later',
  label: 'Planned later (>30d)',
  cssVar: '--cr-status-planned',
  light: {
    solid: '#a855f7',
    softBg: '#faf5ff',
    border: '#d8b4fe',
    text: '#6b21a8',
  },
  dark: {
    solid: '#c084fc',
    softBg: 'rgba(107, 33, 168, 0.35)',
    border: '#7e22ce',
    text: '#e9d5ff',
  },
  map: {
    fill: '#a855f7',
    stroke: '#f3e8ff',
  },
  bar: 'bg-purple-500 dark:bg-purple-400',
  dot: 'bg-purple-500 dark:bg-purple-400',
  bellBadge: 'bg-purple-600 text-slate-50 dark:bg-purple-400 dark:text-slate-950',
  badge:
    'bg-purple-50 dark:bg-purple-950/70 text-purple-800 dark:text-purple-200 border-purple-300 dark:border-purple-800',
  icon: 'text-purple-700 dark:text-purple-300',
  text: 'text-purple-800 dark:text-purple-200',
  chip: 'bg-purple-100 text-purple-800 dark:bg-purple-900/70 dark:text-purple-200',
  cardTint:
    'border-purple-200 bg-gradient-to-r from-purple-50 to-slate-50 dark:border-purple-900 dark:from-purple-950/60 dark:to-slate-900',
};

const FULLY_HARVESTED = {
  key: 'Fully Harvested',
  label: 'Fully harvested',
  cssVar: '--cr-status-harvested',
  light: {
    solid: '#10b981',
    softBg: '#ecfdf5',
    border: '#6ee7b7',
    text: '#065f46',
  },
  dark: {
    solid: '#34d399',
    softBg: 'rgba(6, 95, 70, 0.35)',
    border: '#047857',
    text: '#a7f3d0',
  },
  map: {
    fill: '#10b981',
    stroke: '#d1fae5',
  },
  bar: 'bg-emerald-500 dark:bg-emerald-400',
  dot: 'bg-emerald-500 dark:bg-emerald-400',
  bellBadge: 'bg-emerald-600 text-slate-50 dark:bg-emerald-400 dark:text-slate-950',
  badge:
    'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800',
  icon: 'text-emerald-700 dark:text-emerald-300',
  text: 'text-emerald-800 dark:text-emerald-200',
  chip: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200',
  cardTint:
    'border-emerald-200 bg-gradient-to-r from-emerald-50 to-slate-50 dark:border-emerald-900 dark:from-emerald-950/60 dark:to-slate-900',
};

const NO_DATE_SET = {
  key: 'No Date Set',
  label: 'No date set',
  cssVar: '--cr-status-nodate',
  light: {
    solid: '#64748b',
    softBg: '#f1f5f9',
    border: '#cbd5e1',
    text: '#475569',
  },
  dark: {
    solid: '#94a3b8',
    softBg: 'rgba(100, 116, 139, 0.28)',
    border: '#475569',
    text: '#cbd5e1',
  },
  map: {
    fill: '#64748b',
    stroke: '#f1f5f9',
  },
  bar: 'bg-slate-500 dark:bg-slate-400',
  dot: 'bg-slate-500 dark:bg-slate-400',
  bellBadge: 'bg-slate-600 text-slate-50 dark:bg-slate-400 dark:text-slate-950',
  badge:
    'bg-slate-100 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700',
  icon: 'text-slate-600 dark:text-slate-300',
  text: 'text-slate-700 dark:text-slate-200',
  chip: 'bg-slate-100 text-slate-700 dark:bg-slate-800/70 dark:text-slate-200',
  cardTint:
    'border-slate-200 bg-gradient-to-r from-slate-100 to-slate-50 dark:border-slate-800 dark:from-slate-900/70 dark:to-slate-900',
};

export const STATUS_COLORS = {
  'Harvest Ongoing': HARVEST_ONGOING,
  'Partially Harvested': PARTIALLY_HARVESTED,
  'Harvest Due': HARVEST_DUE,
  Upcoming: UPCOMING,
  'Planned Later': PLANNED_LATER,
  'Fully Harvested': FULLY_HARVESTED,
  'No Date Set': NO_DATE_SET,
};

export const STATUS_LEGEND_ITEMS = [
  PARTIALLY_HARVESTED,
  HARVEST_ONGOING,
  HARVEST_DUE,
  UPCOMING,
  PLANNED_LATER,
  FULLY_HARVESTED,
  NO_DATE_SET,
];

/**
 * Sync CSS custom properties (--cr-status-*, --cr-status-*-tint, --cr-status-*-text)
 * from this module onto <html> so Table, KPI strip, and Analytics always share this
 * exact palette without duplicating hex definitions in CSS.
 */
export function applyStatusColorTokens() {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const root = document.documentElement;
  const theme = root.classList.contains('dark') ? 'dark' : 'light';
  for (let i = 0; i < STATUS_LEGEND_ITEMS.length; i += 1) {
    const item = STATUS_LEGEND_ITEMS[i];
    const tone = item[theme];
    root.style.setProperty(item.cssVar, tone.solid);
    root.style.setProperty(`${item.cssVar}-tint`, tone.softBg);
    root.style.setProperty(`${item.cssVar}-text`, tone.text);
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.documentElement) {
  applyStatusColorTokens();
  if (typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(applyStatusColorTokens);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }
}

/**
 * Normalize a lot object or status string into one of the 7 unified KPI/map bucket keys.
 */
export function getUnifiedStatusKey(statusOrLot) {
  const bucket =
    statusOrLot && typeof statusOrLot === 'object'
      ? getKpiStatusBucket(statusOrLot)
      : getCanonicalStatusBucket(statusOrLot);
  return STATUS_COLORS[bucket] ? bucket : 'No Date Set';
}

/**
 * Return the unified color tokens and Tailwind utility classes for any lot or status string.
 */
export function getStatusColors(statusOrLot) {
  const bucket = getUnifiedStatusKey(statusOrLot);
  return STATUS_COLORS[bucket] || NO_DATE_SET;
}

export function hasPlottedBoundary(lot) {
  if (!lot || typeof lot !== 'object') return false;
  const isRing = (ring) => Array.isArray(ring) && ring.length >= 3;
  if (Array.isArray(lot.multiCoordinates) && lot.multiCoordinates.some(isRing)) return true;
  if (isRing(lot.coordinates) || isRing(lot.polygon)) return true;
  if (typeof lot.storedBoundary === 'string' && lot.storedBoundary.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(lot.storedBoundary);
      if (isRing(parsed)) return true;
    } catch {}
  }
  return false;
}

export function summarizeMapLegend(lots = []) {
  const counts = Object.fromEntries(STATUS_LEGEND_ITEMS.map((item) => [item.key, 0]));
  let unplottedCount = 0;
  for (let i = 0; i < lots.length; i += 1) {
    const lot = lots[i];
    const bucket = getKpiStatusBucket(lot);
    counts[bucket] = (counts[bucket] || 0) + 1;
    if (!hasPlottedBoundary(lot)) unplottedCount += 1;
  }
  return {
    counts,
    totalLots: lots.length,
    unplottedCount,
  };
}

import { getHarvestDay, sumParcelAreaHa } from './caneCalculations.js';

const HARVEST_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidHarvestDay(day) {
  if (typeof day !== 'string' || !HARVEST_DAY_RE.test(day)) return false;
  const [year, month, date] = day.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, date));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === date
  );
}

export function shiftHarvestDay(day, offsetDays) {
  if (!isValidHarvestDay(day) || !Number.isFinite(offsetDays)) return day;
  const [year, month, date] = day.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, date + Math.trunc(offsetDays)));
  const y = String(shifted.getUTCFullYear()).padStart(4, '0');
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const manilaHourFormat = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  hourCycle: 'h23',
  timeZone: 'Asia/Manila',
});

function getTimestampMs(entry) {
  const date = entry?.registeredAt;
  if (!(date instanceof Date)) return null;
  const ms = date.getTime();
  return Number.isFinite(ms) ? ms : null;
}

function getManilaHour(date) {
  const raw = Number(manilaHourFormat.format(date));
  return Number.isFinite(raw) ? raw % 24 : 0;
}

export function formatManilaHourLabel(hour) {
  const normalized = ((Number(hour) % 24) + 24) % 24;
  if (normalized === 0) return '12 AM';
  if (normalized < 12) return `${normalized} AM`;
  if (normalized === 12) return '12 PM';
  return `${normalized - 12} PM`;
}

export function compareMappingEntries(a, b, sortOrder = 'newest') {
  const aMs = getTimestampMs(a);
  const bMs = getTimestampMs(b);

  if (aMs === null && bMs !== null) return 1;
  if (aMs !== null && bMs === null) return -1;

  if (aMs !== null && bMs !== null && aMs !== bMs) {
    return sortOrder === 'oldest' ? aMs - bMs : bMs - aMs;
  }

  return String(a?.lot?.id ?? '').localeCompare(String(b?.lot?.id ?? ''), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

export function sortMappingEntries(entries, sortOrder = 'newest') {
  return [...entries].sort((a, b) => compareMappingEntries(a, b, sortOrder));
}

export function groupMappingEntriesByHour(entries, sortOrder = 'newest') {
  const sorted = sortMappingEntries(entries, sortOrder);
  const groups = [];
  let current = null;

  for (const entry of sorted) {
    const ms = getTimestampMs(entry);
    if (ms === null) continue;
    const hour = getManilaHour(entry.registeredAt);
    if (!current || current.hour !== hour) {
      current = {
        key: String(hour),
        hour,
        label: formatManilaHourLabel(hour),
        entries: [],
      };
      groups.push(current);
    }
    current.entries.push(entry);
  }

  return groups.map((group) => ({
    ...group,
    lotCount: group.entries.length,
    totalHa: sumParcelAreaHa(group.entries.map(({ lot }) => lot)),
  }));
}

export function getTodaysMapping(lots, day) {
  const planterKeys = new Set();
  const entries = [];

  for (const lot of lots) {
    if (!lot.createdAt) continue;
    const registeredAt = new Date(lot.createdAt);
    if (!Number.isFinite(registeredAt.getTime()) || getHarvestDay(registeredAt) !== day) continue;

    const name = String(lot.planter ?? '').trim().replace(/\s+/g, ' ');
    planterKeys.add(name.normalize('NFC').replace(/[.,;]+$/g, '').toLowerCase());
    entries.push({ lot, name: name || 'Unnamed planter', registeredAt, areaHa: sumParcelAreaHa([lot]) });
  }

  entries.sort((a, b) => compareMappingEntries(a, b, 'newest'));
  const registrations = entries.map(({ lot }) => lot);

  return {
    totalHa: sumParcelAreaHa(registrations),
    lotCount: registrations.length,
    planterCount: planterKeys.size,
    mappedLots: registrations.filter((lot) => lot.hasMappedBoundary),
    entries,
  };
}

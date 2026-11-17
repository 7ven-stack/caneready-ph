import { getCanonicalStatusBucket, normalizeHarvestEntries } from './caneCalculations.js';

export const YIELD_CLASSES = {
  low: { color: '#dc2626', label: '< 50 TC/Ha' },
  average: { color: '#f59e0b', label: '50–80 TC/Ha' },
  high: { color: '#047857', label: '> 80 TC/Ha' },
  noData: { color: '#9ca3af', label: 'No data' },
};

export function classifyYield(value) {
  if (!Number.isFinite(value) || value < 0) return 'noData';
  if (value < 50) return 'low';
  return value <= 80 ? 'average' : 'high';
}

export function aggregateYield(lot) {
  const status = getCanonicalStatusBucket(lot.status);
  const entries = normalizeHarvestEntries(lot.harvestEntries);
  if (!['Harvest Ongoing', 'Fully Harvested'].includes(status)) {
    return { tcPerHa: null, logCount: entries.length, usesLotArea: false };
  }

  const { tons, measuredArea, weightCount } = entries.reduce((totals, entry) => ({
    tons: totals.tons + (entry.tonsNetCane >= 0 ? entry.tonsNetCane ?? 0 : 0),
    measuredArea: totals.measuredArea + (entry.areaHa ?? 0),
    weightCount: totals.weightCount + Number(entry.tonsNetCane !== null && entry.tonsNetCane >= 0),
  }), { tons: 0, measuredArea: 0, weightCount: 0 });
  const area = measuredArea || Number(lot.areaHa);
  return {
    tcPerHa: weightCount > 0 && Number.isFinite(area) && area > 0 ? tons / area : null,
    logCount: entries.length,
    usesLotArea: !measuredArea && weightCount > 0 && Number.isFinite(area) && area > 0,
  };
}

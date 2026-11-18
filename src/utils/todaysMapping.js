import { getHarvestDay, sumParcelAreaHa } from './caneCalculations.js';

export function getTodaysMapping(lots, day) {
  const groups = new Map();
  const registrations = [];
  const mappedLots = [];

  for (const lot of lots) {
    if (!lot.createdAt) continue;
    const registered = new Date(lot.createdAt);
    if (!Number.isFinite(registered.getTime()) || getHarvestDay(registered) !== day) continue;

    const name = String(lot.planter ?? '').trim().replace(/\s+/g, ' ');
    const key = name.normalize('NFC').replace(/[.,;]+$/g, '').toLowerCase();
    let group = groups.get(key);
    if (!group) {
      group = { key, name: name || 'Unnamed planter', lots: [], mappedLots: [] };
      groups.set(key, group);
    }
    group.lots.push(lot);
    registrations.push(lot);
    if (lot.hasMappedBoundary) {
      group.mappedLots.push(lot);
      mappedLots.push(lot);
    }
  }

  return {
    totalHa: sumParcelAreaHa(registrations),
    lotCount: registrations.length,
    mappedLots,
    planters: Array.from(groups.values(), ({ key, name, lots: planterLots, mappedLots: mapped }) => ({
      key, name, mappedLots: mapped, lotCount: planterLots.length, areaHa: sumParcelAreaHa(planterLots),
    })).sort((a, b) => a.name.localeCompare(b.name, 'en-PH')),
  };
}

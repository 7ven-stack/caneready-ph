import { getHarvestDay, sumParcelAreaHa } from './caneCalculations.js';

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

  entries.sort((a, b) => b.registeredAt - a.registeredAt);
  const registrations = entries.map(({ lot }) => lot);

  return {
    totalHa: sumParcelAreaHa(registrations),
    lotCount: registrations.length,
    planterCount: planterKeys.size,
    mappedLots: registrations.filter((lot) => lot.hasMappedBoundary),
    entries,
  };
}

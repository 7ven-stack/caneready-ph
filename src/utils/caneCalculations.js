export const DEFAULT_YIELD_TC_HA = 75;

export const PLANTER_ASSOCIATIONS = [
  'AHSSI',
  'APP-NEG',
  'APSSI',
  'TSA',
  'HPPAI',
  'Private',
];

export function sanitizeContactNumber(raw) {
  if (raw === null || raw === undefined) return '';
  const cleaned = String(raw)
    .trim()
    .replace(/^['"`’‘]+/, '')
    .replace(/['"`]+$/, '')
    .trim();
  if (!cleaned || cleaned.toLowerCase() === 'not provided' || cleaned === '—') {
    return '';
  }
  return cleaned;
}

export function formatHarvestDateReadable(rawDate) {
  if (!rawDate) return null;
  const str = String(rawDate).trim();
  if (!str) return null;

  const parts = str.split('-').map(Number);
  const dateObj =
    parts.length === 3 && parts.every(Number.isFinite)
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date(str);

  if (Number.isNaN(dateObj.getTime())) return str;

  return dateObj.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function toOptionalNum(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const twoDecimalNumberFormat = new Intl.NumberFormat('en-PH', { useGrouping: false, maximumFractionDigits: 2 });
const tableLkgFormat = new Intl.NumberFormat('en-PH', { useGrouping: false, maximumFractionDigits: 3 });

export function getTableLotProduction(lot) {
  const tons = toOptionalNum(lot.tonsNetCane ?? lot.tons_net_cane);
  const rate = toOptionalNum(lot.lkgTc ?? lot.lkg_tc);
  return {
    tonsNetCane: tons === null ? null : Number(twoDecimalNumberFormat.format(tons)),
    lkgTc: rate === null ? null : Number(tableLkgFormat.format(rate)),
  };
}

export function summarizeTableLotProduction(lots) {
  let totalTons = null;
  let lotsWithTons = 0;
  let tonsWithLkg = 0;
  let weightedLkg = 0;

  for (const lot of lots) {
    const { tonsNetCane, lkgTc } = getTableLotProduction(lot);
    if (tonsNetCane !== null) {
      totalTons = (totalTons ?? 0) + tonsNetCane;
      lotsWithTons += 1;
    }
    if (tonsNetCane > 0 && lkgTc !== null) {
      tonsWithLkg += tonsNetCane;
      weightedLkg += tonsNetCane * lkgTc;
    }
  }

  return {
    totalTons,
    lotsWithTons,
    tonsWithLkg,
    lkgTc: tonsWithLkg > 0 ? weightedLkg / tonsWithLkg : null,
  };
}

export function calculateHarvestEntryProduction(tons, hectares, rateFields) {
  const rates = [];
  const invalidRateIndex = rateFields.findIndex((field) => {
    if (!field.trim()) return false;
    const parts = field.split(',').map((value) => value.trim());
    if (parts.length > 1 && parts.at(-1) === '') parts.pop();
    const readings = parts.map(Number);
    if (parts.some((value, index) => !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) || readings[index] > 1e8)) return true;
    rates.push(...readings);
    return false;
  });
  const averageRate = invalidRateIndex < 0 && rates.length
    ? rates.reduce((total, rate) => total + rate, 0) / rates.length : null;
  const hasTons = Number.isFinite(tons) && tons >= 0;
  const hasArea = Number.isFinite(hectares) && hectares > 0;
  const totalLkg = hasTons && averageRate !== null ? tons * averageRate : null;
  return {
    invalidRateIndex, averageRate, rateCount: rates.length,
    totalLkg,
    tcPerHa: hasTons && hasArea ? tons / hectares : null,
    lkgPerHa: totalLkg !== null && hasArea ? totalLkg / hectares : null,
  };
}

export function normalizeHarvestEntries(raw) {
  let list = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try { list = JSON.parse(raw); } catch { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .map((item, idx) => {
      if (!item || typeof item !== 'object') return null;
      const hasArea = item.areaHa != null && item.areaHa !== '';
      const areaHa = hasArea ? Number(Number(item.areaHa).toFixed(2)) : null;
      const tonsNetCane = toOptionalNum(item.tonsNetCane);
      const lkgTc = toOptionalNum(item.lkgTc);
      if (hasArea && (!Number.isFinite(areaHa) || areaHa <= 0)) return null;
      if (!hasArea && tonsNetCane === null && lkgTc === null) return null;
      const coordinates =
        Array.isArray(item.coordinates) && item.coordinates.length >= 3
          ? item.coordinates
          : null;
      const report = item.rawReported;
      const rawReported = {};
      if (report && typeof report === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(report))) {
        for (const key of ['totalTons', 'totalHa', 'overallLkgTc']) {
          if (!Object.hasOwn(report, key)) continue;
          const value = report[key];
          if (value === null || Number.isFinite(value)) rawReported[key] = value;
        }
      }
      return {
        id: String(item.id || ('cut-' + idx + '-' + (item.date || 'log'))),
        date: String(item.date || getHarvestDay()).slice(0, 10),
        areaHa,
        tonsNetCane,
        lkgTc,
        notes: String(item.notes || '').trim(),
        coordinates,
        ...(isHarvestTimestamp(item.recordedAt) ? { recordedAt: item.recordedAt } : {}),
        ...(['weighbridge', 'gps', 'inspector_total'].includes(item.source) ? { source: item.source } : {}),
        ...(Object.keys(rawReported).length ? { rawReported } : {}),
      };
    })
    .filter(Boolean);
}

export const HARVEST_WEEKS = [
  { week: 1, label: '1st week', short: '1st' },
  { week: 2, label: '2nd week', short: '2nd' },
  { week: 3, label: '3rd week', short: '3rd' },
  { week: 4, label: 'Last week', short: 'Last' },
];

const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const pad2 = (n) => String(n).padStart(2, '0');

export function getWeekWindow(month, week) {
  const m = /^(\d{4})-(\d{2})/.exec(String(month || ''));
  const w = Number(week);
  if (!m || ![1, 2, 3, 4].includes(w)) return null;
  const year = Number(m[1]);
  const mon = Number(m[2]);
  if (mon < 1 || mon > 12) return null;
  const lastDay = new Date(year, mon, 0).getDate();
  const startDay = [1, 8, 15, 22][w - 1];
  const endDay = w === 4 ? lastDay : startDay + 6;
  const prefix = `${m[1]}-${m[2]}`;
  return {
    year,
    month: mon,
    startDay,
    endDay,
    start: `${prefix}-${pad2(startDay)}`,
    end: `${prefix}-${pad2(endDay)}`,
  };
}

export function formatWeekLabel(month, week) {
  const win = getWeekWindow(month, week);
  const info = HARVEST_WEEKS.find((x) => x.week === Number(week));
  if (!win || !info) return '';
  return `${info.label} of ${MONTH_SHORT[win.month - 1]} ${win.year}`;
}

export function formatWeekRange(month, week) {
  const win = getWeekWindow(month, week);
  if (!win) return '';
  return `${MONTH_SHORT[win.month - 1]} ${win.startDay}–${win.endDay}`;
}

export function harvestPickerFromLot(lot) {
  const today = new Date();
  const thisMonth = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}`;
  const date = lot?.plannedHarvestDate ? String(lot.plannedHarvestDate).trim() : '';
  const hasDate = /^\d{4}-\d{2}-\d{2}/.test(date);
  const isWeek =
    lot?.harvestPrecision === 'week' &&
    [1, 2, 3, 4].includes(Number(lot?.harvestWeek)) &&
    hasDate;

  if (isWeek) {
    return { precision: 'week', date: '', month: date.slice(0, 7), week: Number(lot.harvestWeek) };
  }
  return {
    precision: 'exact',
    date: hasDate ? date.slice(0, 10) : '',
    month: hasDate ? date.slice(0, 7) : thisMonth,
    week: null,
  };
}

export function harvestPayloadFromPicker(picker) {
  if (picker?.precision === 'week') {
    const win = getWeekWindow(picker.month, picker.week);
    if (win) return { scheduledDate: win.start, precision: 'week', week: Number(picker.week) };
    return { scheduledDate: null, precision: 'exact', week: null };
  }
  return { scheduledDate: picker?.date || null, precision: 'exact', week: null };
}

export function describeHarvestPlan({ scheduledDate, precision, week } = {}) {
  if (!scheduledDate) return '';
  if (precision === 'week' && Number(week)) {
    return formatWeekLabel(String(scheduledDate).slice(0, 7), week);
  }
  return formatHarvestDateReadable(scheduledDate);
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const harvestDayFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' });

export function getHarvestDay(date = new Date()) {
  return harvestDayFormatter.format(date);
}

export function getHarvestSeasonPacing(lots, remainingHa, referenceDate = new Date()) {
  const day = getHarvestDay(referenceDate);
  const year = Number(day.slice(0, 4));
  const seasonYear = Number(day.slice(5, 7)) < 9 ? year - 1 : year;
  const seasonStart = seasonYear + '-09-01';
  const today = Date.parse(day);
  const elapsedDays = (today - Date.parse(seasonStart)) / MS_PER_DAY;
  let harvestedHa = 0;
  for (const lot of lots) {
    const area = knownFieldAreaHa(lot);
    if (!area || !Array.isArray(lot.harvestEntries)) continue;
    let seasonCutHa = 0;
    for (const entry of lot.harvestEntries) {
      if (isHarvestDay(entry?.date) && entry.date >= seasonStart && entry.date <= day &&
        Number.isFinite(entry.areaHa) && entry.areaHa > 0) seasonCutHa += entry.areaHa;
    }
    harvestedHa += Math.min(area, seasonCutHa);
  }
  const dailyHa = harvestedHa > 0 && elapsedDays > 0 ? harvestedHa / elapsedDays : null;
  const completionDay = dailyHa && remainingHa > 0
    ? new Date(today + Math.ceil(remainingHa / dailyHa) * MS_PER_DAY).toISOString().slice(0, 10)
    : null;
  return { dailyHa, completionDay };
}

export function groupLoggedHarvestDays(lots, range, referenceDate = new Date()) {
  const today = getHarvestDay(referenceDate);
  const days = new Map();
  let latest = -Infinity;
  for (const lot of lots) {
    if (!Array.isArray(lot.harvestEntries)) continue;
    for (const entry of lot.harvestEntries) {
      if (!isHarvestDay(entry?.date) || entry.date > today) continue;
      const time = Date.parse(entry.date);
      latest = Math.max(latest, time);
      if (!days.has(time)) days.set(time, { tons: null, hectares: null });
      const day = days.get(time);
      if (Number.isFinite(entry.tonsNetCane) && entry.tonsNetCane >= 0) day.tons = (day.tons ?? 0) + entry.tonsNetCane;
      if (Number.isFinite(entry.areaHa) && entry.areaHa > 0) day.hectares = (day.hectares ?? 0) + entry.areaHa;
    }
  }

  return Number.isFinite(latest)
    ? Array.from({ length: range }, (_, index) => {
        const time = latest - (range - index - 1) * MS_PER_DAY;
        return { time, tons: null, hectares: null, ...days.get(time) };
      })
    : [];
}

export function groupChartWeeks(days, field) {
  const weeks = [];
  for (const day of days) {
    const monday = day.time - ((new Date(day.time).getUTCDay() + 6) % 7) * MS_PER_DAY;
    if (weeks.at(-1)?.monday !== monday) {
      weeks.push({ monday, time: day.time, end: day.time, [field]: null });
    }
    const week = weeks.at(-1);
    week.end = day.time;
    if (day[field] !== null) week[field] = (week[field] ?? 0) + day[field];
  }
  return weeks;
}

export function getHarvestWeeklyTrends(lots, referenceDate = new Date()) {
  const today = Date.parse(getHarvestDay(referenceDate));
  const lastWeek = today - 7 * MS_PER_DAY;
  const twoWeeksAgo = today - 14 * MS_PER_DAY;
  const recent = [];
  const previous = [];

  for (const lot of lots) {
    for (const entry of normalizeHarvestEntries(lot.harvestEntries)) {
      if (!isHarvestDay(entry.date)) continue;
      const day = Date.parse(entry.date);
      if (day >= lastWeek && day < today) recent.push(entry);
      else if (day >= twoWeeksAgo && day < lastWeek) previous.push(entry);
    }
  }

  const current = summarizeTableLotProduction(recent);
  const prior = summarizeTableLotProduction(previous);
  const change = (key) => current[key] !== null && prior[key] > 0
    ? (100 * (current[key] - prior[key])) / prior[key] : null;
  return { totalTons: change('totalTons'), lkgTc: change('lkgTc') };
}

function isHarvestTimestamp(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

function isHarvestDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function normalizeHarvestActivity(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => ['weighbridge', 'gps'].includes(item?.source) && isHarvestTimestamp(item?.recordedAt))
    .map(({ source, recordedAt }) => ({ source, recordedAt }));
}

/**
 * Read the saved start marker from older lots or a tracker override from dispatch JSON.
 */
export function normalizeHarvestOngoing(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const startedDate = String(value.startedDate || '').trim();
  if (!isHarvestDay(startedDate)) return null;
  if (['completed', 'scheduled'].includes(value.override)) {
    if (!isHarvestTimestamp(value.recordedAt)) return null;
    return { startedDate, override: value.override, recordedAt: value.recordedAt,
      scheduleDate: isHarvestDay(value.scheduleDate) ? value.scheduleDate : null };
  }
  const notes = typeof value.notes === 'string' ? value.notes.trim() : '';
  return notes ? { startedDate, notes } : { startedDate };
}

export function isHarvestOngoing(lot) {
  return (lot?.harvestTracker ?? getHarvestTracker(lot)).state === 'ongoing';
}

export function getHarvestTracker(lot, referenceDate = new Date(), entries = normalizeHarvestEntries(
  lot?.harvestEntries ?? lot?.harvest_entries ?? lot?.dispatch?.harvestEntries
)) {
  const today = getHarvestDay(referenceDate);
  const marker = normalizeHarvestOngoing(lot?.harvestOngoing !== undefined ? lot.harvestOngoing : lot?.dispatch?.harvestOngoing);
  const signals = entries.map(({ date, recordedAt, source }) => ({ date, recordedAt, source: source ?? 'entry' }));
  const activity = normalizeHarvestActivity(lot?.dispatch?.harvestActivity);
  for (const { source, recordedAt } of activity) {
    signals.push({ source, recordedAt, date: getHarvestDay(new Date(recordedAt)) });
  }
  const plannedDate = lot?.plannedHarvestDate !== undefined ? lot.plannedHarvestDate : lot?.dispatch?.scheduledDate;
  const plan = String(plannedDate ?? '').slice(0, 10);
  if (isHarvestDay(plan) && (marker?.override !== 'scheduled' || marker.scheduleDate !== plan)) {
    signals.push({ date: plan, source: 'schedule' });
  }
  if (marker && !marker.override) signals.push({ date: marker.startedDate, source: 'legacy' });

  const datedSignals = signals.filter(({ date }) => isHarvestDay(date) && date <= today);
  const activityDates = [...new Set(datedSignals.map(({ date }) => date))];
  if (Number(lot?.harvestProgress) >= 100) return { state: 'completed', source: 'progress', activityDates };
  if (marker?.override === 'completed') return { state: 'completed', source: 'override', startedDate: marker.startedDate, activityDates };

  const observed = datedSignals.filter(({ date, recordedAt, source }) =>
    (marker?.override !== 'scheduled' || source === 'schedule' ||
      (recordedAt ? Date.parse(recordedAt) > Date.parse(marker.recordedAt) : date > marker.startedDate)));
  observed.sort((a, b) => a.date.localeCompare(b.date) ||
    Number(a.source === 'schedule' || a.source === 'legacy') - Number(b.source === 'schedule' || b.source === 'legacy') ||
    (a.recordedAt ? Date.parse(a.recordedAt) : 0) - (b.recordedAt ? Date.parse(b.recordedAt) : 0));
  const start = observed[0];
  if (!start) return { state: 'scheduled', source: marker?.override === 'scheduled' ? 'override' : null, activityDates };
  return {
    state: 'ongoing', source: start.source, startedDate: start.date, recordedAt: start.recordedAt,
    day: daysBetween(parseIsoDay(today), parseIsoDay(start.date)) + 1,
    activityDates,
  };
}

function parseIsoDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function daysBetween(later, earlier) {
  return Math.round((later.getTime() - earlier.getTime()) / MS_PER_DAY);
}

function formatDayCount(n) {
  return n === 1 ? '1 day' : `${n} days`;
}

/**
 * Plan-vs-actual summary for the "Planned harvest" card (lot drawer) and the
 * "Target Harvest Date" tile (map popup).
 *
 * The harvest log is the truth about what happened; the planned date is only a
 * forecast. Once cutting has started, the card reports the actual harvest
 * instead of an empty plan, so "100% harvested" never sits next to
 * "Not scheduled".
 *
 * phase: 'planned' (nothing cut yet) | 'in_progress' | 'completed'
 * varianceDays (completed + had a plan): > 0 late, < 0 early, 0 on time
 */
export function getHarvestPlanSummary(lot) {
  const progress = Number(lot?.harvestProgress) || 0;
  const tracker = lot?.harvestTracker ?? getHarvestTracker(lot);
  const plannedRaw = lot?.plannedHarvestDate ? String(lot.plannedHarvestDate).trim() : '';
  const hasPlan = Boolean(plannedRaw);
  const planLabel = hasPlan
    ? lot?.formattedHarvestDate || formatHarvestDateReadable(plannedRaw)
    : null;

  const entryDates = normalizeHarvestEntries(lot?.harvestEntries)
    .map((entry) => entry.date)
    .filter(Boolean)
    .sort();
  const startedDate = entryDates[0] || null;
  const completedDate = tracker.source === 'override' && tracker.state === 'completed'
    ? tracker.startedDate : entryDates[entryDates.length - 1] || null;

  if (tracker.state === 'completed') {
    let note = tracker.source === 'override' ? 'Marked complete manually' : 'No schedule was set';
    let varianceDays = null;

    if (hasPlan && tracker.source !== 'override') {
      const done = parseIsoDay(completedDate);
      const isWeek = lot?.harvestPrecision === 'week';
      const windowStart = parseIsoDay(
        isWeek && lot?.harvestWindowStart ? lot.harvestWindowStart : plannedRaw
      );
      const windowEnd = parseIsoDay(
        isWeek && lot?.harvestWindowEnd ? lot.harvestWindowEnd : plannedRaw
      );

      if (done && windowStart && windowEnd) {
        if (daysBetween(done, windowEnd) > 0) varianceDays = daysBetween(done, windowEnd);
        else if (daysBetween(done, windowStart) < 0) varianceDays = daysBetween(done, windowStart);
        else varianceDays = 0;
      }

      let verdict = '';
      if (varianceDays > 0) verdict = ` · ${formatDayCount(varianceDays)} late`;
      else if (varianceDays < 0) verdict = ` · ${formatDayCount(-varianceDays)} early`;
      else if (varianceDays === 0) verdict = isWeek ? ' · within planned week' : ' · on schedule';
      note = `Planned ${planLabel}${verdict}`;
    }

    return {
      phase: 'completed',
      heading: 'Harvest completed',
      label: 'Harvest Completed',
      value: completedDate ? formatHarvestDateReadable(completedDate) : 'Fully harvested',
      note,
      unplanned: !hasPlan,
      varianceDays,
      canSchedule: false,
    };
  }

  if (tracker.state === 'ongoing') {
    const day = tracker.day;
    const parts = [];
    if (day) parts.push(`Day ${day}`);
    if (progress > 0) parts.push(`${progress}% harvested`);
    parts.push(hasPlan ? `Planned ${planLabel}` : 'No schedule was set');
    return {
      phase: 'ongoing',
      day,
      startedDate: tracker.startedDate,
      heading: 'Harvest ongoing',
      label: 'Harvest Ongoing',
      value: `Started ${formatHarvestDateReadable(tracker.startedDate)}`,
      note: parts.join(' · '),
      unplanned: !hasPlan,
      varianceDays: null,
      canSchedule: false,
    };
  }

  if (progress > 0) {
    return {
      phase: 'in_progress',
      heading: 'Harvest in progress',
      label: 'Harvest Started',
      value: startedDate ? `Started ${formatHarvestDateReadable(startedDate)}` : 'In progress',
      note: hasPlan ? `Planned ${planLabel}` : 'No schedule was set',
      unplanned: !hasPlan,
      varianceDays: null,
      canSchedule: true,
    };
  }

  return {
    phase: 'planned',
    heading: 'Planned harvest',
    label: 'Target Harvest Date',
    value: planLabel || 'Not Scheduled',
    note: lot?.harvestTimelineLabel || '',
    unplanned: false,
    varianceDays: null,
    canSchedule: true,
  };
}

export function pointInRing(point, ring = []) {
  if (!point || !Array.isArray(ring) || ring.length < 3) return false;
  const py = Array.isArray(point)
    ? Number(point[0])
    : Number(point?.lat ?? point?.latitude);
  const px = Array.isArray(point)
    ? Number(point[1])
    : Number(point?.lng ?? point?.longitude);
  if (!Number.isFinite(py) || !Number.isFinite(px)) return false;

  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = Array.isArray(ring[i])
      ? Number(ring[i][0])
      : Number(ring[i]?.lat ?? ring[i]?.latitude);
    const xi = Array.isArray(ring[i])
      ? Number(ring[i][1])
      : Number(ring[i]?.lng ?? ring[i]?.longitude);
    const yj = Array.isArray(ring[j])
      ? Number(ring[j][0])
      : Number(ring[j]?.lat ?? ring[j]?.latitude);
    const xj = Array.isArray(ring[j])
      ? Number(ring[j][1])
      : Number(ring[j]?.lng ?? ring[j]?.longitude);

    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getCanonicalStatusBucket(
  lotOrStatus,
  daysUntilHarvest = null,
  plannedHarvestDate = undefined
) {
  if (lotOrStatus && typeof lotOrStatus === 'object') {
    const lot = lotOrStatus;
    if (Number(lot.harvestProgress) >= 100 || lot.status === 'Fully Harvested') return 'Fully Harvested';
    if (lot.status === 'Harvest Ongoing' || isHarvestOngoing(lot)) return 'Harvest Ongoing';
    if (Number(lot.harvestProgress) > 0 || lot.status === 'Partially Harvested') return 'Partially Harvested';
    if (Number(lot.harvestProgress) >= 100 || lot.status === 'Fully Harvested') {
      return 'Fully Harvested';
    }
    if (Number(lot.harvestProgress) > 0 || lot.status === 'Partially Harvested') {
      return 'Partially Harvested';
    }

    const hasDate = Boolean(
      lot.plannedHarvestDate && String(lot.plannedHarvestDate).trim()
    );
    if (!hasDate) return 'No Date Set';

    const days = Number(lot.daysUntilHarvest);
    if (
      lot.daysUntilHarvest !== null &&
      lot.daysUntilHarvest !== undefined &&
      Number.isFinite(days)
    ) {
      if (days <= 7) return 'Harvest Due';
      if (days <= 30) return 'Upcoming';
      return 'Planned Later';
    }
    return getCanonicalStatusBucket(lot.status, null, lot.plannedHarvestDate);
  }

  const rawStatus = String(lotOrStatus || '').trim();
  if (/fully harvested|100% harvested/i.test(rawStatus)) return 'Fully Harvested';
  if (/ongoing/i.test(rawStatus)) return 'Harvest Ongoing';
  if (/partially harvested|\d+%\s*harvested/i.test(rawStatus)) return 'Partially Harvested';
  if (/fully harvested|completed|100% harvested/i.test(rawStatus)) {
    return 'Fully Harvested';
  }
  if (/partially harvested|\d+%\s*harvested/i.test(rawStatus)) {
    return 'Partially Harvested';
  }
  if (plannedHarvestDate !== undefined && !plannedHarvestDate) {
    return 'No Date Set';
  }
  if (typeof daysUntilHarvest === 'number' && Number.isFinite(daysUntilHarvest)) {
    if (daysUntilHarvest <= 7) return 'Harvest Due';
    if (daysUntilHarvest <= 30) return 'Upcoming';
    return 'Planned Later';
  }

  if (!rawStatus || /no date|unscheduled|none|pending date/i.test(rawStatus)) {
    return 'No Date Set';
  }
  if (/upcoming/i.test(rawStatus)) {
    return 'Upcoming';
  }
  if (/due|overdue|today|urgent|harvesting/i.test(rawStatus)) {
    return 'Harvest Due';
  }
  if (/later|planned|scheduled/i.test(rawStatus)) {
    return 'Planned Later';
  }
  return 'No Date Set';
}

export function isPartiallyHarvested(lot) {
  const progress = Number(lot.harvestProgress);
  if (lot.status === 'Fully Harvested' || lot.harvestTracker?.state === 'completed' || progress >= 100) {
    return false;
  }
  return progress > 0 || lot.status === 'Partially Harvested';
}

export function computeCentroidLatLng(lotOrCoords) {
  const coords = Array.isArray(lotOrCoords)
    ? lotOrCoords
    : Array.isArray(lotOrCoords?.coordinates)
    ? lotOrCoords.coordinates
    : [];

  const ring = coords.map((point) => Array.isArray(point)
    ? [Number(point[0]), Number(point[1])]
    : [Number(point?.lat ?? point?.latitude), Number(point?.lng ?? point?.longitude)]
  ).filter((point) => point.every(Number.isFinite));
  const interior = getParcelInteriorPoint(ring);
  if (interior) return { latitude: interior[0], longitude: interior[1] };

  return {
    latitude: Number(lotOrCoords?.latitude) || 10.8185,
    longitude: Number(lotOrCoords?.longitude) || 123.0145,
  };
}

export function getParcelInteriorPoint(ring) {
  if (ring.length < 3) return null;
  const [originLat, originLng] = ring[0];
  let twiceArea = 0;
  let latMoment = 0;
  let lngMoment = 0;
  ring.forEach(([lat, lng], index) => {
    const [nextLat, nextLng] = ring[(index + 1) % ring.length];
    const cross = (lat - originLat) * (nextLng - originLng) - (nextLat - originLat) * (lng - originLng);
    twiceArea += cross;
    latMoment += (lat + nextLat - 2 * originLat) * cross;
    lngMoment += (lng + nextLng - 2 * originLng) * cross;
  });
  if (!twiceArea) return null;
  const centroid = [originLat + latMoment / (3 * twiceArea), originLng + lngMoment / (3 * twiceArea)];
  if (pointInRing(centroid, ring) && !ring.some(([lat, lng], index) => {
    const [nextLat, nextLng] = ring[(index + 1) % ring.length];
    const cross = (centroid[0] - lat) * (nextLng - lng) - (centroid[1] - lng) * (nextLat - lat);
    return Math.abs(cross) <= 1e-16 &&
      centroid[0] >= Math.min(lat, nextLat) && centroid[0] <= Math.max(lat, nextLat) &&
      centroid[1] >= Math.min(lng, nextLng) && centroid[1] <= Math.max(lng, nextLng);
  })) return centroid;

  // A scanline between vertex latitudes avoids vertices and horizontal edges.
  const latitudes = [...new Set(ring.map(([lat]) => lat))].sort((a, b) => a - b);
  if (latitudes.length < 2) return null;
  const mid = Math.floor(latitudes.length / 2);
  const latitude = (latitudes[mid - 1] + latitudes[mid]) / 2;
  const crossings = [];
  ring.forEach(([lat, lng], index) => {
    const [nextLat, nextLng] = ring[(index + 1) % ring.length];
    if ((lat > latitude) !== (nextLat > latitude)) {
      crossings.push(lng + (nextLng - lng) * (latitude - lat) / (nextLat - lat));
    }
  });
  crossings.sort((a, b) => a - b);
  let widest = 0;
  let interior = null;
  for (let index = 0; index + 1 < crossings.length; index += 2) {
    const width = crossings[index + 1] - crossings[index];
    if (width <= widest) continue;
    const point = [latitude, crossings[index] + width / 2];
    if (pointInRing(point, ring)) {
      widest = width;
      interior = point;
    }
  }
  return interior;
}

export function computePolygonAreaHa(coords = []) {
  if (!Array.isArray(coords) || coords.length < 3) return 0;
  const pts = coords
    .map((pt) =>
      Array.isArray(pt)
        ? [Number(pt[0]), Number(pt[1])]
        : [Number(pt?.lat ?? pt?.latitude), Number(pt?.lng ?? pt?.longitude)]
    )
    .filter(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng));

  if (pts.length < 3) return 0;

  const refLatRad = (pts[0][0] * Math.PI) / 180;
  const metersPerDegLat = 111132.92 - 559.82 * Math.cos(2 * refLatRad);
  const metersPerDegLng = 111412.84 * Math.cos(refLatRad);

  let areaSqMeters = 0;
  for (let i = 0; i < pts.length; i++) {
    const [lat1, lng1] = pts[i];
    const [lat2, lng2] = pts[(i + 1) % pts.length];
    const x1 = lng1 * metersPerDegLng;
    const y1 = lat1 * metersPerDegLat;
    const x2 = lng2 * metersPerDegLng;
    const y2 = lat2 * metersPerDegLat;
    areaSqMeters += x1 * y2 - x2 * y1;
  }

  const ha = Math.abs(areaSqMeters) / 2 / 10000;
  return Number(ha.toFixed(2));
}

export const calculatePolygonAreaHa = computePolygonAreaHa;

export function getLotHarvestEntries(lot) {
  return normalizeHarvestEntries(lot?.harvestEntries ?? lot?.harvest_entries ?? lot?.dispatch?.harvestEntries);
}

function sumLoggedHarvestAreaHa(entries) {
  return entries.reduce((sum, entry) => sum + (Number(entry.areaHa) || 0), 0);
}

export function summarizeLoggedHarvest(harvestEntries) {
  const entries = normalizeHarvestEntries(harvestEntries);
  let loggedTons = 0;
  let tonsWithLkgTc = 0;
  let weightedLkgTc = 0;
  let lkgTcIsClean = true;

  for (const { tonsNetCane, lkgTc } of entries) {
    loggedTons += tonsNetCane ?? 0;
    if (!(tonsNetCane > 0)) continue;
    if (lkgTc === null) {
      lkgTcIsClean = false;
      continue;
    }
    tonsWithLkgTc += tonsNetCane;
    weightedLkgTc += tonsNetCane * lkgTc;
  }

  return {
    loggedTons,
    loggedHa: sumLoggedHarvestAreaHa(entries),
    loggedLkgTc: tonsWithLkgTc > 0 ? weightedLkgTc / tonsWithLkgTc : null,
    lkgTcIsClean,
  };
}

export function deriveEntryFromRunningTotal({ reported, logged, remainingHa }) {
  function readReportedNumber(value) {
    const number = typeof value === 'string' && value.trim() ? Number(value) : value;
    return Number.isFinite(number) ? number : null;
  }

  const { loggedTons, loggedHa, loggedLkgTc, lkgTcIsClean } = logged;
  const totalTons = readReportedNumber(reported.totalTons);
  const totalHa = readReportedNumber(reported.totalHa);
  const overallLkgTc = readReportedNumber(reported.overallLkgTc);
  const tolerance = 0.0005;
  const newTons = totalTons === null ? null : Number((totalTons - loggedTons).toFixed(3)) || 0;
  const newHa = totalHa === null ? null : Number((totalHa - loggedHa).toFixed(2)) || null;
  const errors = [];

  if (newTons === null) {
    errors.push({ code: 'MISSING_TOTAL_TONS', message: 'Enter a valid running total for tons.' });
  } else if (newTons <= 0) {
    errors.push({ code: 'TONS_NOT_ABOVE_LOGGED', message: 'Total tons must exceed the tons already logged.' });
  }

  if (newHa !== null && newHa < 0) {
    errors.push({ code: 'HA_BELOW_LOGGED', message: 'Total hectares are below the hectares already logged.' });
  }
  if (newHa !== null && remainingHa > 0 && newHa - remainingHa > tolerance) {
    errors.push({ code: 'HA_EXCEEDS_REMAINING', message: 'Additional hectares exceed the remaining hectares.' });
  }

  const canDeriveLkgTc = overallLkgTc !== null && lkgTcIsClean
    && (loggedLkgTc !== null || loggedTons === 0) && newTons > 0.001;
  let newLkgTc = null;
  if (canDeriveLkgTc) {
    newLkgTc = loggedTons === 0
      ? overallLkgTc
      : (totalTons * overallLkgTc - loggedTons * loggedLkgTc) / newTons;
    if (newLkgTc < 0) {
      errors.push({ code: 'NEGATIVE_LKGTC', message: 'The running totals imply a negative LKG/TC for this entry.' });
    }
  }

  return { newTons, newHa, newLkgTc, canDeriveLkgTc, errors };
}

export function getRunningTotalRecheckIds(harvestEntries) {
  // Stable sorting keeps the original order for entries with matching dates and timestamps.
  const entries = [...normalizeHarvestEntries(harvestEntries)].sort((a, b) => {
    const dateOrder = a.date.localeCompare(b.date);
    if (dateOrder) return dateOrder;
    const timeA = a.recordedAt ? Date.parse(a.recordedAt) : -Infinity;
    const timeB = b.recordedAt ? Date.parse(b.recordedAt) : -Infinity;
    return timeA === timeB ? 0 : timeA - timeB;
  });
  const reasons = new Map();
  let loggedTons = 0;
  let loggedHa = 0;

  for (const { id, source, rawReported, tonsNetCane, areaHa } of entries) {
    loggedTons += tonsNetCane ?? 0;
    loggedHa += areaHa ?? 0;
    if (source !== 'inspector_total' || !rawReported) continue;

    const { totalTons, totalHa } = rawReported;
    const mismatches = [];
    if (Number.isFinite(totalTons) && (loggedTons < totalTons - 0.0005 || loggedTons > totalTons + 0.0005)) {
      mismatches.push(`Logged tons changed since this report: now ${Number(loggedTons.toFixed(4))} t, report said ${Number(totalTons.toFixed(4))} t.`);
    }
    if (Number.isFinite(totalHa) && (loggedHa < totalHa - 0.005 || loggedHa > totalHa + 0.005)) {
      mismatches.push(`Logged area changed since this report: now ${Number(loggedHa.toFixed(3))} ha, report said ${Number(totalHa.toFixed(3))} ha.`);
    }
    if (mismatches.length) reasons.set(id, mismatches.join(' '));
  }

  return { ids: [...reasons.keys()], reasons };
}

function getCreditedHarvestAreaHa(areaHa, entries) {
  const loggedHa = sumLoggedHarvestAreaHa(entries);
  return Number(Math.min(areaHa || loggedHa, loggedHa).toFixed(2));
}

function knownFieldAreaHa(lot) {
  const area = Number(lot.areaHa);
  return Number.isFinite(area) && area > 0 ? area : 0;
}

export function sumParcelAreaHa(parcels, { round = true } = {}) {
  const total = parcels.reduce((sum, parcel) => sum + knownFieldAreaHa(parcel), 0);
  return round ? Number(total.toFixed(2)) : total;
}

export function hasLoggedHarvestOverrun(lot, entries = getLotHarvestEntries(lot)) {
  const area = knownFieldAreaHa(lot);
  return area > 0 && Math.round(sumLoggedHarvestAreaHa(entries) * 100) > Math.round(area * 100);
}

export function summarizeKnownHarvestArea(lots) {
  const totalHa = sumParcelAreaHa(lots, { round: false });
  let cutHa = 0;
  let remainingInStarted = 0;
  let lotsWithArea = 0;
  for (const lot of lots) {
    const area = knownFieldAreaHa(lot);
    if (!area) continue;
    lotsWithArea += 1;
    const credited = lot.harvestedAreaHa ?? getCreditedHarvestAreaHa(area, getLotHarvestEntries(lot));
    const cut = Math.min(area, Math.max(0, Number(credited) || 0));
    cutHa += cut;
    if (cut > 0) remainingInStarted += area - cut;
  }

  const remainingHa = Math.max(0, totalHa - cutHa);
  const startedHa = Math.min(remainingHa, remainingInStarted);
  const percent = totalHa > 0 ? Math.min(100, 100 * cutHa / totalHa) : 0;
  const startedPercent = totalHa > 0 ? Math.min(100 - percent, 100 * startedHa / totalHa) : 0;
  const displayCents = (area) => Math.round(Number(twoDecimalNumberFormat.format(area)) * 100);
  const remainingCents = displayCents(remainingHa);
  const startedCents = Math.min(remainingCents, displayCents(startedHa));
  // Assign the rounding residual to the last segment so the displayed amounts add up.
  return {
    totalHa, cutHa, remainingHa, lotsWithArea, percent, startedPercent,
    partlyCutRemainingHa: startedCents / 100,
    noCutRemainingHa: (remainingCents - startedCents) / 100,
    noCutPercent: 100 - percent - startedPercent,
  };
}

export function summarizeSeasonStatusCounts(lots = []) {
  let partiallyHarvested = 0;
  let harvestDue = 0;
  let upcoming = 0;
  let fullyHarvested = 0;
  for (const lot of lots) {
    if (isPartiallyHarvested(lot)) {
      partiallyHarvested += 1;
      continue;
    }
    const bucket = getCanonicalStatusBucket(lot);
    if (bucket === 'Harvest Due') harvestDue += 1;
    else if (bucket === 'Upcoming') upcoming += 1;
    else if (bucket === 'Fully Harvested') fullyHarvested += 1;
  }
  return {
    totalLots: lots.length,
    partiallyHarvested,
    harvestDue,
    upcoming,
    fullyHarvested,
  };
}

export function computeCropAgeMonths(plantingDate, fallbackMonths = 11) {
  if (!plantingDate) return Number(fallbackMonths) || 11;
  const parts = String(plantingDate).split('-').map(Number);
  const start = parts.length === 3 && parts.every(Number.isFinite)
    ? new Date(parts[0], parts[1] - 1, parts[2])
    : new Date(plantingDate);
  if (Number.isNaN(start.getTime())) return Number(fallbackMonths) || 11;
  const now = new Date();
  const diffMonths =
    (now.getFullYear() - start.getFullYear()) * 12 +
    (now.getMonth() - start.getMonth());
  return Math.max(1, diffMonths);
}

export function buildPolygonFromLatLng(lat, lng, areaHa = 5) {
  const centerLat = Number(lat) || 10.8185;
  const centerLng = Number(lng) || 123.0145;
  const safeAreaHa = Math.max(0.2, Number(areaHa) || 5);

  const halfSideMeters = Math.sqrt(safeAreaHa * 10000) / 2;
  const dLat = halfSideMeters / 111132;
  const dLng =
    halfSideMeters / (111412 * Math.cos((centerLat * Math.PI) / 180));

  return [
    [Number((centerLat + dLat).toFixed(6)), Number((centerLng - dLng).toFixed(6))],
    [Number((centerLat + dLat).toFixed(6)), Number((centerLng + dLng).toFixed(6))],
    [Number((centerLat - dLat).toFixed(6)), Number((centerLng + dLng).toFixed(6))],
    [Number((centerLat - dLat).toFixed(6)), Number((centerLng - dLng).toFixed(6))],
  ];
}

export function evaluateLotMetrics(lot, referenceDate = new Date()) {
  const areaHa = Number(lot?.areaHa) || 0;
  const expectedTcHa = Number(lot?.expectedTcHa) || DEFAULT_YIELD_TC_HA;
  const estimatedTons = Math.round(areaHa * expectedTcHa);
  const centroid = computeCentroidLatLng(lot);

  const cleanContact = sanitizeContactNumber(lot?.contactNumber);
  const rawDate = lot?.plannedHarvestDate
    ? String(lot.plannedHarvestDate).trim()
    : null;

  // Partial Harvest Progress evaluation
  const harvestEntries = getLotHarvestEntries(lot);
  const harvestedAreaHa = getCreditedHarvestAreaHa(areaHa, harvestEntries);
  const remainingAreaHa = Number(Math.max(0, areaHa - harvestedAreaHa).toFixed(2));

  let harvestProgress = 0;
  if (harvestedAreaHa > 0 && areaHa > 0) {
    if (harvestedAreaHa >= areaHa - 0.005) {
      harvestProgress = 100;
    } else {
      harvestProgress = Math.max(
        1,
        Math.min(99, Math.round((harvestedAreaHa / areaHa) * 100))
      );
    }
  }

  const harvestOngoing = normalizeHarvestOngoing(lot?.harvestOngoing !== undefined ? lot.harvestOngoing : lot?.dispatch?.harvestOngoing);
  const harvestTracker = getHarvestTracker({ ...lot, harvestOngoing, harvestProgress }, referenceDate, harvestEntries);

  // Production figures can come from either measured cuts or entries without area.
  const entriesWithTons = harvestEntries.filter((e) => toOptionalNum(e.tonsNetCane) !== null);
  const loggedTonsSum =
    entriesWithTons.length > 0
      ? Number(
          entriesWithTons
            .reduce((sum, e) => sum + Number(e.tonsNetCane), 0)
            .toFixed(3)
        )
      : null;

  const entriesWithLkg = harvestEntries.filter((e) => toOptionalNum(e.lkgTc) !== null);
  let loggedLkgAvg = null;
  if (entriesWithLkg.length > 0) {
    let weightedSum = 0;
    let weightTotal = 0;
    for (const e of entriesWithLkg) {
      const w = toOptionalNum(e.tonsNetCane) || Number(e.areaHa) || 1;
      weightedSum += Number(e.lkgTc) * w;
      weightTotal += w;
    }
    loggedLkgAvg = weightTotal > 0 ? Number((weightedSum / weightTotal).toFixed(3)) : null;
  }

  const effectiveTonsNetCane =
    loggedTonsSum !== null ? loggedTonsSum : toOptionalNum(lot?.tonsNetCane ?? lot?.tons_net_cane);
  const effectiveLkgTc =
    loggedLkgAvg !== null ? loggedLkgAvg : toOptionalNum(lot?.lkgTc ?? lot?.lkg_tc);

  let daysUntilHarvest = null;
  let formattedHarvestDate = null;
  let harvestTimelineLabel = 'No date scheduled yet';
  let status = 'No Date Set';
  let statusBadgeLabel = 'Unscheduled';
  let statusPriority = 4;
  let harvestPrecision = 'exact';
  let harvestWeek = null;
  let harvestWindowStart = null;
  let harvestWindowEnd = null;
  let harvestWindowRange = null;

  if (rawDate) {
    const todayMidnight = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate()
    );
    const parts = rawDate.split('-').map(Number);
    const targetMidnight =
      parts.length === 3 && parts.every(Number.isFinite)
        ? new Date(parts[0], parts[1] - 1, parts[2])
        : new Date(rawDate);

    if (!Number.isNaN(targetMidnight.getTime())) {
      formattedHarvestDate = targetMidnight.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      const weekday = targetMidnight.toLocaleDateString('en-US', {
        weekday: 'short',
      });

      const DAY_MS = 1000 * 60 * 60 * 24;
      const monthKey = `${targetMidnight.getFullYear()}-${pad2(targetMidnight.getMonth() + 1)}`;
      const weekWindow =
        lot?.harvestPrecision === 'week' ? getWeekWindow(monthKey, lot?.harvestWeek) : null;

      if (weekWindow) {
        const winStart = new Date(weekWindow.year, weekWindow.month - 1, weekWindow.startDay);
        const winEnd = new Date(weekWindow.year, weekWindow.month - 1, weekWindow.endDay);
        const range = formatWeekRange(monthKey, lot.harvestWeek);
        harvestPrecision = 'week';
        harvestWeek = Number(lot.harvestWeek);
        harvestWindowStart = weekWindow.start;
        harvestWindowEnd = weekWindow.end;
        harvestWindowRange = range;
        formattedHarvestDate = formatWeekLabel(monthKey, lot.harvestWeek);

        daysUntilHarvest = Math.round((winStart.getTime() - todayMidnight.getTime()) / DAY_MS);
        const daysAfterEnd = Math.round((todayMidnight.getTime() - winEnd.getTime()) / DAY_MS);
        const daysLeftInWindow = Math.round((winEnd.getTime() - todayMidnight.getTime()) / DAY_MS);
        const plural = (n) => (n === 1 ? '1 day' : `${n} days`);

        if (daysAfterEnd > 0) {
          harvestTimelineLabel = `Week passed • ${plural(daysAfterEnd)} overdue`;
          status = 'Harvest Due';
          statusBadgeLabel = 'Due for harvest';
          statusPriority = 1;
        } else if (daysUntilHarvest <= 0) {
          harvestTimelineLabel =
            daysLeftInWindow === 0
              ? `Week ends today • ${range}`
              : `Week in progress • ${plural(daysLeftInWindow)} left`;
          status = 'Harvest Due';
          statusBadgeLabel = 'In harvest week';
          statusPriority = 1;
        } else if (daysUntilHarvest <= 7) {
          harvestTimelineLabel =
            daysUntilHarvest === 1
              ? `Week starts tomorrow • ${range}`
              : `Week starts in ${daysUntilHarvest} days • ${range}`;
          status = 'Harvest Due';
          statusBadgeLabel = 'Due for harvest';
          statusPriority = 1;
        } else if (daysUntilHarvest <= 30) {
          harvestTimelineLabel = `Week starts in ${daysUntilHarvest} days • ${range}`;
          status = 'Upcoming';
          statusBadgeLabel = 'Upcoming harvest';
          statusPriority = 2;
        } else {
          harvestTimelineLabel = `Week starts in ${daysUntilHarvest} days • ${range}`;
          status = 'Planned Later';
          statusBadgeLabel = 'Scheduled later';
          statusPriority = 3;
        }
      } else {
        const diffMs = targetMidnight.getTime() - todayMidnight.getTime();
        daysUntilHarvest = Math.round(diffMs / DAY_MS);

        if (daysUntilHarvest < 0) {
          const overdueDays = Math.abs(daysUntilHarvest);
          harvestTimelineLabel =
            overdueDays === 1
              ? `${weekday} • 1 day overdue`
              : `${weekday} • ${overdueDays} days overdue`;
          status = 'Harvest Due';
          statusBadgeLabel = 'Due for harvest';
          statusPriority = 1;
        } else if (daysUntilHarvest === 0) {
          harvestTimelineLabel = `Today (${weekday}) • Ready to cut`;
          status = 'Harvest Due';
          statusBadgeLabel = 'Due today';
          statusPriority = 1;
        } else if (daysUntilHarvest === 1) {
          harvestTimelineLabel = `Tomorrow (${weekday}) • 1 day left`;
          status = 'Harvest Due';
          statusBadgeLabel = 'Due for harvest';
          statusPriority = 1;
        } else if (daysUntilHarvest <= 7) {
          harvestTimelineLabel = `This week (${weekday}) • ${daysUntilHarvest} days left`;
          status = 'Harvest Due';
          statusBadgeLabel = 'Due for harvest';
          statusPriority = 1;
        } else if (daysUntilHarvest <= 30) {
          harvestTimelineLabel = `${weekday} • ${daysUntilHarvest} days left`;
          status = 'Upcoming';
          statusBadgeLabel = 'Upcoming harvest';
          statusPriority = 2;
        } else {
          harvestTimelineLabel = `${weekday} • ${daysUntilHarvest} days left`;
          status = 'Planned Later';
          statusBadgeLabel = 'Scheduled later';
          statusPriority = 3;
        }
      }
    }
  }

  // Override status when partial or full harvest cuts have been logged
  if (harvestTracker.state === 'completed') {
    status = 'Fully Harvested';
    statusBadgeLabel = harvestTracker.source === 'override' ? 'Completed' : 'Fully harvested';
    statusPriority = 5;
    harvestTimelineLabel = harvestTracker.source === 'override'
      ? 'Marked complete manually' : `100% harvested (${harvestedAreaHa.toFixed(2)} ha cut)`;
  } else if (harvestTracker.state === 'ongoing') {
    status = 'Harvest Ongoing';
    statusBadgeLabel = 'Ongoing (Auto)';
    statusPriority = 0;
    harvestTimelineLabel =
      `Started ${formatHarvestDateReadable(harvestTracker.startedDate)} • day ${harvestTracker.day}` +
      (harvestProgress > 0 ? ` • ${remainingAreaHa.toFixed(2)} ha left` : '');
  } else if (harvestProgress > 0) {
    status = 'Partially Harvested';
    statusBadgeLabel = `${harvestProgress}% harvested`;
    statusPriority = 0;
    harvestTimelineLabel = `${harvestedAreaHa.toFixed(2)} / ${areaHa.toFixed(2)} ha cut (${remainingAreaHa.toFixed(2)} ha left)`;
  }

  const latNum = Number(lot?.latitude ?? centroid.latitude);
  const lngNum = Number(lot?.longitude ?? centroid.longitude);

  return {
    ...lot,
    contactNumber: cleanContact,
    areaHa,
    expectedTcHa,
    estimatedTons,
    tonsNetCane: effectiveTonsNetCane,
    lkgTc: effectiveLkgTc,
    harvestEntries,
    harvestOngoing,
    harvestTracker,
    harvestOngoingDay: harvestTracker.day ?? null,
    harvestedAreaHa,
    remainingAreaHa,
    harvestProgress,
    latitude: latNum,
    longitude: lngNum,
    coordText: lot?.coordText || `${latNum.toFixed(5)}, ${lngNum.toFixed(5)}`,
    plannedHarvestDate: rawDate || null,
    harvestPrecision,
    harvestWeek,
    harvestWindowStart,
    harvestWindowEnd,
    harvestWindowRange,
    formattedHarvestDate,
    daysUntilHarvest,
    harvestTimelineLabel,
    status,
    statusBadgeLabel,
    statusPriority,
  };
}

export function getStatusStyles(status) {
  const canonical = getCanonicalStatusBucket(status);

  if (canonical === 'Harvest Ongoing') {
    return {
      bar: 'bg-violet-500',
      text: 'text-violet-700 dark:text-violet-300',
      icon: 'text-violet-600 dark:text-violet-300',
      badge:
        'bg-violet-50 dark:bg-violet-950/70 text-violet-800 dark:text-violet-300 border-violet-300 dark:border-violet-700',
      dot: 'bg-violet-500',
      stroke: '#6d28d9',
      fill: '#8b5cf6',
      polygonStroke: '#6d28d9',
      polygonFill: '#8b5cf6',
    };
  }

  if (canonical === 'Partially Harvested') {
    return {
      bar: 'bg-gradient-to-r from-emerald-500 via-amber-500 to-emerald-500',
      text: 'text-amber-700 dark:text-amber-400',
      icon: 'text-amber-600 dark:text-amber-400',
      badge:
        'bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700',
      dot: 'bg-amber-500',
      stroke: '#f59e0b',
      fill: '#10b981',
      polygonStroke: '#f59e0b',
      polygonFill: '#10b981',
    };
  }

  if (canonical === 'Fully Harvested') {
    return {
      bar: 'bg-slate-500',
      text: 'text-slate-600 dark:text-slate-300',
      icon: 'text-slate-500 dark:text-slate-400',
      badge:
        'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700',
      dot: 'bg-slate-500',
      stroke: '#475569',
      fill: '#64748b',
      polygonStroke: '#475569',
      polygonFill: '#64748b',
    };
  }

  if (canonical === 'Harvest Due') {
    return {
      bar: 'bg-emerald-500',
      text: 'text-emerald-700 dark:text-emerald-400',
      icon: 'text-emerald-600 dark:text-emerald-400',
      badge:
        'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/80',
      dot: 'bg-emerald-500',
      stroke: '#059669',
      fill: '#10b981',
      polygonStroke: '#059669',
      polygonFill: '#10b981',
    };
  }

  if (canonical === 'Upcoming') {
    return {
      bar: 'bg-amber-500',
      text: 'text-amber-700 dark:text-amber-400',
      icon: 'text-amber-600 dark:text-amber-400',
      badge:
        'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/80',
      dot: 'bg-amber-500',
      stroke: '#d97706',
      fill: '#f59e0b',
      polygonStroke: '#d97706',
      polygonFill: '#f59e0b',
    };
  }

  if (canonical === 'Planned Later') {
    return {
      bar: 'bg-sky-500',
      text: 'text-sky-700 dark:text-sky-400',
      icon: 'text-sky-600 dark:text-sky-400',
      badge:
        'bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/80',
      dot: 'bg-sky-500',
      stroke: '#0284c7',
      fill: '#38bdf8',
      polygonStroke: '#0284c7',
      polygonFill: '#38bdf8',
    };
  }

  return {
    bar: 'bg-slate-400 dark:bg-slate-600',
    text: 'text-slate-500 dark:text-slate-400',
    icon: 'text-slate-400 dark:text-slate-500',
    badge:
      'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    dot: 'bg-slate-400 dark:bg-slate-500',
    stroke: '#64748b',
    fill: '#94a3b8',
    polygonStroke: '#64748b',
    polygonFill: '#94a3b8',
  };
}

export function exportLotsToCsv(
  lots = [],
  filename = 'CaneReadyPH_Planter_Lots.csv'
) {
  if (!Array.isArray(lots) || lots.length === 0) return;
  const headers = [
    'Lot ID',
    'Planter',
    'Contact Number',
    'Association',
    'Hacienda',
    'Barangay',
    'City',
    'Area (ha)',
    'Harvested (ha)',
    'Progress (%)',
    'Tons Net Cane (MT)',
    'LKG/TC',
    'Latitude',
    'Longitude',
    'Planned Harvest Date',
    'Status',
  ];

  const escapeCsv = (val) => {
    const str = String(val ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = lots.map((lot) => [
    lot.id,
    lot.planter,
    sanitizeContactNumber(lot.contactNumber),
    lot.association || '',
    lot.hacienda || '',
    lot.barangay || '',
    lot.city || '',
    Number(lot.areaHa || 0).toFixed(2),
    Number(lot.harvestedAreaHa || 0).toFixed(2),
    Number(lot.harvestProgress || 0),
    lot.tonsNetCane ?? '',
    lot.lkgTc ?? '',
    Number(lot.latitude || 0).toFixed(6),
    Number(lot.longitude || 0).toFixed(6),
    lot.formattedHarvestDate || lot.plannedHarvestDate || 'Unscheduled',
    lot.statusBadgeLabel || lot.status || 'No Date Set',
  ]);

  const csvContent =
    '\uFEFF' +
    [
      headers.map(escapeCsv).join(','),
      ...rows.map((r) => r.map(escapeCsv).join(',')),
    ].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const STORAGE_PREFIX = 'caneready_notifications_v1:';
const MAX_STORED_KEYS = 1000;

export const NOTIFICATION_SECTIONS = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'later', label: 'Later' },
];

/**
 * Build a stable notification key tied to lotId + scheduledDate so
 * rescheduling a lot produces a fresh unread notification.
 */
export function getNotificationKey(lot) {
  if (!lot?.id || !lot?.plannedHarvestDate) return null;
  const weekSuffix =
    lot.harvestPrecision === 'week' && lot.harvestWeek
      ? `:w${lot.harvestWeek}`
      : '';
  return `${lot.id}|${lot.plannedHarvestDate}${weekSuffix}`;
}

export function getNotificationStorageKey(user) {
  const rawScope = user?.id || user?.email || 'anon';
  const safeScope = String(rawScope)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_');
  return `${STORAGE_PREFIX}${safeScope || 'anon'}`;
}

function keyLotId(key) {
  const idx = String(key).indexOf('|');
  return idx === -1 ? String(key) : String(key).slice(0, idx);
}

function normalizeList(list, validLotIds) {
  if (!Array.isArray(list)) return [];
  const hasValidSet = validLotIds instanceof Set && validLotIds.size > 0;
  const deduped = [];
  const seen = new Set();

  for (const item of list) {
    if (typeof item !== 'string' || !item) continue;
    if (hasValidSet && !validLotIds.has(keyLotId(item))) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    deduped.push(item);
  }

  return deduped.length > MAX_STORED_KEYS
    ? deduped.slice(deduped.length - MAX_STORED_KEYS)
    : deduped;
}

export function pruneNotificationState(state, validLotIds) {
  const readList = normalizeList(Array.from(state?.readKeys || []), validLotIds);
  const hiddenList = normalizeList(Array.from(state?.hiddenKeys || []), validLotIds);
  return {
    readKeys: new Set(readList),
    hiddenKeys: new Set(hiddenList),
  };
}

export function loadNotificationState(user, validLotIds) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { readKeys: new Set(), hiddenKeys: new Set() };
    }
    const raw = window.localStorage.getItem(getNotificationStorageKey(user));
    if (!raw) return { readKeys: new Set(), hiddenKeys: new Set() };
    const parsed = JSON.parse(raw);
    return pruneNotificationState(
      {
        readKeys: parsed?.read || [],
        hiddenKeys: parsed?.hidden || [],
      },
      validLotIds
    );
  } catch {
    return { readKeys: new Set(), hiddenKeys: new Set() };
  }
}

export function saveNotificationState(user, state, validLotIds) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const pruned = pruneNotificationState(state, validLotIds);
    const payload = JSON.stringify({
      read: Array.from(pruned.readKeys),
      hidden: Array.from(pruned.hiddenKeys),
    });
    window.localStorage.setItem(getNotificationStorageKey(user), payload);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function formatShortScheduledDate(rawDate) {
  if (!rawDate) return '';
  const parts = String(rawDate).split('-').map(Number);
  const parsed =
    parts.length === 3 && parts.every(Number.isFinite)
      ? new Date(parts[0], parts[1] - 1, parts[2])
      : new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return String(rawDate);
  return parsed.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function classifyLotNotification(lot) {
  const days = typeof lot.daysUntilHarvest === 'number' ? lot.daysUntilHarvest : null;
  const timeline = String(lot.harvestTimelineLabel || '');

  if (lot.harvestPrecision === 'week') {
    if (/overdue/i.test(timeline)) {
      return { section: 'overdue', urgency: 'overdue', isDueSoon: true };
    }
    if (/Week ends today/i.test(timeline)) {
      return { section: 'today', urgency: 'due', isDueSoon: true };
    }
    if (days !== null && days <= 7) {
      return { section: 'week', urgency: 'due', isDueSoon: true };
    }
    return { section: 'later', urgency: 'upcoming', isDueSoon: false };
  }

  if (days !== null && days < 0) {
    return { section: 'overdue', urgency: 'overdue', isDueSoon: true };
  }
  if (days === 0) {
    return { section: 'today', urgency: 'due', isDueSoon: true };
  }
  if (days !== null && days <= 7) {
    return { section: 'week', urgency: 'due', isDueSoon: true };
  }
  return { section: 'later', urgency: 'upcoming', isDueSoon: false };
}

export function formatNotificationTimeLabel(lot) {
  const days = typeof lot.daysUntilHarvest === 'number' ? lot.daysUntilHarvest : null;
  const timeline = String(lot.harvestTimelineLabel || '');

  if (lot.harvestPrecision === 'week') {
    const dateLabel = lot.formattedHarvestDate || formatShortScheduledDate(lot.plannedHarvestDate);
    if (/overdue/i.test(timeline)) {
      const match = timeline.match(/(\d+\s+days?\s+overdue)/i);
      return `${match ? match[1] : 'Overdue'} · ${dateLabel}`;
    }
    if (/Week ends today/i.test(timeline)) {
      return `Week ends today · ${dateLabel}`;
    }
    if (/Week in progress/i.test(timeline)) {
      const match = timeline.match(/(\d+\s+days?\s+left)/i);
      return `${match ? `In harvest week (${match[1]})` : 'In harvest week'} · ${dateLabel}`;
    }
    if (days === 1) return `Starts tomorrow · ${dateLabel}`;
    if (days !== null && days <= 7) return `Starts in ${days} days · ${dateLabel}`;
    return days !== null ? `In ${days} days · ${dateLabel}` : dateLabel;
  }

  const shortDate = formatShortScheduledDate(lot.plannedHarvestDate);
  if (days === null) return shortDate;
  if (days < 0) {
    const overdueDays = Math.abs(days);
    return `Overdue ${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} · ${shortDate}`;
  }
  if (days === 0) return `Due today · ${shortDate}`;
  if (days === 1) return `Due tomorrow · ${shortDate}`;
  if (days <= 7) return `Due in ${days} days · ${shortDate}`;
  return `In ${days} days · ${shortDate}`;
}

/**
 * Transform evaluated lots into actionable notifications + unscheduled summary count.
 * Reuses existing caneCalculations fields without altering date calculations.
 */
export function buildNotificationData(lots = [], readKeys = new Set(), hiddenKeys = new Set()) {
  const items = [];
  let unscheduledCount = 0;

  for (const lot of lots) {
    if (!lot) continue;

    if (lot.status === 'No Date Set' || (!lot.plannedHarvestDate && !['Fully Harvested', 'Harvest Ongoing', 'Partially Harvested'].includes(lot.status))) {
      unscheduledCount += 1;
      continue;
    }

    if (!lot.plannedHarvestDate) continue;
    if (!['Harvest Due', 'Upcoming', 'Planned Later'].includes(lot.status)) continue;

    const key = getNotificationKey(lot);
    if (!key || hiddenKeys.has(key)) continue;

    const { section, urgency, isDueSoon } = classifyLotNotification(lot);
    const locationParts = [lot.hacienda, lot.barangay].filter(Boolean);
    const locationText = locationParts.length > 0
      ? `${locationParts.join(', ')}${lot.areaHa ? ` · ${Number(lot.areaHa).toFixed(2)} ha` : ''}`
      : lot.areaHa
        ? `${Number(lot.areaHa).toFixed(2)} ha`
        : 'Location not set';

    items.push({
      key,
      lot,
      section,
      urgency,
      isDueSoon,
      isRead: readKeys.has(key),
      locationText,
      timeLabel: formatNotificationTimeLabel(lot),
    });
  }

  const sectionOrder = { overdue: 0, today: 1, week: 2, later: 3 };
  items.sort((a, b) => {
    const secDiff = sectionOrder[a.section] - sectionOrder[b.section];
    if (secDiff !== 0) return secDiff;
    const dateDiff = String(a.lot.plannedHarvestDate || '').localeCompare(
      String(b.lot.plannedHarvestDate || '')
    );
    if (dateDiff !== 0) return dateDiff;
    return String(a.lot.id || '').localeCompare(String(b.lot.id || ''));
  });

  let unreadCount = 0;
  let dueCount = 0;
  for (const item of items) {
    if (!item.isRead) unreadCount += 1;
    if (item.isDueSoon) dueCount += 1;
  }

  return {
    items,
    unreadCount,
    dueCount,
    totalCount: items.length,
    unscheduledCount,
  };
}

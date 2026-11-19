export function sameStoredValue(left, right) {
  if (left === right) return true;
  if (left == null || right == null || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) =>
    Object.hasOwn(right, key) && sameStoredValue(left[key], right[key])
  );
}

export function classifyPendingError(error = '') {
  const message = String(error);
  if (/failed to fetch|networkerror|load failed|timeout|timed out|\b5\d\d\b/i.test(message)) return 'retry';
  return 'review';
}

export function pendingLotMessages(operations) {
  const lots = new Map();
  for (const op of operations) {
    const status = op.needsReview || (op.lastError && classifyPendingError(op.lastError) === 'review') ? 'review' : 'retry';
    if (lots.get(op.lotId)?.status === 'review') continue;
    const reason = status === 'retry'
      ? 'Connection unavailable. Saved on this device; retry when connected.'
      : op.lastError || 'Review this saved change before applying it.';
    lots.set(op.lotId, { lotId: op.lotId, status, reason });
  }
  return [...lots.values()];
}

export function getPendingChanges(current, patch) {
  const changes = [];
  const compare = (before, after, path) => {
    if (sameStoredValue(before, after)) return;
    if (before && after && typeof before === 'object' && typeof after === 'object' &&
        !Array.isArray(before) && !Array.isArray(after)) {
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        compare(before[key], after[key], [...path, key]);
      }
    } else {
      changes.push({ path: path.join('.'), before, after });
    }
  };
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) compare(current[key], value, [key]);
  }
  return changes;
}

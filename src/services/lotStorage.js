import { checkIsReadOnly } from '../utils/lotPermissions.js';

export const LEGACY_PENDING_KEY = 'caneready_pending_ops_v1';
const QUARANTINED_PENDING_KEY = 'caneready_pending_ops_quarantine_v1';
const LEGACY_CACHE_KEYS = [
  'caneready_lots_v1', 'caneready_lot_summaries_v1', 'caneready_multipolygons_v1',
  'caneready_holes_v1', 'caneready_orig_coords_v1', 'caneready_absorbed_lot_ids_v1',
  'caneready_known_db_ids_v1', 'caneready_kml_overlays_v1', 'caneready_kml_quick_defaults_v1',
];
let currentScope = null;

export function setLotStorageSession(project, user) {
  const key = user?.id && project
    ? [project, user.id, checkIsReadOnly(user) ? 'viewer' : 'editor'].map(encodeURIComponent).join(':')
    : null;
  if (key === (currentScope?.key ?? null)) return;
  currentScope = key ? { key, userId: user.id, editable: !checkIsReadOnly(user) } : null;
  try {
    const legacy = localStorage.getItem(LEGACY_PENDING_KEY);
    if (legacy !== null && localStorage.getItem(QUARANTINED_PENDING_KEY) === null) {
      localStorage.setItem(QUARANTINED_PENDING_KEY, legacy);
      localStorage.removeItem(LEGACY_PENDING_KEY);
    }
    for (const legacyKey of LEGACY_CACHE_KEYS) localStorage.removeItem(legacyKey);
  } catch {
    // Never read the old unowned queue during normal app use.
  }
}

export function getLotStorageScope() {
  return currentScope;
}

export function getLotStorageItem(key, scope = currentScope) {
  return scope ? localStorage.getItem(`${key}:${scope.key}`) : null;
}

export function setLotStorageItem(key, value, scope = currentScope) {
  if (scope) localStorage.setItem(`${key}:${scope.key}`, value);
}

export function removeLotStorageItem(key, scope = currentScope) {
  if (scope) localStorage.removeItem(`${key}:${scope.key}`);
}

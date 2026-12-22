import { getLotStorageItem, setLotStorageItem, removeLotStorageItem, getLotStorageScope } from './lotStorage.js';
import { supabase as sharedSupabase, createSessionClient } from '../supabaseClient.js';
import { INITIAL_LOTS } from '../data/initialLots';
import {
  computeCropAgeMonths,
  computeCentroidLatLng,
  buildPolygonFromLatLng,
  normalizeHarvestEntries,
  normalizeHarvestOngoing,
  normalizeHarvestActivity,
} from '../utils/caneCalculations';
import { LOTS_CACHE_KEY, LOT_SUMMARIES_CACHE_KEY } from './lotCacheKeys.js';
import { checkIsReadOnly } from '../utils/lotPermissions.js';
import { createFallbackApi, validateFallbackLots } from './fallbackApi.js';
import { sameStoredValue, getPendingChanges, classifyPendingError } from '../utils/pendingSync.js';
import { sendToTerminal } from '../utils/terminalLogger.js';
import { DEFAULT_MILLING_DESTINATION, normalizeMillingDestination } from '../utils/millingDestination.js';

export { MILLING_DESTINATIONS } from '../utils/millingDestination.js';

const fetchWithTimeout = createFallbackApi({
  origin: globalThis.location?.origin,
  development: import.meta.env?.DEV,
  configuredUrl: import.meta.env?.VITE_API_URL,
  getSession: () => supabase.auth.getSession(),
});

export const PENDING_OPS_KEY = 'caneready_pending_ops_v2';
const MULTI_POLYGONS_KEY = 'caneready_multipolygons_v1';
const HOLES_KEY = 'caneready_holes_v1';
const ORIG_COORDS_KEY = 'caneready_orig_coords_v1';
const ABSORBED_IDS_KEY = 'caneready_absorbed_lot_ids_v1';
const KNOWN_DB_IDS_KEY = 'caneready_known_db_ids_v1';
const LOT_SUMMARY_COLUMNS = [
  'id', 'hacienda', 'planter', 'sector', 'variety', 'crop_class', 'area_ha',
  'expected_tc_ha', 'planting_date', 'crop_age_months', 'label_pos', 'dispatch', 'harvest_entries', 'row_version', 'created_at',
].join(',');

export function getKnownDbLotIds() {
  try {
    const raw = getLotStorageItem(KNOWN_DB_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(parsed)
        ? parsed.map((id) => String(id).trim().toUpperCase())
        : []
    );
  } catch {
    return new Set();
  }
}

export function saveKnownDbLotIds(ids = []) {
  try {
    const current = getKnownDbLotIds();
    for (const id of ids) {
      if (id) current.add(String(id).trim().toUpperCase());
    }
    setLotStorageItem(KNOWN_DB_IDS_KEY, JSON.stringify(Array.from(current)));
  } catch {}
}

export const MULTI_COORDINATES_SQL =
  'alter table farm_lots add column if not exists multi_coordinates jsonb;';

export const supabase = sharedSupabase;

export function safeJsonParse(raw, fallback = null) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}


export function normalizeHoleRings(raw) {
  const parsed = typeof raw === 'string' ? safeJsonParse(raw, null) : raw;
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (ring) =>
      Array.isArray(ring) &&
      ring.length >= 3 &&
      ring.every(
        (pt) =>
          Array.isArray(pt) &&
          pt.length >= 2 &&
          Number.isFinite(Number(pt[0])) &&
          Number.isFinite(Number(pt[1]))
      )
  );
}

export function getSavedHolesMap() {
  try {
    const raw = getLotStorageItem(HOLES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveHolesForLot(lotId, holes) {
  try {
    const map = getSavedHolesMap();
    const clean = normalizeHoleRings(holes);
    if (clean.length > 0) {
      map[String(lotId)] = clean;
    } else {
      delete map[String(lotId)];
    }
    setLotStorageItem(HOLES_KEY, JSON.stringify(map));
  } catch {}
}


export function getSavedOriginalCoordsMap() {
  try {
    const raw = getLotStorageItem(ORIG_COORDS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveOriginalCoordsForLot(lotId, coords) {
  try {
    const map = getSavedOriginalCoordsMap();
    if (Array.isArray(coords) && coords.length >= 3) {
      map[String(lotId)] = coords;
    } else {
      delete map[String(lotId)];
    }
    setLotStorageItem(ORIG_COORDS_KEY, JSON.stringify(map));
  } catch {}
}

export function computeRingAreaHa(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  const R = 6378137;
  const lat0 = (Number(ring[0][0]) * Math.PI) / 180;
  const cosLat = Math.cos(lat0);
  let areaSqM = 0;
  for (let i = 0; i < ring.length; i++) {
    const [lat1, lng1] = ring[i];
    const [lat2, lng2] = ring[(i + 1) % ring.length];
    const x1 = ((Number(lng1) * Math.PI) / 180) * R * cosLat;
    const y1 = ((Number(lat1) * Math.PI) / 180) * R;
    const x2 = ((Number(lng2) * Math.PI) / 180) * R * cosLat;
    const y2 = ((Number(lat2) * Math.PI) / 180) * R;
    areaSqM += x1 * y2 - x2 * y1;
  }
  return Number((Math.abs(areaSqM) / 20000).toFixed(2));
}

export function normalizeMultiCoordinates(raw) {
  const parsed = typeof raw === 'string' ? safeJsonParse(raw, null) : raw;
  if (!Array.isArray(parsed)) return null;
  const rings = parsed.filter(
    (ring) =>
      Array.isArray(ring) &&
      ring.length >= 3 &&
      ring.every(
        (pt) =>
          Array.isArray(pt) &&
          pt.length >= 2 &&
          Number.isFinite(Number(pt[0])) &&
          Number.isFinite(Number(pt[1]))
      )
  );
  return rings.length > 1 ? rings : null;
}

export function loadCachedLots({ includeGeometry = true } = {}) {
  const keys = includeGeometry
    ? [LOTS_CACHE_KEY, LOT_SUMMARIES_CACHE_KEY]
    : [LOT_SUMMARIES_CACHE_KEY, LOTS_CACHE_KEY];
  try {
    for (const key of keys) {
      const lots = safeJsonParse(getLotStorageItem(key), null);
      if (Array.isArray(lots)) return { lots, isCache: true, hasGeometry: key === LOTS_CACHE_KEY };
    }
  } catch {}
  return { lots: INITIAL_LOTS, isCache: false, hasGeometry: true };
}

export function saveCachedLots(lots, { includeGeometry = true } = {}) {
  if (!Array.isArray(lots)) return;
  try {
    const summaries = lots.map(({
      coordinates, multiCoordinates, cutGeometry, holes, originalGeometry, originalCoordinates,
      storedBoundary, storedMultiCoordinates, ...summary
    }) => summary);
    setLotStorageItem(LOT_SUMMARIES_CACHE_KEY, JSON.stringify(summaries));
    if (includeGeometry) setLotStorageItem(LOTS_CACHE_KEY, JSON.stringify(lots));
  } catch {}
}

export function getPendingOperations(scope = getLotStorageScope()) {
  if (!scope?.editable) return [];
  try {
    const raw = getLotStorageItem(PENDING_OPS_KEY, scope);
    const parsed = safeJsonParse(raw, []);
    return Array.isArray(parsed) ? parsed.filter((op) => op?.owner === scope.key) : [];
  } catch {
    return [];
  }
}

export function savePendingOperations(ops, scope = getLotStorageScope()) {
  if (!scope?.editable) return;
  try {
    setLotStorageItem(PENDING_OPS_KEY, JSON.stringify(ops), scope);
  } catch {}
}

export function enqueuePendingOperation(op, scope = getLotStorageScope()) {
  if (!scope?.editable) return [];
  const current = getPendingOperations(scope);
  const previous = current.find((item) => item.lotId === op.lotId && item.type === op.type);
  const filtered = current.filter(
    (item) =>
      !(item.lotId === op.lotId && item.type === op.type && op.type !== 'CREATE_LOT')
  );
  let nextOp = op;
  if (op.type === 'UPDATE_DISPATCH' && previous?.payload) {
    const prevPatch = previous.payload.patch;
    const currPatch = op.payload?.patch;
    const combinedPatch =
      prevPatch && typeof prevPatch === 'object' && currPatch && typeof currPatch === 'object'
        ? { ...prevPatch, ...currPatch }
        : undefined;
    const combinedDispatch = mergeLotDispatch(
      { dispatch: previous.payload.dispatch },
      currPatch ?? op.payload?.dispatch
    );
    nextOp = {
      ...op,
      payload: {
        ...op.payload,
        dispatch: combinedDispatch,
        ...(combinedPatch ? { patch: combinedPatch } : {}),
      },
    };
  }
  const entry = {
    opId:
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : 'op-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    timestamp: new Date().toISOString(),
    ...nextOp,
    expectedVersion: previous ? previous.expectedVersion : nextOp.expectedVersion,
    owner: scope.key,
  };
  const next = [...filtered, entry];
  savePendingOperations(next, scope);
  return next;
}

export function getAllKnownLotIds(existingLots = []) {
  const cached = loadCachedLots().lots || [];
  const pending = getPendingOperations() || [];
  const absorbed = Array.from(getAbsorbedLotIds());
  const dbIds = Array.from(getKnownDbLotIds());

  const set = new Set();
  for (const l of INITIAL_LOTS) {
    if (l?.id) set.add(String(l.id).trim().toUpperCase());
  }
  for (const l of existingLots) {
    if (l?.id) set.add(String(l.id).trim().toUpperCase());
  }
  for (const l of cached) {
    if (l?.id) set.add(String(l.id).trim().toUpperCase());
  }
  for (const op of pending) {
    if (op?.lotId) set.add(String(op.lotId).trim().toUpperCase());
    if (op?.payload?.id) set.add(String(op.payload.id).trim().toUpperCase());
  }
  for (const id of absorbed) {
    if (id) set.add(String(id).trim().toUpperCase());
  }
  for (const id of dbIds) {
    if (id) set.add(String(id).trim().toUpperCase());
  }
  return set;
}

export function nextAvailableLotId(baseId, extraKnownIds = []) {
  const taken = getAllKnownLotIds();
  for (const id of extraKnownIds) {
    if (id) taken.add(String(id).trim().toUpperCase());
  }

  const clean = String(baseId || 'LOT-S100').trim().toUpperCase();
  if (!taken.has(clean)) {
    return clean;
  }

  const match = clean.match(/^(.*?)(\d+)$/);
  const prefix = match ? match[1] : `${clean}-`;
  let maxNum = match ? parseInt(match[2], 10) : 100;

  for (const existing of taken) {
    if (existing.startsWith(prefix)) {
      const rest = existing.slice(prefix.length);
      if (/^\d+$/.test(rest)) {
        const n = parseInt(rest, 10);
        if (n > maxNum) maxNum = n;
      }
    }
  }

  let candidateNum = maxNum + 1;
  while (taken.has(`${prefix}${candidateNum}`)) {
    candidateNum++;
  }
  return `${prefix}${candidateNum}`;
}

export function generateSequentialLotId(existingLots = [], cityOrSector = 'Silay City') {
  const match = String(cityOrSector).match(/^([A-Z])/i);
  const letter = match ? match[1].toUpperCase() : 'A';
  const prefix = `LOT-${letter}`;
  const taken = getAllKnownLotIds(existingLots);

  let maxNum = 100;
  for (const id of taken) {
    if (id.startsWith(prefix)) {
      const rest = id.slice(prefix.length);
      if (/^\d+$/.test(rest)) {
        const n = parseInt(rest, 10);
        if (n > maxNum) maxNum = n;
      }
    }
  }

  let candidate = `${prefix}${maxNum + 1}`;
  let step = 2;
  while (taken.has(candidate)) {
    candidate = `${prefix}${maxNum + step}`;
    step++;
  }
  return candidate;
}

function parseSavedCoordinates(row) {
  if (Array.isArray(row.coordinates) && row.coordinates.length >= 3) {
    return row.coordinates;
  }
  if (typeof row.svg_points === 'string' && row.svg_points.trim().startsWith('[')) {
    const parsed = safeJsonParse(row.svg_points, null);
    if (Array.isArray(parsed) && parsed.length >= 3) return parsed;
  }
  return null;
}

function parseCoordinates(row, labelPos, areaHa, savedCoordinates) {
  if (savedCoordinates) return savedCoordinates;
  if (labelPos && Number.isFinite(Number(labelPos.lat)) && Number.isFinite(Number(labelPos.lng))) {
    return buildPolygonFromLatLng(Number(labelPos.lat), Number(labelPos.lng), areaHa);
  }
  const fallback = INITIAL_LOTS.find((l) => l.id === row.id);
  return fallback ? fallback.coordinates : null;
}

function toOptionalNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function fromSqlRow(row, { includeGeometry = true } = {}) {
  const fallbackSeed = INITIAL_LOTS.find((l) => l.id === row.id) || {};
  const plantingDate = row.planting_date ?? row.plantingDate ?? '2025-11-01';
  const storedAge = Number(row.crop_age_months ?? row.cropAgeMonths ?? 0);
  const cropAgeMonths = computeCropAgeMonths(plantingDate, storedAge);
  const areaHa = Number(row.area_ha ?? row.areaHa ?? 0);

  const rawLabelPos = row.label_pos ?? row.labelPos;
  const labelPos = typeof rawLabelPos === 'string' ? safeJsonParse(rawLabelPos, null) : rawLabelPos ?? null;

  const dispatchObj =
    typeof row.dispatch === 'string'
      ? safeJsonParse(row.dispatch, null)
      : row.dispatch ?? null;

  const savedCoordinates = includeGeometry ? parseSavedCoordinates(row) : null;
  const coordinates = includeGeometry ? parseCoordinates(row, labelPos, areaHa, savedCoordinates) : null;
  const centroid = computeCentroidLatLng({
    coordinates,
    latitude: row.latitude ?? labelPos?.lat,
    longitude: row.longitude ?? labelPos?.lng,
  });

  const cutGeometry = row.cut_geometry ?? row.cutGeometry ?? null;
  const multiCoordinates = includeGeometry ? normalizeMultiCoordinates(
    row.multi_coordinates ??
      row.multiCoordinates ??
      (cutGeometry ? null : labelPos?.multiCoordinates ?? dispatchObj?.multiCoordinates)
  ) : null;

  const contactNumber =
    row.contactNumber ??
    row.contact_number ??
    labelPos?.contactNumber ??
    dispatchObj?.contactNumber ??
    fallbackSeed.contactNumber ??
    '';

  const association =
    row.association ??
    labelPos?.association ??
    dispatchObj?.association ??
    fallbackSeed.association ??
    'APSSI';

  const savedBarangay = row.barangay ?? labelPos?.barangay ?? dispatchObj?.barangay;
  const savedCity = row.city ?? labelPos?.city ?? dispatchObj?.city;
  const barangay = savedBarangay ?? fallbackSeed.barangay ?? 'Brgy. Hawaiian';
  const city = savedCity ?? fallbackSeed.city ?? 'Silay City';

  const tonsNetCane = toOptionalNumber(
    row.tonsNetCane ?? row.tons_net_cane ?? labelPos?.tonsNetCane ?? dispatchObj?.tonsNetCane
  );
  const lkgTc = toOptionalNumber(
    row.lkgTc ?? row.lkg_tc ?? labelPos?.lkgTc ?? dispatchObj?.lkgTc
  );

  // Which copy of the harvest cuts to trust. The app writes cuts into `dispatch`, but the
  // table also has a legacy `harvest_entries` column that is usually just an empty []. The
  // old code read that column first, and because [] is not null it always won, so saved cuts
  // looked lost after a refresh. Order now: app-shaped lot (cache / pending) -> dispatch
  // (authoritative, even when empty) -> legacy column (only if it has data) -> label_pos.
  const pickHarvestEntries = () => {
    if (row.harvestEntries !== undefined && row.harvestEntries !== null) {
      return row.harvestEntries;
    }
    const d = dispatchObj?.harvestEntries;
    if (Array.isArray(d) || (typeof d === 'string' && d.trim())) return d;
    const legacy = normalizeHarvestEntries(row.harvest_entries);
    if (legacy.length > 0) return legacy;
    return labelPos?.harvestEntries ?? [];
  };
  const harvestEntries = normalizeHarvestEntries(pickHarvestEntries());
  const harvestOngoing = normalizeHarvestOngoing(
    row.harvestOngoing !== undefined ? row.harvestOngoing : dispatchObj?.harvestOngoing
  );

  const plannedHarvestDate =
    row.plannedHarvestDate ?? dispatchObj?.scheduledDate ?? null;
  const harvestNotes =
    row.harvestNotes ?? dispatchObj?.notes ?? dispatchObj?.brigadeLeader ?? '';
  const harvestPrecision =
    (row.harvestPrecision ?? dispatchObj?.precision) === 'week' ? 'week' : 'exact';
  const harvestWeek =
    harvestPrecision === 'week'
      ? Number(row.harvestWeek ?? dispatchObj?.week) || null
      : null;

  return {
    id: row.id,
    createdAt: row.created_at ?? row.createdAt ?? null,
    hacienda: row.hacienda,
    planter: row.planter,
    contactNumber,
    association,
    projectType: (row.project_type ?? row.projectType ?? labelPos?.project_type) === 'monitoring' ? 'monitoring' : 'harvest',
    millingDestination: row.millingDestination ?? labelPos?.milling_destination ?? null,
    barangay,
    city,
    sector: row.sector || `${city} (${barangay})`,
    variety: row.variety || 'Phil 2006-2289',
    cropClass: row.crop_class ?? row.cropClass ?? 'Plant Cane',
    areaHa,
    expectedTcHa: Number(row.expected_tc_ha ?? row.expectedTcHa ?? 75),
    tonsNetCane,
    lkgTc,
    harvestEntries,
    harvestOngoing,
    plantingDate,
    cropAgeMonths,
    plannedHarvestDate,
    harvestPrecision,
    harvestWeek,
    harvestNotes,
    latitude: centroid.latitude,
    longitude: centroid.longitude,
    coordinates,
    hasMappedBoundary: includeGeometry && Boolean(multiCoordinates || (row.hasMappedBoundary ?? savedCoordinates)),
    multiCoordinates,
    cutGeometry,
    holes: cutGeometry ? normalizeHoleRings(cutGeometry.holes) : row.holes,
    originalGeometry: cutGeometry ? cutGeometry.original ?? null : row.originalGeometry ?? null,
    originalCoordinates: cutGeometry ? null : row.originalCoordinates,
    rowVersion: row.row_version ?? row.rowVersion ?? null,
    storedBoundary: row.svg_points ?? row.svgPoints ?? row.storedBoundary ?? null,
    storedMultiCoordinates: row.storedMultiCoordinates ?? row.multi_coordinates ?? null,
    gisLocationIncomplete: row.gisLocationIncomplete ?? (!String(savedBarangay ?? '').trim() || !String(savedCity ?? '').trim()),
    dispatch: {
      scheduledDate: plannedHarvestDate,
      precision: harvestPrecision,
      week: harvestWeek,
      notes: harvestNotes,
      contactNumber,
      association,
      ...(savedBarangay !== undefined
        ? { barangay: String(savedBarangay ?? '') }
        : fallbackSeed.barangay !== undefined
        ? { barangay: String(fallbackSeed.barangay) }
        : {}),
      ...(savedCity !== undefined
        ? { city: String(savedCity ?? '') }
        : fallbackSeed.city !== undefined
        ? { city: String(fallbackSeed.city) }
        : {}),
      harvestEntries,
      ...(dispatchObj?.multiCoordinates !== undefined
        ? { multiCoordinates: normalizeMultiCoordinates(dispatchObj.multiCoordinates) }
        : {}),
      harvestOngoing,
      harvestActivity: normalizeHarvestActivity(dispatchObj?.harvestActivity ?? row.harvestActivity),
    },
  };
}

export function mergeLotsWithPendingOps(remoteLots, pendingOps = getPendingOperations()) {
  if (!Array.isArray(pendingOps) || pendingOps.length === 0) {
    return remoteLots.map((l) => ({ ...l, pendingSync: false }));
  }

  const lotMap = new Map(
    remoteLots.map((lot) => [lot.id, { ...lot, pendingSync: false }])
  );

  for (const op of pendingOps) {
    const { type, lotId, payload } = op;
    if (['CREATE_LOT', 'RESTORE_LOT'].includes(type) && payload) {
      lotMap.set(lotId, { ...fromSqlRow(payload), pendingSync: true });
    } else if (type === 'DELETE_LOT') {
      lotMap.delete(lotId);
    } else if (lotMap.has(lotId)) {
      const current = lotMap.get(lotId);
      if (type === 'UPDATE_DETAILS') {
        lotMap.set(lotId, { ...current, ...payload, pendingSync: true });
      } else if (type === 'UPDATE_BOUNDARY') {
        lotMap.set(lotId, {
          ...current,
          coordinates: payload.coordinates,
          areaHa: payload.areaHa ?? current.areaHa,
          latitude: payload.latitude ?? current.latitude,
          longitude: payload.longitude ?? current.longitude,
          pendingSync: true,
        });
      } else if (type === 'UPDATE_DISPATCH') {
        const mergedDispatch = mergeLotDispatch(current, payload?.patch ?? payload?.dispatch);
        lotMap.set(lotId, {
          ...current,
          plannedHarvestDate: mergedDispatch.scheduledDate,
          harvestPrecision: mergedDispatch.precision,
          harvestWeek: mergedDispatch.week,
          harvestNotes: mergedDispatch.notes,
          harvestEntries: mergedDispatch.harvestEntries,
          harvestOngoing: mergedDispatch.harvestOngoing ?? null,
          ...(mergedDispatch.multiCoordinates !== undefined
            ? { multiCoordinates: mergedDispatch.multiCoordinates ?? current.multiCoordinates }
            : {}),
          ...(mergedDispatch.barangay !== undefined ? { barangay: mergedDispatch.barangay } : {}),
          ...(mergedDispatch.city !== undefined ? { city: mergedDispatch.city } : {}),
          dispatch: mergedDispatch,
          pendingSync: true,
        });
      }
    }
  }

  return Array.from(lotMap.values());
}

function formatSupabaseError(error) {
  if (!error) return 'Unknown Supabase error';
  if (error.code === '23505') {
    return 'Lot ID already exists (PK conflict 23505). Please use the next sequential ID.';
  }
  const base = error.message || String(error);
  return error.code ? `${base} (code ${error.code})` : base;
}

function withExpectedVersion(query, version) {
  return version ? query.eq('row_version', version) : query;
}

async function verifyQueuedWrite(client, lotId, patch) {
  const { data, error } = await client.from('farm_lots').select('*').eq('id', lotId).maybeSingle();
  if (error) return { ok: false, error: formatSupabaseError(error) };
  if (patch === null && !data) return { ok: true, error: null };
  if (data && patch && getPendingChanges(data, patch).length === 0) {
    return { ok: true, data, error: null, source: 'Supabase Cloud DB' };
  }
  return {
    ok: false, code: 'LOT_CONFLICT',
    error: data
      ? 'Lot changed since this edit was queued. Review it before retrying.'
      : 'This lot could not be found. Check your access before retrying.',
  };
}

export async function fetchAllLots({ includeGeometry = true } = {}) {
  const scope = getLotStorageScope();
  let lastErrorMsg = null;

  if (supabase) {
    try {
      let hasGeometry = includeGeometry;
      let { data, error } = await supabase
        .from('farm_lots')
        .select(includeGeometry ? '*' : LOT_SUMMARY_COLUMNS)
        .order('id', { ascending: true });

      // Older databases may predate the legacy harvest_entries column.
      if (!includeGeometry && ['42703', 'PGRST204'].includes(error?.code)) {
        ({ data, error } = await supabase.from('farm_lots').select('*').order('id', { ascending: true }));
        hasGeometry = true;
      }

      if (error) {
        lastErrorMsg = `Supabase read error: ${formatSupabaseError(error)}`;
      } else if (Array.isArray(data)) {
        if (scope !== getLotStorageScope()) throw new Error('Account changed during sync.');
        saveKnownDbLotIds(data.map((r) => r?.id).filter(Boolean));
        const merged = mergeLotsWithPendingOps(data.map((row) => fromSqlRow(row, { includeGeometry: hasGeometry })));
        return {
          ok: true,
          lots: merged,
          hasGeometry,
          source: 'Supabase Cloud DB',
          online: true,
          isOfflineCopy: false,
          error: null,
        };
      }
    } catch (err) {
      lastErrorMsg = `Supabase network failure: ${err.message}`;
    }
  }

  try {
    if (scope !== getLotStorageScope()) throw new Error('Account changed during sync.');
    const res = await fetchWithTimeout('/lots');
    if (res.ok) {
      const data = validateFallbackLots(await res.json());
      if (scope !== getLotStorageScope()) throw new Error('Account changed during sync.');
      const merged = mergeLotsWithPendingOps(data.map((row) => fromSqlRow(row)));
      return {
        ok: true,
        lots: merged,
        hasGeometry: true,
        source: 'Express API Server',
        online: true,
        isOfflineCopy: false,
        error: null,
      };
    }
  } catch (err) {
    if (!lastErrorMsg) {
      lastErrorMsg = `Offline (${err.message})`;
    }
  }

  if (scope !== getLotStorageScope()) throw new Error('Account changed during sync.');
  const { lots: cachedLots, isCache, hasGeometry } = loadCachedLots({ includeGeometry });
  const mergedOffline = mergeLotsWithPendingOps(cachedLots.map((row) => fromSqlRow(row, { includeGeometry: hasGeometry })));
  return {
    ok: false,
    lots: mergedOffline,
    hasGeometry,
    canCache: isCache,
    source: isCache ? 'Offline copy (cached)' : 'Offline copy (demo data)',
    online: false,
    isOfflineCopy: true,
    error: lastErrorMsg || 'Database unreachable. Showing offline copy.',
  };
}

export async function fetchSavedLotRegistration(id, signal) {
  if (!supabase) throw new Error('Connect to the database to check the saved lot.');
  const query = supabase.from('farm_lots').select('id,planter,sector,label_pos,dispatch,row_version').eq('id', id);
  const { data, error } = await (signal ? query.abortSignal(signal) : query).maybeSingle();
  if (error) throw new Error('Could not check the saved lot. Please try again.');
  if (!data) throw new Error('This lot could not be found in the database.');
  return {
    lot: fromSqlRow(data, { includeGeometry: false }),
  };
}

export function getFarmLotCreateMetadata(lot) {
  const raw = lot.label_pos ?? lot.labelPos;
  const parsed = typeof raw === 'string' ? safeJsonParse(raw, null) : raw;
  const labelPos = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  const name = normalizeMillingDestination(lot.millingDestination ?? labelPos.milling_destination);
  return { labelPos, millingDestination: name === '' ? DEFAULT_MILLING_DESTINATION : name };
}

export async function createFarmLot(newLot, client = supabase) {
  const scope = getLotStorageScope();
  const { millingDestination, labelPos, label_pos, projectType: currentProjectMode, ...registration } = newLot;
  const { labelPos: existingLabelPos, millingDestination: destination } = getFarmLotCreateMetadata(newLot);
  if (destination === null) return { ok: false, error: 'Enter a milling destination of 60 characters or fewer.' };
  let supabaseError = null;
  const todayIso = new Date().toISOString().split('T')[0];
  let finalId = nextAvailableLotId(newLot.id);

  const normalizedMulti = normalizeMultiCoordinates(newLot.multiCoordinates);
  const normalizedEntries = normalizeHarvestEntries(newLot.harvestEntries);

  const metaPayload = {
    lat: Number(newLot.latitude) || 10.8185,
    lng: Number(newLot.longitude) || 123.0145,
    contactNumber: newLot.contactNumber || '',
    association: newLot.association || 'APSSI',
    project_type: currentProjectMode || 'harvest',
    barangay: newLot.barangay || '',
    city: newLot.city || 'Silay City',
    tonsNetCane: toOptionalNumber(newLot.tonsNetCane),
    lkgTc: toOptionalNumber(newLot.lkgTc),
    harvestEntries: normalizedEntries,
    ...(normalizedMulti ? { multiCoordinates: normalizedMulti } : {}),
    ...existingLabelPos,
    milling_destination: destination,
  };

  const dispatchPayload = {
    scheduledDate: newLot.plannedHarvestDate || null,
    precision: newLot.harvestPrecision === 'week' ? 'week' : 'exact',
    week: newLot.harvestPrecision === 'week' ? newLot.harvestWeek ?? null : null,
    notes: newLot.harvestNotes || '',
    contactNumber: newLot.contactNumber || '',
    association: newLot.association || 'APSSI',
    barangay: newLot.barangay || '',
    city: newLot.city || 'Silay City',
    harvestEntries: normalizedEntries,
    ...(normalizeHarvestOngoing(newLot.harvestOngoing)
      ? { harvestOngoing: normalizeHarvestOngoing(newLot.harvestOngoing) }
      : {}),
    ...(normalizedMulti ? { multiCoordinates: normalizedMulti } : {}),
  };

  if (client) {
    const extraCollisionIds = [];

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const { data, error } = await client
          .from('farm_lots')
          .insert([
            {
              id: finalId,
              hacienda: newLot.hacienda,
              planter: newLot.planter,
              sector: newLot.city
                ? `${newLot.city} - ${newLot.barangay || ''}`
                : newLot.sector || 'Silay City',
              variety: newLot.variety || 'Phil 2006-2289',
              crop_class: newLot.cropClass || 'Plant Cane',
              area_ha: newLot.areaHa,
              expected_tc_ha: newLot.expectedTcHa || 75,
              planting_date: newLot.plantingDate || todayIso,
              crop_age_months: newLot.cropAgeMonths || 0,
              svg_points: newLot.coordinates ? JSON.stringify(newLot.coordinates) : null,
              ...(normalizedMulti ? { multi_coordinates: normalizedMulti } : {}),
              label_pos: metaPayload,
              dispatch: dispatchPayload,
            },
          ])
          .select();

        if (error) {
          if (error.code === '23505') {
            extraCollisionIds.push(finalId);
            const { data: dbRows } = await client.from('farm_lots').select('id');
            if (Array.isArray(dbRows)) {
              for (const r of dbRows) {
                if (r?.id) extraCollisionIds.push(r.id);
              }
            }
            if (scope !== getLotStorageScope()) return { ok: false, error: 'Account changed during sync.' };
            saveKnownDbLotIds(extraCollisionIds);
            finalId = nextAvailableLotId(finalId, extraCollisionIds);
            continue;
          }
          supabaseError = formatSupabaseError(error);
          break;
        } else if (!data || data.length === 0) {
          supabaseError = 'Insert blocked by Supabase RLS policy (0 rows returned).';
          break;
        } else {
          if (scope === getLotStorageScope()) saveKnownDbLotIds([finalId]);
          return {
            ok: true,
            id: finalId,
            error: null,
            source: 'Supabase Cloud DB',
            data: data[0],
          };
        }
      } catch (err) {
        supabaseError = err.message;
        break;
      }
    }
  }

  // Supabase is the source of truth for reads. If it rejected this write, do NOT
  // report success from the Express fallback: the next refresh would read Supabase
  // again and the change would silently disappear. Fail so it is queued and shown.
  if (client) {
    console.error('[CaneReadyPH] create failed:', supabaseError);
    return { ok: false, id: finalId, error: supabaseError || 'Failed to save lot', source: 'Supabase Cloud DB' };
  }

  if (currentProjectMode === 'monitoring') {
    return { ok: false, id: finalId, error: 'Connect to Supabase to sync Crop Monitoring lots.' };
  }

  try {
    const res = await fetchWithTimeout('/lots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...registration, id: finalId,
        labelPos: { ...existingLabelPos, milling_destination: destination } }),
    });
    if (res.ok) {
      if (scope === getLotStorageScope()) saveKnownDbLotIds([finalId]);
      const data = await res.json().catch(() => null);
      return { ok: true, id: finalId, error: null, source: 'Express API Server', data };
    }
  } catch (err) {
    return {
      ok: false,
      id: finalId,
      error: supabaseError || `Write failed while offline (${err.message})`,
      source: supabase ? 'Supabase Cloud DB' : 'Express API Server',
    };
  }

  return {
    ok: false,
    id: finalId,
    error: supabaseError || 'Failed to save lot',
    source: 'Supabase Cloud DB',
  };
}

function buildLotDetailsRow(updates) {
  const currentProjectMode = updates.projectType;
  const normalizedEntries = normalizeHarvestEntries(updates.harvestEntries);

  const metaPayload = {
    lat: Number(updates.latitude) || 10.8185,
    lng: Number(updates.longitude) || 123.0145,
    contactNumber: updates.contactNumber || '',
    association: updates.association || 'APSSI',
    project_type: currentProjectMode || 'harvest',
    ...(updates.millingDestination ? { milling_destination: updates.millingDestination } : {}),
    barangay: updates.barangay || '',
    city: updates.city || 'Silay City',
    tonsNetCane: toOptionalNumber(updates.tonsNetCane),
    lkgTc: toOptionalNumber(updates.lkgTc),
    harvestEntries: normalizedEntries,
  };

  const dispatchPayload = {
    scheduledDate: updates.plannedHarvestDate || null,
    precision: updates.harvestPrecision === 'week' ? 'week' : 'exact',
    week: updates.harvestPrecision === 'week' ? updates.harvestWeek ?? null : null,
    notes: updates.harvestNotes || '',
    contactNumber: updates.contactNumber || '',
    association: updates.association || 'APSSI',
    barangay: updates.barangay || '',
    city: updates.city || 'Silay City',
    harvestEntries: normalizedEntries,
    ...(normalizeHarvestOngoing(updates.harvestOngoing)
      ? { harvestOngoing: normalizeHarvestOngoing(updates.harvestOngoing) }
      : {}),
    ...(updates.harvestActivity?.length ? { harvestActivity: normalizeHarvestActivity(updates.harvestActivity) } : {}),
  };

  const row = {
    hacienda: updates.hacienda,
    planter: updates.planter,
    sector: updates.city
      ? `${updates.city} - ${updates.barangay || ''}`
      : updates.sector,
    variety: updates.variety,
    crop_class: updates.cropClass,
    area_ha: updates.areaHa,
    expected_tc_ha: updates.expectedTcHa || 75,
    planting_date: updates.plantingDate,
    crop_age_months: updates.cropAgeMonths || 0,
    svg_points: updates.coordinates ? JSON.stringify(updates.coordinates) : undefined,
    label_pos: metaPayload,
    dispatch: dispatchPayload,
  };

  if (Object.prototype.hasOwnProperty.call(updates, 'multiCoordinates')) {
    row.multi_coordinates = normalizeMultiCoordinates(updates.multiCoordinates);
  }
  return row;
}

export async function updateLotDetails(lotId, updates, write = {}) {
  const { client = supabase, expectedVersion } = write;
  const { projectType: currentProjectMode, ...fallbackUpdates } = updates;
  let supabaseError = null;
  const row = buildLotDetailsRow(updates);

  if (client) {
    try {
      const query = client
        .from('farm_lots')
        .update(row)
        .eq('id', lotId);
      const { data, error } = await withExpectedVersion(query, expectedVersion).select();
      if (expectedVersion && !error && !data?.length) return await verifyQueuedWrite(client, lotId, row);

      if (error) {
        supabaseError = /multi_coordinates/i.test(error.message || '')
          ? `Database column "multi_coordinates" is missing. Run in the Supabase SQL editor: ${MULTI_COORDINATES_SQL}`
          : formatSupabaseError(error);
      } else if (!data || data.length === 0) {
        supabaseError = `Update for ${lotId} blocked by RLS policy or row missing.`;
      } else {
        return { ok: true, error: null, source: 'Supabase Cloud DB', data: data[0] };
      }
    } catch (err) {
      supabaseError = err.message;
    }
  }

  // Supabase is the source of truth for reads. If it rejected this write, do NOT
  // report success from the Express fallback: the next refresh would read Supabase
  // again and the change would silently disappear. Fail so it is queued and shown.
  if (client) {
    console.error('[CaneReadyPH] update failed:', supabaseError);
    return { ok: false, error: supabaseError || 'Update failed', source: 'Supabase Cloud DB' };
  }

  try {
    const res = await fetchWithTimeout(`/lots/${encodeURIComponent(lotId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fallbackUpdates),
    });
    if (res.ok) {
      return { ok: true, error: null, source: 'Express API Server' };
    }
  } catch (err) {
    return {
      ok: false,
      error: supabaseError || `Update failed while offline (${err.message})`,
      source: supabase ? 'Supabase Cloud DB' : 'Express API Server',
    };
  }

  return {
    ok: false,
    error: supabaseError || 'Update failed',
    source: 'Supabase Cloud DB',
  };
}

function buildLotBoundaryRow(coordinates, areaHa, latitude, longitude, existingLot) {
  const metaPayload = {
    lat: Number(latitude) || 10.8185,
    lng: Number(longitude) || 123.0145,
    contactNumber: existingLot?.contactNumber || '',
    association: existingLot?.association || 'APSSI',
    project_type: existingLot?.projectType || 'harvest',
    ...(existingLot?.millingDestination ? { milling_destination: existingLot.millingDestination } : {}),
    barangay: existingLot?.barangay || '',
    city: existingLot?.city || 'Silay City',
    tonsNetCane: toOptionalNumber(existingLot?.tonsNetCane),
    lkgTc: toOptionalNumber(existingLot?.lkgTc),
    harvestEntries: normalizeHarvestEntries(existingLot?.harvestEntries),
  };
  return { svg_points: JSON.stringify(coordinates), area_ha: areaHa, label_pos: metaPayload };
}

export async function updateLotBoundary(lotId, coordinates, areaHa, latitude, longitude, existingLot = null, write = {}) {
  const { client = supabase, expectedVersion } = write;
  let supabaseError = null;
  const row = buildLotBoundaryRow(coordinates, areaHa, latitude, longitude, existingLot);

  if (client) {
    try {
      const query = client
        .from('farm_lots')
        .update(row)
        .eq('id', lotId);
      const { data, error } = await withExpectedVersion(query, expectedVersion).select();
      if (expectedVersion && !error && !data?.length) return await verifyQueuedWrite(client, lotId, row);

      if (error) {
        supabaseError = formatSupabaseError(error);
      } else if (!data || data.length === 0) {
        supabaseError = `Boundary update for ${lotId} blocked by RLS policy.`;
      } else {
        return { ok: true, error: null, source: 'Supabase Cloud DB', data: data[0] };
      }
    } catch (err) {
      supabaseError = err.message;
    }
  }

  // Supabase is the source of truth for reads. If it rejected this write, do NOT
  // report success from the Express fallback: the next refresh would read Supabase
  // again and the change would silently disappear. Fail so it is queued and shown.
  if (client) {
    console.error('[CaneReadyPH] boundary failed:', supabaseError);
    return { ok: false, error: supabaseError || 'Boundary save failed', source: 'Supabase Cloud DB' };
  }

  try {
    const res = await fetchWithTimeout(`/lots/${encodeURIComponent(lotId)}/boundary`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coordinates, areaHa, latitude, longitude }),
    });
    if (res.ok) {
      return { ok: true, error: null, source: 'Express API Server' };
    }
  } catch (err) {
    return {
      ok: false,
      error: supabaseError || `Boundary save failed (${err.message})`,
      source: supabase ? 'Supabase Cloud DB' : 'Express API Server',
    };
  }

  return {
    ok: false,
    error: supabaseError || 'Boundary save failed',
    source: 'Supabase Cloud DB',
  };
}

export function mergeLotDispatch(existingLotOrRow, incomingPatch = {}) {
  const patch = incomingPatch && typeof incomingPatch === 'object' && !Array.isArray(incomingPatch) ? incomingPatch : {};
  const hasLotWrapper =
    existingLotOrRow && typeof existingLotOrRow === 'object' && !Array.isArray(existingLotOrRow) &&
    ('dispatch' in existingLotOrRow || 'plannedHarvestDate' in existingLotOrRow || 'harvestEntries' in existingLotOrRow || 'label_pos' in existingLotOrRow);
  const lot = hasLotWrapper ? existingLotOrRow : null;
  const rawBase = hasLotWrapper ? existingLotOrRow.dispatch : existingLotOrRow;
  const base =
    typeof rawBase === 'string'
      ? safeJsonParse(rawBase, {}) || {}
      : rawBase && typeof rawBase === 'object' && !Array.isArray(rawBase)
      ? rawBase
      : {};
  const labelPos =
    typeof lot?.label_pos === 'string'
      ? safeJsonParse(lot.label_pos, null)
      : lot?.label_pos ?? lot?.labelPos ?? null;

  const scheduledDate = Object.hasOwn(patch, 'scheduledDate')
    ? (patch.scheduledDate || null)
    : (base.scheduledDate ?? lot?.plannedHarvestDate ?? null);
  const rawPrecision = Object.hasOwn(patch, 'precision')
    ? patch.precision
    : (base.precision ?? lot?.harvestPrecision ?? 'exact');
  const rawWeek = Object.hasOwn(patch, 'week')
    ? patch.week
    : (base.week ?? lot?.harvestWeek ?? null);
  const validWeek = [1, 2, 3, 4].includes(Number(rawWeek)) ? Number(rawWeek) : null;
  const precision = scheduledDate && rawPrecision === 'week' && validWeek ? 'week' : 'exact';
  const week = precision === 'week' ? validWeek : null;

  const notes = Object.hasOwn(patch, 'notes') && patch.notes !== undefined
    ? String(patch.notes ?? '')
    : String(base.notes ?? base.brigadeLeader ?? lot?.harvestNotes ?? '');
  const contactNumber = Object.hasOwn(patch, 'contactNumber') && patch.contactNumber !== undefined
    ? String(patch.contactNumber ?? '')
    : String(base.contactNumber ?? lot?.contactNumber ?? lot?.contact_number ?? labelPos?.contactNumber ?? '');
  const association = Object.hasOwn(patch, 'association') && patch.association !== undefined
    ? String(patch.association ?? '')
    : String(base.association ?? lot?.association ?? labelPos?.association ?? '');

  const hasPatchBarangay = Object.hasOwn(patch, 'barangay') && patch.barangay !== undefined;
  const savedBarangay = base.barangay ?? labelPos?.barangay ?? (lot && !lot.gisLocationIncomplete ? lot.barangay : undefined);
  const hasPatchCity = Object.hasOwn(patch, 'city') && patch.city !== undefined;
  const savedCity = base.city ?? labelPos?.city ?? (lot && !lot.gisLocationIncomplete ? lot.city : undefined);

  let rawEntries;
  if (Object.hasOwn(patch, 'harvestEntries') && patch.harvestEntries !== undefined) {
    rawEntries = patch.harvestEntries;
  } else if (base.harvestEntries !== undefined && base.harvestEntries !== null) {
    rawEntries = base.harvestEntries;
  } else if (lot?.harvestEntries !== undefined && lot?.harvestEntries !== null) {
    rawEntries = lot.harvestEntries;
  } else {
    const legacy = normalizeHarvestEntries(lot?.harvest_entries);
    rawEntries = legacy.length > 0 ? legacy : (labelPos?.harvestEntries ?? []);
  }
  const harvestEntries = normalizeHarvestEntries(rawEntries);

  const hasPatchMulti = Object.hasOwn(patch, 'multiCoordinates');
  const hasBaseMulti = Object.hasOwn(base, 'multiCoordinates');
  const multiCoordinates = hasPatchMulti
    ? normalizeMultiCoordinates(patch.multiCoordinates)
    : hasBaseMulti
    ? normalizeMultiCoordinates(base.multiCoordinates)
    : null;

  const hasPatchOngoing = Object.hasOwn(patch, 'harvestOngoing');
  const harvestOngoing = normalizeHarvestOngoing(
    hasPatchOngoing
      ? patch.harvestOngoing
      : (base.harvestOngoing !== undefined ? base.harvestOngoing : lot?.harvestOngoing)
  );

  const hasPatchActivity = Object.hasOwn(patch, 'harvestActivity');
  const harvestActivity = normalizeHarvestActivity(
    hasPatchActivity ? patch.harvestActivity : (base.harvestActivity ?? lot?.harvestActivity)
  );

  return {
    scheduledDate,
    precision,
    week,
    notes,
    contactNumber,
    association,
    ...(hasPatchBarangay
      ? { barangay: String(patch.barangay ?? '') }
      : savedBarangay !== undefined
      ? { barangay: String(savedBarangay ?? '') }
      : {}),
    ...(hasPatchCity
      ? { city: String(patch.city ?? '') }
      : savedCity !== undefined
      ? { city: String(savedCity ?? '') }
      : {}),
    harvestEntries,
    ...(hasPatchMulti || hasBaseMulti ? { multiCoordinates } : {}),
    ...(harvestOngoing !== null || hasPatchOngoing || Object.hasOwn(base, 'harvestOngoing')
      ? { harvestOngoing }
      : {}),
    ...(harvestActivity.length > 0 || hasPatchActivity || Object.hasOwn(base, 'harvestActivity')
      ? { harvestActivity }
      : {}),
  };
}

export async function updateLotDispatch(lotId, dispatchData, write = {}) {
  const { client = supabase, expectedVersion, patch } = write;
  let supabaseError = null;

  if (client) {
    try {
      const { data: currentRow, error: readError } = await client
        .from('farm_lots')
        .select('dispatch, label_pos')
        .eq('id', lotId)
        .maybeSingle();
      if (readError) {
        supabaseError = formatSupabaseError(readError);
      } else {
        const rowDispatch = typeof currentRow?.dispatch === 'string'
          ? safeJsonParse(currentRow.dispatch, null)
          : currentRow?.dispatch;
        const mergedBase = rowDispatch && typeof rowDispatch === 'object'
          ? { dispatch: { ...dispatchData, ...rowDispatch }, label_pos: currentRow?.label_pos }
          : { dispatch: dispatchData, label_pos: currentRow?.label_pos };
        const nextDispatch = mergeLotDispatch(mergedBase, patch ?? dispatchData);
        const query = client
          .from('farm_lots')
          .update({ dispatch: nextDispatch })
          .eq('id', lotId);
        const { data, error } = await withExpectedVersion(query, expectedVersion).select();
        if (expectedVersion && !error && !data?.length) return await verifyQueuedWrite(client, lotId, { dispatch: nextDispatch });

        if (error) {
          supabaseError = formatSupabaseError(error);
        } else if (!data || data.length === 0) {
          supabaseError = `Harvest date update for ${lotId} blocked by RLS policy.`;
        } else {
          return { ok: true, error: null, source: 'Supabase Cloud DB', data: data[0] };
        }
      }
    } catch (err) {
      supabaseError = err.message;
    }
  }

  // Supabase is the source of truth for reads. If it rejected this write, do NOT
  // report success from the Express fallback: the next refresh would read Supabase
  // again and the change would silently disappear. Fail so it is queued and shown.
  if (client) {
    console.error('[CaneReadyPH] dispatch failed:', supabaseError);
    return { ok: false, error: supabaseError || 'Harvest schedule save failed', source: 'Supabase Cloud DB' };
  }

  const fallbackPayload = patch && typeof patch === 'object'
    ? { scheduledDate: mergeLotDispatch(dispatchData, patch).scheduledDate, ...patch }
    : mergeLotDispatch(null, dispatchData);

  try {
    const res = await fetchWithTimeout(`/lots/${encodeURIComponent(lotId)}/dispatch`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dispatch: fallbackPayload }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      return { ok: true, error: null, source: 'Express API Server', ...(data ? { data } : {}) };
    }
    const errorBody = await res.json().catch(() => null);
    return {
      ok: false,
      error: errorBody?.error || supabaseError || `Harvest schedule save failed (HTTP ${res.status})`,
      source: 'Express API Server',
    };
  } catch (err) {
    return {
      ok: false,
      error: supabaseError || `Harvest schedule save failed (${err.message})`,
      source: supabase ? 'Supabase Cloud DB' : 'Express API Server',
    };
  }
}

export async function deleteFarmLot(lotId, write = {}) {
  const { client = supabase, expectedVersion } = write;
  let supabaseError = null;

  if (client) {
    try {
      const query = client
        .from('farm_lots')
        .delete()
        .eq('id', lotId);
      const { data, error } = await withExpectedVersion(query, expectedVersion).select();
      if (expectedVersion && !error && !data?.length) return await verifyQueuedWrite(client, lotId, null);

      if (error) {
        supabaseError = formatSupabaseError(error);
      } else if (!data || data.length === 0) {
        const { data: stillThere, error: checkError } = await supabase
          .from('farm_lots')
          .select('id')
          .eq('id', lotId)
          .limit(1);
        if (!checkError && Array.isArray(stillThere) && stillThere.length === 0) {
          return { ok: true, error: null, source: 'Supabase Cloud DB' };
        }
        supabaseError = `Delete for ${lotId} blocked by Supabase RLS (missing DELETE policy).`;
      } else {
        return { ok: true, error: null, source: 'Supabase Cloud DB' };
      }
    } catch (err) {
      supabaseError = err.message;
    }
  }

  // Supabase is the source of truth for reads. If it rejected this write, do NOT
  // report success from the Express fallback: the next refresh would read Supabase
  // again and the change would silently disappear. Fail so it is queued and shown.
  if (client) {
    console.error('[CaneReadyPH] delete failed:', supabaseError);
    return { ok: false, error: supabaseError || 'Delete failed', source: 'Supabase Cloud DB' };
  }

  try {
    const res = await fetchWithTimeout(`/lots/${encodeURIComponent(lotId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      return { ok: true, error: null, source: 'Express API Server' };
    }
  } catch (err) {
    return {
      ok: false,
      error: supabaseError || `Delete failed while offline (${err.message})`,
      source: supabase ? 'Supabase Cloud DB' : 'Express API Server',
    };
  }

  return {
    ok: false,
    error: supabaseError || 'Delete failed',
    source: 'Supabase Cloud DB',
  };
}

const pendingReplays = new Map();

export function replayPendingOperations(scope = getLotStorageScope()) {
  if (pendingReplays.has(scope)) return pendingReplays.get(scope);
  const promise = replayQueue(scope).finally(() => pendingReplays.delete(scope));
  pendingReplays.set(scope, promise);
  return promise;
}

async function replayQueue(scope) {
  const queue = getPendingOperations(scope);
  if (queue.length === 0) {
    return { replayed: 0, remaining: 0, errors: [] };
  }

  let replayed = 0;
  const remainingOps = [];
  const errors = [];
  const failedLotIds = new Set();
  const completed = new Set();
  const versions = new Map();

  for (const op of queue) {
    if (scope !== getLotStorageScope()) break;
    if (op.needsReview || (op.lastError && classifyPendingError(op.lastError) === 'review')) {
      if (!op.needsReview) sendToTerminal('WARN', 'PendingSync', `${op.lotId}: ${op.lastError}`);
      failedLotIds.add(String(op.lotId));
      remainingOps.push({ ...op, needsReview: true });
      continue;
    }
    if (failedLotIds.has(String(op.lotId)) || (op.dependsOn && failedLotIds.has(String(op.dependsOn)))) {
      remainingOps.push(op);
      errors.push({
        lotId: op.lotId,
        type: op.type,
        error: `Waiting for ${op.dependsOn || op.lotId} to sync first`,
      });
      continue;
    }

    let result = { ok: false, error: 'Unknown operation' };
    const expectedVersion = versions.get(op.lotId)?.get(op.expectedVersion) ?? op.expectedVersion;
    try {
      if (!['CREATE_LOT', 'RESTORE_LOT'].includes(op.type) && !expectedVersion) {
        result = { ok: false, error: 'No saved lot version. Review this change before applying it.' };
      } else {
        const { data } = await supabase.auth.getSession();
        if (scope !== getLotStorageScope() || data?.session?.user?.id !== scope.userId ||
            checkIsReadOnly(data.session.user) || !data.session.access_token) break;
        const token = data.session.access_token;
        const client = createSessionClient(async () => {
          if (scope !== getLotStorageScope()) throw new Error('Account changed during sync.');
          return token;
        });
        const write = { client, expectedVersion };

        if (op.type === 'RESTORE_LOT') {
          const row = { ...buildLotDetailsRow(op.payload), id: op.lotId };
          const { data, error } = await client.from('farm_lots').insert(row).select().maybeSingle();
          result = error?.code === '23505' ? await verifyQueuedWrite(client, op.lotId, row)
            : error ? { ok: false, error: formatSupabaseError(error) }
            : !data ? { ok: false, error: 'Insert blocked by RLS or returned no data.' }
            : data?.id === op.lotId ? { ok: true, data }
            : { ok: false, error: 'The database did not confirm the restored registration. Review it before retrying.' };
        } else if (op.type === 'CREATE_LOT') {
          result = await createFarmLot(op.payload, client);
        } else if (op.type === 'UPDATE_DETAILS') {
          result = await updateLotDetails(op.lotId, op.payload, write);
        } else if (op.type === 'UPDATE_BOUNDARY') {
          result = await updateLotBoundary(
            op.lotId, op.payload.coordinates, op.payload.areaHa,
            op.payload.latitude, op.payload.longitude, op.payload.existingLot, write
          );
        } else if (op.type === 'UPDATE_DISPATCH') {
          result = await updateLotDispatch(op.lotId, op.payload.dispatch, { ...write, patch: op.payload.patch });
        } else if (op.type === 'DELETE_LOT') {
          result = await deleteFarmLot(op.lotId, write);
        }
      }
    } catch (error) {
      result = { ok: false, error: error.message || 'Could not connect. Your change is still saved on this device.' };
    }

    if (result.ok) {
      replayed++;
      completed.add(op.opId);
      if (result.data?.row_version) {
        const history = versions.get(op.lotId) ?? new Map();
        for (const [version, current] of history) {
          if (current === expectedVersion) history.set(version, result.data.row_version);
        }
        history.set(op.expectedVersion, result.data.row_version);
        versions.set(op.lotId, history);
      }
    } else {
      failedLotIds.add(String(op.lotId));
      if (classifyPendingError(result.error) === 'review') sendToTerminal('WARN', 'PendingSync', `${op.lotId}: ${result.error}`);
      remainingOps.push({ ...op, lastError: result.error, needsReview: classifyPendingError(result.error) === 'review' });
      errors.push({ lotId: op.lotId, type: op.type, error: result.error });
    }
  }

  const failures = new Map(remainingOps.map((op) => [op.opId, op]));
  const remaining = getPendingOperations(scope).filter((op) => !completed.has(op.opId)).map((op) => {
    const failed = failures.get(op.opId) ?? op;
    const expectedVersion = versions.get(op.lotId)?.get(op.expectedVersion) ?? op.expectedVersion;
    return { ...failed, expectedVersion };
  });
  savePendingOperations(remaining, scope);
  return { replayed, remaining: remaining.length, errors };
}

export async function getPendingOperationReview(opId, scope = getLotStorageScope()) {
  if (scope !== getLotStorageScope() || !scope?.editable || !supabase) {
    throw new Error('Sign in with an editor account to review saved changes.');
  }
  const operation = getPendingOperations(scope).find((op) => op.opId === opId);
  if (!operation || operation.type === 'CREATE_LOT') throw new Error('Retry sync to check this registration.');
  const { data, error } = await supabase.from('farm_lots').select('*').eq('id', operation.lotId).maybeSingle();
  if (error) throw new Error(formatSupabaseError(error));
  if (scope !== getLotStorageScope()) throw new Error('Account changed. Reopen the review.');
  if (!data) {
    const cached = loadCachedLots().lots.find((lot) => String(lot.id) === String(operation.lotId));
    const restored = ['UPDATE_DETAILS', 'RESTORE_LOT'].includes(operation.type) ? { ...cached, ...operation.payload } : cached;
    if (operation.type === 'DELETE_LOT' || !restored?.planter || !restored?.hacienda || !(Number(restored.areaHa) > 0)) {
      throw new Error(`${operation.lotId}: no visible database record and no complete local registration to restore. Check the lot ID and your access. Your saved edit is retained.`);
    }
    const restoreLot = mergeLotsWithPendingOps([{ ...restored, id: operation.lotId }], [operation])[0];
    return { operation, restoreLot, version: null, changes: getPendingChanges({}, buildLotDetailsRow(restoreLot)), scope };
  }
  if (!data.row_version) throw new Error('The saved lot has no version. Ask an administrator to review it.');
  const payload = operation.payload;
  let patch;
  if (['UPDATE_DETAILS', 'RESTORE_LOT'].includes(operation.type)) patch = buildLotDetailsRow(payload);
  else if (operation.type === 'UPDATE_BOUNDARY') {
    patch = buildLotBoundaryRow(payload.coordinates, payload.areaHa, payload.latitude, payload.longitude, payload.existingLot);
  } else if (operation.type === 'UPDATE_DISPATCH') patch = { dispatch: mergeLotDispatch(data, payload.patch ?? payload.dispatch) };
  else if (operation.type === 'DELETE_LOT') patch = null;
  else throw new Error('This saved change cannot be reviewed.');
  return { operation, version: data.row_version, changes: patch ? getPendingChanges(data, patch) : null, scope };
}

export function approvePendingOperation(review) {
  const { scope, operation, version, restoreLot } = review;
  if (scope !== getLotStorageScope() || !scope?.editable || (!version && !restoreLot)) throw new Error('Account changed. Reopen the review.');
  const queue = getPendingOperations(scope);
  const current = queue.find((op) => op.opId === operation.opId);
  if (!current || !sameStoredValue(current, operation)) throw new Error('This saved edit changed. Reopen the review.');
  const earlier = queue.slice(0, queue.indexOf(current));
  if (earlier.some((op) => op.lotId === current.lotId || op.lotId === current.dependsOn)) {
    throw new Error('Review the earlier change for this lot first.');
  }
  const next = queue.map((op) => op.opId === current.opId ? {
    ...op, ...(restoreLot ? { type: 'RESTORE_LOT', payload: restoreLot } : {}),
    expectedVersion: version, lastError: null, needsReview: false,
  } : op);
  savePendingOperations(next, scope);
  return next;
}

export function clearPendingOperations(scope = getLotStorageScope(), selectedIds = []) {
  if (scope !== getLotStorageScope() || !scope?.editable) return getPendingOperations(scope);
  const selected = new Set(selectedIds);
  const remaining = getPendingOperations(scope).filter((op) => !selected.has(op.opId));
  savePendingOperations(remaining, scope);
  try {
    for (const key of [LOTS_CACHE_KEY, LOT_SUMMARIES_CACHE_KEY]) {
      removeLotStorageItem(key, scope);
    }
  } catch {}
  return remaining;
}

export function getSavedMultiPolygonsMap() {
  try {
    const raw = getLotStorageItem(MULTI_POLYGONS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveMultiPolygonsForLot(lotId, rings) {
  try {
    const map = getSavedMultiPolygonsMap();
    if (Array.isArray(rings) && rings.length > 1) {
      map[String(lotId)] = rings;
    } else {
      delete map[String(lotId)];
    }
    setLotStorageItem(MULTI_POLYGONS_KEY, JSON.stringify(map));
  } catch {}
}

export function getAbsorbedLotIds() {
  try {
    const raw = getLotStorageItem(ABSORBED_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export function markLotsAbsorbed(lotIds = []) {
  try {
    const set = getAbsorbedLotIds();
    for (const id of lotIds) {
      set.add(String(id));
    }
    setLotStorageItem(ABSORBED_IDS_KEY, JSON.stringify(Array.from(set)));
  } catch {}
}

function withSavedCut(lot) {
  if (lot.cutGeometry) return lot;
  const id = String(lot.id);
  return {
    ...lot,
    holes: normalizeHoleRings(lot.holes ?? getSavedHolesMap()[id]),
    originalCoordinates: lot.originalCoordinates ?? getSavedOriginalCoordsMap()[id],
  };
}

export function hasLotCuts(lot) {
  const current = withSavedCut(lot);
  return Boolean(current.holes?.length || current.originalGeometry || current.originalCoordinates);
}

function updateGeometryCaches(lot) {
  saveHolesForLot(lot.id, []);
  saveOriginalCoordsForLot(lot.id, null);
  saveMultiPolygonsForLot(lot.id, lot.multiCoordinates);
}

export async function mergeFarmLotsWithCuts(lots, primaryLot) {
  const scope = getLotStorageScope();
  if (lots.some((lot) => lot.pendingSync)) {
    return { ok: false, error: 'Sync the pending parcel edits before merging lots with cuts.' };
  }
  try {
    const { buildMergedCutGeometry } = await import('../utils/cutHoleEngine.js');
    const geometry = buildMergedCutGeometry(lots.map(withSavedCut));
    if (!geometry.ok) return geometry;

    const { data, error } = await supabase.rpc('merge_farm_lots_with_cuts', {
      primary_id: primaryLot.id,
      sources: lots.map((lot) => ({
        id: lot.id,
        areaHa: lot.areaHa,
        boundary: lot.storedBoundary,
        multiCoordinates: lot.storedMultiCoordinates,
        cutGeometry: lot.cutGeometry ?? null,
      })),
      merged_geometry: {
        areaHa: geometry.areaHa,
        rings: geometry.multiCoordinates,
        holes: geometry.holes,
        original: geometry.originalGeometry,
      },
    });
    if (error) return { ok: false, error: formatSupabaseError(error) };
    if (data?.id !== primaryLot.id) {
      return { ok: false, error: 'Could not verify the merge. Refresh the map before retrying.' };
    }
    const mergedLot = fromSqlRow(data);
    if (scope !== getLotStorageScope()) return { ok: false, error: 'Account changed during merge.' };
    updateGeometryCaches(mergedLot);
    const absorbedIds = lots.filter((lot) => lot.id !== primaryLot.id).map((lot) => lot.id);
    for (const id of absorbedIds) updateGeometryCaches({ id, multiCoordinates: null });
    markLotsAbsorbed(absorbedIds);
    return { ok: true, mergedLot, absorbedIds };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export async function splitFarmLot(lot, polygons) {
  if (!supabase) return { ok: false, error: 'Connect to Supabase before saving a split.' };
  if (!lot.rowVersion || lot.pendingSync) {
    return { ok: false, error: 'Refresh and sync the lot before saving a split.' };
  }
  const scope = getLotStorageScope();
  if (!scope?.editable) return { ok: false, error: 'Your account cannot edit lots.' };

  const { data, error } = await supabase.rpc('split_farm_lot', {
    lot_id: String(lot.id),
    expected_row_version: String(lot.rowVersion),
    piece_a: polygons[0].geometry,
    piece_b: polygons[1].geometry,
  });
  if (error || !data?.new_id) {
    return { ok: false, error: error?.code === 'PGRST202'
      ? 'Split saving needs the split_farm_lot database migration.'
      : error ? formatSupabaseError(error) : 'The database did not confirm the split.' };
  }
  if (scope === getLotStorageScope()) updateGeometryCaches({ id: lot.id, multiCoordinates: null });
  return { ok: true, newId: data.new_id };
}

async function saveLotCutGeometry(lot, geometry) {
  if (lot.pendingSync) {
    return { ok: false, error: 'Sync the pending parcel edits before changing its cuts.' };
  }
  const cutGeometry = {
    holes: geometry.holes,
    original: geometry.originalGeometry,
    revision: (lot.cutGeometry?.revision ?? 0) + 1,
  };
  const storedBoundary = JSON.stringify(geometry.coordinates);
  try {
    let query = supabase
      .from('farm_lots')
      .update({
        svg_points: storedBoundary,
        multi_coordinates: geometry.multiCoordinates,
        area_ha: geometry.areaHa,
        cut_geometry: cutGeometry,
      })
      .eq('id', lot.id)
      .eq('area_ha', lot.areaHa);

    if (Object.hasOwn(lot, 'storedBoundary')) {
      query = lot.storedBoundary === null
        ? query.is('svg_points', null)
        : query.eq('svg_points', lot.storedBoundary);
    }
    query = lot.cutGeometry
      ? query.eq('cut_geometry', JSON.stringify(lot.cutGeometry))
      : query.is('cut_geometry', null);

    const { data, error } = await query.select('id');
    if (error) return { ok: false, error: formatSupabaseError(error) };
    if (!data?.length) {
      return { ok: false, error: 'Could not save the cut. Refresh the lot and check your edit access.' };
    }
    const updatedLot = { ...geometry, cutGeometry, storedBoundary };
    updateGeometryCaches(updatedLot);
    return { ok: true, updatedLot };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export async function unmergeFarmLot(lot, existingLots = []) {
  const scope = getLotStorageScope();
  if (!lot?.id) return { ok: false, error: 'No lot selected to unmerge.' };
  const { buildUnmergedCutParts, getLotOuterRings } = await import('../utils/cutHoleEngine.js');
  const rings = getLotOuterRings(lot, getSavedMultiPolygonsMap());
  if (rings.length < 2) {
    return { ok: false, error: `Lot ${lot.id} is a single polygon and cannot be unmerged.` };
  }
  if (lot.pendingSync) {
    return { ok: false, error: 'Sync the pending parcel edits before unmerging its slices.' };
  }

  const hasCuts = hasLotCuts(lot);
  const split = hasCuts
    ? buildUnmergedCutParts(withSavedCut(lot), getSavedMultiPolygonsMap())
    : { ok: true, parts: rings.map((ring) => ({ ring, areaHa: Math.max(0.01, computeRingAreaHa(ring)) })) };
  if (!split.ok) return split;

  const known = existingLots.map((existing) => existing.id);
  const parts = split.parts.map((part, index) => {
    const id = index === 0 ? lot.id : nextAvailableLotId(lot.id, known);
    known.push(id);
    return {
      ...part,
      id,
      ...computeCentroidLatLng({ coordinates: part.ring ?? part.rings[0] }),
    };
  });

  try {
    const { data, error } = await supabase.rpc(hasCuts ? 'unmerge_farm_lot_with_cuts' : 'unmerge_farm_lot', {
      source_id: lot.id,
      parts,
      ...(hasCuts ? { expected_cut: lot.cutGeometry ?? null, expected_area: lot.areaHa } : {}),
    });
    if (error?.code === '23505') {
      return { ok: false, error: 'A slice ID is already in use. Refresh the map and retry the unmerge.' };
    }
    if (error) return { ok: false, error: formatSupabaseError(error) };
    if (!Array.isArray(data) || data.length !== parts.length) {
      return { ok: false, error: 'Could not verify the unmerge. Refresh the lot before retrying.' };
    }
    if (scope !== getLotStorageScope()) return { ok: false, error: 'Account changed during unmerge.' };
    const saved = data.map(fromSqlRow);
    const updatedPrimary = saved.find((part) => part.id === lot.id);
    const createdLots = saved.filter((part) => part.id !== lot.id);
    saved.forEach(updateGeometryCaches);
    saveKnownDbLotIds(createdLots.map((part) => part.id));
    return { ok: true, updatedPrimary, createdLots };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

export async function cutHoleInFarmLot(lot, holeRing) {
  if (!getLotStorageScope()?.editable) return { ok: false, error: 'Your account cannot edit lots.' };
  if (!lot?.id) return { ok: false, error: 'No lot selected.' };
  const { applyCutHoleToLot } = await import('../utils/cutHoleEngine.js');
  const current = withSavedCut(lot);
  const calc = applyCutHoleToLot(current, holeRing, current.holes, getSavedMultiPolygonsMap());
  if (!calc.ok) return calc;
  const saved = await saveLotCutGeometry(lot, calc.updatedLot);
  return saved.ok ? { ...calc, ...saved } : saved;
}

export async function fixBorderSliversInFarmLot(lot) {
  if (!getLotStorageScope()?.editable) return { ok: false, error: 'Your account cannot edit lots.' };
  if (!lot?.id) return { ok: false, error: 'No lot selected.' };
  const { getOriginalLotGeometry, snapExistingHolesToOuterEdge } = await import('../utils/cutHoleEngine.js');
  const current = withSavedCut(lot);
  const savedMultiMap = getSavedMultiPolygonsMap();
  const fixed = snapExistingHolesToOuterEdge(current, current.holes, savedMultiMap);
  if (!fixed.ok) return fixed;

  const saved = await saveLotCutGeometry(lot, {
    ...current,
    coordinates: fixed.coordinates,
    multiCoordinates: fixed.multiCoordinates,
    originalGeometry: getOriginalLotGeometry(current, savedMultiMap),
    originalCoordinates: null,
    areaHa: fixed.nextAreaHa,
    holes: fixed.holes,
    latitude: fixed.latitude,
    longitude: fixed.longitude,
  });
  return saved.ok ? { ...fixed, ...saved } : saved;
}

export async function clearHolesInFarmLot(lot) {
  if (!getLotStorageScope()?.editable) return { ok: false, error: 'Your account cannot edit lots.' };
  if (!lot?.id) return { ok: false, error: 'No lot selected.' };
  const { restoreLotFromHoles } = await import('../utils/cutHoleEngine.js');
  const restored = restoreLotFromHoles(withSavedCut(lot), getSavedMultiPolygonsMap());
  if (!restored.ok) return restored;
  const saved = await saveLotCutGeometry(lot, restored.updatedLot);
  return saved.ok ? { ...restored, ...saved } : saved;
}

export async function batchDeleteFarmLots(lots = []) {
  const scope = getLotStorageScope();
  const versions = new Map(lots.filter((lot) => lot?.id).map((lot) => [String(lot.id), lot.rowVersion]));
  const uniqueIds = [...versions.keys()];
  if (uniqueIds.length === 0) return { ok: true, deletedIds: [], errors: [] };

  const deletedIds = [];
  const errors = [];

  await Promise.all(
    uniqueIds.map(async (id) => {
      saveMultiPolygonsForLot(id, null);
      saveHolesForLot(id, []);
      const res = await deleteFarmLot(id);
      if (res.ok) {
        deletedIds.push(id);
      } else {
        enqueuePendingOperation({ type: 'DELETE_LOT', lotId: id, expectedVersion: versions.get(id) }, scope);
        deletedIds.push(id);
        if (res.error) errors.push({ id, error: res.error });
      }
    })
  );

  try {
    if (scope !== getLotStorageScope()) return { ok: true, deletedIds, errors };
    const { lots: cached, hasGeometry } = loadCachedLots();
    const remaining = cached.filter((l) => !uniqueIds.includes(String(l.id)));
    saveCachedLots(remaining, { includeGeometry: hasGeometry });
  } catch {}

  return { ok: true, deletedIds, errors };
}

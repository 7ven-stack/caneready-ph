import { supabase } from '../supabaseClient.js';
import {
  computePlantingFieldAreaHa,
  computePlantingFieldCentroid,
  expectedHarvestDate as computeExpectedHarvestDate,
} from '../utils/plantingCalculations.js';

export const HARVEST_PROJECT_ID = null;

// Dedicated planting cache keys — completely isolated from farm_lots caches.
export const PLANTING_ACTIVE_PROJECT_KEY = 'caneready_planting_active_project_v1';
export const PLANTING_PROJECTS_CACHE_KEY = 'caneready_planting_projects_v1';
export const PLANTING_FIELDS_CACHE_PREFIX = 'caneready_planting_fields_v1';

const DUPLICATE_PROJECT_NAME_MESSAGE =
  'A planting project with this name already exists. Choose a different name.';

function buildPlantingScope(userId) {
  const projectUrl = import.meta.env?.VITE_SUPABASE_URL || 'local';
  if (!userId) return null;
  return `${encodeURIComponent(projectUrl)}:${encodeURIComponent(String(userId))}`;
}

function safeParseJson(raw, fallback = null) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function normalizeLatLngRing(raw) {
  const parsed = typeof raw === 'string' ? safeParseJson(raw, null) : raw;
  if (!Array.isArray(parsed) || parsed.length < 3) return null;
  const ring = parsed
    .map((pt) =>
      Array.isArray(pt)
        ? [Number(pt[0]), Number(pt[1])]
        : [Number(pt?.lat ?? pt?.latitude), Number(pt?.lng ?? pt?.longitude)]
    )
    .filter(
      ([lat, lng]) =>
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
    );
  return ring.length >= 3 ? ring : null;
}

function normalizeMultiRings(raw) {
  const parsed = typeof raw === 'string' ? safeParseJson(raw, null) : raw;
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  const rings = parsed.map(normalizeLatLngRing).filter(Boolean);
  return rings.length > 0 ? rings : null;
}

function isDuplicateNameError(error) {
  if (!error) return false;
  if (String(error.code) === '23505') return true;
  const text = `${error.message || ''} ${error.details || ''}`;
  return /planting_projects_active_name_idx|duplicate key/i.test(text);
}

function formatPlantingError(error, fallback, { checkDuplicateName = false } = {}) {
  if (checkDuplicateName && isDuplicateNameError(error)) {
    return DUPLICATE_PROJECT_NAME_MESSAGE;
  }
  if (!error) return fallback;
  const msg = String(error.message || '').trim();
  if (/row-level security|permission denied/i.test(msg) || String(error.code) === '42501') {
    return 'You do not have permission to edit planting projects.';
  }
  return msg || fallback;
}

export function fromPlantingProjectRow(row) {
  if (!row) return null;
  const settings =
    typeof row.settings === 'string'
      ? safeParseJson(row.settings, {})
      : row.settings && typeof row.settings === 'object'
        ? row.settings
        : {};
  return {
    id: row.id,
    name: String(row.name || '').trim(),
    description: row.description ? String(row.description) : '',
    ownerId: row.owner_id ?? row.ownerId ?? null,
    createdAt: row.created_at ?? row.createdAt ?? null,
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
    archivedAt: row.archived_at ?? row.archivedAt ?? null,
    settings,
  };
}

export function fromPlantingFieldRow(row) {
  if (!row) return null;
  // Geometry uses the exact same Leaflet [lat, lng] ring format as farm_lots.svg_points.
  const coordinates = normalizeLatLngRing(row.svg_points ?? row.coordinates);
  const multiCoordinates = normalizeMultiRings(row.multi_coordinates ?? row.multiCoordinates);
  const primaryRing = coordinates || multiCoordinates?.[0] || null;
  const centroid = computePlantingFieldCentroid(
    primaryRing,
    row.latitude,
    row.longitude
  );
  const storedArea = Number(row.area_ha ?? row.areaHa);
  const areaHa =
    Number.isFinite(storedArea) && storedArea > 0
      ? Number(storedArea.toFixed(2))
      : computePlantingFieldAreaHa(primaryRing, multiCoordinates);
  const plantingDate = row.planting_date ?? row.plantingDate ?? '';
  const expectedHarvest =
    row.expected_harvest_date ??
    row.expectedHarvestDate ??
    computeExpectedHarvestDate(plantingDate);

  return {
    id: row.id,
    projectId: row.project_id ?? row.projectId ?? null,
    planterName: row.planter_name ?? row.planterName ?? '',
    hacienda: row.hacienda ?? '',
    barangay: row.barangay ?? '',
    city: row.city ?? '',
    coordinates: primaryRing,
    multiCoordinates,
    latitude: centroid.latitude,
    longitude: centroid.longitude,
    areaHa,
    plantingDate,
    variety: row.variety ?? '',
    expectedHarvestDate: expectedHarvest,
    expectedHarvestEdited: Boolean(row.expected_harvest_edited ?? row.expectedHarvestEdited),
    notes: row.notes ?? '',
    createdAt: row.created_at ?? row.createdAt ?? null,
    updatedAt: row.updated_at ?? row.updatedAt ?? null,
    createdBy: row.created_by ?? row.createdBy ?? null,
  };
}

// ---- Scoped local cache helpers (never touches farm_lots cache keys) ------------

export function loadSavedActiveProjectId(userId) {
  const scope = buildPlantingScope(userId);
  if (!scope) return HARVEST_PROJECT_ID;
  try {
    const raw = localStorage.getItem(`${PLANTING_ACTIVE_PROJECT_KEY}:${scope}`);
    return raw && raw.trim() ? raw.trim() : HARVEST_PROJECT_ID;
  } catch {
    return HARVEST_PROJECT_ID;
  }
}

export function saveActiveProjectId(userId, projectId) {
  const scope = buildPlantingScope(userId);
  if (!scope) return;
  try {
    const key = `${PLANTING_ACTIVE_PROJECT_KEY}:${scope}`;
    if (!projectId) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, String(projectId));
    }
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

export function loadCachedPlantingProjects(userId) {
  const scope = buildPlantingScope(userId);
  if (!scope) return [];
  try {
    const raw = localStorage.getItem(`${PLANTING_PROJECTS_CACHE_KEY}:${scope}`);
    const parsed = safeParseJson(raw, []);
    return Array.isArray(parsed)
      ? parsed.map(fromPlantingProjectRow).filter((p) => p && !p.archivedAt)
      : [];
  } catch {
    return [];
  }
}

export function saveCachedPlantingProjects(userId, projects = []) {
  const scope = buildPlantingScope(userId);
  if (!scope) return;
  try {
    localStorage.setItem(
      `${PLANTING_PROJECTS_CACHE_KEY}:${scope}`,
      JSON.stringify(Array.isArray(projects) ? projects : [])
    );
  } catch {
    // Ignore storage quota failures.
  }
}

export function loadCachedPlantingFields(userId, projectId) {
  const scope = buildPlantingScope(userId);
  if (!scope || !projectId) return [];
  try {
    const raw = localStorage.getItem(
      `${PLANTING_FIELDS_CACHE_PREFIX}:${scope}:${encodeURIComponent(String(projectId))}`
    );
    const parsed = safeParseJson(raw, []);
    return Array.isArray(parsed) ? parsed.map(fromPlantingFieldRow).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function saveCachedPlantingFields(userId, projectId, fields = []) {
  const scope = buildPlantingScope(userId);
  if (!scope || !projectId) return;
  try {
    localStorage.setItem(
      `${PLANTING_FIELDS_CACHE_PREFIX}:${scope}:${encodeURIComponent(String(projectId))}`,
      JSON.stringify(Array.isArray(fields) ? fields : [])
    );
  } catch {
    // Ignore storage quota failures.
  }
}

// ---- Supabase CRUD for planting_projects ---------------------------------------

export async function listProjects({ includeArchived = false } = {}) {
  try {
    let query = supabase
      .from('planting_projects')
      .select('*')
      .order('created_at', { ascending: false });
    if (!includeArchived) {
      query = query.is('archived_at', null);
    }
    const { data, error } = await query;
    if (error) {
      return { ok: false, projects: [], error: formatPlantingError(error, 'Could not load planting projects.') };
    }
    const projects = (Array.isArray(data) ? data : []).map(fromPlantingProjectRow).filter(Boolean);
    return { ok: true, projects, error: null };
  } catch (err) {
    return { ok: false, projects: [], error: formatPlantingError(err, 'Could not load planting projects.') };
  }
}

export async function createProject({ name, description = '', settings = {} }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    return { ok: false, project: null, error: 'Project name is required.' };
  }
  if (cleanName.length > 120) {
    return { ok: false, project: null, error: 'Project name must be 120 characters or fewer.' };
  }

  try {
    const payload = {
      name: cleanName,
      description: String(description || '').trim() || null,
      settings: settings && typeof settings === 'object' ? settings : {},
    };
    const { data, error } = await supabase
      .from('planting_projects')
      .insert(payload)
      .select('*')
      .single();

    if (error) {
      return {
        ok: false,
        project: null,
        code: error.code,
        error: formatPlantingError(error, 'Could not create planting project.', {
          checkDuplicateName: true,
        }),
      };
    }
    return { ok: true, project: fromPlantingProjectRow(data), error: null };
  } catch (err) {
    return {
      ok: false,
      project: null,
      error: formatPlantingError(err, 'Could not create planting project.', {
        checkDuplicateName: true,
      }),
    };
  }
}

export async function renameProject(projectId, { name, description } = {}) {
  if (!projectId) {
    return { ok: false, project: null, error: 'Missing project id.' };
  }
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    return { ok: false, project: null, error: 'Project name is required.' };
  }
  if (cleanName.length > 120) {
    return { ok: false, project: null, error: 'Project name must be 120 characters or fewer.' };
  }

  try {
    const updates = { name: cleanName };
    if (description !== undefined) {
      updates.description = String(description || '').trim() || null;
    }
    const { data, error } = await supabase
      .from('planting_projects')
      .update(updates)
      .eq('id', projectId)
      .select('*')
      .single();

    if (error) {
      return {
        ok: false,
        project: null,
        code: error.code,
        error: formatPlantingError(error, 'Could not rename planting project.', {
          checkDuplicateName: true,
        }),
      };
    }
    return { ok: true, project: fromPlantingProjectRow(data), error: null };
  } catch (err) {
    return {
      ok: false,
      project: null,
      error: formatPlantingError(err, 'Could not rename planting project.', {
        checkDuplicateName: true,
      }),
    };
  }
}

export async function archiveProject(projectId) {
  if (!projectId) {
    return { ok: false, project: null, error: 'Missing project id.' };
  }
  try {
    const { data, error } = await supabase
      .from('planting_projects')
      .update({ archived_at: new Date().toISOString() })
      .eq('id', projectId)
      .select('*')
      .single();

    if (error) {
      return {
        ok: false,
        project: null,
        error: formatPlantingError(error, 'Could not archive planting project.'),
      };
    }
    return { ok: true, project: fromPlantingProjectRow(data), error: null };
  } catch (err) {
    return {
      ok: false,
      project: null,
      error: formatPlantingError(err, 'Could not archive planting project.'),
    };
  }
}

// ---- Supabase CRUD for planting_fields -----------------------------------------

export async function listFields(projectId) {
  if (!projectId) {
    return { ok: true, fields: [], error: null };
  }
  try {
    const { data, error } = await supabase
      .from('planting_fields')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: false });

    if (error) {
      return {
        ok: false,
        fields: [],
        error: formatPlantingError(error, 'Could not load planting fields.'),
      };
    }
    const fields = (Array.isArray(data) ? data : []).map(fromPlantingFieldRow).filter(Boolean);
    return { ok: true, fields, error: null };
  } catch (err) {
    return {
      ok: false,
      fields: [],
      error: formatPlantingError(err, 'Could not load planting fields.'),
    };
  }
}

export async function createField(projectId, fieldData = {}) {
  if (!projectId) {
    return { ok: false, field: null, error: 'Select a planting project first.' };
  }
  const plantingDate = String(fieldData.plantingDate || '').trim();
  if (!plantingDate) {
    return { ok: false, field: null, error: 'Planting date is required.' };
  }

  const coordinates = normalizeLatLngRing(fieldData.coordinates);
  const multiCoordinates = normalizeMultiRings(fieldData.multiCoordinates);
  const primaryRing = coordinates || multiCoordinates?.[0] || null;
  const centroid = computePlantingFieldCentroid(
    primaryRing,
    fieldData.latitude,
    fieldData.longitude
  );
  const areaHa =
    Number.isFinite(Number(fieldData.areaHa)) && Number(fieldData.areaHa) > 0
      ? Number(Number(fieldData.areaHa).toFixed(2))
      : computePlantingFieldAreaHa(primaryRing, multiCoordinates);
  const autoExpected = computeExpectedHarvestDate(plantingDate);
  const expectedHarvestEdited = Boolean(fieldData.expectedHarvestEdited);
  const expectedHarvestDate =
    expectedHarvestEdited && fieldData.expectedHarvestDate
      ? String(fieldData.expectedHarvestDate).trim()
      : autoExpected;

  const row = {
    ...(fieldData.id ? { id: fieldData.id } : {}),
    project_id: projectId,
    planter_name: String(fieldData.planterName || '').trim() || null,
    hacienda: String(fieldData.hacienda || '').trim() || null,
    barangay: String(fieldData.barangay || '').trim() || null,
    city: String(fieldData.city || '').trim() || null,
    svg_points: primaryRing ? JSON.stringify(primaryRing) : null,
    multi_coordinates: multiCoordinates,
    latitude: centroid.latitude,
    longitude: centroid.longitude,
    area_ha: areaHa > 0 ? areaHa : null,
    planting_date: plantingDate,
    variety: String(fieldData.variety || '').trim() || null,
    expected_harvest_date: expectedHarvestDate,
    expected_harvest_edited: expectedHarvestEdited,
    notes: String(fieldData.notes || '').trim() || null,
  };

  try {
    const { data, error } = await supabase
      .from('planting_fields')
      .insert(row)
      .select('*')
      .single();

    // A retry may follow a successful insert whose response was lost.
    if (error?.code === '23505' && row.id) {
      const { data: savedField } = await supabase
        .from('planting_fields')
        .select('*')
        .eq('project_id', projectId)
        .eq('id', row.id)
        .maybeSingle();
      if (savedField) return { ok: true, field: fromPlantingFieldRow(savedField), error: null };
    }

    if (error) {
      return {
        ok: false,
        field: null,
        error: formatPlantingError(error, 'Could not save planting field.'),
      };
    }
    return { ok: true, field: fromPlantingFieldRow(data), error: null };
  } catch (err) {
    return {
      ok: false,
      field: null,
      error: formatPlantingError(err, 'Could not save planting field.'),
    };
  }
}

export async function updateField(fieldId, updates = {}) {
  if (!fieldId) {
    return { ok: false, field: null, error: 'Missing planting field id.' };
  }

  const row = {};
  if ('planterName' in updates) row.planter_name = String(updates.planterName || '').trim() || null;
  if ('hacienda' in updates) row.hacienda = String(updates.hacienda || '').trim() || null;
  if ('barangay' in updates) row.barangay = String(updates.barangay || '').trim() || null;
  if ('city' in updates) row.city = String(updates.city || '').trim() || null;
  if ('variety' in updates) row.variety = String(updates.variety || '').trim() || null;
  if ('notes' in updates) row.notes = String(updates.notes || '').trim() || null;

  if ('plantingDate' in updates) {
    const cleanDate = String(updates.plantingDate || '').trim();
    if (!cleanDate) {
      return { ok: false, field: null, error: 'Planting date is required.' };
    }
    row.planting_date = cleanDate;
    if (!updates.expectedHarvestEdited && !('expectedHarvestDate' in updates)) {
      row.expected_harvest_date = computeExpectedHarvestDate(cleanDate);
      row.expected_harvest_edited = false;
    }
  }
  if ('expectedHarvestDate' in updates) {
    row.expected_harvest_date = String(updates.expectedHarvestDate || '').trim() || null;
  }
  if ('expectedHarvestEdited' in updates) {
    row.expected_harvest_edited = Boolean(updates.expectedHarvestEdited);
  }

  if ('coordinates' in updates || 'multiCoordinates' in updates) {
    const coordinates = normalizeLatLngRing(updates.coordinates);
    const multiCoordinates = normalizeMultiRings(updates.multiCoordinates);
    const primaryRing = coordinates || multiCoordinates?.[0] || null;
    if (primaryRing) {
      const centroid = computePlantingFieldCentroid(primaryRing, updates.latitude, updates.longitude);
      const areaHa =
        Number.isFinite(Number(updates.areaHa)) && Number(updates.areaHa) > 0
          ? Number(Number(updates.areaHa).toFixed(2))
          : computePlantingFieldAreaHa(primaryRing, multiCoordinates);
      row.svg_points = JSON.stringify(primaryRing);
      if ('multiCoordinates' in updates) row.multi_coordinates = multiCoordinates;
      row.latitude = centroid.latitude;
      row.longitude = centroid.longitude;
      row.area_ha = areaHa > 0 ? areaHa : null;
    }
  } else if ('areaHa' in updates) {
    const parsedArea = Number(updates.areaHa);
    row.area_ha = Number.isFinite(parsedArea) && parsedArea > 0 ? Number(parsedArea.toFixed(2)) : null;
  }

  try {
    const { data, error } = await supabase
      .from('planting_fields')
      .update(row)
      .eq('id', fieldId)
      .select('*')
      .single();

    if (error) {
      return {
        ok: false,
        field: null,
        error: formatPlantingError(error, 'Could not update planting field.'),
      };
    }
    return { ok: true, field: fromPlantingFieldRow(data), error: null };
  } catch (err) {
    return {
      ok: false,
      field: null,
      error: formatPlantingError(err, 'Could not update planting field.'),
    };
  }
}

export async function deleteField(fieldId) {
  if (!fieldId) {
    return { ok: false, error: 'Missing planting field id.' };
  }
  try {
    const { error } = await supabase.from('planting_fields').delete().eq('id', fieldId);
    if (error) {
      return { ok: false, error: formatPlantingError(error, 'Could not delete planting field.') };
    }
    return { ok: true, error: null };
  } catch (err) {
    return { ok: false, error: formatPlantingError(err, 'Could not delete planting field.') };
  }
}


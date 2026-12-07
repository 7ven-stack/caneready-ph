export class InvalidLotInput extends Error {}

export const MAX_LKG_TC = 10;
const LKG_TC_RANGE_ERROR = `LKG/TC must be between 0 and ${MAX_LKG_TC}.`;

const string = (max, required = false) =>
  (value) => typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0);
const number = (min, max) => (value) => Number.isFinite(value) && value >= min && value <= max;
const nullable = (validator) => (value) => value === null || validator(value);
const list = (validator, max) => (value) => Array.isArray(value) && value.length <= max && value.every(validator);
const date = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
};
const lat = number(-90, 90);
const lng = number(-180, 180);
const coordinate = (value) => Array.isArray(value) && value.length === 2 && lat(value[0]) && lng(value[1]);
const ring = (value) => list(coordinate, 20000)(value) && value.length >= 3;
const area = (value) => number(0, 9999.99)(value) && value > 0;
const measure = nullable(number(0, 1e8));
const lkgTc = nullable(number(0, MAX_LKG_TC));
const brix = nullable(number(0, 100));
const precision = (value) => value === 'week' || value === 'exact';
const week = nullable((value) => [1, 2, 3, 4].includes(value));
const timestamp = (value) => typeof value === 'string' && value.length <= 40 &&
  /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const harvestSource = (value) => value === 'weighbridge' || value === 'gps';

function validShape(value, fields, required = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return required.every((key) => Object.hasOwn(value, key)) && Object.entries(value).every(
    ([key, field]) => Object.hasOwn(fields, key) && fields[key](field)
  );
}

function parseShape(value, fields, required) {
  if (!validShape(value, fields, required)) throw new InvalidLotInput();
  return Object.fromEntries(Object.entries(value));
}

export const validLotId = string(32, true);
const contactFields = { contactNumber: string(80), association: string(160), barangay: string(160), city: string(160) };
function assertValidLkgTcValue(value, allowedExisting = undefined) {
  if (value === null || value === undefined) return;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new InvalidLotInput(LKG_TC_RANGE_ERROR);
  }
  if (value > MAX_LKG_TC && value !== allowedExisting) {
    throw new InvalidLotInput(LKG_TC_RANGE_ERROR);
  }
}

function assertValidEntriesLkgTc(entryList, existingEntries = []) {
  if (!Array.isArray(entryList)) return;
  const existingById = new Map(
    (Array.isArray(existingEntries) ? existingEntries : [])
      .filter((entry) => entry && typeof entry === 'object' && entry.id)
      .map((entry) => [entry.id, entry.lkgTc])
  );
  for (const entry of entryList) {
    if (!entry || typeof entry !== 'object') continue;
    const allowedExisting = existingById.has(entry.id) ? existingById.get(entry.id) : undefined;
    assertValidLkgTcValue(entry.lkgTc, allowedExisting);
  }
}

const makeEntriesValidator = (rateValidator) => list((value) => validShape(value, {
  id: string(120, true), date, areaHa: nullable(area), tonsNetCane: measure, lkgTc: rateValidator,
  notes: string(4000), coordinates: nullable(ring), recordedAt: timestamp, source: harvestSource,
}, ['id', 'date', 'areaHa']) && (value.areaHa != null || value.tonsNetCane != null || value.lkgTc != null), 1000);
const entries = makeEntriesValidator(lkgTc);
const dispatchEntries = makeEntriesValidator(measure);
const multiCoordinates = nullable(list(ring, 100));
const harvestOngoing = nullable((value) => validShape(value, {
  startedDate: date, notes: string(4000), override: (mode) => mode === 'completed' || mode === 'scheduled',
  recordedAt: timestamp, scheduleDate: nullable(date),
}, ['startedDate']) && (!value.override || timestamp(value.recordedAt)));
const harvestActivity = list((value) => validShape(value, { source: harvestSource, recordedAt: timestamp }, ['source', 'recordedAt']), 1000);
const makeDispatchValidator = (entryValidator) => {
  const fields = {
    scheduledDate: nullable(date), precision, week, notes: string(4000),
    ...contactFields, harvestEntries: entryValidator, multiCoordinates, harvestOngoing, harvestActivity,
  };
  return (value) => validShape(value, fields, ['scheduledDate']) &&
    (value.precision === 'week' ? Boolean(value.scheduledDate) && [1, 2, 3, 4].includes(value.week) : value.week == null);
};
const dispatch = makeDispatchValidator(entries);
const existingLotDispatch = makeDispatchValidator(dispatchEntries);

// Keep in sync with src/utils/millingDestination.js.
const MILLING_DESTINATIONS = ['HPCO', 'VMC', 'First Farmers'];
const MILLING_DESTINATION_MAX_LENGTH = 60;

function normalizeMillingDestination(value) {
  if (value == null) return '';
  if (typeof value !== 'string') return null;

  const name = value.replace(/\p{Cc}/gu, (character) => /\s/u.test(character) ? ' ' : '')
    .replace(/\s+/gu, ' ').trim();
  if (name.length > MILLING_DESTINATION_MAX_LENGTH) return null;

  return MILLING_DESTINATIONS.find((preset) => preset.toLowerCase() === name.toLowerCase()) ?? name;
}

const labelPos = nullable((value) => validShape(value, {
  lat, lng, ...contactFields, tonsNetCane: measure, lkgTc, harvestEntries: entries, multiCoordinates,
  milling_destination: (value) => Boolean(normalizeMillingDestination(value)),
}));

export function parseNewLot(body) {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    assertValidLkgTcValue(body.lkgTc);
    if (body.labelPos && typeof body.labelPos === 'object') {
      assertValidLkgTcValue(body.labelPos.lkgTc);
      assertValidEntriesLkgTc(body.labelPos.harvestEntries);
    }
    assertValidEntriesLkgTc(body.harvestEntries);
    if (body.dispatch && typeof body.dispatch === 'object') {
      assertValidEntriesLkgTc(body.dispatch.harvestEntries);
    }
  }
  const lot = parseShape(body, {
    id: validLotId, planter: string(120, true), hacienda: string(120, true), sector: string(160, true),
    ...contactFields, variety: string(80), cropClass: string(40), cropType: string(40),
    areaHa: area, expectedTcHa: measure, tonsNetCane: measure, lkgTc,
    latitude: lat, longitude: lng, coordinates: ring, multiCoordinates, parcelCount: number(1, 100),
    plantingDate: nullable(date), cropAgeMonths: measure, plannedHarvestDate: nullable(date),
    harvestPrecision: precision, harvestWeek: week, harvestNotes: string(4000), harvestEntries: entries, harvestOngoing, harvestActivity,
    topBrix: brix, bottomBrix: brix, lastSampled: nullable(date), soilMoisture: nullable(string(60)),
    svgPoints: nullable(string(500000)), labelPos, dispatch: nullable(dispatch),
  }, ['id', 'planter', 'hacienda', 'sector', 'areaHa']);
  if (lot.labelPos && Object.hasOwn(lot.labelPos, 'milling_destination')) {
    lot.labelPos = {
      ...lot.labelPos,
      milling_destination: normalizeMillingDestination(lot.labelPos.milling_destination),
    };
  }
  return lot;
}

export function parseBrix(body) {
  return parseShape(body, { topBrix: brix, bottomBrix: brix, lastSampled: nullable(date) },
    ['topBrix', 'bottomBrix', 'lastSampled']);
}

export function parseDispatch(body, existingEntries = []) {
  if (body && typeof body === 'object' && body.dispatch && typeof body.dispatch === 'object') {
    assertValidEntriesLkgTc(body.dispatch.harvestEntries, existingEntries);
  }
  return parseShape(body, { dispatch: existingLotDispatch }, ['dispatch']);
}

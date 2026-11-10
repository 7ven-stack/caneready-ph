export class InvalidLotInput extends Error {}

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
const brix = nullable(number(0, 100));
const precision = (value) => value === 'week' || value === 'exact';
const week = nullable((value) => [1, 2, 3, 4].includes(value));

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
const entries = list((value) => validShape(value, {
  id: string(120, true), date, areaHa: area, tonsNetCane: measure, lkgTc: measure,
  notes: string(4000), coordinates: nullable(ring),
}, ['id', 'date', 'areaHa']), 1000);
const multiCoordinates = nullable(list(ring, 100));
const dispatchFields = {
  scheduledDate: nullable(date), precision, week, notes: string(4000),
  ...contactFields, harvestEntries: entries, multiCoordinates,
};
const dispatch = (value) => validShape(value, dispatchFields, ['scheduledDate']) &&
  (value.precision === 'week' ? Boolean(value.scheduledDate) && [1, 2, 3, 4].includes(value.week) : value.week == null);
const labelPos = nullable((value) => validShape(value, {
  lat, lng, ...contactFields, tonsNetCane: measure, lkgTc: measure, harvestEntries: entries, multiCoordinates,
}));

export function parseNewLot(body) {
  return parseShape(body, {
    id: validLotId, planter: string(120, true), hacienda: string(120, true), sector: string(160, true),
    ...contactFields, variety: string(80), cropClass: string(40), cropType: string(40),
    areaHa: area, expectedTcHa: measure, tonsNetCane: measure, lkgTc: measure,
    latitude: lat, longitude: lng, coordinates: ring, multiCoordinates, parcelCount: number(1, 100),
    plantingDate: nullable(date), cropAgeMonths: measure, plannedHarvestDate: nullable(date),
    harvestPrecision: precision, harvestWeek: week, harvestNotes: string(4000), harvestEntries: entries,
    topBrix: brix, bottomBrix: brix, lastSampled: nullable(date), soilMoisture: nullable(string(60)),
    svgPoints: nullable(string(500000)), labelPos, dispatch: nullable(dispatch),
  }, ['id', 'planter', 'hacienda', 'sector', 'areaHa']);
}

export function parseBrix(body) {
  return parseShape(body, { topBrix: brix, bottomBrix: brix, lastSampled: nullable(date) },
    ['topBrix', 'bottomBrix', 'lastSampled']);
}

export function parseDispatch(body) {
  return parseShape(body, { dispatch }, ['dispatch']);
}

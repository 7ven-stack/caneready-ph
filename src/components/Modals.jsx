import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ChevronDown, X, MapPin, Lock, LoaderCircle } from 'lucide-react';
import HarvestDatePicker from './HarvestDatePicker.jsx';
import HaciendaCombobox from './HaciendaCombobox.jsx';
import {
  getParcelInteriorPoint,
  harvestPickerFromLot,
  harvestPayloadFromPicker,
  PLANTER_ASSOCIATIONS as ASSOCIATION_NAMES,
} from '../utils/caneCalculations';
import { fetchSavedLotRegistration, getAllKnownLotIds, MILLING_DESTINATIONS } from '../services/lotService';
import { findSavedLotMatches } from '../utils/savedLotMatches.js';
import { buildHaciendaDirectory, haciendaKey, matchParcelLocation } from '../utils/parcelLocation.js';

// Built from the single list in caneCalculations.js so both stay in sync.
export const PLANTER_ASSOCIATIONS = ASSOCIATION_NAMES.map((name) => ({
  value: name,
  label: name === 'Private' ? 'Private (Independent Planter)' : name,
}));

const INPUT_CLASS =
  'h-[38px] w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600';

const LABEL_CLASS =
  'block font-bold text-slate-700 dark:text-slate-200 mb-1 truncate';
const REGISTRATION_STEP = 'space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700';
const STEP_TITLE = 'border-b border-slate-100 pb-2 text-sm font-semibold text-slate-800 dark:border-slate-800 dark:text-slate-100';
const LOCKED_INPUT = ' read-only:cursor-not-allowed read-only:bg-slate-50 read-only:text-slate-500 dark:read-only:bg-slate-950';

function locationBadge(match) {
  const distance = Math.round(match?.candidates?.[0]?.distance);
  switch (match?.tier) {
    case 'exact': return ['✓ Exact GIS boundary match', 'green'];
    case 'consensus': return [`Nearby lots agree (closest ${distance} m)`, match.farthestNeighbor < 100 ? 'green' : 'teal'];
    case 'nearest': return [`Auto-filled from nearest lot (${distance} m)`, 'teal'];
    case 'border': return ['⚠ Near hacienda border — please verify', 'amber'];
    case 'external': return ['Looking up barangay and city…', 'neutral'];
    case 'geocoded': return ['Map address estimate — enter Hacienda', 'neutral'];
    case 'directory': return ['Location filled from the hacienda directory', 'teal'];
    case 'unverified': return ['Location unverified — confirm manually', 'amber'];
    default: return null;
  }
}

const LOCATION_BADGE_STYLES = {
  green: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  teal: 'bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300',
  amber: 'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  neutral: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
};

function generateNextLotId(city = 'Silay City', existingLots = []) {
  const prefix = String(city || 'S').trim().toUpperCase().startsWith('V')
    ? 'LOT-V'
    : String(city || 'S').trim().toUpperCase().startsWith('T')
    ? 'LOT-T'
    : String(city || 'S').trim().toUpperCase().startsWith('E')
    ? 'LOT-E'
    : 'LOT-S';

  const existingIds = getAllKnownLotIds(existingLots);
  let maxNum = 400;

  for (const id of existingIds) {
    if (id.startsWith(prefix)) {
      const rest = id.slice(prefix.length);
      if (/^\d+$/.test(rest)) {
        const n = parseInt(rest, 10);
        if (n > maxNum) maxNum = n;
      }
    }
  }

  let num = maxNum + 1;
  while (existingIds.has(`${prefix}${num}`)) {
    num++;
  }
  return `${prefix}${num}`;
}

const PROJECT_OPTIONS = [
  { mode: 'harvest', label: 'Harvest Profile', description: 'View registered lots, harvest schedules, and production.' },
  { mode: 'monitoring', label: 'New Crop Monitoring', description: 'Map and manage lots in the crop monitoring workspace.' },
];

export function ProjectTypeModal({ projectMode, onSelect, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const close = () => {
    dialogRef.current.close();
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="project-type-title"
      onCancel={(event) => { event.preventDefault(); close(); }}
      className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl backdrop:bg-slate-950/60 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id="project-type-title" className="text-lg font-bold">Choose a workspace</h2>
        <button type="button" aria-label="Close workspace selector" onClick={close} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="grid gap-2">
        {PROJECT_OPTIONS.map(({ mode, label, description }) => (
          <button
            key={mode}
            type="button"
            aria-pressed={projectMode === mode}
            onClick={() => { close(); onSelect(mode); }}
            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-left hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 aria-pressed:border-emerald-500 aria-pressed:bg-emerald-50 dark:border-slate-700 dark:hover:bg-slate-800 dark:aria-pressed:bg-emerald-950"
          >
            <span>
              <span className="block text-sm font-semibold">{label}</span>
              <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-300">{description}</span>
            </span>
            {projectMode === mode && <span aria-hidden="true" className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Active</span>}
          </button>
        ))}
      </div>
    </dialog>
  );
}

export function SetHarvestDateModal({ isOpen, lot, onClose, onSaveDispatch }) {
  const [plan, setPlan] = useState(() => harvestPickerFromLot(null));
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (lot) {
      setPlan(harvestPickerFromLot(lot));
      setNotes(lot.harvestNotes || '');
    }
  }, [lot]);

  if (!isOpen || !lot) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const harvest = harvestPayloadFromPicker(plan);
      await onSaveDispatch(lot.id, {
        scheduledDate: harvest.scheduledDate,
        precision: harvest.precision,
        week: harvest.week,
        notes,
        contactNumber: lot.contactNumber || '',
        association: lot.association || 'APSSI',
        barangay: lot.barangay || 'Brgy. Hawaiian',
        city: lot.city || 'Silay City',
        harvestEntries: lot.harvestEntries || [],
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1250] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full my-auto border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-drawer-item">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              Schedule Planter Harvest Date
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {lot.id} • {lot.planter} ({lot.hacienda}, {lot.city})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div>
            <div className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">
              Planned harvest *
            </div>
            <HarvestDatePicker idPrefix="set-harvest" value={plan} onChange={setPlan} />
          </div>

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-200 mb-1.5">
              Harvest Schedule Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Hauling trucks assigned, priority mill delivery..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            {lot.plannedHarvestDate && (
              <button
                type="button"
                onClick={async () => {
                  await onSaveDispatch(lot.id, {
                    scheduledDate: null,
                    precision: 'exact',
                    week: null,
                    notes: '',
                    contactNumber: lot.contactNumber || '',
                    association: lot.association || 'APSSI',
                    barangay: lot.barangay || 'Brgy. Hawaiian',
                    city: lot.city || 'Silay City',
                    harvestEntries: lot.harvestEntries || [],
                  });
                  onClose();
                }}
                className="mr-auto px-3 py-2 rounded-lg text-rose-600 hover:bg-rose-50 font-bold"
              >
                Clear Date
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold shadow-xs disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save Harvest Date'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const EMPTY_REGISTRATION_LOTS = [];

export function RegisterLotModal({
  isOpen,
  onClose,
  onAddLot,
  onSaveSavedLot,
  initialSavedLot = null,
  existingLots = EMPTY_REGISTRATION_LOTS,
  initialCoordinates = null,
  initialAreaHa = null,
  hasLotGeometry = false,
  initialLatitude = null,
  initialLongitude = null,
}) {
  const [planter, setPlanter] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [association, setAssociation] = useState('APSSI');
  const [millingDestination, setMillingDestination] = useState('HPCO');
  const [hacienda, setHacienda] = useState('');
  const [barangay, setBarangay] = useState('');
  const [city, setCity] = useState('');
  const [areaHa, setAreaHa] = useState('');
  const [lotId, setLotId] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [isManualLocation, setIsManualLocation] = useState(false);
  const [hasAutoLocation, setHasAutoLocation] = useState(false);
  const [locationMatch, setLocationMatch] = useState(null);
  const badge = locationBadge(locationMatch);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedLot, setSavedLot] = useState(initialSavedLot);
  const [lookup, setLookup] = useState(null);
  const [lookupError, setLookupError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [showCoordinates, setShowCoordinates] = useState(false);
  const [candidateId, setCandidateId] = useState('');

  const dirty = useRef(new Set());
  const lookupRequest = useRef(null);
  const geoRequest = useRef(null);
  const savedId = savedLot?.id;
  const locationLocked = Boolean(savedId) || !isManualLocation;
  const linkedPlanter = lookup?.lot;
  const matches = useMemo(() => {
    if (savedId) return [];
    const point = initialLatitude != null && initialLongitude != null ? [Number(initialLatitude), Number(initialLongitude)] : null;
    const detected = findSavedLotMatches(existingLots, initialCoordinates, point);
    return detected.length === 1 && initialCoordinates?.length >= 3 && !detected[0].exact ? [] : detected;
  }, [existingLots, initialCoordinates, initialLatitude, initialLongitude, savedId]);

  const haciendaDirectory = useMemo(() => buildHaciendaDirectory(existingLots), [existingLots]);
  const haciendaOptions = useMemo(() => [...haciendaDirectory.values()]
    .sort((first, second) => first.hacienda.localeCompare(second.hacienda, 'en')), [haciendaDirectory]);
  const boundary = initialCoordinates?.length >= 3 ? initialCoordinates : null;
  const interior = useMemo(() => boundary && getParcelInteriorPoint(boundary), [boundary]);

  function initializeNewLotLocation() {
    for (const field of ['hacienda', 'barangay', 'city']) dirty.current.delete(field);
    setLatitude(String(interior?.[0] ?? initialLatitude ?? ''));
    setLongitude(String(interior?.[1] ?? initialLongitude ?? ''));
    setAreaHa(initialAreaHa == null ? '' : String(initialAreaHa));
    setHacienda('');
    setBarangay('');
    setCity('');
    setIsManualLocation(false);
    setHasAutoLocation(false);
    setLotId(generateNextLotId('', existingLots));
    setLocationMatch(null);
    setShowCoordinates(initialLatitude == null && !interior);
  }

  function fillPlanter(source) {
    if (!dirty.current.has('planter')) setPlanter(source?.planter ?? '');
    if (!dirty.current.has('contact')) setContactNumber(source?.contactNumber === 'Not provided' ? '' : source?.contactNumber ?? '');
    if (!dirty.current.has('association')) setAssociation(source?.association || 'APSSI');
    if (!dirty.current.has('millingDestination')) {
      setMillingDestination(MILLING_DESTINATIONS.includes(source?.millingDestination) ? source.millingDestination : 'HPCO');
    }
  }

  function selectSavedLot(lot) {
    geoRequest.current?.abort();
    lookupRequest.current?.abort();
    setLookup(null);
    setLookupError('');
    setSubmitError('');
    setSavedLot(lot);
    setLotId(lot.id);
    setLatitude(String(lot.latitude ?? ''));
    setLongitude(String(lot.longitude ?? ''));
    setAreaHa(String(lot.areaHa ?? ''));
    setHacienda(lot.hacienda ?? '');
    setBarangay(lot.barangay ?? '');
    setCity(lot.city ?? '');
    setIsManualLocation(false);
    setHasAutoLocation(false);
    setShowCoordinates(false);
    setLocationMatch(null);
    fillPlanter(lot);
  }

  function switchToNewLot() {
    lookupRequest.current?.abort();
    setSavedLot(null);
    setLookup(null);
    setLookupError('');
    setSubmitError('');
    fillPlanter(null);
    initializeNewLotLocation();
  }

  useEffect(() => {
    if (!isOpen) return;
    if (initialSavedLot) selectSavedLot(initialSavedLot);
    else initializeNewLotLocation();
    return () => geoRequest.current?.abort();
  }, [isOpen, initialSavedLot, initialLatitude, initialLongitude, initialAreaHa, interior]);

  useEffect(() => {
    if (!isOpen || !savedId) return;
    const request = new AbortController();
    lookupRequest.current = request;
    fetchSavedLotRegistration(savedId, request.signal).then((result) => {
      if (request.signal.aborted) return;
      setLookup(result);
    }).catch((error) => {
      if (!request.signal.aborted) setLookupError(error.message);
    });
    return () => request.abort();
  }, [isOpen, savedId]);

  useEffect(() => {
    if (linkedPlanter) fillPlanter(linkedPlanter);
  }, [linkedPlanter]);

  function applyLocation(location) {
    setHacienda(location.hacienda);
    setBarangay(location.barangay);
    setCity(location.city);
    setHasAutoLocation(Boolean(location.hacienda && location.barangay && location.city));
    if (!dirty.current.has('lotId')) setLotId(generateNextLotId(location.city, existingLots));
  }

  function stopLocationLookup() {
    geoRequest.current?.abort();
    setLocationMatch(null);
  }

  useEffect(() => {
    if (!isOpen || savedId || isManualLocation || ['hacienda', 'barangay', 'city'].some((field) => dirty.current.has(field))) return;
    const point = [Number(latitude), Number(longitude)];
    if (!latitude || !longitude || !point.every(Number.isFinite) ||
      Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180) return;
    if (!hasLotGeometry || (boundary && !interior)) {
      setLocationMatch({ tier: 'unverified' });
      return;
    }

    const sample = interior ?? point;
    const match = matchParcelLocation(existingLots, boundary, sample);
    setLocationMatch(match);
    if (match.candidates.length) {
      applyLocation(match.candidates[0]);
      return;
    }
    applyLocation({ hacienda: '', barangay: '', city: '' });
    if (match.tier !== 'external') return;

    const request = new AbortController();
    geoRequest.current = request;
    // Allow coordinate typing to settle before sharing the sample point only.
    const timer = setTimeout(async () => {
      try {
        const [lat, lng] = sample;
        const response = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16`,
          { headers: { 'Accept-Language': 'en' }, signal: request.signal }
        );
        const address = response.ok ? (await response.json()).address : null;
        if (request.signal.aborted) return;
        const city = address?.city || address?.town || address?.municipality || '';
        const barangay = address?.suburb || address?.village || address?.neighbourhood || address?.hamlet || '';
        applyLocation({ hacienda: '', city, barangay: barangay && !/^brgy\b/i.test(barangay) ? `Brgy. ${barangay}` : barangay });
        setLocationMatch({ tier: city || barangay ? 'geocoded' : 'unverified' });
      } catch {
        if (!request.signal.aborted) setLocationMatch({ tier: 'unverified' });
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [isOpen, savedId, isManualLocation, latitude, longitude, boundary, interior, existingLots, hasLotGeometry]);

  const handleCoordChange = (newLat, newLng) => {
    stopLocationLookup();
    setLatitude(newLat);
    setLongitude(newLng);
  };

  const handleHaciendaChange = (value) => {
    stopLocationLookup();
    setSubmitError('');
    dirty.current.add('hacienda');
    const location = !isManualLocation && haciendaDirectory.get(haciendaKey(value));
    if (location) {
      applyLocation({ ...location, hacienda: value });
      setLocationMatch({ tier: 'directory' });
    } else {
      if (!isManualLocation && hasAutoLocation) {
        setBarangay('');
        setCity('');
        if (!dirty.current.has('lotId')) setLotId(generateNextLotId('', existingLots));
      }
      setHasAutoLocation(false);
      setHacienda(value);
    }
  };

  const toggleManualLocation = () => {
    stopLocationLookup();
    setSubmitError('');
    dirty.current.add('hacienda');
    setIsManualLocation(!isManualLocation);
    setHasAutoLocation(false);
    if (!isManualLocation) return;
    const location = haciendaDirectory.get(haciendaKey(hacienda));
    if (location) {
      applyLocation(location);
      setLocationMatch({ tier: 'directory' });
    } else {
      setBarangay('');
      setCity('');
      if (!dirty.current.has('lotId')) setLotId(generateNextLotId('', existingLots));
    }
  };

  const handleCityChange = (value) => {
    stopLocationLookup();
    dirty.current.add('city');
    setCity(value);
    if (!dirty.current.has('lotId')) setLotId(generateNextLotId(value, existingLots));
  };
  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || !planter.trim()) return;

    setIsSubmitting(true);
    setSubmitError('');
    try {
      const planterDetails = {
        planter: planter.trim(),
        contactNumber: contactNumber.trim() || 'Not provided',
        association,
        millingDestination,
      };
      if (savedId) {
        const result = await onSaveSavedLot(savedId, planterDetails);
        if (!result?.ok) {
          setSubmitError(result?.error || 'The registration could not be saved. Please try again.');
          return;
        }
        onClose();
        return;
      }
      if (!isManualLocation && !hasAutoLocation) {
        setSubmitError('Choose a listed hacienda or select Enter manually to complete its location.');
        return;
      }
      if (![hacienda, barangay, city].every((value) => value.trim())) {
        setSubmitError('Enter the hacienda, barangay, and city or municipality.');
        return;
      }
      const numLat = Number(latitude);
      const numLng = Number(longitude);
      if (!latitude || !longitude || !Number.isFinite(numLat) || !Number.isFinite(numLng) || Math.abs(numLat) > 90 || Math.abs(numLng) > 180) {
        setSubmitError('Enter a valid latitude and longitude in Field & Location.');
        setShowCoordinates(true);
        return;
      }
      const numArea = Number(areaHa);
      if (!Number.isFinite(numArea) || numArea < 0.1) {
        setSubmitError('Enter a field area of at least 0.1 hectares.');
        return;
      }

      const coords =
        Array.isArray(initialCoordinates) && initialCoordinates.length >= 3
          ? initialCoordinates
          : [
              [Number((numLat + 0.0011).toFixed(6)), Number((numLng - 0.0011).toFixed(6))],
              [Number((numLat + 0.0011).toFixed(6)), Number((numLng + 0.0011).toFixed(6))],
              [Number((numLat - 0.0011).toFixed(6)), Number((numLng + 0.0011).toFixed(6))],
              [Number((numLat - 0.0011).toFixed(6)), Number((numLng - 0.0011).toFixed(6))],
            ];

      const newLot = {
        ...planterDetails,
        id: lotId.trim().toUpperCase() || generateNextLotId(city, existingLots),
        hacienda: hacienda.trim(),
        barangay: barangay.trim(),
        city: city.trim(),
        sector: city.trim(),
        areaHa: numArea,
        expectedTcHa: 75,
        latitude: numLat,
        longitude: numLng,
        coordinates: coords,
      };

      if (existingLots.some((lot) => lot.id.toUpperCase() === newLot.id.toUpperCase())) {
        setSubmitError('This Lot ID already exists. Select Use saved lot to update it.');
        return;
      }
      const res = await onAddLot(newLot);
      if (res?.code === '23505') {
        setSubmitError(res?.error || 'The registration could not be saved. Please try again.');
        return;
      }
      onClose();
    } catch {
      setSubmitError('The registration could not be saved. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1250] flex items-center justify-center bg-slate-950/60 p-2 backdrop-blur-xs sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="register-lot-title" className="relative flex max-h-[calc(100dvh_-_1rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[calc(100dvh_-_2rem)] dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-6 dark:border-slate-800">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="register-lot-title" className="text-lg font-extrabold text-slate-900 dark:text-white">
                Register Planter Sugarcane Lot
              </h3>
              {badge && <span role="status" className={`rounded-full px-2 py-0.5 text-xs font-semibold ${LOCATION_BADGE_STYLES[badge[1]]}`}>{badge[0]}</span>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close registration"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-col text-xs">
          <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          {savedId ? (
            <div className="space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100">
              <p className="font-bold">Reusing saved lot {savedId}</p>
              <p>Location and area are locked. Saving updates this existing lot.</p>
              <button type="button" disabled={isSubmitting} onClick={switchToNewLot} className="min-h-9 font-semibold underline underline-offset-2">Register a new lot instead</button>
            </div>
          ) : matches.length > 0 && (
            <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-950">
              <p className="font-bold text-emerald-950 dark:text-emerald-100">
                {matches.length === 1 ? `Saved lot detected (${matches[0].lot.id}) — use saved details?` : 'Several saved lots overlap this area. Choose the lot to reuse.'}
              </p>
              {matches.length > 1 && (
                <fieldset className="max-h-48 space-y-1 overflow-auto">
                  <legend className="sr-only">Saved lots in this area</legend>
                  {matches.map(({ lot }) => (
                    <label key={lot.id} className="flex items-center gap-2 rounded-md border border-emerald-200 bg-white p-2 dark:border-emerald-800 dark:bg-slate-900">
                      <input type="radio" name="saved-lot-match" checked={candidateId === lot.id} onChange={() => setCandidateId(lot.id)} className="accent-emerald-700" />
                      <span><strong>{lot.id}</strong> · {lot.hacienda} · {Number(lot.areaHa).toFixed(2)} ha · {lot.planter}</span>
                    </label>
                  ))}
                </fieldset>
              )}
              <button type="button" disabled={isSubmitting || (matches.length > 1 && !matches.some(({ lot }) => lot.id === candidateId))} onClick={() => {
                const choice = matches.length === 1 ? matches[0] : matches.find(({ lot }) => lot.id === candidateId);
                if (choice) selectSavedLot(choice.lot);
              }} className="min-h-9 rounded-lg bg-emerald-700 px-3 font-bold text-white hover:bg-emerald-800 disabled:opacity-50">Use saved details</button>
            </div>
          )}

          <section className={REGISTRATION_STEP}>
          <h4 className={STEP_TITLE}>1. Planter Information</h4>
          {savedId && (lookupError ? (
            <p role="status" className="rounded-lg bg-amber-50 p-2 text-amber-900 dark:bg-amber-950 dark:text-amber-200">{lookupError} Review the details shown or enter the planter manually.</p>
          ) : !lookup ? (
            <p role="status" className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Checking the saved planter…</p>
          ) : (
            <div className="space-y-1 rounded-lg bg-emerald-50 p-2.5 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
              <p>Saved planter loaded. Please confirm or update the planter details.</p>
            </div>
          ))}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label htmlFor="register-planter" className={LABEL_CLASS}>Planter Full Name *</label>
              <input
                id="register-planter"
                type="text"
                required
                value={planter}
                onChange={(e) => { dirty.current.add('planter'); setPlanter(e.target.value); }}
                placeholder="e.g. Roberto Villanueva"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor="register-contact" className={LABEL_CLASS}>Contact Number</label>
              <input
                id="register-contact"
                type="tel"
                value={contactNumber}
                onChange={(e) => { dirty.current.add('contact'); setContactNumber(e.target.value); }}
                placeholder="e.g. 0917-552-8410"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor="register-association" className={LABEL_CLASS}>Planter&apos;s Association *</label>
              <select
                id="register-association"
                value={association}
                onChange={(e) => { dirty.current.add('association'); setAssociation(e.target.value); }}
                className={`${INPUT_CLASS} font-semibold`}
              >
                {!PLANTER_ASSOCIATIONS.some((assoc) => assoc.value === association) && <option value={association}>{association}</option>}
                {PLANTER_ASSOCIATIONS.map((assoc) => (
                  <option key={assoc.value} value={assoc.value}>
                    {assoc.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="register-milling-destination" className={LABEL_CLASS}>Milling Destination *</label>
              <select id="register-milling-destination" required value={millingDestination}
                onChange={(e) => { dirty.current.add('millingDestination'); setMillingDestination(e.target.value); }}
                className={`${INPUT_CLASS} font-semibold`}>
                {MILLING_DESTINATIONS.map((destination) => <option key={destination} value={destination}>{destination}</option>)}
              </select>
            </div>
          </div>
          </section>

          <section className={REGISTRATION_STEP}>
          <div className={`${STEP_TITLE} flex flex-wrap items-center justify-between gap-x-2 gap-y-1`}>
            <h4>2. Field Location &amp; Lot ID</h4>
            {!savedId && <button type="button" onClick={toggleManualLocation} aria-controls="register-location-fields"
              className="rounded-md px-1.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 focus-visible:outline-emerald-600 dark:text-emerald-300 dark:hover:bg-emerald-950">
              {isManualLocation ? 'Use hacienda list' : 'Enter manually'}
            </button>}
          </div>
          <div id="register-location-fields" className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label htmlFor="register-hacienda" className={LABEL_CLASS}>Hacienda *</label>
              {savedId || isManualLocation ? (
                <input
                  id="register-hacienda"
                  required={!savedId}
                  readOnly={Boolean(savedId)}
                  autoComplete="off"
                  value={hacienda}
                  onChange={(event) => handleHaciendaChange(event.target.value)}
                  placeholder="Enter hacienda name"
                  className={INPUT_CLASS + LOCKED_INPUT}
                />
              ) : (
                <HaciendaCombobox id="register-hacienda" value={hacienda} options={haciendaOptions}
                  onChange={handleHaciendaChange} className={INPUT_CLASS} />
              )}
            </div>

            <div>
              <label htmlFor="register-barangay" className={LABEL_CLASS}>Barangay (Brgy.) *</label>
              <input
                id="register-barangay"
                type="text"
                required={!locationLocked}
                readOnly={locationLocked}
                list={locationLocked ? undefined : 'caneready-brgy-list'}
                value={barangay}
                onChange={(e) => { stopLocationLookup(); dirty.current.add('barangay'); setBarangay(e.target.value); }}
                placeholder={locationLocked ? 'From hacienda' : 'e.g. Brgy. Hawaiian'}
                className={INPUT_CLASS + LOCKED_INPUT}
              />
              <datalist id="caneready-brgy-list">
                <option value="Brgy. Hawaiian" />
                <option value="Brgy. Guimbala-on" />
                <option value="Brgy. E. Lopez" />
                <option value="Brgy. Bagtic" />
                <option value="Brgy. Mambulac" />
                <option value="Brgy. 13" />
                <option value="Brgy. Dos Hermanas" />
                <option value="Brgy. Alicante" />
              </datalist>
            </div>

            <div>
              <label htmlFor="register-city" className={LABEL_CLASS}>City / Municipality *</label>
              <input
                id="register-city"
                type="text"
                required={!locationLocked}
                readOnly={locationLocked}
                list={locationLocked ? undefined : 'caneready-city-list'}
                value={city}
                onChange={(e) => handleCityChange(e.target.value)}
                placeholder={locationLocked ? 'From hacienda' : 'e.g. Silay City'}
                className={INPUT_CLASS + LOCKED_INPUT}
              />
              <datalist id="caneready-city-list">
                <option value="Silay City" />
                <option value="Victorias City" />
                <option value="Talisay City" />
                <option value="E.B. Magalona" />
                <option value="Cadiz City" />
                <option value="Bacolod City" />
              </datalist>
            </div>
          </div>

          {!savedId && !isManualLocation && <p className="text-xs text-slate-600 dark:text-slate-300">
            Select a hacienda to fill in its barangay and city automatically.
          </p>}

          {!savedId && !isManualLocation && locationMatch?.tier === 'border' && (
            <div className="space-y-1.5">
              <p className="font-semibold text-amber-800 dark:text-amber-200">Confirm the location using a nearby lot</p>
              <div className="flex flex-wrap gap-2">
                {locationMatch.candidates.map((candidate) => (
                  <button
                    key={candidate.key}
                    type="button"
                    aria-pressed={candidate.hacienda === hacienda && candidate.barangay === barangay && candidate.city === city}
                    onClick={() => {
                      for (const field of ['hacienda', 'barangay', 'city']) dirty.current.add(field);
                      setSubmitError('');
                      applyLocation(candidate);
                    }}
                    className="min-h-9 rounded-full border border-amber-200 px-3 py-1 text-left text-amber-900 hover:bg-amber-50 aria-pressed:bg-amber-100 dark:border-amber-800 dark:text-amber-100 dark:hover:bg-amber-950 dark:aria-pressed:bg-amber-900"
                  >
                    {candidate.hacienda} · {candidate.barangay} · {candidate.city} ({Math.round(candidate.distance)} m)
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Row 3: Field Hectarage & Lot ID */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="register-area" className={LABEL_CLASS}>Field Hectarage (ha) {savedId ? '· Locked' : '*'}</label>
              <input
                id="register-area"
                type="number"
                step="0.01"
                min="0.1"
                required={!savedId}
                readOnly={Boolean(savedId)}
                value={areaHa}
                onChange={(e) => setAreaHa(e.target.value)}
                placeholder="e.g. 14.5"
                className={INPUT_CLASS + LOCKED_INPUT}
              />
            </div>

            <div>
              <label htmlFor="register-id" className={LABEL_CLASS}>Lot ID {savedId ? '· Locked' : '*'}</label>
              <input
                id="register-id"
                type="text"
                required
                readOnly={Boolean(savedId)}
                value={lotId}
                onChange={(e) => { dirty.current.add('lotId'); setLotId(e.target.value); }}
                className={INPUT_CLASS + LOCKED_INPUT + ' font-mono font-bold'}
              />
            </div>
          </div>

          <div className="flex min-h-10 flex-wrap items-center gap-x-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            {savedId ? <Lock className="h-4 w-4 shrink-0" aria-hidden="true" /> : <MapPin className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />}
            <span className="font-semibold">Coordinates</span>
            <span className="min-w-0 flex-1 tabular-nums text-slate-600 dark:text-slate-300">
              {latitude && longitude ? `${Math.abs(Number(latitude)).toFixed(5)}° ${Number(latitude) < 0 ? 'S' : 'N'}, ${Math.abs(Number(longitude)).toFixed(5)}° ${Number(longitude) < 0 ? 'W' : 'E'}` : 'Coordinates incomplete'}
            </span>
            {!savedId && (
              <button
                type="button"
                aria-controls={showCoordinates ? 'register-coordinate-fields' : undefined}
                aria-expanded={showCoordinates}
                onClick={() => setShowCoordinates((open) => !open)}
                className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-md px-1 font-semibold text-emerald-800 hover:underline focus-visible:outline-emerald-600 dark:text-emerald-300"
              >
                {showCoordinates ? 'Hide coordinates' : 'Edit coordinates'}
                <ChevronDown className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${showCoordinates ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
            )}
          </div>
          {!savedId && showCoordinates && (
            <div id="register-coordinate-fields" className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-800/50">
              <label><span className={LABEL_CLASS}>Latitude</span><input type="number" step="any" min="-90" max="90" required value={latitude} onChange={(event) => handleCoordChange(event.target.value, longitude)} className={INPUT_CLASS} /></label>
              <label><span className={LABEL_CLASS}>Longitude</span><input type="number" step="any" min="-180" max="180" required value={longitude} onChange={(event) => handleCoordChange(latitude, event.target.value)} className={INPUT_CLASS} /></label>
            </div>
          )}
          </section>

          </div>

          <footer className="shrink-0 space-y-2 border-t border-slate-200 px-4 py-3 sm:px-6 dark:border-slate-800">
            {submitError && <p role="alert" className="rounded-lg bg-rose-50 p-3 font-medium text-rose-800 dark:bg-rose-950 dark:text-rose-200">{submitError}</p>}
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="min-h-10 rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || Boolean(savedId && !lookup && !lookupError)}
                className="min-h-10 rounded-lg bg-emerald-700 px-5 py-2 font-bold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50"
              >
                {isSubmitting ? 'Saving…' : savedId ? 'Save lot details' : 'Register Planter Lot'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}

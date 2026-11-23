import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { ChevronDown, X, MapPin, Lock, LoaderCircle } from 'lucide-react';
import HarvestDatePicker from './HarvestDatePicker.jsx';
import HaciendaCombobox from './HaciendaCombobox.jsx';
import {
  getParcelInteriorPoint,
  harvestPickerFromLot,
  harvestPayloadFromPicker,
  sanitizeContactNumber,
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
    case 'nearest': return [`Nearest lot is ${distance} m away`, 'teal'];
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

function planterSearchKey(name) {
  return String(name ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

function getRegistrationPlanters(lots) {
  const options = new Map();
  for (const lot of lots) {
    if (lot.pendingSync) continue;
    const key = planterSearchKey(lot.planter);
    if (!key) continue;
    const date = Date.parse(lot.createdAt ?? '');
    const createdAt = Number.isFinite(date) ? date : -Infinity;
    const previous = options.get(key);
    if (!previous || createdAt > previous.createdAt) options.set(key, { key, lot, createdAt });
  }
  return [...options.values()].sort((a, b) => b.createdAt - a.createdAt || a.key.localeCompare(b.key, 'en-PH'));
}

function similarPlanterName(query, name) {
  if (query.length < 6 || Math.abs(query.length - name.length) > 1 || query === name) return false;
  let index = 0;
  while (index < Math.min(query.length, name.length) && query[index] === name[index]) index++;
  const [first, second] = query.length >= name.length ? [query, name] : [name, query];
  if (first.length !== second.length) return first.slice(index + 1) === second.slice(index);
  return first.slice(index + 1) === second.slice(index + 1)
    || (first[index] === second[index + 1] && first[index + 1] === second[index]
      && first.slice(index + 2) === second.slice(index + 2));
}

function registrationSuggestionName(name) {
  const trimmed = name.trim();
  const lower = trimmed.toLocaleLowerCase('en-PH');
  if (trimmed !== lower && trimmed !== trimmed.toLocaleUpperCase('en-PH')) return trimmed;

  return lower.split(/(\s+)/).map((word, index) => {
    const suffix = /^(jr|sr)\.?(,?)$/.exec(word);
    if (suffix) return (suffix[1] === 'jr' ? 'Jr.' : 'Sr.') + suffix[2];
    if (index > 0 && /^(de|dela|del|la|las|los|da|dos|van|von)$/.test(word)) return word;
    if (/^(ii|iii|iv|vi|vii|viii|ix)[.,]?$/.test(word)) return word.toUpperCase();
    return word.replace(/(^|[-'’])\p{L}/gu, (letter) => letter.toLocaleUpperCase('en-PH'));
  }).join('');
}

function RegistrationPlanterCombobox({ value, options, onChange, onSelect }) {
  const [open, setOpen] = useState(false);
  const [activeKey, setActiveKey] = useState(null);
  const [position, setPosition] = useState(null);
  const anchor = useRef(null);
  const list = useRef(null);
  const query = planterSearchKey(value);
  const matches = query ? options.filter(({ key }) => key.includes(query)).sort((a, b) =>
    Number(b.key === query) - Number(a.key === query) ||
    Number(b.key.startsWith(query)) - Number(a.key.startsWith(query))
  ) : options;
  const similar = matches.length === 0 && options.find(({ key }) => similarPlanterName(query, key));
  const isSearching = Boolean(query);
  const results = similar ? [similar] : matches.slice(0, isSearching ? 5 : 3);
  const active = results.findIndex(({ key }) => key === activeKey);
  const hasResults = open && results.length > 0;
  const expanded = Boolean(hasResults && position);

  useLayoutEffect(() => {
    if (!hasResults) return;
    const field = anchor.current;
    const scroller = field?.closest('.overflow-y-auto');
    if (!scroller) return;
    const viewport = window.visualViewport;

    function updatePosition() {
      const rect = field.getBoundingClientRect();
      const scrollRect = scroller.getBoundingClientRect();
      const top = Math.max(scrollRect.top, viewport?.offsetTop ?? 0);
      const bottom = Math.min(scrollRect.bottom, viewport ? viewport.offsetTop + viewport.height : window.innerHeight);
      if (rect.bottom <= top || rect.top >= bottom) {
        setPosition(null);
        return;
      }
      const gap = 6;
      const above = rect.top - top - gap;
      const below = bottom - rect.bottom - gap;
      const limit = isSearching ? 176 : window.matchMedia('(min-width: 640px)').matches ? 144 : 96;
      const opensAbove = below < limit && above > below;
      const maxHeight = Math.floor(Math.min(limit, opensAbove ? above : below));
      setPosition(maxHeight > 2 ? { opensAbove, maxHeight } : null);
    }

    updatePosition();
    const observer = new ResizeObserver(updatePosition);
    observer.observe(field);
    observer.observe(scroller);
    scroller.addEventListener('scroll', updatePosition, { passive: true });
    window.addEventListener('resize', updatePosition);
    viewport?.addEventListener('resize', updatePosition);
    viewport?.addEventListener('scroll', updatePosition);
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', updatePosition);
      window.removeEventListener('resize', updatePosition);
      viewport?.removeEventListener('resize', updatePosition);
      viewport?.removeEventListener('scroll', updatePosition);
    };
  }, [hasResults, isSearching]);

  useEffect(() => {
    if (!expanded || active < 0) return;
    const menu = list.current;
    const item = menu?.children[active];
    if (!item) return;
    const visibleStart = menu.scrollTop;
    const visibleEnd = visibleStart + menu.clientHeight;
    if (item.offsetTop < visibleStart) menu.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > visibleEnd) {
      menu.scrollTop = item.offsetTop + item.offsetHeight - menu.clientHeight;
    }
  }, [active, expanded]);

  function close() {
    setOpen(false);
    setActiveKey(null);
  }

  function select(option) {
    onSelect(option.lot);
    close();
  }

  return (
    <div ref={anchor} className="relative">
      <input
        id="register-planter" type="text" role="combobox" aria-autocomplete="list"
        aria-expanded={expanded} aria-controls={expanded ? 'register-planter-results' : undefined}
        aria-activedescendant={expanded && active >= 0 ? 'register-planter-option-' + active : undefined}
        autoComplete="off" autoFocus required value={value} title={value || undefined}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={close}
        onChange={(event) => {
          onChange(event.target.value);
          setActiveKey(null);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            event.stopPropagation();
            close();
          } else if (results.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            const next = event.key === 'ArrowDown' ? active + 1 : active < 0 ? results.length - 1 : active - 1;
            setActiveKey(results[Math.max(0, Math.min(results.length - 1, next))].key);
            setOpen(true);
          } else if (event.key === 'Enter' && expanded && active >= 0) {
            event.preventDefault();
            select(results[active]);
          }
        }}
        placeholder="Search or enter a name" className={REGISTRATION_CONTROL}
      />
      {similar && <p role="status" className="mt-1.5 text-slate-600 dark:text-slate-300">Similar name found. Choose it or keep your name.</p>}
      {expanded && (
        <ul ref={list} id="register-planter-results" role="listbox" aria-label="Saved planters"
          style={{ maxHeight: position.maxHeight }}
          className={'absolute inset-x-0 z-10 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900 ' +
            (position.opensAbove ? 'bottom-full mb-1.5' : 'top-full mt-1.5')}>
          {results.map(({ key, lot }, index) => (
            <li key={key} id={'register-planter-option-' + index} role="option" aria-selected={active === index}
              onPointerDown={(event) => { if (event.button === 0) event.preventDefault(); }}
              onClick={() => select(results[index])}
              className="flex min-h-11 cursor-pointer flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 break-words px-3 py-2 text-slate-900 hover:bg-slate-100 aria-selected:bg-emerald-50 dark:text-slate-100 dark:hover:bg-slate-800 dark:aria-selected:bg-emerald-950">
              <span className="min-w-0 max-w-full font-semibold">{registrationSuggestionName(lot.planter)}</span>
              <span className="min-w-0 max-w-full text-slate-600 dark:text-slate-300">{lot.hacienda || 'Hacienda unavailable'}</span>
            </li>
          ))}
        </ul>
      )}
      {(open || query) && results.length === 0 && (
        <p role="status" className="mt-1.5 text-slate-600 dark:text-slate-300">
          {query && options.length ? 'No match. You can register with this name.' : 'Enter the planter’s name to continue.'}
        </p>
      )}
    </div>
  );
}

function registrationPhoneDigits(value) {
  const digits = value.replace(/\D/g, '');
  return /^639\d{9}$/.test(digits) ? '0' + digits.slice(2) : digits;
}

function validRegistrationPhone(value) {
  return !value.trim() || /^\+?[\d\s().-]*\d[\d\s().-]*$/.test(value.trim());
}

function RegistrationContactInput({ value, onChange }) {
  const [editing, setEditing] = useState(false);
  const digits = registrationPhoneDigits(value);
  const isValid = validRegistrationPhone(value);
  const isMobile = /^09\d{9}$/.test(digits);
  const warning = isValid ? /^09/.test(digits) && !isMobile ? 'Philippine mobile numbers beginning with 09 have 11 digits.' : ''
    : 'Use one phone number, for example 0917 555 0123.';
  const display = !editing && isValid && isMobile
    ? digits.slice(0, 4) + ' ' + digits.slice(4, 7) + ' ' + digits.slice(7) : value;
  return (
    <>
      <input id="register-contact" type="tel" autoComplete="tel" value={display} onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)} onChange={onChange} placeholder="e.g. 0917 555 0123"
        aria-invalid={!isValid || undefined} aria-describedby={warning ? 'register-contact-hint' : undefined} className={REGISTRATION_CONTROL} />
      {warning && <p id="register-contact-hint" className="mt-1.5 text-slate-600 dark:text-slate-300">{warning}</p>}
    </>
  );
}

const REGISTRATION_LOCATION_FIELDS = ['hacienda', 'barangay', 'city'];
const REGISTRATION_CONTROL = INPUT_CLASS + ' min-h-11 text-base sm:text-sm';
const REGISTRATION_HEADING = 'text-base font-bold text-slate-900 dark:text-slate-100';
const REGISTRATION_LINK = 'inline-flex min-h-11 items-center rounded px-1 text-left font-semibold text-emerald-800 underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-300';

function RegistrationChoice({ id, label, value, options, onChange, maxLength }) {
  const [manual, setManual] = useState(false);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <label htmlFor={id} className={LABEL_CLASS}>{label}</label>
        <button type="button" aria-controls={id}
          aria-label={manual ? 'Use the ' + label.toLowerCase() + ' list' : 'Enter ' + label.toLowerCase() + ' manually'}
          onClick={() => setManual(!manual)}
          className={REGISTRATION_LINK}>
          {manual ? 'Use list' : 'Enter manually'}
        </button>
      </div>
      {manual ? (
        <input id={id} type="text" autoFocus required maxLength={maxLength} pattern={'.*\\S.*'}
          title="Enter a name" value={value} onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => onChange(event.target.value)} className={REGISTRATION_CONTROL} />
      ) : (
        <div className="relative">
          <select id={id} required value={value} onChange={(event) => onChange(event.target.value)}
            className={REGISTRATION_CONTROL + ' appearance-none pr-8 font-semibold'}>
            {!options.some((option) => option.value === value) && <option value={value}>{value || 'Choose an option'}</option>}
            {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" />
        </div>
      )}
    </div>
  );
}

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
  const [selectedPlanter, setSelectedPlanter] = useState(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showHaciendaSearch, setShowHaciendaSearch] = useState(false);
  const [showPlotFields, setShowPlotFields] = useState(false);
  const [opener] = useState(() => typeof document === 'undefined' ? null : document.activeElement);

  const dirty = useRef(new Set());
  const dialog = useRef(null);
  const registrationOverlay = useRef(null);
  const registrationBody = useRef(null);
  const newLotSaving = useRef(false);
  const lookupRequest = useRef(null);
  const geoRequest = useRef(null);
  const savedId = savedLot?.id;
  const locationLocked = Boolean(savedId) || !isManualLocation;
  const showLocationSummary = !savedId && !isManualLocation && hasAutoLocation;
  const candidates = locationMatch?.candidates ?? [];
  const showHaciendaField = savedId || isManualLocation || showHaciendaSearch || candidates.length === 0;
  const validCoordinates = Boolean(latitude && longitude) && Number.isFinite(Number(latitude))
    && Number.isFinite(Number(longitude)) && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180;
  const validArea = Number.isFinite(Number(areaHa)) && Number(areaHa) >= 0.1;
  const contactDigits = registrationPhoneDigits(contactNumber);
  const contactIsMobile = /^09\d{9}$/.test(contactDigits);
  const invalidDetails = !validRegistrationPhone(contactNumber) || !association.trim()
    || !MILLING_DESTINATIONS.includes(millingDestination);
  const detailsNeedAttention = invalidDetails || (/^09/.test(contactDigits) && !contactIsMobile);
  const detailsVisible = !selectedPlanter || showDetails || detailsNeedAttention;
  const coordinateFieldsVisible = showCoordinates || !validCoordinates;
  const disabledReason = savedId || isSubmitting ? '' :
    !planter.trim() ? 'Enter a planter name to continue.' :
    (!isManualLocation && !hasAutoLocation) || ![hacienda, barangay, city].every((value) => value.trim())
      ? 'Choose a hacienda or complete the location.' :
    !validCoordinates ? 'Enter valid coordinates to continue.' :
    !validArea ? 'Enter an area of at least 0.1 ha.' :
    !lotId.trim() ? 'Enter a lot ID to continue.' :
    invalidDetails ? 'Review the planter details to continue.' : '';
  const linkedPlanter = lookup?.lot;
  const planterOptions = useMemo(() => savedId ? [] : getRegistrationPlanters(existingLots), [existingLots, savedId]);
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
    setShowPlotFields(false);
    setShowHaciendaSearch(false);
  }

  function fillPlanter(source) {
    if (!dirty.current.has('planter')) setPlanter(source?.planter ?? '');
    if (!dirty.current.has('contact')) setContactNumber(source?.contactNumber === 'Not provided' ? '' : source?.contactNumber ?? '');
    if (!dirty.current.has('association')) setAssociation(source?.association || 'APSSI');
    if (!dirty.current.has('millingDestination')) {
      setMillingDestination(MILLING_DESTINATIONS.includes(source?.millingDestination) ? source.millingDestination : 'HPCO');
    }
  }

  function selectReturningPlanter(lot) {
    const name = lot.planter.trim();
    setSelectedPlanter({ key: planterSearchKey(name), hacienda: lot.hacienda });
    setShowDetails(false);
    dirty.current.add('planter');
    for (const field of ['contact', 'association', 'millingDestination']) dirty.current.delete(field);
    setPlanter(name);
    setContactNumber(sanitizeContactNumber(lot.contactNumber));
    setAssociation(lot.association?.trim() || 'APSSI');
    setMillingDestination(MILLING_DESTINATIONS.includes(lot.millingDestination) ? lot.millingDestination : 'HPCO');
  }

  useEffect(() => {
    const viewport = window.visualViewport;
    const overlay = registrationOverlay.current;
    if (!isOpen || savedId || !viewport || !overlay) return;
    let frame;
    let previousHeight = viewport.height;
    function fitPhoneSheet() {
      cancelAnimationFrame(frame);
      if (!window.matchMedia('(max-width: 639px)').matches || viewport.scale !== 1) {
        overlay.style.removeProperty('--registration-height');
        overlay.style.removeProperty('--registration-top');
        return;
      }
      overlay.style.setProperty('--registration-height', viewport.height + 'px');
      overlay.style.setProperty('--registration-top', viewport.offsetTop + 'px');
      if (viewport.height < previousHeight || viewport.height < window.innerHeight - 80) {
        frame = requestAnimationFrame(() => {
          const body = registrationBody.current;
          const field = document.activeElement;
          if (!body?.contains(field)) return;
          const bounds = body.getBoundingClientRect();
          const focus = field.getBoundingClientRect();
          if (focus.bottom > bounds.bottom - 8) body.scrollTop += focus.bottom - bounds.bottom + 8;
          else if (focus.top < bounds.top + 8) body.scrollTop -= bounds.top - focus.top + 8;
        });
      }
      previousHeight = viewport.height;
    }
    fitPhoneSheet();
    viewport.addEventListener('resize', fitPhoneSheet);
    viewport.addEventListener('scroll', fitPhoneSheet);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', fitPhoneSheet);
      viewport.removeEventListener('scroll', fitPhoneSheet);
      overlay.style.removeProperty('--registration-height');
      overlay.style.removeProperty('--registration-top');
    };
  }, [isOpen, savedId]);

  function changeNewPlanter(value) {
    dirty.current.add('planter');
    if (selectedPlanter && selectedPlanter.key !== planterSearchKey(value)) {
      setSelectedPlanter(null);
      if (!dirty.current.has('contact')) setContactNumber('');
      if (!dirty.current.has('association')) setAssociation('APSSI');
      if (!dirty.current.has('millingDestination')) setMillingDestination('HPCO');
    }
    setPlanter(value);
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
    setSelectedPlanter(null);
    fillPlanter(null);
    initializeNewLotLocation();
  }

  useEffect(() => {
    if (!isOpen || initialSavedLot) return;
    return () => {
      // Wait for the dialog to unmount before moving focus back.
      queueMicrotask(() => {
        if (!dialog.current && opener?.isConnected) opener.focus({ preventScroll: true });
      });
    };
  }, [isOpen, initialSavedLot, opener]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialSavedLot) selectSavedLot(initialSavedLot);
    else if (!REGISTRATION_LOCATION_FIELDS.some((field) => dirty.current.has(field))) initializeNewLotLocation();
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
    if (!isOpen || savedId || isManualLocation || REGISTRATION_LOCATION_FIELDS.some((field) => dirty.current.has(field))) return;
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
    if (match.candidates.length) return;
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
        if (request.signal.aborted || geoRequest.current !== request
          || REGISTRATION_LOCATION_FIELDS.some((field) => dirty.current.has(field))) return;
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
    if (isSubmitting || (!savedId && newLotSaving.current) || !planter.trim()) return;
    if (!savedId) newLotSaving.current = true;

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
        setSubmitError('Choose a hacienda or enter its location manually.');
        return;
      }
      if (!validRegistrationPhone(contactNumber)) {
        setSubmitError('Enter one phone number or leave contact blank.');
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
        contactNumber: registrationPhoneDigits(contactNumber) || 'Not provided',
        association: association.trim(),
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
      if (!savedId) newLotSaving.current = false;
      setIsSubmitting(false);
    }
  };

  const planterDetailsFields = (
    <>
      <div>
        <label htmlFor="register-contact" className={LABEL_CLASS}>{savedId ? 'Contact Number' : 'Contact number (optional)'}</label>
        {savedId ? <input
          id="register-contact"
          type="tel"
          value={contactNumber}
          onChange={(e) => { dirty.current.add('contact'); setContactNumber(e.target.value); }}
          placeholder="e.g. 0917-552-8410"
          className={INPUT_CLASS}
        /> : <RegistrationContactInput value={contactNumber}
          onChange={(event) => { dirty.current.add('contact'); setContactNumber(event.target.value); }} />}
      </div>

      {savedId ? <div>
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
      </div> : (
        <RegistrationChoice id="register-association" label="Association" value={association}
          options={PLANTER_ASSOCIATIONS} maxLength={160}
          onChange={(value) => { dirty.current.add('association'); setAssociation(value); }} />
      )}

      {savedId ? <div>
        <label htmlFor="register-milling-destination" className={LABEL_CLASS}>Milling Destination *</label>
        <select id="register-milling-destination" required value={millingDestination}
          onChange={(e) => { dirty.current.add('millingDestination'); setMillingDestination(e.target.value); }}
          className={`${INPUT_CLASS} font-semibold`}>
          {MILLING_DESTINATIONS.map((destination) => <option key={destination} value={destination}>{destination}</option>)}
        </select>
      </div> : (
        <fieldset className="min-w-0 sm:col-span-2">
          <legend className={LABEL_CLASS}>Milling destination</legend>
          <div className="grid w-full grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950">
            {MILLING_DESTINATIONS.map((destination) => (
              <label key={destination} className="relative cursor-pointer">
                <input type="radio" name="registration-mill" value={destination} checked={millingDestination === destination}
                  onChange={() => { dirty.current.add('millingDestination'); setMillingDestination(destination); }}
                  className="peer sr-only" />
                <span className="flex min-h-11 items-center justify-center rounded-md px-1 text-center text-xs font-semibold text-slate-700 hover:bg-slate-100 peer-checked:bg-emerald-100 peer-checked:text-emerald-950 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-emerald-600 dark:text-slate-300 dark:hover:bg-slate-800 dark:peer-checked:bg-emerald-950 dark:peer-checked:text-emerald-200 sm:px-2.5 sm:text-sm">
                  {destination}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </>
  );

  return (
    <div ref={registrationOverlay} className={'fixed inset-0 z-[1250] flex justify-center bg-slate-950/60 ' +
      (savedId ? 'items-center p-2 backdrop-blur-xs sm:p-4' :
        'items-end max-sm:bottom-auto max-sm:top-[var(--registration-top,0px)] max-sm:h-[var(--registration-height,100dvh)] sm:items-center sm:p-4')}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="register-lot-title"
        onKeyDown={savedId ? undefined : (event) => {
          if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          if (!isSubmitting && !newLotSaving.current) onClose();
        }}
        className={'relative flex w-full flex-col overflow-hidden border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ' +
          (savedId ? 'max-h-[calc(100dvh_-_1rem)] max-w-2xl rounded-2xl border shadow-2xl sm:max-h-[calc(100dvh_-_2rem)]' :
            'h-full sm:h-auto sm:max-h-[calc(100dvh_-_2rem)] sm:max-w-[720px] sm:rounded-2xl sm:border')}>
        {/* Header */}
        <div className={'flex shrink-0 justify-between gap-3 border-b border-slate-200 px-4 sm:px-6 dark:border-slate-800 ' +
          (savedId ? 'items-start py-4' : 'items-center pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:py-3')}>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="register-lot-title" className="text-lg font-extrabold text-slate-900 dark:text-white">
                Register Planter Sugarcane Lot
              </h3>
              {savedId && badge && <span role="status" className={`rounded-full px-2 py-0.5 text-xs font-semibold ${LOCATION_BADGE_STYLES[badge[1]]}`}>{badge[0]}</span>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close registration"
            className={savedId ? 'p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100' :
              'grid size-11 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline-emerald-600 dark:text-slate-300 dark:hover:bg-slate-800'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className={'flex min-h-0 flex-col ' + (savedId ? 'text-xs' : 'flex-1 text-sm')}>
          <div ref={registrationBody} className={'min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 ' +
            (savedId ? '' : 'flex-1 overflow-x-hidden [scroll-padding-block:0.5rem]')}>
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

           <section className={savedId ? REGISTRATION_STEP : 'space-y-2'}>
           {savedId ? <h4 className={STEP_TITLE}>1. Planter Information</h4> : <h4 className={REGISTRATION_HEADING}>Planter</h4>}
          {savedId && (lookupError ? (
            <p role="status" className="rounded-lg bg-amber-50 p-2 text-amber-900 dark:bg-amber-950 dark:text-amber-200">{lookupError} Review the details shown or enter the planter manually.</p>
          ) : !lookup ? (
            <p role="status" className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"><LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Checking the saved planter…</p>
          ) : (
            <div className="space-y-1 rounded-lg bg-emerald-50 p-2.5 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
              <p>Saved planter loaded. Please confirm or update the planter details.</p>
            </div>
          ))}
           <div className={savedId ? 'grid grid-cols-1 gap-3.5 sm:grid-cols-2' : undefined}>
             <div className="min-w-0">
              <label htmlFor="register-planter" className={LABEL_CLASS}>{savedId ? 'Planter Full Name *' : 'Planter name *'}</label>
              {savedId ? <input
                id="register-planter"
                type="text"
                required
                value={planter}
                onChange={(e) => { dirty.current.add('planter'); setPlanter(e.target.value); }}
                placeholder="e.g. Roberto Villanueva"
                className={INPUT_CLASS}
              /> : <RegistrationPlanterCombobox value={planter} options={planterOptions}
                onChange={changeNewPlanter} onSelect={selectReturningPlanter} />}
            </div>

             {savedId && planterDetailsFields}
          </div>
          </section>

           <section className={savedId ? REGISTRATION_STEP : 'space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800'}>
           <div className={(savedId ? STEP_TITLE : '') +
             ' flex flex-wrap items-center justify-between gap-x-2 gap-y-1'}>
            <h4 className={savedId ? undefined : REGISTRATION_HEADING}>{savedId ? '2. Field Location & Lot ID' : 'Location'}</h4>
            {!savedId && !showLocationSummary && showHaciendaField && <button type="button" onClick={toggleManualLocation} aria-controls="register-location-fields"
              className={REGISTRATION_LINK}>
              {isManualLocation ? 'Use hacienda list' : 'Enter manually'}
            </button>}
          </div>
          {!savedId && <div role="status" aria-live="polite" aria-atomic="true">
            {locationMatch?.tier === 'border' && !showLocationSummary && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                This plot is near a hacienda boundary. Confirm the correct location.
              </p>
            )}
          </div>}
          {!showHaciendaField && (
            <div className="space-y-1">
              <div className="grid gap-2">
                {candidates.map((candidate) => (
                  <button
                    key={candidate.key} type="button"
                    aria-pressed={candidate.hacienda === hacienda && candidate.barangay === barangay && candidate.city === city}
                    onClick={() => {
                      geoRequest.current?.abort();
                      for (const field of REGISTRATION_LOCATION_FIELDS) dirty.current.add(field);
                      setSubmitError('');
                      applyLocation(candidate);
                    }}
                    className="min-h-11 w-full break-words rounded-lg border border-emerald-300 px-3 py-2 text-left font-semibold text-emerald-900 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 aria-pressed:bg-emerald-100 dark:border-emerald-800 dark:text-emerald-200 dark:hover:bg-emerald-950 dark:aria-pressed:bg-emerald-950"
                  >
                    <span className="block">Use {candidate.hacienda}</span>
                    {locationMatch.tier === 'border' && <span className="block text-sm font-normal">{candidate.barangay}, {candidate.city}</span>}
                  </button>
                ))}
              </div>
              <button type="button" className={REGISTRATION_LINK} onClick={() => {
                setShowHaciendaSearch(true);
                requestAnimationFrame(() => dialog.current?.querySelector('#register-hacienda')?.focus());
              }}>
                Pick another hacienda
              </button>
            </div>
          )}
          <div id="register-location-fields" className={savedId ? 'grid grid-cols-1 gap-3.5 sm:grid-cols-3' : 'grid gap-3 sm:grid-cols-2'}>
            {showHaciendaField && <div className={savedId ? undefined : 'min-w-0 sm:col-span-2'}>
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
                  className={(savedId ? INPUT_CLASS : REGISTRATION_CONTROL) + LOCKED_INPUT}
                />
              ) : (
                <HaciendaCombobox id="register-hacienda" value={hacienda} options={haciendaOptions}
                  onChange={handleHaciendaChange} className={REGISTRATION_CONTROL} />
              )}
            </div>}

             {showLocationSummary && (
               <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 self-end text-slate-700 sm:col-span-2 dark:text-slate-200">
                <span className="min-w-0 break-words">{barangay}, {city}</span>
                <button type="button" aria-label="Edit barangay and city" onClick={() => {
                  toggleManualLocation();
                  requestAnimationFrame(() => dialog.current?.querySelector('#register-barangay')?.focus());
                }} className={REGISTRATION_LINK}>
                  Edit
                </button>
              </div>
            )}
            {(!locationLocked || savedId) && <>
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
                 className={(savedId ? INPUT_CLASS : REGISTRATION_CONTROL) + LOCKED_INPUT}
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
                 className={(savedId ? INPUT_CLASS : REGISTRATION_CONTROL) + LOCKED_INPUT}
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
            </>}
          </div>

          {!savedId && showHaciendaField && !isManualLocation && !showLocationSummary && <p className="text-xs text-slate-600 dark:text-slate-300">
            Choose a hacienda to fill its barangay and city.
          </p>}

          {!savedId && (
            <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800">
              <dl className="flex flex-wrap gap-x-4 gap-y-2 break-words text-sm text-slate-700 dark:text-slate-200">
                <div><dt className="text-xs text-slate-600 dark:text-slate-300">Area</dt><dd>{areaHa ? areaHa + ' ha' : 'Incomplete'}</dd></div>
                <div className="min-w-0"><dt className="text-xs text-slate-600 dark:text-slate-300">Lot ID</dt><dd>{lotId || 'Incomplete'}</dd></div>
                <div><dt className="text-xs text-slate-600 dark:text-slate-300">Coordinates</dt><dd className="tabular-nums">
                  {validCoordinates
                    ? Math.abs(Number(latitude)).toFixed(5) + '° ' + (Number(latitude) < 0 ? 'S' : 'N') +
                      ', ' + Math.abs(Number(longitude)).toFixed(5) + '° ' + (Number(longitude) < 0 ? 'W' : 'E')
                    : 'Incomplete'}
                </dd></div>
              </dl>
              <div className="flex flex-wrap gap-x-3">
                <button type="button" className={REGISTRATION_LINK} aria-controls="register-plot-fields"
                  aria-expanded={showPlotFields || !validArea || !lotId.trim()} onClick={() => setShowPlotFields(!showPlotFields)}>
                  {showPlotFields && validArea && lotId.trim() ? 'Hide area and lot ID' : 'Edit area or lot ID'}
                </button>
                <button type="button" className={REGISTRATION_LINK} aria-controls="register-coordinate-fields"
                  aria-expanded={coordinateFieldsVisible} onClick={() => setShowCoordinates(!showCoordinates)}>
                  {showCoordinates && validCoordinates ? 'Hide coordinates' : 'Edit coordinates'}
                </button>
              </div>
            </div>
          )}
          {(savedId || showPlotFields || !validArea || !lotId.trim()) && (
          <div id="register-plot-fields" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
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
                onFocus={savedId ? undefined : () => setShowPlotFields(true)}
                onChange={(e) => setAreaHa(e.target.value)}
                placeholder="e.g. 14.5"
                className={(savedId ? INPUT_CLASS : REGISTRATION_CONTROL) + LOCKED_INPUT}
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
                onFocus={savedId ? undefined : () => setShowPlotFields(true)}
                onChange={(e) => { dirty.current.add('lotId'); setLotId(e.target.value); }}
                className={(savedId ? INPUT_CLASS : REGISTRATION_CONTROL) + LOCKED_INPUT + ' font-mono font-bold'}
              />
            </div>
          </div>)}

          {savedId && <div className="flex min-h-10 flex-wrap items-center gap-x-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            {savedId ? <Lock className="h-4 w-4 shrink-0" aria-hidden="true" /> : <MapPin className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />}
            <span className="font-semibold">Coordinates</span>
            <span className="min-w-0 flex-1 tabular-nums text-slate-600 dark:text-slate-300">
              {latitude && longitude ? `${Math.abs(Number(latitude)).toFixed(5)}° ${Number(latitude) < 0 ? 'S' : 'N'}, ${Math.abs(Number(longitude)).toFixed(5)}° ${Number(longitude) < 0 ? 'W' : 'E'}` : 'Coordinates incomplete'}
            </span>
          </div>}
          {!savedId && coordinateFieldsVisible && (
            <div id="register-coordinate-fields" className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-800/50">
              <label><span className={LABEL_CLASS}>Latitude</span><input type="number" step="any" min="-90" max="90" required value={latitude} onFocus={() => setShowCoordinates(true)} onChange={(event) => handleCoordChange(event.target.value, longitude)} className={REGISTRATION_CONTROL} /></label>
              <label><span className={LABEL_CLASS}>Longitude</span><input type="number" step="any" min="-180" max="180" required value={longitude} onFocus={() => setShowCoordinates(true)} onChange={(event) => handleCoordChange(latitude, event.target.value)} className={REGISTRATION_CONTROL} /></label>
            </div>
          )}
          </section>

           {!savedId && (
             <section className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
               <div className="flex flex-wrap items-center justify-between gap-x-2">
                 <h4 className={REGISTRATION_HEADING}>Planter details</h4>
                 {selectedPlanter && !detailsNeedAttention && (
                   <button type="button" className={REGISTRATION_LINK} aria-controls="register-planter-details"
                     aria-expanded={detailsVisible} onClick={() => setShowDetails(!showDetails)}>
                     {detailsVisible ? 'Hide details' : 'Edit details'}
                   </button>
                 )}
               </div>
               {!detailsVisible && (
                 <dl className="grid grid-cols-2 gap-x-3 gap-y-2 break-words text-sm text-slate-700 sm:grid-cols-4 dark:text-slate-200">
                   <div className="min-w-0"><dt className="text-xs text-slate-600 dark:text-slate-300">Contact</dt><dd>{contactNumber.trim() || 'Not provided'}</dd></div>
                   <div className="min-w-0"><dt className="text-xs text-slate-600 dark:text-slate-300">Association</dt><dd>{association}</dd></div>
                   <div className="min-w-0"><dt className="text-xs text-slate-600 dark:text-slate-300">Mill</dt><dd>{millingDestination}</dd></div>
                   <div className="min-w-0"><dt className="text-xs text-slate-600 dark:text-slate-300">Source hacienda</dt><dd>{selectedPlanter?.hacienda || 'Unavailable'}</dd></div>
                 </dl>
               )}
               {detailsVisible && selectedPlanter?.hacienda && (
                 <p className="break-words text-xs text-slate-600 dark:text-slate-300">Details from {selectedPlanter.hacienda}</p>
               )}
               <div id="register-planter-details" hidden={!detailsVisible}
                 className={detailsVisible ? 'grid grid-cols-1 gap-3 sm:grid-cols-2' : 'hidden'}>{planterDetailsFields}</div>
             </section>
           )}

          </div>

          <footer className={'shrink-0 space-y-2 border-t border-slate-200 px-4 sm:px-6 dark:border-slate-800 ' +
            (savedId ? 'py-3' : 'pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:py-3')}>
            {submitError && <p role="alert" className="rounded-lg bg-rose-50 p-3 font-medium text-rose-800 dark:bg-rose-950 dark:text-rose-200">{submitError}</p>}
            {!savedId && <p id="register-disabled-reason" aria-live="polite" aria-atomic="true"
              className="text-xs text-slate-600 dark:text-slate-300">{disabledReason}</p>}
            <div className={savedId ? 'flex items-center justify-end gap-2.5' : 'grid gap-2 sm:flex sm:items-center sm:justify-end'}>
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className={(savedId ? 'min-h-10' : 'min-h-11 focus-visible:outline-emerald-600') + ' rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || Boolean(savedId && !lookup && !lookupError) || Boolean(disabledReason)}
                aria-describedby={disabledReason ? 'register-disabled-reason' : undefined}
                className={(savedId ? 'min-h-10' : 'min-h-11 focus-visible:outline-emerald-600') + ' rounded-lg bg-emerald-700 px-5 py-2 font-bold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50'}
              >
                {isSubmitting ? 'Saving…' : savedId ? 'Save lot details' : 'Register lot'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}

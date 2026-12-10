import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Check, ChevronDown, X, MapPin, Lock, LoaderCircle } from 'lucide-react';
import HarvestDatePicker from './HarvestDatePicker.jsx';
import HaciendaCombobox from './HaciendaCombobox.jsx';
import {
  getParcelInteriorPoint,
  harvestPickerFromLot,
  harvestPayloadFromPicker,
  sanitizeContactNumber,
  PLANTER_ASSOCIATIONS as ASSOCIATION_NAMES,
} from '../utils/caneCalculations';
import { fetchSavedLotRegistration, getAllKnownLotIds } from '../services/lotService';
import { findSavedLotMatches } from '../utils/savedLotMatches.js';
import { PHONE_MEDIA_QUERY, matchesMediaQuery } from '../utils/viewport.js';
import { buildHaciendaDirectory, haciendaKey, matchParcelLocation } from '../utils/parcelLocation.js';
import {
  DEFAULT_MILLING_DESTINATION, MILLING_DESTINATIONS, MILLING_DESTINATION_MAX_LENGTH, normalizeMillingDestination,
} from '../utils/millingDestination.js';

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
  const feedback = similar ? 'Similar name found. Choose it or keep your name.' :
    query && !results.length ? 'No match. You can register with this name.' : '';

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
        aria-describedby={feedback ? 'register-planter-feedback' : undefined}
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
        placeholder="Search existing planter or enter a new full name..." className={REGISTRATION_CONTROL}
      />
      <p
        id="register-planter-feedback"
        aria-live="polite"
        className={
          feedback
            ? 'mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium ' +
              (similar
                ? 'text-amber-700 dark:text-amber-300'
                : 'text-emerald-700 dark:text-emerald-400')
            : 'sr-only'
        }
      >
        {feedback && !similar && <Check className="size-3.5 shrink-0" aria-hidden="true" />}
        <span>{feedback}</span>
      </p>
      {expanded && (
        <ul ref={list} id="register-planter-results" role="listbox" aria-label="Saved planters"
          style={{ maxHeight: position.maxHeight }}
          className={'absolute inset-x-0 z-20 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900 ' +
            (position.opensAbove ? 'bottom-full mb-1.5' : 'top-full mt-1.5')}>
          {results.map(({ key, lot }, index) => (
            <li key={key} id={'register-planter-option-' + index} role="option" aria-selected={active === index}
              onPointerDown={(event) => { if (event.button === 0) event.preventDefault(); }}
              onClick={() => select(results[index])}
              className="flex min-h-11 cursor-pointer flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 break-words px-3.5 py-2.5 text-slate-900 hover:bg-slate-100 aria-selected:bg-emerald-50 dark:text-slate-100 dark:hover:bg-slate-800 dark:aria-selected:bg-emerald-950/80">
              <span className="min-w-0 max-w-full font-semibold">{registrationSuggestionName(lot.planter)}</span>
              <span className="min-w-0 max-w-full text-xs text-slate-500 dark:text-slate-400">{lot.hacienda || 'Hacienda unavailable'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function cleanRegistrationPhoneInput(value) {
  const cleaned = String(value ?? '')
    .trim()
    .replace(/^['‘’"“”`]+|['‘’"“”`]+$/g, '')
    .trim();
  if (!cleaned || /^(n\/?a|none|not provided|-+)$/i.test(cleaned)) return '';
  return cleaned;
}

function registrationPhoneDigits(value) {
  const cleaned = cleanRegistrationPhoneInput(value);
  if (!cleaned) return '';
  // If multiple numbers were pasted separated by / or , or ;, take the first number
  const primarySegment = cleaned.split(/[\/,;]+/)[0] || cleaned;
  const digits = primarySegment.replace(/\D/g, '');
  if (/^639\d{9}$/.test(digits)) return '0' + digits.slice(2);
  if (/^9\d{9}$/.test(digits)) return '0' + digits;
  return digits;
}

function validRegistrationPhone(value) {
  const cleaned = cleanRegistrationPhoneInput(value);
  if (!cleaned) return true;
  const digits = registrationPhoneDigits(cleaned);
  return digits.length >= 7 && digits.length <= 15 && /^[+\d\s()./,;'-]+$/.test(cleaned);
}

function RegistrationContactInput({ value, onChange }) {
  const [editing, setEditing] = useState(false);
  const cleaned = cleanRegistrationPhoneInput(value);
  const digits = registrationPhoneDigits(cleaned);
  const isValid = validRegistrationPhone(value);
  const isMobile = /^09\d{9}$/.test(digits);
  const warning = isValid
    ? /^09/.test(digits) && !isMobile
      ? 'Philippine mobile numbers beginning with 09 have 11 digits.'
      : ''
    : 'Use a valid phone number (e.g. 0917 555 0123) or leave blank.';
  const display =
    !editing && isValid && isMobile
      ? digits.slice(0, 4) + ' ' + digits.slice(4, 7) + ' ' + digits.slice(7)
      : editing
      ? value
      : cleaned;

  const handleInputChange = (event) => {
    // Strip leading Excel apostrophes immediately so pasted numbers like '09486872536 validate cleanly
    const nextVal = event.target.value.replace(/^['‘’`]+/, '');
    onChange({ target: { value: nextVal } });
  };

  return (
    <div>
      <div className="relative">
        <input
          id="register-contact"
          type="tel"
          autoComplete="tel"
          value={display}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          onChange={handleInputChange}
          placeholder="e.g. 0917 555 0123"
          aria-invalid={!isValid || undefined}
          aria-describedby={warning ? 'register-contact-hint' : undefined}
          className={REGISTRATION_CONTROL + (value ? ' pr-9' : '')}
        />
        {value && (
          <button
            type="button"
            aria-label="Clear contact number"
            title="Clear contact number"
            onClick={() => onChange({ target: { value: '' } })}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 grid size-7 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-200"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      {warning && (
        <p
          id="register-contact-hint"
          className={
            'mt-1 text-xs font-medium ' +
            (isValid ? 'text-amber-700 dark:text-amber-300' : 'text-rose-700 dark:text-rose-300')
          }
        >
          {warning}
        </p>
      )}
    </div>
  );
}

const REGISTRATION_LOCATION_FIELDS = ['hacienda', 'barangay', 'city'];
const REGISTRATION_CONTROL = INPUT_CLASS + ' min-h-11 text-base lg:text-sm';
const REGISTRATION_HEADING = 'text-sm font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200';
const REGISTRATION_FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 dark:focus-visible:outline-emerald-300';
const REGISTRATION_ACTION = 'inline-flex min-h-11 lg:min-h-9 max-w-full items-center rounded-lg px-2.5 py-1 text-left text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/80 transition-colors ' + REGISTRATION_FOCUS;
const REGISTRATION_DIVIDER = 'space-y-3 rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900/80';

function RegistrationChoice({ id, label, value, options, onChange, maxLength }) {
  const [manual, setManual] = useState(false);
  const field = useRef(null);
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="font-bold text-slate-700 dark:text-slate-200 truncate">
          {label} *
        </label>
        <button
          type="button"
          aria-controls={id}
          onClick={() => {
            const nextManual = !manual;
            setManual(nextManual);
            if (!nextManual && !options.some((opt) => opt.value === value)) {
              onChange(options[0]?.value || 'APSSI');
            }
            requestAnimationFrame(() => field.current?.focus());
          }}
          className="inline-flex min-h-11 lg:min-h-0 items-center text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300"
        >
          {manual ? 'Use preset list' : 'Enter custom'}
        </button>
      </div>
      {manual ? (
        <input
          ref={field}
          id={id}
          type="text"
          required
          maxLength={maxLength}
          pattern={'.*\\S.*'}
          placeholder="Enter association name..."
          title="Enter an association name"
          value={value}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => onChange(event.target.value)}
          className={REGISTRATION_CONTROL}
        />
      ) : (
        <div className="relative">
          <select
            ref={field}
            id={id}
            required
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className={REGISTRATION_CONTROL + ' appearance-none pr-8 font-semibold'}
          >
            {!options.some((option) => option.value === value) && (
              <option value={value}>{value || 'Choose an option'}</option>
            )}
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400"
          />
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
  const [millingDestination, setMillingDestination] = useState(DEFAULT_MILLING_DESTINATION);
  const [manualMillName, setManualMillName] = useState(null);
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
  const [locationLookupError, setLocationLookupError] = useState(false);
  const [locationRetry, setLocationRetry] = useState(0);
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
  const hasCompleteLocation = Boolean(hacienda.trim() && barangay.trim() && city.trim());
  const locationLocked = Boolean(savedId);
  const showLocationSummary = !savedId && !isManualLocation && !showHaciendaSearch && hasCompleteLocation && hasAutoLocation;
  const candidates = locationMatch?.candidates ?? [];
  const showHaciendaField = savedId || isManualLocation || showHaciendaSearch || (!showLocationSummary && candidates.length === 0);
  const validCoordinates = Boolean(latitude && longitude) && Number.isFinite(Number(latitude))
    && Number.isFinite(Number(longitude)) && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180;
  const validArea = Number.isFinite(Number(areaHa)) && Number(areaHa) >= 0.1;
  const contactDigits = registrationPhoneDigits(contactNumber);
  const contactIsMobile = /^09\d{9}$/.test(contactDigits);
  const normalizedMill = normalizeMillingDestination(manualMillName ?? millingDestination);
  const millError = normalizedMill === ''
    ? 'Enter a milling destination.'
    : normalizedMill === null ? `Use ${MILLING_DESTINATION_MAX_LENGTH} characters or fewer for the milling destination.` : '';
  const invalidDetails = !validRegistrationPhone(contactNumber) || !association.trim();
  const detailsNeedAttention = invalidDetails || (/^09/.test(contactDigits) && !contactIsMobile);
  const detailsVisible = !selectedPlanter || showDetails || detailsNeedAttention;
  const coordinateFieldsVisible = showCoordinates || !validCoordinates;
  const disabledReason = savedId || isSubmitting ? '' :
    !planter.trim() ? 'Enter a planter name to continue.' :
    !hacienda.trim() ? 'Select or enter a hacienda name.' :
    !barangay.trim() || !city.trim() ? 'Enter ' + [!barangay.trim() && 'the barangay', !city.trim() && 'the city or municipality'].filter(Boolean).join(' and ') + '.' :
    !validCoordinates ? 'Enter valid coordinates to continue.' :
    !validArea ? 'Enter an area of at least 0.1 ha.' :
    !lotId.trim() ? 'Enter a lot ID to continue.' :
    !validRegistrationPhone(contactNumber) ? 'Enter a valid contact number or leave it blank.' :
    !association.trim() ? 'Enter or select an association.' :
    millError;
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
    setLocationLookupError(false);
    setShowCoordinates(initialLatitude == null && !interior);
    setShowPlotFields(false);
    setShowHaciendaSearch(false);
  }

  function fillPlanter(source) {
    if (!dirty.current.has('planter')) setPlanter(source?.planter ?? '');
    if (!dirty.current.has('contact')) setContactNumber(source?.contactNumber === 'Not provided' ? '' : source?.contactNumber ?? '');
    if (!dirty.current.has('association')) setAssociation(source?.association || 'APSSI');
    if (!dirty.current.has('millingDestination')) {
      setMillingDestination(source?.millingDestination || DEFAULT_MILLING_DESTINATION);
      setManualMillName(null);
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
    const mill = normalizeMillingDestination(lot.millingDestination);
    const destination = mill === '' ? DEFAULT_MILLING_DESTINATION : mill;
    if (MILLING_DESTINATIONS.includes(destination)) {
      setMillingDestination(destination);
      setManualMillName(null);
    } else {
      setManualMillName(destination ?? lot.millingDestination);
    }
  }

  useEffect(() => {
    const viewport = window.visualViewport;
    const overlay = registrationOverlay.current;
    if (!isOpen || savedId || !viewport || !overlay) return;
    let frame;
    let previousHeight = viewport.height;
    function fitPhoneSheet() {
      cancelAnimationFrame(frame);
      if (!(matchesMediaQuery(PHONE_MEDIA_QUERY) || matchesMediaQuery('(pointer: coarse)')) || viewport.scale !== 1) {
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
      if (!dirty.current.has('millingDestination')) {
        setMillingDestination(DEFAULT_MILLING_DESTINATION);
        setManualMillName(null);
      }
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
    setLocationLookupError(false);
  }

  useEffect(() => {
    if (!isOpen || savedId || isManualLocation || REGISTRATION_LOCATION_FIELDS.some((field) => dirty.current.has(field))) return;
    const point = [Number(latitude), Number(longitude)];
    if (!latitude || !longitude || !point.every(Number.isFinite) ||
      Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180) return;
    setLocationLookupError(false);
    if (!hasLotGeometry || (boundary && !interior)) {
      setLocationMatch({ tier: 'unverified' });
      return;
    }

    const sample = interior ?? point;
    const match = matchParcelLocation(existingLots, boundary, sample);
    setLocationMatch(match);
    if (match.candidates.length === 1 && match.tier !== 'border') {
      applyLocation(match.candidates[0]);
      return;
    }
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
        setLocationLookupError(!response.ok);
        setLocationMatch({ tier: city || barangay ? 'geocoded' : 'unverified' });
      } catch {
        if (!request.signal.aborted) {
          setLocationLookupError(true);
          setLocationMatch({ tier: 'unverified' });
        }
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [isOpen, savedId, isManualLocation, latitude, longitude, boundary, interior, existingLots, hasLotGeometry, locationRetry]);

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

  function focusRegistrationField(id, fallbackId) {
    requestAnimationFrame(() => {
      const target = dialog.current?.querySelector('#' + id)
        ?? (fallbackId && dialog.current?.querySelector('#' + fallbackId));
      target?.focus();
    });
  }

  function handleRegistrationKeyDown(event) {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!isSubmitting && !newLotSaving.current) onClose();
    }
    if (event.key !== 'Tab') return;

    const tabbable = [...event.currentTarget.querySelectorAll('button, input, select, a[href], [tabindex]')]
      .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled')
        && (element.type !== 'radio' || element.checked) && element.getClientRects().length > 0);
    const target = event.shiftKey ? tabbable.at(-1) : tabbable[0];
    const edge = event.shiftKey ? tabbable[0] : tabbable.at(-1);
    if (target && (document.activeElement === edge || document.activeElement === event.currentTarget)) {
      event.preventDefault();
      target.focus();
    }
  }

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || (!savedId && newLotSaving.current)) return;

    if (!planter.trim()) {
      setSubmitError('Enter a planter name to register this lot.');
      focusRegistrationField('register-planter');
      return;
    }
    if (!savedId && millError) {
      setSubmitError(millError);
      focusRegistrationField('register-milling-destination');
      return;
    }
    if (!savedId && !validRegistrationPhone(contactNumber)) {
      setSubmitError('Enter a valid phone number or clear the contact field.');
      setShowDetails(true);
      focusRegistrationField('register-contact');
      return;
    }
    if (!savedId && !association.trim()) {
      setSubmitError('Select or enter a planter association.');
      setShowDetails(true);
      focusRegistrationField('register-association');
      return;
    }
    if (!savedId && ![hacienda, barangay, city].every((value) => value.trim())) {
      setSubmitError('Complete the hacienda, barangay, and city/municipality fields.');
      setShowHaciendaSearch(true);
      focusRegistrationField(!hacienda.trim() ? 'register-hacienda' : !barangay.trim() ? 'register-barangay' : 'register-city');
      return;
    }

    if (!savedId) newLotSaving.current = true;

    setIsSubmitting(true);
    setSubmitError('');
    try {
      const cleanedContact = registrationPhoneDigits(contactNumber) || cleanRegistrationPhoneInput(contactNumber) || 'Not provided';
      const planterDetails = {
        planter: planter.trim(),
        contactNumber: savedId ? (cleanRegistrationPhoneInput(contactNumber) || 'Not provided') : cleanedContact,
        association: association.trim() || 'APSSI',
        millingDestination: savedId ? millingDestination : normalizedMill,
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
      const numLat = Number(latitude);
      const numLng = Number(longitude);
      if (!latitude || !longitude || !Number.isFinite(numLat) || !Number.isFinite(numLng) || Math.abs(numLat) > 90 || Math.abs(numLng) > 180) {
        setSubmitError('Enter a valid latitude and longitude in Location.');
        setShowCoordinates(true);
        focusRegistrationField('register-latitude');
        return;
      }
      const numArea = Number(areaHa);
      if (!Number.isFinite(numArea) || numArea < 0.1) {
        setSubmitError('Enter a field area of at least 0.1 hectares.');
        setShowPlotFields(true);
        focusRegistrationField('register-area');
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

      let resolvedLotId = lotId.trim().toUpperCase() || generateNextLotId(city, existingLots);
      if (existingLots.some((lot) => lot.id.toUpperCase() === resolvedLotId)) {
        if (!dirty.current.has('lotId')) {
          resolvedLotId = generateNextLotId(city, existingLots);
          setLotId(resolvedLotId);
        } else {
          setSubmitError(`Lot ID "${resolvedLotId}" already exists. Edit the Lot ID or use the next available ID.`);
          setShowPlotFields(true);
          focusRegistrationField('register-id');
          return;
        }
      }

      const newLot = {
        ...planterDetails,
        id: resolvedLotId,
        hacienda: hacienda.trim(),
        barangay: barangay.trim(),
        city: city.trim(),
        sector: `${city.trim()} - ${barangay.trim()}`,
        areaHa: numArea,
        expectedTcHa: 75,
        latitude: numLat,
        longitude: numLng,
        coordinates: coords,
      };

      const res = await onAddLot(newLot);
      if (res?.code === '23505') {
        setSubmitError(res?.error || 'The registration could not be saved. Please try again.');
        return;
      }
      onClose();
    } catch (err) {
      setSubmitError(err?.message || 'The registration could not be saved. Please try again.');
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
    </>
  );
  const millingField = savedId ? (
    <div>
      <label htmlFor="register-milling-destination" className={LABEL_CLASS}>Milling Destination *</label>
      <select id="register-milling-destination" required value={millingDestination}
        onChange={(e) => { dirty.current.add('millingDestination'); setMillingDestination(e.target.value); }}
        className={`${INPUT_CLASS} font-semibold`}>
        {!MILLING_DESTINATIONS.includes(millingDestination) && (
          <option value={millingDestination}>{millingDestination}</option>
        )}
        {MILLING_DESTINATIONS.map((destination) => <option key={destination} value={destination}>{destination}</option>)}
      </select>
    </div>
  ) : (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-2">
        {manualMillName !== null ? (
          <label htmlFor="register-milling-destination" className="font-bold text-slate-700 dark:text-slate-200">
            Milling destination *
          </label>
        ) : (
          <span id="register-mill-label" className="font-bold text-slate-700 dark:text-slate-200">
            Milling destination *
          </span>
        )}
        <button
          type="button"
          aria-controls="register-milling-destination"
          className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300"
          onClick={() => {
            setManualMillName(manualMillName === null ? '' : null);
            focusRegistrationField('register-milling-destination');
          }}
        >
          {manualMillName === null ? 'Not listed? Enter manually' : 'Back to preset list'}
        </button>
      </div>

      {manualMillName !== null ? (
        <>
          <input
            id="register-milling-destination"
            type="text"
            required
            autoComplete="off"
            value={manualMillName}
            placeholder="Enter sugar mill name (e.g. Lopez Sugar Corp)..."
            className={REGISTRATION_CONTROL}
            aria-invalid={Boolean(millError)}
            aria-describedby={millError ? 'register-mill-error' : undefined}
            onChange={(event) => {
              dirty.current.add('millingDestination');
              setManualMillName(event.target.value);
            }}
          />
          {millError && <p id="register-mill-error" className="mt-1 text-xs font-medium text-rose-700 dark:text-rose-300">{millError}</p>}
        </>
      ) : (
        <fieldset role="radiogroup" aria-labelledby="register-mill-label" aria-required="true" className="min-w-0">
          <div className="grid w-full grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-700 dark:bg-slate-800/80">
            {MILLING_DESTINATIONS.map((destination) => (
              <label key={destination} className="relative cursor-pointer">
                <input
                  id={millingDestination === destination ? 'register-milling-destination' : undefined}
                  type="radio"
                  name="registration-mill"
                  value={destination}
                  checked={millingDestination === destination}
                  onChange={() => {
                    dirty.current.add('millingDestination');
                    setMillingDestination(destination);
                  }}
                  className="peer sr-only"
                />
                <span className="flex min-h-11 lg:min-h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-center text-xs font-bold text-slate-600 transition-all hover:text-slate-900 peer-checked:bg-emerald-700 peer-checked:!text-white peer-checked:shadow-xs peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-emerald-700 dark:text-slate-300 dark:hover:text-white dark:peer-checked:bg-emerald-700 dark:peer-checked:!text-white sm:px-3 sm:text-sm">
                  <Check aria-hidden="true" className={'size-3.5 shrink-0 ' + (millingDestination === destination ? '' : 'hidden')} />
                  <span>{destination}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );

  return (
    <div ref={registrationOverlay} className={'fixed inset-0 z-[1250] flex justify-center bg-slate-950/60 ' +
      (savedId ? 'items-center p-2 backdrop-blur-xs sm:p-4' :
        'items-end phone:bottom-auto phone:top-[var(--registration-top,0px)] phone:h-[var(--registration-height,100dvh)] tablet:items-center tablet:p-4')}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="register-lot-title"
        tabIndex={savedId ? undefined : -1} onKeyDown={savedId ? undefined : handleRegistrationKeyDown}
        className={'relative flex w-full flex-col overflow-hidden border-slate-200 dark:border-slate-800 ' +
          (savedId ? 'max-h-[calc(100dvh_-_1rem)] max-w-2xl rounded-2xl border bg-white dark:bg-slate-900 shadow-2xl sm:max-h-[calc(100dvh_-_2rem)]' :
            'h-full bg-slate-50 dark:bg-slate-900 tablet:h-auto tablet:max-h-[calc(100dvh_-_2rem)] tablet:max-w-[720px] tablet:rounded-2xl tablet:border')}>
        {/* Header */}
        <div className={'flex shrink-0 justify-between gap-3 border-b border-slate-200 px-4 sm:px-6 dark:border-slate-800 ' +
          (savedId ? 'items-start py-4' : 'items-center pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] [@media(max-height:520px)]:py-1.5 tablet:py-3')}>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="register-lot-title" className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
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
            className={savedId ? 'p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800' :
              'grid size-11 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 ' + REGISTRATION_FOCUS}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} aria-busy={!savedId && isSubmitting || undefined}
          className={'flex min-h-0 flex-col ' + (savedId ? 'text-xs' : 'flex-1 text-sm')}>
          <div
            ref={registrationBody}
            onFocusCapture={(e) => {
              if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
                requestAnimationFrame(() => e.target.scrollIntoView({ block: 'nearest' }));
              }
            }}
            className={'min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 ' +
              (savedId ? '' : 'flex-1 overflow-x-hidden [scroll-padding-block:1rem]')}>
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

           <section className={savedId ? REGISTRATION_STEP : REGISTRATION_DIVIDER}>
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

              {savedId && <>{planterDetailsFields}{millingField}</>}
          </div>
          {!savedId && (
            <>
              {selectedPlanter?.hacienda && (
                <p className="break-words text-sm text-slate-600 dark:text-slate-300">Details from {selectedPlanter.hacienda}</p>
              )}
              {!detailsVisible && (
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <dl className="grid min-w-0 flex-1 grid-cols-2 gap-3 break-words text-sm text-slate-800 dark:text-slate-200">
                    <div className="min-w-0"><dt className="text-xs text-slate-600 dark:text-slate-300">Contact</dt><dd>{contactNumber.trim() || 'Not provided'}</dd></div>
                    <div className="min-w-0"><dt className="text-xs text-slate-600 dark:text-slate-300">Association</dt><dd>{association}</dd></div>
                  </dl>
                  <button id="register-edit-details" type="button" className={REGISTRATION_ACTION} aria-controls="register-planter-details" aria-expanded="false"
                    onClick={() => { setShowDetails(true); focusRegistrationField('register-contact'); }}>
                    Edit details
                  </button>
                </div>
              )}
              <div id="register-planter-details" hidden={!detailsVisible}
                className={detailsVisible ? 'grid grid-cols-1 gap-3 sm:grid-cols-2' : 'hidden'}>{planterDetailsFields}</div>
              {detailsVisible && selectedPlanter && !detailsNeedAttention && (
                <button type="button" className={REGISTRATION_ACTION} aria-controls="register-planter-details" aria-expanded="true"
                  onClick={() => { setShowDetails(false); focusRegistrationField('register-edit-details'); }}>
                  Hide details
                </button>
              )}
            </>
          )}
          </section>

           <section className={savedId ? REGISTRATION_STEP : REGISTRATION_DIVIDER}>
           <div className={(savedId ? STEP_TITLE : '') +
             ' flex flex-wrap items-center justify-between gap-x-2 gap-y-1'}>
            <h4 id={savedId ? undefined : 'register-location-heading'} tabIndex={savedId ? undefined : -1}
              className={savedId ? undefined : REGISTRATION_HEADING}>{savedId ? '2. Field Location & Lot ID' : 'Location'}</h4>
          </div>
          {!savedId && <div role="status" aria-live="polite" aria-atomic="true" className="empty:sr-only">
            {locationMatch?.tier === 'external' && (
              <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                <LoaderCircle className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Looking up barangay and city…
              </p>
            )}
            {locationLookupError && (
              <p className="text-sm font-medium text-amber-900 dark:text-amber-200">Location lookup failed. Search the hacienda list or enter the location manually.</p>
            )}
            {locationMatch?.tier === 'geocoded' && !locationLookupError && !showLocationSummary && (
              <p className="text-sm text-slate-600 dark:text-slate-300">Address estimate available. Enter the hacienda to confirm the location.</p>
            )}
            {locationMatch?.tier === 'unverified' && !locationLookupError && !isManualLocation && (
              <p className="text-sm text-slate-600 dark:text-slate-300">No hacienda suggestion. Search the list or enter the location manually.</p>
            )}
            {locationMatch?.tier === 'border' && !showLocationSummary && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                This plot is near a hacienda boundary. Confirm the correct location.
              </p>
            )}
          </div>}
          {!savedId && locationLookupError && (
            <button type="button" className={REGISTRATION_ACTION} onClick={() => {
              focusRegistrationField('register-location-heading');
              setLocationRetry((attempt) => attempt + 1);
            }}>Retry location lookup</button>
          )}
          {showLocationSummary && (
            <div className="flex flex-wrap items-center justify-between gap-x-2 rounded-lg bg-emerald-50 px-3 py-1 dark:bg-emerald-950">
              <div className="flex min-w-0 flex-1 items-start gap-2 py-2">
                <Check className="mt-0.5 size-5 shrink-0 text-emerald-800 dark:text-emerald-300" aria-hidden="true" />
                <div className="min-w-0 break-words">
                  <p id="register-hacienda-confirmed" className="font-semibold text-emerald-900 dark:text-emerald-100">Hacienda: {hacienda}</p>
                  <p className="text-sm text-emerald-800 dark:text-emerald-200">{barangay}, {city}</p>
                </div>
              </div>
              {!showHaciendaSearch && (
                <button id="register-change-hacienda" type="button" className={REGISTRATION_ACTION}
                  aria-label="Change hacienda" aria-describedby="register-hacienda-confirmed" aria-controls="register-location-fields" onClick={() => {
                    setShowHaciendaSearch(true);
                    focusRegistrationField('register-hacienda');
                  }}>Change</button>
              )}
            </div>
          )}
          {!showLocationSummary && !showHaciendaField && (
            <div className="grid gap-2">
              <p className="font-semibold text-slate-700 dark:text-slate-200">{candidates.length === 1 ? 'Suggested hacienda' : 'Suggested haciendas'}</p>
              <div className="grid gap-2">
                {candidates.map((candidate) => (
                  <button
                    key={candidate.key} type="button"
                    onClick={() => {
                      geoRequest.current?.abort();
                      for (const field of REGISTRATION_LOCATION_FIELDS) dirty.current.add(field);
                      setSubmitError('');
                      applyLocation(candidate);
                      if (candidate.hacienda && candidate.barangay && candidate.city) focusRegistrationField('register-change-hacienda');
                    }}
                    className={'min-h-11 w-full break-words rounded-lg border border-slate-300 px-3 py-2 text-left font-semibold text-slate-800 hover:bg-emerald-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-emerald-950 ' + REGISTRATION_FOCUS}
                  >
                    <span className="block">Use {candidate.hacienda}</span>
                    {locationMatch.tier === 'border' && <span className="block text-sm font-normal">{candidate.barangay}, {candidate.city}</span>}
                  </button>
                ))}
              </div>
              <button type="button" className={REGISTRATION_ACTION + ' justify-self-start'} onClick={() => {
                setShowHaciendaSearch(true);
                focusRegistrationField('register-hacienda');
              }}>
                Pick another hacienda
              </button>
            </div>
          )}
          <div id="register-location-fields" hidden={!showHaciendaField && !savedId}
            className={savedId ? 'grid grid-cols-1 gap-3.5 sm:grid-cols-3' : showHaciendaField ? 'grid gap-3 sm:grid-cols-2' : 'hidden'}>
            {showHaciendaField && <div className={savedId ? undefined : 'min-w-0 sm:col-span-2'}>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label htmlFor="register-hacienda" className="font-bold text-slate-700 dark:text-slate-200">Hacienda *</label>
                {!savedId && (
                  <button type="button" onClick={() => {
                    toggleManualLocation();
                    focusRegistrationField(isManualLocation || !hacienda.trim() ? 'register-hacienda' : 'register-barangay', 'register-change-hacienda');
                  }} aria-controls="register-location-fields" className="inline-flex min-h-11 lg:min-h-0 items-center text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline dark:text-emerald-400 dark:hover:text-emerald-300">
                    {isManualLocation ? 'Search hacienda directory' : 'Enter custom hacienda'}
                  </button>
                )}
              </div>
              {savedId || isManualLocation ? (
                <input
                  id="register-hacienda"
                  required={!savedId}
                  readOnly={Boolean(savedId)}
                  autoComplete="off"
                  value={hacienda}
                  onChange={(event) => handleHaciendaChange(event.target.value)}
                  placeholder="Enter hacienda name (e.g. Hda. Guinsang-an)"
                  className={(savedId ? INPUT_CLASS : REGISTRATION_CONTROL) + LOCKED_INPUT}
                />
              ) : (
                <HaciendaCombobox id="register-hacienda" value={hacienda} options={haciendaOptions}
                  aria-describedby="register-hacienda-hint" onChange={handleHaciendaChange} onSelect={(choice) => {
                    if (!choice.barangay || !choice.city) return;
                    setShowHaciendaSearch(false);
                    focusRegistrationField('register-change-hacienda');
                  }} className={REGISTRATION_CONTROL} />
              )}
              {!savedId && !isManualLocation && (
                <p id="register-hacienda-hint" className="mt-1 text-xs text-slate-500 dark:text-slate-400">Pick a hacienda to auto-fill barangay and city, or edit them directly below.</p>
              )}
            </div>}
            {(showHaciendaField || !locationLocked || savedId) && <>
            <div>
              <label htmlFor="register-barangay" className={LABEL_CLASS}>Barangay (Brgy.) *</label>
              <input
                id="register-barangay"
                type="text"
                required={!savedId}
                readOnly={Boolean(savedId)}
                list={savedId ? undefined : 'caneready-brgy-list'}
                value={barangay}
                onChange={(e) => { stopLocationLookup(); dirty.current.add('barangay'); setBarangay(e.target.value); }}
                placeholder="e.g. Brgy. Hawaiian"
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
                required={!savedId}
                readOnly={Boolean(savedId)}
                list={savedId ? undefined : 'caneready-city-list'}
                value={city}
                onChange={(e) => handleCityChange(e.target.value)}
                placeholder="e.g. Silay City"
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

          {!savedId && (
            <div className="grid gap-x-4 gap-y-1 rounded-lg bg-slate-100 px-3 py-2 sm:grid-cols-2 dark:bg-slate-800">
              <div className="min-w-0">
              <dl className="grid grid-cols-2 gap-2 break-words text-sm font-medium text-slate-800 dark:text-slate-200">
                <div><dt className="text-xs text-slate-600 dark:text-slate-300">Area</dt><dd>{areaHa ? areaHa + ' ha' : 'Incomplete'}</dd></div>
                <div className="min-w-0"><dt className="text-xs text-slate-600 dark:text-slate-300">Lot ID</dt><dd>{lotId || 'Incomplete'}</dd></div>
              </dl>
              {(validArea && lotId.trim()) && (
                <button type="button" className={REGISTRATION_ACTION} aria-controls={showPlotFields ? 'register-plot-fields' : undefined}
                  aria-expanded={showPlotFields} onClick={() => {
                    setShowPlotFields(!showPlotFields);
                    if (!showPlotFields) focusRegistrationField('register-area');
                  }}>
                  {showPlotFields ? 'Hide area and lot ID' : 'Edit area and lot ID'}
                </button>
              )}
              </div>
              <div className="min-w-0">
              <dl className="text-sm font-medium text-slate-800 dark:text-slate-200">
                <div><dt className="text-xs text-slate-600 dark:text-slate-300">Coordinates</dt><dd className="break-words tabular-nums">
                  {validCoordinates
                    ? Math.abs(Number(latitude)).toFixed(5) + '° ' + (Number(latitude) < 0 ? 'S' : 'N') +
                      ', ' + Math.abs(Number(longitude)).toFixed(5) + '° ' + (Number(longitude) < 0 ? 'W' : 'E')
                    : 'Incomplete'}
                </dd></div>
              </dl>
              {validCoordinates && (
                <button type="button" className={REGISTRATION_ACTION} aria-controls={coordinateFieldsVisible ? 'register-coordinate-fields' : undefined}
                  aria-expanded={coordinateFieldsVisible} onClick={() => {
                    setShowCoordinates(!showCoordinates);
                    if (!showCoordinates) focusRegistrationField('register-latitude');
                  }}>
                  {coordinateFieldsVisible ? 'Hide coordinates' : 'Edit coordinates'}
                </button>
              )}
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
              <label><span className={LABEL_CLASS}>Latitude</span><input id="register-latitude" type="number" step="any" min="-90" max="90" required value={latitude} onFocus={() => setShowCoordinates(true)} onChange={(event) => handleCoordChange(event.target.value, longitude)} className={REGISTRATION_CONTROL} /></label>
              <label><span className={LABEL_CLASS}>Longitude</span><input type="number" step="any" min="-180" max="180" required value={longitude} onFocus={() => setShowCoordinates(true)} onChange={(event) => handleCoordChange(latitude, event.target.value)} className={REGISTRATION_CONTROL} /></label>
            </div>
          )}
          </section>

           {!savedId && <div className={REGISTRATION_DIVIDER}>{millingField}</div>}

          </div>

          <footer className={'shrink-0 space-y-2.5 border-t border-slate-200 bg-white px-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900 ' +
            (savedId ? 'py-3' : 'pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [@media(max-height:520px)]:py-2 sm:py-3.5')}>
            {submitError && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-800/80 dark:bg-rose-950/80 dark:text-rose-200">
                {submitError}
              </p>
            )}
            <div className={savedId ? 'flex items-center justify-end gap-2.5' : 'flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between'}>
              {!savedId && (
                <p
                  id="register-disabled-reason"
                  aria-live="polite"
                  aria-atomic="true"
                  className={
                    'inline-flex items-center gap-1.5 text-xs font-semibold ' +
                    (disabledReason
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-400')
                  }
                >
                  {disabledReason ? (
                    <span>{disabledReason}</span>
                  ) : (
                    <>
                      <Check className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Ready to register {lotId || 'lot'}</span>
                    </>
                  )}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:justify-end sm:ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className={(savedId ? 'min-h-10' : 'min-h-11 ' + REGISTRATION_FOCUS) + ' rounded-xl border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors cursor-pointer'}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || Boolean(savedId && !lookup && !lookupError)}
                  aria-disabled={savedId ? undefined : isSubmitting || Boolean(disabledReason) || undefined}
                  aria-describedby={disabledReason ? 'register-disabled-reason' : undefined}
                  className={savedId ? 'min-h-10 rounded-xl bg-emerald-700 px-5 py-2 font-bold text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50 cursor-pointer' :
                    'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2 font-bold text-white shadow-sm hover:bg-emerald-600 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500 transition-all cursor-pointer ' + REGISTRATION_FOCUS}
                >
                  {!savedId && isSubmitting && <LoaderCircle className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                  {isSubmitting ? 'Saving…' : savedId ? 'Save lot details' : 'Register lot'}
                </button>
              </div>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}

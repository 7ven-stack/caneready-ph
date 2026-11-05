import React, { useState, useEffect } from 'react';
import {
  X,
  Calendar,
  MapPin,
  CheckCircle2,
  Layers,
  Pencil,
  Save,
  Trash2,
  User,
  Phone,
  Building2,
  ExternalLink,
  Scale,
} from 'lucide-react';
import {
  getStatusStyles,
  computeCropAgeMonths,
  buildPolygonFromLatLng,
  PLANTER_ASSOCIATIONS,
  harvestPickerFromLot,
  harvestPayloadFromPicker,
  describeHarvestPlan,
} from '../utils/caneCalculations';
import HarvestDatePicker from './HarvestDatePicker.jsx';

/* ---------- Small helpers ---------- */

const INPUT_CLASS =
  'w-full h-10 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 transition-shadow';

const BTN_BASE =
  'inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40';
const BTN_PRIMARY = BTN_BASE + ' bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm';
const BTN_SECONDARY =
  BTN_BASE +
  ' bg-white border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50';

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Readable text for a saved harvest plan (exact date or week of month)
function planText(harvest) {
  return harvest.precision === 'week'
    ? describeHarvestPlan(harvest)
    : formatDate(harvest.scheduledDate);
}

// True when a numeric field (Tons Net Cane, LKG/TC) has a real value
function hasNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}

function formatNumber(value, maxDecimals = 2) {
  return Number(value).toLocaleString('en-PH', { maximumFractionDigits: maxDecimals });
}

// Blank or invalid input -> null (so "not entered yet" is saved as empty, not 0)
function parseOptionalNumber(value) {
  const text = String(value ?? '').trim();
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function hasPhone(value) {
  const v = String(value || '').trim().toLowerCase();
  return v !== '' && v !== 'not provided';
}

// A titled card that groups related information
function Section({ title, icon: Icon, onEdit, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white">
      <div className="flex items-center justify-between px-4 pt-3.5 pb-1">
        <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          {Icon && <Icon className="w-3.5 h-3.5 text-emerald-600" />}
          {title}
        </h3>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
          >
            <Pencil className="w-3 h-3" />
            Edit
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

// One "label ... value" line inside a Section
function Row({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/70 first:border-t-0">
      <dt className="text-xs text-slate-500 shrink-0">{label}</dt>
      <dd className="min-w-0 text-sm font-semibold text-slate-900 dark:text-white text-right break-words">
        {children}
      </dd>
    </div>
  );
}

// A labelled form field
function Field({ id, label, optional, hint, children }) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 flex items-baseline justify-between text-xs font-semibold text-slate-700 dark:text-slate-300"
      >
        <span>{label}</span>
        {optional && <span className="font-normal text-slate-400">Optional</span>}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-[11px] leading-snug text-slate-500">{hint}</p>}
    </div>
  );
}

/* ---------- Component ---------- */

export default function LotInspectorDrawer({
  lot,
  onClose,
  onSaveDispatch,
  onUpdateLotDetails,
  onDeleteLot,
  initialEditMode = false,
  initialTab = 'overview',
  isReadOnly = false,
}) {
  const [renderedLot, setRenderedLot] = useState(lot);
  const [isVisible, setIsVisible] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [isEditingInfo, setIsEditingInfo] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savedBanner, setSavedBanner] = useState('');

  const [editForm, setEditForm] = useState({
    planter: '',
    contactNumber: '',
    association: 'APSSI',
    hacienda: '',
    barangay: '',
    city: 'Silay City',
    areaHa: '10',
    tonsNetCane: '',
    lkgTc: '',
    harvestNotes: '',
    latitude: '10.8185',
    longitude: '123.0145',
    variety: 'Phil 2006-2289',
    cropClass: 'Plant Cane',
  });

  const [plan, setPlan] = useState(() => harvestPickerFromLot(null));
  const [editPlan, setEditPlan] = useState(() => harvestPickerFromLot(null));
  const [harvestNotes, setHarvestNotes] = useState('');

  useEffect(() => {
    if (lot) {
      setRenderedLot(lot);
      const raf = requestAnimationFrame(() => setIsVisible(true));
      return () => cancelAnimationFrame(raf);
    } else {
      setIsVisible(false);
      const timer = setTimeout(() => setRenderedLot(null), 300);
      return () => clearTimeout(timer);
    }
  }, [lot]);

  useEffect(() => {
    if (lot) {
      setEditForm({
        planter: lot.planter || '',
        contactNumber: lot.contactNumber === 'Not provided' ? '' : lot.contactNumber || '',
        association: lot.association || 'APSSI',
        hacienda: lot.hacienda || '',
        barangay: lot.barangay || '',
        city: lot.city || 'Silay City',
        areaHa: String(lot.areaHa ?? 10),
        tonsNetCane: hasNumber(lot.tonsNetCane) ? String(lot.tonsNetCane) : '',
        lkgTc: hasNumber(lot.lkgTc) ? String(lot.lkgTc) : '',
        harvestNotes: lot.harvestNotes || '',
        latitude: String(lot.latitude ?? 10.8185),
        longitude: String(lot.longitude ?? 123.0145),
        variety: lot.variety || 'Phil 2006-2289',
        cropClass: lot.cropClass || 'Plant Cane',
      });
      setIsEditingInfo(Boolean(initialEditMode && !isReadOnly));
      setActiveTab(!isReadOnly && initialTab === 'dispatch' ? 'dispatch' : 'overview');
      setConfirmDelete(false);
      setPlan(harvestPickerFromLot(lot));
      setEditPlan(harvestPickerFromLot(lot));
      setHarvestNotes(lot.harvestNotes || '');
      setSavedBanner('');
    }
  }, [lot, initialEditMode, initialTab, isReadOnly]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && lot) {
        if (confirmDelete) setConfirmDelete(false);
        else if (isEditingInfo) setIsEditingInfo(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lot, isEditingInfo, confirmDelete, onClose]);

  if (!renderedLot) return null;

  const styles = getStatusStyles(renderedLot.status);
  const contactOk = hasPhone(renderedLot.contactNumber);
  const lat = Number(renderedLot.latitude);
  const lng = Number(renderedLot.longitude);

  const setField = (key) => (e) =>
    setEditForm((prev) => ({ ...prev, [key]: e.target.value }));

  const coordsChanged =
    Math.abs((parseFloat(editForm.latitude) || lat) - lat) > 0.00001 ||
    Math.abs((parseFloat(editForm.longitude) || lng) - lng) > 0.00001;

  const flashBanner = (text) => {
    setSavedBanner(text);
    setTimeout(() => setSavedBanner(''), 3500);
  };

  const handleSaveInfoSubmit = (e) => {
    e.preventDefault();
    if (isReadOnly) return;
    const newLat = parseFloat(editForm.latitude) || renderedLot.latitude;
    const newLng = parseFloat(editForm.longitude) || renderedLot.longitude;
    const newArea = Math.max(0.1, parseFloat(editForm.areaHa) || renderedLot.areaHa);
    const harvest = harvestPayloadFromPicker(editPlan);

    const latChanged = Math.abs(newLat - renderedLot.latitude) > 0.00001;
    const lngChanged = Math.abs(newLng - renderedLot.longitude) > 0.00001;

    const updatedCoords =
      latChanged || lngChanged
        ? buildPolygonFromLatLng(newLat, newLng, newArea)
        : renderedLot.coordinates;

    const cleanedUpdates = {
      planter: editForm.planter.trim() || renderedLot.planter,
      contactNumber: editForm.contactNumber.trim(),
      association: editForm.association.trim() || 'APSSI',
      hacienda: editForm.hacienda.trim() || renderedLot.hacienda,
      barangay: editForm.barangay.trim() || renderedLot.barangay,
      city: editForm.city.trim() || renderedLot.city,
      sector: `${editForm.city.trim()} - ${editForm.barangay.trim()}`,
      areaHa: newArea,
      tonsNetCane: parseOptionalNumber(editForm.tonsNetCane),
      lkgTc: parseOptionalNumber(editForm.lkgTc),
      plannedHarvestDate: harvest.scheduledDate,
      harvestPrecision: harvest.precision,
      harvestWeek: harvest.week,
      harvestNotes: editForm.harvestNotes.trim(),
      latitude: newLat,
      longitude: newLng,
      coordinates: updatedCoords,
      variety: editForm.variety,
      cropClass: editForm.cropClass,
      plantingDate: renderedLot.plantingDate,
      cropAgeMonths: computeCropAgeMonths(
        renderedLot.plantingDate,
        renderedLot.cropAgeMonths
      ),
    };

    onUpdateLotDetails(renderedLot.id, cleanedUpdates);
    setIsEditingInfo(false);
    flashBanner('Details saved.');
  };

  const handleHarvestDateSubmit = (e) => {
    e.preventDefault();
    if (isReadOnly) return;
    const harvest = harvestPayloadFromPicker(plan);
    onSaveDispatch(renderedLot.id, {
      scheduledDate: harvest.scheduledDate,
      precision: harvest.precision,
      week: harvest.week,
      notes: harvestNotes.trim(),
      contactNumber: renderedLot.contactNumber,
      association: renderedLot.association,
      barangay: renderedLot.barangay,
      city: renderedLot.city,
    });
    flashBanner(
      harvest.scheduledDate
        ? `Harvest set to ${planText(harvest)}.`
        : 'Harvest date cleared.'
    );
  };

  const handleClearHarvestDate = () => {
    if (isReadOnly) return;
    setPlan(harvestPickerFromLot(null));
    setEditPlan(harvestPickerFromLot(null));
    setHarvestNotes('');
    onSaveDispatch(renderedLot.id, {
      scheduledDate: null,
      precision: 'exact',
      week: null,
      notes: '',
      contactNumber: renderedLot.contactNumber,
      association: renderedLot.association,
      barangay: renderedLot.barangay,
      city: renderedLot.city,
    });
    flashBanner('Harvest date cleared.');
  };

  const handleCancelEdit = () => {
    setIsEditingInfo(false);
    setConfirmDelete(false);
  };

  const tabClass = (isActive) =>
    'h-9 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all ' +
    (isActive
      ? 'bg-white text-slate-900 shadow-sm'
      : 'text-slate-500 hover:text-slate-800');

  return (
    <div
      className={
        'fixed inset-0 z-[1000] overflow-hidden flex justify-end transition-colors duration-300 ' +
        (isVisible
          ? 'bg-slate-900/45 backdrop-blur-[2px]'
          : 'bg-slate-900/0 pointer-events-none')
      }
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lot-drawer-title"
        onClick={(e) => e.stopPropagation()}
        style={{ transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)' }}
        className={
          'w-full sm:max-w-[520px] bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col transform transition-all duration-300 ' +
          (isVisible ? 'translate-x-0 opacity-100' : 'translate-x-full opacity-0')
        }
      >
        <div className={'h-1.5 w-full shrink-0 ' + styles.bar} />

        {/* ---------- Header ---------- */}
        <header className="px-5 pt-4 pb-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                {renderedLot.id}
              </span>
              <span
                className={
                  'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ' +
                  styles.badge
                }
              >
                <span className={'w-1.5 h-1.5 rounded-full ' + styles.dot} />
                {renderedLot.status}
              </span>
              {isReadOnly && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  View Only
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              aria-label="Close"
              className="-mr-2 -mt-1 p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <h2
            id="lot-drawer-title"
            className="mt-3 text-xl font-bold tracking-tight text-slate-900 dark:text-white truncate"
          >
            {renderedLot.planter}
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {renderedLot.hacienda} · {renderedLot.barangay}, {renderedLot.city}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
              <Building2 className="w-3.5 h-3.5" />
              {renderedLot.association || 'No association'}
            </span>
            {contactOk ? (
              <a
                href={'tel:' + String(renderedLot.contactNumber).replace(/[^\d+]/g, '')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 transition-colors"
              >
                <Phone className="w-3.5 h-3.5 text-emerald-600" />
                {renderedLot.contactNumber}
              </a>
            ) : (
              <span className="text-xs text-slate-400">No contact number</span>
            )}
          </div>
        </header>

        {/* ---------- Tabs (hidden in read-only mode since Overview shows all info) ---------- */}
        {!isReadOnly && (
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div
              role="tablist"
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'overview'}
                onClick={() => setActiveTab('overview')}
                className={tabClass(activeTab === 'overview')}
              >
                <Layers className="w-4 h-4" />
                <span>Details</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'dispatch'}
                onClick={() => {
                  setIsEditingInfo(false);
                  setConfirmDelete(false);
                  setActiveTab('dispatch');
                }}
                className={tabClass(activeTab === 'dispatch')}
              >
                <Calendar className="w-4 h-4" />
                <span>Harvest date</span>
              </button>
            </div>
          </div>
        )}

        {/* ---------- Body ---------- */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 space-y-4">
          {savedBanner && (
            <div
              role="status"
              className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-medium flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{savedBanner}</span>
            </div>
          )}

          {/* Details: view */}
          {(activeTab === 'overview' || isReadOnly) && !isEditingInfo && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 p-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                    <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                    Planned harvest
                    {renderedLot.harvestPrecision === 'week' && (
                      <span className="ml-auto text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                        Week only
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-lg font-bold leading-tight text-slate-900 dark:text-white">
                    {renderedLot.formattedHarvestDate ||
                      renderedLot.plannedHarvestDate ||
                      'Not scheduled'}
                  </p>
                  {renderedLot.plannedHarvestDate && renderedLot.harvestTimelineLabel && (
                    <p className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      {renderedLot.harvestTimelineLabel}
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 p-4">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                    <Layers className="w-3.5 h-3.5 text-indigo-600" />
                    Field area
                  </div>
                  <p className="mt-2 text-lg font-bold leading-tight text-slate-900 dark:text-white tabular-nums">
                    {renderedLot.areaHa} <span className="text-sm font-semibold text-slate-500">ha</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    ~{Number(renderedLot.estimatedTons || 0).toLocaleString()} MT estimated cane
                  </p>
                </div>
              </div>

              <Section
                title="Planter"
                icon={User}
                onEdit={!isReadOnly ? () => setIsEditingInfo(true) : undefined}
              >
                <dl>
                  <Row label="Name">{renderedLot.planter}</Row>
                  <Row label="Contact number">
                    {contactOk ? (
                      <a
                        href={'tel:' + String(renderedLot.contactNumber).replace(/[^\d+]/g, '')}
                        className="text-emerald-700 hover:underline tabular-nums"
                      >
                        {renderedLot.contactNumber}
                      </a>
                    ) : (
                      <span className="font-normal text-slate-400">Not provided</span>
                    )}
                  </Row>
                  <Row label="Association">{renderedLot.association || '—'}</Row>
                </dl>
              </Section>

              <Section
                title="Location"
                icon={MapPin}
                onEdit={!isReadOnly ? () => setIsEditingInfo(true) : undefined}
              >
                <dl>
                  <Row label="Hacienda">{renderedLot.hacienda}</Row>
                  <Row label="Barangay">{renderedLot.barangay}</Row>
                  <Row label="City or municipality">{renderedLot.city}</Row>
                  <Row label="Coordinates">
                    <span className="font-mono tabular-nums text-[13px]">
                      {lat.toFixed(5)}°N, {lng.toFixed(5)}°E
                    </span>
                    <a
                      href={`https://www.google.com/maps?q=${lat},${lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 flex items-center justify-end gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Open in Google Maps
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </Row>
                </dl>
              </Section>

              <Section
                title="Production"
                icon={Scale}
                onEdit={!isReadOnly ? () => setIsEditingInfo(true) : undefined}
              >
                <dl>
                  <Row label="Tons net cane">
                    {hasNumber(renderedLot.tonsNetCane) ? (
                      <span className="tabular-nums">
                        {formatNumber(renderedLot.tonsNetCane, 2)}{' '}
                        <span className="text-xs font-semibold text-slate-500">MT</span>
                      </span>
                    ) : (
                      <span className="font-normal text-slate-400">Not provided</span>
                    )}
                  </Row>
                  <Row label="LKG/TC">
                    {hasNumber(renderedLot.lkgTc) ? (
                      <span className="tabular-nums">{formatNumber(renderedLot.lkgTc, 3)}</span>
                    ) : (
                      <span className="font-normal text-slate-400">Not provided</span>
                    )}
                  </Row>
                </dl>
              </Section>

              <Section title="Crop and notes" icon={Layers}>
                <dl>
                  <Row label="Variety">{renderedLot.variety || '—'}</Row>
                  <Row label="Crop class">{renderedLot.cropClass || '—'}</Row>
                  <Row label="Notes">
                    {renderedLot.harvestNotes ? (
                      <span className="font-medium">{renderedLot.harvestNotes}</span>
                    ) : (
                      <span className="font-normal text-slate-400">No notes</span>
                    )}
                  </Row>
                </dl>
              </Section>
            </>
          )}

          {/* Details: edit */}
          {!isReadOnly && activeTab === 'overview' && isEditingInfo && (
            <form id="lot-edit-form" onSubmit={handleSaveInfoSubmit} className="space-y-4">
              <Section title="Planter" icon={User}>
                <div className="px-4 pb-4 pt-2 space-y-3.5">
                  <Field id="lot-planter" label="Full name">
                    <input
                      id="lot-planter"
                      type="text"
                      required
                      autoComplete="off"
                      value={editForm.planter}
                      onChange={setField('planter')}
                      className={INPUT_CLASS}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field id="lot-contact" label="Contact number">
                      <input
                        id="lot-contact"
                        type="tel"
                        required
                        placeholder="0917 555 0123"
                        value={editForm.contactNumber}
                        onChange={setField('contactNumber')}
                        className={INPUT_CLASS}
                      />
                    </Field>
                    <Field id="lot-association" label="Association">
                      <select
                        id="lot-association"
                        value={editForm.association}
                        onChange={setField('association')}
                        className={INPUT_CLASS}
                      >
                        {PLANTER_ASSOCIATIONS.map((assoc) => (
                          <option key={assoc} value={assoc}>
                            {assoc}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                </div>
              </Section>

              <Section title="Location" icon={MapPin}>
                <div className="px-4 pb-4 pt-2 space-y-3.5">
                  <Field id="lot-hacienda" label="Hacienda">
                    <input
                      id="lot-hacienda"
                      type="text"
                      required
                      placeholder="e.g. Hda. Santa Maria"
                      value={editForm.hacienda}
                      onChange={setField('hacienda')}
                      className={INPUT_CLASS}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field id="lot-barangay" label="Barangay">
                      <input
                        id="lot-barangay"
                        type="text"
                        required
                        placeholder="e.g. Brgy. Guimbala-on"
                        value={editForm.barangay}
                        onChange={setField('barangay')}
                        className={INPUT_CLASS}
                      />
                    </Field>
                    <Field id="lot-city" label="City or municipality">
                      <input
                        id="lot-city"
                        type="text"
                        required
                        placeholder="e.g. Silay City"
                        value={editForm.city}
                        onChange={setField('city')}
                        className={INPUT_CLASS}
                      />
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field id="lot-lat" label="Latitude">
                      <input
                        id="lot-lat"
                        type="number"
                        step="0.000001"
                        required
                        value={editForm.latitude}
                        onChange={setField('latitude')}
                        className={INPUT_CLASS + ' font-mono tabular-nums'}
                      />
                    </Field>
                    <Field id="lot-lng" label="Longitude">
                      <input
                        id="lot-lng"
                        type="number"
                        step="0.000001"
                        required
                        value={editForm.longitude}
                        onChange={setField('longitude')}
                        className={INPUT_CLASS + ' font-mono tabular-nums'}
                      />
                    </Field>
                  </div>
                  {coordsChanged ? (
                    <p className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] leading-snug text-amber-800">
                      The field outline on the map will be redrawn as a simple shape around
                      this new point.
                    </p>
                  ) : (
                    <p className="text-[11px] leading-snug text-slate-500">
                      Only change the coordinates if the field was placed in the wrong spot.
                    </p>
                  )}
                </div>
              </Section>

              <Section title="Production" icon={Scale}>
                <div className="px-4 pb-4 pt-2 space-y-3.5">
                  <div className="grid grid-cols-2 gap-3">
                    <Field id="lot-tons-net-cane" label="Tons net cane (MT)" optional>
                      <input
                        id="lot-tons-net-cane"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        placeholder="0.00"
                        value={editForm.tonsNetCane}
                        onChange={setField('tonsNetCane')}
                        className={INPUT_CLASS + ' tabular-nums'}
                      />
                    </Field>
                    <Field id="lot-lkg-tc" label="LKG/TC" optional>
                      <input
                        id="lot-lkg-tc"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        placeholder="0.00"
                        value={editForm.lkgTc}
                        onChange={setField('lkgTc')}
                        className={INPUT_CLASS + ' tabular-nums'}
                      />
                    </Field>
                  </div>
                  <p className="text-[11px] leading-snug text-slate-500">
                    Actual figures from the planter. Leave blank if not known yet.
                  </p>
                </div>
              </Section>

              <Section title="Field and harvest" icon={Layers}>
                <div className="px-4 pb-4 pt-2 space-y-3.5">
                  <Field id="lot-area" label="Field area (ha)">
                    <input
                      id="lot-area"
                      type="number"
                      step="0.01"
                      min="0.1"
                      required
                      value={editForm.areaHa}
                      onChange={setField('areaHa')}
                      className={INPUT_CLASS + ' tabular-nums'}
                    />
                  </Field>
                  <div>
                    <div className="mb-1.5 flex items-baseline justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                      <span>Planned harvest</span>
                      <span className="font-normal text-slate-400">Optional</span>
                    </div>
                    <HarvestDatePicker
                      idPrefix="lot-edit-harvest"
                      value={editPlan}
                      onChange={setEditPlan}
                      required={false}
                    />
                  </div>
                  <Field id="lot-notes" label="Notes" optional>
                    <textarea
                      id="lot-notes"
                      rows={3}
                      placeholder="Anything the planter or hauler should know"
                      value={editForm.harvestNotes}
                      onChange={setField('harvestNotes')}
                      className={INPUT_CLASS + ' h-auto py-2 resize-none'}
                    />
                  </Field>
                </div>
              </Section>
            </form>
          )}

          {/* Harvest date tab */}
          {!isReadOnly && activeTab === 'dispatch' && (
            <form
              id="lot-harvest-form"
              onSubmit={handleHarvestDateSubmit}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white p-4 space-y-4"
            >
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Planned harvest date
                </h3>
                <p className="mt-1 text-sm text-slate-500 leading-snug">
                  When does <strong className="text-slate-700 dark:text-slate-200">{renderedLot.planter}</strong>{' '}
                  plan to harvest{' '}
                  <strong className="text-slate-700 dark:text-slate-200">{renderedLot.hacienda}</strong>?
                </p>
              </div>

              {renderedLot.plannedHarvestDate && (
                <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  Currently set to{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {renderedLot.formattedHarvestDate || formatDate(renderedLot.plannedHarvestDate)}
                  </strong>
                  {renderedLot.harvestTimelineLabel ? ` · ${renderedLot.harvestTimelineLabel}` : ''}
                </div>
              )}

              <div>
                <div className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Planned harvest
                </div>
                <HarvestDatePicker idPrefix="lot-schedule" value={plan} onChange={setPlan} />
              </div>

              <Field id="lot-schedule-notes" label="Notes" optional>
                <textarea
                  id="lot-schedule-notes"
                  rows={3}
                  placeholder="e.g. Planter asked for morning hauling"
                  value={harvestNotes}
                  onChange={(e) => setHarvestNotes(e.target.value)}
                  className={INPUT_CLASS + ' h-auto py-2 resize-none'}
                />
              </Field>
            </form>
          )}
        </div>

        {/* ---------- Footer: actions always stay in view ---------- */}
        <footer className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
          {isReadOnly ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-500">
                Read-only account — editing is disabled
              </span>
              <button type="button" onClick={onClose} className={BTN_SECONDARY}>
                Close
              </button>
            </div>
          ) : confirmDelete ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-medium text-rose-700">
                Delete lot {renderedLot.id}? This can't be undone.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className={BTN_SECONDARY}
                >
                  Keep lot
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteLot(renderedLot.id);
                    onClose();
                  }}
                  className={BTN_BASE + ' bg-rose-600 hover:bg-rose-700 text-white shadow-sm'}
                >
                  Yes, delete
                </button>
              </div>
            </div>
          ) : activeTab === 'overview' && isEditingInfo ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className={BTN_BASE + ' px-2.5 text-rose-700 hover:bg-rose-50'}
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete lot</span>
              </button>
              <div className="flex items-center gap-2">
                <button type="button" onClick={handleCancelEdit} className={BTN_SECONDARY}>
                  Cancel
                </button>
                <button type="submit" form="lot-edit-form" className={BTN_PRIMARY}>
                  <Save className="w-4 h-4" />
                  <span>Save changes</span>
                </button>
              </div>
            </div>
          ) : activeTab === 'overview' ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsEditingInfo(true)}
                className={BTN_SECONDARY}
              >
                <Pencil className="w-4 h-4" />
                <span>Edit details</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('dispatch')}
                className={BTN_PRIMARY}
              >
                <Calendar className="w-4 h-4" />
                <span>
                  {renderedLot.plannedHarvestDate ? 'Reschedule' : 'Set harvest date'}
                </span>
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              {renderedLot.plannedHarvestDate ? (
                <button
                  type="button"
                  onClick={handleClearHarvestDate}
                  className={BTN_BASE + ' px-2.5 text-rose-700 hover:bg-rose-50'}
                >
                  Clear date
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('overview')}
                  className={BTN_SECONDARY}
                >
                  Back
                </button>
                <button type="submit" form="lot-harvest-form" className={BTN_PRIMARY}>
                  <Save className="w-4 h-4" />
                  <span>Save date</span>
                </button>
              </div>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
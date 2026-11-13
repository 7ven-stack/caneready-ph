import React, { useState, useEffect, useRef } from 'react';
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
  Plus,
  Scissors,
} from 'lucide-react';
import {
  getStatusStyles,
  computeCropAgeMonths,
  buildPolygonFromLatLng,
  PLANTER_ASSOCIATIONS,
  harvestPickerFromLot,
  harvestPayloadFromPicker,
  formatWeekRange,
  normalizeHarvestEntries,
  getHarvestPlanSummary,
} from '../utils/caneCalculations';
import { hasLotCuts } from '../services/lotService';
import HarvestDatePicker from './HarvestDatePicker.jsx';

const AREA_PRESET_CLASS =
  'min-h-8 rounded-md border border-slate-200 px-2 text-[11px] font-semibold tabular-nums text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';

const INPUT_CLASS =
  'w-full h-10 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 transition-shadow';

const BTN_BASE =
  'inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40';
const BTN_PRIMARY = BTN_BASE + ' bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm';
const BTN_SECONDARY =
  BTN_BASE +
  ' bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700';

const reportDateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' });

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });
}

function planText({ plannedHarvestDate, harvestPrecision, harvestWeek }) {
  if (!plannedHarvestDate) return 'Not scheduled';
  if (harvestPrecision === 'week') {
    const range = formatWeekRange(plannedHarvestDate, harvestWeek);
    if (range) return `${range}, ${plannedHarvestDate.slice(0, 4)}`;
  }
  return formatDate(plannedHarvestDate);
}

function hasNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}

function formatNumber(value, maxDecimals = 2) {
  return Number(value).toLocaleString('en-PH', { maximumFractionDigits: maxDecimals });
}

function HarvestMetric({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs leading-tight text-slate-600 dark:text-slate-300">{label}</dt>
      <dd className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-white">{children}</dd>
    </div>
  );
}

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

function Section({ title, icon: Icon, onEdit, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      <div className="flex items-center justify-between px-4 pt-3.5 pb-1">
        <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          {Icon && <Icon className="w-3.5 h-3.5 text-emerald-600" />}
          {title}
        </h3>
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800"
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
  const [selectedReportDate, setSelectedReportDate] = useState('');

  const [isCutFormOpen, setIsCutFormOpen] = useState(false);
  const [cutFormError, setCutFormError] = useState('');
  const [cutForm, setCutForm] = useState({
    date: '',
    areaHa: '',
    tonsNetCane: '',
    lkgTc: '',
    notes: '',
  });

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
  const [harvestNotes, setHarvestNotes] = useState('');
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  const detailsTabRef = useRef(null);
  const historyTabRef = useRef(null);
  const drawerBodyRef = useRef(null);
  const lotId = lot?.id;

  useEffect(() => setSelectedReportDate(''), [lotId]);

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
    }
  }, [lot]);

  useEffect(() => {
    setIsEditingInfo(Boolean(lotId && initialEditMode && !isReadOnly));
    setActiveTab(initialTab === 'dispatch' ? 'dispatch' : 'overview');
    setConfirmDelete(false);
    setIsCutFormOpen(false);
    setIsScheduleOpen(false);
    setSavedBanner('');
  }, [lotId, initialEditMode, initialTab, isReadOnly]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && lot) {
        if (confirmDelete) setConfirmDelete(false);
        else if (isCutFormOpen) setIsCutFormOpen(false);
        else if (isScheduleOpen) setIsScheduleOpen(false);
        else if (isEditingInfo) setIsEditingInfo(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lot, isEditingInfo, isCutFormOpen, isScheduleOpen, confirmDelete, onClose]);

  if (!renderedLot) return null;

  const styles = getStatusStyles(renderedLot.status);
  const contactOk = hasPhone(renderedLot.contactNumber);
  const lat = Number(renderedLot.latitude);
  const lng = Number(renderedLot.longitude);
  const geometryLocked = hasLotCuts(renderedLot);
  const planSummary = getHarvestPlanSummary(renderedLot);

  const entries = normalizeHarvestEntries(renderedLot.harvestEntries);
  const isHistoryTab = activeTab === 'dispatch';
  const newestEntries = [...entries].reverse().sort((a, b) => b.date.localeCompare(a.date));
  const today = reportDateFormatter.format();
  const reportDate = selectedReportDate || newestEntries[0]?.date || today;
  const dailyEntries = entries.filter((entry) => entry.date === reportDate);
  let dailyArea = null;
  let dailyTons = null;
  let tonsWithRate = 0;
  let weightedRate = 0;
  let entriesWithoutArea = 0;
  for (const entry of dailyEntries) {
    if (entry.areaHa === null) entriesWithoutArea += 1;
    else dailyArea = (dailyArea ?? 0) + entry.areaHa;
    if (entry.tonsNetCane !== null) dailyTons = (dailyTons ?? 0) + entry.tonsNetCane;
    if (entry.tonsNetCane > 0 && entry.lkgTc !== null) {
      tonsWithRate += entry.tonsNetCane;
      weightedRate += entry.tonsNetCane * entry.lkgTc;
    }
  }
  const dailyRate = dailyEntries.length === 1
    ? dailyEntries[0].lkgTc
    : tonsWithRate > 0 ? weightedRate / tonsWithRate : null;
  const totalAreaHa = Number(renderedLot.areaHa) || 0;
  const harvestedHa = Number(renderedLot.harvestedAreaHa) || 0;
  const remainingHa = Number(Math.max(0, totalAreaHa - harvestedHa).toFixed(2));
  const progressPct = Number(renderedLot.harvestProgress) || 0;
  const canLogArea = totalAreaHa <= 0 || remainingHa > 0;
  const halfRemainingHa = Number((remainingHa / 2).toFixed(2));
  const hasCutArea = canLogArea && cutForm.areaHa !== '';

  const setField = (key) => (e) =>
    setEditForm((prev) => ({ ...prev, [key]: e.target.value }));

  const coordsChanged =
    Math.abs((parseFloat(editForm.latitude) || lat) - lat) > 0.00001 ||
    Math.abs((parseFloat(editForm.longitude) || lng) - lng) > 0.00001;

  const flashBanner = (text) => {
    setSavedBanner(text);
    setTimeout(() => setSavedBanner(''), 3500);
  };

  const persistHarvestEntries = (nextEntries, message) => {
    if (isReadOnly) return;
    onSaveDispatch(renderedLot.id, {
      scheduledDate: renderedLot.plannedHarvestDate || null,
      precision: renderedLot.harvestPrecision || 'exact',
      week: renderedLot.harvestWeek || null,
      notes: renderedLot.harvestNotes || '',
      contactNumber: renderedLot.contactNumber,
      association: renderedLot.association,
      barangay: renderedLot.barangay,
      city: renderedLot.city,
      harvestEntries: nextEntries,
    }, message);
  };

  const handleOpenCutForm = () => {
    setIsScheduleOpen(false);
    setCutForm({
      date: today,
      areaHa: '',
      tonsNetCane: '',
      lkgTc: '',
      notes: '',
    });
    setCutFormError('');
    setIsCutFormOpen(true);
  };

  const handleAddHarvestCut = (event) => {
    event.preventDefault();
    if (isReadOnly) return;

    const tonsNetCane = parseOptionalNumber(cutForm.tonsNetCane);
    const lkgTc = parseOptionalNumber(cutForm.lkgTc);
    if (!hasCutArea && tonsNetCane === null && lkgTc === null) {
      setCutFormError('Enter hectares cut, cane net tons, or LKG/TC.');
      return;
    }

    const newEntry = {
      id: `cut-${Date.now()}`,
      date: cutForm.date,
      areaHa: hasCutArea ? Number(cutForm.areaHa) : null,
      tonsNetCane,
      lkgTc,
      notes: cutForm.notes.trim(),
    };

    const nextEntries = [...entries, newEntry];
    setSelectedReportDate(newEntry.date);
    setIsCutFormOpen(false);
    persistHarvestEntries(
      nextEntries,
      hasCutArea
        ? `Logged ${newEntry.areaHa.toFixed(2)} ha harvest cut.`
        : 'Production entry saved. Harvest progress is unchanged.'
    );
  };

  const handleRemoveHarvestCut = (entryId) => {
    if (isReadOnly) return;
    const nextEntries = entries.filter((e) => e.id !== entryId);
    persistHarvestEntries(nextEntries, 'Removed harvest log entry.');
  };

  const handleSaveInfoSubmit = (e) => {
    e.preventDefault();
    if (isReadOnly) return;
    const newLat = geometryLocked ? lat : parseFloat(editForm.latitude) || lat;
    const newLng = geometryLocked ? lng : parseFloat(editForm.longitude) || lng;
    const newArea = geometryLocked ? totalAreaHa : Math.max(0.1, parseFloat(editForm.areaHa) || totalAreaHa);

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
      ...(newArea !== totalAreaHa ? { areaHa: newArea } : {}),
      tonsNetCane: parseOptionalNumber(editForm.tonsNetCane),
      lkgTc: parseOptionalNumber(editForm.lkgTc),
      harvestEntries: entries,
      plannedHarvestDate: renderedLot.plannedHarvestDate || null,
      harvestPrecision: renderedLot.harvestPrecision || 'exact',
      harvestWeek: renderedLot.harvestWeek ?? null,
      harvestNotes: editForm.harvestNotes.trim(),
      latitude: newLat,
      longitude: newLng,
      ...(latChanged || lngChanged ? { coordinates: updatedCoords } : {}),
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

  const handleOpenSchedule = () => {
    setPlan(harvestPickerFromLot(renderedLot));
    setHarvestNotes(renderedLot.harvestNotes || '');
    setIsCutFormOpen(false);
    setIsScheduleOpen(true);
  };

  const handleOpenDetails = () => {
    setActiveTab('overview');
    drawerBodyRef.current?.scrollTo({ top: 0 });
    detailsTabRef.current?.focus();
  };

  const handleOpenHistory = () => {
    setIsEditingInfo(false);
    setConfirmDelete(false);
    setIsScheduleOpen(false);
    setActiveTab('dispatch');
    drawerBodyRef.current?.scrollTo({ top: 0 });
    historyTabRef.current?.focus();
  };

  const handleOpenDetailsEdit = () => {
    setIsScheduleOpen(false);
    setIsCutFormOpen(false);
    setIsEditingInfo(true);
  };

  const handleHarvestDateSubmit = (e) => {
    e.preventDefault();
    if (isReadOnly) return;
    const harvest = harvestPayloadFromPicker(plan);
    if (!harvest.scheduledDate) return;
    onSaveDispatch(renderedLot.id, {
      scheduledDate: harvest.scheduledDate,
      precision: harvest.precision,
      week: harvest.week,
      notes: harvestNotes.trim(),
      contactNumber: renderedLot.contactNumber,
      association: renderedLot.association,
      barangay: renderedLot.barangay,
      city: renderedLot.city,
      harvestEntries: entries,
    });
    setIsScheduleOpen(false);
  };

  const handleClearHarvestDate = () => {
    if (isReadOnly) return;
    onSaveDispatch(renderedLot.id, {
      scheduledDate: null,
      precision: 'exact',
      week: null,
      notes: renderedLot.harvestNotes || '',
      contactNumber: renderedLot.contactNumber,
      association: renderedLot.association,
      barangay: renderedLot.barangay,
      city: renderedLot.city,
      harvestEntries: entries,
    });
    setIsScheduleOpen(false);
  };

  const handleCancelEdit = () => {
    setIsEditingInfo(false);
    setConfirmDelete(false);
  };

  const tabClass = (isActive) =>
    'min-h-10 rounded-lg px-2 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 ' +
    (isActive
      ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-sm'
      : 'text-slate-600 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200');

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
        <header className="px-4 pt-3 pb-3 sm:px-5 sm:pt-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center justify-between gap-2">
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
                {renderedLot.statusBadgeLabel || renderedLot.status}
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
              className="-mr-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <h2
            id="lot-drawer-title"
            className="mt-1 break-words text-xl font-bold leading-tight tracking-tight text-slate-900 dark:text-white"
          >
            {renderedLot.planter}
          </h2>
          <p className="mt-1 text-sm leading-snug text-slate-600 dark:text-slate-400">
            {renderedLot.hacienda} · {renderedLot.barangay}, {renderedLot.city}
          </p>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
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

        {/* ---------- Tabs ---------- */}
        <div className="px-4 py-2.5 sm:px-5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div
            role="tablist"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
          >
            <button
              ref={detailsTabRef}
              type="button"
              role="tab"
              aria-selected={!isHistoryTab}
              onClick={handleOpenDetails}
              className={tabClass(!isHistoryTab)}
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span>Details</span>
            </button>
            <button
              ref={historyTabRef}
              type="button"
              role="tab"
              aria-selected={isHistoryTab}
              onClick={handleOpenHistory}
              className={tabClass(isHistoryTab)}
            >
              <Scissors className="w-4 h-4 shrink-0" />
              <span>Harvest & Cut Log</span>
            </button>
          </div>
        </div>

        {/* ---------- Body ---------- */}
        <div ref={drawerBodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-slate-50/60 px-4 py-4 space-y-3 sm:px-5 dark:bg-slate-950/30">
          {savedBanner && (
            <div
              role="status"
              className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-medium flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{savedBanner}</span>
            </div>
          )}

          {!isHistoryTab && !isEditingInfo && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div>
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <Calendar className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    {planSummary.heading}
                  </h3>
                  <p className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                    {planSummary.phase === 'planned' ? planText(renderedLot) : planSummary.value}
                  </p>
                  {planSummary.phase !== 'planned' && planSummary.note && (
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      {planSummary.unplanned && (
                        <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                          Unplanned
                        </span>
                      )}
                      <span>{planSummary.note}</span>
                    </p>
                  )}
                </div>
                {!isReadOnly && (
                  <button
                    type="button"
                    aria-expanded={isScheduleOpen}
                    onClick={isScheduleOpen ? () => setIsScheduleOpen(false) : handleOpenSchedule}
                    className={
                      planSummary.canSchedule
                        ? BTN_SECONDARY
                        : 'inline-flex min-h-10 items-center rounded-lg px-2 text-xs font-semibold text-emerald-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:text-emerald-400'
                    }
                  >
                    {!planSummary.canSchedule
                      ? 'Edit plan'
                      : renderedLot.plannedHarvestDate
                        ? 'Reschedule'
                        : 'Set harvest date'}
                  </button>
                )}
              </div>

              {!isReadOnly && isScheduleOpen && (
                <form onSubmit={handleHarvestDateSubmit} className="mt-4 space-y-4 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <HarvestDatePicker idPrefix="lot-schedule" value={plan} onChange={setPlan} />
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
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {renderedLot.plannedHarvestDate && (
                      <button
                        type="button"
                        onClick={handleClearHarvestDate}
                        className={BTN_BASE + ' mr-auto px-2.5 text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-slate-800'}
                      >
                        Clear date
                      </button>
                    )}
                    <button type="button" onClick={() => setIsScheduleOpen(false)} className={BTN_SECONDARY}>
                      Cancel
                    </button>
                    <button type="submit" className={BTN_PRIMARY}>Save date</button>
                  </div>
                </form>
              )}
            </section>
          )}

          {!isHistoryTab && !isEditingInfo && (
            <section className="space-y-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900 dark:bg-emerald-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 id="lot-progress-title" className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                  Overall harvest progress
                </h3>
                {totalAreaHa > 0 && (
                  <span className="text-xs font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
                    {progressPct}% harvested
                  </span>
                )}
              </div>
              {totalAreaHa > 0 && (
                <div
                  role="progressbar"
                  aria-labelledby="lot-progress-title"
                  aria-valuenow={progressPct}
                  className="h-2 overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-900"
                >
                  <div
                    style={{ width: `${progressPct}%` }}
                    className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400"
                  />
                </div>
              )}
              <dl className="grid grid-cols-3 gap-2">
                <HarvestMetric label="Harvested to date">{harvestedHa.toFixed(2)} ha</HarvestMetric>
                <HarvestMetric label="Area remaining">{totalAreaHa > 0 ? `${remainingHa.toFixed(2)} ha` : '—'}</HarvestMetric>
                <HarvestMetric label="Total field area">{totalAreaHa > 0 ? `${totalAreaHa.toFixed(2)} ha` : 'Unknown'}</HarvestMetric>
              </dl>
            </section>
          )}

          {!isEditingInfo && (
            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                  {isHistoryTab ? 'Harvest log' : 'Daily harvest'}
                  {isHistoryTab && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {entries.length}
                    </span>
                  )}
                </h3>
                {!isReadOnly && !isCutFormOpen && (
                  <button
                    type="button"
                    onClick={handleOpenCutForm}
                    className={BTN_PRIMARY + ' min-h-11 px-3 text-xs'}
                  >
                    <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Log harvest entry
                  </button>
                )}
              </div>

              {!isHistoryTab && (
                <>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-0 flex-1">
                      <Field id="lot-report-date" label="Harvest date">
                        <input
                          id="lot-report-date"
                          type="date"
                          value={reportDate}
                          onChange={(e) => setSelectedReportDate(e.target.value)}
                          className={INPUT_CLASS + ' min-w-0'}
                        />
                      </Field>
                    </div>
                    <button type="button" onClick={() => setSelectedReportDate(today)} className={BTN_SECONDARY}>
                      Today
                    </button>
                  </div>
                  {dailyEntries.length > 0 ? (
                    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/30">
                      <dl className="grid grid-cols-3 gap-2">
                        <HarvestMetric label="Area cut">{dailyArea === null ? '—' : `${dailyArea.toFixed(2)} ha`}</HarvestMetric>
                        <HarvestMetric label="Net cane">{dailyTons === null ? '—' : `${formatNumber(dailyTons, 3)} MT`}</HarvestMetric>
                        <HarvestMetric label="LKG/TC">{dailyRate === null ? '—' : formatNumber(dailyRate, 3)}</HarvestMetric>
                      </dl>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {dailyEntries.length} {dailyEntries.length === 1 ? 'entry' : 'entries'}
                        {entriesWithoutArea > 0 && ` · ${entriesWithoutArea} without a recorded area`}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600 dark:text-slate-300">No harvest entries for {formatDate(reportDate)}.</p>
                  )}
                </>
              )}

              {!isReadOnly && isCutFormOpen && (
                <form
                  onSubmit={handleAddHarvestCut}
                  onChange={() => cutFormError && setCutFormError('')}
                  className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/40"
                >
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">Log harvest entry</h4>
                    <p id="cut-area-help" className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      If the report has no hectares for this lot, leave the area blank. Cane figures still count toward production without changing harvest progress.
                    </p>
                  </div>

                  <div className="grid gap-2.5 min-[400px]:grid-cols-2">
                    <Field id="cut-date" label="Harvest date">
                      <input
                        id="cut-date"
                        type="date"
                        required
                        autoFocus
                        aria-describedby="cut-date-help"
                        value={cutForm.date}
                        onChange={(e) => setCutForm((p) => ({ ...p, date: e.target.value }))}
                        className={INPUT_CLASS + ' min-w-0 h-10 text-xs'}
                      />
                      <p id="cut-date-help" className="mt-1.5 text-xs leading-snug text-slate-600 dark:text-slate-300">
                        Enter the day the cane was harvested.
                      </p>
                    </Field>
                    <Field id="cut-area" label="Hectares cut" optional>
                      <input
                        id="cut-area"
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0.01"
                        max={totalAreaHa > 0 ? remainingHa : undefined}
                        disabled={!canLogArea}
                        aria-describedby="cut-area-help"
                        placeholder={canLogArea ? 'If known' : 'No area remaining'}
                        value={cutForm.areaHa}
                        onChange={(e) => setCutForm((p) => ({ ...p, areaHa: e.target.value }))}
                        className={INPUT_CLASS + ' h-10 text-xs tabular-nums disabled:opacity-60'}
                      />
                      {remainingHa > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {halfRemainingHa > 0 && halfRemainingHa < remainingHa && (
                            <button
                              type="button"
                              aria-label={`Fill half the remaining area, ${halfRemainingHa} hectares`}
                              onClick={() => setCutForm((p) => ({ ...p, areaHa: String(halfRemainingHa) }))}
                              className={AREA_PRESET_CLASS}
                            >
                              Half · {halfRemainingHa} ha
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Fill all the remaining area, ${remainingHa} hectares`}
                            onClick={() => setCutForm((p) => ({ ...p, areaHa: String(remainingHa) }))}
                            className={AREA_PRESET_CLASS}
                          >
                            All · {remainingHa} ha
                          </button>
                        </div>
                      )}
                    </Field>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <Field id="cut-tons" label="Cane net tons">
                      <input
                        id="cut-tons"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        placeholder="e.g. 13.400"
                        value={cutForm.tonsNetCane}
                        onChange={(e) => setCutForm((p) => ({ ...p, tonsNetCane: e.target.value }))}
                        className={INPUT_CLASS + ' h-10 text-xs tabular-nums'}
                      />
                    </Field>
                    <Field id="cut-lkg" label="LKG/TC">
                      <input
                        id="cut-lkg"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        placeholder="e.g. 2.14"
                        value={cutForm.lkgTc}
                        onChange={(e) => setCutForm((p) => ({ ...p, lkgTc: e.target.value }))}
                        className={INPUT_CLASS + ' h-10 text-xs tabular-nums'}
                      />
                    </Field>
                  </div>

                  <Field id="cut-notes" label="Notes" optional>
                    <input
                      id="cut-notes"
                      type="text"
                      placeholder="e.g. Field 31, delivery reference"
                      value={cutForm.notes}
                      onChange={(e) => setCutForm((p) => ({ ...p, notes: e.target.value }))}
                      className={INPUT_CLASS + ' h-10 text-xs'}
                    />
                  </Field>

                  {cutFormError && !hasCutArea && (
                    <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-300">
                      {cutFormError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsCutFormOpen(false)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{hasCutArea ? 'Save harvest cut' : 'Save production entry'}</span>
                    </button>
                  </div>
                </form>
              )}
              {isHistoryTab && (newestEntries.length > 0 ? (
                <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/60 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-800/30">
                  {newestEntries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900 dark:text-white tabular-nums">
                          <span>Harvested <time dateTime={entry.date}>{formatDate(entry.date)}</time></span>
                          <span>—</span>
                          <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                            {entry.areaHa === null ? 'Production only' : `${entry.areaHa.toFixed(2)} ha`}
                          </span>
                          {hasNumber(entry.tonsNetCane) && (
                            <span className="text-slate-600 dark:text-slate-300">
                              · {formatNumber(entry.tonsNetCane, 3)} MT
                            </span>
                          )}
                          {hasNumber(entry.lkgTc) && (
                            <span className="text-slate-600 dark:text-slate-300">
                              · {formatNumber(entry.lkgTc, 3)} LKG/TC
                            </span>
                          )}
                        </div>
                        {entry.notes && (
                          <p className="mt-0.5 text-[11px] text-slate-500 break-words">
                            {entry.notes}
                          </p>
                        )}
                      </div>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => handleRemoveHarvestCut(entry.id)}
                          title="Delete harvest log entry"
                          aria-label={`Delete harvest log entry from ${formatDate(entry.date)}`}
                          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-600 dark:text-slate-400 dark:hover:bg-rose-950 dark:hover:text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-300">No harvest entries yet.</p>
              ))}
              {!isHistoryTab && entries.length > 0 && (
                <button
                  type="button"
                  onClick={handleOpenHistory}
                  className="min-h-9 rounded text-xs font-semibold text-emerald-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-400"
                >
                  View harvest log ({entries.length})
                </button>
              )}
            </section>
          )}

          {/* Details: view */}
          {!isHistoryTab && !isEditingInfo && (
            <>
              <Section
                title="Planter"
                icon={User}
                onEdit={!isReadOnly ? handleOpenDetailsEdit : undefined}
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
                onEdit={!isReadOnly ? handleOpenDetailsEdit : undefined}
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
                onEdit={!isReadOnly ? handleOpenDetailsEdit : undefined}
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

              <Section title="Lot details" icon={Layers}>
                <dl>
                  <Row label="Field area">
                    {totalAreaHa > 0 ? `${formatNumber(totalAreaHa)} ha` : 'Not provided'}
                  </Row>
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
                        disabled={geometryLocked}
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
                        disabled={geometryLocked}
                        required
                        value={editForm.longitude}
                        onChange={setField('longitude')}
                        className={INPUT_CLASS + ' font-mono tabular-nums'}
                      />
                    </Field>
                  </div>
                  {geometryLocked ? (
                    <p className="text-[11px] leading-snug text-slate-500">
                      Reset the parcel cuts on the map to edit its location or area.
                    </p>
                  ) : coordsChanged ? (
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

              <Section title="Lot details" icon={Layers}>
                <div className="px-4 pb-4 pt-2 space-y-3.5">
                  <Field id="lot-area" label="Field area (ha)">
                    <input
                      id="lot-area"
                      type="number"
                      step="0.01"
                      min="0.1"
                      disabled={geometryLocked}
                      required
                      value={editForm.areaHa}
                      onChange={setField('areaHa')}
                      className={INPUT_CLASS + ' tabular-nums'}
                    />
                  </Field>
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

        </div>

        {/* ---------- Footer ---------- */}
        <footer className="shrink-0 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 dark:border-slate-800 dark:bg-slate-900">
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
            <div className="flex flex-wrap items-center justify-between gap-2">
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
          ) : !isHistoryTab ? (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleOpenDetailsEdit}
                className={BTN_SECONDARY}
              >
                <Pencil className="w-4 h-4" />
                <span>Edit details</span>
              </button>
            </div>
          ) : (
            <div className="flex justify-end">
              <button type="button" onClick={handleOpenDetails} className={BTN_SECONDARY}>
                Back to details
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
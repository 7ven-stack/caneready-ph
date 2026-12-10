import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  X,
  Calendar,
  MapPin,
  CheckCircle2,
  FileText,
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
  Settings2,
  Lock,
} from 'lucide-react';
import {
  computeCropAgeMonths,
  buildPolygonFromLatLng,
  PLANTER_ASSOCIATIONS,
  harvestPickerFromLot,
  harvestPayloadFromPicker,
  formatWeekRange,
  normalizeHarvestEntries,
  calculateHarvestEntryProduction,
  getHarvestPlanSummary,
  getHarvestDay,
  getHarvestTracker,
  summarizeLoggedHarvest,
  deriveEntryFromRunningTotal,
  getRunningTotalRecheckIds,
} from '../utils/caneCalculations';
import { getStatusColors } from '../utils/statusColors.js';
import { hasLotCuts, MILLING_DESTINATIONS } from '../services/lotService';
import HarvestDatePicker from './HarvestDatePicker.jsx';
import HarvestOngoingCard from './HarvestOngoingCard.jsx';
import LotHeaderBadges from './LotHeaderBadges.jsx';
import MillTicketScanner from './MillTicketScanner.jsx';
import HarvestRunningTotalPreview from './HarvestRunningTotalPreview.jsx';
import LotDrawerHeader from './lotDrawer/LotDrawerHeader.jsx';
import LotHarvestCard from './lotDrawer/LotHarvestCard.jsx';
import LotInfoSections from './lotDrawer/LotInfoSections.jsx';

const AREA_PRESET_CLASS =
  'min-h-8 rounded-md border border-slate-200 px-2 text-[11px] font-semibold tabular-nums text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';

const INPUT_CLASS =
  'w-full h-10 px-3 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 transition-shadow';
const LOCATION_INPUT = INPUT_CLASS + ' disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-400';

const BTN_BASE =
  'inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40';
const BTN_PRIMARY = BTN_BASE + ' bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm';
const EMPTY_TOTAL_FORM = { totalTons: '', totalHa: '', overallLkgTc: '', manualLkgTc: '', scannedTons: false, scannedRate: false };
const ENTRY_MODE_CLASS =
  'min-h-[44px] flex-1 rounded-md px-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-60';
const TOTAL_INPUT_BASE =
  'w-full px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/30 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/30 transition-shadow disabled:cursor-not-allowed disabled:opacity-60';
const TOTAL_AREA_CHIP_CLASS =
  'inline-flex min-h-[44px] items-center rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:disabled:hover:bg-transparent';
const BTN_SECONDARY =
  BTN_BASE +
  ' bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700';

const harvestTimeFormatter = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit',
});

function HarvestTrackerBanner({ tracker, today, reportDate, hasDailyEntries, onOverride }) {
  const controls = useRef(null);
  const active = tracker.state === 'ongoing';
  const inactiveDay = reportDate && reportDate !== today && !hasDailyEntries && !tracker.activityDates?.includes(reportDate);
  const sources = {
    entry: 'a manual harvest entry', schedule: 'the scheduled date',
    weighbridge: 'weighbridge data', gps: 'GPS activity',
    inspector_total: 'an inspector report',
  };
  const started = tracker.startedDate === today ? 'today' : formatDate(tracker.startedDate);
  const recorded = tracker.recordedAt ? new Date(tracker.recordedAt) : null;
  const time = recorded && getHarvestDay(recorded) === tracker.startedDate ? ` at ${harvestTimeFormatter.format(recorded)}` : '';
  const day = reportDate && reportDate >= tracker.startedDate && reportDate < today && active
    ? (Date.parse(reportDate) - Date.parse(tracker.startedDate)) / 86_400_000 + 1 : tracker.day;
  let heading = 'Waiting for harvest activity';
  let reason = 'Tracking starts when a harvest entry, scheduled start, or field signal is detected.';
  if (inactiveDay) {
    heading = 'No activity detected';
    reason = `There is no recorded activity for ${formatDate(reportDate)}.`;
  } else if (!active && reportDate && reportDate < today) {
    heading = 'Activity recorded';
    reason = `Harvest activity was recorded for ${formatDate(reportDate)}.`;
  } else if (active) {
    heading = `Harvest active · Day ${day}`;
    reason = tracker.source === 'legacy'
      ? `Tracking continued from the saved start date, ${started}.`
      : `Auto-started via ${sources[tracker.source]} ${started}${time}.`;
  } else if (tracker.state === 'completed') {
    heading = 'Harvest completed';
    reason = tracker.source === 'override' ? 'Marked complete manually.' : 'Recorded harvest progress reached 100%.';
  } else if (tracker.source === 'override') {
    heading = 'Tracking paused';
    reason = 'Tracking will restart when new harvest activity or a new scheduled start is detected.';
  }
  const isActiveDay = active && !inactiveDay;
  const activeColors = getStatusColors('Harvest Ongoing');
  const inactiveColors = getStatusColors('Fully Harvested');

  return (
    <section aria-label="Smart Tracker" className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border px-3 py-3 ${isActiveDay
      ? activeColors.cardTint
      : inactiveColors.cardTint}`}>
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${isActiveDay ? `${activeColors.dot} motion-safe:animate-pulse` : inactiveColors.dot}`} />
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">Smart Tracker</p>
          <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">{heading}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{reason}</p>
        </div>
      </div>
      {onOverride && tracker.source !== 'progress' && (
        <details ref={controls} className="relative shrink-0" onKeyDown={(event) => {
          if (event.key !== 'Escape' || !controls.current.open) return;
          event.stopPropagation();
          controls.current.open = false;
          controls.current.querySelector('summary')?.focus();
        }}>
          <summary title="Tracker overrides" aria-label="Tracker overrides" className={BTN_SECONDARY + ' h-9 cursor-pointer list-none px-2.5 [&::-webkit-details-marker]:hidden'}>
            <Settings2 className="h-4 w-4" aria-hidden="true" />
          </summary>
          <div className="absolute right-0 top-full z-20 mt-1 min-w-44 rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
            {tracker.state !== 'completed' && <button type="button" className="w-full rounded-md px-3 py-2 text-left text-xs font-semibold hover:bg-slate-100 focus-visible:outline-emerald-600 dark:hover:bg-slate-800" onClick={() => {
              controls.current.open = false;
              controls.current.querySelector('summary')?.focus();
              onOverride('completed');
            }}>Mark complete</button>}
            {(active || tracker.state === 'completed') && <button type="button" className="w-full rounded-md px-3 py-2 text-left text-xs font-semibold hover:bg-slate-100 focus-visible:outline-emerald-600 dark:hover:bg-slate-800" onClick={() => {
              controls.current.open = false;
              controls.current.querySelector('summary')?.focus();
              onOverride('scheduled');
            }}>Revert to scheduled</button>}
          </div>
        </details>
      )}
    </section>
  );
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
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

const productionNumber = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

function ProductionSummary({ totalLkg, tcPerHa, lkgPerHa }) {
  const hasEstimates = totalLkg !== null || tcPerHa !== null;
  const metrics = [
    ['Total sugar', totalLkg, 'LKG'],
    ['Cane per hectare', tcPerHa, 'TC/Ha'],
    ['Sugar per hectare', lkgPerHa, 'LKG/Ha'],
  ];
  return (
    <section aria-label="Production summary" className="rounded-lg border border-emerald-100 bg-emerald-50 p-4 dark:border-emerald-900 dark:bg-emerald-950/40">
      <h4 className="text-sm font-bold text-emerald-950 dark:text-emerald-100">Production summary</h4>
      {hasEstimates && (
        <dl className="mt-2 grid grid-cols-3 gap-2 motion-safe:animate-[drawerFadeUp_200ms_ease-out_both]">
          {metrics.map(([label, value, unit]) => (
            <div key={unit} className="min-w-0 border-l border-emerald-200 pl-2 first:border-0 first:pl-0 dark:border-emerald-800">
              <dt className="text-xs text-emerald-900 dark:text-emerald-200">{label}</dt>
              <dd className="mt-1 break-words text-base font-bold tabular-nums text-emerald-950 dark:text-white">{value === null ? '—' : productionNumber.format(value)}</dd>
              <dd className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">{unit}</dd>
            </div>
          ))}
        </dl>
      )}
      {totalLkg === null && <p className="mt-1 text-xs text-emerald-900 dark:text-emerald-200">Enter net tons and LKG/TC to see production estimates.</p>}
      {totalLkg !== null && lkgPerHa === null && <p className="mt-2 text-xs text-emerald-900 dark:text-emerald-200">Enter hectares cut to see the per-hectare estimates.</p>}
    </section>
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

function Section({ title, icon: Icon, onEdit, readOnly = false, children }) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${readOnly ? 'shadow-sm' : ''}`}>
      <div className="flex items-center justify-between px-4 pt-3.5 pb-1">
        <h3 className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          {Icon && <Icon className="w-3.5 h-3.5 text-emerald-600" />}
          {title}
        </h3>
        {!readOnly && onEdit && (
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

function Row({ label, readOnly = false, emphasize = false, children }) {
  return (
    <div className={`items-baseline gap-4 border-t border-slate-100 px-4 py-2.5 first:border-t-0 dark:border-slate-800/70 ${readOnly
      ? 'grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]'
      : 'flex justify-between'}`}>
      <dt className={`text-slate-500 dark:text-slate-400 ${readOnly ? 'text-sm' : 'shrink-0 text-xs'}`}>{label}</dt>
      <dd className={`min-w-0 break-words text-right text-slate-900 dark:text-white ${readOnly
        ? (emphasize ? 'text-lg font-bold tabular-nums' : 'text-base font-medium')
        : 'text-sm font-semibold'}`}>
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
  onUseSavedLot,
  initialEditMode = false,
  initialTab = 'overview',
  isReadOnly = false,
  mobileTableSheet = false,
  isLoading = false,
  error = null,
  onRetry,
  lotPhotos = null,
  onOpenFieldPhotos,
  onEditingChange,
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
    millRates: [''],
    notes: '',
  });
  // 'single' = This harvest (original behavior); 'total' = Running total from report.
  const [entryMode, setEntryMode] = useState('single');
  const [totalForm, setTotalForm] = useState(EMPTY_TOTAL_FORM);
  const [isSavingCut, setIsSavingCut] = useState(false);
  const savingCutRef = useRef(false);
  const savingLoggedRef = useRef(null);
  const totalTonsInputRef = useRef(null);

  const [editForm, setEditForm] = useState({
    planter: '',
    contactNumber: '',
    association: 'APSSI',
    millingDestination: '',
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
  const mobileCloseRef = useRef(null);
  const drawerPanelRef = useRef(null);
  const lotId = lot?.id;

  useEffect(() => setSelectedReportDate(''), [lotId]);

  useEffect(() => {
    if (isCutFormOpen && entryMode === 'total') {
      totalTonsInputRef.current?.focus();
    }
  }, [isCutFormOpen, entryMode]);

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
        millingDestination: lot.millingDestination || lot.milling_destination || '',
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
    if (!onEditingChange) return undefined;
    const activeEditingId =
      lotId && !isReadOnly && (isEditingInfo || isCutFormOpen || isScheduleOpen)
        ? lotId
        : null;
    onEditingChange(activeEditingId);
    return () => onEditingChange(null);
  }, [lotId, isReadOnly, isEditingInfo, isCutFormOpen, isScheduleOpen, onEditingChange]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && lot) {
        if (confirmDelete) setConfirmDelete(false);
        else if (isCutFormOpen) setIsCutFormOpen(false);
        else if (isScheduleOpen) setIsScheduleOpen(false);
        else if (isEditingInfo) setIsEditingInfo(false);
        else onClose();
      }
      if (e.key === 'Tab' && !e.defaultPrevented && lot && mobileTableSheet && window.matchMedia('(width < 768px)').matches && drawerPanelRef.current) {
        const items = [...drawerPanelRef.current.querySelectorAll('button, a[href], input, select, textarea, [tabindex]')]
          .filter(item => item.tabIndex >= 0 && !item.matches(':disabled') && item.getClientRects().length > 0);
        const first = items[0];
        const last = items.at(-1);
        const focused = document.activeElement;
        if (first && (!items.includes(focused) || (e.shiftKey ? focused === first : focused === last))) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lot, isEditingInfo, isCutFormOpen, isScheduleOpen, confirmDelete, mobileTableSheet, onClose]);

  useEffect(() => {
    if (!isVisible) return undefined;
    const opener = document.activeElement;
    const target =
      mobileCloseRef.current && mobileCloseRef.current.getClientRects().length > 0
        ? mobileCloseRef.current
        : detailsTabRef.current || drawerPanelRef.current;
    target?.focus({ preventScroll: true });
    return () => {
      if (opener?.isConnected && typeof opener.focus === 'function') {
        opener.focus({ preventScroll: true });
      }
    };
  }, [isVisible]);

  useEffect(() => {
    if (drawerBodyRef.current) drawerBodyRef.current.scrollTop = 0;
  }, [lotId, activeTab]);

  useLayoutEffect(() => {
    if (isEditingInfo && drawerBodyRef.current) drawerBodyRef.current.scrollTop = 0;
  }, [isEditingInfo, lotId]);

  const rawHarvestEntries = renderedLot?.harvestEntries;
  const entries = useMemo(
    () => (rawHarvestEntries ? normalizeHarvestEntries(rawHarvestEntries) : []),
    [rawHarvestEntries]
  );
  const recheck = useMemo(() => getRunningTotalRecheckIds(entries), [entries]);

  if (!renderedLot) return null;

  const styles = getStatusColors(renderedLot.status);
  const contactOk = hasPhone(renderedLot.contactNumber);
  const lat = Number(renderedLot.latitude);
  const lng = Number(renderedLot.longitude);
  const geometryLocked = hasLotCuts(renderedLot);
  const planSummary = getHarvestPlanSummary(renderedLot);

  const isHistoryTab = activeTab === 'dispatch';
  const newestEntries = [...entries].reverse().sort((a, b) => b.date.localeCompare(a.date));
  const today = getHarvestDay();
  const reportDate = isReadOnly ? newestEntries[0]?.date || today : selectedReportDate || today;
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
  const areaInput = parseOptionalNumber(cutForm.areaHa);
  const validCutArea = canLogArea && areaInput !== null && areaInput >= 0.01 &&
    (totalAreaHa <= 0 || areaInput <= remainingHa) ? areaInput : null;
  const hasCutArea = validCutArea !== null;
  const parsedTons = parseOptionalNumber(cutForm.tonsNetCane);
  const tonsInput = parsedTons > 1e8 ? null : parsedTons;
  const production = calculateHarvestEntryProduction(tonsInput, validCutArea, cutForm.millRates);
  const isTotalMode = entryMode === 'total';
  // While a save is pending, App applies the new entry optimistically; keep the pre-save
  // snapshot so the preview does not flip to "total not above logged" mid-save.
  const loggedSummary = isSavingCut && savingLoggedRef.current ? savingLoggedRef.current : summarizeLoggedHarvest(entries);
  const totalDerived = deriveEntryFromRunningTotal({
    reported: { totalTons: totalForm.totalTons, totalHa: totalForm.totalHa, overallLkgTc: totalForm.overallLkgTc },
    logged: loggedSummary,
    remainingHa,
  });
  const totalHaText = totalForm.totalHa.trim();
  const totalOverallText = totalForm.overallLkgTc.trim();
  const totalInputErrors = [];
  if (totalHaText !== '' && parseOptionalNumber(totalHaText) === null) totalInputErrors.push('Enter total hectares as a non-negative number, or leave it blank.');
  if (totalHaText !== '' && totalAreaHa > 0 && !canLogArea && totalDerived.newHa > 0) totalInputErrors.push('No area remains on this lot. Leave total hectares blank.');
  if (totalOverallText !== '' && parseOptionalNumber(totalOverallText) === null) totalInputErrors.push('Enter the overall LKG/TC as a non-negative number, or leave it blank.');
  const totalTonsBlocked = totalDerived.errors.some((error) => error.code === 'MISSING_TOTAL_TONS' || error.code === 'TONS_NOT_ABOVE_LOGGED');
  const showManualLkgTc = !totalDerived.canDeriveLkgTc && !totalTonsBlocked;
  const manualLkgTc = parseOptionalNumber(totalForm.manualLkgTc);
  const manualLkgTcInvalid = showManualLkgTc && totalForm.manualLkgTc.trim() !== '' && manualLkgTc === null;
  const totalHasErrors = totalDerived.errors.length > 0 || totalInputErrors.length > 0 || manualLkgTcInvalid;
  const wholeLotTotalHa = Number(totalAreaHa.toFixed(2));
  const halfRemainingTotalHa = Number((loggedSummary.loggedHa + remainingHa / 2).toFixed(2));
  const noLotAreaOrRemaining = totalAreaHa <= 0 || remainingHa <= 0;
  const totalAreaChipsDisabled = isSavingCut || noLotAreaOrRemaining;
  const showWholeLotChip = noLotAreaOrRemaining || wholeLotTotalHa > loggedSummary.loggedHa;
  const showHalfRemainingChip = noLotAreaOrRemaining || halfRemainingTotalHa > loggedSummary.loggedHa;
  const tracker = renderedLot.harvestTracker ?? getHarvestTracker(renderedLot);
  const ongoing = tracker.state === 'ongoing';
  const HarvestPlanCard = ongoing ? HarvestOngoingCard : 'section';
  const harvestPlanCardProps = ongoing ? { lot: renderedLot, summary: planSummary }
    : { className: 'rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900' };
  const areaBreakdown = (
    <ul className="flex flex-wrap gap-2 text-xs font-semibold tabular-nums">
      <li className="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100">{harvestedHa.toFixed(2)} ha cut</li>
      {totalAreaHa > 0 && (
        <>
          <li className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700 dark:bg-slate-800 dark:text-slate-200">{remainingHa.toFixed(2)} ha remaining</li>
          <li className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-700 dark:bg-slate-800 dark:text-slate-200">{totalAreaHa.toFixed(2)} ha total</li>
        </>
      )}
    </ul>
  );

  const setField = (key) => (e) =>
    setEditForm((prev) => ({ ...prev, [key]: e.target.value }));

  const coordsChanged =
    Math.abs((parseFloat(editForm.latitude) || lat) - lat) > 0.00001 ||
    Math.abs((parseFloat(editForm.longitude) || lng) - lng) > 0.00001;

  const flashBanner = (text) => {
    setSavedBanner(text);
    setTimeout(() => setSavedBanner(''), 3500);
  };

  const persistHarvestEntries = (nextEntries, message, extra = {}) => {
    if (isReadOnly) return undefined;
    return onSaveDispatch(renderedLot.id, {
      scheduledDate: renderedLot.plannedHarvestDate || null,
      precision: renderedLot.harvestPrecision || 'exact',
      week: renderedLot.harvestWeek || null,
      notes: renderedLot.harvestNotes || '',
      contactNumber: renderedLot.contactNumber,
      association: renderedLot.association,
      barangay: renderedLot.barangay,
      city: renderedLot.city,
      harvestEntries: nextEntries,
      ...extra,
    }, message);
  };

  const handleOpenCutForm = () => {
    setIsScheduleOpen(false);
    setCutForm({
      date: reportDate > today ? today : reportDate,
      areaHa: '',
      tonsNetCane: '',
      millRates: [''],
      notes: '',
    });
    setEntryMode('single');
    setTotalForm(EMPTY_TOTAL_FORM);
    setCutFormError('');
    setIsCutFormOpen(true);
  };

  const applyScannedTicket = ({ netTons, lkgTc }) => {
    if (isTotalMode) {
      // Total mode: the ticket's figures are the report's running totals.
      setTotalForm((current) => {
        const applyTons = netTons !== null && current.totalTons === totalForm.totalTons;
        const applyRate = lkgTc !== null && current.overallLkgTc === totalForm.overallLkgTc;
        return {
          ...current,
          ...(applyTons ? { totalTons: String(netTons), scannedTons: true } : {}),
          ...(applyRate ? { overallLkgTc: String(lkgTc), scannedRate: true } : {}),
        };
      });
      setCutFormError('');
      return;
    }
    setCutForm((current) => {
      const applyTons = netTons !== null && current.tonsNetCane === cutForm.tonsNetCane;
      const applyRate = lkgTc !== null && current.millRates === cutForm.millRates;
      return {
        ...current,
        ...(applyTons ? { tonsNetCane: String(netTons), scannedTons: true } : {}),
        ...(applyRate ? { millRates: [String(lkgTc)], scannedRate: true } : {}),
      };
    });
    setCutFormError('');
  };

  const handleAddHarvestCut = (event) => {
    event.preventDefault();
    if (isReadOnly) return;
    if (savingCutRef.current) return; // Prevent double submit while a save is pending.
    if (isTotalMode) {
      handleAddRunningTotal();
      return;
    }

    if (canLogArea && cutForm.areaHa !== '' && !hasCutArea) {
      setCutFormError('Enter a positive cut area within the remaining hectares.');
      return;
    }
    if (cutForm.tonsNetCane !== '' && tonsInput === null) {
      setCutFormError('Enter a non-negative net cane weight within the allowed range.');
      return;
    }
    if (production.invalidRateIndex >= 0) {
      document.getElementById(`cut-lkg-${production.invalidRateIndex}`)?.focus();
      return;
    }
    const tonsNetCane = tonsInput;
    const lkgTc = production.averageRate;
    const hasFigures = hasCutArea || tonsNetCane !== null || lkgTc !== null;
    if (!hasFigures) {
      setCutFormError('Enter hectares cut, net cane weight, or LKG/TC to save a harvest entry.');
      return;
    }

    const newEntry = {
      id: `cut-${Date.now()}`,
      date: cutForm.date,
      recordedAt: new Date().toISOString(),
      areaHa: validCutArea,
      tonsNetCane,
      lkgTc,
      notes: cutForm.notes.trim(),
    };

    commitHarvestEntry(newEntry);
  };

  const handleAddRunningTotal = () => {
    if (totalHasErrors) {
      setCutFormError(totalInputErrors[0] || 'Fix the highlighted report figures before saving.');
      return;
    }
    const lkgTc = totalDerived.canDeriveLkgTc ? totalDerived.newLkgTc : manualLkgTc;
    const newEntry = {
      id: `cut-${Date.now()}`,
      date: cutForm.date,
      recordedAt: new Date().toISOString(),
      areaHa: totalDerived.newHa > 0 ? totalDerived.newHa : null, // Never store 0 ha.
      tonsNetCane: totalDerived.newTons,
      lkgTc,
      notes: cutForm.notes.trim(),
      source: 'inspector_total',
      rawReported: {
        totalTons: parseOptionalNumber(totalForm.totalTons),
        totalHa: parseOptionalNumber(totalForm.totalHa),
        overallLkgTc: parseOptionalNumber(totalForm.overallLkgTc),
      },
    };
    commitHarvestEntry(newEntry);
  };

  // Shared save path for both modes. Closes the form exactly as before when the save
  // handler is synchronous; waits (with a saving state) when it returns a promise.
  const commitHarvestEntry = (newEntry) => {
    const nextEntries = [...entries, newEntry];
    const nextCutHa = nextEntries.reduce((sum, e) => sum + (Number(e.areaHa) || 0), 0);
    const completesLot = totalAreaHa > 0 && nextCutHa >= totalAreaHa - 0.005;
    const finishSave = () => {
      setSelectedReportDate(newEntry.date);
      setIsCutFormOpen(false);
      setTotalForm(EMPTY_TOTAL_FORM);
    };

    savingCutRef.current = true;
    savingLoggedRef.current = loggedSummary;
    const result = persistHarvestEntries(
      nextEntries,
      newEntry.areaHa !== null
        ? `Logged ${newEntry.areaHa.toFixed(2)} ha harvest cut.${completesLot ? ' Lot is now fully harvested.' : ''}`
        : 'Production entry saved.'
    );
    if (!result || typeof result.then !== 'function') {
      savingCutRef.current = false;
      savingLoggedRef.current = null;
      finishSave();
      return;
    }

    setIsSavingCut(true);
    setCutFormError('');
    result
      .then(
        () => finishSave(),
        (error) => setCutFormError(`Couldn't save this entry${error?.message ? ` (${error.message})` : ''}. Your inputs are kept; try again.`)
      )
      .finally(() => {
        savingCutRef.current = false;
        savingLoggedRef.current = null;
        setIsSavingCut(false);
      });
  };

  const handleRemoveHarvestCut = (entryId) => {
    if (isReadOnly) return;
    const nextEntries = entries.filter((e) => e.id !== entryId);
    persistHarvestEntries(nextEntries, 'Removed harvest log entry.');
  };

  const handleTrackerOverride = (override) => {
    if (isReadOnly || progressPct >= 100) return;
    persistHarvestEntries(entries, override === 'completed' ? 'Harvest marked complete.' : 'Harvest tracking reverted to scheduled.', {
      harvestOngoing: { override, startedDate: today, recordedAt: new Date().toISOString(),
        scheduleDate: renderedLot.plannedHarvestDate || null },
    });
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

    const hacienda = geometryLocked ? renderedLot.hacienda : editForm.hacienda.trim() || renderedLot.hacienda;
    const barangay = geometryLocked ? renderedLot.barangay : editForm.barangay.trim() || renderedLot.barangay;
    const city = geometryLocked ? renderedLot.city : editForm.city.trim() || renderedLot.city;
    const cleanedUpdates = {
      planter: editForm.planter.trim() || renderedLot.planter,
      contactNumber: editForm.contactNumber.trim(),
      association: editForm.association.trim() || 'APSSI',
      millingDestination: editForm.millingDestination || null,
      hacienda,
      barangay,
      city,
      sector: geometryLocked ? renderedLot.sector : `${city} - ${barangay}`,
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

  const handleTabKeyDown = (event) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      if (isHistoryTab) {
        handleOpenDetails();
        detailsTabRef.current?.focus();
      } else {
        handleOpenHistory();
        historyTabRef.current?.focus();
      }
    } else if (event.key === 'Home') {
      event.preventDefault();
      handleOpenDetails();
      detailsTabRef.current?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      handleOpenHistory();
      historyTabRef.current?.focus();
    }
  };

  return (
    <div
      data-mobile-table-sheet={mobileTableSheet || undefined}
      className={
        'fixed inset-0 z-[1000] overflow-hidden flex justify-end transition-colors duration-300 ' +
        (isVisible
          ? 'bg-slate-900/45 backdrop-blur-[2px]'
          : 'bg-slate-900/0 pointer-events-none')
      }
      onClick={onClose}
    >
      <div
        ref={drawerPanelRef}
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

        {/* ---------- Header + Sticky Tabs ---------- */}
        <LotDrawerHeader
          lot={renderedLot}
          isReadOnly={isReadOnly}
          isEditingInfo={isEditingInfo}
          isHistoryTab={isHistoryTab}
          contactOk={contactOk}
          lat={lat}
          lng={lng}
          mobileTableSheet={mobileTableSheet}
          mobileCloseRef={mobileCloseRef}
          detailsTabRef={detailsTabRef}
          historyTabRef={historyTabRef}
          onClose={onClose}
          onOpenDetails={handleOpenDetails}
          onOpenHistory={handleOpenHistory}
          onUseSavedLot={onUseSavedLot}
          onTabKeyDown={handleTabKeyDown}
        />

        {/* ---------- Body ---------- */}
        <div
          ref={drawerBodyRef}
          id={isHistoryTab ? 'lot-panel-history' : 'lot-panel-details'}
          role="tabpanel"
          aria-labelledby={isHistoryTab ? 'lot-tab-history' : 'lot-tab-details'}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain [overflow-anchor:none] scroll-pt-4 bg-slate-50/60 px-4 pb-6 pt-4 sm:px-5 dark:bg-slate-950/30"
        >
          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
            >
              <span>{typeof error === 'string' ? error : 'Could not load lot details.'}</span>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-rose-300 bg-white px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-600 dark:border-rose-700 dark:bg-rose-900/60 dark:text-rose-100"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {isLoading ? (
            <div aria-busy="true" aria-label="Loading lot details" className="space-y-4">
              <div className="h-44 animate-pulse rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900" />
              <div className="h-36 animate-pulse rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900" />
            </div>
          ) : (
            <>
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
            <>
              <LotHarvestCard
                lot={renderedLot}
                planSummary={planSummary}
                planDateText={planText(renderedLot)}
                totalAreaHa={totalAreaHa}
                harvestedHa={harvestedHa}
                remainingHa={remainingHa}
                progressPct={progressPct}
                entries={entries}
                latestEntry={newestEntries[0] || null}
                tracker={tracker}
                formatDate={formatDate}
                isReadOnly={isReadOnly}
                isScheduleOpen={isScheduleOpen}
                onToggleSchedule={isScheduleOpen ? () => setIsScheduleOpen(false) : handleOpenSchedule}
                onOpenHistory={handleOpenHistory}
                onLogHarvestEntry={!isReadOnly ? () => { handleOpenHistory(); handleOpenCutForm(); } : undefined}
                scheduleFormNode={
                  !isReadOnly && isScheduleOpen ? (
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
                  ) : null
                }
              />

              <LotInfoSections
                lot={renderedLot}
                lat={lat}
                lng={lng}
                isReadOnly={isReadOnly}
                onEdit={!isReadOnly ? handleOpenDetailsEdit : undefined}
                lotPhotos={lotPhotos}
                onOpenFieldPhotos={onOpenFieldPhotos}
              />
            </>
          )}

          {isHistoryTab && !isEditingInfo && (
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                  {isHistoryTab ? 'Harvest log' : isReadOnly ? 'Latest harvest summary' : 'Daily harvest'}
                  {isHistoryTab && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {entries.length}
                    </span>
                  )}
                </h3>
                {!isReadOnly && !isCutFormOpen && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleOpenCutForm}
                      className={BTN_PRIMARY + ' min-h-11 px-3 text-xs'}
                    >
                      <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Log harvest entry
                    </button>
                  </div>
                )}
              </div>

              {isHistoryTab && <HarvestTrackerBanner tracker={tracker} today={today} onOverride={isReadOnly ? undefined : handleTrackerOverride} />}

              {!isHistoryTab && (
                <div className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  {!isReadOnly && <div className="flex flex-wrap items-end gap-2">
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
                  </div>}
                  <HarvestTrackerBanner tracker={tracker} today={today} reportDate={reportDate} hasDailyEntries={dailyEntries.length > 0}
                    onOverride={isReadOnly ? undefined : handleTrackerOverride} />
                  {dailyEntries.length > 0 ? (
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/30">
                      {isReadOnly && (
                        <div className="flex flex-wrap items-baseline justify-between gap-1 border-b border-slate-200 pb-2 dark:border-slate-700">
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Harvest date</span>
                          <time dateTime={reportDate} className="text-sm font-semibold text-slate-900 dark:text-white">{formatDate(reportDate)}</time>
                        </div>
                      )}
                      <dl className={isReadOnly ? 'grid grid-cols-2 gap-2 sm:grid-cols-3' : 'grid grid-cols-3 gap-2'}>
                        <HarvestMetric label="Area cut">{dailyArea === null ? (isReadOnly ? 'Not recorded' : '—') : `${dailyArea.toFixed(2)} ha`}</HarvestMetric>
                        <HarvestMetric label={isReadOnly ? 'Net cane weight' : 'Net cane'}>{dailyTons === null ? (isReadOnly ? 'Not recorded' : '—') : `${formatNumber(dailyTons, 3)} MT`}</HarvestMetric>
                        <HarvestMetric label={isReadOnly ? 'Sugar yield (LKG/TC)' : 'LKG/TC'}>{dailyRate === null ? (isReadOnly ? 'Not recorded' : '—') : formatNumber(dailyRate, 3)}</HarvestMetric>
                      </dl>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {dailyEntries.length} {dailyEntries.length === 1 ? 'entry' : 'entries'}
                        {entriesWithoutArea > 0 && ` · ${entriesWithoutArea} without a recorded area`}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600 dark:text-slate-300">{ongoing && reportDate === today
                      ? 'Waiting for the first weight log or manual entry for today.'
                      : isReadOnly ? 'No harvest has been recorded for this lot.' : `No harvest entries for ${formatDate(reportDate)}.`}</p>
                  )}
                </div>
              )}

              {!isReadOnly && isCutFormOpen && (
                <form
                  onSubmit={handleAddHarvestCut}
                  onChange={() => cutFormError && setCutFormError('')}
                  className={isTotalMode
                    ? 'space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-700 dark:bg-slate-800/40'
                    : 'space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/40'}
                >
                  <div className={isTotalMode ? 'space-y-2' : 'space-y-1'}>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">Log harvest entry</h4>
                    <div
                      role="group"
                      aria-label="Entry type"
                      className="flex gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-900"
                    >
                      {[['single', 'This harvest'], ['total', 'Running total from report']].map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          aria-pressed={entryMode === mode}
                          disabled={isSavingCut}
                          onClick={() => { setEntryMode(mode); setCutFormError(''); }}
                          className={`${ENTRY_MODE_CLASS} ${entryMode === mode
                            ? 'bg-white text-emerald-800 shadow-sm dark:bg-slate-700 dark:text-emerald-200'
                            : 'text-slate-600 hover:bg-white/60 dark:text-slate-300 dark:hover:bg-slate-800'}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <p id="cut-area-help" className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {isTotalMode
                        ? "Enter the report's cumulative totals. Only the difference is saved."
                        : 'If the report has no hectares for this lot, leave the area blank. Cane figures still count toward production without changing harvest progress.'}
                    </p>
                  </div>
                  <MillTicketScanner onRead={applyScannedTicket} />

                  {isTotalMode ? (
                    <div className="space-y-3.5">
                      <div>
                        <label
                          htmlFor="cut-total-tons"
                          className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          Total cane net tons so far
                        </label>
                        <input
                          ref={totalTonsInputRef}
                          id="cut-total-tons"
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          max={1e8}
                          required
                          autoFocus
                          disabled={isSavingCut}
                          aria-describedby="cut-total-preview"
                          placeholder={`Logged: ${formatNumber(loggedSummary.loggedTons, 3)} t`}
                          value={totalForm.totalTons}
                          onChange={(e) => setTotalForm((p) => ({ ...p, totalTons: e.target.value, scannedTons: false }))}
                          className={TOTAL_INPUT_BASE + ' h-12 text-base font-semibold tabular-nums'}
                        />
                        {totalForm.scannedTons && (
                          <p className="mt-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                            Scanned · please verify
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:items-start">
                        <div className="min-w-0">
                          <label
                            htmlFor="cut-total-lkg"
                            className="mb-1.5 flex flex-wrap items-baseline gap-x-1 text-xs font-semibold leading-4 text-slate-700 dark:text-slate-300 sm:min-h-[2rem] sm:content-end"
                          >
                            <span>Overall LKG/TC from report</span>
                            <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span>
                          </label>
                          <input
                            id="cut-total-lkg"
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0"
                            disabled={isSavingCut}
                            aria-describedby="cut-total-preview"
                            placeholder="e.g. 1.85"
                            value={totalForm.overallLkgTc}
                            onChange={(e) => setTotalForm((p) => ({ ...p, overallLkgTc: e.target.value, scannedRate: false }))}
                            className={TOTAL_INPUT_BASE + ' h-11 text-sm tabular-nums'}
                          />
                          {totalForm.scannedRate && (
                            <p className="mt-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                              Scanned · please verify
                            </p>
                          )}
                        </div>

                        <div className="min-w-0">
                          <label
                            htmlFor="cut-total-ha"
                            className="mb-1.5 flex flex-wrap items-baseline gap-x-1 text-xs font-semibold leading-4 text-slate-700 dark:text-slate-300 sm:min-h-[2rem] sm:content-end"
                          >
                            <span>Total hectares cut so far</span>
                            <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span>
                          </label>
                          <input
                            id="cut-total-ha"
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            disabled={isSavingCut}
                            aria-describedby="cut-area-help cut-total-preview"
                            placeholder={`Logged: ${loggedSummary.loggedHa.toFixed(2)} ha`}
                            value={totalForm.totalHa}
                            onChange={(e) => setTotalForm((p) => ({ ...p, totalHa: e.target.value }))}
                            className={TOTAL_INPUT_BASE + ' h-11 text-sm tabular-nums'}
                          />
                          {(showWholeLotChip || showHalfRemainingChip) && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {showWholeLotChip && (
                                <button
                                  type="button"
                                  disabled={totalAreaChipsDisabled}
                                  aria-label={totalAreaHa > 0
                                    ? `Set total hectares cut to whole lot, ${wholeLotTotalHa.toFixed(2)} hectares`
                                    : 'Whole lot area unavailable'}
                                  onClick={() => {
                                    setTotalForm((p) => ({ ...p, totalHa: wholeLotTotalHa.toFixed(2) }));
                                    setCutFormError('');
                                  }}
                                  className={TOTAL_AREA_CHIP_CLASS}
                                >
                                  {totalAreaHa > 0 ? `Whole lot · ${wholeLotTotalHa.toFixed(2)} ha` : 'Whole lot'}
                                </button>
                              )}
                              {showHalfRemainingChip && (
                                <button
                                  type="button"
                                  disabled={totalAreaChipsDisabled}
                                  aria-label={totalAreaHa > 0
                                    ? `Set total hectares cut to half of remaining, ${halfRemainingTotalHa.toFixed(2)} hectares`
                                    : 'Half of remaining area unavailable'}
                                  onClick={() => {
                                    setTotalForm((p) => ({ ...p, totalHa: halfRemainingTotalHa.toFixed(2) }));
                                    setCutFormError('');
                                  }}
                                  className={TOTAL_AREA_CHIP_CLASS}
                                >
                                  {totalAreaHa > 0 ? `Half of remaining · ${halfRemainingTotalHa.toFixed(2)} ha` : 'Half of remaining'}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <HarvestRunningTotalPreview
                        reported={totalForm}
                        logged={loggedSummary}
                        derived={totalDerived}
                        remainingHa={remainingHa}
                        extraErrors={totalInputErrors}
                        disabled={isSavingCut}
                        showManual={showManualLkgTc}
                        manualValue={totalForm.manualLkgTc}
                        manualInvalid={manualLkgTcInvalid}
                        onManualChange={(e) => setTotalForm((p) => ({ ...p, manualLkgTc: e.target.value }))}
                        inputClassName={TOTAL_INPUT_BASE + ' h-11 text-sm tabular-nums aria-invalid:border-rose-500'}
                      />

                      <div>
                        <label
                          htmlFor="cut-date"
                          className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          Harvest date
                        </label>
                        <input
                          id="cut-date"
                          type="date"
                          required
                          max={today}
                          disabled={isSavingCut}
                          aria-describedby="cut-date-help"
                          value={cutForm.date}
                          onChange={(e) => setCutForm((p) => ({ ...p, date: e.target.value }))}
                          className={TOTAL_INPUT_BASE + ' h-11 min-w-0 text-sm'}
                        />
                        <p id="cut-date-help" className="mt-1.5 text-xs leading-snug text-slate-600 dark:text-slate-300">
                          Enter the day the cane was harvested.
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor="cut-notes"
                          className="mb-1.5 flex flex-wrap items-baseline gap-x-1 text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          <span>Notes</span>
                          <span className="font-normal text-slate-500 dark:text-slate-400">(optional)</span>
                        </label>
                        <input
                          id="cut-notes"
                          type="text"
                          disabled={isSavingCut}
                          placeholder="e.g. Field 31, delivery reference"
                          value={cutForm.notes}
                          onChange={(e) => setCutForm((p) => ({ ...p, notes: e.target.value }))}
                          className={TOTAL_INPUT_BASE + ' h-11 text-sm'}
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid gap-2.5 min-[400px]:grid-cols-2">
                        <Field id="cut-date" label="Harvest date">
                          <input
                            id="cut-date"
                            type="date"
                            required
                            max={today}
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

                      <div className="grid gap-2.5 min-[400px]:grid-cols-2">
                        <Field id="cut-tons" label="Cane net tons" optional>
                          <input
                            id="cut-tons"
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0"
                            max={1e8}
                            placeholder="e.g. 13.400"
                            value={cutForm.tonsNetCane}
                            onChange={(e) => setCutForm((p) => ({ ...p, tonsNetCane: e.target.value, scannedTons: false }))}
                            className={INPUT_CLASS + ' h-10 text-xs tabular-nums'}
                          />
                          {cutForm.scannedTons && <p className="mt-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-300">Scanned · please verify</p>}
                        </Field>
                        <div className="min-w-0 space-y-1.5">
                          <Field id="cut-lkg-0" label="LKG/TC" optional>
                            <div className="space-y-1.5">
                              {cutForm.millRates.map((value, index) => (
                                <div key={index} className="flex items-center gap-1.5">
                                  <input
                                    id={`cut-lkg-${index}`}
                                    aria-label={index > 0 ? `LKG/TC reading ${index + 1}` : undefined}
                                    aria-describedby={production.invalidRateIndex === index ? 'cut-lkg-help cut-lkg-error' : 'cut-lkg-help'}
                                    aria-invalid={production.invalidRateIndex === index}
                                    autoFocus={index > 0}
                                    type="text"
                                    inputMode={index === 0 ? 'text' : 'decimal'}
                                    maxLength={200}
                                    placeholder={index === 0 ? 'e.g. 1.60, 1.40' : 'e.g. 1.40'}
                                    value={value}
                                    onChange={(event) => {
                                      const nextValue = event.target.value;
                                      setCutForm((current) => ({ ...current, scannedRate: false, millRates: current.millRates.map((rate, position) =>
                                        position === index ? nextValue : rate) }));
                                    }}
                                    className={INPUT_CLASS + ' h-10 min-w-0 text-xs tabular-nums aria-invalid:border-rose-500'}
                                  />
                                  {index > 0 && <button
                                    type="button"
                                    aria-label={`Remove LKG/TC reading ${index + 1}`}
                                    title="Remove reading"
                                    onClick={() => setCutForm((current) => ({ ...current, millRates: current.millRates.filter((_, position) => position !== index) }))}
                                    className={AREA_PRESET_CLASS + ' px-2'}
                                  ><X className="h-3.5 w-3.5" aria-hidden="true" /></button>}
                                </div>
                              ))}
                            </div>
                          </Field>
                          <p id="cut-lkg-help" className="text-[11px] text-slate-600 dark:text-slate-300">Separate readings with commas or add a field.</p>
                          {cutForm.scannedRate && <p className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">Scanned · please verify</p>}
                          {production.invalidRateIndex >= 0 && (
                            <p id="cut-lkg-error" className="text-xs font-medium text-rose-700 dark:text-rose-300">Enter non-negative numbers such as 1.60, 1.40.</p>
                          )}
                          {production.averageRate !== null && production.rateCount > 1 && (
                            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                              Average {formatNumber(production.averageRate, 4)} LKG/TC · {production.rateCount} readings
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => setCutForm((current) => ({ ...current, millRates: [...current.millRates, ''] }))}
                            className={AREA_PRESET_CLASS + ' inline-flex items-center gap-1 text-emerald-800 dark:text-emerald-200'}
                          ><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add another LKG/TC</button>
                        </div>
                      </div>

                      <ProductionSummary {...production} />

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
                    </>
                  )}

                  {cutFormError && (
                    <p role="alert" className="text-xs font-medium text-rose-700 dark:text-rose-300">
                      {cutFormError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isSavingCut}
                      onClick={() => setIsCutFormOpen(false)}
                      className={`${isTotalMode ? 'min-h-[44px]' : 'min-h-10'} px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-60`}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingCut || (isTotalMode && totalHasErrors)}
                      aria-busy={isSavingCut}
                      className={`${isTotalMode ? 'min-h-[44px]' : 'min-h-10'} px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs inline-flex items-center gap-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-emerald-700`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {isSavingCut
                          ? 'Saving…'
                          : isTotalMode
                            ? 'Save entry from total'
                            : hasCutArea
                              ? 'Save harvest cut'
                              : 'Save production entry'}
                      </span>
                    </button>
                  </div>
                </form>
              )}
              {isHistoryTab && (newestEntries.length > 0 ? (
                <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/60 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-800/30">
                  {newestEntries.map((entry) => {
                    const isFromReportTotal = entry.source === 'inspector_total';
                    const recheckReason = recheck.reasons.get(entry.id) || null;
                    const reportTotalParts = [];
                    if (isFromReportTotal) {
                      if (hasNumber(entry.rawReported?.totalTons)) {
                        reportTotalParts.push(`Report total ${formatNumber(entry.rawReported.totalTons, 3)} t`);
                      }
                      if (hasNumber(entry.tonsNetCane)) {
                        reportTotalParts.push(
                          `${reportTotalParts.length ? 'added' : 'Added'} ${formatNumber(entry.tonsNetCane, 3)} t`
                        );
                      }
                    }

                    return (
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
                          {(isFromReportTotal || recheckReason) && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              {isFromReportTotal && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/90 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-700/80 dark:text-slate-100">
                                  <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  From report total
                                </span>
                              )}
                              {recheckReason && (
                                <span
                                  role="status"
                                  aria-label={`Recheck: ${recheckReason}`}
                                  title={recheckReason}
                                  className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200"
                                >
                                  <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  Recheck
                                </span>
                              )}
                            </div>
                          )}
                          {reportTotalParts.length > 0 && (
                            <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums break-words">
                              {reportTotalParts.join(' · ')}
                            </p>
                          )}
                          {recheckReason && (
                            <p className="mt-0.5 text-[11px] leading-snug text-amber-900 dark:text-amber-200 break-words">
                              {recheckReason}
                            </p>
                          )}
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
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-300">{ongoing
                  ? 'Harvest is marked as ongoing. Waiting for the first weight log or manual entry.'
                  : 'No harvest entries yet.'}</p>
              ))}
              {!isHistoryTab && entries.length > 0 && (
                <button
                  type="button"
                  onClick={handleOpenHistory}
                  className={isReadOnly ? BTN_PRIMARY + ' min-h-11 w-full' : 'min-h-9 rounded text-xs font-semibold text-emerald-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-400'}
                >
                  View harvest log ({entries.length})
                </button>
              )}
            </section>
          )}

          {/* Details: edit */}
          {!isReadOnly && activeTab === 'overview' && isEditingInfo && (
            <form id="lot-edit-form" onSubmit={handleSaveInfoSubmit} className="space-y-4">
              <Section title="Planter" icon={User}>
                <div className="px-4 pb-4 pt-2 space-y-3.5">
                  <Field id="lot-planter" label="Planter name">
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
                  <Field id="lot-milling-destination" label="Milling Destination">
                    <select
                      id="lot-milling-destination"
                      value={editForm.millingDestination}
                      onChange={setField('millingDestination')}
                      className={INPUT_CLASS}
                    >
                      <option value="">Not specified</option>
                      {MILLING_DESTINATIONS.map((destination) => (
                        <option key={destination} value={destination}>{destination}</option>
                      ))}
                    </select>
                  </Field>
                </div>
              </Section>

              <Section title="Location" icon={MapPin}>
                <div className="px-4 pb-4 pt-2 space-y-3.5">
                  {geometryLocked && (
                    <p id="lot-location-lock" className="flex items-start gap-2 rounded-lg bg-slate-100 p-2.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span><strong className="block">Location and field area locked</strong>Reset the parcel cuts on the map to edit its location or area.</span>
                    </p>
                  )}
                  <Field id="lot-hacienda" label="Hacienda">
                    <input
                      id="lot-hacienda"
                      type="text"
                      disabled={geometryLocked}
                      aria-describedby={geometryLocked ? 'lot-location-lock' : undefined}
                      required
                      placeholder="e.g. Hda. Santa Maria"
                      value={editForm.hacienda}
                      onChange={setField('hacienda')}
                      className={LOCATION_INPUT}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field id="lot-barangay" label="Barangay">
                      <input
                        id="lot-barangay"
                        type="text"
                        disabled={geometryLocked}
                        aria-describedby={geometryLocked ? 'lot-location-lock' : undefined}
                        required
                        placeholder="e.g. Brgy. Guimbala-on"
                        value={editForm.barangay}
                        onChange={setField('barangay')}
                        className={LOCATION_INPUT}
                      />
                    </Field>
                    <Field id="lot-city" label="City or municipality">
                      <input
                        id="lot-city"
                        type="text"
                        disabled={geometryLocked}
                        aria-describedby={geometryLocked ? 'lot-location-lock' : undefined}
                        required
                        placeholder="e.g. Silay City"
                        value={editForm.city}
                        onChange={setField('city')}
                        className={LOCATION_INPUT}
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
                        aria-describedby={geometryLocked ? 'lot-location-lock' : undefined}
                        required
                        value={editForm.latitude}
                        onChange={setField('latitude')}
                        className={LOCATION_INPUT + ' font-mono tabular-nums'}
                      />
                    </Field>
                    <Field id="lot-lng" label="Longitude">
                      <input
                        id="lot-lng"
                        type="number"
                        step="0.000001"
                        disabled={geometryLocked}
                        aria-describedby={geometryLocked ? 'lot-location-lock' : undefined}
                        required
                        value={editForm.longitude}
                        onChange={setField('longitude')}
                        className={LOCATION_INPUT + ' font-mono tabular-nums'}
                      />
                    </Field>
                  </div>
                  {!geometryLocked && (coordsChanged ? (
                    <p className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] leading-snug text-amber-800">
                      The field outline on the map will be redrawn as a simple shape around
                      this new point.
                    </p>
                  ) : (
                    <p className="text-[11px] leading-snug text-slate-500">
                      Only change the coordinates if the field was placed in the wrong spot.
                    </p>
                  ))}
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
                      className={LOCATION_INPUT + ' tabular-nums'}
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

            </>
          )}
        </div>

        {/* ---------- Footer ---------- */}
        <footer className={`shrink-0 border-t border-slate-200 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 dark:border-slate-800 ${isReadOnly
          ? 'bg-slate-50/80 backdrop-blur-sm dark:bg-slate-950/80'
          : 'bg-white dark:bg-slate-900'}`}>
          {isReadOnly ? (
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium leading-snug text-slate-600 dark:text-slate-300">
                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                Read-only account — editing is disabled
              </span>
              <button type="button" onClick={onClose} className={BTN_SECONDARY + ' min-h-11 shrink-0 sm:hidden'}>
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

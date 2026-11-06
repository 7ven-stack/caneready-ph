import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Phone,
  MapPin,
  Pencil,
  CalendarClock,
  Users,
  List,
} from 'lucide-react';
import { getStatusStyles, harvestPickerFromLot, harvestPayloadFromPicker } from '../utils/caneCalculations';
import HarvestDatePicker from './HarvestDatePicker.jsx';

function WeekTag() {
  return (
    <span className="ml-1 align-middle inline-flex items-center px-1.5 py-px rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
      Week
    </span>
  );
}

function hasNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}

function formatNumber(value, maxDecimals = 2) {
  return Number(value).toLocaleString('en-PH', { maximumFractionDigits: maxDecimals });
}

const MOBILE_INITIAL_STEP = 15;

export default function PlanterTableView({
  lots = [],
  onSelectLot,
  onEditLot,
  onQuickScheduleCut,
  onBulkScheduleHarvest,
  onMergeLots,
  density = 'compact',
  pageSize = 'ALL',
  onPageSizeChange,
  isReadOnly = false,
}) {
  const [sortCol, setSortCol] = useState(null);
  const [sortDir, setSortDir] = useState('asc');
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkPlan, setBulkPlan] = useState(() => harvestPickerFromLot(null));
  const [bulkNotes, setBulkNotes] = useState('Planter group harvest schedule');
  const [currentPage, setCurrentPage] = useState(1);

  const [mobileLayout, setMobileLayout] = useState('compact');
  const [expandedPlanters, setExpandedPlanters] = useState({});
  const [mobileLimit, setMobileLimit] = useState(MOBILE_INITIAL_STEP);

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => lots.some((l) => l.id === id)));
  }, [lots]);

  useEffect(() => {
    if (isReadOnly) setSelectedIds([]);
  }, [isReadOnly]);

  useEffect(() => {
    setMobileLimit(MOBILE_INITIAL_STEP);
  }, [lots.length, sortCol, sortDir]);

  const handleSortHeader = (col) => {
    if (sortCol === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
  };

  const sortedLots = useMemo(() => {
    if (!sortCol) return lots;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...lots].sort((a, b) => {
      if (sortCol === 'id') return a.id.localeCompare(b.id) * dir;
      if (sortCol === 'planter') return a.planter.localeCompare(b.planter) * dir;
      if (sortCol === 'association')
        return String(a.association || '').localeCompare(String(b.association || '')) * dir;
      if (sortCol === 'location')
        return String(a.hacienda || '').localeCompare(String(b.hacienda || '')) * dir;
      if (sortCol === 'area') return ((a.areaHa || 0) - (b.areaHa || 0)) * dir;
      if (sortCol === 'progress')
        return ((Number(a.harvestProgress) || 0) - (Number(b.harvestProgress) || 0)) * dir;
      if (sortCol === 'tonsNetCane') {
        const valA = a.tonsNetCane ?? a.tons_net_cane;
        const valB = b.tonsNetCane ?? b.tons_net_cane;
        const nA = hasNumber(valA) ? Number(valA) : -1;
        const nB = hasNumber(valB) ? Number(valB) : -1;
        return (nA - nB) * dir;
      }
      if (sortCol === 'lkgTc') {
        const valA = a.lkgTc ?? a.lkg_tc;
        const valB = b.lkgTc ?? b.lkg_tc;
        const nA = hasNumber(valA) ? Number(valA) : -1;
        const nB = hasNumber(valB) ? Number(valB) : -1;
        return (nA - nB) * dir;
      }
      if (sortCol === 'harvestDate') {
        const dA = a.plannedHarvestDate || '9999-12-31';
        const dB = b.plannedHarvestDate || '9999-12-31';
        return dA.localeCompare(dB) * dir;
      }
      if (sortCol === 'status')
        return ((a.statusPriority || 4) - (b.statusPriority || 4)) * dir;
      return 0;
    });
  }, [lots, sortCol, sortDir]);

  const totalPages =
    pageSize === 'ALL' ? 1 : Math.max(1, Math.ceil(sortedLots.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const visibleLots =
    pageSize === 'ALL'
      ? sortedLots
      : sortedLots.slice((safePage - 1) * pageSize, safePage * pageSize);

  const mobileLots =
    pageSize === 'ALL' ? visibleLots.slice(0, mobileLimit) : visibleLots;
  const remainingMobileLots =
    pageSize === 'ALL' ? Math.max(0, visibleLots.length - mobileLimit) : 0;

  const planterGroups = useMemo(() => {
    const map = new Map();
    for (const lot of visibleLots) {
      const key = (lot.planter || 'Unknown Planter').trim();
      if (!map.has(key)) {
        map.set(key, {
          planter: key,
          association: lot.association,
          contactNumber: lot.contactNumber,
          lots: [],
          totalHa: 0,
          cutHa: 0,
          topLot: lot,
        });
      }
      const g = map.get(key);
      g.lots.push(lot);
      g.totalHa += Number(lot.areaHa) || 0;
      g.cutHa += Number(lot.harvestedAreaHa) || 0;
      if ((lot.statusPriority ?? 99) < (g.topLot.statusPriority ?? 99)) {
        g.topLot = lot;
      }
    }
    return Array.from(map.values());
  }, [visibleLots]);

  const allVisibleSelected =
    visibleLots.length > 0 &&
    visibleLots.every((l) => selectedIds.includes(l.id));

  const toggleSelectAllVisible = () => {
    if (isReadOnly) return;
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleLots.map((l) => l.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...visibleLots.map((l) => l.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleRowSelection = (lotId) => {
    if (isReadOnly) return;
    setSelectedIds((prev) =>
      prev.includes(lotId)
        ? prev.filter((id) => id !== lotId)
        : [...prev, lotId]
    );
  };

  const handleApplyBulkDate = (e) => {
    e.preventDefault();
    if (isReadOnly || selectedIds.length === 0 || !onBulkScheduleHarvest) return;
    const harvest = harvestPayloadFromPicker(bulkPlan);
    if (!harvest.scheduledDate) return;
    onBulkScheduleHarvest(selectedIds, {
      scheduledDate: harvest.scheduledDate,
      precision: harvest.precision,
      week: harvest.week,
      notes: bulkNotes,
    });
    setSelectedIds([]);
  };

  const isCompact = density === 'compact';
  const cellPad = isCompact ? 'py-2 px-2.5' : 'py-3 px-3';

  const renderSortIcon = (col) => {
    if (sortCol !== col)
      return (
        <ArrowUpDown className="w-3 h-3 opacity-25 group-hover:opacity-60 transition-opacity" />
      );
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
    ) : (
      <ArrowDown className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
    );
  };

  if (lots.length === 0) {
    return (
      <div className="lg:flex-1 lg:min-h-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 lg:p-12 flex flex-col items-center justify-center text-center">
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          No planter lots match your current filters.
        </p>
        <p className="text-xs text-slate-400 mt-1">
          Try clearing your search query or switching the status filter above.
        </p>
      </div>
    );
  }

  const visibleHa = visibleLots.reduce((sum, l) => sum + (Number(l.areaHa) || 0), 0);

  const renderCompactMobileCard = (lot, hidePlanterHeader = false) => {
    const styles = getStatusStyles(lot.status);
    const isChecked = !isReadOnly && selectedIds.includes(lot.id);
    const hasContact =
      lot.contactNumber &&
      String(lot.contactNumber).trim() !== '' &&
      String(lot.contactNumber).toLowerCase() !== 'not provided';
    const tonsVal = lot.tonsNetCane ?? lot.tons_net_cane;
    const lkgVal = lot.lkgTc ?? lot.lkg_tc;
    const hasTons = hasNumber(tonsVal);
    const hasLkg = hasNumber(lkgVal);
    const prog = Number(lot.harvestProgress) || 0;
    const cutHa = Number(lot.harvestedAreaHa) || 0;

    const statusText = String(lot.status || '');
    const timelineTone = /due|ready/i.test(statusText)
      ? 'text-emerald-600 dark:text-emerald-400'
      : /upcoming|partial/i.test(statusText)
      ? 'text-amber-600 dark:text-amber-400'
      : /later|planned/i.test(statusText)
      ? 'text-sky-600 dark:text-sky-400'
      : 'text-slate-500 dark:text-slate-400';

    return (
      <li
        key={lot.id}
        onClick={() => onSelectLot(lot)}
        className={
          'relative overflow-hidden rounded-xl border shadow-2xs cursor-pointer transition-all active:scale-[0.995] ' +
          (isChecked
            ? 'border-emerald-500/70 ring-1 ring-emerald-500/20 bg-emerald-50/40 dark:bg-emerald-950/25'
            : 'border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900')
        }
      >
        <span aria-hidden="true" className={'absolute left-0 inset-y-0 w-1 ' + styles.dot} />

        <div className="pl-3.5 pr-3 py-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {!isReadOnly && (
                <div
                  className="p-1.5 -m-1.5 shrink-0"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleRowSelection(lot.id);
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => {}}
                    aria-label={'Select ' + lot.id}
                    className="block w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                </div>
              )}

              <div className="min-w-0 flex-1">
                {!hidePlanterHeader ? (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white text-[14px] leading-tight truncate">
                      {lot.planter}
                    </span>
                    <span className="shrink-0 font-mono text-[10.5px] font-semibold px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700">
                      {lot.id}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[11px] font-bold px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      {lot.id}
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100 text-[13px] truncate">
                      {lot.hacienda}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={
                  'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ' +
                  styles.badge
                }
              >
                <span className={'w-1.5 h-1.5 rounded-full ' + styles.dot} />
                {lot.statusBadgeLabel || lot.status}
              </span>

              {hasContact && !hidePlanterHeader && (
                <a
                  href={'tel:' + String(lot.contactNumber).replace(/[^\d+]/g, '')}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={'Call ' + lot.planter}
                  title={String(lot.contactNumber)}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-full text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 active:bg-emerald-100"
                >
                  <Phone className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11.5px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-1 min-w-0 truncate">
              <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
              <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
                {hidePlanterHeader ? `${lot.barangay}, ${lot.city}` : `${lot.hacienda} · ${lot.barangay}, ${lot.city}`}
              </span>
            </div>
            {lot.association && (
              <span className="shrink-0 text-[10.5px] font-semibold text-slate-400 dark:text-slate-500">
                {lot.association}
              </span>
            )}
          </div>

          {prog > 0 && (
            <div className="pt-1 space-y-1">
              <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  style={{ width: `${Math.min(100, prog)}%` }}
                  className={prog >= 100 ? 'h-full bg-slate-500' : 'h-full bg-gradient-to-r from-emerald-500 to-amber-500'}
                />
              </div>
              <div className="flex items-center justify-between text-[10.5px] font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                <span>{cutHa.toFixed(2)} / {Number(lot.areaHa).toFixed(2)} ha cut ({prog}%)</span>
                <span>{(Number(lot.areaHa) - cutHa).toFixed(2)} ha left</span>
              </div>
            </div>
          )}

          <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] tabular-nums">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-extrabold text-slate-900 dark:text-white text-[13.5px]">
                {Number(lot.areaHa).toFixed(2)}{' '}
                <span className="text-[10.5px] font-semibold text-slate-500">ha</span>
              </span>

              {hasTons && (
                <span className="text-[11.5px] font-bold text-slate-700 dark:text-slate-200">
                  {formatNumber(tonsVal, 2)}{' '}
                  <span className="text-[10px] font-normal text-slate-400">MT</span>
                </span>
              )}

              {hasLkg && (
                <span className="text-[11.5px] font-bold text-slate-700 dark:text-slate-200">
                  <span className="text-[10px] font-normal text-slate-400">LKG </span>
                  {formatNumber(lkgVal, 3)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              {lot.plannedHarvestDate ? (
                <div className="text-right leading-tight">
                  <span className="font-bold text-slate-900 dark:text-white text-[12px]">
                    {lot.harvestPrecision === 'week' ? lot.formattedHarvestDate : lot.plannedHarvestDate}
                  </span>
                  {lot.harvestPrecision === 'week' && <WeekTag />}
                  {lot.harvestTimelineLabel && (
                    <span className={'ml-1.5 text-[10.5px] font-semibold ' + timelineTone}>
                      • {lot.harvestTimelineLabel}
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-[11px] font-medium text-slate-400">Unscheduled</span>
              )}

              {!isReadOnly && (
                <div className="inline-flex items-center gap-1 pl-1" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => onQuickScheduleCut && onQuickScheduleCut(lot)}
                    title={lot.plannedHarvestDate ? 'Reschedule' : 'Set Harvest Date'}
                    className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditLot && onEditLot(lot)}
                    title="Edit Lot"
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </li>
    );
  };

  return (
    <div className="shrink-0 lg:shrink lg:flex-1 lg:min-h-0 flex flex-col gap-2">
      {!isReadOnly && selectedIds.length > 0 && (
        <form
          onSubmit={handleApplyBulkDate}
          className="sticky top-0 z-30 lg:static shrink-0 bg-slate-900 dark:bg-slate-950 text-white rounded-xl px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs shadow-md border border-slate-800"
        >
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-emerald-600 text-white font-bold text-[11px]">
              {selectedIds.length} selected
            </span>
            <span className="hidden sm:inline font-medium text-slate-200">
              Assign batch harvest schedule
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
            <div className="inline-flex flex-wrap items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Harvest</span>
              <HarvestDatePicker
                variant="bar"
                idPrefix="bulk"
                value={bulkPlan}
                onChange={setBulkPlan}
              />
            </div>
            <div className="hidden sm:inline-flex items-center gap-1.5">
              <span className="text-slate-400 text-[11px]">Notes</span>
              <input
                type="text"
                placeholder="Optional remarks..."
                value={bulkNotes}
                onChange={(e) => setBulkNotes(e.target.value)}
                className="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-white font-medium focus:outline-none focus:border-emerald-500 w-44"
              />
            </div>
            <button
              type="submit"
              className="flex-1 sm:flex-none px-3 py-2 sm:py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors"
            >
              Apply Date
            </button>
            {selectedIds.length >= 2 && onMergeLots && (
              <button
                type="button"
                onClick={() => {
                  onMergeLots(selectedIds, selectedIds[0]);
                  setSelectedIds([]);
                }}
                className="flex-1 sm:flex-none px-3 py-2 sm:py-1 rounded-md bg-violet-600 hover:bg-violet-500 text-white font-semibold transition-colors shadow-2xs"
              >
                Merge {selectedIds.length} Fields
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-2 sm:py-1 rounded-md hover:bg-slate-800 text-slate-300 font-medium transition-colors"
            >
              Clear
            </button>
          </div>
        </form>
      )}

      <div className="shrink-0 lg:shrink lg:flex-1 lg:min-h-0 flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="lg:hidden">
          <div className="sticky top-0 z-20 flex items-center justify-between gap-2 px-3.5 py-2 bg-slate-50/95 dark:bg-slate-800/95 backdrop-blur-xs border-b border-slate-200/80 dark:border-slate-800 text-[12px]">
            <div className="flex items-center gap-2.5">
              {!isReadOnly && (
                <label className="flex items-center gap-2 font-semibold text-slate-600 dark:text-slate-300 select-none cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                  <span>All</span>
                </label>
              )}
              <span className="tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                {visibleLots.length} lots · {formatNumber(visibleHa, 2)} ha
              </span>
            </div>

            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setMobileLayout('compact')}
                className={
                  'inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors ' +
                  (mobileLayout === 'compact'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-500 dark:text-slate-400')
                }
              >
                <List className="w-3 h-3" />
                <span>Compact</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileLayout('grouped')}
                className={
                  'inline-flex items-center gap-1 px-2 py-1 rounded-md transition-colors ' +
                  (mobileLayout === 'grouped'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-500 dark:text-slate-400')
                }
              >
                <Users className="w-3 h-3" />
                <span>By Planter ({planterGroups.length})</span>
              </button>
            </div>
          </div>

          {mobileLayout === 'compact' && (
            <>
              <ul className="p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2 bg-slate-50/70 dark:bg-slate-950/30">
                {mobileLots.map((lot) => renderCompactMobileCard(lot, false))}
              </ul>

              {remainingMobileLots > 0 && (
                <div className="p-3 bg-slate-50/70 dark:bg-slate-950/30 border-t border-slate-200/60 dark:border-slate-800 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileLimit((prev) => prev + MOBILE_INITIAL_STEP)}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-colors"
                  >
                    Show {Math.min(MOBILE_INITIAL_STEP, remainingMobileLots)} More ({remainingMobileLots} left)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileLimit(visibleLots.length)}
                    className="py-2.5 px-3.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs"
                  >
                    Show All
                  </button>
                </div>
              )}
            </>
          )}

          {mobileLayout === 'grouped' && (
            <ul className="p-2.5 space-y-2 bg-slate-50/70 dark:bg-slate-950/30">
              {planterGroups.map((group) => {
                const isOpen = Boolean(expandedPlanters[group.planter]);
                const topStyles = getStatusStyles(group.topLot.status);
                const hasContact =
                  group.contactNumber &&
                  String(group.contactNumber).trim() !== '' &&
                  String(group.contactNumber).toLowerCase() !== 'not provided';

                return (
                  <li
                    key={group.planter}
                    className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs"
                  >
                    <div
                      onClick={() => {
                        if (group.lots.length === 1) {
                          onSelectLot(group.lots[0]);
                        } else {
                          setExpandedPlanters((prev) => ({
                            ...prev,
                            [group.planter]: !prev[group.planter],
                          }));
                        }
                      }}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer active:bg-slate-50 dark:active:bg-slate-800/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-white text-[14px] truncate">
                            {group.planter}
                          </span>
                          <span className="shrink-0 px-1.5 py-0.2 rounded-full text-[10.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 tabular-nums">
                            {group.lots.length} {group.lots.length === 1 ? 'lot' : 'lots'}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">
                            {formatNumber(group.totalHa, 2)} ha total
                          </span>
                          {group.cutHa > 0 && (
                            <span className="font-bold text-amber-700 dark:text-amber-400">
                              • {formatNumber(group.cutHa, 2)} ha cut
                            </span>
                          )}
                          {group.association && <span>• {group.association}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={
                            'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ' +
                            topStyles.badge
                          }
                        >
                          <span className={'w-1.5 h-1.5 rounded-full ' + topStyles.dot} />
                          {group.topLot.statusBadgeLabel || group.topLot.status}
                        </span>

                        {hasContact && (
                          <a
                            href={'tel:' + String(group.contactNumber).replace(/[^\d+]/g, '')}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center justify-center w-7 h-7 rounded-full text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70"
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </a>
                        )}

                        {group.lots.length > 1 && (
                          <ChevronDown
                            className={
                              'w-4 h-4 text-slate-400 transition-transform ' +
                              (isOpen ? 'rotate-180 text-emerald-600' : '')
                            }
                          />
                        )}
                      </div>
                    </div>

                    {isOpen && group.lots.length > 1 && (
                      <ul className="p-2 pt-1 space-y-1.5 bg-slate-50/80 dark:bg-slate-950/50 border-t border-slate-100 dark:border-slate-800">
                        {group.lots.map((lot) => renderCompactMobileCard(lot, true))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Desktop Table View with Dedicated Harvest Progress Column */}
        <div className="hidden lg:block flex-1 min-h-0 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-800 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-[0_1px_0_0_rgba(51,65,85,1)] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 select-none">
              <tr>
                {!isReadOnly && (
                  <th className={cellPad + ' w-9 text-center'}>
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                    />
                  </th>
                )}
                <th
                  onClick={() => handleSortHeader('id')}
                  className={cellPad + ' w-24 group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Lot ID</span>
                    {renderSortIcon('id')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('planter')}
                  className={cellPad + ' group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Planter & Contact</span>
                    {renderSortIcon('planter')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('association')}
                  className={cellPad + ' w-20 group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Assoc.</span>
                    {renderSortIcon('association')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('location')}
                  className={cellPad + ' group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Hacienda & Location</span>
                    {renderSortIcon('location')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('area')}
                  className={cellPad + ' w-24 text-right group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center justify-end gap-1 w-full">
                    <span>Hectarage</span>
                    {renderSortIcon('area')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('progress')}
                  className={cellPad + ' w-36 group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Harvest Progress</span>
                    {renderSortIcon('progress')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('tonsNetCane')}
                  className={cellPad + ' w-24 text-right group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center justify-end gap-1 w-full">
                    <span>Net Cane</span>
                    {renderSortIcon('tonsNetCane')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('lkgTc')}
                  className={cellPad + ' w-20 text-right group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center justify-end gap-1 w-full">
                    <span>LKG/TC</span>
                    {renderSortIcon('lkgTc')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('harvestDate')}
                  className={cellPad + ' w-36 group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Harvest Date</span>
                    {renderSortIcon('harvestDate')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('status')}
                  className={cellPad + ' w-32 group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Status</span>
                    {renderSortIcon('status')}
                  </div>
                </th>
                {!isReadOnly && (
                  <th className={cellPad + ' text-right w-36 whitespace-nowrap'}>Actions</th>
                )}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {visibleLots.map((lot) => {
                const styles = getStatusStyles(lot.status);
                const isChecked = !isReadOnly && selectedIds.includes(lot.id);
                const hasContact =
                  lot.contactNumber &&
                  String(lot.contactNumber).trim() !== '' &&
                  String(lot.contactNumber).toLowerCase() !== 'not provided';
                const tonsVal = lot.tonsNetCane ?? lot.tons_net_cane;
                const lkgVal = lot.lkgTc ?? lot.lkg_tc;
                const hasTons = hasNumber(tonsVal);
                const hasLkg = hasNumber(lkgVal);
                const prog = Number(lot.harvestProgress) || 0;
                const cutHa = Number(lot.harvestedAreaHa) || 0;

                return (
                  <tr
                    key={lot.id}
                    onClick={() => onSelectLot(lot)}
                    className={
                      'group transition-colors cursor-pointer ' +
                      (isChecked
                        ? 'bg-emerald-50/60 dark:bg-emerald-950/25'
                        : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/40')
                    }
                  >
                    {!isReadOnly && (
                      <td
                        className={cellPad + ' text-center'}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleRowSelection(lot.id);
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                      </td>
                    )}

                    <td className={cellPad + ' whitespace-nowrap'}>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md font-mono font-semibold text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                        {lot.id}
                      </span>
                    </td>

                    <td className={cellPad + ' whitespace-nowrap'}>
                      <div className="font-semibold text-slate-900 dark:text-white text-[13px] leading-tight">
                        {lot.planter}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                        {hasContact ? lot.contactNumber : <span className="font-sans text-slate-400 dark:text-slate-600">—</span>}
                      </div>
                    </td>

                    <td className={cellPad + ' whitespace-nowrap'}>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700">
                        {lot.association || '—'}
                      </span>
                    </td>

                    <td className={cellPad + ' whitespace-nowrap'}>
                      <div className="font-semibold text-slate-800 dark:text-slate-100 text-[12.5px] leading-tight">
                        {lot.hacienda}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {lot.barangay},{' '}
                        <span className="font-medium text-slate-600 dark:text-slate-300">
                          {lot.city}
                        </span>
                      </div>
                    </td>

                    <td className={cellPad + ' text-right whitespace-nowrap tabular-nums'}>
                      <div className="text-[13px] font-bold text-slate-900 dark:text-white leading-tight">
                        {Number(lot.areaHa).toFixed(2)}{' '}
                        <span className="text-[11px] font-medium text-slate-500">ha</span>
                      </div>
                    </td>

                    {/* Dedicated Harvest Progress Column */}
                    <td className={cellPad + ' whitespace-nowrap tabular-nums'}>
                      {prog > 0 ? (
                        <div className="w-32 space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-bold">
                            <span className="text-amber-700 dark:text-amber-400">
                              {prog}% cut
                            </span>
                            <span className="text-slate-600 dark:text-slate-300 font-mono text-[10.5px]">
                              {cutHa.toFixed(2)}/{Number(lot.areaHa).toFixed(2)} ha
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                            <div
                              style={{ width: `${Math.min(100, prog)}%` }}
                              className={prog >= 100 ? 'h-full bg-slate-500' : 'h-full bg-gradient-to-r from-emerald-500 to-amber-500'}
                            />
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500 text-[11px]">
                          0% (Not cut)
                        </span>
                      )}
                    </td>

                    <td className={cellPad + ' text-right whitespace-nowrap tabular-nums'}>
                      {hasTons ? (
                        <div className="text-[13px] font-bold text-slate-900 dark:text-white leading-tight">
                          {formatNumber(tonsVal, 2)}{' '}
                          <span className="text-[11px] font-medium text-slate-500">MT</span>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500 text-[11px]">—</span>
                      )}
                    </td>

                    <td className={cellPad + ' text-right whitespace-nowrap tabular-nums'}>
                      {hasLkg ? (
                        <div className="text-[13px] font-bold text-slate-900 dark:text-white leading-tight">
                          {formatNumber(lkgVal, 3)}
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500 text-[11px]">—</span>
                      )}
                    </td>

                    <td className={cellPad + ' whitespace-nowrap tabular-nums'}>
                      {lot.plannedHarvestDate ? (
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white text-[12.5px] leading-tight">
                            {lot.harvestPrecision === 'week' ? lot.formattedHarvestDate : lot.plannedHarvestDate}
                            {lot.harvestPrecision === 'week' && <WeekTag />}
                          </div>
                          <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 mt-0.5">
                            {lot.harvestTimelineLabel}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500 text-[11px]">
                          — Unscheduled
                        </span>
                      )}
                    </td>

                    <td className={cellPad + ' whitespace-nowrap'}>
                      <span
                        className={
                          'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ' +
                          styles.badge
                        }
                      >
                        <span className={'w-1.5 h-1.5 rounded-full ' + styles.dot} />
                        {lot.statusBadgeLabel || lot.status}
                      </span>
                    </td>

                    {!isReadOnly && (
                      <td
                        className={cellPad + ' text-right whitespace-nowrap'}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onQuickScheduleCut && onQuickScheduleCut(lot)}
                            className={
                              'min-w-[82px] px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all ' +
                              (lot.plannedHarvestDate
                                ? 'bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/80'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-2xs')
                            }
                          >
                            {lot.plannedHarvestDate ? 'Reschedule' : 'Set Date'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditLot && onEditLot(lot)}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors"
                          >
                            Edit
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="shrink-0 px-4 py-2 bg-slate-50/90 dark:bg-slate-800/70 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-slate-500 dark:text-slate-400">
            <span>
              Showing{' '}
              <strong className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                {pageSize === 'ALL' ? 1 : (safePage - 1) * pageSize + 1}–
                {pageSize === 'ALL'
                  ? sortedLots.length
                  : Math.min(sortedLots.length, safePage * pageSize)}
              </strong>{' '}
              of{' '}
              <strong className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                {sortedLots.length}
              </strong>{' '}
              planter lots
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange && onPageSizeChange(
                  e.target.value === 'ALL' ? 'ALL' : Number(e.target.value)
                );
                setCurrentPage(1);
              }}
              className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value={10}>10 rows</option>
              <option value={15}>15 rows</option>
              <option value={30}>30 rows</option>
              <option value="ALL">All rows</option>
            </select>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="p-2 lg:p-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2.5 font-semibold tabular-nums text-xs">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="p-2 lg:p-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

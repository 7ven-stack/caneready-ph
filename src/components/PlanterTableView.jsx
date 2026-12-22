import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useIsTabletUpViewport } from '../utils/viewport.js';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Phone,
  MapPin,
  Pencil,
  CalendarClock,
  MoreHorizontal,
  SearchX,
  RotateCcw,
  AlertCircle,
  RefreshCw,
  Sprout,
} from 'lucide-react';
import {
  getCanonicalStatusBucket,
  getTableLotProduction,
  harvestPickerFromLot,
  harvestPayloadFromPicker,
  isPartiallyHarvested,
  sumParcelAreaHa,
  summarizeTableLotProduction,
} from '../utils/caneCalculations';
import HarvestDatePicker from './HarvestDatePicker.jsx';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';

function EstTag() {
  return (
    <span
      title="Estimated harvest week"
      className="harvest-table-week ml-1.5 align-middle inline-flex items-center px-1.5 py-px rounded text-[10px] font-semibold"
    >
      Est.
    </span>
  );
}

function StatusPill({ lot, compact = false }) {
  const rawLabel = String(lot.statusBadgeLabel || lot.status || 'Unscheduled');
  const isAutoOngoing = /\(auto\)/i.test(rawLabel);
  const label = isAutoOngoing ? rawLabel.replace(/\s*\(auto\)\s*/i, '').trim() : rawLabel;

  return (
    <span
      data-harvest-badge={rawLabel}
      className={
        'harvest-table-status-pill inline-flex items-center gap-1.5 rounded-full font-semibold ' +
        (compact ? 'px-2.5 py-1 text-[11px] max-w-full' : 'px-2.5 py-1 text-[11px]')
      }
    >
      <span aria-hidden="true" className="harvest-table-status-mark size-1.5 shrink-0 rounded-full" />
      <span className="truncate">{label}</span>
      {isAutoOngoing && (
        <span className="harvest-table-auto-tag ml-0.5 shrink-0 rounded px-1 py-px text-[9.5px] font-bold uppercase tracking-wide bg-[var(--harvest-surface)] harvest-table-muted">
          Auto
        </span>
      )}
    </span>
  );
}

function formatNumber(value, maxDecimals = 2) {
  return Number(value).toLocaleString('en-PH', { maximumFractionDigits: maxDecimals });
}

const MOBILE_INITIAL_STEP = 15;

function tableStatus(lot) {
  return isPartiallyHarvested(lot) ? 'Partially Harvested' : getCanonicalStatusBucket(lot);
}

export default React.memo(function PlanterTableView({
  lots = [],
  onSelectLot,
  onEditLot,
  onQuickScheduleCut,
  onBulkScheduleHarvest,
  onMergeLots,
  onResetFilters,
  density = 'compact',
  pageSize: chosenPageSize,
  onPageSizeChange,
  isReadOnly = false,
  isLoading = false,
  loadError = false,
  onRetry,
  totalLotsCount = null,
  subscribeRemoteFlash,
}) {
  const [sortCol, setSortCol] = useState(null);
  const [sortDir, setSortDir] = useState('asc');
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkPlan, setBulkPlan] = useState(() => harvestPickerFromLot(null));
  const [bulkNotes, setBulkNotes] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [openMenuLotId, setOpenMenuLotId] = useState(null);
  const [isBulkPickerOpen, setIsBulkPickerOpen] = useState(false);
  const [isApplyingBulkDate, setIsApplyingBulkDate] = useState(false);
  const menuContainerRef = useRef(null);
  const tableRootRef = useRef(null);

  useEffect(() => {
    if (!subscribeRemoteFlash) return undefined;
    const timers = new Map();

    const clearFlash = (el) => {
      el.classList.remove('cr-lot-remote-flash');
      const existing = timers.get(el);
      if (existing) {
        if (existing.frame) window.cancelAnimationFrame?.(existing.frame);
        if (existing.timer) clearTimeout(existing.timer);
        timers.delete(el);
      }
    };

    const unsubscribe = subscribeRemoteFlash((lotIds) => {
      if (
        typeof window === 'undefined' ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ) {
        return;
      }
      const root = tableRootRef.current;
      if (!root) return;

      const targets = new Set(lotIds.map((id) => String(id)));
      const elements = root.querySelectorAll('[data-lot-id]');
      elements.forEach((el) => {
        if (!targets.has(el.getAttribute('data-lot-id'))) return;
        clearFlash(el);
        const state = { frame: null, timer: null };
        timers.set(el, state);
        state.frame = window.requestAnimationFrame(() => {
          state.frame = null;
          el.classList.add('cr-lot-remote-flash');
          const onEnd = () => clearFlash(el);
          el.addEventListener('animationend', onEnd, { once: true });
          state.timer = setTimeout(() => {
            el.removeEventListener('animationend', onEnd);
            clearFlash(el);
          }, 1300);
        });
      });
    });

    return () => {
      unsubscribe();
      for (const [el, state] of timers.entries()) {
        if (state.frame) window.cancelAnimationFrame?.(state.frame);
        if (state.timer) clearTimeout(state.timer);
        el.classList.remove('cr-lot-remote-flash');
      }
      timers.clear();
    };
  }, [subscribeRemoteFlash]);

  const [mobileLimit, setMobileLimit] = useState(MOBILE_INITIAL_STEP);
  const isDesktop = useIsTabletUpViewport();
  const pageSize = chosenPageSize ?? (isDesktop ? 30 : 'ALL');
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  useEffect(() => {
    if (!openMenuLotId) return;
    const handlePointerDown = (e) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target)) {
        setOpenMenuLotId(null);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpenMenuLotId(null);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuLotId]);

  useEffect(() => {
    if (selectedIds.length === 0) setIsBulkPickerOpen(false);
  }, [selectedIds.length]);

  useEffect(() => {
    const lotIds = new Set(lots.map((lot) => lot.id));
    setSelectedIds((prev) => {
      const remaining = prev.filter((id) => lotIds.has(id));
      return remaining.length === prev.length ? prev : remaining;
    });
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
      if (sortCol === 'planter') return a.planter.localeCompare(b.planter) * dir;
      if (sortCol === 'association')
        return String(a.association || '').localeCompare(String(b.association || '')) * dir;
      if (sortCol === 'location')
        return String(a.hacienda || '').localeCompare(String(b.hacienda || '')) * dir;
      if (sortCol === 'area') return ((a.areaHa || 0) - (b.areaHa || 0)) * dir;
      if (sortCol === 'progress')
        return ((Number(a.harvestProgress) || 0) - (Number(b.harvestProgress) || 0)) * dir;
      if (sortCol === 'tonsNetCane' || sortCol === 'lkgTc') {
        return ((getTableLotProduction(a)[sortCol] ?? -1) - (getTableLotProduction(b)[sortCol] ?? -1)) * dir;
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

  const production = useMemo(() => summarizeTableLotProduction(lots), [lots]);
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

  const allVisibleSelected =
    visibleLots.length > 0 &&
    visibleLots.every((l) => selectedIdSet.has(l.id));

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

  const handleApplyBulkDate = async (e) => {
    e.preventDefault();
    if (isReadOnly || isApplyingBulkDate || selectedIds.length === 0 || !onBulkScheduleHarvest) return;
    const harvest = harvestPayloadFromPicker(bulkPlan);
    if (!harvest.scheduledDate) return;
    const trimmedNotes = bulkNotes.trim();
    setIsApplyingBulkDate(true);
    try {
      const res = await onBulkScheduleHarvest(selectedIds, {
        scheduledDate: harvest.scheduledDate,
        precision: harvest.precision,
        week: harvest.week,
        ...(trimmedNotes ? { notes: trimmedNotes } : {}),
      });
      if (res?.failedIds?.length) {
        setSelectedIds(res.failedIds);
      } else {
        setSelectedIds([]);
        setBulkNotes('');
      }
    } finally {
      setIsApplyingBulkDate(false);
    }
  };

  const isCompact = density === 'compact';
  const cellPad = isCompact ? 'py-2 px-2.5' : 'py-3 px-3';
  const headPad = isCompact ? 'py-2.5 px-2.5' : 'py-3 px-3';

  const renderSortIcon = (col) => {
    if (sortCol !== col)
      return (
        <ArrowUpDown className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60 transition-opacity" />
      );
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 shrink-0 harvest-table-accent" />
    ) : (
      <ArrowDown className="w-3 h-3 shrink-0 harvest-table-accent" />
    );
  };

  const showSkeleton = useDelayedSkeleton(isLoading);

  if (showSkeleton) {
    const rowHeightClass = isCompact ? 'h-12' : 'h-[58px]';
    return (
      <div
        role="status"
        aria-label="Loading planter lots"
        aria-busy="true"
        className="harvest-table-card md:flex-1 md:min-h-0 flex flex-col overflow-hidden"
      >
        <span className="sr-only">Loading planter lots…</span>
        <div className="harvest-table-header harvest-table-track hidden md:grid grid-cols-8 gap-4 px-4 py-3 text-[11px] font-semibold uppercase tracking-wider harvest-table-muted">
          <span className="col-span-2">Planter &amp; Contact</span>
          <span>Assoc.</span>
          <span className="col-span-2">Hacienda &amp; Location</span>
          <span className="text-right">Hectarage</span>
          <span>Harvest Progress</span>
          <span>Status</span>
        </div>
        <div className="divide-y divide-[var(--harvest-divider)] p-2 md:p-0">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className={`grid grid-cols-2 md:grid-cols-8 items-center gap-3 md:gap-4 px-3 md:px-4 ${rowHeightClass}`}
            >
              <div className="col-span-2 space-y-1.5">
                <Skeleton className="h-3.5 w-36 max-w-full" />
                <Skeleton className="h-2.5 w-24" />
              </div>
              <div className="hidden md:block">
                <Skeleton className="h-5 w-14" rounded="md" />
              </div>
              <div className="col-span-2 hidden md:block space-y-1.5">
                <Skeleton className="h-3.5 w-40 max-w-full" />
                <Skeleton className="h-2.5 w-28" />
              </div>
              <div className="hidden md:flex justify-end">
                <Skeleton className="h-3.5 w-16" />
              </div>
              <div className="space-y-1.5">
                <Skeleton className="h-2.5 w-20" />
                <Skeleton className="h-2 w-28 max-w-full" rounded="full" />
              </div>
              <div className="flex justify-end md:justify-start">
                <Skeleton className="h-6 w-24" rounded="full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading planter lots"
        aria-busy="true"
        className="harvest-table-card min-h-[380px] md:flex-1 md:min-h-0"
      >
        <span className="sr-only">Loading planter lots…</span>
      </div>
    );
  }

  if (loadError && lots.length === 0) {
    return (
      <div
        role="alert"
        className="harvest-table-card md:flex-1 md:min-h-0 p-8 md:p-12 flex flex-col items-center justify-center text-center"
      >
        <div className="harvest-table-track mb-3 grid size-12 place-items-center rounded-full text-amber-600 dark:text-amber-400">
          <AlertCircle className="size-6" aria-hidden="true" />
        </div>
        <p className="text-sm font-semibold harvest-table-ink">
          Couldn’t load planter lots
        </p>
        <p className="text-xs harvest-table-muted mt-1 max-w-xs">
          Check your connection and try again.
        </p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="harvest-table-control harvest-table-primary mt-4 inline-flex min-h-10 items-center gap-1.5 px-4 text-xs font-semibold transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        )}
      </div>
    );
  }

  if (lots.length === 0) {
    const hasNoLotsAtAll = totalLotsCount === 0;
    return (
      <div className="harvest-table-card md:flex-1 md:min-h-0 p-8 md:p-12 flex flex-col items-center justify-center text-center">
        <div className="harvest-table-track mb-3 grid size-12 place-items-center rounded-full harvest-table-muted">
          {hasNoLotsAtAll ? (
            <Sprout className="size-6" aria-hidden="true" />
          ) : (
            <SearchX className="size-6" aria-hidden="true" />
          )}
        </div>
        <p className="text-sm font-semibold harvest-table-ink">
          {hasNoLotsAtAll ? 'No lots yet' : 'No lots match your filters'}
        </p>
        <p className="text-xs harvest-table-muted mt-1 max-w-xs">
          {hasNoLotsAtAll
            ? 'Register a lot or draw one on the map to get started.'
            : 'Try adjusting your search query, location, association, or status filter above.'}
        </p>
        {!hasNoLotsAtAll && onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="harvest-table-control harvest-table-primary mt-4 inline-flex min-h-10 items-center gap-1.5 px-4 text-xs font-semibold transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear filters</span>
          </button>
        )}
      </div>
    );
  }

  const visibleHa = sumParcelAreaHa(visibleLots, { round: false });

  const renderCompactMobileCard = (lot) => {
    const isChecked = !isReadOnly && selectedIdSet.has(lot.id);
    const isMenuOpen = openMenuLotId === lot.id;
    const hasContact =
      lot.contactNumber &&
      String(lot.contactNumber).trim() !== '' &&
      String(lot.contactNumber).toLowerCase() !== 'not provided';
    const { tonsNetCane: tonsVal, lkgTc: lkgVal } = getTableLotProduction(lot);
    const hasTons = tonsVal !== null;
    const hasLkg = lkgVal !== null;
    const prog = Number(lot.harvestProgress) || 0;
    const cutHa = Number(lot.harvestedAreaHa) || 0;
    const totalAreaHa = Number(lot.areaHa) || 0;
    const friendlyDate = lot.formattedHarvestDate || lot.plannedHarvestDate;

    return (
      <li
        key={lot.id}
        data-lot-id={lot.id}
        data-harvest-status={tableStatus(lot)}
        onClick={() => onSelectLot(lot)}
        className={
          'harvest-table-card relative cursor-pointer transition-colors max-md:active:bg-[var(--harvest-selected)] ' +
          (isChecked ? 'harvest-table-selected' : 'harvest-table-hover')
        }
      >
        <div className={'px-3.5 py-3 space-y-2.5' + (isCompact ? '' : ' space-y-3')}>
          {/* Top row: Planter + Admin overflow menu */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              {!isReadOnly && (
                <label
                  className="grid size-11 -ml-2 -mr-1 shrink-0 place-items-center cursor-pointer"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleRowSelection(lot.id)}
                    aria-label={`Select lot ${lot.id}`}
                    className="block w-4 h-4 rounded cursor-pointer"
                  />
                </label>
              )}

              <div className="min-w-0 flex-1 pt-0.5">
                <button
                  type="button"
                  title={lot.planter}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectLot(lot);
                  }}
                  className="harvest-table-ink block min-h-7 w-full line-clamp-2 rounded-md text-left text-[14px] font-bold leading-snug"
                >
                  {lot.planter}
                </button>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <StatusPill lot={lot} compact />
                  {hasContact && (
                    <div
                      title={String(lot.contactNumber)}
                      className="text-xs font-sans tabular-nums harvest-table-muted truncate"
                    >
                      {lot.contactNumber}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>

              {hasContact && (
                <a
                  href={'tel:' + String(lot.contactNumber).replace(/[^\d+]/g, '')}
                  aria-label={'Call ' + lot.planter}
                  title={String(lot.contactNumber)}
                  className="harvest-table-control inline-flex size-11 shrink-0 items-center justify-center"
                >
                  <Phone className="w-3.5 h-3.5" />
                </a>
              )}

              {!isReadOnly && (
                <div className="relative" ref={isMenuOpen ? menuContainerRef : null}>
                  <button
                    type="button"
                    aria-label={`Actions for ${lot.planter}`}
                    aria-expanded={isMenuOpen}
                    onClick={() => setOpenMenuLotId((prev) => (prev === lot.id ? null : lot.id))}
                    className="harvest-table-control inline-grid size-11 place-items-center"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                  {isMenuOpen && (
                    <div className="harvest-table-menu harvest-table-control absolute right-0 top-full z-40 mt-1 w-44 py-1 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuLotId(null);
                          onEditLot && onEditLot(lot);
                        }}
                        className="harvest-table-hover flex min-h-11 w-full items-center gap-2.5 px-3 text-left"
                      >
                        <Pencil className="w-3.5 h-3.5 harvest-table-muted" />
                        <span>Edit lot</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuLotId(null);
                          onQuickScheduleCut && onQuickScheduleCut(lot);
                        }}
                        className="harvest-table-hover flex min-h-11 w-full items-center gap-2.5 px-3 text-left"
                      >
                        <CalendarClock className="w-3.5 h-3.5 harvest-table-accent" />
                        <span>{lot.plannedHarvestDate ? 'Reschedule' : 'Set harvest date'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Hacienda & Location + Association badge */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <MapPin className="w-3.5 h-3.5 shrink-0 harvest-table-muted" />
              <span className="truncate">
                <strong className="font-semibold harvest-table-ink">{lot.hacienda}</strong>
                <span className="harvest-table-muted"> · {lot.barangay}, {lot.city}</span>
              </span>
            </div>
            {lot.association && (
              <span className="harvest-table-assoc-badge shrink-0 rounded-md px-2 py-0.5 text-[10.5px] font-semibold harvest-table-ink">
                {lot.association}
              </span>
            )}
          </div>

          {/* Harvest Progress bar (8px, status-colored) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] tabular-nums">
              <span className="font-semibold harvest-table-ink">{prog}% cut</span>
              <span className="harvest-table-muted">
                {cutHa.toFixed(2)} / {totalAreaHa.toFixed(2)} ha
              </span>
            </div>
            <div className="harvest-table-progress-track h-2.5 w-full rounded-full overflow-hidden">
              <div
                style={{ width: `${Math.min(100, prog)}%` }}
                data-complete={prog >= 100 || undefined}
                className="harvest-table-progress-fill h-full rounded-full transition-all"
              />
            </div>
          </div>

          {/* Two small stats (Hectarage & Net Cane) + Harvest Date */}
          <div className="pt-2 border-t harvest-table-divider flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
            <div className="flex items-center gap-2">
              <div className="harvest-table-track rounded-lg px-2.5 py-1">
                <span className="text-[10px] uppercase tracking-wider harvest-table-muted block">Area</span>
                <span className="font-bold harvest-table-ink text-xs">
                  {totalAreaHa.toFixed(2)} <span className="text-[10px] font-medium harvest-table-muted">ha</span>
                </span>
              </div>
              <div className="harvest-table-track rounded-lg px-2.5 py-1">
                <span className="text-[10px] uppercase tracking-wider harvest-table-muted block">Net Cane</span>
                <span className="font-bold harvest-table-ink text-xs">
                  {hasTons ? (
                    <>
                      {formatNumber(tonsVal, 2)} <span className="text-[10px] font-medium harvest-table-muted">MT</span>
                    </>
                  ) : (
                    <span className="harvest-table-muted">—</span>
                  )}
                  {hasLkg && (
                    <span className="ml-1.5 text-[10.5px] font-medium harvest-table-muted">
                      · {formatNumber(lkgVal, 3)} LKG
                    </span>
                  )}
                </span>
              </div>
            </div>

            <div className="text-right ml-auto">
              {lot.plannedHarvestDate ? (
                <div>
                  <div className="font-semibold harvest-table-ink text-xs">
                    {friendlyDate}
                    {lot.harvestPrecision === 'week' && <EstTag />}
                  </div>
                  {lot.harvestTimelineLabel && (
                    <div className="harvest-table-muted text-xs mt-0.5 max-w-[190px] truncate" title={lot.harvestTimelineLabel}>
                      {lot.harvestTimelineLabel}
                    </div>
                  )}
                </div>
              ) : (
                <span className="text-[11px] font-medium harvest-table-muted">Unscheduled</span>
              )}
            </div>
          </div>
        </div>
      </li>
    );
  };

  return (
    <div ref={tableRootRef} className="relative shrink-0 tablet:shrink tablet:flex-1 tablet:min-h-0 flex flex-col gap-2">
      <div className="harvest-table-card harvest-table-results shrink-0 tablet:shrink tablet:flex-1 tablet:min-h-0 flex flex-col tablet:overflow-hidden">
        {!isDesktop && (
          <div className="harvest-table-card flex shrink-0 flex-wrap items-center gap-2.5 px-3.5 py-2 text-xs">
            {!isReadOnly && (
              <label className="harvest-table-muted flex min-h-11 items-center gap-2 font-semibold select-none cursor-pointer">
                <input
                  type="checkbox"
                  aria-label="Select all lots"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="w-4 h-4 rounded cursor-pointer"
                />
                <span>Select all</span>
              </label>
            )}
            <span className="tabular-nums font-semibold harvest-table-muted">
              {visibleLots.length} lots · {formatNumber(visibleHa, 2)} ha
            </span>
          </div>
        )}

        {!isDesktop && (
          <div className="tablet:flex-1 tablet:min-h-0 tablet:overflow-y-auto tablet:px-2">
            <ul className="cane-mobile-lot-list py-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {mobileLots.map(renderCompactMobileCard)}
            </ul>

            {remainingMobileLots > 0 && (
              <div className="py-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileLimit((prev) => prev + MOBILE_INITIAL_STEP)}
                  className="harvest-table-control harvest-table-primary flex-1 min-h-11 px-4 font-bold text-xs transition-colors"
                >
                  Show {Math.min(MOBILE_INITIAL_STEP, remainingMobileLots)} More ({remainingMobileLots} left)
                </button>
                <button
                  type="button"
                  onClick={() => setMobileLimit(visibleLots.length)}
                  className="harvest-table-control min-h-11 px-3.5 font-semibold text-xs"
                >
                  Show All
                </button>
              </div>
            )}
          </div>
        )}

        {isDesktop && (
          <div
            tabIndex={0}
            role="region"
            aria-label="Planter lots table"
            className="flex-1 min-h-0 overflow-x-auto overflow-y-auto focus-visible:outline-none"
          >
            <table className="w-full text-left border-collapse">
              <thead className="harvest-table-header harvest-table-track sticky top-0 z-20 text-[11px] font-semibold uppercase tracking-wider harvest-table-muted select-none">
                <tr>
                  {!isReadOnly && (
                    <th className={headPad + ' w-10 text-center'}>
                      <input
                        type="checkbox"
                        aria-label="Select all lots"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        className="rounded cursor-pointer"
                      />
                    </th>
                  )}
                  <th
                    onClick={() => handleSortHeader('planter')}
                    className={headPad + ' min-w-[165px] group cursor-pointer harvest-table-sort transition-colors'}
                  >
                    <div className="inline-flex items-center gap-1">
                      <span>Planter &amp; Contact</span>
                      {renderSortIcon('planter')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSortHeader('association')}
                    className={headPad + ' w-24 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                  >
                    <div className="inline-flex items-center gap-1">
                      <span>Assoc.</span>
                      {renderSortIcon('association')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSortHeader('location')}
                    className={headPad + ' min-w-[180px] group cursor-pointer harvest-table-sort transition-colors'}
                  >
                    <div className="inline-flex items-center gap-1">
                      <span>Hacienda &amp; Location</span>
                      {renderSortIcon('location')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSortHeader('area')}
                    className={headPad + ' w-24 text-right group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                  >
                    <div className="inline-flex items-center justify-end gap-1 w-full">
                      <span>Hectarage</span>
                      {renderSortIcon('area')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSortHeader('progress')}
                    className={headPad + ' w-36 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                  >
                    <div className="inline-flex items-center gap-1">
                      <span>Harvest Progress</span>
                      {renderSortIcon('progress')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSortHeader('tonsNetCane')}
                    className={headPad + ' w-24 text-right group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                  >
                    <div className="inline-flex items-center justify-end gap-1 w-full">
                      <span>Net Cane</span>
                      {renderSortIcon('tonsNetCane')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSortHeader('lkgTc')}
                    className={headPad + ' w-20 text-right group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                  >
                    <div className="inline-flex items-center justify-end gap-1 w-full">
                      <span>LKG/TC</span>
                      {renderSortIcon('lkgTc')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSortHeader('harvestDate')}
                    className={headPad + ' min-w-[165px] group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                  >
                    <div className="inline-flex items-center gap-1">
                      <span>Harvest Date</span>
                      {renderSortIcon('harvestDate')}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSortHeader('status')}
                    className={headPad + ' w-36 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                  >
                    <div className="inline-flex items-center gap-1">
                      <span>Status</span>
                      {renderSortIcon('status')}
                    </div>
                  </th>
                  <th className={headPad + ' text-right w-20 whitespace-nowrap'}>
                    {isReadOnly ? <span className="sr-only">View</span> : 'Actions'}
                  </th>
                </tr>
              </thead>

              <tbody className="text-xs">
                {visibleLots.map((lot) => {
                  const isChecked = !isReadOnly && selectedIdSet.has(lot.id);
                  const isMenuOpen = openMenuLotId === lot.id;
                  const hasContact =
                    lot.contactNumber &&
                    String(lot.contactNumber).trim() !== '' &&
                    String(lot.contactNumber).toLowerCase() !== 'not provided';
                  const { tonsNetCane: tonsVal, lkgTc: lkgVal } = getTableLotProduction(lot);
                  const hasTons = tonsVal !== null;
                  const hasLkg = lkgVal !== null;
                  const prog = Number(lot.harvestProgress) || 0;
                  const cutHa = Number(lot.harvestedAreaHa) || 0;
                  const totalAreaHa = Number(lot.areaHa) || 0;
                  const friendlyDate = lot.formattedHarvestDate || lot.plannedHarvestDate;

                  return (
                    <tr
                      key={lot.id}
                      data-lot-id={lot.id}
                      data-harvest-status={tableStatus(lot)}
                      onClick={() => onSelectLot(lot)}
                      className={
                        'harvest-table-row group transition-colors cursor-pointer ' +
                        (isCompact ? 'h-12 ' : 'h-[58px] ') +
                        (isChecked ? 'harvest-table-selected' : 'harvest-table-hover')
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
                            aria-label={`Select lot ${lot.id}`}
                            checked={isChecked}
                            onChange={() => {}}
                            className="rounded cursor-pointer"
                          />
                        </td>
                      )}

                      <td className={cellPad + ' max-w-[200px]'}>
                        <div
                          title={lot.planter}
                          className="font-semibold harvest-table-ink text-[13px] leading-snug truncate"
                        >
                          {lot.planter}
                        </div>
                        <div className="text-[11.5px] font-sans tabular-nums harvest-table-muted mt-0.5 truncate">
                          {hasContact ? lot.contactNumber : '—'}
                        </div>
                      </td>

                      <td className={cellPad + ' whitespace-nowrap'}>
                        <span className="harvest-table-assoc-badge harvest-table-ink inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold">
                          {lot.association || '—'}
                        </span>
                      </td>

                      <td className={cellPad + ' max-w-[215px]'}>
                        <div
                          title={lot.hacienda}
                          className="font-semibold harvest-table-ink text-[12.5px] leading-snug truncate"
                        >
                          {lot.hacienda}
                        </div>
                        <div
                          title={`${lot.barangay}, ${lot.city}`}
                          className="inline-flex items-center gap-1 text-[11px] harvest-table-muted mt-0.5 max-w-full truncate"
                        >
                          <MapPin className="w-3 h-3 shrink-0 harvest-table-muted" aria-hidden="true" />
                          <span className="truncate">
                            {lot.barangay}, {lot.city}
                          </span>
                        </div>
                      </td>

                      <td className={cellPad + ' text-right whitespace-nowrap tabular-nums'}>
                        <div className="text-[13px] font-bold harvest-table-ink leading-tight">
                          {totalAreaHa.toFixed(2)}{' '}
                          <span className="text-[11px] font-medium harvest-table-muted">ha</span>
                        </div>
                      </td>

                      {/* Harvest Progress Column */}
                      <td className={cellPad + ' whitespace-nowrap tabular-nums'}>
                        <div className="w-32 space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-semibold">
                            <span className={prog > 0 ? 'harvest-table-ink' : 'harvest-table-muted'}>
                              {prog}% cut
                            </span>
                          </div>
                          <div className="harvest-table-progress-track w-full h-2.5 rounded-full overflow-hidden">
                            <div
                              style={{ width: `${Math.min(100, prog)}%` }}
                              data-complete={prog >= 100 || undefined}
                              className="harvest-table-progress-fill h-full rounded-full transition-all"
                            />
                          </div>
                          <div className="text-[10.5px] harvest-table-muted">
                            {cutHa.toFixed(2)} / {totalAreaHa.toFixed(2)} ha
                          </div>
                        </div>
                      </td>

                      <td className={cellPad + ' text-right whitespace-nowrap tabular-nums'}>
                        {hasTons ? (
                          <div className="text-[13px] font-bold harvest-table-ink leading-tight">
                            {formatNumber(tonsVal, 2)}{' '}
                            <span className="text-[11px] font-medium harvest-table-muted">MT</span>
                          </div>
                        ) : (
                          <span className="harvest-table-muted text-[11px]">—</span>
                        )}
                      </td>

                      <td className={cellPad + ' text-right whitespace-nowrap tabular-nums'}>
                        {hasLkg ? (
                          <div className="text-[13px] font-bold harvest-table-ink leading-tight">
                            {formatNumber(lkgVal, 3)}
                          </div>
                        ) : (
                          <span className="harvest-table-muted text-[11px]">—</span>
                        )}
                      </td>

                      <td className={cellPad + ' max-w-[195px] whitespace-nowrap tabular-nums'}>
                        {lot.plannedHarvestDate ? (
                          <div>
                            <div className="font-semibold harvest-table-ink text-[12.5px] leading-snug truncate">
                              {friendlyDate}
                              {lot.harvestPrecision === 'week' && <EstTag />}
                            </div>
                            <div
                              title={lot.harvestTimelineLabel}
                              className="text-[11px] harvest-table-muted mt-0.5 truncate"
                            >
                              {lot.harvestTimelineLabel}
                            </div>
                          </div>
                        ) : (
                          <span className="harvest-table-muted text-[11px]">
                            Unscheduled
                          </span>
                        )}
                      </td>

                      <td className={cellPad + ' whitespace-nowrap'}>
                        <StatusPill lot={lot} />
                      </td>

                      <td
                        className={cellPad + ' text-right whitespace-nowrap'}
                        onClick={(e) => !isReadOnly && e.stopPropagation()}
                      >
                        {isReadOnly ? (
                          <span
                            title="View lot details"
                            className="inline-flex items-center justify-end gap-0.5 text-[11px] font-medium harvest-table-muted group-hover:text-[var(--harvest-ink)] transition-colors"
                          >
                            <ChevronRight className="w-4 h-4 opacity-55 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" aria-hidden="true" />
                          </span>
                        ) : (
                          <div
                            ref={isMenuOpen ? menuContainerRef : null}
                            className={
                              'relative inline-flex items-center justify-end gap-1 transition-opacity ' +
                              (isMenuOpen
                                ? 'opacity-100'
                                : '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100')
                            }
                          >
                            <button
                              type="button"
                              aria-label={`Edit ${lot.planter}`}
                              title="Edit lot"
                              onClick={() => onEditLot && onEditLot(lot)}
                              className="harvest-table-control inline-grid size-8 place-items-center transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>

                            <button
                              type="button"
                              aria-label={`More actions for ${lot.planter}`}
                              aria-expanded={isMenuOpen}
                              title="More actions"
                              onClick={() => setOpenMenuLotId((prev) => (prev === lot.id ? null : lot.id))}
                              className="harvest-table-control inline-grid size-8 place-items-center transition-colors"
                            >
                              <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                            </button>

                            {isMenuOpen && (
                              <div className="harvest-table-menu harvest-table-control absolute right-0 top-full z-40 mt-1 w-44 py-1 text-left text-xs font-semibold">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuLotId(null);
                                    onQuickScheduleCut && onQuickScheduleCut(lot);
                                  }}
                                  className="harvest-table-hover flex min-h-9 w-full items-center gap-2 px-3 text-left transition-colors"
                                >
                                  <CalendarClock className="w-3.5 h-3.5 harvest-table-accent shrink-0" aria-hidden="true" />
                                  <span>{lot.plannedHarvestDate ? 'Reschedule' : 'Set harvest date'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuLotId(null);
                                    onEditLot && onEditLot(lot);
                                  }}
                                  className="harvest-table-hover flex min-h-9 w-full items-center gap-2 px-3 text-left transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5 harvest-table-muted shrink-0" aria-hidden="true" />
                                  <span>Edit lot details</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Sticky Footer / Pagination */}
        <div className="harvest-table-footer shrink-0 rounded-[var(--harvest-card-radius)] px-4 py-2.5 md:rounded-none flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 harvest-table-muted">
            <span>
              Showing{' '}
              <strong className="font-semibold harvest-table-ink tabular-nums">
                {pageSize === 'ALL' ? 1 : (safePage - 1) * pageSize + 1}–
                {pageSize === 'ALL'
                  ? sortedLots.length
                  : Math.min(sortedLots.length, safePage * pageSize)}
              </strong>{' '}
              of{' '}
              <strong className="font-semibold harvest-table-ink tabular-nums">
                {sortedLots.length}
              </strong>{' '}
              lots
            </span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange &&
                  onPageSizeChange(
                    e.target.value === 'ALL' ? 'ALL' : Number(e.target.value)
                  );
                setCurrentPage(1);
              }}
              className="harvest-table-control min-h-11 px-2.5 py-1 text-xs font-semibold md:min-h-8"
            >
              <option value={10}>10 rows</option>
              <option value={15}>15 rows</option>
              <option value={30}>30 rows</option>
              <option value="ALL">All rows</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 harvest-table-muted">
            <span className="harvest-table-stat-chip inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 tabular-nums">
              <span>Net cane</span>
              <strong className="harvest-table-ink font-semibold">
                {production.totalTons === null ? '—' : `${formatNumber(production.totalTons, 2)} MT`}
              </strong>
            </span>
            <span className="harvest-table-stat-chip inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 tabular-nums">
              <span>Weighted LKG/TC</span>
              <strong className="harvest-table-ink font-semibold">
                {production.lkgTc === null ? '—' : formatNumber(production.lkgTc, 3)}
              </strong>
            </span>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5 harvest-table-muted">
              <button
                type="button"
                aria-label="Previous page"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="harvest-table-control inline-grid size-11 place-items-center transition-colors md:size-8"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 font-semibold harvest-table-ink tabular-nums text-xs">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                aria-label="Next page"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="harvest-table-control inline-grid size-11 place-items-center transition-colors md:size-8"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Floating Bottom Bulk Selection Bar (Admin only) */}
      {!isReadOnly && selectedIds.length > 0 && (
        <form
          onSubmit={handleApplyBulkDate}
          className="harvest-table-card harvest-table-menu sticky bottom-3 z-30 mx-auto w-full max-w-3xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs border border-[var(--harvest-teal)]"
        >
          <div className="flex items-center gap-2">
            <span className="harvest-table-selected harvest-table-ink inline-flex items-center justify-center px-2.5 py-1 rounded-full font-bold text-xs tabular-nums">
              {selectedIds.length} selected
            </span>
            {!isBulkPickerOpen && (
              <button
                type="button"
                onClick={() => setIsBulkPickerOpen(true)}
                className="harvest-table-control harvest-table-primary inline-flex min-h-9 items-center gap-1.5 px-3 font-semibold transition-colors"
              >
                <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reschedule</span>
              </button>
            )}
            {selectedIds.length >= 2 && onMergeLots && !isBulkPickerOpen && (
              <button
                type="button"
                onClick={() => {
                  onMergeLots(selectedIds, selectedIds[0]);
                  setSelectedIds([]);
                }}
                className="harvest-table-control min-h-9 px-3 font-semibold transition-colors"
              >
                Merge {selectedIds.length} Fields
              </button>
            )}
          </div>

          {isBulkPickerOpen && (
            <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
              <div className="harvest-table-bulk-picker inline-flex flex-wrap items-center gap-1.5">
                <HarvestDatePicker
                  variant="bar"
                  idPrefix="bulk"
                  value={bulkPlan}
                  onChange={setBulkPlan}
                />
              </div>
              <input
                type="text"
                aria-label="Bulk schedule notes"
                placeholder="Optional remarks..."
                value={bulkNotes}
                onChange={(e) => setBulkNotes(e.target.value)}
                className="harvest-table-control hidden sm:inline-block min-h-8 px-2.5 py-1 font-medium w-36"
              />
              <button
                type="submit"
                disabled={isApplyingBulkDate}
                className="harvest-table-control harvest-table-primary min-h-9 px-3 font-semibold transition-colors disabled:opacity-60"
              >
                {isApplyingBulkDate ? 'Saving...' : 'Apply Date'}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setIsBulkPickerOpen(false);
              setSelectedIds([]);
            }}
            className="harvest-table-control min-h-9 px-3 font-semibold transition-colors ml-auto sm:ml-0"
          >
            Clear
          </button>
        </form>
      )}
    </div>
  );
})

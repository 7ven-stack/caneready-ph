import React, { useState, useEffect, useMemo, useSyncExternalStore } from 'react';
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
} from 'lucide-react';
import {
  getCanonicalStatusBucket,
  getTableLotProduction,
  harvestPickerFromLot,
  harvestPayloadFromPicker,
  isPartiallyHarvested,
  summarizeTableLotProduction,
} from '../utils/caneCalculations';
import HarvestDatePicker from './HarvestDatePicker.jsx';

function WeekTag() {
  return (
    <span className="harvest-table-week ml-1 align-middle inline-flex items-center px-1.5 py-px rounded-md text-[10px] font-semibold">
      Week
    </span>
  );
}

function formatNumber(value, maxDecimals = 2) {
  return Number(value).toLocaleString('en-PH', { maximumFractionDigits: maxDecimals });
}

const MOBILE_INITIAL_STEP = 15;
// Match Tailwind's lg breakpoint so only the visible layout is mounted.
const desktopMediaQuery = '(min-width: 1024px)';
const getDesktopLayout = () => window.matchMedia(desktopMediaQuery).matches;
const getServerLayout = () => false;

function tableStatus(lot) {
  return isPartiallyHarvested(lot) ? 'Partially Harvested' : getCanonicalStatusBucket(lot);
}

function subscribeToDesktopLayout(onChange) {
  const media = window.matchMedia(desktopMediaQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

export default React.memo(function PlanterTableView({
  lots = [],
  onSelectLot,
  onEditLot,
  onQuickScheduleCut,
  onBulkScheduleHarvest,
  onMergeLots,
  density = 'compact',
  pageSize: chosenPageSize,
  onPageSizeChange,
  isReadOnly = false,
}) {
  const [sortCol, setSortCol] = useState(null);
  const [sortDir, setSortDir] = useState('asc');
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkPlan, setBulkPlan] = useState(() => harvestPickerFromLot(null));
  const [bulkNotes, setBulkNotes] = useState('Planter group harvest schedule');
  const [currentPage, setCurrentPage] = useState(1);

  const [mobileLimit, setMobileLimit] = useState(MOBILE_INITIAL_STEP);
  const isDesktop = useSyncExternalStore(subscribeToDesktopLayout, getDesktopLayout, getServerLayout);
  const pageSize = chosenPageSize ?? (isDesktop ? 30 : 'ALL');
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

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
      <ArrowUp className="w-3 h-3 harvest-table-accent" />
    ) : (
      <ArrowDown className="w-3 h-3 harvest-table-accent" />
    );
  };

  if (lots.length === 0) {
    return (
      <div className="harvest-table-card lg:flex-1 lg:min-h-0 p-8 lg:p-12 flex flex-col items-center justify-center text-center">
        <p className="text-sm font-semibold harvest-table-muted">
          No planter lots match your current filters.
        </p>
        <p className="text-xs harvest-table-muted mt-1">
          Try clearing your search query or switching the status filter above.
        </p>
      </div>
    );
  }

  const visibleHa = visibleLots.reduce((sum, l) => sum + (Number(l.areaHa) || 0), 0);

  const renderCompactMobileCard = (lot) => {
    const isChecked = !isReadOnly && selectedIdSet.has(lot.id);
    const hasContact =
      lot.contactNumber &&
      String(lot.contactNumber).trim() !== '' &&
      String(lot.contactNumber).toLowerCase() !== 'not provided';
    const { tonsNetCane: tonsVal, lkgTc: lkgVal } = getTableLotProduction(lot);
    const hasTons = tonsVal !== null;
    const hasLkg = lkgVal !== null;
    const prog = Number(lot.harvestProgress) || 0;
    const cutHa = Number(lot.harvestedAreaHa) || 0;

    return (
      <li
        key={lot.id}
        data-harvest-status={tableStatus(lot)}
        onClick={() => onSelectLot(lot)}
        className={
          'harvest-table-card relative cursor-pointer transition-colors max-md:active:bg-[var(--harvest-selected)] ' +
          (isChecked ? 'harvest-table-selected' : 'harvest-table-hover')
        }
      >
        <div className={'px-4 py-3 space-y-2 max-md:px-3' + (isCompact ? '' : ' max-md:space-y-3')}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {!isReadOnly && (
                <div
                  className="grid size-11 -ml-2 -mr-1 shrink-0 place-items-center max-md:size-12"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleRowSelection(lot.id);
                  }}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => {}}
                    aria-label={`Select lot ${lot.id}`}
                    className="block w-4 h-4 rounded cursor-pointer"
                  />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="font-bold harvest-table-ink text-[14px] leading-tight truncate max-md:hidden">
                  {lot.planter}
                </div>
                <button type="button" title={lot.planter} onClick={event => { event.stopPropagation(); onSelectLot(lot); }}
                  className="harvest-table-ink block min-h-12 w-full truncate rounded-md text-left text-sm font-bold md:hidden">
                  {lot.planter}
                </button>
              </div>
            </div>

            <div className="flex max-w-[59%] items-center gap-1.5 shrink-0">
              <span
                data-harvest-badge={lot.statusBadgeLabel || lot.status}
                className="harvest-table-status-pill inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10.5px] font-semibold max-md:min-w-0"
              >
                <span aria-hidden="true" className="harvest-table-status-mark size-1.5 shrink-0 rounded-full" />
                <span className="max-md:truncate">{lot.statusBadgeLabel || lot.status}</span>
              </span>

              {hasContact && (
                <a
                  href={'tel:' + String(lot.contactNumber).replace(/[^\d+]/g, '')}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={'Call ' + lot.planter}
                  title={String(lot.contactNumber)}
                  className="harvest-table-control inline-flex size-11 shrink-0 items-center justify-center max-md:size-12"
                >
                  <Phone className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11.5px] harvest-table-muted">
            <div className="flex items-center gap-1 min-w-0 truncate">
              <MapPin className="w-3 h-3 shrink-0 harvest-table-muted" />
              <span className="font-medium harvest-table-muted truncate">
                {lot.hacienda} · {lot.barangay}, {lot.city}
              </span>
            </div>
            {lot.association && (
              <span className="harvest-table-track shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold">
                {lot.association}
              </span>
            )}
          </div>

          {prog > 0 && (
            <div className="pt-1 space-y-1">
              <div className="harvest-table-track h-1.5 w-full rounded-full overflow-hidden">
                <div
                  style={{ width: `${Math.min(100, prog)}%` }}
                  data-complete={prog >= 100 || undefined}
                  className="harvest-table-progress-fill h-full rounded-full"
                />
              </div>
              <div className="flex items-center justify-between text-[10.5px] font-bold harvest-table-accent tabular-nums">
                <span>{cutHa.toFixed(2)} / {Number(lot.areaHa).toFixed(2)} ha cut ({prog}%)</span>
                <span>{(Number(lot.areaHa) - cutHa).toFixed(2)} ha left</span>
              </div>
            </div>
          )}

          <div className="pt-1.5 border-t harvest-table-divider flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] tabular-nums">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 max-md:w-full">
              <span className="font-extrabold harvest-table-ink text-[13.5px]">
                {Number(lot.areaHa).toFixed(2)}{' '}
                <span className="text-[10.5px] font-semibold harvest-table-muted">ha</span>
              </span>

              {hasTons && (
                <span className="text-[11.5px] font-bold harvest-table-muted">
                  {formatNumber(tonsVal, 2)}{' '}
                  <span className="text-[10px] font-normal harvest-table-muted">MT</span>
                </span>
              )}

              {hasLkg && (
                <span className="text-[11.5px] font-bold harvest-table-muted">
                  <span className="text-[10px] font-normal harvest-table-muted">LKG </span>
                  {formatNumber(lkgVal, 3)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto max-md:ml-0 max-md:w-full max-md:justify-between">
              {lot.plannedHarvestDate ? (
                <div className="text-right leading-tight max-md:text-left">
                  <span className="font-bold harvest-table-ink text-[12px]">
                    {lot.harvestPrecision === 'week' ? lot.formattedHarvestDate : lot.plannedHarvestDate}
                  </span>
                  {lot.harvestPrecision === 'week' && <WeekTag />}
                  {lot.harvestTimelineLabel && (
                    <span className="harvest-table-muted ml-1.5 text-[10.5px] font-semibold">
                      • {lot.harvestTimelineLabel}
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-[11px] font-medium harvest-table-muted">Unscheduled</span>
              )}

              {!isReadOnly && (
                <div className="inline-flex items-center gap-1 pl-1 max-md:shrink-0" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => onQuickScheduleCut && onQuickScheduleCut(lot)}
                    title={lot.plannedHarvestDate ? 'Reschedule' : 'Set Harvest Date'}
                    className={'harvest-table-control inline-grid size-11 place-items-center max-md:size-12 max-md:active:bg-[var(--harvest-selected)] ' +
                      (lot.plannedHarvestDate ? 'harvest-table-primary-outline' : 'harvest-table-primary')}
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditLot && onEditLot(lot)}
                    title="Edit Lot"
                    className="harvest-table-control inline-grid size-11 place-items-center max-md:size-12 max-md:active:bg-[var(--harvest-selected)]"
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
          className="harvest-table-card sticky top-0 z-30 lg:static shrink-0 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs max-md:top-16 max-md:z-10"
        >
          <div className="flex items-center gap-2">
            <span className="harvest-table-selected inline-flex items-center justify-center px-2 py-1 rounded-md font-bold text-[11px]">
              {selectedIds.length} selected
            </span>
            <span className="harvest-table-muted hidden sm:inline font-medium">
              Assign batch harvest schedule
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
            <div className="harvest-table-bulk-picker inline-flex flex-wrap items-center gap-1.5">
              <span className="harvest-table-muted text-[11px]">Harvest</span>
              <HarvestDatePicker
                variant="bar"
                idPrefix="bulk"
                value={bulkPlan}
                onChange={setBulkPlan}
              />
            </div>
            <div className="hidden sm:inline-flex items-center gap-1.5">
              <span className="harvest-table-muted text-[11px]">Notes</span>
              <input
                type="text"
                placeholder="Optional remarks..."
                value={bulkNotes}
                onChange={(e) => setBulkNotes(e.target.value)}
                className="harvest-table-control px-2.5 py-1 font-medium w-44"
              />
            </div>
            <button
              type="submit"
              className="harvest-table-control harvest-table-primary flex-1 sm:flex-none min-h-11 sm:min-h-8 px-3 font-semibold transition-colors"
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
                className="harvest-table-control flex-1 sm:flex-none min-h-11 sm:min-h-8 px-3 font-semibold transition-colors"
              >
                Merge {selectedIds.length} Fields
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="harvest-table-control min-h-11 sm:min-h-8 px-2.5 font-medium transition-colors"
            >
              Clear
            </button>
          </div>
        </form>
      )}

      <div className="harvest-table-card harvest-table-results shrink-0 lg:shrink lg:flex-1 lg:min-h-0 flex flex-col lg:overflow-hidden">
        {!isDesktop && (
          <div className="harvest-table-card flex shrink-0 flex-wrap items-center gap-2.5 px-4 py-2 text-xs max-md:h-10 max-md:px-3 max-md:py-0">
            {!isReadOnly && (
              <label className="harvest-table-muted flex min-h-11 items-center gap-2 font-semibold select-none cursor-pointer max-md:-my-1 max-md:min-h-12 max-md:min-w-12">
                <input
                  type="checkbox"
                  aria-label="Select all lots"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                  className="w-4 h-4 rounded cursor-pointer"
                />
                <span>All</span>
              </label>
            )}
            <span className="tabular-nums font-semibold harvest-table-muted">
              {visibleLots.length} lots · {formatNumber(visibleHa, 2)} ha
            </span>
          </div>

        )}

        {!isDesktop && (
          <>
            <ul className="py-3 grid grid-cols-1 sm:grid-cols-2 gap-3 max-md:gap-2 max-md:py-2">
              {mobileLots.map(renderCompactMobileCard)}
            </ul>

            {remainingMobileLots > 0 && (
              <div className="py-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMobileLimit((prev) => prev + MOBILE_INITIAL_STEP)}
                  className="harvest-table-control harvest-table-primary flex-1 min-h-11 px-4 font-bold text-xs transition-colors max-md:min-h-12"
                >
                  Show {Math.min(MOBILE_INITIAL_STEP, remainingMobileLots)} More ({remainingMobileLots} left)
                </button>
                <button
                  type="button"
                  onClick={() => setMobileLimit(visibleLots.length)}
                  className="harvest-table-control min-h-11 px-3.5 font-semibold text-xs max-md:min-h-12"
                >
                  Show All
                </button>
              </div>
            )}
          </>
        )}

        {isDesktop && <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="harvest-table-header harvest-table-track sticky top-0 z-20 text-xs font-semibold select-none">
              <tr>
                {!isReadOnly && (
                  <th className={cellPad + ' w-9 text-center'}>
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
                  className={cellPad + ' group cursor-pointer harvest-table-sort transition-colors'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Planter & Contact</span>
                    {renderSortIcon('planter')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('association')}
                  className={cellPad + ' w-20 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Assoc.</span>
                    {renderSortIcon('association')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('location')}
                  className={cellPad + ' group cursor-pointer harvest-table-sort transition-colors'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Hacienda & Location</span>
                    {renderSortIcon('location')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('area')}
                  className={cellPad + ' w-24 text-right group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center justify-end gap-1 w-full">
                    <span>Hectarage</span>
                    {renderSortIcon('area')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('progress')}
                  className={cellPad + ' w-36 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Harvest Progress</span>
                    {renderSortIcon('progress')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('tonsNetCane')}
                  className={cellPad + ' w-24 text-right group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center justify-end gap-1 w-full">
                    <span>Net Cane</span>
                    {renderSortIcon('tonsNetCane')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('lkgTc')}
                  className={cellPad + ' w-20 text-right group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center justify-end gap-1 w-full">
                    <span>LKG/TC</span>
                    {renderSortIcon('lkgTc')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('harvestDate')}
                  className={cellPad + ' w-36 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Harvest Date</span>
                    {renderSortIcon('harvestDate')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('status')}
                  className={cellPad + ' w-32 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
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

            <tbody className="text-xs">
              {visibleLots.map((lot) => {
                const isChecked = !isReadOnly && selectedIdSet.has(lot.id);
                const hasContact =
                  lot.contactNumber &&
                  String(lot.contactNumber).trim() !== '' &&
                  String(lot.contactNumber).toLowerCase() !== 'not provided';
                const { tonsNetCane: tonsVal, lkgTc: lkgVal } = getTableLotProduction(lot);
                const hasTons = tonsVal !== null;
                const hasLkg = lkgVal !== null;
                const prog = Number(lot.harvestProgress) || 0;
                const cutHa = Number(lot.harvestedAreaHa) || 0;

                return (
                  <tr
                    key={lot.id}
                    data-harvest-status={tableStatus(lot)}
                    onClick={() => onSelectLot(lot)}
                    className={
                      'harvest-table-row group transition-colors cursor-pointer ' +
                      (isChecked
                        ? 'harvest-table-selected'
                        : 'harvest-table-hover')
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

                    <td className={cellPad + ' whitespace-nowrap'}>
                      <div className="font-semibold harvest-table-ink text-[13px] leading-tight">
                        {lot.planter}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums harvest-table-muted mt-0.5">
                        {hasContact ? lot.contactNumber : <span className="font-sans harvest-table-muted">—</span>}
                      </div>
                    </td>

                    <td className={cellPad + ' whitespace-nowrap'}>
                      <span className="harvest-table-track inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold">
                        {lot.association || '—'}
                      </span>
                    </td>

                    <td className={cellPad + ' whitespace-nowrap'}>
                      <div className="font-semibold harvest-table-ink text-[12.5px] leading-tight">
                        {lot.hacienda}
                      </div>
                      <div className="text-[11px] harvest-table-muted mt-0.5">
                        {lot.barangay},{' '}
                        <span className="font-medium harvest-table-muted">
                          {lot.city}
                        </span>
                      </div>
                    </td>

                    <td className={cellPad + ' text-right whitespace-nowrap tabular-nums'}>
                      <div className="text-[13px] font-bold harvest-table-ink leading-tight">
                        {Number(lot.areaHa).toFixed(2)}{' '}
                        <span className="text-[11px] font-medium harvest-table-muted">ha</span>
                      </div>
                    </td>

                    {/* Dedicated Harvest Progress Column */}
                    <td className={cellPad + ' whitespace-nowrap tabular-nums'}>
                      {prog > 0 ? (
                        <div className="w-32 space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-bold">
                            <span className="harvest-table-accent">
                              {prog}% cut
                            </span>
                            <span className="harvest-table-muted font-mono text-[10.5px]">
                              {cutHa.toFixed(2)}/{Number(lot.areaHa).toFixed(2)} ha
                            </span>
                          </div>
                          <div className="harvest-table-track w-full h-1.5 rounded-full overflow-hidden">
                            <div
                              style={{ width: `${Math.min(100, prog)}%` }}
                              data-complete={prog >= 100 || undefined}
                              className="harvest-table-progress-fill h-full rounded-full"
                            />
                          </div>
                        </div>
                      ) : (
                        <span className="harvest-table-muted text-[11px]">
                          0% (Not cut)
                        </span>
                      )}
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

                    <td className={cellPad + ' whitespace-nowrap tabular-nums'}>
                      {lot.plannedHarvestDate ? (
                        <div>
                          <div className="font-semibold harvest-table-ink text-[12.5px] leading-tight">
                            {lot.harvestPrecision === 'week' ? lot.formattedHarvestDate : lot.plannedHarvestDate}
                            {lot.harvestPrecision === 'week' && <WeekTag />}
                          </div>
                          <div className="text-[11px] font-medium harvest-table-accent mt-0.5">
                            {lot.harvestTimelineLabel}
                          </div>
                        </div>
                      ) : (
                        <span className="harvest-table-muted text-[11px]">
                          — Unscheduled
                        </span>
                      )}
                    </td>

                    <td className={cellPad + ' whitespace-nowrap'}>
                      <span
                        data-harvest-badge={lot.statusBadgeLabel || lot.status}
                        className="harvest-table-status-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold"
                      >
                        <span aria-hidden="true" className="harvest-table-status-mark size-1.5 shrink-0 rounded-full" />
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
                              'harvest-table-control min-h-8 min-w-[82px] px-2.5 text-[11px] font-semibold transition-colors ' +
                              (lot.plannedHarvestDate ? 'harvest-table-primary-outline' : 'harvest-table-primary')
                            }
                          >
                            {lot.plannedHarvestDate ? 'Reschedule' : 'Set Date'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditLot && onEditLot(lot)}
                            className="harvest-table-control min-h-8 px-2.5 text-[11px] font-semibold transition-colors"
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
        </div>}

        <div className="harvest-table-divider harvest-table-track shrink-0 rounded-[var(--harvest-card-radius)] px-4 py-2 lg:rounded-none lg:border-t flex flex-wrap items-center justify-between gap-3 text-xs">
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
              planter lots
            </span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange && onPageSizeChange(
                  e.target.value === 'ALL' ? 'ALL' : Number(e.target.value)
                );
                setCurrentPage(1);
              }}
              className="harvest-table-control min-h-11 px-2 py-1 text-xs font-medium lg:min-h-8"
            >
              <option value={10}>10 rows</option>
              <option value={15}>15 rows</option>
              <option value={30}>30 rows</option>
              <option value="ALL">All rows</option>
            </select>
          </div>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 harvest-table-muted">
            <span>All matching lots</span>
            <span className="tabular-nums">
              Net cane <strong>{production.totalTons === null ? '—' : `${formatNumber(production.totalTons, 2)} MT`}</strong>
            </span>
            <span className="tabular-nums">
              Weighted LKG/TC <strong>{production.lkgTc === null ? '—' : formatNumber(production.lkgTc, 3)}</strong>
            </span>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1 harvest-table-muted">
              <button
                type="button"
                aria-label="Previous page"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="harvest-table-control inline-grid size-11 place-items-center transition-colors lg:size-8"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2.5 font-semibold tabular-nums text-xs">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                aria-label="Next page"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="harvest-table-control inline-grid size-11 place-items-center transition-colors lg:size-8"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
})

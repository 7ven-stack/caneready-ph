import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { getStatusStyles, harvestPickerFromLot, harvestPayloadFromPicker } from '../utils/caneCalculations';
import HarvestDatePicker from './HarvestDatePicker.jsx';

// Small tag shown when a planter only gave a week of the month
function WeekTag() {
  return (
    <span className="ml-1.5 align-middle inline-flex items-center px-1.5 py-px rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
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

  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => lots.some((l) => l.id === id)));
  }, [lots]);

  useEffect(() => {
    if (isReadOnly) setSelectedIds([]);
  }, [isReadOnly]);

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
        return (
          String(a.association || '').localeCompare(String(b.association || '')) *
          dir
        );
      if (sortCol === 'location')
        return (
          String(a.hacienda || '').localeCompare(String(b.hacienda || '')) * dir
        );
      if (sortCol === 'area') return ((a.areaHa || 0) - (b.areaHa || 0)) * dir;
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
  const cellPad = isCompact ? 'py-2 px-3.5' : 'py-3 px-4';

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

  return (
    <div className="shrink-0 lg:shrink lg:flex-1 lg:min-h-0 flex flex-col gap-2">
      {/* Bulk Selection Action Bar (Admin Only) */}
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

      {/* Fixed-Height Flex Enterprise Table Card */}
      <div className="shrink-0 lg:shrink lg:flex-1 lg:min-h-0 flex flex-col bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-xs">
        {/* Phones & tablets: one card per lot */}
        <div className="lg:hidden">
          {!isReadOnly && (
            <label className="flex items-center gap-2.5 px-4 py-2.5 bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-800 text-[12px] font-semibold text-slate-600 dark:text-slate-300 select-none cursor-pointer">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAllVisible}
                className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
              />
              <span>
                {allVisibleSelected ? 'Deselect all' : 'Select all'} ({visibleLots.length})
              </span>
            </label>
          )}

          <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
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

              return (
                <li
                  key={lot.id}
                  onClick={() => onSelectLot(lot)}
                  className={
                    'px-4 py-3.5 cursor-pointer transition-colors ' +
                    (isChecked
                      ? 'bg-emerald-50/60 dark:bg-emerald-950/25'
                      : 'active:bg-slate-50 dark:active:bg-slate-800/40')
                  }
                >
                  <div className="flex items-start gap-3">
                    {!isReadOnly && (
                      <div
                        className="p-2 -m-2 shrink-0"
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
                          className="w-4 h-4 mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white text-[15px] leading-tight truncate">
                            {lot.planter}
                          </div>
                          <div className="text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                            {hasContact ? (
                              <a
                                href={'tel:' + String(lot.contactNumber).replace(/[^\d+]/g, '')}
                                onClick={(e) => e.stopPropagation()}
                                className="underline decoration-dotted underline-offset-2"
                              >
                                {lot.contactNumber}
                              </a>
                            ) : (
                              <span className="font-sans text-slate-400 dark:text-slate-600">—</span>
                            )}
                          </div>
                        </div>
                        <span
                          className={
                            'shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ' +
                            styles.badge
                          }
                        >
                          <span className={'w-1.5 h-1.5 rounded-full ' + styles.dot} />
                          {lot.statusBadgeLabel || lot.status}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md font-mono font-semibold text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                          {lot.id}
                        </span>
                        {lot.association && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700">
                            {lot.association}
                          </span>
                        )}
                      </div>

                      <div className="mt-2.5">
                        <div className="font-semibold text-slate-800 dark:text-slate-100 text-[13px] leading-tight">
                          {lot.hacienda}
                        </div>
                        <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {lot.barangay},{' '}
                          <span className="font-medium text-slate-600 dark:text-slate-300">
                            {lot.city}
                          </span>
                        </div>
                        <div className="hidden sm:block font-mono tabular-nums text-[10.5px] text-slate-400 dark:text-slate-500 mt-1">
                          {Number(lot.latitude).toFixed(5)}°, {Number(lot.longitude).toFixed(5)}°
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-3 sm:grid-cols-4 gap-x-3 gap-y-2.5 tabular-nums">
                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Hectarage
                          </div>
                          <div className="text-[14px] font-bold text-slate-900 dark:text-white leading-tight">
                            {Number(lot.areaHa).toFixed(2)}{' '}
                            <span className="text-[11px] font-medium text-slate-500">ha</span>
                          </div>
                        </div>

                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            <span className="sm:hidden">Net tons</span>
                            <span className="hidden sm:inline">Tons Net Cane</span>
                          </div>
                          {hasTons ? (
                            <div className="text-[14px] font-bold text-slate-900 dark:text-white leading-tight">
                              {formatNumber(tonsVal, 2)}{' '}
                              <span className="text-[11px] font-medium text-slate-500">MT</span>
                            </div>
                          ) : (
                            <div className="text-[12px] text-slate-400 dark:text-slate-500 mt-0.5">
                              —
                            </div>
                          )}
                        </div>

                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            LKG/TC
                          </div>
                          {hasLkg ? (
                            <div className="text-[14px] font-bold text-slate-900 dark:text-white leading-tight">
                              {formatNumber(lkgVal, 3)}
                            </div>
                          ) : (
                            <div className="text-[12px] text-slate-400 dark:text-slate-500 mt-0.5">
                              —
                            </div>
                          )}
                        </div>

                        <div className="col-span-3 sm:col-span-1 flex flex-wrap items-baseline gap-x-2 sm:block">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Harvest date
                          </div>
                          {lot.plannedHarvestDate ? (
                            <>
                              <div className="text-[14px] font-bold text-slate-900 dark:text-white leading-tight">
                                {lot.harvestPrecision === 'week' ? lot.formattedHarvestDate : lot.plannedHarvestDate}
                                {lot.harvestPrecision === 'week' && <WeekTag />}
                              </div>
                              <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                {lot.harvestTimelineLabel}
                              </div>
                            </>
                          ) : (
                            <div className="text-[12px] text-slate-400 dark:text-slate-500 mt-0.5">
                              — Unscheduled
                            </div>
                          )}
                        </div>
                      </div>

                      {!isReadOnly && (
                        <div className="mt-3 flex gap-2" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => onQuickScheduleCut && onQuickScheduleCut(lot)}
                            className={
                              'flex-1 min-h-[40px] px-3 rounded-lg text-[12px] font-semibold border transition-all ' +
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
                            className="flex-1 min-h-[40px] px-3 rounded-lg text-[12px] font-semibold bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors"
                          >
                            Edit
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="hidden lg:block flex-1 min-h-0 overflow-x-auto overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-800 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-[0_1px_0_0_rgba(51,65,85,1)] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 select-none">
              <tr>
                {!isReadOnly && (
                  <th className={cellPad + ' w-10 text-center'}>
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
                  className={
                    cellPad +
                    ' w-28 group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors'
                  }
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Lot ID</span>
                    {renderSortIcon('id')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('planter')}
                  className={
                    cellPad +
                    ' group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors'
                  }
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Planter & Contact</span>
                    {renderSortIcon('planter')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('association')}
                  className={
                    cellPad +
                    ' group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors'
                  }
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Assoc.</span>
                    {renderSortIcon('association')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('location')}
                  className={
                    cellPad +
                    ' group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors'
                  }
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Hacienda & Location</span>
                    {renderSortIcon('location')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('area')}
                  className={
                    cellPad +
                    ' text-right group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors'
                  }
                >
                  <div className="inline-flex items-center justify-end gap-1 w-full">
                    <span>Hectarage</span>
                    {renderSortIcon('area')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('tonsNetCane')}
                  className={
                    cellPad +
                    ' text-right group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap'
                  }
                >
                  <div className="inline-flex items-center justify-end gap-1 w-full">
                    <span>Tons Net Cane (MT)</span>
                    {renderSortIcon('tonsNetCane')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('lkgTc')}
                  className={
                    cellPad +
                    ' text-right group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap'
                  }
                >
                  <div className="inline-flex items-center justify-end gap-1 w-full">
                    <span>LKG/TC</span>
                    {renderSortIcon('lkgTc')}
                  </div>
                </th>
                <th className={cellPad + ' hidden xl:table-cell'}>
                  <span>Coordinates (Lat, Lng)</span>
                </th>
                <th
                  onClick={() => handleSortHeader('harvestDate')}
                  className={
                    cellPad +
                    ' group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors'
                  }
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Harvest Date</span>
                    {renderSortIcon('harvestDate')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('status')}
                  className={
                    cellPad +
                    ' group cursor-pointer hover:text-slate-900 dark:hover:text-white transition-colors'
                  }
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Status</span>
                    {renderSortIcon('status')}
                  </div>
                </th>
                {!isReadOnly && (
                  <th className={cellPad + ' text-right w-44'}>Actions</th>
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
                        {hasContact ? (
                          lot.contactNumber
                        ) : (
                          <span className="font-sans text-slate-400 dark:text-slate-600">
                            —
                          </span>
                        )}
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
                        <span className="text-[11px] font-medium text-slate-500">
                          ha
                        </span>
                      </div>
                    </td>

                    <td className={cellPad + ' text-right whitespace-nowrap tabular-nums'}>
                      {hasTons ? (
                        <div className="text-[13px] font-bold text-slate-900 dark:text-white leading-tight">
                          {formatNumber(tonsVal, 2)}{' '}
                          <span className="text-[11px] font-medium text-slate-500">
                            MT
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500 text-[11px]">
                          —
                        </span>
                      )}
                    </td>

                    <td className={cellPad + ' text-right whitespace-nowrap tabular-nums'}>
                      {hasLkg ? (
                        <div className="text-[13px] font-bold text-slate-900 dark:text-white leading-tight">
                          {formatNumber(lkgVal, 3)}
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500 text-[11px]">
                          —
                        </span>
                      )}
                    </td>

                    <td className={cellPad + ' whitespace-nowrap hidden xl:table-cell'}>
                      <span className="inline-block font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 px-2 py-1 rounded-md border border-slate-200/70 dark:border-slate-700/70">
                        {lot.latitude.toFixed(5)}°, {lot.longitude.toFixed(5)}°
                      </span>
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
                            onClick={() =>
                              onQuickScheduleCut && onQuickScheduleCut(lot)
                            }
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

        {/* Pinned Card Footer for Pagination */}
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
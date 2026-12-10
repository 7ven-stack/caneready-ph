import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Images,
  MapPin,
  Pencil,
  RefreshCw,
  RotateCcw,
  Sprout,
  Trash2,
} from 'lucide-react';
import { checkIsReadOnly } from '../utils/lotPermissions.js';
import { PLANTING_AGE_BANDS } from '../utils/plantingCalculations.js';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';

const AREA_FORMAT = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatShortDate(iso) {
  if (!iso) return '—';
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return iso;
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return dt.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

function subscribeToDesktopLayout(onChange) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mq = window.matchMedia('(min-width: 768px)');
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

function getIsDesktopLayout() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(min-width: 768px)').matches;
}

export default React.memo(function PlantingTableView({
  fields = [],
  totalFieldsCount = 0,
  isReadOnly = false,
  user = null,
  isLoading = false,
  loadError = '',
  onRetry,
  onResetFilters,
  onOpenMap,
  onLocateField,
  onEditField,
  onDeleteField,
  getPhotosForField,
  onOpenDrivePhotos,
  density = 'compact',
  pageSize = 15,
  onPageSizeChange,
  externalSortBy = 'expectedHarvest',
}) {
  const effectiveReadOnly = Boolean(isReadOnly) || (user ? checkIsReadOnly(user) : false);
  const isDesktop = useSyncExternalStore(
    subscribeToDesktopLayout,
    getIsDesktopLayout,
    () => true
  );
  const isCompact = density === 'compact';

  const [sortCol, setSortCol] = useState(null);
  const [sortDir, setSortDir] = useState('asc');
  const [currentPage, setCurrentPage] = useState(1);

  const showLoadingSkeleton = useDelayedSkeleton(isLoading && fields.length === 0);

  useEffect(() => {
    setSortCol(null);
  }, [externalSortBy]);

  useEffect(() => {
    setCurrentPage(1);
  }, [fields.length, pageSize]);

  const handleSortHeader = (col) => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir(col === 'area' || col === 'age' || col === 'plantingDate' ? 'desc' : 'asc');
    }
    setCurrentPage(1);
  };

  const sortedFields = useMemo(() => {
    if (!sortCol) return fields;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...fields].sort((a, b) => {
      if (sortCol === 'planter') {
        return String(a.planterName || '').localeCompare(String(b.planterName || '')) * dir;
      }
      if (sortCol === 'location') {
        return String(a.hacienda || '').localeCompare(String(b.hacienda || '')) * dir;
      }
      if (sortCol === 'area') {
        return ((Number(a.areaHa) || 0) - (Number(b.areaHa) || 0)) * dir;
      }
      if (sortCol === 'variety') {
        return String(a.variety || '').localeCompare(String(b.variety || '')) * dir;
      }
      if (sortCol === 'plantingDate') {
        return String(a.plantingDate || '').localeCompare(String(b.plantingDate || '')) * dir;
      }
      if (sortCol === 'age') {
        return ((a.ageMonths ?? -1) - (b.ageMonths ?? -1)) * dir;
      }
      if (sortCol === 'expectedHarvest') {
        return (
          String(a.expectedHarvestDate || '9999-12-31').localeCompare(
            String(b.expectedHarvestDate || '9999-12-31')
          ) * dir
        );
      }
      return 0;
    });
  }, [fields, sortCol, sortDir]);

  const totalPages =
    pageSize === 'ALL' ? 1 : Math.max(1, Math.ceil(sortedFields.length / Number(pageSize || 15)));
  const safePage = Math.min(currentPage, totalPages);

  const visibleFields = useMemo(() => {
    if (pageSize === 'ALL') return sortedFields;
    const n = Number(pageSize || 15);
    const start = (safePage - 1) * n;
    return sortedFields.slice(start, start + n);
  }, [sortedFields, pageSize, safePage]);

  const visibleHa = useMemo(
    () =>
      Number(
        visibleFields.reduce((sum, f) => sum + (Number(f.areaHa) || 0), 0).toFixed(2)
      ),
    [visibleFields]
  );

  const filteredTotalHa = useMemo(
    () =>
      Number(
        sortedFields.reduce((sum, f) => sum + (Number(f.areaHa) || 0), 0).toFixed(2)
      ),
    [sortedFields]
  );

  const renderSortIcon = (col) => {
    if (sortCol !== col) {
      return (
        <ArrowUpDown
          className="w-3 h-3 opacity-30 group-hover:opacity-75 shrink-0 transition-opacity"
          aria-hidden="true"
        />
      );
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 harvest-table-accent shrink-0" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3 h-3 harvest-table-accent shrink-0" aria-hidden="true" />
    );
  };

  const headPad = isCompact ? 'px-3 py-2.5' : 'px-3.5 py-3';
  const cellPad = isCompact ? 'px-3 py-2' : 'px-3.5 py-3';

  // Loading state (skeleton table on desktop, skeleton cards on mobile)
  if (showLoadingSkeleton) {
    return (
      <section
        role="status"
        aria-label="Loading planting fields"
        aria-busy="true"
        className="harvest-table-card flex-1 min-h-0 flex flex-col overflow-hidden"
      >
        <span className="sr-only">Loading planting fields…</span>
        {isDesktop ? (
          <div className="p-3 space-y-2.5">
            <div className="grid grid-cols-9 gap-3 pb-2 border-b border-[var(--harvest-divider)] text-[11px] font-semibold uppercase tracking-wider harvest-table-muted">
              <span className="col-span-2">Planter</span>
              <span className="col-span-2">Hacienda &amp; Location</span>
              <span className="text-right">Hectarage</span>
              <span>Variety</span>
              <span>Planted</span>
              <span>Age</span>
              <span>Expected</span>
            </div>
            {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
              <div key={idx} className="grid grid-cols-9 gap-3 items-center py-2">
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="col-span-2 h-4" />
                <Skeleton className="h-4 ml-auto w-14" />
                <Skeleton className="h-5 w-16" rounded="full" />
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-5 w-12" rounded="full" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        ) : (
          <div className="p-3 space-y-2.5">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="rounded-xl border border-[var(--harvest-divider)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-5 w-14" rounded="full" />
                </div>
                <Skeleton className="h-3.5 w-52" />
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <Skeleton className="h-8" />
                  <Skeleton className="h-8" />
                  <Skeleton className="h-8" />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  }

  // Error state (no cached data)
  if (loadError && fields.length === 0) {
    return (
      <section
        role="alert"
        className="harvest-table-card flex-1 min-h-[260px] flex flex-col items-center justify-center p-6 text-center"
      >
        <div className="harvest-table-track mb-3 grid size-12 place-items-center rounded-full text-amber-600 dark:text-amber-400">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <h3 className="text-sm font-bold harvest-table-ink">Couldn’t load planting fields</h3>
        <p className="mt-1 max-w-sm text-xs harvest-table-muted break-words">{loadError}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="harvest-table-control mt-4 inline-flex min-h-10 items-center gap-1.5 px-4 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        )}
      </section>
    );
  }

  // Empty state (either 0 fields in project, or 0 matching filters)
  if (sortedFields.length === 0) {
    const isFilteredEmpty = totalFieldsCount > 0;
    return (
      <section className="harvest-table-card flex-1 min-h-[260px] flex flex-col items-center justify-center p-6 text-center">
        <div className="harvest-table-track mb-3 grid size-12 place-items-center rounded-full text-[var(--harvest-teal)]">
          <Sprout className="h-5 w-5" aria-hidden="true" />
        </div>
        <h3 className="text-sm font-bold harvest-table-ink">
          {isFilteredEmpty ? 'No planting fields match your filters' : 'No planting fields yet'}
        </h3>
        <p className="mt-1 max-w-sm text-xs harvest-table-muted">
          {isFilteredEmpty
            ? 'Try adjusting your search query, hacienda, variety, age, or due-date filter above.'
            : effectiveReadOnly
              ? 'No fields have been plotted in this planting project yet.'
              : 'Open the planting map and draw your first field polygon to get started.'}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {isFilteredEmpty && onResetFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="harvest-table-control inline-flex min-h-10 items-center gap-1.5 px-4 text-xs font-semibold cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset filters</span>
            </button>
          )}
          {!isFilteredEmpty && onOpenMap && (
            <button
              type="button"
              onClick={onOpenMap}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-4 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] cursor-pointer"
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Planting Map</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="harvest-table-card flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Inline refresh warning when showing cached rows */}
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--harvest-divider)] bg-amber-50/70 dark:bg-amber-950/30 px-4 py-2 text-xs text-amber-900 dark:text-amber-200"
        >
          <span>Couldn’t refresh planting fields: {loadError}</span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1 font-semibold underline cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      )}

      {/* Desktop Data Table */}
      {isDesktop && (
        <div
          tabIndex={0}
          role="region"
          aria-label="Planting fields table"
          className="flex-1 min-h-0 overflow-x-auto overflow-y-auto focus-visible:outline-none"
        >
          <table className="w-full text-left border-collapse">
            <thead className="harvest-table-header harvest-table-track sticky top-0 z-20 text-[11px] font-semibold uppercase tracking-wider harvest-table-muted select-none">
              <tr>
                <th
                  onClick={() => handleSortHeader('planter')}
                  className={headPad + ' min-w-[165px] group cursor-pointer harvest-table-sort transition-colors'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Planter</span>
                    {renderSortIcon('planter')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('location')}
                  className={headPad + ' min-w-[185px] group cursor-pointer harvest-table-sort transition-colors'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Hacienda &amp; Location</span>
                    {renderSortIcon('location')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('area')}
                  className={headPad + ' w-28 text-right group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center justify-end gap-1 w-full">
                    <span>Hectarage</span>
                    {renderSortIcon('area')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('variety')}
                  className={headPad + ' w-28 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Variety</span>
                    {renderSortIcon('variety')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('plantingDate')}
                  className={headPad + ' w-32 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Planting Date</span>
                    {renderSortIcon('plantingDate')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('age')}
                  className={headPad + ' w-28 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Age (mo)</span>
                    {renderSortIcon('age')}
                  </div>
                </th>
                <th
                  onClick={() => handleSortHeader('expectedHarvest')}
                  className={headPad + ' w-36 group cursor-pointer harvest-table-sort transition-colors whitespace-nowrap'}
                >
                  <div className="inline-flex items-center gap-1">
                    <span>Expected Harvest</span>
                    {renderSortIcon('expectedHarvest')}
                  </div>
                </th>
                <th className={headPad + ' min-w-[165px] whitespace-nowrap'}>
                  Notes / Photos
                </th>
                <th className={headPad + ' text-right w-28 whitespace-nowrap'}>
                  {effectiveReadOnly ? <span className="sr-only">Locate</span> : 'Actions'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--harvest-divider)] text-xs">
              {visibleFields.map((field) => {
                const displayName = field.planterName || 'Unnamed field';
                const locSub = [field.barangay, field.city].filter(Boolean).join(', ');
                const band = field.ageBand || PLANTING_AGE_BANDS[0];
                const photos = getPhotosForField ? getPhotosForField(field) : null;
                const daysLeft = field.daysToExpectedHarvest;
                const isDueSoon = daysLeft != null && daysLeft <= 30;

                return (
                  <tr
                    key={field.id}
                    onClick={() => onLocateField?.(field)}
                    className={
                      'harvest-table-row harvest-table-hover group transition-colors cursor-pointer ' +
                      (isCompact ? 'h-12' : 'h-[58px]')
                    }
                  >
                    <td className={cellPad + ' max-w-[200px]'}>
                      <div
                        title={displayName}
                        className="font-semibold harvest-table-ink text-[13px] leading-snug truncate"
                      >
                        {displayName}
                      </div>
                      {Array.isArray(field.multiCoordinates) && field.multiCoordinates.length > 1 && (
                        <div className="text-[10.5px] harvest-table-muted mt-0.5">
                          {field.multiCoordinates.length} merged parts
                        </div>
                      )}
                    </td>

                    <td className={cellPad + ' max-w-[220px]'}>
                      <div
                        title={field.hacienda || 'No hacienda'}
                        className="font-semibold harvest-table-ink text-[12.5px] leading-snug truncate"
                      >
                        {field.hacienda || '—'}
                      </div>
                      <div
                        title={locSub}
                        className="text-[11px] harvest-table-muted mt-0.5 truncate"
                      >
                        {locSub || '—'}
                      </div>
                    </td>

                    <td className={cellPad + ' text-right whitespace-nowrap tabular-nums'}>
                      <span className="font-semibold harvest-table-ink text-[13px]">
                        {AREA_FORMAT.format(Number(field.areaHa) || 0)}
                      </span>{' '}
                      <span className="text-[11px] harvest-table-muted">ha</span>
                    </td>

                    <td className={cellPad + ' whitespace-nowrap'}>
                      {field.variety ? (
                        <span className="harvest-table-assoc-badge harvest-table-ink inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold">
                          {field.variety}
                        </span>
                      ) : (
                        <span className="harvest-table-muted">—</span>
                      )}
                    </td>

                    <td className={cellPad + ' whitespace-nowrap tabular-nums harvest-table-ink font-medium'}>
                      {formatShortDate(field.plantingDate)}
                    </td>

                    <td className={cellPad + ' whitespace-nowrap'}>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${band.badgeClass}`}
                      >
                        <span aria-hidden="true" className={`size-1.5 rounded-full ${band.dotClass}`} />
                        <span>{field.ageMonths != null ? `${field.ageMonths} mo` : '—'}</span>
                      </span>
                    </td>

                    <td className={cellPad + ' whitespace-nowrap tabular-nums'}>
                      <div
                        className={
                          'font-semibold ' +
                          (isDueSoon ? 'text-teal-700 dark:text-teal-300' : 'harvest-table-ink')
                        }
                      >
                        {formatShortDate(field.expectedHarvestDate)}
                      </div>
                      {daysLeft != null && (
                        <div className="text-[10.5px] harvest-table-muted mt-0.5">
                          {daysLeft < 0
                            ? `${Math.abs(daysLeft)}d overdue`
                            : daysLeft === 0
                              ? 'Due today'
                              : `in ${daysLeft}d`}
                        </div>
                      )}
                    </td>

                    <td
                      className={cellPad + ' max-w-[210px]'}
                      onClick={(e) => {
                        if (photos?.totalPhotos > 0) e.stopPropagation();
                      }}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {photos && photos.totalPhotos > 0 && onOpenDrivePhotos && (
                          <button
                            type="button"
                            onClick={() => onOpenDrivePhotos(field)}
                            title={`View ${photos.totalPhotos} Drive photo${photos.totalPhotos === 1 ? '' : 's'}`}
                            className="inline-flex items-center gap-1 shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer tabular-nums"
                          >
                            <Images className="h-3 w-3" aria-hidden="true" />
                            <span>{photos.totalPhotos}</span>
                          </button>
                        )}
                        <span
                          title={field.notes || ''}
                          className="truncate text-[11.5px] harvest-table-muted"
                        >
                          {field.notes || (photos?.totalPhotos ? '' : '—')}
                        </span>
                      </div>
                    </td>

                    <td
                      className={cellPad + ' text-right whitespace-nowrap'}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1">
                        {onLocateField && (
                          <button
                            type="button"
                            onClick={() => onLocateField(field)}
                            aria-label={`Locate ${displayName} on map`}
                            title="Locate on map"
                            className="grid size-8 place-items-center rounded-lg harvest-table-muted hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-teal)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                          >
                            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {!effectiveReadOnly && onEditField && (
                          <button
                            type="button"
                            onClick={() => onEditField(field)}
                            aria-label={`Edit ${displayName}`}
                            title="Edit field"
                            className="grid size-8 place-items-center rounded-lg harvest-table-muted hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        {!effectiveReadOnly && onDeleteField && (
                          <button
                            type="button"
                            onClick={() => onDeleteField(field)}
                            aria-label={`Delete ${displayName}`}
                            title="Delete field"
                            className="grid size-8 place-items-center rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-500 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Mobile Cards Layout (< 768px) */}
      {!isDesktop && (
        <ul className="divide-y divide-[var(--harvest-divider)]">
          {visibleFields.map((field) => {
            const displayName = field.planterName || 'Unnamed field';
            const locationLine = [field.hacienda, field.barangay, field.city]
              .filter(Boolean)
              .join(', ');
            const band = field.ageBand || PLANTING_AGE_BANDS[0];
            const photos = getPhotosForField ? getPhotosForField(field) : null;

            return (
              <li key={field.id} className="p-3 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm harvest-table-ink truncate">{displayName}</p>
                    <p className="text-xs harvest-table-muted truncate">
                      {locationLine || 'No location set'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {field.variety && (
                      <span className="harvest-table-assoc-badge harvest-table-ink rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold">
                        {field.variety}
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${band.badgeClass}`}
                    >
                      <span aria-hidden="true" className={`size-1.5 rounded-full ${band.dotClass}`} />
                      {field.ageMonths != null ? `${field.ageMonths} mo` : '—'}
                    </span>
                  </div>
                </div>

                <dl className="grid grid-cols-3 gap-2 rounded-lg harvest-table-track p-2 text-xs tabular-nums">
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider harvest-table-muted">Area</dt>
                    <dd className="font-bold harvest-table-ink">
                      {AREA_FORMAT.format(Number(field.areaHa) || 0)} ha
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider harvest-table-muted">Planted</dt>
                    <dd className="font-semibold harvest-table-ink">
                      {formatShortDate(field.plantingDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-wider harvest-table-muted">Expected</dt>
                    <dd className="font-semibold harvest-table-ink">
                      {formatShortDate(field.expectedHarvestDate)}
                    </dd>
                  </div>
                </dl>

                {(field.notes || photos?.totalPhotos > 0) && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <p className="min-w-0 flex-1 truncate harvest-table-muted">
                      {field.notes || ''}
                    </p>
                    {photos?.totalPhotos > 0 && onOpenDrivePhotos && (
                      <button
                        type="button"
                        onClick={() => onOpenDrivePhotos(field)}
                        className="inline-flex min-h-8 items-center gap-1 rounded-md bg-emerald-50 dark:bg-emerald-950/60 px-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0"
                      >
                        <Images className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{photos.totalPhotos}</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-0.5">
                  {onLocateField && (
                    <button
                      type="button"
                      onClick={() => onLocateField(field)}
                      className="harvest-table-control inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 px-3 text-xs font-semibold cursor-pointer"
                    >
                      <MapPin className="h-3.5 w-3.5 text-[var(--harvest-teal)]" aria-hidden="true" />
                      <span>Locate on map</span>
                    </button>
                  )}
                  {!effectiveReadOnly && onEditField && (
                    <button
                      type="button"
                      onClick={() => onEditField(field)}
                      className="harvest-table-control inline-flex min-h-10 items-center justify-center gap-1.5 px-3 text-xs font-semibold cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                  )}
                  {!effectiveReadOnly && onDeleteField && (
                    <button
                      type="button"
                      onClick={() => onDeleteField(field)}
                      aria-label={`Delete ${displayName}`}
                      className="grid size-10 shrink-0 place-items-center rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Sticky Footer / Pagination (matches Harvest) */}
      <div className="harvest-table-footer shrink-0 rounded-[var(--harvest-card-radius)] px-4 py-2.5 md:rounded-none flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 harvest-table-muted">
          <span>
            Showing{' '}
            <strong className="font-semibold harvest-table-ink tabular-nums">
              {pageSize === 'ALL' ? 1 : (safePage - 1) * Number(pageSize) + 1}–
              {pageSize === 'ALL'
                ? sortedFields.length
                : Math.min(sortedFields.length, safePage * Number(pageSize))}
            </strong>{' '}
            of{' '}
            <strong className="font-semibold harvest-table-ink tabular-nums">
              {sortedFields.length}
            </strong>{' '}
            {sortedFields.length === 1 ? 'field' : 'fields'}
          </span>
          <select
            aria-label="Rows per page"
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange?.(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value));
              setCurrentPage(1);
            }}
            className="harvest-table-control min-h-11 px-2.5 py-1 text-xs font-semibold md:min-h-8 cursor-pointer"
          >
            <option value={10}>10 rows</option>
            <option value={15}>15 rows</option>
            <option value={30}>30 rows</option>
            <option value="ALL">All rows</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 harvest-table-muted">
          <span className="harvest-table-stat-chip inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 tabular-nums">
            <span>Page area</span>
            <strong className="harvest-table-ink font-semibold">
              {AREA_FORMAT.format(visibleHa)} ha
            </strong>
          </span>
          <span className="harvest-table-stat-chip inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 tabular-nums">
            <span>Filtered total</span>
            <strong className="harvest-table-ink font-semibold">
              {AREA_FORMAT.format(filteredTotalHa)} ha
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
              className="harvest-table-control grid size-9 md:size-8 place-items-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="px-1.5 font-semibold harvest-table-ink tabular-nums">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              aria-label="Next page"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="harvest-table-control grid size-9 md:size-8 place-items-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
});


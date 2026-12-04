import React, { useMemo, useRef } from 'react';
import {
  ArrowUpDown,
  Map as MapIcon,
  MapPin,
  RotateCcw,
  Rows3,
  Search,
  Sprout,
  X,
} from 'lucide-react';
import { PLANTING_AGE_BANDS } from '../utils/plantingCalculations.js';

export default function PlantingFilterToolbar({
  searchQuery = '',
  onSearchChange,
  haciendaFilter = 'ALL',
  onHaciendaChange,
  varietyFilter = 'ALL',
  onVarietyChange,
  ageBandFilter = 'ALL',
  onAgeBandChange,
  dueFilter = 'ALL',
  sortBy = 'expectedHarvest',
  onSortChange,
  density = 'compact',
  onDensityChange,
  allFields = [],
  filteredCount = 0,
  onResetFilters,
  onOpenMap,
}) {
  const searchInputRef = useRef(null);

  const haciendaOptions = useMemo(() => {
    const counts = new Map();
    for (const field of allFields) {
      const key = String(field.hacienda || '').trim() || 'No hacienda';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => {
      if (a[0] === 'No hacienda') return 1;
      if (b[0] === 'No hacienda') return -1;
      return a[0].localeCompare(b[0]);
    });
  }, [allFields]);

  const varietyOptions = useMemo(() => {
    const counts = new Map();
    for (const field of allFields) {
      const key = String(field.variety || '').trim();
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [allFields]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      haciendaFilter !== 'ALL' ||
      varietyFilter !== 'ALL' ||
      ageBandFilter !== 'ALL' ||
      dueFilter !== 'ALL'
  );

  return (
    <div className="harvest-table-card flex flex-wrap items-center justify-between gap-2 p-2.5 sm:px-3">
      {/* Search input */}
      <div className="relative flex-1 min-w-[220px]">
        <Search
          className="harvest-table-muted w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          ref={searchInputRef}
          type="text"
          aria-label="Search planting fields"
          value={searchQuery}
          onChange={(e) => onSearchChange?.(e.target.value)}
          placeholder="Search planter, hacienda, variety, brgy, city, or notes..."
          className="harvest-table-control w-full h-10 min-h-10 pl-10 pr-9 text-base sm:text-xs font-medium transition-colors"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="Clear search"
            title="Clear search"
            onClick={() => {
              onSearchChange?.('');
              searchInputRef.current?.focus();
            }}
            className="harvest-table-muted harvest-table-hover absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Filters, sort, density, count */}
      <div className="flex flex-wrap items-center gap-2 w-full md:w-auto md:shrink-0">
        {/* Hacienda filter */}
        <label className="relative inline-flex items-center">
          <MapPin
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 harvest-table-muted"
            aria-hidden="true"
          />
          <select
            aria-label="Filter by hacienda"
            value={haciendaFilter}
            onChange={(e) => onHaciendaChange?.(e.target.value)}
            className="harvest-table-control h-10 min-h-10 pl-8 pr-7 text-xs font-semibold cursor-pointer max-w-[175px]"
          >
            <option value="ALL">All Haciendas ({allFields.length})</option>
            {haciendaOptions.map(([name, count]) => (
              <option key={name} value={name}>
                {name} ({count})
              </option>
            ))}
          </select>
        </label>

        {/* Variety filter */}
        <label className="relative inline-flex items-center">
          <Sprout
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 harvest-table-muted"
            aria-hidden="true"
          />
          <select
            aria-label="Filter by variety"
            value={varietyFilter}
            onChange={(e) => onVarietyChange?.(e.target.value)}
            className="harvest-table-control h-10 min-h-10 pl-8 pr-7 text-xs font-semibold cursor-pointer max-w-[165px]"
          >
            <option value="ALL">All Varieties</option>
            {varietyOptions.map(([name, count]) => (
              <option key={name} value={name}>
                {name} ({count})
              </option>
            ))}
          </select>
        </label>

        {/* Age band filter */}
        <select
          aria-label="Filter by crop age"
          value={ageBandFilter}
          onChange={(e) => onAgeBandChange?.(e.target.value)}
          className="harvest-table-control h-10 min-h-10 px-3 text-xs font-semibold cursor-pointer"
        >
          <option value="ALL">All Ages</option>
          {PLANTING_AGE_BANDS.map((band) => (
            <option key={band.key} value={band.key}>
              {band.label}
            </option>
          ))}
        </select>

        {/* Sort selector */}
        <label className="relative inline-flex items-center">
          <ArrowUpDown
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 harvest-table-muted"
            aria-hidden="true"
          />
          <select
            aria-label="Sort planting fields"
            value={sortBy}
            onChange={(e) => onSortChange?.(e.target.value)}
            className="harvest-table-control h-10 min-h-10 pl-8 pr-7 text-xs font-semibold cursor-pointer"
          >
            <option value="expectedHarvest">Sort: Expected harvest</option>
            <option value="plantingDateDesc">Sort: Newest planted</option>
            <option value="ageDesc">Sort: Oldest crop first</option>
            <option value="areaDesc">Sort: Largest area</option>
            <option value="planter">Sort: Planter A–Z</option>
          </select>
        </label>

        {/* Density toggle */}
        {onDensityChange && (
          <button
            type="button"
            onClick={() =>
              onDensityChange(density === 'compact' ? 'comfortable' : 'compact')
            }
            aria-label={
              density === 'compact'
                ? 'Switch to Comfortable row density'
                : 'Switch to Compact row density'
            }
            title={
              density === 'compact'
                ? 'Compact rows (click for Comfortable)'
                : 'Comfortable rows (click for Compact)'
            }
            className="harvest-table-control inline-flex h-10 min-h-10 items-center gap-1.5 px-2.5 text-xs font-semibold cursor-pointer"
          >
            <Rows3 className="h-3.5 w-3.5 harvest-table-muted" aria-hidden="true" />
            <span className="hidden xl:inline">
              {density === 'compact' ? 'Compact' : 'Comfortable'}
            </span>
          </button>
        )}

        {hasActiveFilters && onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="harvest-table-control inline-flex h-10 min-h-10 items-center gap-1.5 px-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}

        {onOpenMap && (
          <button
            type="button"
            onClick={onOpenMap}
            className="inline-flex h-10 min-h-10 items-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-3 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Map</span>
          </button>
        )}

        {/* Live counter pill */}
        <span className="harvest-table-stat-chip hidden sm:inline-flex h-10 items-center gap-1 rounded-lg px-2.5 text-xs tabular-nums harvest-table-muted">
          <strong className="harvest-table-ink font-semibold">
            {filteredCount.toLocaleString('en-PH')}
          </strong>
          <span>of {allFields.length.toLocaleString('en-PH')}</span>
        </span>
      </div>
    </div>
  );
}


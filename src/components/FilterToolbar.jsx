import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Search,
  X,
  ChevronDown,
  Check,
  ArrowUpDown,
  MapPin,
  Building2,
  Rows3,
  Rows4,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';

// True while the viewport is phone-sized (re-evaluates on rotate/resize)
function useIsNarrow(maxWidth = 639) {
  const query = '(max-width: ' + maxWidth + 'px)';
  const [isNarrow, setIsNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const onChange = (e) => setIsNarrow(e.matches);
    setIsNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return isNarrow;
}

function CustomFilterDropdown({
  icon: Icon,
  value,
  options,
  onChange,
  align = 'left',
  minWidth = '165px',
  className = '',
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  const selectedOption =
    options.find((opt) => opt.value === value) || options[0];
  const isFiltered = value !== 'ALL' && value !== 'harvestDate';

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div
      ref={containerRef}
      className={'relative select-none sm:min-w-[var(--mw)] ' + className}
      style={{ '--mw': minWidth }}
    >
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        className={
          'harvest-table-control flex min-h-11 w-full items-center justify-between gap-2 px-3 text-xs font-semibold transition-colors sm:min-h-9' +
          (isFiltered ? ' harvest-table-selected' : '')
        }
      >
        <span className="flex items-center gap-1.5 truncate">
          {Icon && (
            <Icon
              className={
                'w-3.5 h-3.5 shrink-0 ' +
                (isFiltered || isOpen
                  ? 'harvest-table-accent'
                  : 'harvest-table-muted')
              }
            />
          )}
          <span className="truncate">{selectedOption?.label}</span>
        </span>
        <ChevronDown
          className={
            'w-3.5 h-3.5 shrink-0 transition-transform duration-150 ' +
            (isOpen ? 'rotate-180 harvest-table-accent' : 'harvest-table-muted')
          }
        />
      </button>

      {isOpen && (
        <div
          className={
            'harvest-table-menu harvest-table-control absolute z-50 mt-1.5 min-w-full w-56 max-w-[calc(100vw-1.5rem)] py-1.5 max-h-[min(16rem,50vh)] overflow-y-auto animate-drawer-item ' +
            (align === 'right' ? 'right-0' : 'left-0')
          }
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                }}
                className={
                  'harvest-table-focus-inset w-full min-h-11 px-3 py-2 sm:min-h-8 text-left text-xs flex items-center justify-between gap-2 transition-colors ' +
                  (active
                    ? 'harvest-table-selected font-bold'
                    : 'harvest-table-hover font-medium')
                }
              >
                <span className="truncate">{opt.label}</span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {typeof opt.count === 'number' && (
                    <span
                      className={
                        'text-[10px] font-mono px-1.5 py-0.2 rounded-full ' +
                        (active
                          ? 'harvest-table-control'
                          : 'harvest-table-track harvest-table-muted')
                      }
                    >
                      {opt.count}
                    </span>
                  )}
                  {active && (
                    <Check className="harvest-table-accent w-3.5 h-3.5" />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function FilterToolbar({
  searchQuery = '',
  onSearchChange,
  cityFilter = 'ALL',
  onCityChange,
  cities = [],
  associationFilter = 'ALL',
  onAssociationChange,
  associations = [],
  sortBy = 'harvestDate',
  onSortChange,
  statusFilter = 'ALL',
  onStatusFilterChange,
  allLots = [],
  filteredCount = 0,
  density = 'compact',
  onDensityChange,
}) {
  const searchInputRef = useRef(null);
  const isNarrow = useIsNarrow();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  // Build City options with live lot counts
  const cityOptions = useMemo(() => {
    const counts = {};
    allLots.forEach((lot) => {
      if (lot.city) counts[lot.city] = (counts[lot.city] || 0) + 1;
    });
    return [
      { value: 'ALL', label: 'All Cities', count: allLots.length },
      ...cities.map((c) => ({
        value: c,
        label: c,
        count: counts[c] || 0,
      })),
    ];
  }, [cities, allLots]);

  // Build Association options with live lot counts (deduplicated)
  const associationOptions = useMemo(() => {
    const counts = {};
    allLots.forEach((lot) => {
      const assoc = lot.association || 'APSSI';
      counts[assoc] = (counts[assoc] || 0) + 1;
    });
    const uniqueAssocs = Array.from(new Set(associations));
    return [
      { value: 'ALL', label: 'All Associations', count: allLots.length },
      ...uniqueAssocs.map((a) => ({
        value: a,
        label: a,
        count: counts[a] || 0,
      })),
    ];
  }, [associations, allLots]);

  const sortOptions = [
    { value: 'harvestDate', label: 'Sort: Nearest Harvest Date' },
    { value: 'area', label: 'Sort: Largest Hectarage' },
    { value: 'planter', label: 'Sort: Planter Name (A–Z)' },
    { value: 'city', label: 'Sort: City / Municipality' },
  ];

  const activeDropdownCount =
    (cityFilter !== 'ALL' ? 1 : 0) +
    (associationFilter !== 'ALL' ? 1 : 0) +
    (sortBy !== 'harvestDate' ? 1 : 0);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    cityFilter !== 'ALL' ||
    associationFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  const handleResetAll = () => {
    if (onSearchChange) onSearchChange('');
    if (onCityChange) onCityChange('ALL');
    if (onAssociationChange) onAssociationChange('ALL');
    if (onStatusFilterChange) onStatusFilterChange('ALL');
    if (onSortChange) onSortChange('harvestDate');
  };

  return (
    <div className="harvest-table-card flex flex-wrap items-center justify-between gap-2 p-3 sm:px-4">
      {/* Top Row on Mobile / Left Side on Desktop: Search Input + Mobile Filter Toggle */}
      <div className="flex items-center gap-2 w-full sm:w-auto sm:flex-1 sm:min-w-[240px]">
        <div className="relative flex-1">
          <Search className="harvest-table-muted w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={
              isNarrow
                ? 'Search planter, lot, place…'
                : 'Search planter, Lot ID, contact, hacienda, brgy, or city...'
            }
            className="harvest-table-control w-full min-h-11 pl-9 pr-11 text-base font-medium transition-colors sm:min-h-9 sm:pr-9 sm:text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                searchInputRef.current?.focus();
              }}
              title="Clear search"
              className="harvest-table-muted harvest-table-hover absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-md transition-colors sm:size-9"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Mobile-only compact Filters button so dropdowns don't push the list down */}
        <button
          type="button"
          onClick={() => setMobileFiltersOpen((prev) => !prev)}
          className={
            'harvest-table-control sm:hidden min-h-11 px-3 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors' +
            (mobileFiltersOpen || activeDropdownCount > 0 ? ' harvest-table-selected' : '')
          }
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Filters</span>
          {activeDropdownCount > 0 && (
            <span className="harvest-table-track px-1.5 py-0.2 rounded-full text-[10px] font-bold">
              {activeDropdownCount}
            </span>
          )}
        </button>
      </div>

      {/* Active filter chips on mobile when drawer is closed */}
      {isNarrow && !mobileFiltersOpen && hasActiveFilters && (
        <div className="w-full flex items-center gap-1.5 overflow-x-auto py-0.5 text-[11px]">
          {cityFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => onCityChange('ALL')}
              className="harvest-table-control harvest-table-selected inline-flex min-h-11 items-center gap-1 px-2 font-semibold shrink-0"
            >
              <span>{cityFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}
          {associationFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => onAssociationChange('ALL')}
              className="harvest-table-control harvest-table-selected inline-flex min-h-11 items-center gap-1 px-2 font-semibold shrink-0"
            >
              <span>{associationFilter}</span>
              <X className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={handleResetAll}
            className="harvest-table-control ml-auto min-h-11 font-semibold shrink-0 px-2"
          >
            Reset all
          </button>
        </div>
      )}

      {/* Right: Custom Filter Dropdowns + Density Toggle + Live Count Badge */}
      <div
        className={
          (isNarrow && !mobileFiltersOpen ? 'hidden ' : 'grid ') +
          'grid-cols-2 gap-2 w-full sm:flex sm:flex-wrap sm:items-center sm:w-auto sm:shrink-0'
        }
      >
        <CustomFilterDropdown
          icon={MapPin}
          value={cityFilter}
          options={cityOptions}
          onChange={onCityChange}
          minWidth="150px"
        />

        <CustomFilterDropdown
          icon={Building2}
          value={associationFilter}
          options={associationOptions}
          onChange={onAssociationChange}
          align="right"
          minWidth="170px"
        />

        <CustomFilterDropdown
          icon={ArrowUpDown}
          value={sortBy}
          options={sortOptions}
          onChange={onSortChange}
          align="right"
          minWidth="215px"
          className="col-span-2 sm:col-span-1"
        />

        {/* Row Density Toggle */}
        {onDensityChange && (
          <button
            type="button"
            onClick={() =>
              onDensityChange(density === 'compact' ? 'comfortable' : 'compact')
            }
            title={
              density === 'compact'
                ? 'Switch to Comfortable row spacing'
                : 'Switch to Compact row spacing'
            }
            className="harvest-table-control h-9 px-2.5 text-xs font-semibold hidden lg:inline-flex items-center gap-1.5 transition-colors"
          >
            {density === 'compact' ? (
              <>
                <Rows4 className="harvest-table-muted w-3.5 h-3.5" />
                <span>Compact</span>
              </>
            ) : (
              <>
                <Rows3 className="harvest-table-accent w-3.5 h-3.5" />
                <span>Spacious</span>
              </>
            )}
          </button>
        )}

        {/* Active Filter Reset Pill */}
        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleResetAll}
            className="harvest-table-control col-span-2 sm:col-span-1 justify-center min-h-11 sm:min-h-9 px-2.5 text-xs font-bold inline-flex items-center gap-1 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        )}

        {/* Compact Lot Counter Pill */}
        <div className="harvest-table-track harvest-table-muted hidden xl:flex items-center h-9 px-3 rounded-full text-[11px] font-medium tabular-nums">
          <span>
            <strong className="harvest-table-ink font-bold">
              {filteredCount}
            </strong>{' '}
            / {allLots.length} lots
          </span>
        </div>
      </div>
    </div>
  );
}

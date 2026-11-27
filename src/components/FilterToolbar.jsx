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
function useIsNarrow() {
  const query = '(width < 768px)';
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
          'harvest-table-control flex h-10 min-h-10 w-full items-center justify-between gap-2 px-3 text-xs font-semibold transition-colors' +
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
  const filterTriggerRef = useRef(null);
  const filterSheetRef = useRef(null);
  const dragStart = useRef(null);
  const filterSheetId = React.useId();
  const [draft, setDraft] = useState(null);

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

  if (isNarrow) {
    const defaults = { city: 'ALL', association: 'ALL', sort: 'harvestDate', density: 'compact' };
    const activeCount = activeDropdownCount + (density !== defaults.density ? 1 : 0);

    function openFilters() {
      setDraft({ city: cityFilter, association: associationFilter, sort: sortBy, density });
      const stickyWrap = filterTriggerRef.current?.closest('.cane-mobile-sticky-toolbar');
      if (stickyWrap) stickyWrap.dataset.toolbarHidden = 'false';
      filterSheetRef.current.showModal();
    }

    function applyFilters(event) {
      event.preventDefault();
      if (!draft) return;
      onCityChange?.(draft.city);
      onAssociationChange?.(draft.association);
      onSortChange?.(draft.sort);
      onDensityChange?.(draft.density);
      filterSheetRef.current.close();
    }

    return (
      <>
        <div className="harvest-table-card flex flex-col gap-2 p-2.5">
          <div className="relative w-full">
            <label htmlFor={filterSheetId + '-search'} className="sr-only">Search planter lots</label>
            <Search className="harvest-table-muted pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2" aria-hidden="true" />
            <input
              id={filterSheetId + '-search'}
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onFocus={(event) => {
                const stickyWrap = event.currentTarget.closest('.cane-mobile-sticky-toolbar');
                if (stickyWrap) stickyWrap.dataset.toolbarHidden = 'false';
              }}
              onChange={event => onSearchChange(event.target.value)}
              placeholder="Search planter, lot ID, hacienda, brgy, city..."
              className="harvest-table-control min-h-11 w-full pl-10 pr-11 text-base font-medium"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  onSearchChange('');
                  searchInputRef.current?.focus();
                }}
                className="harvest-table-muted harvest-table-hover absolute right-0.5 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button ref={filterTriggerRef} type="button" aria-haspopup="dialog" aria-controls={filterSheetId} onClick={openFilters}
                className={'harvest-table-control flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-xs font-semibold active:bg-[var(--harvest-selected)] ' + (activeCount ? 'harvest-table-selected' : '')}>
                <SlidersHorizontal className="size-4" aria-hidden="true" />
                <span>Filters</span>
                {activeCount > 0 && (
                  <span className="harvest-table-track grid size-5 place-items-center rounded-full tabular-nums">
                    {activeCount}<span className="sr-only"> active</span>
                  </span>
                )}
              </button>
              {(hasActiveFilters || activeCount > 0) && (
                <button type="button" onClick={() => { handleResetAll(); onDensityChange?.(defaults.density); filterTriggerRef.current.focus(); }}
                  className="harvest-table-control min-h-11 shrink-0 px-3 text-xs font-semibold active:bg-[var(--harvest-selected)]">
                  Clear<span className="sr-only"> all filters</span>
                </button>
              )}
            </div>
            <span className="harvest-table-muted px-1 text-xs font-medium tabular-nums">
              <strong className="harvest-table-ink font-semibold">{filteredCount.toLocaleString('en-PH')}</strong> of {allLots.length.toLocaleString('en-PH')} lots
            </span>
          </div>
        </div>

        <dialog ref={filterSheetRef} id={filterSheetId} aria-labelledby={filterSheetId + '-title'}
          className="cane-table-filter-sheet m-0 mt-auto w-full max-w-none overflow-hidden rounded-t-2xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)]"
          onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
          onClose={() => { dragStart.current = null; }}>
          <form onSubmit={applyFilters} className="flex max-h-[inherit] min-h-0 flex-col">
            <header className="shrink-0 px-4 pb-3">
              <button type="button" aria-label="Close filters" className="cane-table-filter-handle grid min-h-12 w-full place-items-center rounded-md"
                onClick={event => { if (event.detail === 0) filterSheetRef.current.close(); }}
                onPointerDown={event => {
                  if (event.button !== 0) return;
                  dragStart.current = event.clientY;
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerUp={event => {
                  if (dragStart.current !== null) {
                    const distance = event.clientY - dragStart.current;
                    if (Math.abs(distance) < 10 || distance >= 64) filterSheetRef.current.close();
                  }
                  dragStart.current = null;
                }}
                onPointerCancel={() => { dragStart.current = null; }}>
                <span className="h-1 w-8 rounded-full bg-[var(--harvest-muted)]" aria-hidden="true" />
              </button>
              <h2 id={filterSheetId + '-title'} className="text-lg font-semibold">Filters</h2>
            </header>
            {draft && (
              <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-y-contain px-4 pb-4">
                {[
                  { key: 'city', label: 'City', options: cityOptions, enabled: onCityChange },
                  { key: 'association', label: 'Association', options: associationOptions, enabled: onAssociationChange },
                  { key: 'sort', label: 'Sort', options: sortOptions, enabled: onSortChange },
                ].map(({ key, label, options, enabled }) => (
                  <label className="grid gap-1 text-sm font-medium" key={key}>
                    {label}
                    <select value={draft[key]} disabled={!enabled} className="harvest-table-control min-h-12 w-full px-3 text-base"
                      onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))}>
                      {options.map(option => (
                        <option value={option.value} key={option.value}>
                          {option.label}{typeof option.count === 'number' ? ` (${option.count})` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                {onDensityChange && (
                  <label className="harvest-table-control flex min-h-12 items-center gap-3 px-3 text-sm font-medium">
                    <input type="checkbox" checked={draft.density === 'compact'} className="size-4"
                      onChange={event => setDraft(current => ({ ...current, density: event.target.checked ? 'compact' : 'comfortable' }))} />
                    Compact lot cards
                  </label>
                )}
              </div>
            )}
            <footer className="cane-table-filter-footer harvest-table-divider flex shrink-0 gap-2 border-t p-4">
              <button type="button" onClick={() => setDraft(defaults)}
                className="harvest-table-control min-h-12 flex-1 text-sm font-semibold active:bg-[var(--harvest-selected)]">Reset</button>
              <button type="submit" className="harvest-table-control harvest-table-primary min-h-12 flex-1 text-sm font-semibold">Apply</button>
            </footer>
          </form>
        </dialog>
      </>
    );
  }

  return (
    <div className="harvest-table-card flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 sm:px-4">
      {/* Search input */}
      <div className="flex items-center gap-2 w-full md:w-auto md:flex-1 md:min-w-[260px]">
        <div className="relative flex-1">
          <Search className="harvest-table-muted w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            aria-label="Search planter lots"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search planter, Lot ID, contact, hacienda, brgy, or city..."
            className="harvest-table-control w-full h-10 min-h-10 pl-10 pr-9 text-xs font-medium transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                onSearchChange('');
                searchInputRef.current?.focus();
              }}
              title="Clear search"
              className="harvest-table-muted harvest-table-hover absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Right: Custom Filter Dropdowns + Density Toggle + Live Count */}
      <div className="flex flex-wrap items-center gap-2 w-full md:w-auto md:shrink-0">
        <CustomFilterDropdown
          icon={MapPin}
          value={cityFilter}
          options={cityOptions}
          onChange={onCityChange}
          minWidth="148px"
        />

        <CustomFilterDropdown
          icon={Building2}
          value={associationFilter}
          options={associationOptions}
          onChange={onAssociationChange}
          align="right"
          minWidth="164px"
        />

        <CustomFilterDropdown
          icon={ArrowUpDown}
          value={sortBy}
          options={sortOptions}
          onChange={onSortChange}
          align="right"
          minWidth="205px"
        />

        {/* Row Density Toggle */}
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
                ? 'Switch to Comfortable row spacing'
                : 'Switch to Compact row spacing'
            }
            className="harvest-table-control h-10 min-h-10 px-3 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            {density === 'compact' ? (
              <>
                <Rows4 className="harvest-table-muted w-3.5 h-3.5" />
                <span>Compact</span>
              </>
            ) : (
              <>
                <Rows3 className="harvest-table-accent w-3.5 h-3.5" />
                <span>Comfortable</span>
              </>
            )}
          </button>
        )}

        {/* Active Filter Reset Pill */}
        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleResetAll}
            className="harvest-table-control h-10 min-h-10 px-3 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        )}

        {/* Subtle Lot Counter Pill */}
        <div className="harvest-table-control harvest-table-track harvest-table-muted flex items-center h-10 px-3 text-xs font-medium tabular-nums whitespace-nowrap">
          <span>
            <strong className="harvest-table-ink font-semibold">
              {filteredCount.toLocaleString('en-PH')}
            </strong>{' '}
            of {allLots.length.toLocaleString('en-PH')} lots
          </span>
        </div>
      </div>
    </div>
  );
}

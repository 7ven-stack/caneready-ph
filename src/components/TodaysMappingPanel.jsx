import { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CalendarDays, Check, ChevronDown, ChevronUp, Crosshair, RotateCcw, X } from 'lucide-react';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';
import { groupMappingEntriesByHour, isValidHarvestDay, shiftHarvestDay } from '../utils/todaysMapping.js';

const areaFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' });
const timeFormat = new Intl.DateTimeFormat('en-PH', { timeStyle: 'short', timeZone: 'Asia/Manila' });
const count = (number, label) => `${number} ${label}${number === 1 ? '' : 's'}`;
const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)]';
const SKELETON_ROWS = [
  { nameW: '68%', subW: '52%' },
  { nameW: '58%', subW: '44%' },
  { nameW: '74%', subW: '56%' },
  { nameW: '62%', subW: '48%' },
];

export default function TodaysMappingPanel({
  panelRef,
  day,
  todayDay = day,
  onChangeDay,
  summary,
  highlight,
  onHighlight,
  onClear,
  onClose,
  isLoading = false,
  loadError = false,
  onRetry,
  isMobileSheet = false,
  hidden = false,
  sheetSnap = 'half',
  sheetHeight,
  sheetHalfH = 360,
  sheetFullH = 600,
  onSheetSnapChange,
  onSheetDragChange,
  itemLabel = 'lot',
  hideRawUuid = false,
}) {
  const [sortOrder, setSortOrder] = useState('newest');
  const dragRef = useRef(null);
  const isPanelLoading = isLoading && summary.lotCount === 0;
  const showSkeleton = useDelayedSkeleton(isPanelLoading);
  const missingBoundaries = summary.lotCount - summary.mappedLots.length;
  const isAllHighlighted = highlight?.lotId === null;
  const hasSingleHighlight = Boolean(highlight && highlight.lotId !== null);
  const sortLabel = sortOrder === 'newest' ? 'Newest first' : 'Oldest first';
  const nextSortLabel = sortOrder === 'newest' ? 'oldest first' : 'newest first';

  const yesterdayDay = useMemo(() => shiftHarvestDay(todayDay, -1), [todayDay]);
  const isToday = day === todayDay;
  const isYesterday = day === yesterdayDay;
  const isCustomDate = !isToday && !isYesterday;
  const formattedDate = useMemo(
    () => (isValidHarvestDay(day) ? dateFormat.format(new Date(`${day}T00:00:00Z`)) : day),
    [day]
  );

  const hourGroups = useMemo(
    () => groupMappingEntriesByHour(summary.entries, sortOrder),
    [summary.entries, sortOrder]
  );

  const handleSelectDay = (nextDay) => {
    if (!onChangeDay || !isValidHarvestDay(nextDay) || nextDay > todayDay) return;
    onChangeDay(nextDay);
  };

  const handleDateInputChange = (event) => {
    const value = event.target.value;
    if (!value) {
      handleSelectDay(todayDay);
      return;
    }
    handleSelectDay(value);
  };

  const startHandleDrag = (event) => {
    if (!isMobileSheet || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const startH = sheetHeight ?? (sheetSnap === 'full' ? sheetFullH : sheetHalfH);
    dragRef.current = {
      startY: event.clientY,
      startH,
      lastY: event.clientY,
      lastT: event.timeStamp,
      v: 0,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is a nicety, not a requirement */
    }
  };

  const moveHandleDrag = (event) => {
    const d = dragRef.current;
    if (!d) return;
    const dy = d.startY - event.clientY;
    if (!d.moved && Math.abs(dy) < 5) return;
    d.moved = true;
    const dt = Math.max(1, event.timeStamp - d.lastT);
    d.v = (d.lastY - event.clientY) / dt;
    d.lastY = event.clientY;
    d.lastT = event.timeStamp;
    onSheetDragChange?.(Math.max(120, Math.min(sheetFullH, d.startH + dy)));
  };

  const finishHandleDrag = (event, cancelled) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d) return;
    if (!d.moved) {
      onSheetDragChange?.(null);
      if (!cancelled) onSheetSnapChange?.(sheetSnap === 'full' ? 'half' : 'full');
      return;
    }
    const endY = cancelled ? d.lastY : event.clientY;
    const dropH = Math.max(120, Math.min(sheetFullH, d.startH + (d.startY - endY)));
    const projected = dropH + d.v * 160;
    onSheetDragChange?.(null);
    if (!cancelled && projected < sheetHalfH - 96) {
      onClose();
      return;
    }
    const midpoint = (sheetHalfH + sheetFullH) / 2;
    onSheetSnapChange?.(projected >= midpoint ? 'full' : 'half');
  };

  const isExpanded = sheetSnap === 'full';
  const containerClass = isMobileSheet
    ? 'cane-map-sheet relative flex w-full shrink-0 flex-col overflow-hidden rounded-t-3xl border-t border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-[var(--cane-map-shadow)]'
    : 'absolute inset-x-2 top-[7.5rem] z-[465] flex max-h-[calc(100%_-_11.5rem)] flex-col overflow-hidden rounded-xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-xl md:left-auto md:right-3 md:top-3 md:max-h-[min(78%,34rem)] md:w-80';

  return (
    <section
      ref={panelRef}
      id="todays-mapping"
      role={isMobileSheet ? 'dialog' : undefined}
      aria-labelledby="todays-mapping-title"
      hidden={hidden}
      style={isMobileSheet && sheetHeight ? { height: `${sheetHeight}px` } : undefined}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      className={containerClass}
    >
      {isMobileSheet && (
        <div
          role="button"
          tabIndex={0}
          aria-label={isExpanded ? 'Shrink today’s mapping to half height or drag to resize' : 'Expand today’s mapping to full list or drag to resize'}
          aria-expanded={isExpanded}
          onPointerDown={startHandleDrag}
          onPointerMove={moveHandleDrag}
          onPointerUp={(event) => finishHandleDrag(event, false)}
          onPointerCancel={(event) => finishHandleDrag(event, true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onSheetSnapChange?.(isExpanded ? 'half' : 'full');
            } else if (event.key === 'ArrowUp' || event.key === 'End') {
              event.preventDefault();
              onSheetSnapChange?.('full');
            } else if (event.key === 'ArrowDown' || event.key === 'Home') {
              event.preventDefault();
              onSheetSnapChange?.('half');
            }
          }}
          className="cane-map-sheet-handle relative flex min-h-[48px] shrink-0 items-center justify-center touch-none select-none cursor-grab active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--harvest-focus)]"
        >
          <span className="block h-1.5 w-10 rounded-full bg-[var(--cr-border-strong)]" aria-hidden="true" />
          <span className="absolute right-[max(1rem,env(safe-area-inset-right,0px))] top-1/2 -translate-y-1/2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--harvest-muted)]">
            {isExpanded ? 'Half' : 'Expand'}
            {isExpanded ? (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </div>
      )}

      <header className={`shrink-0 border-b border-[var(--harvest-divider)] px-3 ${isMobileSheet ? 'pt-0.5 pb-2' : 'py-2.5'}`}>
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--harvest-green-tint)] text-[var(--harvest-teal)]">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="todays-mapping-title" className="truncate text-sm font-bold text-[var(--harvest-ink)]">
              Today’s mapping
            </h2>
            <p className="truncate text-xs text-[var(--harvest-muted)]">
              {formattedDate} · Philippine time
            </p>
          </div>
          <button
            type="button"
            autoFocus
            aria-label="Close today’s mapping"
            onClick={onClose}
            className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg text-[var(--harvest-muted)] hover:bg-[var(--harvest-row-hover)] hover:text-[var(--harvest-ink)] ${focus}`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {onChangeDay && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Mapping date">
            <button
              type="button"
              aria-pressed={isToday}
              onClick={() => handleSelectDay(todayDay)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs transition-colors ${
                isToday
                  ? 'border-[var(--harvest-teal)] bg-[var(--harvest-green-tint)] font-bold text-[var(--harvest-ink)]'
                  : 'border-[var(--harvest-divider)] bg-[var(--harvest-surface)] font-semibold text-[var(--harvest-muted)] hover:bg-[var(--harvest-row-hover)] hover:text-[var(--harvest-ink)]'
              } ${focus}`}
            >
              {isToday && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-teal)]" aria-hidden="true" />}
              <span>Today</span>
            </button>
            <button
              type="button"
              aria-pressed={isYesterday}
              onClick={() => handleSelectDay(yesterdayDay)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs transition-colors ${
                isYesterday
                  ? 'border-[var(--harvest-teal)] bg-[var(--harvest-green-tint)] font-bold text-[var(--harvest-ink)]'
                  : 'border-[var(--harvest-divider)] bg-[var(--harvest-surface)] font-semibold text-[var(--harvest-muted)] hover:bg-[var(--harvest-row-hover)] hover:text-[var(--harvest-ink)]'
              } ${focus}`}
            >
              {isYesterday && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-teal)]" aria-hidden="true" />}
              <span>Yesterday</span>
            </button>
            <input
              type="date"
              aria-label="Choose mapping date (Philippine time)"
              value={day}
              max={todayDay}
              onChange={handleDateInputChange}
              className={`min-h-[44px] min-w-[7.5rem] flex-1 rounded-lg border px-2 text-xs tabular-nums text-[var(--harvest-ink)] transition-colors ${
                isCustomDate
                  ? 'border-[var(--harvest-teal)] bg-[var(--harvest-green-tint)] font-bold'
                  : 'border-[var(--harvest-divider)] bg-[var(--harvest-surface)] font-medium'
              } ${focus}`}
            />
          </div>
        )}
      </header>

      {showSkeleton ? (
        <div role="status" aria-busy="true" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
          <span className="sr-only">Loading mapping summary…</span>
          <div className="rounded-lg border border-[var(--cr-divider)] bg-[var(--harvest-track)] p-3 space-y-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-3 w-36" />
          </div>
          <div className="mt-3 space-y-1">
            {SKELETON_ROWS.map((row, idx) => (
              <div key={idx} className="flex min-h-[44px] items-center gap-2 px-1 py-2">
                <Skeleton className="h-3.5 w-[4.25rem] shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-3.5" style={{ width: row.nameW }} />
                  <Skeleton className="h-3" style={{ width: row.subW }} />
                </div>
                <Skeleton className="h-3.5 w-12 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      ) : isPanelLoading ? (
        <div role="status" aria-busy="true" className="min-h-[160px] p-3">
          <span className="sr-only">Loading mapping summary…</span>
        </div>
      ) : loadError && summary.lotCount === 0 ? (
        <div role="alert" className="p-4 text-center space-y-2">
          <p className="text-sm font-semibold text-[var(--harvest-ink)]">Couldn’t load mapping data</p>
          <p className="text-xs text-[var(--harvest-muted)]">Check your connection and try again.</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className={`mt-1 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-4 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] ${focus}`}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      ) : !summary.lotCount ? (
        <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
          <span className="mb-2 grid h-10 w-10 place-items-center rounded-full bg-[var(--harvest-track)] text-[var(--harvest-muted)]">
            <CalendarDays className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="text-sm font-semibold text-[var(--harvest-ink)]">
            No {itemLabel}s mapped on {formattedDate}
          </p>
          <p className="mt-1 text-xs text-[var(--harvest-muted)]">
            {isToday
              ? `Newly registered ${itemLabel}s will appear here as they are mapped.`
              : 'Select another date or switch back to Today.'}
          </p>
        </div>
      ) : (
        <>
          <div className={`shrink-0 border-b border-[var(--harvest-divider)] px-3 ${isMobileSheet ? 'pt-2 pb-1' : 'pt-3 pb-1.5'}`}>
            <div
              aria-live="polite"
              className={`rounded-lg border border-[var(--cr-divider)] bg-[var(--harvest-green-tint)] px-3 ${isMobileSheet ? 'py-2' : 'py-2.5'}`}
            >
              <p className="text-xs font-medium text-[var(--harvest-teal)]">Total registered area</p>
              <div className={isMobileSheet ? 'flex flex-wrap items-baseline justify-between gap-x-2' : ''}>
                <p className="text-xl font-bold tabular-nums text-[var(--harvest-ink)]">
                  {areaFormat.format(summary.totalHa)} <span className="text-sm font-semibold">ha</span>
                </p>
                <p className="mt-0.5 text-xs tabular-nums text-[var(--harvest-muted)]">
                  {count(summary.planterCount, 'planter')} · {count(summary.lotCount, 'lot')}
                </p>
              </div>
            </div>

            {summary.mappedLots.length > 0 && (
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  aria-pressed={isAllHighlighted}
                  onClick={() => (isAllHighlighted ? onClear() : onHighlight(null, summary.mappedLots))}
                  className={
                    isAllHighlighted
                      ? `inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--harvest-blue)] bg-[var(--harvest-blue-tint)] px-3 text-xs font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-row-hover)] ${focus}`
                      : `inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-3 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] ${focus}`
                  }
                >
                  {isAllHighlighted ? (
                    <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {isAllHighlighted ? 'Clear highlight' : 'Highlight all'}
                </button>
                {hasSingleHighlight && (
                  <button
                    type="button"
                    onClick={onClear}
                    className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-3 text-xs font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-row-hover)] ${focus}`}
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            <div className="mt-1 flex items-center justify-between gap-2">
              <h3 id="todays-mapping-list-title" className="text-xs font-semibold uppercase tracking-wide text-[var(--harvest-muted)]">
                Mapped lots
              </h3>
              <button
                type="button"
                aria-label={`Sort order: ${sortLabel}. Switch to ${nextSortLabel}`}
                onClick={() => setSortOrder((current) => (current === 'newest' ? 'oldest' : 'newest'))}
                className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-row-hover)] ${focus}`}
              >
                {sortOrder === 'newest' ? (
                  <ArrowDown className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-teal)]" aria-hidden="true" />
                ) : (
                  <ArrowUp className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-teal)]" aria-hidden="true" />
                )}
                <span>{sortLabel}</span>
              </button>
            </div>
          </div>

          <div
            aria-labelledby="todays-mapping-list-title"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          >
            {hourGroups.map((group) => (
              <div key={group.key}>
                <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-y border-[var(--cr-divider)] bg-[var(--harvest-header-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--harvest-muted)]">
                  <span className="truncate">
                    {group.label} · <span className="tabular-nums">{count(group.lotCount, 'lot')}</span> ·{' '}
                    <span className="tabular-nums">{areaFormat.format(group.totalHa)} ha</span>
                  </span>
                </div>
                <ul
                  aria-label={`${group.label}, ${sortLabel.toLowerCase()}`}
                  className="divide-y divide-[var(--cr-divider)]"
                >
                  {group.entries.map(({ lot, name, registeredAt, areaHa }) => {
                    const isSelected = highlight?.lotId === lot.id;
                    const hacienda = String(lot.hacienda || '').trim();
                    const barangay = String(lot.barangay || '').trim();
                    const location = hacienda || barangay;
                    const fullRowText = [
                      name,
                      lot.id,
                      hacienda,
                      barangay && barangay !== hacienda ? barangay : '',
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    const rowTitle = lot.hasMappedBoundary
                      ? fullRowText
                      : `${fullRowText} · No saved boundary to highlight`;
                    return (
                      <li key={lot.id}>
                        <button
                          type="button"
                          disabled={!lot.hasMappedBoundary}
                          aria-pressed={isSelected}
                          title={rowTitle}
                          onClick={() => onHighlight(lot.id, [lot])}
                          className={`flex min-h-[44px] w-full items-start gap-2 border-l-[3px] px-2.5 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
                            isSelected
                              ? 'border-l-[var(--harvest-blue)] bg-[var(--harvest-blue-tint)]'
                              : 'border-l-transparent enabled:hover:bg-[var(--harvest-row-hover)]'
                          } ${focus}`}
                        >
                          <time
                            dateTime={registeredAt.toISOString()}
                            className={`w-[4.25rem] shrink-0 whitespace-nowrap pt-0.5 text-xs tabular-nums ${
                              isSelected
                                ? 'font-bold text-[var(--harvest-ink)]'
                                : 'font-medium text-[var(--harvest-muted)]'
                            }`}
                          >
                            {timeFormat.format(registeredAt)}
                          </time>
                          <span className="min-w-0 flex-1">
                            <span className="line-clamp-2 break-words text-sm font-semibold leading-snug text-[var(--harvest-ink)]">
                              {name}
                            </span>
                            <span className="mt-0.5 block truncate text-xs font-normal leading-snug text-[var(--harvest-muted)]">
                              {hideRawUuid ? (
                                [lot.variety, location].filter(Boolean).join(' · ') || 'Planting field'
                              ) : (
                                <>
                                  <span className="font-medium">{lot.id}</span>
                                  {location ? ` · ${location}` : ''}
                                </>
                              )}
                            </span>
                          </span>
                          <span className="shrink-0 whitespace-nowrap pt-0.5 text-right text-xs font-semibold tabular-nums text-[var(--harvest-ink)]">
                            {areaFormat.format(areaHa)} ha
                          </span>
                          <span className="flex shrink-0 items-center gap-1 pt-0.5" aria-hidden="true">
                            {isSelected && (
                              <Check className="h-3.5 w-3.5 text-[var(--harvest-blue)]" />
                            )}
                            {lot.hasMappedBoundary ? (
                              <Crosshair
                                className={`h-3.5 w-3.5 ${
                                  isSelected
                                    ? 'text-[var(--harvest-blue)]'
                                    : 'text-[var(--harvest-muted)]'
                                }`}
                              />
                            ) : (
                              <span className="block h-3.5 w-3.5" />
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}

            {missingBoundaries > 0 && (
              <p className="border-t border-[var(--cr-divider)] px-3 py-2.5 text-xs text-[var(--harvest-muted)]">
                {count(missingBoundaries, 'lot')} without a saved boundary can’t be highlighted.
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

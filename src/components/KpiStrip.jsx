import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { getKpiStatusBucket, sumParcelAreaHa } from '../utils/caneCalculations';
import { TABLET_UP_MEDIA_QUERY } from '../utils/viewport.js';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';

const STATUS_CATEGORIES = [
  {
    key: 'Partially Harvested',
    label: 'Partially harvested',
    shortLabel: 'Partial cut',
  },
  {
    key: 'Harvest Ongoing',
    label: 'Ongoing',
    shortLabel: 'Ongoing',
  },
  {
    key: 'Harvest Due',
    label: 'Harvest due (≤7d)',
    shortLabel: 'Due ≤7d',
  },
  {
    key: 'Upcoming',
    label: 'Upcoming (8–30d)',
    shortLabel: 'Upcoming',
  },
  {
    key: 'Planned Later',
    label: 'Planned later (>30d)',
    cardLabel: 'Planned later',
    shortLabel: 'Planned later',
  },
  {
    key: 'Fully Harvested',
    label: 'Fully harvested',
    shortLabel: 'Fully harvested',
  },
  {
    key: 'No Date Set',
    label: 'No date set',
    shortLabel: 'No date',
  },
];

const LOT_FORMAT = new Intl.NumberFormat('en-PH');
const AREA_FORMAT = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const FILTER_FOCUS = 'harvest-table-focus-inset focus-visible:z-10';
const MOBILE_CHIP = 'harvest-table-control harvest-table-focus-inset grid !min-h-14 min-w-0 place-content-center gap-0.5 !rounded-full px-1 py-0.5 text-center text-xs font-semibold leading-tight enabled:active:opacity-80 disabled:opacity-60 motion-safe:transition-colors motion-safe:duration-200';

function formatShare(pct) {
  return pct > 0 && pct < 1 ? '<1%' : Math.round(pct) + '%';
}

export default function KpiStrip({
  lots = [],
  statusFilter = 'ALL',
  onSelectStatus,
  isLoading = false,
}) {
  const [hoveredKey, setHoveredKey] = useState(null);
  const moreRef = useRef(null);
  const statusSheetRef = useRef(null);
  const dragStart = useRef(null);
  const statusSheetId = useId();
  const [isStatusSheetOpen, setIsStatusSheetOpen] = useState(false);

  useEffect(() => {
    if (!isStatusSheetOpen) return;
    const desktop = window.matchMedia(TABLET_UP_MEDIA_QUERY);
    const closeOnDesktop = (event) => {
      if (event.matches) statusSheetRef.current?.close();
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [isStatusSheetOpen]);

  const metrics = useMemo(() => {
    const totalLots = lots.length;
    const totalHa = sumParcelAreaHa(lots, { round: false });
    const byStatus = STATUS_CATEGORIES.map((cat) => {
      const matched = lots.filter((lot) => getKpiStatusBucket(lot) === cat.key);
      const ha = sumParcelAreaHa(matched, { round: false });
      const pct = totalHa > 0 ? (ha / totalHa) * 100 : 0;

      return {
        ...cat,
        count: matched.length,
        ha,
        pct,
      };
    });

    return {
      totalLots,
      totalHa,
      byStatus,
    };
  }, [lots]);

  // Mouse-only hover: on touch screens a tap would otherwise leave the tooltip stuck open
  const hoverProps = (key) => ({
    onPointerEnter: (e) => {
      if (e.pointerType === 'mouse') setHoveredKey(key);
    },
    onPointerLeave: () => setHoveredKey(null),
  });

  const handleCardClick = (key) => {
    if (!onSelectStatus) return;
    if (key === 'ALL') {
      onSelectStatus('ALL');
    } else {
      onSelectStatus(statusFilter === key ? 'ALL' : key);
    }
  };

  const isInitialLoading = isLoading && lots.length === 0;
  const showSkeleton = useDelayedSkeleton(isInitialLoading);
  const canSelectStatus = Boolean(onSelectStatus) && !isInitialLoading && !showSkeleton;
  const summaries = [
    { key: 'ALL', label: 'All planter lots', count: metrics.totalLots, ha: metrics.totalHa },
    ...metrics.byStatus,
  ];
  const extraStatuses = summaries.slice(3);
  const activeExtra = extraStatuses.find(stat => stat.key === statusFilter);
  const mobileStatuses = [summaries[0], summaries[1], activeExtra ?? summaries[2]];
  const sheetStatuses = summaries.filter(stat => !mobileStatuses.includes(stat));

  return (
    <section
      aria-label="Planter lot summary"
      aria-busy={isLoading}
      className="harvest-table-card overflow-hidden"
    >
      <div className="tablet:hidden">
        <div className="grid grid-cols-4 gap-1 p-1">
          {mobileStatuses.map((stat, index) => {
            const selected = statusFilter === stat.key;
            return (
              <button key={index === 2 ? 'last-visible-status' : stat.key} type="button" data-harvest-status={stat.key}
                aria-pressed={selected} disabled={!canSelectStatus} onClick={() => handleCardClick(stat.key)}
                className={MOBILE_CHIP + (selected ? ' harvest-table-selected' : '')}>
                <span>{stat.shortLabel || 'All'}</span>
                <span className="flex items-center justify-center gap-1.5">
                  <span aria-hidden="true" className={'size-2 shrink-0 rounded-full ' +
                    (stat.key === 'ALL' ? 'bg-[var(--harvest-muted)]' : 'harvest-table-status-mark')} />
                  {showSkeleton ? (
                    <Skeleton className="h-3.5 w-7" rounded="sm" />
                  ) : (
                    <span className="harvest-table-muted tabular-nums">{isInitialLoading ? '—' : LOT_FORMAT.format(stat.count)}</span>
                  )}
                  {selected && <Check className="harvest-table-accent size-3.5 shrink-0" aria-hidden="true" />}
                </span>
              </button>
            );
          })}
          <button ref={moreRef} type="button" aria-haspopup="dialog" aria-expanded={isStatusSheetOpen}
            aria-controls={statusSheetId} disabled={!canSelectStatus} data-harvest-status={activeExtra?.key}
            aria-label={activeExtra ? 'More statuses, selected: ' + activeExtra.label : 'More statuses'}
            className={MOBILE_CHIP}
            onClick={() => {
              statusSheetRef.current.showModal();
              setIsStatusSheetOpen(true);
            }}>
            <span className="flex items-center justify-center gap-1">
              More
              {activeExtra && <span className="harvest-table-status-mark size-1.5 rounded-full" aria-hidden="true" />}
            </span>
            <ChevronDown className="harvest-table-muted mx-auto size-3.5" aria-hidden="true" />
          </button>
        </div>
        <div aria-hidden="true" className="harvest-table-track mx-2 mb-2 mt-1 flex h-1 overflow-hidden rounded-full">
          {showSkeleton ? (
            <Skeleton className="h-full w-full" rounded="full" />
          ) : (
            metrics.byStatus.filter(stat => stat.ha > 0).map(stat => (
              <span key={stat.key} data-harvest-status={stat.key} className="harvest-table-status-mark h-full"
                style={{ width: stat.pct + '%' }} />
            ))
          )}
        </div>
        <dialog ref={statusSheetRef} id={statusSheetId} aria-labelledby={statusSheetId + '-title'}
          className="cane-table-filter-sheet m-0 mt-auto w-full max-w-none overflow-hidden rounded-t-2xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)]"
          onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
          onClose={() => {
            dragStart.current = null;
            setIsStatusSheetOpen(false);
            if (moreRef.current?.getClientRects().length) moreRef.current.focus({ preventScroll: true });
          }}>
          <div className="flex max-h-[inherit] min-h-0 flex-col pb-[env(safe-area-inset-bottom,0px)]">
            <button type="button" aria-label="Close status filters" className="cane-table-filter-handle harvest-table-focus-inset grid min-h-12 w-full shrink-0 place-items-center active:bg-[var(--harvest-track)]"
              onClick={event => { if (event.detail === 0) statusSheetRef.current.close(); }}
              onPointerDown={event => {
                if (event.button !== 0) return;
                dragStart.current = event.clientY;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerUp={event => {
                if (dragStart.current === null) return;
                const distance = event.clientY - dragStart.current;
                dragStart.current = null;
                if (Math.abs(distance) < 10 || distance >= 64) statusSheetRef.current.close();
              }}
              onPointerCancel={() => { dragStart.current = null; }}>
              <span className="h-1 w-8 rounded-full bg-[var(--harvest-muted)]" aria-hidden="true" />
            </button>
            <header className="flex shrink-0 items-center justify-between gap-2 px-4 pb-2">
              <h2 id={statusSheetId + '-title'} className="text-lg font-semibold">Filter by status</h2>
              <button type="button" aria-label="Close" onClick={() => statusSheetRef.current.close()}
                className="harvest-table-control grid size-12 place-items-center active:bg-[var(--harvest-selected)]">
                <X className="size-5" aria-hidden="true" />
              </button>
            </header>
            <div className="grid min-h-0 gap-2 overflow-y-auto overscroll-y-contain px-4 pb-4">
              {sheetStatuses.map(stat => (
                <button key={stat.key} type="button" data-harvest-status={stat.key}
                  disabled={!canSelectStatus}
                  className="harvest-table-control flex !min-h-14 items-center gap-2 px-3 py-2 text-left text-sm font-semibold enabled:active:opacity-80"
                  onClick={() => {
                    handleCardClick(stat.key);
                    statusSheetRef.current.close();
                  }}>
                  <span className="harvest-table-status-mark size-2 shrink-0 rounded-full" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{stat.label}</span>
                  <span className="harvest-table-muted shrink-0 text-right text-xs tabular-nums">
                    <span className="block">{LOT_FORMAT.format(stat.count)} {stat.count === 1 ? 'lot' : 'lots'}</span>
                    <span className="block">{AREA_FORMAT.format(stat.ha)} ha</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </dialog>
      </div>

      <div className="grid grid-cols-2 gap-px bg-[var(--harvest-divider)] tablet:grid-cols-4 xl:grid-cols-8 phone:hidden">
        {summaries.map((stat) => {
          const isTotal = stat.key === 'ALL';
          const isSelected = statusFilter === stat.key;
          const compactLabel = stat.shortLabel && stat.shortLabel !== stat.label;

          return (
            <button
              key={stat.key}
              type="button"
              data-harvest-status={stat.key}
              aria-pressed={isSelected}
              disabled={!canSelectStatus}
              title={stat.label}
              onClick={() => handleCardClick(stat.key)}
              {...(!isTotal && hoverProps(stat.key))}
              className={
                'relative flex min-h-[76px] min-w-0 flex-col justify-between gap-2 px-3 py-2.5 text-left motion-safe:transition-colors ' +
                'enabled:cursor-pointer disabled:cursor-default ' + FILTER_FOCUS + ' ' +
                (isSelected
                  ? 'harvest-kpi-active'
                  : 'harvest-table-hover bg-[var(--harvest-surface)]')
              }
            >
              <div className="flex items-center justify-between gap-1.5 text-xs leading-tight">
                <span className="flex min-w-0 items-center gap-1.5 font-semibold harvest-table-ink truncate">
                  <span
                    aria-hidden="true"
                    className={
                      'size-2 shrink-0 rounded-full ' +
                      (isTotal ? 'bg-[var(--harvest-muted)]' : 'harvest-table-status-mark')
                    }
                  />
                  {stat.cardLabel ? (
                    <>
                      <span aria-hidden="true" className="truncate">{stat.cardLabel}</span>
                      <span className="sr-only">{stat.label}</span>
                    </>
                  ) : compactLabel ? (
                    <>
                      <span aria-hidden="true" className="truncate xl:inline 2xl:hidden md:hidden">{stat.shortLabel}</span>
                      <span className="truncate md:not-sr-only xl:sr-only 2xl:not-sr-only">{stat.label}</span>
                    </>
                  ) : (
                    <span className="truncate">{stat.label}</span>
                  )}
                </span>
                {showSkeleton ? (
                  <Skeleton className="h-4 w-10 shrink-0" rounded="full" />
                ) : (
                  <span
                    className={
                      'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ' +
                      (isSelected
                        ? 'bg-[var(--harvest-surface)] harvest-table-ink shadow-2xs'
                        : 'harvest-table-track harvest-table-muted')
                    }
                  >
                    {isInitialLoading ? '—' : isTotal ? '100%' : formatShare(stat.pct)}
                    <span className="sr-only"> of field area</span>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 tabular-nums">
                {showSkeleton ? (
                  <>
                    <Skeleton className="h-6 w-14" />
                    <Skeleton className="h-3.5 w-16" />
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                      <span className="text-xl font-bold leading-none tracking-tight harvest-table-ink">
                        {isInitialLoading ? '—' : LOT_FORMAT.format(stat.count)}
                      </span>
                      <span className="text-[11px] font-medium harvest-table-muted">{stat.count === 1 ? 'lot' : 'lots'}</span>
                    </span>
                    <span className="whitespace-nowrap text-[11px] font-medium harvest-table-muted">
                      {isInitialLoading ? '—' : AREA_FORMAT.format(stat.ha)} ha
                    </span>
                  </>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="harvest-table-divider grid items-center gap-x-4 gap-y-2 border-t px-3.5 py-2.5 text-xs sm:px-4 tablet:grid-cols-[auto_minmax(0,1fr)] lg:grid-cols-[auto_minmax(8rem,1fr)_auto] phone:hidden">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="harvest-table-muted font-medium">
            Field area by status
          </span>
          <span className="whitespace-nowrap font-semibold harvest-table-ink tabular-nums">
            {showSkeleton ? (
              <Skeleton className="inline-block h-3.5 w-14 align-middle" />
            ) : (
              `${isInitialLoading ? '—' : AREA_FORMAT.format(metrics.totalHa)} ha`
            )}
          </span>
        </div>

        <div role="group" aria-label="Share of field area by status" className="harvest-table-track flex h-2.5 min-w-0 items-center gap-[2px] overflow-hidden rounded-full p-[1px]">
          {showSkeleton ? (
            <Skeleton className="h-full w-full" rounded="full" />
          ) : (
            metrics.byStatus.map((stat) => {
              if (stat.ha <= 0) return null;
              const details = stat.label + ': ' + AREA_FORMAT.format(stat.ha) + ' ha (' + formatShare(stat.pct) + ' of field area)';
              return (
                <button
                  key={stat.key}
                  type="button"
                  data-harvest-status={stat.key}
                  aria-label={details}
                  aria-pressed={statusFilter === stat.key}
                  disabled={!canSelectStatus}
                  onClick={() => handleCardClick(stat.key)}
                  {...hoverProps(stat.key)}
                  style={{ width: stat.pct + '%' }}
                  title={details}
                  className={
                    'harvest-table-status-mark relative h-full min-w-[4px] first:rounded-l-full last:rounded-r-full enabled:cursor-pointer transition-opacity ' +
                    FILTER_FOCUS +
                    (hoveredKey === stat.key || statusFilter === stat.key
                      ? ' ring-1 ring-inset ring-[var(--harvest-ink)] opacity-100'
                      : statusFilter !== 'ALL'
                      ? ' opacity-55 hover:opacity-90'
                      : ' hover:opacity-90')
                  }
                />
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-1 md:col-span-2 lg:col-span-1">
          {metrics.byStatus.map((stat) => (
            <button
              key={stat.key}
              type="button"
              data-harvest-status={stat.key}
              aria-label={stat.label}
              aria-pressed={statusFilter === stat.key}
              disabled={!canSelectStatus}
              onClick={() => handleCardClick(stat.key)}
              {...hoverProps(stat.key)}
              title={`${stat.label}: ${AREA_FORMAT.format(stat.ha)} ha (${formatShare(stat.pct)})`}
              className={
                'relative inline-flex min-h-11 lg:min-h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium enabled:cursor-pointer motion-safe:transition-colors ' +
                FILTER_FOCUS + ' ' +
                (statusFilter === stat.key
                  ? 'harvest-table-selected harvest-table-ink font-semibold'
                  : 'harvest-table-muted harvest-table-hover')
              }
            >
              <span aria-hidden="true" className="harvest-table-status-mark size-2 shrink-0 rounded-full" />
              <span>{stat.shortLabel}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

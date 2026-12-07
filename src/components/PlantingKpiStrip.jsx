import React, { useMemo } from 'react';
import { Check } from 'lucide-react';
import { computePlantingTableKpis } from '../utils/plantingCalculations.js';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';

const COUNT_FORMAT = new Intl.NumberFormat('en-PH');
const AREA_FORMAT = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const MOBILE_CHIP =
  'harvest-table-hover harvest-table-focus-inset flex min-h-12 flex-col justify-center gap-0.5 rounded-[calc(var(--harvest-card-radius)-4px)] px-2 py-1.5 text-center text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export default function PlantingKpiStrip({
  fields = [],
  dueFilter = 'ALL',
  onSelectDueFilter,
  isLoading = false,
}) {
  const isInitialLoading = isLoading && fields.length === 0;
  const showSkeleton = useDelayedSkeleton(isInitialLoading);

  const metrics = useMemo(() => computePlantingTableKpis(fields), [fields]);
  const canFilter = Boolean(onSelectDueFilter) && !isInitialLoading && !showSkeleton;

  const handleToggle = (key) => {
    if (!canFilter) return;
    if (key === 'ALL') {
      onSelectDueFilter('ALL');
      return;
    }
    onSelectDueFilter(dueFilter === key ? 'ALL' : key);
  };

  const dueCards = [
    {
      key: 'DUE_30',
      label: 'Due in 30 days',
      shortLabel: '≤ 30d',
      dotClass: 'bg-teal-900 dark:bg-teal-400',
      barClass: 'bg-teal-800 dark:bg-teal-400',
      ...metrics.due30,
    },
    {
      key: 'DUE_60',
      label: 'Due in 31–60 days',
      shortLabel: '31–60d',
      dotClass: 'bg-teal-700 dark:bg-teal-500',
      barClass: 'bg-teal-600 dark:bg-teal-500',
      ...metrics.due60,
    },
    {
      key: 'DUE_90',
      label: 'Due in 61–90 days',
      shortLabel: '61–90d',
      dotClass: 'bg-teal-500 dark:bg-teal-600',
      barClass: 'bg-teal-400 dark:bg-teal-600',
      ...metrics.due90,
    },
  ];

  return (
    <section
      aria-label="Planting fields summary"
      aria-busy={isLoading}
      className="harvest-table-card overflow-hidden"
    >
      {/* Mobile compact 4-chip KPI bar */}
      <div className="md:hidden">
        <div className="grid grid-cols-4 gap-1 p-1">
          <button
            type="button"
            aria-pressed={dueFilter === 'ALL'}
            disabled={!canFilter}
            onClick={() => handleToggle('ALL')}
            className={MOBILE_CHIP + (dueFilter === 'ALL' ? ' harvest-table-selected' : '')}
          >
            <span>All</span>
            <span className="flex items-center justify-center gap-1">
              {showSkeleton ? (
                <Skeleton className="h-3.5 w-7" rounded="sm" />
              ) : (
                <span className="harvest-table-muted tabular-nums">
                  {isInitialLoading ? '—' : COUNT_FORMAT.format(metrics.totalFields)}
                </span>
              )}
              {dueFilter === 'ALL' && (
                <Check className="harvest-table-accent size-3 shrink-0" aria-hidden="true" />
              )}
            </span>
          </button>

          {dueCards.map((card) => {
            const selected = dueFilter === card.key;
            return (
              <button
                key={card.key}
                type="button"
                aria-pressed={selected}
                disabled={!canFilter}
                onClick={() => handleToggle(card.key)}
                className={MOBILE_CHIP + (selected ? ' harvest-table-selected' : '')}
              >
                <span>{card.shortLabel}</span>
                <span className="flex items-center justify-center gap-1">
                  <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${card.dotClass}`} />
                  {showSkeleton ? (
                    <Skeleton className="h-3.5 w-6" rounded="sm" />
                  ) : (
                    <span className="harvest-table-muted tabular-nums">
                      {isInitialLoading ? '—' : COUNT_FORMAT.format(card.count)}
                    </span>
                  )}
                  {selected && (
                    <Check className="harvest-table-accent size-3 shrink-0" aria-hidden="true" />
                  )}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between px-3 pb-2 text-[11px] harvest-table-muted tabular-nums">
          <span>
            Total: <strong className="harvest-table-ink">{AREA_FORMAT.format(metrics.totalHa)} ha</strong>
          </span>
          <span>
            Avg age:{' '}
            <strong className="harvest-table-ink">
              {metrics.avgAgeMonths != null ? `${metrics.avgAgeMonths} mo` : '—'}
            </strong>
          </span>
        </div>
      </div>

      {/* Desktop & Tablet 5-card KPI strip */}
      <div className="hidden md:block">
        <div className="grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 divide-x divide-[var(--harvest-divider)]">
          {/* Card 1: Total fields & total ha */}
          <button
            type="button"
            aria-pressed={dueFilter === 'ALL'}
            disabled={!canFilter}
            onClick={() => handleToggle('ALL')}
            className={
              'harvest-table-focus-inset flex flex-col justify-between gap-2.5 p-3.5 text-left transition-colors cursor-pointer disabled:cursor-default ' +
              (dueFilter === 'ALL'
                ? 'harvest-kpi-active'
                : 'harvest-table-hover bg-[var(--harvest-surface)]')
            }
          >
            <div className="flex items-center justify-between gap-2 text-xs leading-tight">
              <span className="flex min-w-0 items-center gap-1.5 font-semibold harvest-table-ink truncate">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full bg-[var(--harvest-muted)]"
                />
                <span className="truncate">Total fields</span>
              </span>
              {showSkeleton ? (
                <Skeleton className="h-4 w-10 shrink-0" rounded="full" />
              ) : (
                <span
                  className={
                    'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ' +
                    (dueFilter === 'ALL'
                      ? 'bg-[var(--harvest-surface)] harvest-table-ink shadow-2xs'
                      : 'harvest-table-track harvest-table-muted')
                  }
                >
                  {isInitialLoading ? '—' : '100%'}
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
                  <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                    <span className="text-2xl font-bold leading-none tracking-tight harvest-table-ink">
                      {isInitialLoading ? '—' : COUNT_FORMAT.format(metrics.totalFields)}
                    </span>
                    <span className="text-[11px] font-medium harvest-table-muted">
                      {metrics.totalFields === 1 ? 'field' : 'fields'}
                    </span>
                  </span>
                  <span className="whitespace-nowrap text-xs font-semibold harvest-table-muted">
                    {isInitialLoading ? '—' : `${AREA_FORMAT.format(metrics.totalHa)} ha`}
                  </span>
                </>
              )}
            </div>
          </button>

          {/* Card 2: Average crop age */}
          <div className="flex flex-col justify-between gap-2.5 p-3.5 bg-[var(--harvest-surface)]">
            <div className="flex items-center justify-between gap-2 text-xs leading-tight">
              <span className="flex min-w-0 items-center gap-1.5 font-semibold harvest-table-ink truncate">
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-teal-500" />
                <span className="truncate">Average age</span>
              </span>
              {!showSkeleton && (
                <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums harvest-table-track harvest-table-muted">
                  {isInitialLoading ? '—' : `${metrics.datedCount} dated`}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 tabular-nums">
              {showSkeleton ? (
                <>
                  <Skeleton className="h-6 w-16" />
                  <Skeleton className="h-3.5 w-14" />
                </>
              ) : (
                <>
                  <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                    <span className="text-2xl font-bold leading-none tracking-tight harvest-table-ink">
                      {isInitialLoading || metrics.avgAgeMonths == null
                        ? '—'
                        : metrics.avgAgeMonths.toFixed(1)}
                    </span>
                    <span className="text-[11px] font-medium harvest-table-muted">months</span>
                  </span>
                  <span className="whitespace-nowrap text-xs font-medium harvest-table-muted">
                    12 mo cycle
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Cards 3-5: Due in 30 / 60 / 90 days */}
          {dueCards.map((card) => {
            const isSelected = dueFilter === card.key;
            return (
              <button
                key={card.key}
                type="button"
                aria-pressed={isSelected}
                disabled={!canFilter}
                onClick={() => handleToggle(card.key)}
                className={
                  'harvest-table-focus-inset flex flex-col justify-between gap-2.5 p-3.5 text-left transition-colors cursor-pointer disabled:cursor-default ' +
                  (isSelected
                    ? 'harvest-kpi-active'
                    : 'harvest-table-hover bg-[var(--harvest-surface)]')
                }
              >
                <div className="flex items-center justify-between gap-2 text-xs leading-tight">
                  <span className="flex min-w-0 items-center gap-1.5 font-semibold harvest-table-ink truncate">
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${card.dotClass}`}
                    />
                    <span className="truncate">{card.label}</span>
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
                      {isInitialLoading ? '—' : `${card.pct}%`}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 tabular-nums">
                  {showSkeleton ? (
                    <>
                      <Skeleton className="h-6 w-12" />
                      <Skeleton className="h-3.5 w-16" />
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                        <span className="text-2xl font-bold leading-none tracking-tight harvest-table-ink">
                          {isInitialLoading ? '—' : COUNT_FORMAT.format(card.count)}
                        </span>
                        <span className="text-[11px] font-medium harvest-table-muted">
                          {card.count === 1 ? 'field' : 'fields'}
                        </span>
                      </span>
                      <span className="whitespace-nowrap text-xs font-medium harvest-table-muted">
                        {isInitialLoading ? '—' : `${AREA_FORMAT.format(card.ha)} ha`}
                      </span>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Bottom area proportion bar */}
        <div
          aria-hidden="true"
          className="harvest-table-track flex h-1.5 w-full overflow-hidden border-t border-[var(--harvest-divider)]"
        >
          {showSkeleton ? (
            <Skeleton className="h-full w-full" rounded="none" />
          ) : (
            dueCards
              .filter((c) => c.ha > 0)
              .map((c) => (
                <span
                  key={c.key}
                  className={`h-full ${c.barClass}`}
                  style={{ width: `${c.pct}%` }}
                />
              ))
          )}
        </div>
      </div>
    </section>
  );
}


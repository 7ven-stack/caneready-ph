import React, { useMemo, useState } from 'react';
import { getCanonicalStatusBucket, isPartiallyHarvested } from '../utils/caneCalculations';

const STATUS_CATEGORIES = [
  {
    key: 'Partially Harvested',
    label: 'Partially harvested',
    shortLabel: 'Partial cut',
    dotClass: 'bg-orange-600 dark:bg-orange-400',
  },
  {
    key: 'Harvest Due',
    label: 'Harvest due (≤7d)',
    shortLabel: 'Due ≤7d',
    dotClass: 'bg-emerald-600 dark:bg-emerald-400',
  },
  {
    key: 'Upcoming',
    label: 'Upcoming (8–30d)',
    shortLabel: 'Upcoming',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
  },
  {
    key: 'Planned Later',
    label: 'Planned later (>30d)',
    shortLabel: 'Planned later',
    dotClass: 'bg-sky-600 dark:bg-sky-400',
  },
  {
    key: 'Fully Harvested',
    label: 'Fully harvested',
    shortLabel: 'Fully harvested',
    dotClass: 'bg-slate-500 dark:bg-slate-400',
  },
];

const LOT_FORMAT = new Intl.NumberFormat('en-PH');
const AREA_FORMAT = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const FILTER_FOCUS = 'focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700 dark:focus-visible:outline-emerald-400';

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

  const metrics = useMemo(() => {
    const totalLots = lots.length;
    const totalHa = Number(
      lots.reduce((sum, l) => sum + (Number(l.areaHa) || 0), 0).toFixed(2)
    );
    const byStatus = STATUS_CATEGORIES.map((cat) => {
      const matched = lots.filter((lot) =>
        cat.key === 'Partially Harvested'
          ? isPartiallyHarvested(lot)
          : getCanonicalStatusBucket(lot) === cat.key
      );
      const ha = Number(
        matched.reduce((sum, l) => sum + (Number(l.areaHa) || 0), 0).toFixed(2)
      );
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
  const canSelectStatus = Boolean(onSelectStatus) && !isInitialLoading;
  const summaries = [
    { key: 'ALL', label: 'All planter lots', count: metrics.totalLots, ha: metrics.totalHa },
    ...metrics.byStatus,
  ];

  return (
    <section
      aria-label="Planter lot summary"
      aria-busy={isLoading}
      className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="grid grid-cols-2 gap-px bg-slate-200 sm:grid-cols-3 lg:grid-cols-6 dark:bg-slate-700">
        {summaries.map((stat) => {
          const isTotal = stat.key === 'ALL';
          const isSelected = statusFilter === stat.key;
          const compactLabel = stat.shortLabel && stat.shortLabel !== stat.label;

          return (
            <button
              key={stat.key}
              type="button"
              aria-pressed={isSelected}
              disabled={!canSelectStatus}
              onClick={() => handleCardClick(stat.key)}
              {...(!isTotal && hoverProps(stat.key))}
              className={
                'relative flex min-h-[4.75rem] min-w-0 flex-col justify-between gap-2 border-b-2 px-3 pb-2.5 pt-3 text-left motion-safe:transition-colors sm:px-3.5 ' +
                'enabled:cursor-pointer disabled:cursor-default ' + FILTER_FOCUS + ' ' +
                (isSelected
                  ? 'border-emerald-600 bg-emerald-50 dark:border-emerald-400 dark:bg-emerald-950'
                  : 'border-transparent bg-slate-50 enabled:hover:bg-slate-100 dark:bg-slate-900 dark:enabled:hover:bg-slate-800')
              }
            >
              <div className="flex items-start justify-between gap-1.5 text-xs leading-tight">
                <span className="flex min-w-0 items-start gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                  {stat.dotClass && <span aria-hidden="true" className={'mt-[0.3rem] size-1.5 shrink-0 rounded-full ' + stat.dotClass} />}
                  {compactLabel ? (
                    <>
                      <span aria-hidden="true" className="sm:hidden lg:inline xl:hidden">{stat.shortLabel}</span>
                      <span className="sr-only sm:not-sr-only lg:sr-only xl:not-sr-only">{stat.label}</span>
                    </>
                  ) : stat.label}
                </span>
                {!isTotal && (
                  <span className="shrink-0 font-medium tabular-nums text-slate-600 dark:text-slate-300">
                    {isInitialLoading ? '—' : formatShare(stat.pct)}
                    <span className="sr-only"> of field area</span>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 tabular-nums">
                <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
                  <span className="text-2xl font-semibold leading-none tracking-tight text-slate-900 dark:text-slate-100">
                    {isInitialLoading ? '—' : LOT_FORMAT.format(stat.count)}
                  </span>
                  <span className="text-xs text-slate-600 dark:text-slate-300">{stat.count === 1 ? 'lot' : 'lots'}</span>
                </span>
                <span className="whitespace-nowrap text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {isInitialLoading ? '—' : AREA_FORMAT.format(stat.ha)} ha
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid items-center gap-x-4 gap-y-1.5 border-t border-slate-200 px-3 py-2 text-xs sm:px-3.5 md:grid-cols-[auto_minmax(0,1fr)] lg:grid-cols-[auto_minmax(7rem,1fr)_auto] dark:border-slate-700">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="font-medium text-slate-600 dark:text-slate-300" title="The unfilled track represents lots outside the status filters shown.">
            Field area by status
          </span>
          <span className="whitespace-nowrap font-semibold tabular-nums text-slate-800 dark:text-slate-100">
            {isInitialLoading ? '—' : AREA_FORMAT.format(metrics.totalHa)} ha
          </span>
        </div>

        <div role="group" aria-label="Share of field area by status" className="flex h-3.5 min-w-0 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
          {metrics.byStatus.map((stat) => {
            if (stat.ha <= 0) return null;
            const details = stat.label + ', ' + AREA_FORMAT.format(stat.ha) + ' ha, ' + formatShare(stat.pct) + ' of field area';
            return (
              <button
                key={stat.key}
                type="button"
                aria-label={details}
                aria-pressed={statusFilter === stat.key}
                disabled={!canSelectStatus}
                onClick={() => handleCardClick(stat.key)}
                {...hoverProps(stat.key)}
                style={{ width: stat.pct + '%' }}
                title={details}
                className={
                  'relative h-full min-w-0 enabled:cursor-pointer ' + FILTER_FOCUS + ' ' + stat.dotClass +
                  (hoveredKey === stat.key || statusFilter === stat.key ? ' ring-1 ring-inset ring-slate-900/70 dark:ring-slate-100/80' : '')
                }
              />
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-x-0.5 md:col-span-2 lg:col-span-1">
          {metrics.byStatus.map((stat) => (
            <button
              key={stat.key}
              type="button"
              aria-pressed={statusFilter === stat.key}
              disabled={!canSelectStatus}
              onClick={() => handleCardClick(stat.key)}
              {...hoverProps(stat.key)}
              className={
                'relative inline-flex min-h-7 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium enabled:cursor-pointer motion-safe:transition-colors ' +
                FILTER_FOCUS + ' ' +
                (statusFilter === stat.key
                  ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'
                  : 'text-slate-600 enabled:hover:bg-slate-100 dark:text-slate-300 dark:enabled:hover:bg-slate-800')
              }
            >
              <span aria-hidden="true" className={'size-1.5 shrink-0 rounded-full ' + stat.dotClass} />
              {stat.shortLabel}
              <span className="tabular-nums">
                {isInitialLoading ? '—' : formatShare(stat.pct)}
                <span className="sr-only"> of field area</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

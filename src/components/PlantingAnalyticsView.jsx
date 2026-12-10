import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Calendar,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Sprout,
} from 'lucide-react';
import {
  PLANTING_AGE_BANDS,
  computePlantingTableKpis,
} from '../utils/plantingCalculations.js';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';

const AREA_FORMAT = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const COUNT_FORMAT = new Intl.NumberFormat('en-PH');

function BarRow({ label, sublabel, valueLabel, pct, barClass = 'bg-teal-600 dark:bg-teal-400', dotClass = null }) {
  const widthPct = Math.max(0, Math.min(100, Number(pct) || 0));
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 min-w-0 font-semibold harvest-table-ink">
          {dotClass && (
            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${dotClass}`} />
          )}
          <span className="truncate">{label}</span>
          {sublabel && (
            <span className="shrink-0 text-[11px] font-normal harvest-table-muted">
              {sublabel}
            </span>
          )}
        </span>
        <span className="shrink-0 font-semibold tabular-nums harvest-table-ink">
          {valueLabel}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full harvest-table-track">
        <div
          className={`h-full rounded-full transition-all ${barClass}`}
          style={{ width: `${widthPct}%` }}
        />
      </div>
    </div>
  );
}

export default function PlantingAnalyticsView({
  project,
  fields = [],
  isLoading = false,
  loadError = '',
  onRetry,
  onOpenMap,
}) {
  const isInitialLoading = isLoading && fields.length === 0;
  const showSkeleton = useDelayedSkeleton(isInitialLoading);

  const kpis = useMemo(() => computePlantingTableKpis(fields), [fields]);

  const ageBreakdown = useMemo(() => {
    const map = new Map(
      PLANTING_AGE_BANDS.map((band) => [band.key, { ...band, count: 0, ha: 0 }])
    );
    let undatedCount = 0;
    let undatedHa = 0;
    for (const field of fields) {
      const ha = Number(field.areaHa) || 0;
      if (field.ageMonths == null) {
        undatedCount += 1;
        undatedHa += ha;
        continue;
      }
      const entry = map.get(field.ageBandKey);
      if (entry) {
        entry.count += 1;
        entry.ha += ha;
      }
    }
    const items = Array.from(map.values()).map((item) => ({
      ...item,
      ha: Number(item.ha.toFixed(2)),
      pct: kpis.totalHa > 0 ? Number(((item.ha / kpis.totalHa) * 100).toFixed(1)) : 0,
    }));
    return {
      items,
      undatedCount,
      undatedHa: Number(undatedHa.toFixed(2)),
    };
  }, [fields, kpis.totalHa]);

  const horizonBreakdown = useMemo(() => {
    const beyond90Count = Math.max(
      0,
      kpis.totalFields - kpis.due30.count - kpis.due60.count - kpis.due90.count
    );
    const beyond90Ha = Math.max(
      0,
      Number((kpis.totalHa - kpis.due30.ha - kpis.due60.ha - kpis.due90.ha).toFixed(2))
    );
    const beyond90Pct =
      kpis.totalHa > 0 ? Number(((beyond90Ha / kpis.totalHa) * 100).toFixed(1)) : 0;

    return [
      {
        key: 'due30',
        label: 'Due within 30 days',
        dotClass: 'bg-teal-900 dark:bg-teal-400',
        barClass: 'bg-teal-800 dark:bg-teal-400',
        ...kpis.due30,
      },
      {
        key: 'due60',
        label: 'Due in 31–60 days',
        dotClass: 'bg-teal-700 dark:bg-teal-500',
        barClass: 'bg-teal-600 dark:bg-teal-500',
        ...kpis.due60,
      },
      {
        key: 'due90',
        label: 'Due in 61–90 days',
        dotClass: 'bg-teal-500 dark:bg-teal-600',
        barClass: 'bg-teal-500 dark:bg-teal-600',
        ...kpis.due90,
      },
      {
        key: 'later',
        label: 'More than 90 days out',
        dotClass: 'bg-teal-300 dark:bg-teal-700',
        barClass: 'bg-teal-300 dark:bg-teal-700',
        count: beyond90Count,
        ha: beyond90Ha,
        pct: beyond90Pct,
      },
    ];
  }, [kpis]);

  const varietyBreakdown = useMemo(() => {
    const map = new Map();
    for (const field of fields) {
      const key = String(field.variety || '').trim() || 'Unspecified variety';
      const cur = map.get(key) || { label: key, count: 0, ha: 0 };
      cur.count += 1;
      cur.ha += Number(field.areaHa) || 0;
      map.set(key, cur);
    }
    return Array.from(map.values())
      .map((item) => ({
        ...item,
        ha: Number(item.ha.toFixed(2)),
        pct: kpis.totalHa > 0 ? Number(((item.ha / kpis.totalHa) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.ha - a.ha || b.count - a.count)
      .slice(0, 8);
  }, [fields, kpis.totalHa]);

  const haciendaBreakdown = useMemo(() => {
    const map = new Map();
    for (const field of fields) {
      const key = String(field.hacienda || '').trim() || 'No hacienda';
      const cur = map.get(key) || { label: key, count: 0, ha: 0 };
      cur.count += 1;
      cur.ha += Number(field.areaHa) || 0;
      map.set(key, cur);
    }
    return Array.from(map.values())
      .map((item) => ({
        ...item,
        ha: Number(item.ha.toFixed(2)),
        pct: kpis.totalHa > 0 ? Number(((item.ha / kpis.totalHa) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.ha - a.ha || b.count - a.count)
      .slice(0, 8);
  }, [fields, kpis.totalHa]);

  const due90CombinedCount = kpis.due30.count + kpis.due60.count + kpis.due90.count;
  const due90CombinedHa = Number((kpis.due30.ha + kpis.due60.ha + kpis.due90.ha).toFixed(2));

  return (
    <main className="harvest-table-theme min-h-0 flex-1 overflow-y-auto bg-[var(--harvest-canvas)] text-[var(--harvest-ink)]">
      <div className="mx-auto max-w-[1440px] space-y-4 p-3 sm:p-6">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-lg sm:text-xl font-extrabold tracking-tight harvest-table-ink">
              {project?.name || 'Planting Project'} · Analytics
            </h1>
            {project?.description && (
              <p className="mt-0.5 break-words text-xs sm:text-sm harvest-table-muted">
                {project.description}
              </p>
            )}
          </div>
          {onOpenMap && (
            <button
              type="button"
              onClick={onOpenMap}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[var(--harvest-primary-solid)] px-3.5 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
            >
              <MapIcon className="h-4 w-4" aria-hidden="true" />
              <span>Open Planting Map</span>
            </button>
          )}
        </header>

        {/* Loading skeleton */}
        {showSkeleton ? (
          <div role="status" aria-label="Loading planting analytics" aria-busy="true" className="space-y-4">
            <span className="sr-only">Loading planting analytics…</span>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="harvest-table-card p-4 space-y-2">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-7 w-20" />
                  <Skeleton className="h-3 w-28" />
                </div>
              ))}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              {[0, 1].map((i) => (
                <div key={i} className="harvest-table-card p-4 space-y-3">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-4/5" />
                </div>
              ))}
            </div>
          </div>
        ) : loadError && fields.length === 0 ? (
          <section
            role="alert"
            className="harvest-table-card flex min-h-[240px] flex-col items-center justify-center p-6 text-center"
          >
            <div className="harvest-table-track mb-3 grid size-12 place-items-center rounded-full text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-bold harvest-table-ink">Couldn’t load planting analytics</h2>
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
        ) : fields.length === 0 ? (
          <section className="harvest-table-card flex min-h-[260px] flex-col items-center justify-center p-6 text-center">
            <div className="harvest-table-track mb-3 grid size-12 place-items-center rounded-full text-[var(--harvest-teal)]">
              <Sprout className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-bold harvest-table-ink">No planting data to analyze yet</h2>
            <p className="mt-1 max-w-sm text-xs harvest-table-muted">
              Draw or import planting fields on the map to see crop age distribution, harvest horizon, and variety breakdowns.
            </p>
            {onOpenMap && (
              <button
                type="button"
                onClick={onOpenMap}
                className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-4 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] cursor-pointer"
              >
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open Planting Map</span>
              </button>
            )}
          </section>
        ) : (
          <>
            {loadError && (
              <div
                role="alert"
                className="harvest-table-card flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200"
              >
                <span>Couldn’t refresh planting data: {loadError}</span>
                {onRetry && (
                  <button type="button" onClick={onRetry} className="font-semibold underline cursor-pointer">
                    Retry
                  </button>
                )}
              </div>
            )}

            {/* Top 4 KPI summary cards */}
            <section aria-label="Planting project overview" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="harvest-table-card p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider harvest-table-muted">
                  Total Fields
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums harvest-table-ink">
                  {COUNT_FORMAT.format(kpis.totalFields)}
                </p>
                <p className="mt-1 text-xs harvest-table-muted">
                  {kpis.datedCount} with planting date
                </p>
              </div>
              <div className="harvest-table-card p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider harvest-table-muted">
                  Planted Area
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums harvest-table-ink">
                  {AREA_FORMAT.format(kpis.totalHa)}{' '}
                  <span className="text-sm font-semibold harvest-table-muted">ha</span>
                </p>
                <p className="mt-1 text-xs harvest-table-muted">
                  Avg {AREA_FORMAT.format(kpis.totalFields > 0 ? kpis.totalHa / kpis.totalFields : 0)} ha / field
                </p>
              </div>
              <div className="harvest-table-card p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider harvest-table-muted">
                  Average Crop Age
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums harvest-table-ink">
                  {kpis.avgAgeMonths != null ? kpis.avgAgeMonths.toFixed(1) : '—'}{' '}
                  <span className="text-sm font-semibold harvest-table-muted">mo</span>
                </p>
                <p className="mt-1 text-xs harvest-table-muted">12-month standard cycle</p>
              </div>
              <div className="harvest-table-card p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider harvest-table-muted">
                  Due Within 90 Days
                </p>
                <p className="mt-1.5 text-2xl font-extrabold tabular-nums harvest-table-ink">
                  {COUNT_FORMAT.format(due90CombinedCount)}{' '}
                  <span className="text-sm font-semibold harvest-table-muted">
                    {due90CombinedCount === 1 ? 'field' : 'fields'}
                  </span>
                </p>
                <p className="mt-1 text-xs harvest-table-muted tabular-nums">
                  {AREA_FORMAT.format(due90CombinedHa)} ha expected soon
                </p>
              </div>
            </section>

            {/* 2x2 Breakdown grid */}
            <div className="grid gap-4 lg:grid-cols-2">
              <section className="harvest-table-card p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-bold harvest-table-ink">
                    <Sprout className="h-4 w-4 text-[var(--harvest-teal)]" aria-hidden="true" />
                    <span>Crop Age Distribution</span>
                  </h2>
                  <span className="text-[11px] harvest-table-muted">By planted area</span>
                </div>
                <div className="space-y-3">
                  {ageBreakdown.items.map((band) => (
                    <BarRow
                      key={band.key}
                      label={band.label}
                      sublabel={`(${band.count})`}
                      valueLabel={`${AREA_FORMAT.format(band.ha)} ha · ${band.pct}%`}
                      pct={band.pct}
                      dotClass={band.dotClass}
                      barClass={band.dotClass}
                    />
                  ))}
                  {ageBreakdown.undatedCount > 0 && (
                    <p className="pt-1 text-xs harvest-table-muted tabular-nums">
                      Undated fields: {ageBreakdown.undatedCount} ({AREA_FORMAT.format(ageBreakdown.undatedHa)} ha)
                    </p>
                  )}
                </div>
              </section>

              <section className="harvest-table-card p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-bold harvest-table-ink">
                    <Calendar className="h-4 w-4 text-[var(--harvest-teal)]" aria-hidden="true" />
                    <span>Expected Harvest Horizon</span>
                  </h2>
                  <span className="text-[11px] harvest-table-muted">30 / 60 / 90 day windows</span>
                </div>
                <div className="space-y-3">
                  {horizonBreakdown.map((item) => (
                    <BarRow
                      key={item.key}
                      label={item.label}
                      sublabel={`(${item.count})`}
                      valueLabel={`${AREA_FORMAT.format(item.ha)} ha · ${item.pct}%`}
                      pct={item.pct}
                      dotClass={item.dotClass}
                      barClass={item.barClass}
                    />
                  ))}
                </div>
              </section>

              <section className="harvest-table-card p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold harvest-table-ink">Top Varieties</h2>
                  <span className="text-[11px] harvest-table-muted">
                    Top {varietyBreakdown.length} by area
                  </span>
                </div>
                <div className="space-y-3">
                  {varietyBreakdown.map((item) => (
                    <BarRow
                      key={item.label}
                      label={item.label}
                      sublabel={`(${item.count})`}
                      valueLabel={`${AREA_FORMAT.format(item.ha)} ha · ${item.pct}%`}
                      pct={item.pct}
                    />
                  ))}
                </div>
              </section>

              <section className="harvest-table-card p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold harvest-table-ink">Top Haciendas</h2>
                  <span className="text-[11px] harvest-table-muted">
                    Top {haciendaBreakdown.length} by area
                  </span>
                </div>
                <div className="space-y-3">
                  {haciendaBreakdown.map((item) => (
                    <BarRow
                      key={item.label}
                      label={item.label}
                      sublabel={`(${item.count})`}
                      valueLabel={`${AREA_FORMAT.format(item.ha)} ha · ${item.pct}%`}
                      pct={item.pct}
                    />
                  ))}
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </main>
  );
}


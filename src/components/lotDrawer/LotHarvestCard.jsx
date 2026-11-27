import React from 'react';
import { Calendar, CheckCircle2, Clock, Plus, Scissors } from 'lucide-react';

function hasNumber(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}

function formatNumber(value, maxDecimals = 2) {
  return Number(value).toLocaleString('en-PH', { maximumFractionDigits: maxDecimals });
}

export default function LotHarvestCard({
  lot,
  planSummary,
  planDateText,
  totalAreaHa,
  harvestedHa,
  remainingHa,
  progressPct,
  entries,
  latestEntry,
  tracker,
  formatDate,
  isReadOnly,
  isScheduleOpen,
  onToggleSchedule,
  onOpenHistory,
  onLogHarvestEntry,
  scheduleFormNode,
}) {
  const isCompleted = progressPct >= 100 || tracker?.state === 'completed' || lot.status === 'Harvested';
  const isPartial = !isCompleted && (harvestedHa > 0 || progressPct > 0 || tracker?.state === 'ongoing');
  const hasHarvestActivity = isCompleted || isPartial || entries.length > 0;

  // Top headline: completed/partial date when harvested, scheduled date when not yet harvested
  let headlineText = 'Not yet scheduled';
  let isAmberStatus = false;
  if (isCompleted) {
    const completedDate = latestEntry?.date ? formatDate(latestEntry.date) : (planSummary?.value || '');
    headlineText = completedDate ? `Harvest completed · ${completedDate}` : 'Harvest completed';
  } else if (isPartial) {
    const recentDate = latestEntry?.date ? formatDate(latestEntry.date) : '';
    headlineText = recentDate ? `Partially harvested · ${recentDate}` : 'Partially harvested';
    isAmberStatus = true;
  } else if (lot.plannedHarvestDate) {
    headlineText = `Scheduled · ${planDateText}`;
    isAmberStatus = true;
  }

  // Quiet schedule meta line (only shown when harvested/partial so "Unplanned" never competes with headline)
  let scheduleMeta = '';
  if (hasHarvestActivity) {
    scheduleMeta = lot.plannedHarvestDate
      ? `Scheduled: ${planDateText}`
      : 'Schedule: Unplanned';
  }

  // Metrics from lot/caneCalculations (no inline math)
  const netCaneVal = hasNumber(lot.tonsNetCane) ? Number(lot.tonsNetCane) : null;
  const lkgTcVal = hasNumber(lot.lkgTc) ? Number(lot.lkgTc) : null;

  // Compact latest entry summary parts
  const latestParts = [];
  if (latestEntry) {
    if (latestEntry.date) latestParts.push(formatDate(latestEntry.date));
    if (latestEntry.areaHa !== null && hasNumber(latestEntry.areaHa)) {
      latestParts.push(`${Number(latestEntry.areaHa).toFixed(2)} ha`);
    }
    if (latestEntry.tonsNetCane !== null && hasNumber(latestEntry.tonsNetCane)) {
      latestParts.push(`${formatNumber(latestEntry.tonsNetCane, 2)} MT`);
    }
  }

  const entrySourceTag =
    tracker?.source === 'manual'
      ? 'Manual'
      : tracker?.source === 'activity'
      ? 'Recorded'
      : '';

  return (
    <section
      aria-label="Harvest overview"
      className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
    >
      {/* Top line: status + date + admin schedule button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {isCompleted ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          ) : isAmberStatus ? (
            <Clock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          ) : (
            <Calendar className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          )}
          <h3 className="min-w-0 truncate text-sm font-bold text-slate-900 dark:text-white" title={headlineText}>
            {headlineText}
          </h3>
        </div>

        {!isReadOnly && (
          <button
            type="button"
            aria-expanded={isScheduleOpen}
            onClick={onToggleSchedule}
            className="inline-flex min-h-11 sm:min-h-9 shrink-0 items-center rounded-lg px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-400 dark:hover:bg-emerald-950/50"
          >
            {!planSummary.canSchedule
              ? 'Edit plan'
              : lot.plannedHarvestDate
              ? 'Reschedule'
              : 'Set date'}
          </button>
        )}
      </div>

      {/* Progress bar */}
      {totalAreaHa > 0 && (
        <div className="mt-3 space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs tabular-nums">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {harvestedHa.toFixed(2)} of {totalAreaHa.toFixed(2)} ha · {progressPct}%
            </span>
            {remainingHa > 0 && (
              <span className="font-medium text-slate-500 dark:text-slate-400">
                {remainingHa.toFixed(2)} ha remaining
              </span>
            )}
          </div>
          <div
            role="progressbar"
            aria-label="Harvest progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
            className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          >
            <div
              style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
              className={
                'h-full rounded-full transition-all ' +
                (isCompleted
                  ? 'bg-emerald-600 dark:bg-emerald-400'
                  : 'bg-amber-500 dark:bg-amber-400')
              }
            />
          </div>
        </div>
      )}

      {/* 3 equal metric tiles (flat, hairline divided, no nested cards) */}
      <dl className="mt-4 grid grid-cols-3 divide-x divide-slate-200 border-y border-slate-100 py-3 dark:divide-slate-800 dark:border-slate-800">
        <div className="pr-2.5">
          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Area cut</dt>
          <dd className="mt-0.5 text-base font-bold tabular-nums text-slate-900 dark:text-white">
            {harvestedHa.toFixed(2)}
            <span className="ml-1 text-xs font-medium text-slate-500 dark:text-slate-400">ha</span>
          </dd>
        </div>
        <div className="px-2.5">
          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Net cane</dt>
          <dd className="mt-0.5 text-base font-bold tabular-nums text-slate-900 dark:text-white">
            {netCaneVal !== null ? (
              <>
                {formatNumber(netCaneVal, 2)}
                <span className="ml-1 text-xs font-medium text-slate-500 dark:text-slate-400">MT</span>
              </>
            ) : (
              <span className="font-normal text-slate-400 dark:text-slate-500">—</span>
            )}
          </dd>
        </div>
        <div className="pl-2.5">
          <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">Sugar yield</dt>
          <dd className="mt-0.5 text-base font-bold tabular-nums text-slate-900 dark:text-white">
            {lkgTcVal !== null ? (
              <>
                {formatNumber(lkgTcVal, 3)}
                <span className="ml-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">LKG/TC</span>
              </>
            ) : (
              <span className="font-normal text-slate-400 dark:text-slate-500">—</span>
            )}
          </dd>
        </div>
      </dl>

      {/* Quiet schedule meta */}
      {scheduleMeta && (
        <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
          {scheduleMeta}
        </p>
      )}

      {/* Admin inline schedule editor */}
      {scheduleFormNode}

      {/* Compact Latest entry row (Requirement C) */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        {latestEntry ? (
          <>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <Scissors className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="font-semibold text-slate-700 dark:text-slate-200">Latest entry</span>
              {latestParts.length > 0 && (
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                  · {latestParts.join(' · ')}
                </span>
              )}
              {entrySourceTag && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {entrySourceTag}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenHistory}
              className="inline-flex min-h-11 sm:min-h-9 shrink-0 items-center rounded-md px-1.5 text-xs font-semibold text-emerald-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-400"
            >
              View all ({entries.length})
            </button>
          </>
        ) : (
          <>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              No harvest entries yet
            </span>
            {!isReadOnly && onLogHarvestEntry && (
              <button
                type="button"
                onClick={onLogHarvestEntry}
                className="inline-flex min-h-11 sm:min-h-9 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-400 dark:hover:bg-emerald-950/50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Log entry
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}


import { CalendarX } from 'lucide-react';

const startDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', timeZone: 'UTC',
});

export default function HarvestOngoingCard({ lot, summary, children }) {
  const progress = Number(lot.harvestProgress);
  const hasProgress = Number(lot.areaHa) > 0 && Number.isFinite(progress);
  const percent = hasProgress ? Math.max(0, Math.min(100, progress)) : null;
  const started = summary.startedDate
    ? startDateFormatter.format(new Date(`${summary.startedDate}T00:00:00Z`))
    : null;

  return (
    <section aria-label="Harvest ongoing" className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-600 motion-safe:animate-pulse dark:bg-emerald-400" />
          Harvest Ongoing
        </h3>
        {summary.unplanned && (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
            <CalendarX className="h-3.5 w-3.5" aria-hidden="true" />
            Unscheduled
          </span>
        )}
      </header>

      {hasProgress && (
        <div role="progressbar" aria-label="Harvest progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
          className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400" style={{ width: `${percent}%` }} />
        </div>
      )}

      <dl className="mt-3 grid grid-cols-2 divide-x divide-slate-100 dark:divide-slate-800">
        <div className="flex min-w-0 flex-col pr-3">
          <dt className="order-2 mt-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">Harvested</dt>
          <dd className="text-xl font-bold leading-tight tabular-nums text-slate-900 dark:text-white">{hasProgress ? `${percent}%` : '—'}</dd>
        </div>
        <div className="min-w-0 pl-3">
          <dt className="sr-only">Harvest duration</dt>
          <dd className="text-xl font-bold leading-tight tabular-nums text-slate-900 dark:text-white">{summary.day ? `Day ${summary.day}` : '—'}</dd>
          {started && <dd className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Started <time dateTime={summary.startedDate}>{started}</time></dd>}
        </div>
      </dl>
      {children && <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">{children}</div>}
    </section>
  );
}

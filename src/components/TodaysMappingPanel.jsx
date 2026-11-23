import { CalendarDays, Crosshair, X } from 'lucide-react';

const areaFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' });
const timeFormat = new Intl.DateTimeFormat('en-PH', { timeStyle: 'short', timeZone: 'Asia/Manila' });
const count = (number, label) => `${number} ${label}${number === 1 ? '' : 's'}`;
const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600';

export default function TodaysMappingPanel({ panelRef, day, summary, highlight, onHighlight, onClear, onClose }) {
  const missingBoundaries = summary.lotCount - summary.mappedLots.length;
  return (
    <section ref={panelRef} id="todays-mapping" aria-labelledby="todays-mapping-title"
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      className="absolute inset-x-2 top-[7.5rem] z-[465] flex max-h-[calc(100%_-_11.5rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xl md:left-auto md:right-3 md:top-3 md:max-h-[min(72%,30rem)] md:w-80 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
      <header className="flex shrink-0 items-start gap-2.5 border-b border-slate-200 p-3 dark:border-slate-700">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
          <CalendarDays className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="todays-mapping-title" className="text-sm font-bold">Today’s mapping</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{dateFormat.format(new Date(`${day}T00:00:00Z`))} · Philippine time</p>
        </div>
        <button type="button" autoFocus aria-label="Close today’s mapping" onClick={onClose}
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 ${focus}`}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-3">
        {!summary.lotCount ? <p className="py-2 text-sm text-slate-600 dark:text-slate-300">No lots have been registered today.</p> : <>
          <div aria-live="polite" className="rounded-lg bg-emerald-50 p-3 dark:bg-emerald-950/60">
            <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">Total registered area</p>
            <p className="text-xl font-bold tabular-nums text-emerald-950 dark:text-emerald-100">{areaFormat.format(summary.totalHa)} <span className="text-sm">ha</span></p>
            <p className="mt-0.5 text-xs text-emerald-800 dark:text-emerald-300">{count(summary.planterCount, 'planter')} · {count(summary.lotCount, 'lot')}</p>
          </div>
          {summary.mappedLots.length > 0 && <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => onHighlight(null, summary.mappedLots)}
              className={`inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-emerald-700 px-2 text-xs font-semibold text-white hover:bg-emerald-800 ${focus}`}>
              <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />{highlight?.lotId === null ? 'Fit highlighted lots' : 'Highlight all'}
            </button>
            {highlight && <button type="button" onClick={onClear} className={`min-h-9 rounded-md border border-slate-300 px-2 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 ${focus}`}>Clear highlight</button>}
          </div>}
          <ul aria-label="Registered lots, newest first" className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {summary.entries.map(({ lot, name, registeredAt, areaHa }) => (
              <li key={lot.id}>
                <button type="button" disabled={!lot.hasMappedBoundary} aria-pressed={highlight?.lotId === lot.id}
                  title={lot.hasMappedBoundary ? `Highlight lot ${lot.id}` : 'No saved boundary to highlight'}
                  onClick={() => onHighlight(lot.id, [lot])}
                  className={`flex min-h-10 w-full items-center gap-2 rounded-md px-1.5 py-2 text-left enabled:hover:bg-slate-50 aria-pressed:bg-sky-50 dark:enabled:hover:bg-slate-800 dark:aria-pressed:bg-sky-950 ${focus}`}>
                  <span className="min-w-0 flex-1 break-words text-sm font-semibold">
                    {name}
                    <span className="block text-xs font-normal tabular-nums text-slate-500 dark:text-slate-400">
                      {lot.id} · <time dateTime={registeredAt.toISOString()}>{timeFormat.format(registeredAt)}</time>
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{areaFormat.format(areaHa)} ha</span>
                  {lot.hasMappedBoundary && <Crosshair className="h-3.5 w-3.5 shrink-0 text-sky-700 dark:text-sky-300" aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
          {missingBoundaries > 0 && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{count(missingBoundaries, 'lot')} without a saved boundary can’t be highlighted.</p>}
        </>}
      </div>
    </section>
  );
}

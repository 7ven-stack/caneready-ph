import { YIELD_CLASSES } from '../utils/harvestYield.js';

export function YieldDetails({ result }) {
  return (
    <>
      <span className="block font-bold tabular-nums">
        {result?.tcPerHa == null ? 'No yield data' : `${result.tcPerHa.toFixed(1)} TC/Ha`}
      </span>
      <span className="block text-slate-600 dark:text-slate-300">
        {result?.logCount ?? 0} harvest ${result?.logCount === 1 ? 'log' : 'logs'}
        {result?.usesLotArea && ' · Uses total lot area'}
      </span>
    </>
  );
}

export default function YieldHeatmapControls({ enabled, onToggle, status, inLayers = false }) {
  return (
    <div className={inLayers ? 'cane-map-layer-yield flex flex-col-reverse gap-2 border-t border-[var(--harvest-divider)] pt-1'
      : 'cane-map-yield absolute bottom-full right-0 mb-2 flex w-max max-w-[calc(100vw_-_2rem)] flex-col items-end gap-1.5'}>
      {enabled && (
        <section aria-label="Yield heatmap legend" className={inLayers ? 'px-2 py-1 text-xs text-[var(--harvest-ink)]'
          : 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'}>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5">
            {Object.entries(YIELD_CLASSES).map(([key, { label, color }]) => <li key={key} className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color }} />
              {label}
            </li>)}
          </ul>
          {status && <p role="status" className="mt-1.5 max-w-48 text-slate-600 dark:text-slate-300">{status}</p>}
        </section>
      )}
      <button type="button" role="switch" aria-checked={enabled} onClick={onToggle}
        className={inLayers ? 'harvest-table-control flex min-h-12 items-center justify-between gap-2 px-2 text-xs font-semibold'
          : 'inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 shadow-md focus-visible:outline-emerald-600 aria-checked:border-emerald-700 aria-checked:bg-emerald-700 aria-checked:text-white dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:aria-checked:bg-emerald-700'}>
        {inLayers ? 'Yield heatmap (TC/Ha)' : 'Yield Heatmap (TC/Ha)'}
        {inLayers && <span aria-hidden="true" className="cane-map-yield-switch relative h-5 w-9 shrink-0 rounded-full border" />}
      </button>
    </div>
  );
}

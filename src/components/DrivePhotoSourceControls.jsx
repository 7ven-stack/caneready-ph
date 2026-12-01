import { RefreshCw, X } from 'lucide-react';
import { DRIVE_PHOTO_SOURCES } from '../services/drivePhotosService.js';

export default function DrivePhotoSourceControls({
  activeSource,
  onSourceChange,
  configured,
  isLoading,
  isRefreshing = false,
  refresh,
  onClose,
  closeBtnRef,
}) {
  const busy = isLoading || isRefreshing;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-2.5">
      <div
        role="group"
        aria-label="Photo source"
        className="inline-flex items-center gap-0.5 rounded-sm border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-0.5"
      >
        {Object.entries(DRIVE_PHOTO_SOURCES).map(([source, label]) => {
          const isActive = activeSource === source;
          return (
            <button
              key={source}
              type="button"
              aria-pressed={isActive}
              onClick={() => onSourceChange(source)}
              className={
                'min-h-8 rounded-sm px-3 py-1 text-xs transition-colors focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--harvest-focus)] ' +
                (isActive
                  ? 'bg-emerald-700 text-white font-semibold shadow-sm'
                  : 'font-medium text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100')
              }
            >
              {label}
            </button>
          );
        })}
      </div>

      {configured && (
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={busy}
          title={isRefreshing ? 'Rebuilding photo index from Google Drive (can take up to a minute)' : 'Force rebuild from Google Drive'}
          className="inline-flex h-9 items-center gap-1.5 rounded-sm border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 transition-colors hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
        >
          <RefreshCw className={'h-3.5 w-3.5 ' + (busy ? 'animate-spin' : '')} aria-hidden="true" />
          <span className="hidden sm:inline">{isRefreshing ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      )}
      <button
        ref={closeBtnRef}
        type="button"
        onClick={onClose}
        aria-label="Close Drive photos"
        className="inline-flex h-9 w-9 items-center justify-center rounded-sm border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-slate-500 dark:text-zinc-400 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

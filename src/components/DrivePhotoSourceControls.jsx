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
    <div className="flex flex-wrap items-center justify-end gap-2">
      <div
        role="group"
        aria-label="Photo source"
        className="inline-flex items-center gap-0.5 rounded-full border border-[var(--harvest-divider)] bg-[var(--harvest-track)] p-1"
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
                'min-h-[34px] sm:min-h-[32px] rounded-full px-3.5 py-1 text-xs transition-all duration-150 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] focus-visible:ring-offset-1 ' +
                (isActive
                  ? 'bg-[var(--harvest-primary-solid)] text-[var(--harvest-on-primary)] font-semibold shadow-sm'
                  : 'font-medium text-[var(--harvest-muted)] hover:bg-[var(--harvest-row-hover)]/70 hover:text-[var(--harvest-ink)]')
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
          aria-label={isRefreshing ? 'Refreshing photos from Google Drive' : 'Refresh photos from Google Drive'}
          title={isRefreshing ? 'Rebuilding photo index from Google Drive (can take up to a minute)' : 'Force rebuild from Google Drive'}
          className="inline-flex min-h-[38px] sm:min-h-[36px] items-center gap-1.5 rounded-full border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-3.5 text-xs font-semibold text-[var(--harvest-ink)] shadow-xs transition-colors hover:border-emerald-600/40 hover:bg-[var(--harvest-row-hover)]/60 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] focus-visible:ring-offset-1"
        >
          <RefreshCw className={'h-3.5 w-3.5 ' + (busy ? 'animate-spin text-emerald-600 dark:text-emerald-400' : 'text-[var(--harvest-muted)]')} aria-hidden="true" />
          <span className="hidden sm:inline">{isRefreshing ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      )}
      <button
        ref={closeBtnRef}
        type="button"
        onClick={onClose}
        aria-label="Close Drive Field Photos"
        className="inline-flex min-h-[38px] min-w-[38px] sm:min-h-[36px] sm:min-w-[36px] items-center justify-center rounded-full border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-muted)] shadow-xs transition-colors hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] focus-visible:ring-offset-1"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

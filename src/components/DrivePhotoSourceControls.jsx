import { RefreshCw, X } from 'lucide-react';
import { DRIVE_PHOTO_SOURCES } from '../services/drivePhotosService.js';

export default function DrivePhotoSourceControls({
  activeSource,
  onSourceChange,
  configured,
  isLoading,
  refresh,
  onClose,
  closeBtnRef,
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
      <div
        role="group"
        aria-label="Photo source"
        className="inline-flex divide-x divide-[var(--harvest-divider)] rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-track)] p-0.5"
      >
        {Object.entries(DRIVE_PHOTO_SOURCES).map(([source, label]) => (
          <button
            key={source}
            type="button"
            aria-pressed={activeSource === source}
            onClick={() => onSourceChange(source)}
            className="min-h-8 rounded-xs px-2.5 py-1 text-xs font-semibold text-[var(--harvest-muted)] transition-colors hover:text-[var(--harvest-ink)] aria-pressed:bg-[var(--harvest-surface)] aria-pressed:text-[var(--harvest-ink)] aria-pressed:shadow-2xs focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--harvest-focus)]"
          >
            {label}
          </button>
        ))}
      </div>

      {configured && (
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={isLoading}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2.5 text-xs font-semibold text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-track)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
        >
          <RefreshCw className={'h-3.5 w-3.5 ' + (isLoading ? 'animate-spin' : '')} aria-hidden="true" />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      )}
      <button
        ref={closeBtnRef}
        type="button"
        onClick={onClose}
        aria-label="Close Drive photos"
        className="inline-flex h-9 w-9 items-center justify-center rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-muted)] transition-colors hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

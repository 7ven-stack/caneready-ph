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
    <>
      <div className="flex items-center gap-2">
        {configured && (
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={isLoading}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-3 text-xs font-semibold text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-track)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
          >
            <RefreshCw className={'h-3.5 w-3.5 ' + (isLoading ? 'animate-spin' : '')} aria-hidden="true" />
            Refresh
          </button>
        )}
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          aria-label="Close Drive photos"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-muted)] transition-colors hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div role="group" aria-label="Photo source" className="col-span-2 inline-flex w-full divide-x divide-[var(--harvest-divider)] rounded border border-[var(--harvest-divider)] sm:w-fit">
        {Object.entries(DRIVE_PHOTO_SOURCES).map(([source, label]) => (
          <button
            key={source}
            type="button"
            aria-pressed={activeSource === source}
            onClick={() => onSourceChange(source)}
            className="min-h-11 flex-1 px-3 text-xs font-semibold text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] aria-pressed:bg-[var(--harvest-selected)] aria-pressed:text-[var(--harvest-ink)] focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--harvest-focus)] sm:min-w-32"
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}

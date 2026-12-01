import { useId, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';
import DrivePhotoActions from './DrivePhotoActions.jsx';
import DrivePhotoImage from './DrivePhotoImage.jsx';

const controlStyle = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border border-[var(--harvest-divider)] px-2.5 text-xs font-semibold hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]';

function formatPhotoDateTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

export default function DrivePhotoPreview({
  photo, index, count, source, planter, categoryLabel, actions, feedback, returnFocusTo, onClose, onNavigate,
}) {
  const titleId = useId();
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const inspector = [photo.inspectorName, photo.inspectorEmail].filter(Boolean).join(' · ');
  const dateTime = formatPhotoDateTime(photo.uploadedAt);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const trigger = returnFocusTo ?? document.activeElement;
    dialog.showModal();
    closeRef.current.focus({ preventScroll: true });
    return () => {
      dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [returnFocusTo]);

  useLayoutEffect(() => {
    if (!dialogRef.current.contains(document.activeElement)) {
      closeRef.current.focus({ preventScroll: true });
    }
  }, [photo.id]);

  function navigate(step) {
    onNavigate((index + step + count) % count);
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
    } else if (event.key === 'Tab') {
      const controls = event.currentTarget.querySelectorAll('button:not(:disabled), a[href]');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    } else if (count > 1 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      event.stopPropagation();
      navigate(event.key === 'ArrowLeft' ? -1 : 1);
    }
  }

  return (
    <dialog ref={dialogRef} aria-labelledby={titleId} aria-modal="true"
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); onClose(); }}
      onKeyDown={handleKeyDown}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh_-_1rem)] w-[calc(100%_-_1rem)] max-w-5xl overflow-auto rounded-xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] p-0 text-[var(--harvest-ink)] shadow-xl backdrop:bg-slate-950/70">
      <div>
        <header className="flex items-start justify-between gap-2 px-3 py-2 sm:px-4">
          <div className="min-w-0 break-words">
            <h2 id={titleId} className="text-sm font-semibold">{photo.name}</h2>
            <div className="mt-1 space-y-0.5 text-xs text-[var(--harvest-muted)]">
              <p>Planter: {planter || 'Unavailable'}</p>
              <p>Inspector: {inspector || 'Unavailable'}</p>
              <p>Uploaded: {dateTime ? <time dateTime={photo.uploadedAt}>{dateTime}</time> : 'Unavailable'}</p>
              {categoryLabel && <p>{categoryLabel}</p>}
            </div>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close photo preview" className={controlStyle}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>
        <div className="relative grid h-[clamp(10rem,60dvh,46rem)] place-items-center bg-[var(--harvest-track)]">
          <DrivePhotoImage
            key={`${photo.id}:${attempt}`}
            photo={photo}
            size="full"
            alt={photo.name}
            loading="eager"
            skeletonClassName="h-full w-full bg-[var(--harvest-divider)] motion-safe:animate-pulse"
            imgClassName="h-full w-full min-h-0 min-w-0 object-contain"
            fallbackNode={
              <div className="flex flex-col items-center gap-2 p-3 text-center text-sm">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
                <p role="status">Could not load the photo preview.</p>
                <button type="button" className={controlStyle} onClick={() => {
                  closeRef.current.focus({ preventScroll: true });
                  setAttempt((value) => value + 1);
                }}>Retry</button>
              </div>
            }
          />
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <div className="flex items-center gap-2">
            {count > 1 && (
              <button type="button" aria-label="Previous photo" className={controlStyle} onClick={() => navigate(-1)}>
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
            <span aria-live="polite" className="text-xs tabular-nums text-[var(--harvest-muted)]">{index + 1} / {count}</span>
            {count > 1 && (
              <button type="button" aria-label="Next photo" className={controlStyle} onClick={() => navigate(1)}>
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>
          {actions ?? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="rounded-md bg-slate-800 [&_a]:min-h-11 [&_button]:min-h-11">
                <DrivePhotoActions key={photo.id} photo={photo} source={source} />
              </div>
              <a href={photo.driveUrl} target="_blank" rel="noopener noreferrer" className={controlStyle}>
                Open in Drive <ExternalLink className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          )}
          <p role="status" className={feedback ? 'w-full text-xs text-[var(--harvest-ink)]' : 'sr-only'}>{feedback}</p>
        </footer>
      </div>
    </dialog>
  );
}

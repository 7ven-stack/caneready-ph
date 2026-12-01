import { memo, useEffect, useMemo, useState } from 'react';
import { getPhotoCandidateUrls, setPhotoDragData } from '../services/drivePhotosService.js';

const DrivePhotoImage = memo(function DrivePhotoImage({
  photo,
  size = 'thumb',
  alt,
  loading = 'lazy',
  skeletonClassName,
  imgClassName,
  fallbackNode,
  onImgClick,
}) {
  const candidates = useMemo(() => getPhotoCandidateUrls(photo, size), [photo, size]);
  const [candidateIndex, setCandidateIndex] = useState(0);
  const [retryCount, setRetryCount] = useState(0);
  const [status, setStatus] = useState(() => (candidates.length ? 'loading' : 'error'));

  useEffect(() => {
    setCandidateIndex(0);
    setRetryCount(0);
    setStatus(candidates.length ? 'loading' : 'error');
  }, [photo?.id, size, candidates.length]);

  const currentSrc = candidates[candidateIndex] || '';
  function handleError() {
    if (candidateIndex + 1 < candidates.length) {
      setCandidateIndex((prev) => prev + 1);
      setStatus('loading');
    } else {
      setStatus('error');
    }
  }

  function handleRetry(event) {
    event.stopPropagation();
    setCandidateIndex(0);
    setRetryCount((prev) => prev + 1);
    setStatus(candidates.length ? 'loading' : 'error');
  }

  if (status === 'error' || !currentSrc) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-2 text-center">
        {fallbackNode}
        {candidates.length > 0 && (
          <span
            role="button"
            tabIndex={0}
            onClick={handleRetry}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleRetry(e);
              }
            }}
            className="inline-flex min-h-7 items-center rounded-sm border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
          >
            Retry
          </span>
        )}
      </div>
    );
  }

  return (
    <>
      {status === 'loading' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className={skeletonClassName} />
        </div>
      )}
      <img
        key={`${photo.id}:${size}:${candidateIndex}:${retryCount}`}
        src={currentSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={loading}
        decoding="async"
        draggable={true}
        onClick={onImgClick}
        onDragStart={(event) => setPhotoDragData(event.dataTransfer, photo)}
        onLoad={() => setStatus('loaded')}
        onError={handleError}
        className={`${imgClassName} cursor-grab active:cursor-grabbing ${status === 'loaded' ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />
    </>
  );
});

export default DrivePhotoImage;

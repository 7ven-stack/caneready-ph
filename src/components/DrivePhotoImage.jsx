import { useEffect, useMemo, useState } from 'react';
import { getPhotoCandidateUrls, setPhotoDragData } from '../services/drivePhotosService.js';

export default function DrivePhotoImage({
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
  const [status, setStatus] = useState(() => candidates.length ? 'loading' : 'error');

  useEffect(() => {
    setCandidateIndex(0);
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

  if (status === 'error' || !currentSrc) return fallbackNode;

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
        key={`${photo.id}:${size}:${candidateIndex}`}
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
}

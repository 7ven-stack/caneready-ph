import { useMemo, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import DrivePhotoPreview from './DrivePhotoPreview.jsx';
import { getPhotoCandidateUrls, normalizeSenderName } from '../services/drivePhotosService.js';
import { DRIVE_REPORT_PHOTO_TYPE } from '../utils/driveReportPhoto.js';

const fieldStyle = 'min-h-10 min-w-0 rounded-md border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2 text-xs text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]';

function DriveReportThumbnail({ photo, source, adding, disabled, onAdd, onPreview }) {
  const [candidate, setCandidate] = useState(0);
  const url = getPhotoCandidateUrls(photo)[candidate];
  const reference = { id: photo.id, category: photo.category, source };
  const previewLabel = `Preview ${photo.name}`;
  return (
    <li className="flex min-w-0 flex-col gap-1">
      <div className="relative">
        <button type="button" aria-label={previewLabel} aria-haspopup="dialog"
          onClick={(event) => { if (event.detail === 0) onPreview(photo.id, event.currentTarget); }}
          onDoubleClick={(event) => onPreview(photo.id, event.currentTarget)}
          draggable={!disabled}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'copy';
            event.dataTransfer.setData(DRIVE_REPORT_PHOTO_TYPE, JSON.stringify(reference));
          }}
          className={`block aspect-[4/3] w-full overflow-hidden rounded-md bg-[var(--harvest-track)] text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] ${disabled ? '' : 'cursor-grab active:cursor-grabbing'}`}
        >
          {url ? <img src={url} alt="" draggable={false} loading="lazy" referrerPolicy="no-referrer"
            onError={() => setCandidate((index) => index + 1)} className="h-full w-full object-cover" />
            : <span className="p-2 text-xs text-[var(--harvest-muted)]">Preview unavailable</span>}
        </button>
        <button type="button" aria-label={previewLabel} aria-haspopup="dialog" title="Preview"
          onClick={(event) => onPreview(photo.id, event.currentTarget)}
          className={fieldStyle + ' absolute bottom-1 right-1 inline-grid h-11 w-11 place-items-center hover:bg-[var(--harvest-track)]'}>
          <Maximize2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <span title={photo.name} className="truncate text-xs text-[var(--harvest-ink)]">{photo.name}</span>
      <button type="button" disabled={disabled} onClick={() => onAdd(reference)}
        aria-label={adding ? `Adding ${photo.name}` : `Add ${photo.name} to report`}
        className={fieldStyle + ' w-full font-semibold disabled:opacity-60'}>
        {adding ? 'Adding…' : 'Add to report'}
      </button>
    </li>
  );
}

export default function DriveReportPanel({ drivePhotos, planters, busy, driveImport, reportPhotos, drivePhotoFiles, onAdd }) {
  const [reportOnly, setReportOnly] = useState(planters.length > 0);
  const [query, setQuery] = useState('');
  const [match, setMatch] = useState('all');
  const [category, setCategory] = useState('geotagged');
  const [limit, setLimit] = useState(48);
  const [preview, setPreview] = useState(null);
  const categories = drivePhotos?.categories ?? [];
  const activeCategory = categories.some(({ key }) => key === category) ? category : categories[0]?.key;
  const groups = useMemo(() => {
    const reportKeys = new Set(planters.map(normalizeSenderName));
    const search = normalizeSenderName(query);
    return (drivePhotos?.allSenders ?? []).flatMap((sender) => {
      if ((reportOnly && !reportKeys.has(sender.normalizedName)) ||
          (match !== 'all' && sender.isMatched !== (match === 'matched'))) return [];
      const photos = (sender.photosByCategory[activeCategory] ?? []).filter((photo) =>
        !search || sender.normalizedName.includes(search) || normalizeSenderName(photo.name).includes(search));
      return photos.length ? [{ sender, photos }] : [];
    });
  }, [drivePhotos?.allSenders, planters, reportOnly, query, match, activeCategory]);
  let remaining = limit;
  const visibleGroups = groups.flatMap(({ sender, photos }) => {
    const visible = photos.slice(0, Math.max(0, remaining));
    remaining -= photos.length;
    return visible.length ? [{ sender, photos: visible }] : [];
  });
  const visiblePhotos = visibleGroups.flatMap(({ sender, photos }) =>
    photos.map((photo) => ({ photo, planter: sender.senderName })));
  const previewIndex = preview ? visiblePhotos.findIndex(({ photo }) => photo.id === preview.id) : -1;
  const currentPreview = visiblePhotos[previewIndex];
  const source = drivePhotos?.activeSource;
  const previewPhoto = currentPreview?.photo;
  const isAdded = previewPhoto && reportPhotos.includes(drivePhotoFiles.get(previewPhoto.id));
  const isAdding = previewPhoto && driveImport?.addingId === previewPhoto.id;
  const lastImport = driveImport?.reference;
  const previewFeedback = previewPhoto && lastImport?.id === previewPhoto.id &&
    lastImport.category === previewPhoto.category && lastImport.source === source ? driveImport.message : null;

  return (
    <section aria-label="Drive photos" className="min-w-0 space-y-3">
      <p className="text-xs text-[var(--harvest-muted)]">Drag to the report or use Add to report.</p>
      <div className="grid gap-2">
        <input type="search" aria-label="Search Drive photos" placeholder="Search planters or photos" value={query}
          onChange={(event) => { setQuery(event.target.value); setLimit(48); }} className={fieldStyle} />
        <label className="flex min-h-9 items-center gap-2 text-xs text-[var(--harvest-ink)]">
          <input type="checkbox" checked={reportOnly} disabled={!planters.length} onChange={(event) => {
            setReportOnly(event.target.checked); setLimit(48);
          }} />
          This report’s planters
        </label>
        <select aria-label="Planter match" value={match} onChange={(event) => { setMatch(event.target.value); setLimit(48); }} className={fieldStyle}>
          <option value="all">All planters</option><option value="matched">Matched</option><option value="unmatched">Unmatched</option>
        </select>
        <div role="group" aria-label="Drive photo category" className="flex flex-wrap gap-1.5">
          {categories.map(({ key, label }) => (
            <button type="button" key={key} aria-pressed={activeCategory === key}
              onClick={() => { setCategory(key); setLimit(48); }}
              className={fieldStyle + (activeCategory === key ? ' font-bold ring-1 ring-[var(--harvest-teal)]' : '')}>{label}</button>
          ))}
        </div>
      </div>
      {drivePhotos?.error ? <p role="alert" className="text-xs text-[var(--harvest-ink)]">{drivePhotos.error}</p>
        : !drivePhotos?.configured ? <p role="status" className="text-xs text-[var(--harvest-muted)]">Drive photos are unavailable.</p>
        : drivePhotos.isLoading && !drivePhotos.allSenders.length ? (
          <div role="status" aria-label="Loading Drive photos" className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((index) => <div key={index} className="aspect-[4/3] animate-pulse rounded bg-[var(--harvest-track)] motion-reduce:animate-none" />)}
          </div>
        ) : !groups.length ? <p role="status" className="text-xs text-[var(--harvest-muted)]">{reportOnly ? 'No photos for this planter' : 'No matching photos'}</p>
          : visibleGroups.map(({ sender, photos }) => (
            <div key={sender.normalizedName}>
              <h4 className="truncate pb-1 text-xs font-semibold text-[var(--harvest-ink)]">{sender.senderName}</h4>
              <ul className="grid grid-cols-2 gap-2">
                {photos.map((photo) => <DriveReportThumbnail key={photo.id} photo={photo} source={source}
                  adding={driveImport?.addingId === photo.id} disabled={busy} onAdd={onAdd}
                  onPreview={(id, trigger) => setPreview({ id, trigger })} />)}
              </ul>
            </div>
          ))}
      {remaining < 0 && !drivePhotos?.error && (
        <button type="button" className={fieldStyle} onClick={() => setLimit((value) => value + 48)}>Load more</button>
      )}
      {previewPhoto && !drivePhotos?.error && (
        <DrivePhotoPreview
          photo={previewPhoto}
          index={previewIndex}
          count={visiblePhotos.length}
          planter={currentPreview.planter}
          returnFocusTo={preview.trigger}
          onClose={() => setPreview(null)}
          onNavigate={(index) => setPreview({ ...preview, id: visiblePhotos[index].photo.id })}
          feedback={previewFeedback}
          actions={
            <button type="button" aria-disabled={busy || isAdded}
              onClick={() => {
                if (!busy && !isAdded) onAdd({ id: previewPhoto.id, category: previewPhoto.category, source });
              }}
              className={fieldStyle + ' min-h-11 px-3 font-semibold hover:bg-[var(--harvest-track)] aria-disabled:cursor-default aria-disabled:text-[var(--harvest-muted)]'}>
              {isAdded ? 'Added' : isAdding ? 'Adding…' : 'Add to report'}
            </button>
          }
        />
      )}
    </section>
  );
}

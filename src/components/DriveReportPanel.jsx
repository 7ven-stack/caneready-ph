import { useMemo, useState } from 'react';
import { Maximize2, RefreshCw } from 'lucide-react';
import DrivePhotoPreview from './DrivePhotoPreview.jsx';
import { DRIVE_PHOTO_SOURCES, getPhotoCandidateUrls, normalizeSenderName } from '../services/drivePhotosService.js';
import { matchDriveReportSenders } from '../utils/driveReportMatcher.js';
import { DRIVE_REPORT_PHOTO_TYPE } from '../utils/driveReportPhoto.js';

const fieldStyle = 'min-h-11 lg:min-h-10 min-w-0 rounded-md border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2 text-base lg:text-xs text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]';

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
  const source = drivePhotos?.activeSource;
  const activeSourceKey = source === 'rssi' ? 'rssi' : 'harvest';
  const alternateSource = activeSourceKey === 'rssi' ? 'harvest' : 'rssi';
  const isLoading = Boolean(drivePhotos?.isLoading);
  const isRefreshing = Boolean(drivePhotos?.isRefreshing);
  const categories = drivePhotos?.categories ?? [];
  const activeCategory = categories.some(({ key }) => key === category) ? category : categories[0]?.key;
  const activeCategoryLabel = categories.find(({ key }) => key === activeCategory)?.label ?? 'this category';
  const allSenders = drivePhotos?.allSenders ?? [];
  const reportMatches = useMemo(
    () => (reportOnly ? matchDriveReportSenders(allSenders, planters) : []),
    [allSenders, planters, reportOnly]
  );
  const search = normalizeSenderName(query);
  const groups = useMemo(() => {
    const candidates = reportOnly
      ? reportMatches
      : allSenders.map((sender) => ({ sender, matchInfo: null }));
    return candidates.flatMap(({ sender, matchInfo }) => {
      if (match !== 'all' && sender.isMatched !== (match === 'matched')) return [];
      const photos = (sender.photosByCategory[activeCategory] ?? []).filter((photo) =>
        !search || sender.normalizedName.includes(search) || normalizeSenderName(photo.name).includes(search));
      return photos.length ? [{ sender, photos, matchInfo }] : [];
    });
  }, [allSenders, reportMatches, reportOnly, search, match, activeCategory]);
  const hasOtherCategoryReportPhotos = useMemo(() => {
    if (!reportOnly || !reportMatches.length || search || match !== 'all') return false;
    return reportMatches.some(({ sender }) =>
      categories.some(({ key }) => key !== activeCategory && (sender.photosByCategory[key]?.length ?? 0) > 0)
    );
  }, [reportOnly, reportMatches, search, match, categories, activeCategory]);
  let remaining = limit;
  const visibleGroups = groups.flatMap(({ sender, photos, matchInfo }) => {
    const visible = photos.slice(0, Math.max(0, remaining));
    remaining -= photos.length;
    return visible.length ? [{ sender, photos: visible, matchInfo }] : [];
  });
  const visiblePhotos = visibleGroups.flatMap(({ sender, photos }) =>
    photos.map((photo) => ({ photo, planter: sender.senderName })));
  const previewIndex = preview ? visiblePhotos.findIndex(({ photo }) => photo.id === preview.id) : -1;
  const currentPreview = visiblePhotos[previewIndex];
  const previewPhoto = currentPreview?.photo;
  const isAdded = previewPhoto && reportPhotos.includes(drivePhotoFiles.get(previewPhoto.id));
  const isAdding = previewPhoto && driveImport?.addingId === previewPhoto.id;
  const lastImport = driveImport?.reference;
  const previewFeedback = previewPhoto && lastImport?.id === previewPhoto.id &&
    lastImport.category === previewPhoto.category && lastImport.source === source ? driveImport.message : null;
  const showNoReportMatchEmpty = reportOnly && !search && (reportMatches.length === 0 || match === 'all');

  function handleSourceChange(nextSource) {
    if (!drivePhotos?.setActiveSource || nextSource === source) return;
    setCategory('');
    setLimit(48);
    setPreview(null);
    drivePhotos.setActiveSource(nextSource);
  }

  return (
    <section aria-label="Drive photos" className="min-w-0 space-y-3">
      <p className="text-xs text-[var(--harvest-muted)]">Drag to the report or use Add to report.</p>
      <div className="space-y-1.5 rounded-md border border-[var(--harvest-divider)] bg-[var(--harvest-track)] p-2">
        <div className="flex items-center justify-between gap-2">
          <span id="drive-report-source-label" className="text-xs font-semibold text-[var(--harvest-ink)]">
            Photo source
          </span>
          {drivePhotos?.configured && typeof drivePhotos?.refresh === 'function' && (
            <button
              type="button"
              onClick={() => void drivePhotos.refresh()}
              disabled={isLoading || isRefreshing}
              aria-label={isRefreshing ? 'Refreshing Drive photos' : 'Refresh Drive photos'}
              className="inline-flex min-h-11 lg:min-h-9 items-center gap-1 rounded px-2 text-xs font-medium text-[var(--harvest-muted)] hover:bg-[var(--harvest-surface)] hover:text-[var(--harvest-ink)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
            >
              <RefreshCw className={'h-3 w-3 ' + (isLoading || isRefreshing ? 'animate-spin motion-reduce:animate-none' : '')} aria-hidden="true" />
              <span>{isRefreshing ? 'Refreshing…' : 'Refresh'}</span>
            </button>
          )}
        </div>
        <div role="group" aria-labelledby="drive-report-source-label" aria-describedby="drive-report-source-note" className="grid grid-cols-2 gap-1.5">
          {Object.entries(DRIVE_PHOTO_SOURCES).map(([key, label]) => {
            const active = activeSourceKey === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                disabled={!drivePhotos?.setActiveSource}
                onClick={() => handleSourceChange(key)}
                className={
                  'min-h-11 lg:min-h-10 min-w-0 rounded-md border px-2 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] ' +
                  (active
                    ? 'border-[var(--harvest-teal)] bg-[var(--harvest-primary-solid)] font-semibold text-[var(--harvest-on-primary)]'
                    : 'border-[var(--harvest-divider)] bg-[var(--harvest-surface)] font-medium text-[var(--harvest-ink)] hover:bg-[var(--harvest-row-hover)]')
                }
              >
                {label}
              </button>
            );
          })}
        </div>
        <p id="drive-report-source-note" className="text-xs leading-snug text-[var(--harvest-muted)]">
          Also changes the active source in the Drive Photos modal.
        </p>
      </div>
      <div className="grid gap-2">
        <input type="search" aria-label="Search Drive photos" placeholder="Search planters or photos" value={query}
          onChange={(event) => { setQuery(event.target.value); setLimit(48); }} className={fieldStyle} />
        <label className="flex min-h-11 lg:min-h-9 items-center gap-2 text-xs text-[var(--harvest-ink)]">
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
      {drivePhotos?.configured && isRefreshing && !drivePhotos?.error && allSenders.length > 0 && (
        <p role="status" className="text-xs text-[var(--harvest-muted)]">
          Refreshing {DRIVE_PHOTO_SOURCES[activeSourceKey] ?? 'Drive'} photos…
        </p>
      )}
      {drivePhotos?.error ? <p role="alert" className="text-xs text-[var(--harvest-ink)]">{drivePhotos.error}</p>
        : !drivePhotos?.configured ? <p role="status" className="text-xs text-[var(--harvest-muted)]">Drive photos are unavailable.</p>
        : isLoading && !allSenders.length ? (
          <div role="status" aria-label="Loading Drive photos" className="grid grid-cols-2 gap-2">
            {[0, 1, 2, 3].map((index) => <div key={index} className="aspect-[4/3] animate-pulse rounded bg-[var(--harvest-track)] motion-reduce:animate-none" />)}
          </div>
        ) : !groups.length ? (
          hasOtherCategoryReportPhotos ? (
            <p role="status" className="text-xs text-[var(--harvest-muted)]">
              No photos in {activeCategoryLabel} for this planter. Try another category tab above.
            </p>
          ) : showNoReportMatchEmpty ? (
            <div role="status" className="space-y-2 rounded-md border border-[var(--harvest-divider)] bg-[var(--harvest-track)] p-2.5 text-xs">
              <p className="font-medium text-[var(--harvest-ink)]">
                No photos for this planter in {DRIVE_PHOTO_SOURCES[activeSourceKey] ?? 'this source'}.
              </p>
              {drivePhotos?.setActiveSource && (
                <button
                  type="button"
                  onClick={() => handleSourceChange(alternateSource)}
                  className={fieldStyle + ' w-full font-semibold hover:bg-[var(--harvest-row-hover)]'}
                >
                  Try {DRIVE_PHOTO_SOURCES[alternateSource]}
                </button>
              )}
              <p className="text-xs leading-snug text-[var(--harvest-muted)]">
                Uncheck “This report’s planters” to search all senders.
              </p>
            </div>
          ) : (
            <p role="status" className="text-xs text-[var(--harvest-muted)]">No matching photos</p>
          )
        ) : visibleGroups.map(({ sender, photos, matchInfo }, groupIndex) => (
          <div key={`${sender.normalizedName}:${sender.senderName}:${groupIndex}`}>
            <div className="pb-1">
              <h4 className="truncate text-xs font-semibold text-[var(--harvest-ink)]">{sender.senderName}</h4>
              {matchInfo?.label && (
                <p className="break-words text-xs leading-tight text-[var(--harvest-muted)]">{matchInfo.label}</p>
              )}
            </div>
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

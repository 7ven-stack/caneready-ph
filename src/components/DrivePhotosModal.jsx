import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import DrivePhotoActions from './DrivePhotoActions.jsx';
import DrivePhotoImage from './DrivePhotoImage.jsx';
import DrivePhotoSourceControls from './DrivePhotoSourceControls.jsx';
import {
  X,
  Search,
  MapPin,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Images,
  AlertCircle,
  ArrowUpDown,
} from 'lucide-react';
import { normalizeSenderName } from '../services/drivePhotosService.js';

function getLocalDateKey(isoOrMs) {
  if (!isoOrMs) return '';
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatPhotoDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatPhotoDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const datePart = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${datePart} · ${timePart}`;
}

function formatPhotoTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatShortSyncDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function formatSenderLatestDate(iso) {
  if (!iso) return '';
  const todayKey = getLocalDateKey(Date.now());
  if (getLocalDateKey(iso) === todayKey) return 'Today';
  return formatShortSyncDate(iso);
}

const VISIBLE_PHOTOS_STEP = 48;

function getPhotoInspectorKeys(photo) {
  const keys = [];
  if (photo?.inspectorName) keys.push(photo.inspectorName.trim().toLowerCase());
  if (photo?.inspectorEmail) keys.push(photo.inspectorEmail.trim().toLowerCase());
  return keys;
}

function PhotoThumbCard({ photo, source, categoryLabel, onOpen }) {
  const primaryInspector = photo.inspectorName || photo.inspectorEmail || 'Field upload';
  const inspectorTooltip = [photo.inspectorName, photo.inspectorEmail].filter(Boolean).join(' · ') || 'Field upload';
  const timeLabel = formatPhotoTime(photo.uploadedAt);

  return (
    <div className="group relative min-w-0">
      <button
        type="button"
        onClick={onOpen}
        className="flex h-full w-full flex-col overflow-hidden rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-left transition-colors hover:border-[var(--harvest-teal)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)]"
      >
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--harvest-track)]">
          <DrivePhotoImage
            key={photo.id}
            photo={photo}
            size="thumb"
            alt={`${categoryLabel}: ${photo.name}`}
            loading="lazy"
            skeletonClassName="absolute inset-0 animate-pulse bg-[var(--harvest-track)]"
            imgClassName="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
            fallbackNode={
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center text-[11px] text-[var(--harvest-muted)]">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <span>Preview unavailable</span>
              </div>
            }
          />
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 border-t border-[var(--harvest-divider)] px-2.5 py-1.5">
          <div className="flex items-center justify-between gap-2">
            <span
              title={inspectorTooltip}
              className="truncate text-xs font-semibold text-[var(--harvest-ink)] group-hover:text-[var(--harvest-teal)]"
            >
              {primaryInspector}
            </span>
            {timeLabel && (
              <span className="shrink-0 text-[11px] font-medium tabular-nums text-[var(--harvest-muted)]">
                {timeLabel}
              </span>
            )}
          </div>
          <span
            title={photo.name}
            className="truncate text-[11px] text-[var(--harvest-muted)]"
          >
            {photo.name}
          </span>
        </div>
      </button>
      <DrivePhotoActions photo={photo} source={source} overlay />
    </div>
  );
}

function PhotoLightbox({ photos, index, source, senderName, fieldPhotoLabel, onClose, onNavigate }) {
  const closeBtnRef = useRef(null);
  const photo = photos[index];

  useEffect(() => {
    closeBtnRef.current?.focus({ preventScroll: true });
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowLeft' && photos.length > 1) {
        e.preventDefault();
        onNavigate((index - 1 + photos.length) % photos.length);
      } else if (e.key === 'ArrowRight' && photos.length > 1) {
        e.preventDefault();
        onNavigate((index + 1) % photos.length);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [index, photos.length, onClose, onNavigate]);

  if (!photo) return null;

  const categoryLabel =
    photo.category === 'screenshot'
      ? 'Google Earth Screenshot'
      : fieldPhotoLabel;

  const lightboxContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Photo preview: ${photo.name}`}
      onClick={onClose}
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.96)' }}
      className="fixed inset-0 z-[10000] flex flex-col bg-black/95 text-slate-100 backdrop-blur-sm"
    >
      {/* Top metadata bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-black/60 px-4 py-3"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-white truncate">
              {senderName}
            </span>
            <span className="rounded border border-white/15 bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-slate-200">
              {categoryLabel}
            </span>
            <span className="text-xs tabular-nums text-slate-400">
              {index + 1} / {photos.length}
            </span>
          </div>
          <p className="mt-0.5 truncate text-xs text-slate-300" title={photo.name}>
            {photo.name}
            {photo.uploadedAt ? ` · ${formatPhotoDateTime(photo.uploadedAt)}` : ''}
          </p>
          {(photo.inspectorName || photo.inspectorEmail) && (
            <p className="mt-0.5 truncate text-[11px] text-slate-400">
              Inspector: {[photo.inspectorName, photo.inspectorEmail].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <DrivePhotoActions key={photo.id} photo={photo} source={source} />
          <a
            href={photo.driveUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open in Drive"
            title="Open in Drive"
            className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-2 text-xs font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 sm:px-3"
          >
            <span className="hidden sm:inline">Open in Drive</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close photo preview"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main image stage: clicking dark backdrop outside image/buttons closes lightbox */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 sm:p-8">
        {photos.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate((index - 1 + photos.length) % photos.length);
            }}
            aria-label="Previous photo"
            className="absolute left-3 sm:left-5 z-10 inline-flex h-11 w-11 items-center justify-center rounded-lg border border-white/20 bg-slate-900/90 text-white transition-colors hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
        )}

        <div
          onClick={(e) => e.stopPropagation()}
          className="relative flex max-h-full max-w-full items-center justify-center"
        >
          <DrivePhotoImage
            key={photo.id}
            photo={photo}
            size="full"
            alt={`${categoryLabel}: ${photo.name}`}
            loading="eager"
            skeletonClassName="h-64 w-80 sm:h-96 sm:w-[32rem] animate-pulse rounded-lg bg-slate-800/80"
            imgClassName="max-h-[78dvh] max-w-[90vw] rounded-lg object-contain shadow-2xl transition-opacity duration-150"
            fallbackNode={
              <div className="flex flex-col items-center gap-2 rounded-lg border border-white/15 bg-slate-900 px-6 py-5 text-center text-sm text-slate-300">
                <AlertCircle className="h-5 w-5 text-amber-400" aria-hidden="true" />
                <p>Could not render preview in browser.</p>
                <a
                  href={photo.driveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-600"
                >
                  <span>Open in Google Drive</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            }
          />
        </div>

        {photos.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate((index + 1) % photos.length);
            }}
            aria-label="Next photo"
            className="absolute right-3 sm:right-5 z-10 inline-flex h-11 w-11 items-center justify-center rounded-lg border border-white/20 bg-slate-900/90 text-white transition-colors hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(lightboxContent, document.body)
    : lightboxContent;
}

export default function DrivePhotosModal({
  isOpen,
  onClose,
  drivePhotos,
  initialSenderKey = '',
  onLocateLot,
}) {
  const {
    activeSource,
    setActiveSource,
    configured,
    isLoading,
    error,
    updatedAt,
    stats,
    allSenders,
    refresh,
  } = drivePhotos;

  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'matched' | 'unmatched'
  const [searchQuery, setSearchQuery] = useState('');
  const [senderSort, setSenderSort] = useState('latest'); // 'latest' | 'oldest' | 'name' | 'most'
  const [datePreset, setDatePreset] = useState('all'); // 'all' | 'today' | '7d' | '30d' | 'custom'
  const [customDate, setCustomDate] = useState('');
  const [photoSort, setPhotoSort] = useState('newest'); // 'newest' | 'oldest'
  const [selectedSenderKey, setSelectedSenderKey] = useState('');
  const [categoryTab, setCategoryTab] = useState('geotagged'); // 'geotagged' | 'screenshot'
  const [lightboxState, setLightboxState] = useState(null); // { photos, index }
  const closeBtnRef = useRef(null);
  const fieldPhotoLabel = activeSource === 'rssi' ? 'Field Photo' : 'Geotagged Photo';
  const sourceHasScreenshots = useMemo(
    () => allSenders.some((sender) => sender.googleEarthScreenshots.length > 0),
    [allSenders]
  );

  function handleSourceChange(source) {
    if (source === activeSource) return;
    setSelectedSenderKey('');
    setCategoryTab('geotagged');
    setLightboxState(null);
    setFilterMode('all');
    setSearchQuery('');
    setDatePreset('all');
    setCustomDate('');
    setActiveSource(source);
  }

  useEffect(() => {
    if (!isOpen) {
      setLightboxState(null);
      return;
    }
    if (initialSenderKey) {
      const norm = normalizeSenderName(initialSenderKey);
      setSelectedSenderKey(norm);
      setFilterMode('all');
    } else if (!initialSenderKey) {
      setSelectedSenderKey('');
    }
    closeBtnRef.current?.focus({ preventScroll: true });
  }, [isOpen, initialSenderKey]);

  useEffect(() => {
    if (!isOpen || lightboxState) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, lightboxState, onClose]);

  const hasActiveDateFilter = datePreset !== 'all' || Boolean(customDate);

  const dateScopedSenders = useMemo(() => {
    if (!isOpen || !hasActiveDateFilter) return allSenders;

    const nowMs = Date.now();
    const todayKey = getLocalDateKey(nowMs);
    const cutoffMs =
      datePreset === '7d'
        ? nowMs - 7 * 86400 * 1000
        : datePreset === '30d'
        ? nowMs - 30 * 86400 * 1000
        : 0;

    const matchesPhotoDate = (photo) => {
      if (customDate) {
        return getLocalDateKey(photo.uploadedAt) === customDate;
      }
      if (datePreset === 'today') {
        return getLocalDateKey(photo.uploadedAt) === todayKey;
      }
      if (cutoffMs > 0) {
        return photo.uploadedMs >= cutoffMs && photo.uploadedMs <= nowMs;
      }
      return true;
    };

    const result = [];
    for (let i = 0; i < allSenders.length; i += 1) {
      const s = allSenders[i];
      const geotaggedPhotos = s.geotaggedPhotos.filter(matchesPhotoDate);
      const googleEarthScreenshots = s.googleEarthScreenshots.filter(matchesPhotoDate);
      const totalPhotos = geotaggedPhotos.length + googleEarthScreenshots.length;
      if (totalPhotos === 0) continue;

      let latestUploadedMs = 0;
      let latestUploadedAt = null;
      const combined = [...geotaggedPhotos, ...googleEarthScreenshots];
      for (let k = 0; k < combined.length; k += 1) {
        if ((combined[k].uploadedMs || 0) > latestUploadedMs) {
          latestUploadedMs = combined[k].uploadedMs || 0;
          latestUploadedAt = combined[k].uploadedAt || null;
        }
      }

      result.push({
        ...s,
        geotaggedPhotos,
        googleEarthScreenshots,
        totalPhotos,
        latestUploadedAt,
        latestUploadedMs,
      });
    }
    return result;
  }, [allSenders, hasActiveDateFilter, isOpen, datePreset, customDate]);

  const dateMatchedCount = useMemo(
    () => dateScopedSenders.filter((s) => s.isMatched).length,
    [dateScopedSenders]
  );
  const dateUnmatchedCount = dateScopedSenders.length - dateMatchedCount;

  const filteredSenders = useMemo(() => {
    const base =
      filterMode === 'matched'
        ? dateScopedSenders.filter((s) => s.isMatched)
        : filterMode === 'unmatched'
        ? dateScopedSenders.filter((s) => !s.isMatched)
        : dateScopedSenders;

    const rawQuery = String(searchQuery || '').trim().toLowerCase();
    const normQuery = normalizeSenderName(searchQuery);
    const searched = !rawQuery
      ? base
      : base.filter((s) => {
          if (normalizeSenderName(s.senderName).includes(normQuery)) return true;
          if (Array.isArray(s.inspectors)) {
            return s.inspectors.some(
              (ins) =>
                (ins.name && normalizeSenderName(ins.name).includes(normQuery)) ||
                (ins.email && ins.email.toLowerCase().includes(rawQuery))
            );
          }
          return false;
        });

    const sorted = [...searched];
    sorted.sort((a, b) => {
      if (senderSort === 'name') {
        return a.senderName.localeCompare(b.senderName);
      }
      if (senderSort === 'most') {
        if (b.totalPhotos !== a.totalPhotos) return b.totalPhotos - a.totalPhotos;
        return (b.latestUploadedMs || 0) - (a.latestUploadedMs || 0);
      }
      if (senderSort === 'oldest') {
        const aMs = a.latestUploadedMs || Number.MAX_SAFE_INTEGER;
        const bMs = b.latestUploadedMs || Number.MAX_SAFE_INTEGER;
        if (aMs !== bMs) return aMs - bMs;
        return a.senderName.localeCompare(b.senderName);
      }
      // Default: 'latest'
      const diff = (b.latestUploadedMs || 0) - (a.latestUploadedMs || 0);
      if (diff !== 0) return diff;
      return a.senderName.localeCompare(b.senderName);
    });
    return sorted;
  }, [filterMode, dateScopedSenders, searchQuery, senderSort]);

  const selectedSender = useMemo(() => {
    if (!filteredSenders.length) {
      return dateScopedSenders.find((s) => s.normalizedName === selectedSenderKey) || null;
    }
    return (
      filteredSenders.find((s) => s.normalizedName === selectedSenderKey) ||
      filteredSenders[0]
    );
  }, [filteredSenders, dateScopedSenders, selectedSenderKey]);

  useEffect(() => {
    if (!selectedSender) return;
    if (
      categoryTab === 'geotagged' &&
      selectedSender.geotaggedPhotos.length === 0 &&
      selectedSender.googleEarthScreenshots.length > 0
    ) {
      setCategoryTab('screenshot');
    } else if (
      categoryTab === 'screenshot' &&
      selectedSender.googleEarthScreenshots.length === 0 &&
      selectedSender.geotaggedPhotos.length > 0
    ) {
      setCategoryTab('geotagged');
    }
  }, [selectedSender, categoryTab]);

  const [selectedInspector, setSelectedInspector] = useState('');
  const [gridCols, setGridCols] = useState(3);
  const [visiblePhotoCount, setVisiblePhotoCount] = useState(VISIBLE_PHOTOS_STEP);

  useEffect(() => {
    setSelectedInspector('');
  }, [selectedSender?.normalizedName, activeSource]);

  useEffect(() => {
    setVisiblePhotoCount(VISIBLE_PHOTOS_STEP);
  }, [
    selectedSender?.normalizedName,
    activeSource,
    categoryTab,
    selectedInspector,
    photoSort,
    datePreset,
    customDate,
  ]);

  const activeCategoryPhotos = useMemo(() => {
    if (!selectedSender) return [];
    const rawList =
      categoryTab === 'screenshot'
        ? selectedSender.googleEarthScreenshots
        : selectedSender.geotaggedPhotos;
    const filteredList = selectedInspector
      ? rawList.filter((photo) => getPhotoInspectorKeys(photo).includes(selectedInspector))
      : rawList;
    return [...filteredList].sort((a, b) =>
      photoSort === 'oldest'
        ? (a.uploadedMs || 0) - (b.uploadedMs || 0)
        : (b.uploadedMs || 0) - (a.uploadedMs || 0)
    );
  }, [selectedSender, categoryTab, photoSort, selectedInspector]);

  const visiblePhotos = useMemo(
    () => activeCategoryPhotos.slice(0, visiblePhotoCount),
    [activeCategoryPhotos, visiblePhotoCount]
  );

  const visibleDateGroups = useMemo(() => {
    if (visiblePhotos.length === 0) return [];
    const totalByDateKey = new Map();
    for (const photo of activeCategoryPhotos) {
      const key = getLocalDateKey(photo.uploadedAt) || 'undated';
      totalByDateKey.set(key, (totalByDateKey.get(key) || 0) + 1);
    }

    const groups = [];
    let currentGroup = null;
    visiblePhotos.forEach((photo, globalIndex) => {
      const dateKey = getLocalDateKey(photo.uploadedAt) || 'undated';
      if (!currentGroup || currentGroup.dateKey !== dateKey) {
        currentGroup = {
          dateKey,
          dateLabel: formatPhotoDate(photo.uploadedAt) || 'Undated uploads',
          totalCount: totalByDateKey.get(dateKey) || 0,
          items: [],
        };
        groups.push(currentGroup);
      }
      currentGroup.items.push({ photo, globalIndex });
    });
    return groups;
  }, [visiblePhotos, activeCategoryPhotos]);

  const totalPhotosCount = useMemo(
    () =>
      stats?.totalPhotosReturned ||
      allSenders.reduce((sum, sender) => sum + (sender.totalPhotos || 0), 0),
    [stats?.totalPhotosReturned, allSenders]
  );

  if (!isOpen) return null;

  const matchedFiltered = filteredSenders.filter((s) => s.isMatched);
  const unmatchedFiltered = filteredSenders.filter((s) => !s.isMatched);
  const remainingPhotosCount = Math.max(0, activeCategoryPhotos.length - visiblePhotos.length);
  const syncTechnicalTooltip = stats?.rowsWithPhotos
    ? `${stats.rowsWithPhotos}/${stats.totalSheetRows} spreadsheet rows with photos${stats.tabsScanned ? ` across ${stats.tabsScanned} tab(s)` : ''}`
    : undefined;

  const renderSenderRow = (sender) => {
    const isSelected = selectedSender?.normalizedName === sender.normalizedName;
    const latestLabel = formatSenderLatestDate(sender.latestUploadedAt);
    const inspectorText =
      sender.inspectors?.length > 0
        ? sender.inspectors.map((i) => i.name || i.email).filter(Boolean).join(', ')
        : '';
    return (
      <button
        key={sender.normalizedName || sender.senderName}
        type="button"
        onClick={() => setSelectedSenderKey(sender.normalizedName)}
        className={
          'flex w-full flex-col gap-1 rounded-sm border-y border-r border-l-2 px-2.5 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] ' +
          (isSelected
            ? 'border-y-[var(--harvest-divider)] border-r-[var(--harvest-divider)] border-l-emerald-600 bg-[var(--harvest-selected)] text-[var(--harvest-ink)]'
            : 'border-transparent hover:bg-[var(--harvest-track)] text-[var(--harvest-ink)]')
        }
      >
        <div className="flex w-full items-center justify-between gap-2">
          <span className="truncate text-xs font-bold" title={sender.senderName}>
            {sender.senderName}
          </span>
          <span className="shrink-0 rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[var(--harvest-ink)]">
            {sender.totalPhotos}
          </span>
        </div>
        <div className="flex w-full items-center justify-between gap-2 text-[11px] text-[var(--harvest-muted)]">
          <span className="truncate">
            {sender.isMatched
              ? `${sender.matchedLots.length} lot${sender.matchedLots.length === 1 ? '' : 's'}`
              : 'Unmatched'}
            {inspectorText ? ` · ${inspectorText}` : ''}
          </span>
          {latestLabel && (
            <span className="shrink-0 text-[10px] font-medium tabular-nums text-[var(--harvest-muted)]">
              {latestLabel}
            </span>
          )}
        </div>
      </button>
    );
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="drive-photos-modal-title"
        onClick={onClose}
        className="fixed inset-0 z-[1400] flex items-center justify-center bg-slate-950/60 p-2 sm:p-4 backdrop-blur-[2px]"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex h-[90dvh] w-full max-w-6xl flex-col overflow-hidden rounded-md border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-2xl"
        >
          {/* Single-row unified top bar */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-track)] text-[var(--harvest-teal)]">
                <Images className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2
                  id="drive-photos-modal-title"
                  className="truncate text-sm font-extrabold tracking-tight"
                >
                  Drive Field Photos
                </h2>
                <p
                  title={syncTechnicalTooltip}
                  className="truncate text-[11px] tabular-nums text-[var(--harvest-muted)]"
                >
                  {configured
                    ? allSenders.length > 0 || updatedAt
                      ? `${allSenders.length.toLocaleString()} planter${allSenders.length === 1 ? '' : 's'} · ${totalPhotosCount.toLocaleString()} photo${totalPhotosCount === 1 ? '' : 's'}${updatedAt ? ` · Synced ${formatShortSyncDate(updatedAt)}` : ''}`
                      : 'Organized by sender from Google Drive'
                    : 'Drive API endpoint not configured'}
                </p>
              </div>
            </div>

            <DrivePhotoSourceControls
              activeSource={activeSource} onSourceChange={handleSourceChange}
              configured={configured} isLoading={isLoading} refresh={refresh}
              onClose={onClose} closeBtnRef={closeBtnRef}
            />
          </div>

          {configured && updatedAt && !error && (stats?.sheetError || !stats) && (
            <p role="status" className="shrink-0 border-b border-[var(--harvest-divider)] bg-[var(--harvest-track)] px-4 py-2 text-xs text-[var(--harvest-ink)]">
              {stats
                ? 'The response spreadsheet could not be read. Photos from Drive folders may be available.'
                : 'The Drive endpoint did not report spreadsheet totals. Photos may be missing.'}
            </p>
          )}

          {/* Body states */}
          {!configured ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-sm font-bold">Google Drive Photos API URL not set</p>
              <p className="max-w-md text-xs text-[var(--harvest-muted)]">
                Deploy <code className="rounded bg-[var(--harvest-track)] px-1.5 py-0.5 font-mono">scripts/google-drive-photos.gs</code> as a Web App and add <code className="rounded bg-[var(--harvest-track)] px-1.5 py-0.5 font-mono">VITE_DRIVE_PHOTOS_API_URL</code> to your <code className="rounded bg-[var(--harvest-track)] px-1.5 py-0.5 font-mono">.env</code> file.
              </p>
            </div>
          ) : error ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <AlertCircle className="h-6 w-6 text-rose-500" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-bold">Unable to load Google Drive photos</p>
                <p className="max-w-md text-xs text-[var(--harvest-muted)]">{error}</p>
              </div>
              <button
                type="button"
                onClick={() => void refresh()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-4 text-xs font-semibold text-white hover:bg-[var(--harvest-primary-hover)]"
              >
                Retry
              </button>
            </div>
          ) : isLoading && allSenders.length === 0 ? (
            <div className="grid flex-1 grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] overflow-hidden">
              <div className="space-y-2 border-b md:border-b-0 md:border-r border-[var(--harvest-divider)] p-3">
                {[1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className="h-12 animate-pulse rounded-lg bg-[var(--harvest-track)]"
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 content-start">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="aspect-[4/3] animate-pulse rounded-lg bg-[var(--harvest-track)]"
                  />
                ))}
              </div>
            </div>
          ) : allSenders.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-sm font-bold">No field photos found</p>
            </div>
          ) : (
            <div key={activeSource} className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[316px_minmax(0,1fr)] overflow-hidden">
              {/* Left pane: Sender browser */}
              <aside className="flex min-h-0 flex-col border-b md:border-b-0 md:border-r border-[var(--harvest-divider)] bg-[var(--harvest-canvas)]/40 max-h-[38dvh] md:max-h-none">
                <div className="shrink-0 space-y-1.5 border-b border-[var(--harvest-divider)] p-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--harvest-muted)]" aria-hidden="true" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search planter, inspector, email..."
                      aria-label="Search planters, inspectors, or emails"
                      className="h-8 w-full rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] pl-8 pr-7 text-xs text-[var(--harvest-ink)] placeholder:text-[var(--harvest-muted)] focus:border-[var(--harvest-teal)] focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-xs text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)]"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div
                    role="tablist"
                    aria-label="Sender filter"
                    className="grid grid-cols-3 gap-0.5 rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-track)] p-0.5 text-[11px] font-semibold"
                  >
                    {[
                      { id: 'all', label: 'All', count: dateScopedSenders.length },
                      { id: 'matched', label: 'Matched', count: dateMatchedCount },
                      { id: 'unmatched', label: 'Unmatched', count: dateUnmatchedCount },
                    ].map((tab) => {
                      const active = filterMode === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setFilterMode(tab.id)}
                          className={
                            'flex min-h-7 items-center justify-center gap-1 rounded-xs px-1 py-0.5 whitespace-nowrap tabular-nums transition-colors ' +
                            (active
                              ? 'bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-2xs'
                              : 'text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]')
                          }
                        >
                          <span>{tab.label}</span>
                          <span className="text-[10px] opacity-80">{tab.count}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Compact utility strip: Sort + Date range */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      aria-label="Sort senders"
                      value={senderSort}
                      onChange={(e) => setSenderSort(e.target.value)}
                      className="h-7 w-full rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2 text-[11px] font-semibold text-[var(--harvest-ink)] focus:border-[var(--harvest-teal)] focus:outline-none"
                    >
                      <option value="latest">Sort: Latest</option>
                      <option value="oldest">Sort: Oldest</option>
                      <option value="most">Sort: Most photos</option>
                      <option value="name">Sort: A–Z</option>
                    </select>

                    <select
                      aria-label="Filter by upload date range"
                      value={customDate || datePreset === 'custom' ? 'custom' : datePreset}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'custom') {
                          setDatePreset('custom');
                          return;
                        }
                        setCustomDate('');
                        setDatePreset(val);
                      }}
                      className="h-7 w-full rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2 text-[11px] font-semibold text-[var(--harvest-ink)] focus:border-[var(--harvest-teal)] focus:outline-none"
                    >
                      <option value="all">All dates</option>
                      <option value="today">Today</option>
                      <option value="7d">Last 7d</option>
                      <option value="30d">Last 30d</option>
                      <option value="custom">{customDate ? `Date: ${customDate}` : 'Pick date...'}</option>
                    </select>
                  </div>

                  {(datePreset === 'custom' || Boolean(customDate)) && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        aria-label="Pick upload date"
                        value={customDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomDate(val);
                          setDatePreset(val ? 'custom' : 'all');
                        }}
                        className="h-7 min-w-0 flex-1 rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2 text-[11px] text-[var(--harvest-ink)] focus:border-[var(--harvest-teal)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setCustomDate('');
                          setDatePreset('all');
                        }}
                        aria-label="Clear date filter"
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2 text-[11px] font-semibold text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)]"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="scroll-clean min-h-0 flex-1 space-y-3 overflow-y-auto p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {filteredSenders.length === 0 ? (
                    <p className="px-3 py-6 text-center text-xs text-[var(--harvest-muted)]">
                      No matching senders.
                    </p>
                  ) : (
                    <>
                      {matchedFiltered.length > 0 && (
                        <div className="space-y-0.5">
                          {filterMode === 'all' && unmatchedFiltered.length > 0 && (
                            <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
                              Matched Planters ({matchedFiltered.length})
                            </p>
                          )}
                          {matchedFiltered.map(renderSenderRow)}
                        </div>
                      )}

                      {unmatchedFiltered.length > 0 && (
                        <div className="space-y-0.5">
                          {(filterMode === 'all' || filterMode === 'unmatched') && (
                            <p className="px-2 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
                              Unmatched Senders ({unmatchedFiltered.length})
                            </p>
                          )}
                          {unmatchedFiltered.map(renderSenderRow)}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </aside>

              {/* Right pane: Selected sender photos */}
              <section className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--harvest-surface)]">
                {selectedSender ? (
                  <>
                    <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-[var(--harvest-divider)] px-4 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <h3 className="truncate text-base font-bold text-[var(--harvest-ink)]">
                            {selectedSender.senderName}
                          </h3>
                          <p className="text-xs tabular-nums text-[var(--harvest-muted)]">
                            {selectedSender.geotaggedPhotos.length} {activeSource === 'rssi' ? 'field' : 'geotagged'} photo{selectedSender.geotaggedPhotos.length === 1 ? '' : 's'}
                            {sourceHasScreenshots && ` · ${selectedSender.googleEarthScreenshots.length} Google Earth screenshot${selectedSender.googleEarthScreenshots.length === 1 ? '' : 's'}`}
                          </p>
                        </div>

                        {selectedSender.inspectors?.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1">
                            <span className="mr-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
                              Inspectors:
                            </span>
                            {(selectedSender.inspectors.length > 1 || selectedInspector) && (
                              <button
                                type="button"
                                aria-pressed={selectedInspector === ''}
                                onClick={() => setSelectedInspector('')}
                                className={
                                  'inline-flex h-6 items-center rounded-sm border px-2 text-[11px] font-semibold transition-colors ' +
                                  (selectedInspector === ''
                                    ? 'border-[var(--harvest-teal)] bg-[var(--harvest-selected)] text-[var(--harvest-ink)]'
                                    : 'border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)]')
                                }
                              >
                                All ({selectedSender.inspectors.length})
                              </button>
                            )}
                            {selectedSender.inspectors.map((ins, i) => {
                              const chipKey = (ins.name || ins.email || '').trim().toLowerCase();
                              const isActive = Boolean(chipKey && selectedInspector === chipKey);
                              const chipLabel = ins.name || ins.email;
                              const chipTooltip =
                                ins.name && ins.email
                                  ? `${ins.name} (${ins.email}) — Click to filter`
                                  : `${chipLabel} — Click to filter`;
                              return (
                                <button
                                  key={`${ins.name || ''}-${ins.email || ''}-${i}`}
                                  type="button"
                                  title={chipTooltip}
                                  aria-pressed={isActive}
                                  onClick={() =>
                                    setSelectedInspector((prev) => (prev === chipKey ? '' : chipKey))
                                  }
                                  className={
                                    'inline-flex h-6 items-center gap-1 rounded-sm border px-2 text-[11px] font-medium transition-colors ' +
                                    (isActive
                                      ? 'border-[var(--harvest-teal)] bg-[var(--harvest-selected)] font-semibold text-[var(--harvest-ink)]'
                                      : 'border-[var(--harvest-divider)] bg-[var(--harvest-track)] text-[var(--harvest-ink)] hover:border-[var(--harvest-teal)]')
                                  }
                                >
                                  <span className="truncate max-w-44">{chipLabel}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {selectedSender.primaryLot && onLocateLot && (
                        <button
                          type="button"
                          onClick={() => {
                            onLocateLot(selectedSender.primaryLot);
                            onClose();
                          }}
                          className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-sm bg-[var(--harvest-primary-solid)] px-3 text-xs font-semibold text-white transition-colors hover:bg-[var(--harvest-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
                        >
                          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Locate on Map</span>
                        </button>
                      )}
                    </div>

                    {/* Category tabs, sort toggle & grid density */}
                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--harvest-divider)] px-4 py-2">
                      <div className="flex items-center gap-1.5">
                        {[
                          {
                            id: 'geotagged',
                            label: `${fieldPhotoLabel}s (${selectedSender.geotaggedPhotos.length})`,
                          },
                          {
                            id: 'screenshot',
                            label: `Google Earth Screenshots (${selectedSender.googleEarthScreenshots.length})`,
                          },
                        ].filter((tab) => tab.id !== 'screenshot' || sourceHasScreenshots).map((tab) => {
                          const active = categoryTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setCategoryTab(tab.id)}
                              className={
                                'min-h-8 rounded-sm border px-2.5 text-xs font-semibold tabular-nums transition-colors ' +
                                (active
                                  ? 'border-[var(--harvest-teal)] bg-[var(--harvest-selected)] text-[var(--harvest-ink)]'
                                  : 'border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]')
                              }
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setPhotoSort((prev) => (prev === 'newest' ? 'oldest' : 'newest'))
                          }
                          aria-label="Toggle photo sort order"
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2.5 text-xs font-semibold text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
                        >
                          <ArrowUpDown className="h-3.5 w-3.5 text-[var(--harvest-muted)]" aria-hidden="true" />
                          <span>{photoSort === 'newest' ? 'Newest' : 'Oldest'}</span>
                        </button>

                        <div
                          role="group"
                          aria-label="Grid density"
                          className="hidden sm:inline-flex divide-x divide-[var(--harvest-divider)] rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-track)] p-0.5 text-[11px] font-semibold"
                        >
                          {[
                            { cols: 3, label: '3-col' },
                            { cols: 4, label: '4-col' },
                          ].map((opt) => (
                            <button
                              key={opt.cols}
                              type="button"
                              aria-pressed={gridCols === opt.cols}
                              onClick={() => setGridCols(opt.cols)}
                              className="min-h-7 rounded-xs px-2 text-[11px] font-semibold text-[var(--harvest-muted)] transition-colors hover:text-[var(--harvest-ink)] aria-pressed:bg-[var(--harvest-surface)] aria-pressed:text-[var(--harvest-ink)] aria-pressed:shadow-2xs"
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="scroll-clean min-h-0 flex-1 overflow-y-auto p-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {activeCategoryPhotos.length === 0 ? (
                        <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
                          <p className="text-xs text-[var(--harvest-muted)]">
                            {selectedInspector
                              ? `No photos found for the selected inspector under ${selectedSender.senderName}.`
                              : `No photos in this category for ${selectedSender.senderName}.`}
                          </p>
                          {selectedInspector && (
                            <button
                              type="button"
                              onClick={() => setSelectedInspector('')}
                              className="rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)]"
                            >
                              Show all inspectors
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-5">
                          {visibleDateGroups.map((group) => (
                            <section key={group.dateKey} className="space-y-2.5">
                              <div className="sticky top-0 z-10 flex items-center gap-2.5 bg-[var(--harvest-surface)]/95 py-1 backdrop-blur-xs">
                                <h4 className="text-xs font-bold tracking-tight text-[var(--harvest-ink)] tabular-nums">
                                  {group.dateLabel}
                                  <span className="ml-1.5 font-semibold text-[var(--harvest-muted)]">
                                    — {group.totalCount} photo{group.totalCount === 1 ? '' : 's'}
                                  </span>
                                </h4>
                                <div className="h-px flex-1 bg-[var(--harvest-divider)]" />
                              </div>

                              <div
                                className={
                                  gridCols === 4
                                    ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3'
                                    : 'grid grid-cols-2 sm:grid-cols-3 gap-3'
                                }
                              >
                                {group.items.map(({ photo, globalIndex }) => (
                                  <PhotoThumbCard
                                    key={photo.id}
                                    photo={photo}
                                    source={activeSource}
                                    categoryLabel={
                                      categoryTab === 'screenshot'
                                        ? 'Google Earth Screenshot'
                                        : fieldPhotoLabel
                                    }
                                    onOpen={() =>
                                      setLightboxState({
                                        photos: activeCategoryPhotos,
                                        index: globalIndex,
                                      })
                                    }
                                  />
                                ))}
                              </div>
                            </section>
                          ))}

                          {remainingPhotosCount > 0 && (
                            <div className="flex justify-center pt-2 pb-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setVisiblePhotoCount((prev) => prev + VISIBLE_PHOTOS_STEP)
                                }
                                className="inline-flex min-h-9 items-center justify-center rounded-sm border border-[var(--harvest-divider)] bg-[var(--harvest-track)] px-4 text-xs font-bold tabular-nums text-[var(--harvest-ink)] transition-colors hover:border-[var(--harvest-teal)] hover:bg-[var(--harvest-selected)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
                              >
                                Load more ({remainingPhotosCount} remaining)
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex flex-1 items-center justify-center p-6 text-xs text-[var(--harvest-muted)]">
                    Select a sender on the left to browse uploaded photos.
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>

      {lightboxState && (
        <PhotoLightbox
          photos={lightboxState.photos}
          index={lightboxState.index}
          source={activeSource}
          fieldPhotoLabel={fieldPhotoLabel}
          senderName={selectedSender?.senderName || ''}
          onClose={() => setLightboxState(null)}
          onNavigate={(nextIndex) =>
            setLightboxState((prev) => (prev ? { ...prev, index: nextIndex } : null))
          }
        />
      )}
    </>
  );
}


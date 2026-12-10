import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import DrivePhotoActions from './DrivePhotoActions.jsx';
import DrivePhotoImage from './DrivePhotoImage.jsx';
import DrivePhotoPreview from './DrivePhotoPreview.jsx';
import DrivePhotoSourceControls from './DrivePhotoSourceControls.jsx';
import {
  X,
  Search,
  MapPin,
  Images,
  AlertCircle,
  ArrowUpDown,
  ChevronDown,
  Maximize2,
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

const VISIBLE_PHOTOS_STEP = 24;

function getPhotoInspectorKeys(photo) {
  const keys = [];
  if (photo?.inspectorName) keys.push(photo.inspectorName.trim().toLowerCase());
  if (photo?.inspectorEmail) keys.push(photo.inspectorEmail.trim().toLowerCase());
  return keys;
}

const PhotoThumbCard = memo(function PhotoThumbCard({ photo, source, categoryLabel, index, onOpenIndex }) {
  const primaryInspector = photo.inspectorName || photo.inspectorEmail || 'Field upload';
  const inspectorTooltip = [photo.inspectorName, photo.inspectorEmail].filter(Boolean).join(' · ') || 'Field upload';
  const timeLabel = formatPhotoTime(photo.uploadedAt);

  return (
    <div className="group relative min-w-0">
      <button
        type="button"
        onClick={() => onOpenIndex(index)}
        aria-label={`Preview ${categoryLabel || 'photo'}: ${photo.name}`}
        className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-left shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-600/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] focus-visible:ring-offset-1"
      >
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--harvest-track)]">
          <DrivePhotoImage
            key={photo.id}
            photo={photo}
            size="thumb"
            alt={`${categoryLabel}: ${photo.name}`}
            loading="lazy"
            skeletonClassName="absolute inset-0 animate-pulse bg-[var(--harvest-track)]"
            imgClassName="h-full w-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.04]"
            fallbackNode={
              <div className="flex flex-col items-center justify-center gap-1 text-[11px] text-[var(--harvest-muted)]">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <span>Preview unavailable</span>
              </div>
            }
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-start bg-gradient-to-t from-slate-950/70 via-slate-950/15 to-transparent p-2.5 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-within:opacity-100"
          >
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-100/20 bg-slate-900/75 px-2.5 py-0.5 text-[11px] font-semibold text-slate-50 shadow-xs">
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
              <span>Preview</span>
            </span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 border-t border-[var(--harvest-divider)]/70 px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span
              title={inspectorTooltip}
              className="truncate text-xs font-semibold text-[var(--harvest-ink)] transition-colors group-hover:text-emerald-700 dark:group-hover:text-emerald-400"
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
            className="truncate text-[11px] text-[var(--harvest-muted)]/85"
          >
            {photo.name}
          </span>
        </div>
      </button>
      <DrivePhotoActions photo={photo} source={source} overlay />
    </div>
  );
});

const DrivePhotosModal = forwardRef(function DrivePhotosModal({
  isOpen: controlledIsOpen,
  onClose: controlledOnClose,
  drivePhotos,
  initialSenderKey: controlledInitialSenderKey = '',
  onLocateLot,
}, ref) {
  const {
    activeSource,
    setActiveSource,
    configured,
    isLoading,
    isRefreshing,
    error,
    updatedAt,
    stats,
    categories,
    allSenders,
    refresh,
    abortPending,
  } = drivePhotos;

  const [internalModal, setInternalModal] = useState({ open: false, senderKey: '' });
  const isControlled = controlledIsOpen !== undefined;
  const isOpen = isControlled ? controlledIsOpen : internalModal.open;
  const initialSenderKey = isControlled ? controlledInitialSenderKey : internalModal.senderKey;

  const onClose = useCallback(() => {
    abortPending?.();
    if (!isControlled) {
      setInternalModal((prev) => (prev.open ? { ...prev, open: false } : prev));
    }
    controlledOnClose?.();
  }, [abortPending, isControlled, controlledOnClose]);

  useImperativeHandle(
    ref,
    () => ({
      open(senderKey = '') {
        setInternalModal({ open: true, senderKey: senderKey || '' });
      },
      close() {
        onClose();
      },
    }),
    [onClose]
  );

  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'matched' | 'unmatched'
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [senderSort, setSenderSort] = useState('latest'); // 'latest' | 'oldest' | 'name' | 'most'
  const [datePreset, setDatePreset] = useState('all'); // 'all' | 'today' | '7d' | '30d' | 'custom'
  const [customDate, setCustomDate] = useState('');
  const [photoSort, setPhotoSort] = useState('newest'); // 'newest' | 'oldest'
  const [selectedSenderKey, setSelectedSenderKey] = useState('');
  const [categorySelection, setCategorySelection] = useState(null);
  const [lightboxState, setLightboxState] = useState(null); // { photos, index }
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const closeBtnRef = useRef(null);

  useEffect(() => {
    if (!searchQuery) {
      setDebouncedSearchQuery('');
      return undefined;
    }
    const timer = window.setTimeout(() => setDebouncedSearchQuery(searchQuery), 180);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  function handleSourceChange(source) {
    if (source === activeSource) return;
    setSelectedSenderKey('');
    setCategorySelection(null);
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
    setCategorySelection(null);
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
      let totalPhotos = 0;
      let latestUploadedMs = 0;
      let latestUploadedAt = null;
      const photosByCategory = Object.fromEntries(
        Object.entries(s.photosByCategory).map(([key, photos]) => [key, photos.filter((photo) => {
          if (!matchesPhotoDate(photo)) return false;
          totalPhotos += 1;
          if (photo.uploadedMs > latestUploadedMs) {
            latestUploadedMs = photo.uploadedMs;
            latestUploadedAt = photo.uploadedAt;
          }
          return true;
        })])
      );
      if (totalPhotos === 0) continue;

      result.push({
        ...s,
        photosByCategory,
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
    if (!isOpen) return [];
    const base =
      filterMode === 'matched'
        ? dateScopedSenders.filter((s) => s.isMatched)
        : filterMode === 'unmatched'
        ? dateScopedSenders.filter((s) => !s.isMatched)
        : dateScopedSenders;

    const rawQuery = String(debouncedSearchQuery || '').trim().toLowerCase();
    const normQuery = normalizeSenderName(debouncedSearchQuery);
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
  }, [isOpen, filterMode, dateScopedSenders, debouncedSearchQuery, senderSort]);

  const selectedSender = useMemo(() => {
    if (!filteredSenders.length) {
      return dateScopedSenders.find((s) => s.normalizedName === selectedSenderKey) || null;
    }
    return (
      filteredSenders.find((s) => s.normalizedName === selectedSenderKey) ||
      filteredSenders[0]
    );
  }, [filteredSenders, dateScopedSenders, selectedSenderKey]);

  const senderKey = selectedSender?.normalizedName;
  const defaultCategory = categories.find(({ key }) => selectedSender?.photosByCategory[key]?.length)
    || categories[0];
  const activeCategory = categorySelection?.senderKey === senderKey && categorySelection?.source === activeSource
    ? categories.find(({ key }) => key === categorySelection.key) || defaultCategory
    : defaultCategory;
  const categoryTab = activeCategory?.key;

  const [selectedInspector, setSelectedInspector] = useState('');
  const [gridCols, setGridCols] = useState(3);
  const [visiblePhotoCount, setVisiblePhotoCount] = useState(VISIBLE_PHOTOS_STEP);
  const photoScrollRef = useRef(null);
  const loadMoreSentinelRef = useRef(null);

  useEffect(() => {
    setSelectedInspector('');
  }, [senderKey, activeSource]);

  useEffect(() => {
    setCategorySelection(null);
  }, [senderKey, activeSource, datePreset, customDate]);

  useEffect(() => {
    setVisiblePhotoCount(VISIBLE_PHOTOS_STEP);
    if (photoScrollRef.current) {
      photoScrollRef.current.scrollTop = 0;
    }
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
    const rawList = selectedSender.photosByCategory[categoryTab] || [];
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

  const { matchedFiltered, unmatchedFiltered } = useMemo(() => {
    const matched = [];
    const unmatched = [];
    for (const sender of filteredSenders) {
      if (sender.isMatched) matched.push(sender);
      else unmatched.push(sender);
    }
    return { matchedFiltered: matched, unmatchedFiltered: unmatched };
  }, [filteredSenders]);

  const remainingPhotosCount = Math.max(0, activeCategoryPhotos.length - visiblePhotos.length);

  const handleOpenLightbox = useCallback(
    (index) => {
      setLightboxState({ photos: activeCategoryPhotos, index });
    },
    [activeCategoryPhotos]
  );

  useEffect(() => {
    if (!isOpen || remainingPhotosCount <= 0) return undefined;
    const sentinel = loadMoreSentinelRef.current;
    const root = photoScrollRef.current;
    if (!sentinel || typeof IntersectionObserver !== 'function') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisiblePhotoCount((prev) => prev + VISIBLE_PHOTOS_STEP);
        }
      },
      { root, rootMargin: '200px 0px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [isOpen, remainingPhotosCount, visiblePhotos.length]);

  if (!isOpen) return null;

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
        aria-current={isSelected ? 'true' : undefined}
        onClick={() => {
          setSelectedSenderKey(sender.normalizedName);
          setMobileListOpen(false);
        }}
        className={
          'relative flex min-h-[48px] w-full flex-col gap-1 rounded-xl px-3.5 py-2.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] focus-visible:ring-inset ' +
          (isSelected
            ? 'bg-[var(--harvest-selected)] text-[var(--harvest-ink)] ring-1 ring-emerald-600/25 shadow-xs'
            : 'text-[var(--harvest-ink)] hover:bg-[var(--harvest-row-hover)]/65')
        }
      >
        <span
          aria-hidden="true"
          className={
            'absolute left-1 top-2 bottom-2 w-1 rounded-full transition-opacity duration-150 ' +
            (isSelected ? 'bg-[var(--harvest-primary-solid)] opacity-100' : 'opacity-0')
          }
        />
        <div className="flex w-full items-center justify-between gap-2 pl-1">
          <span
            className={
              'truncate text-xs tracking-tight ' +
              (isSelected ? 'font-bold text-[var(--harvest-ink)]' : 'font-semibold text-[var(--harvest-ink)]')
            }
            title={sender.senderName}
          >
            {sender.senderName}
          </span>
          <span
            className={
              'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ' +
              (isSelected
                ? 'bg-[var(--harvest-primary-solid)] text-[var(--harvest-on-primary)] shadow-xs'
                : 'border border-[var(--harvest-divider)] bg-[var(--harvest-track)] text-[var(--harvest-ink)]')
            }
          >
            {sender.totalPhotos}
          </span>
        </div>
        <div className="flex w-full items-center justify-between gap-2 pl-1 text-[11px] text-[var(--harvest-muted)]">
          <span className="truncate">
            {sender.isMatched
              ? `${sender.matchedLots.length} lot${sender.matchedLots.length === 1 ? '' : 's'}`
              : 'Unmatched'}
            {inspectorText ? ` · ${inspectorText}` : ''}
          </span>
          {latestLabel && (
            <span className="shrink-0 text-[10px] font-medium tabular-nums text-[var(--harvest-muted)]/80">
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
        className="fixed inset-0 z-[1400] flex items-center justify-center bg-slate-950/70 dark:bg-slate-950/80 pt-[max(0.5rem,env(safe-area-inset-top,0px))] pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] pl-[max(0.5rem,env(safe-area-inset-left,0px))] pr-[max(0.5rem,env(safe-area-inset-right,0px))] lg:p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex h-[92dvh] sm:h-[90dvh] w-full max-w-6xl flex-col overflow-hidden rounded-xl sm:rounded-2xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-2xl"
        >
          {/* Single-row unified top bar */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-3 py-2 tablet:gap-3 tablet:px-6 tablet:py-4">
            <div className="flex min-w-0 items-center gap-2.5 tablet:gap-3">
              <div className="hidden tablet:grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-emerald-600/20 bg-[var(--harvest-green-tint)] text-emerald-700 dark:text-emerald-400 shadow-xs">
                <Images className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2
                  id="drive-photos-modal-title"
                  className="truncate text-sm tablet:text-base font-extrabold tracking-tight text-[var(--harvest-ink)]"
                >
                  Drive Field Photos
                </h2>
                <div
                  title={syncTechnicalTooltip}
                  className="mt-0.5 tablet:mt-1 flex flex-wrap items-center gap-2 text-xs tabular-nums text-[var(--harvest-muted)]"
                >
                  {configured ? (
                    allSenders.length > 0 || updatedAt ? (
                      <>
                        <span>
                          {allSenders.length.toLocaleString()} planter{allSenders.length === 1 ? '' : 's'}
                          {' · '}
                          {totalPhotosCount.toLocaleString()} photo{totalPhotosCount === 1 ? '' : 's'}
                        </span>
                        {updatedAt && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/20 bg-[var(--harvest-green-tint)] px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                            <span
                              aria-hidden="true"
                              className={
                                'h-1.5 w-1.5 rounded-full ' +
                                (isRefreshing
                                  ? 'animate-pulse bg-amber-500'
                                  : 'bg-emerald-600 dark:bg-emerald-400')
                              }
                            />
                            <span>{isRefreshing ? 'Syncing…' : `Synced ${formatShortSyncDate(updatedAt)}`}</span>
                          </span>
                        )}
                      </>
                    ) : (
                      <span>Organized by sender from Google Drive</span>
                    )
                  ) : (
                    <span>Drive API endpoint not configured</span>
                  )}
                </div>
              </div>
            </div>

            <DrivePhotoSourceControls
              activeSource={activeSource} onSourceChange={handleSourceChange}
              configured={configured} isLoading={isLoading} isRefreshing={isRefreshing} refresh={refresh}
              onClose={onClose} closeBtnRef={closeBtnRef}
            />
          </div>

          {configured && isRefreshing && (
            <p role="status" className="shrink-0 border-b border-emerald-600/20 bg-[var(--harvest-green-tint)] px-4 sm:px-6 py-2 text-xs font-medium text-emerald-900 dark:text-emerald-200">
              Refreshing photos from Google Drive… rebuilding the snapshot can take up to a minute.
            </p>
          )}

          {configured && updatedAt && !error && (stats?.sheetError || !stats) && (
            <p role="status" className="shrink-0 border-b border-[var(--harvest-divider)] bg-[var(--harvest-track)] px-4 sm:px-6 py-2 text-xs text-[var(--harvest-ink)]">
              {stats
                ? 'The response spreadsheet could not be read. Photos from Drive folders may be available.'
                : 'The Drive endpoint did not report spreadsheet totals. Photos may be missing.'}
            </p>
          )}

          {/* Body states */}
          {!configured ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--harvest-track)] text-[var(--harvest-muted)]">
                <Images className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-bold text-[var(--harvest-ink)]">Google Drive Photos API URL not set</p>
              <p className="max-w-md text-xs text-[var(--harvest-muted)]">
                Deploy <code className="rounded-md bg-[var(--harvest-track)] px-1.5 py-0.5 font-mono">scripts/google-drive-photos.gs</code> as a Web App and add <code className="rounded-md bg-[var(--harvest-track)] px-1.5 py-0.5 font-mono">VITE_DRIVE_PHOTOS_API_URL</code> to your <code className="rounded-md bg-[var(--harvest-track)] px-1.5 py-0.5 font-mono">.env</code> file.
              </p>
            </div>
          ) : error ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
                <AlertCircle className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-[var(--harvest-ink)]">Unable to load Google Drive photos</p>
                <p className="max-w-md text-xs text-[var(--harvest-muted)]">{error}</p>
              </div>
              <button
                type="button"
                onClick={() => void refresh()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[var(--harvest-primary-solid)] px-4 text-xs font-semibold text-[var(--harvest-on-primary)] shadow-sm transition-colors hover:bg-[var(--harvest-primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] focus-visible:ring-offset-2"
              >
                Retry
              </button>
            </div>
          ) : isLoading && allSenders.length === 0 ? (
            <div className="grid flex-1 grid-cols-1 md:grid-cols-[320px_minmax(0,1fr)] overflow-hidden">
              <div className="space-y-2.5 border-b md:border-b-0 md:border-r border-[var(--harvest-divider)] p-3">
                <div className="h-9 animate-pulse rounded-xl bg-[var(--harvest-track)]" />
                <div className="h-9 animate-pulse rounded-xl bg-[var(--harvest-track)]" />
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div
                    key={i}
                    className="h-14 animate-pulse rounded-xl bg-[var(--harvest-track)]"
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 bg-[var(--harvest-canvas)]/70 p-5 content-start">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="overflow-hidden rounded-xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)]">
                    <div className="aspect-[4/3] animate-pulse bg-[var(--harvest-track)]" />
                    <div className="space-y-1.5 p-3">
                      <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--harvest-track)]" />
                      <div className="h-2.5 w-1/2 animate-pulse rounded bg-[var(--harvest-track)]" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : allSenders.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2.5 p-6 text-center">
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[var(--harvest-track)] text-[var(--harvest-muted)]">
                <Images className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-bold text-[var(--harvest-ink)]">No field photos found</p>
              <p className="max-w-sm text-xs text-[var(--harvest-muted)]">
                No uploaded photos are available for this source yet.
              </p>
            </div>
          ) : (
            <div key={activeSource} className="flex min-h-0 flex-1 flex-col tablet:flex-row overflow-hidden">
              {/* Mobile collapsible planter selector bar */}
              <div className="shrink-0 border-b border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-3 py-1.5 tablet:hidden">
                <button
                  type="button"
                  aria-expanded={mobileListOpen}
                  onClick={() => setMobileListOpen((prev) => !prev)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-[var(--harvest-divider)] bg-[var(--harvest-track)]/75 px-3 py-2 text-left transition-colors hover:bg-[var(--harvest-row-hover)]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                >
                  <div className="min-w-0 flex-1">
                    <span className="block text-xs font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
                      Planter ({filteredSenders.length})
                    </span>
                    <span className="block truncate text-xs font-bold text-[var(--harvest-ink)]">
                      {selectedSender ? selectedSender.senderName : 'Select a planter'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {selectedSender && (
                      <span className="rounded-full bg-[var(--harvest-primary-solid)] px-2 py-0.5 text-xs font-bold tabular-nums text-[var(--harvest-on-primary)]">
                        {selectedSender.totalPhotos}
                      </span>
                    )}
                    <ChevronDown
                      className={
                        'h-4 w-4 text-[var(--harvest-muted)] transition-transform duration-200 ' +
                        (mobileListOpen ? 'rotate-180' : '')
                      }
                      aria-hidden="true"
                    />
                  </div>
                </button>
              </div>

              {/* Left pane: Sender browser */}
              <aside
                className={
                  'min-h-0 w-full tablet:w-[320px] tablet:shrink-0 flex-col border-b tablet:border-b-0 tablet:border-r border-[var(--harvest-divider)] bg-[var(--harvest-surface)] max-h-[50dvh] tablet:max-h-none ' +
                  (mobileListOpen ? 'flex' : 'hidden tablet:flex')
                }
              >
                <div className="shrink-0 space-y-2.5 border-b border-[var(--harvest-divider)] bg-[var(--harvest-surface)] p-3">
                  <div className="relative flex items-center rounded-xl border border-transparent bg-[var(--harvest-track)]/80 transition-colors hover:border-[var(--harvest-divider)] focus-within:border-[var(--harvest-primary-solid)] focus-within:bg-[var(--harvest-surface)] focus-within:ring-2 focus-within:ring-[var(--harvest-focus)]/25">
                    <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--harvest-muted)]" aria-hidden="true" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search planter, inspector, email..."
                      aria-label="Search planters, inspectors, or emails"
                      className="min-h-[38px] w-full bg-transparent pl-9 pr-9 text-xs text-[var(--harvest-ink)] placeholder:text-[var(--harvest-muted)]/75 focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-1 inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--harvest-muted)] transition-colors hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div
                    role="tablist"
                    aria-label="Sender filter"
                    className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--harvest-divider)]/70 bg-[var(--harvest-track)] p-1 text-[11px]"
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
                            'flex min-h-[34px] items-center justify-center gap-1 rounded-lg px-1.5 py-1 whitespace-nowrap tabular-nums transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] ' +
                            (active
                              ? 'bg-[var(--harvest-primary-solid)] text-[var(--harvest-on-primary)] font-semibold shadow-sm'
                              : 'font-medium text-[var(--harvest-muted)] hover:bg-[var(--harvest-row-hover)]/70 hover:text-[var(--harvest-ink)]')
                          }
                        >
                          <span>{tab.label}</span>
                          <span
                            className={
                              'text-[10px] tabular-nums ' +
                              (active ? 'text-[var(--harvest-on-primary-muted)]' : 'opacity-75')
                            }
                          >
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Compact utility strip: Sort + Date range */}
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="Sort senders"
                      value={senderSort}
                      onChange={(e) => setSenderSort(e.target.value)}
                      className="min-h-[36px] w-full rounded-xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2.5 text-xs font-medium text-[var(--harvest-ink)] transition-colors hover:border-emerald-600/40 focus:border-[var(--harvest-primary-solid)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]/30"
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
                      className="min-h-[36px] w-full rounded-xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2.5 text-xs font-medium text-[var(--harvest-ink)] transition-colors hover:border-emerald-600/40 focus:border-[var(--harvest-primary-solid)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]/30"
                    >
                      <option value="all">All dates</option>
                      <option value="today">Today</option>
                      <option value="7d">Last 7d</option>
                      <option value="30d">Last 30d</option>
                      <option value="custom">{customDate ? `Date: ${customDate}` : 'Pick date...'}</option>
                    </select>
                  </div>

                  {(datePreset === 'custom' || Boolean(customDate)) && (
                    <div className="flex items-center gap-2">
                      <input
                        type="date"
                        aria-label="Pick upload date"
                        value={customDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomDate(val);
                          setDatePreset(val ? 'custom' : 'all');
                        }}
                        className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-2.5 text-xs text-[var(--harvest-ink)] focus:border-[var(--harvest-primary-solid)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]/30"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setCustomDate('');
                          setDatePreset('all');
                        }}
                        aria-label="Clear date filter"
                        className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-3 text-xs font-semibold text-[var(--harvest-muted)] transition-colors hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="scroll-clean min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin]">
                  {filteredSenders.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2.5 px-3 py-8 text-center">
                      <p className="text-xs font-medium text-[var(--harvest-muted)]">
                        No matching planters found.
                      </p>
                      {(searchQuery || hasActiveDateFilter || filterMode !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setDatePreset('all');
                            setCustomDate('');
                            setFilterMode('all');
                          }}
                          className="inline-flex min-h-[34px] items-center rounded-full border border-[var(--harvest-divider)] bg-[var(--harvest-track)] px-3 text-[11px] font-semibold text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-row-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                        >
                          Reset filters
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {matchedFiltered.length > 0 && (
                        <div className="space-y-1">
                          {filterMode === 'all' && unmatchedFiltered.length > 0 && (
                            <p className="sticky top-0 z-10 bg-[var(--harvest-surface)] px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
                              Matched Planters ({matchedFiltered.length})
                            </p>
                          )}
                          {matchedFiltered.map(renderSenderRow)}
                        </div>
                      )}

                      {unmatchedFiltered.length > 0 && (
                        <div className="space-y-1">
                          {(filterMode === 'all' || filterMode === 'unmatched') && (
                            <p className="sticky top-0 z-10 bg-[var(--harvest-surface)] px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
                              Unmatched Planters ({unmatchedFiltered.length})
                            </p>
                          )}
                          {unmatchedFiltered.map(renderSenderRow)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </aside>

              {/* Right pane: Selected sender photos */}
              <section className="scroll-clean flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto tablet:overflow-hidden bg-[var(--harvest-surface)]">
                {selectedSender ? (
                  <>
                    {/* Scrolls with photos on phone; pinned above grid on tablet/desktop */}
                    <div className="shrink-0 border-b border-[var(--harvest-divider)] bg-[var(--harvest-surface)]">
                      <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-[var(--harvest-divider)]/70 px-3 py-2.5 tablet:gap-3 tablet:px-6 tablet:py-4">
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate text-base sm:text-lg font-extrabold tracking-tight text-[var(--harvest-ink)]">
                            {selectedSender.senderName}
                          </h3>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center rounded-full bg-[var(--harvest-track)] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[var(--harvest-ink)]">
                              {selectedSender.totalPhotos} photo{selectedSender.totalPhotos === 1 ? '' : 's'}
                            </span>
                            <span className="inline-flex items-center rounded-full bg-[var(--harvest-track)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-[var(--harvest-muted)]">
                              {categories.length} categories
                            </span>
                            {selectedSender.isMatched && selectedSender.matchedLots?.length > 0 && (
                              <span className="inline-flex items-center rounded-full border border-emerald-600/20 bg-[var(--harvest-green-tint)] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-emerald-800 dark:text-emerald-300">
                                {selectedSender.matchedLots.length} matched lot{selectedSender.matchedLots.length === 1 ? '' : 's'}
                              </span>
                            )}
                          </div>

                          {selectedSender.inspectors?.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                              <span className="mr-0.5 text-xs font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
                                Inspectors
                              </span>
                              {(selectedSender.inspectors.length > 1 || selectedInspector) && (
                                <button
                                  type="button"
                                  aria-pressed={selectedInspector === ''}
                                  onClick={() => setSelectedInspector('')}
                                  className={
                                    'inline-flex min-h-[44px] lg:min-h-[28px] items-center rounded-full border px-3 lg:px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] ' +
                                    (selectedInspector === ''
                                      ? 'border-transparent bg-[var(--harvest-primary-solid)] font-semibold text-[var(--harvest-on-primary)] shadow-xs'
                                      : 'border-[var(--harvest-divider)] bg-[var(--harvest-track)] font-medium text-[var(--harvest-muted)] hover:border-emerald-600/50 hover:text-[var(--harvest-ink)]')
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
                                      'inline-flex min-h-[44px] lg:min-h-[28px] items-center gap-1 rounded-full border px-3 lg:px-2.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] ' +
                                      (isActive
                                        ? 'border-transparent bg-[var(--harvest-primary-solid)] font-semibold text-[var(--harvest-on-primary)] shadow-xs'
                                        : 'border-[var(--harvest-divider)] bg-[var(--harvest-track)]/75 font-medium text-[var(--harvest-ink)] hover:border-emerald-600/50 hover:bg-[var(--harvest-row-hover)]/70')
                                    }
                                  >
                                    <span className="max-w-44 truncate">{chipLabel}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {selectedSender.primaryLot && onLocateLot ? (
                          <button
                            type="button"
                            onClick={() => {
                              onLocateLot(selectedSender.primaryLot);
                              onClose();
                            }}
                            className="inline-flex min-h-[44px] lg:min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[var(--harvest-primary-solid)] px-4 text-xs font-semibold text-[var(--harvest-on-primary)] shadow-sm transition-colors hover:bg-[var(--harvest-primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] focus-visible:ring-offset-2"
                          >
                            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Locate on Map</span>
                          </button>
                        ) : (
                          <span className="inline-flex min-h-[32px] shrink-0 items-center rounded-full border border-[var(--harvest-divider)] bg-[var(--harvest-track)] px-3 text-xs font-medium text-[var(--harvest-muted)]">
                            Unmatched lot
                          </span>
                        )}
                      </div>

                      {/* Category tabs, sort toggle & grid density */}
                      <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 sm:px-6">
                        <div role="group" aria-label="Photo categories" className="flex min-w-0 flex-wrap items-center gap-1.5">
                          {categories.map(({ key, label }) => {
                            const active = categoryTab === key;
                            const count = selectedSender.photosByCategory[key]?.length || 0;
                            return (
                              <button
                                key={key}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setCategorySelection({ key, senderKey, source: activeSource })}
                                className={
                                  'inline-flex min-h-[44px] lg:min-h-[36px] max-w-full items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold tabular-nums transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] focus-visible:ring-offset-1 ' +
                                  (active
                                    ? 'bg-[var(--harvest-primary-solid)] text-[var(--harvest-on-primary)] shadow-sm'
                                    : 'border border-[var(--harvest-divider)]/80 bg-[var(--harvest-track)]/75 text-[var(--harvest-muted)] hover:bg-[var(--harvest-row-hover)] hover:text-[var(--harvest-ink)]')
                                }
                              >
                                <span className="truncate">{label}</span>
                                <span
                                  className={
                                    'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ' +
                                    (active
                                      ? 'bg-emerald-950/25 text-[var(--harvest-on-primary)]'
                                      : 'bg-[var(--harvest-surface)]/80 text-[var(--harvest-muted)]')
                                  }
                                >
                                  {count}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-1.5 rounded-xl border border-[var(--harvest-divider)]/70 bg-[var(--harvest-track)] p-1">
                          <button
                            type="button"
                            onClick={() =>
                              setPhotoSort((prev) => (prev === 'newest' ? 'oldest' : 'newest'))
                            }
                            aria-label="Toggle photo sort order"
                            className="inline-flex min-h-[44px] lg:min-h-[32px] items-center gap-1.5 rounded-lg bg-[var(--harvest-surface)] px-3 lg:px-2.5 text-xs font-semibold text-[var(--harvest-ink)] shadow-xs transition-colors hover:bg-[var(--harvest-row-hover)]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                          >
                            <ArrowUpDown className="h-3.5 w-3.5 text-[var(--harvest-muted)]" aria-hidden="true" />
                            <span>{photoSort === 'newest' ? 'Newest' : 'Oldest'}</span>
                          </button>

                          <div
                            role="group"
                            aria-label="Grid density"
                            className="hidden sm:inline-flex items-center gap-0.5 pl-0.5 text-[11px]"
                          >
                            {[
                              { cols: 3, label: '3-col' },
                              { cols: 4, label: '4-col' },
                            ].map((opt) => {
                              const active = gridCols === opt.cols;
                              return (
                                <button
                                  key={opt.cols}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setGridCols(opt.cols)}
                                  className={
                                    'min-h-[32px] rounded-lg px-2.5 text-[11px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] ' +
                                    (active
                                      ? 'bg-[var(--harvest-primary-solid)] text-[var(--harvest-on-primary)] font-semibold shadow-xs'
                                      : 'font-medium text-[var(--harvest-muted)] hover:bg-[var(--harvest-row-hover)]/70 hover:text-[var(--harvest-ink)]')
                                  }
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Dedicated scrollable photo grid canvas */}
                    <div
                      ref={photoScrollRef}
                      className="scroll-clean flex-1 bg-[var(--harvest-canvas)]/70 p-3 tablet:min-h-0 tablet:overflow-y-auto tablet:p-5 [scrollbar-width:thin]"
                    >
                      {activeCategoryPhotos.length === 0 ? (
                        <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                          <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[var(--harvest-track)] text-[var(--harvest-muted)]">
                            <Images className="h-5 w-5" aria-hidden="true" />
                          </div>
                          <p className="max-w-sm text-xs font-medium text-[var(--harvest-muted)]">
                            {selectedInspector
                              ? `No photos found for the selected inspector under ${selectedSender.senderName}.`
                              : `No photos in this category for ${selectedSender.senderName}.`}
                          </p>
                          {selectedInspector && (
                            <button
                              type="button"
                              onClick={() => setSelectedInspector('')}
                              className="inline-flex min-h-[36px] items-center rounded-full border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-4 text-xs font-semibold text-[var(--harvest-ink)] shadow-xs transition-colors hover:bg-[var(--harvest-row-hover)]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)]"
                            >
                              Show all inspectors
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-6">
                          {visibleDateGroups.map((group) => (
                            <div key={group.dateKey}>
                              <div className="sticky top-0 z-10 -mx-4 mb-3 flex items-center gap-2.5 border-b border-[var(--harvest-divider)]/60 bg-[var(--harvest-canvas)] px-4 py-2 sm:-mx-5 sm:px-5">
                                <h4 className="text-xs font-bold tracking-tight text-[var(--harvest-ink)] tabular-nums">
                                  {group.dateLabel}
                                </h4>
                                <span className="rounded-full bg-[var(--harvest-track)] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--harvest-muted)]">
                                  {group.totalCount} photo{group.totalCount === 1 ? '' : 's'}
                                </span>
                                <div className="h-px flex-1 bg-[var(--harvest-divider)]/60" />
                              </div>

                              <div
                                className={
                                  gridCols === 4
                                    ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4'
                                    : 'grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4'
                                }
                              >
                                {group.items.map(({ photo, globalIndex }) => (
                                  <PhotoThumbCard
                                    key={photo.id}
                                    photo={photo}
                                    source={activeSource}
                                    categoryLabel={activeCategory?.label}
                                    index={globalIndex}
                                    onOpenIndex={handleOpenLightbox}
                                  />
                                ))}
                              </div>
                            </div>
                          ))}

                          {remainingPhotosCount > 0 && (
                            <div ref={loadMoreSentinelRef} className="flex justify-center pt-2 pb-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setVisiblePhotoCount((prev) => prev + VISIBLE_PHOTOS_STEP)
                                }
                                className="inline-flex min-h-[40px] items-center justify-center rounded-full border border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-5 text-xs font-bold tabular-nums text-[var(--harvest-ink)] shadow-xs transition-colors hover:border-emerald-600/50 hover:bg-[var(--harvest-row-hover)]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--harvest-focus)] focus-visible:ring-offset-1"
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
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-[var(--harvest-muted)]">
                    <Images className="h-5 w-5 opacity-60" aria-hidden="true" />
                    <span>Select a planter on the left to browse uploaded photos.</span>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>

      {lightboxState && (
        <DrivePhotoPreview
          photo={lightboxState.photos[lightboxState.index]}
          index={lightboxState.index}
          count={lightboxState.photos.length}
          source={activeSource}
          categoryLabel={activeCategory?.label}
          planter={selectedSender?.senderName}
          onClose={() => setLightboxState(null)}
          onNavigate={(nextIndex) =>
            setLightboxState((prev) => (prev ? { ...prev, index: nextIndex } : null))
          }
        />
      )}
    </>
  );
});

export default DrivePhotosModal;


import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Images,
  LocateFixed,
  MapPin,
  MoreHorizontal,
  Pencil,
  Spline,
  Sprout,
  Trash2,
  X,
} from 'lucide-react';
import {
  PLANTING_TO_HARVEST_MONTHS,
  getFieldLegendBand,
} from '../utils/plantingCalculations.js';

function formatShortDate(iso) {
  if (!iso) return '—';
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return iso;
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return dt.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function PlantingFieldInfoCard({
  field,
  isPhone = false,
  isReadOnly = false,
  isHidden = false,
  legendMode = 'age',
  fieldPhotos = null,
  onClose,
  onZoomToField,
  onToggleHide,
  onEdit,
  onReshape,
  onDelete,
  onOpenPhotos,
  onOpenReport,
  overlayEvents,
}) {
  const [copiedCoords, setCopiedCoords] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [field?.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  if (!field) return null;

  const isMerged = Array.isArray(field.multiCoordinates) && field.multiCoordinates.length > 1;
  const band = getFieldLegendBand(field, legendMode);
  const displayName = field.planterName || 'Unnamed planter';
  const isLegacyKmlHacienda =
    Boolean(field.hacienda) &&
    (/^\d{1,2}\s*[-–]\s*/.test(field.hacienda.trim()) ||
      /\(\s*\d+\s+plots?\b/i.test(field.hacienda) ||
      /\bdays?\s+old\b/i.test(field.hacienda));
  const geoLocationLine = [field.barangay, field.city].filter(Boolean).join(', ');
  const locationLine = geoLocationLine || (!isLegacyKmlHacienda ? field.hacienda : '') || '';
  const importGroupLabel = isLegacyKmlHacienda ? field.hacienda : '';
  const hasCoords = Number.isFinite(field.latitude) && Number.isFinite(field.longitude);
  const coordText = hasCoords
    ? `${field.latitude.toFixed(5)}, ${field.longitude.toFixed(5)}`
    : '';

  const ageMonths = field.ageMonths;
  const growthPct =
    ageMonths == null
      ? 0
      : Math.max(0, Math.min(100, Math.round((ageMonths / PLANTING_TO_HARVEST_MONTHS) * 100)));

  const handleCopyCoords = async () => {
    if (!coordText) return;
    try {
      await navigator.clipboard?.writeText(coordText);
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section
      {...overlayEvents}
      role="dialog"
      aria-label={`Planting field details for ${displayName}`}
      className={
        isPhone
          ? 'cane-map-mobile-lot flex w-full min-h-0 flex-col overflow-hidden rounded-t-2xl border-t border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-[var(--cane-map-shadow)]'
          : 'pointer-events-auto absolute top-3 right-3 z-[450] w-[288px] sm:w-[300px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100%-8.5rem)] flex flex-col rounded-2xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-2xl overflow-hidden select-none'
      }
    >
      {/* Header */}
      <header
        className={
          'flex items-start justify-between gap-1.5 px-3 py-2.5 bg-[var(--harvest-canvas)]/70 shrink-0 ' +
          (isCollapsed ? '' : 'border-b border-[var(--cr-border)]')
        }
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 flex-wrap">
            <span className="inline-flex items-center gap-1 rounded-full border border-teal-300/70 dark:border-teal-700/70 bg-teal-50 dark:bg-teal-950/60 px-1.5 py-0.5 text-[10px] font-bold text-teal-800 dark:text-teal-200">
              <Sprout className="h-2.5 w-2.5" aria-hidden="true" />
              {field.variety || 'Planting Field'}
            </span>
            {band && (
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${band.badgeClass}`}
              >
                <span aria-hidden="true" className={`size-1.5 rounded-full ${band.dotClass}`} />
                {ageMonths != null ? `${ageMonths} mo` : band.shortLabel}
              </span>
            )}
            {isMerged && (
              <span className="rounded-full border border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 dark:text-violet-200">
                {field.multiCoordinates.length} parts
              </span>
            )}
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <h3 className="truncate text-xs sm:text-sm font-extrabold tracking-tight text-[var(--harvest-ink)]">
              {displayName}
            </h3>
            {isCollapsed && (
              <span className="shrink-0 text-[11px] font-bold tabular-nums text-[var(--harvest-muted)]">
                {Number(field.areaHa || 0).toFixed(2)} ha
              </span>
            )}
          </div>
          {!isCollapsed && locationLine && (
            <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-[var(--harvest-muted)]">
              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{locationLine}</span>
            </p>
          )}
          {!isCollapsed && importGroupLabel && (
            <p
              title={`Imported from KML folder: ${importGroupLabel}`}
              className="mt-0.5 truncate text-[10px] text-[var(--harvest-muted)]/85"
            >
              Import group: {importGroupLabel}
            </p>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {onZoomToField && (
            <button
              type="button"
              onClick={onZoomToField}
              title="Zoom to field"
              aria-label="Zoom to field"
              className="grid size-7 place-items-center rounded-lg text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
            >
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            title={isCollapsed ? 'Expand field details' : 'Collapse field details'}
            aria-label={isCollapsed ? 'Expand field details' : 'Collapse field details'}
            aria-expanded={!isCollapsed}
            className="grid size-7 place-items-center rounded-lg text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
          >
            {isCollapsed ? (
              isPhone ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )
            ) : isPhone ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          {onToggleHide && (
            <button
              type="button"
              onClick={onToggleHide}
              title={isHidden ? 'Show this plotted area on map' : 'Hide this plotted area on map'}
              aria-label={isHidden ? 'Show this plotted area on map' : 'Hide this plotted area on map'}
              className="grid size-7 place-items-center rounded-lg text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
            >
              {isHidden ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          )}
          {!isReadOnly && onDelete && (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                title="More field actions"
                aria-label="More field actions"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="grid size-7 place-items-center rounded-lg text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
              >
                <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-8 z-20 min-w-[156px] rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] p-1 shadow-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onDelete(field);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Delete field…</span>
                  </button>
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close field details"
            title="Close"
            className="grid size-7 place-items-center rounded-lg text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Body */}
      {!isCollapsed && (
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 space-y-2.5 text-xs">
        {/* Key metrics */}
        <dl className="grid grid-cols-2 gap-1.5">
          <div className="rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-canvas)]/60 p-2">
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
              Hectarage
            </dt>
            <dd className="mt-0.5 text-sm font-extrabold tabular-nums text-[var(--harvest-ink)]">
              {Number(field.areaHa || 0).toFixed(2)}{' '}
              <span className="text-[10px] font-semibold text-[var(--harvest-muted)]">ha</span>
            </dd>
          </div>
          <div className="rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-canvas)]/60 p-2">
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
              Crop Age
            </dt>
            <dd className="mt-0.5 text-sm font-extrabold tabular-nums text-[var(--harvest-ink)]">
              {ageMonths != null ? `${ageMonths} mo` : '—'}
            </dd>
          </div>
          <div className="rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-canvas)]/60 p-2.5">
            <dt className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
              <Calendar className="h-3 w-3" aria-hidden="true" />
              Planted
            </dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-[var(--harvest-ink)]">
              {formatShortDate(field.plantingDate)}
            </dd>
          </div>
          <div className="rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-canvas)]/60 p-2.5">
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
              Expected Harvest
            </dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-[var(--harvest-ink)]">
              {formatShortDate(field.expectedHarvestDate)}
            </dd>
          </div>
        </dl>

        {/* Growth cycle bar (planting equivalent to harvest progress) */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[var(--harvest-muted)]">
              Growth to 12-mo harvest cycle
            </span>
            <span className="font-bold tabular-nums text-[var(--harvest-teal)]">{growthPct}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Growth cycle progress"
            aria-valuenow={growthPct}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 w-full overflow-hidden rounded-full bg-[var(--harvest-track)]"
          >
            <div
              className="h-full rounded-full bg-teal-600 dark:bg-teal-400 transition-all"
              style={{ width: `${growthPct}%` }}
            />
          </div>
        </div>

        {/* Coordinates + Copy */}
        {hasCoords && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)]/50 px-2.5 py-1.5">
            <span className="font-mono text-[11px] tabular-nums text-[var(--harvest-muted)] truncate">
              {coordText}
            </span>
            <button
              type="button"
              onClick={handleCopyCoords}
              aria-label="Copy field coordinates"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-[var(--harvest-teal)] hover:bg-[var(--harvest-track)] cursor-pointer shrink-0"
            >
              {copiedCoords ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Notes */}
        {field.notes && (
          <div className="rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)]/50 p-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
              Notes
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-xs text-[var(--harvest-ink)]">
              {field.notes}
            </p>
          </div>
        )}

        {/* Drive Field Photos */}
        {onOpenPhotos && (
          <button
            type="button"
            onClick={() => onOpenPhotos(field)}
            className="flex w-full min-h-9 items-center justify-between gap-2 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-canvas)]/70 px-3 py-2 text-left font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Images className="h-4 w-4 text-[var(--harvest-teal)]" aria-hidden="true" />
              <span>Field Photos</span>
            </span>
            <span className="rounded-full bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5 text-[10px] font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
              {fieldPhotos?.totalPhotos > 0 ? `${fieldPhotos.totalPhotos} photos` : 'Browse'}
            </span>
          </button>
        )}
      </div>
      )}

      {/* Admin Actions Footer */}
      {!isCollapsed && !isReadOnly && (
        <footer className="flex flex-wrap items-center gap-1.5 border-t border-[var(--cr-border)] bg-[var(--harvest-canvas)]/70 px-3 py-2 shrink-0">
          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(field)}
              className="inline-flex min-h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-2.5 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit</span>
            </button>
          )}
          {onReshape && (
            <button
              type="button"
              disabled={isMerged}
              title={
                isMerged
                  ? 'Reshape is not available for merged fields (several polygons)'
                  : 'Drag corners to reshape boundary'
              }
              onClick={() => onReshape(field)}
              className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-2.5 text-xs font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
            >
              <Spline className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reshape</span>
            </button>
          )}
          {onOpenReport && (
            <button
              type="button"
              onClick={() => onOpenReport([field])}
              aria-label="Create plotted area report"
              title="Plotted area report"
              className="grid size-8 shrink-0 place-items-center rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </footer>
      )}
    </section>
  );
}


import React from 'react';
import { Tooltip } from './IconButton.jsx';
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Maximize2,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import { getPlantingLegendConfig } from '../utils/plantingCalculations.js';

export function PlantingCompassButton({
  isPhone = false,
  bearing = 0,
  compassNeedleRef,
  onStartCompassDrag,
  onResetNorth,
}) {
  return (
    <button
      type="button"
      onPointerDown={onStartCompassDrag}
      onClick={
        isPhone
          ? (event) => {
              if (event.detail !== 0) return;
              onResetNorth?.();
            }
          : undefined
      }
      title="Compass: Drag to rotate manually • Click to reset North (0°) • Right-click + drag on map"
      aria-label="Compass, reset north"
      className={
        isPhone
          ? 'cane-map-compass harvest-table-control grid size-12 shrink-0 place-items-center !rounded-full touch-none shadow-[var(--cane-map-shadow)] cursor-grab active:cursor-grabbing'
          : 'cane-map-compass w-8 h-8 sm:w-7 sm:h-7 rounded-lg hover:bg-[var(--harvest-track)] flex items-center justify-center touch-none cursor-grab active:cursor-grabbing transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]'
      }
    >
      <svg
        ref={compassNeedleRef}
        style={isPhone ? { transform: `rotate(${bearing}deg)` } : undefined}
        viewBox="0 0 24 24"
        className="w-5 h-5"
        aria-hidden="true"
      >
        <polygon points="12,2 15.2,12 8.8,12" fill={isPhone ? 'var(--harvest-orange)' : '#ea4335'} />
        <polygon points="12,2 15.2,12 12,12" fill={isPhone ? 'var(--harvest-orange)' : '#c5221f'} />
        <polygon points="12,22 15.2,12 8.8,12" fill="var(--harvest-muted)" fillOpacity="0.65" />
        <polygon points="12,22 15.2,12 12,12" fill="var(--harvest-muted)" />
        <circle cx="12" cy="12" r="1.2" fill="var(--harvest-ink)" />
      </svg>
    </button>
  );
}

export function PlantingStatusLegend({
  isOpen = false,
  onToggle,
  isLoading = false,
  visibleCount = 0,
  unplottedCount = 0,
  bandCounts = {},
  legendMode = 'age',
  onChangeLegendMode,
  darkMode = false,
  overlayEvents,
}) {
  const config = getPlantingLegendConfig(legendMode);
  const themeKey = darkMode ? 'dark' : 'light';
  const showBody = isOpen && !isLoading;

  return (
    <div
      {...overlayEvents}
      className="pointer-events-auto w-max max-w-[min(16.5rem,calc(100vw_-_2rem))] rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-xl"
    >
      {showBody && (
        <div
          id="planting-map-status-legend"
          role="region"
          aria-label={`${config.label} (${config.subtitle})`}
          className="border-b border-[var(--cr-border)] px-3 py-2"
        >
          {onChangeLegendMode && (
            <div
              role="group"
              aria-label="Color planting fields by"
              className="mb-2 grid grid-cols-2 gap-1 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-track)] p-0.5"
            >
              {[
                { key: 'age', label: 'Crop Age' },
                { key: 'expectedHarvest', label: 'Harvest Horizon' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={legendMode === opt.key}
                  onClick={() => onChangeLegendMode(opt.key)}
                  className="min-h-7 rounded-md px-2 py-1 text-[10.5px] font-medium whitespace-nowrap text-[var(--harvest-muted)] transition-colors hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--harvest-focus)] cursor-pointer [&[aria-pressed=true]]:bg-[var(--harvest-surface)] [&[aria-pressed=true]]:font-bold [&[aria-pressed=true]]:text-[var(--harvest-ink)] [&[aria-pressed=true]]:shadow-2xs [&[aria-pressed=true]]:ring-1 [&[aria-pressed=true]]:ring-[var(--cr-border)]"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
            {config.subtitle}
          </p>
          {visibleCount === 0 ? (
            <p className="text-[11px] text-[var(--harvest-muted)]">
              No plotted fields match the current filter.
            </p>
          ) : (
            <>
              <ul className="space-y-1">
                {config.bands.map((band) => {
                  const count = bandCounts[band.key] || 0;
                  const palette = band[themeKey] || band;
                  return (
                    <li
                      key={band.key}
                      className={
                        'flex items-center justify-between gap-3 text-[11px] ' +
                        (count === 0 ? 'opacity-50' : '')
                      }
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          aria-hidden="true"
                          style={{
                            backgroundColor: palette.fill,
                            borderColor: palette.stroke,
                          }}
                          className="h-2.5 w-2.5 shrink-0 rounded-full border shadow-2xs"
                        />
                        <span className="truncate font-medium">{band.label}</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--harvest-muted)] shrink-0 tabular-nums">
                        {count}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {unplottedCount > 0 && (
                <p className="mt-1.5 border-t border-[var(--cr-border)] pt-1.5 text-[10px] text-[var(--harvest-muted)]">
                  {unplottedCount}{' '}
                  {unplottedCount === 1 ? 'field' : 'fields'} not plotted (no boundary)
                </p>
              )}
            </>
          )}
        </div>
      )}

      <button
        type="button"
        disabled={isLoading}
        aria-expanded={showBody}
        aria-controls="planting-map-status-legend"
        onClick={onToggle}
        className="flex w-full min-h-[44px] sm:min-h-[36px] items-center justify-between gap-2.5 rounded-xl px-3 py-1.5 text-xs sm:text-[11px] font-bold tracking-tight text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        <span className="flex items-center gap-1.5 truncate">
          <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-teal)]" aria-hidden="true" />
          <span>{isLoading ? 'Loading legend…' : config.label}</span>
        </span>
        {showBody ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-muted)]" aria-hidden="true" />
        ) : (
          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-muted)]" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}

export function PlantingHeadingHud({
  headingBadgeRef,
  headingValueRef,
  leftOffsetPx = 14,
  onResetNorth,
  overlayEvents,
}) {
  return (
    <div
      {...overlayEvents}
      ref={headingBadgeRef}
      style={{ display: 'none', left: `${leftOffsetPx}px` }}
      className="cane-map-heading absolute top-3 z-[450] px-2.5 py-1 rounded-full bg-[var(--harvest-surface)] text-[var(--harvest-ink)] border border-[var(--cr-border)] text-[11px] font-mono font-bold items-center gap-2 shadow-lg transition-[left] duration-200"
    >
      <span>
        Heading: <span ref={headingValueRef}>0°</span>
      </span>
      <button
        type="button"
        onClick={onResetNorth}
        className="text-[var(--harvest-teal)] hover:underline font-sans text-[10px] cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] rounded"
      >
        Reset North
      </button>
    </div>
  );
}

export default function PlantingMapDock({
  isDesktop = true,
  sheetHeight = 64,
  sheetDragH = null,
  statusLegend,
  compassButton,
  onRotateLeft,
  onRotateRight,
  onFitAll,
  canFitAll = false,
  onZoomOut,
  onZoomIn,
  overlayEvents,
}) {
  return (
    <div
      style={
        isDesktop
          ? undefined
          : {
              bottom: `max(${sheetHeight + 16}px, calc(1rem + env(safe-area-inset-bottom, 0px)))`,
              transition:
                sheetDragH != null ? 'none' : 'bottom 240ms cubic-bezier(0.16, 1, 0.3, 1)',
            }
      }
      className="pointer-events-none absolute bottom-[calc(1rem_+_env(safe-area-inset-bottom,0px))] right-[calc(1rem_+_env(safe-area-inset-right,0px))] z-[445] flex flex-col items-end gap-2 select-none"
    >
      {statusLegend}

      <div
        {...overlayEvents}
        className="cane-map-nav pointer-events-auto flex items-center bg-[var(--harvest-surface)] border border-[var(--cr-border)] rounded-xl shadow-xl p-1 gap-0.5"
      >
        {/* Rotate Left (-15°) */}
        <Tooltip label="Rotate counter-clockwise (-15°)">
          <button
            type="button"
            onClick={onRotateLeft}
            aria-label="Rotate counter-clockwise 15 degrees"
            className="w-8 h-8 sm:w-7 sm:h-7 rounded-lg hover:bg-[var(--harvest-track)] flex items-center justify-center text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </Tooltip>

        {compassButton}

        {/* Rotate Right (+15°) */}
        <Tooltip label="Rotate clockwise (+15°)">
          <button
            type="button"
            onClick={onRotateRight}
            aria-label="Rotate clockwise 15 degrees"
            className="w-8 h-8 sm:w-7 sm:h-7 rounded-lg hover:bg-[var(--harvest-track)] flex items-center justify-center text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </Tooltip>

        <div className="w-px h-4 bg-[var(--cr-border)] mx-0.5" aria-hidden="true" />

        {/* Zoom to all fields */}
        <Tooltip label="Fit visible fields" disabled={!canFitAll} disabledReason="No visible fields to fit">
          <button
            type="button"
            onClick={onFitAll}
            disabled={!canFitAll}
            aria-label="Fit visible fields"
            className="w-8 h-8 sm:w-7 sm:h-7 rounded-lg hover:bg-[var(--harvest-track)] flex items-center justify-center text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </Tooltip>

        {/* Zoom Out (−) */}
        <Tooltip label="Zoom out">
          <button
            type="button"
            onClick={onZoomOut}
            aria-label="Zoom Out"
            className="w-8 h-8 sm:w-7 sm:h-7 rounded-lg hover:bg-[var(--harvest-track)] flex items-center justify-center text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] font-bold text-sm transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
          >
            −
          </button>
        </Tooltip>

        {/* Zoom In (+) */}
        <Tooltip label="Zoom in">
          <button
            type="button"
            onClick={onZoomIn}
            aria-label="Zoom In"
            className="w-8 h-8 sm:w-7 sm:h-7 rounded-lg hover:bg-[var(--harvest-track)] flex items-center justify-center text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] font-bold text-sm transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
          >
            +
          </button>
        </Tooltip>
      </div>
    </div>
  );
}


import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Camera,
  Check,
  CircleMinus,
  FileDown,
  Images,
  Layers,
  Maximize2,
  Merge,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Scissors,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ButtonGroup, IconButton, Tooltip } from './IconButton.jsx';
import { checkIsReadOnly } from '../utils/lotPermissions.js';

const BASEMAP_OPTIONS = [
  { key: 'googleHybrid', label: 'Google Earth' },
  { key: 'esriWorld', label: 'Esri' },
  { key: 'googleSat', label: 'Clean Sat' },
];

const COMING_SOON_LABEL = 'Available soon';

export default function PlantingMapToolbar({
  isPhone = false,
  isReadOnly = false,
  user = null,
  coordQuery = '',
  onCoordQueryChange,
  coordError = '',
  onClearCoordError,
  onSearchSubmit,
  onClearSearch,
  basemapKey = 'googleSat',
  onChangeBasemap,
  onFitAll,
  isDrawing = false,
  canDraw = true,
  onToggleDraw,
  canUndoVertex = false,
  onUndoVertex,
  overlayEvents,
}) {
  const effectiveReadOnly = Boolean(isReadOnly) || (user ? checkIsReadOnly(user) : false);

  const [isLayersPopoverOpen, setIsLayersPopoverOpen] = useState(false);
  const [mapToolsOpen, setMapToolsOpen] = useState(false);

  const layersPopoverRef = useRef(null);
  const layersButtonRef = useRef(null);
  const mapToolsRef = useRef(null);
  const moreMapToolsRef = useRef(null);

  useEffect(() => {
    if (!isLayersPopoverOpen) return undefined;
    const handlePointerDown = (event) => {
      if (layersPopoverRef.current && !layersPopoverRef.current.contains(event.target)) {
        setIsLayersPopoverOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setIsLayersPopoverOpen(false);
        layersButtonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isLayersPopoverOpen]);

  useEffect(() => {
    if (!isPhone && mapToolsRef.current?.open) {
      mapToolsRef.current.close();
      setMapToolsOpen(false);
    }
  }, [isPhone]);

  const drawButton = !effectiveReadOnly && (
    <IconButton
      icon={Pencil}
      variant="primary"
      isToggle
      active={isDrawing}
      disabled={!isDrawing && !canDraw}
      disabledReason="Wait for planting fields to finish loading"
      label={isDrawing ? 'Cancel drawing' : 'Draw new planting field'}
      onClick={onToggleDraw}
      className="cane-map-draw"
    />
  );

  const basemapOptions = BASEMAP_OPTIONS.map((bm) => {
    const active = basemapKey === bm.key;
    return (
      <button
        key={bm.key}
        type="button"
        onClick={() => onChangeBasemap?.(bm.key)}
        aria-pressed={active}
        className={
          'h-8 sm:h-7 px-2.5 rounded-md border font-semibold transition-colors cursor-pointer whitespace-nowrap ' +
          (active
            ? 'bg-[var(--harvest-surface)] border-[var(--cr-border)] text-[var(--harvest-teal)] shadow-2xs'
            : 'border-transparent text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]')
        }
      >
        {bm.label}
      </button>
    );
  });

  const MapToolsOverflow = isPhone ? 'dialog' : React.Fragment;
  const mapToolsProps = isPhone
    ? {
        ref: mapToolsRef,
        id: 'planting-mobile-map-tools',
        'aria-labelledby': 'planting-mobile-map-tools-title',
        className: 'cane-table-filter-sheet cane-map-tools-sheet m-0 overflow-hidden rounded-xl border',
        onKeyDown: (event) => {
          if (event.key === 'Escape') event.stopPropagation();
        },
        onClick: (event) => {
          if (
            event.target === event.currentTarget ||
            event.target.closest('[data-map-overflow-action]:enabled')
          ) {
            event.currentTarget.close();
          }
        },
        onClose: () => {
          setMapToolsOpen(false);
          if (moreMapToolsRef.current?.getClientRects().length) {
            moreMapToolsRef.current.focus({ preventScroll: true });
          }
        },
      }
    : {};

  return (
    <div
      {...overlayEvents}
      role="toolbar"
      aria-label="Map tools"
      className="cane-map-toolbar min-h-[52px] px-3 py-1.5 bg-[var(--harvest-surface)] border-b border-[var(--cr-border)] flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 text-xs shrink-0 select-none"
    >
      {/* Left: Integrated Coordinate / Field Search Bar */}
      <form
        onSubmit={onSearchSubmit}
        className="cane-map-search-form relative w-full shrink-0 sm:w-[320px] lg:w-[370px]"
      >
        <div className="relative flex items-center h-10 rounded-[10px] border border-[var(--cr-border)] bg-[var(--harvest-surface)] focus-within:border-[var(--harvest-teal)] focus-within:ring-2 focus-within:ring-emerald-500/25 transition-colors">
          <Search
            className="w-4 h-4 text-[var(--harvest-muted)] ml-3 shrink-0 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Search coordinates or planting field"
            value={coordQuery}
            onChange={(e) => {
              onCoordQueryChange?.(e.target.value);
              if (coordError) onClearCoordError?.();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClearSearch?.();
              }
            }}
            placeholder={
              isPhone
                ? 'Lat, Long or planter…'
                : 'Search Lat, Long (10.8208, 123.0105) or Planter / Variety…'
            }
            className="cane-map-search w-full h-full min-w-0 pl-2.5 pr-2 text-base sm:text-xs bg-transparent text-[var(--harvest-ink)] font-mono placeholder:font-sans placeholder:text-[var(--harvest-muted)] focus:outline-none"
          />
          {coordQuery && (
            <button
              type="button"
              aria-label="Clear search"
              title="Clear search"
              onClick={onClearSearch}
              className="p-2 sm:p-1.5 text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <Tooltip label="Search coordinates or planting field">
            <button
              type="submit"
              aria-label="Search coordinates or planting field"
              className="inline-flex items-center justify-center w-8 h-8 mr-1 rounded-[8px] bg-[var(--harvest-primary-solid)] hover:bg-[var(--harvest-primary-hover)] text-[var(--harvest-on-primary)] shrink-0 transition-colors cursor-pointer"
            >
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>

        {coordError && (
          <div className="absolute inset-x-0 top-full z-20 mt-1.5 flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900 bg-[var(--harvest-surface)] px-3 py-2 text-xs text-rose-800 dark:text-rose-200 shadow-lg">
            <p role="alert" className="flex-1">
              {coordError}
            </p>
            <button
              type="button"
              onClick={onClearCoordError}
              aria-label="Dismiss search error"
              className="shrink-0 rounded p-0.5 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </form>

      {/* Phone basemap selector */}
      {isPhone && (
        <details className="cane-map-layers md:hidden">
          <summary
            className="list-none [&::-webkit-details-marker]:hidden text-[var(--harvest-ink)]"
            aria-label="Basemap layers"
            title="Basemap layers"
          >
            <Layers className="w-5 h-5" aria-hidden="true" />
          </summary>
          <div className="cane-map-layers-options">
            <div
              className="contents"
              onClick={(e) => {
                const details = e.currentTarget.closest('details');
                if (details) details.open = false;
              }}
            >
              {basemapOptions}
            </div>
          </div>
        </details>
      )}

      {/* Right: [today's mapping, report, photos] [layers, fit] [merge, split, cut hole, reset, delete] [import, export KML] [draw] */}
      <div className="cane-map-toolbar-actions flex flex-wrap md:flex-nowrap items-center justify-between sm:justify-end gap-2 w-full sm:w-auto max-w-full shrink-0 sm:ml-auto">
        {/* Group 1: Mapping and reports */}
        <ButtonGroup ariaLabel="Mapping and reports">
          <IconButton
            icon={CalendarDays}
            label="Today’s mapping"
            disabled
            disabledReason={COMING_SOON_LABEL}
          />
          {!effectiveReadOnly && (
            <IconButton
              icon={Camera}
              label="Plotted area report"
              disabled
              disabledReason={COMING_SOON_LABEL}
            />
          )}
          <IconButton
            icon={Images}
            label="Field photos"
            disabled
            disabledReason={COMING_SOON_LABEL}
          />
        </ButtonGroup>

        {/* Group 2: Basemaps and view */}
        <ButtonGroup ariaLabel="Basemaps and view">
          {!isPhone && (
            <div ref={layersPopoverRef} className="relative inline-flex">
              <IconButton
                buttonRef={layersButtonRef}
                icon={Layers}
                label="Basemap layers"
                active={isLayersPopoverOpen}
                aria-haspopup="menu"
                aria-expanded={isLayersPopoverOpen}
                onClick={() => setIsLayersPopoverOpen((prev) => !prev)}
              />
              {isLayersPopoverOpen && (
                <div
                  role="menu"
                  aria-label="Basemap layers"
                  className="harvest-table-menu harvest-table-control absolute right-0 top-full z-[1300] mt-2 w-44 p-1.5 text-xs font-semibold"
                >
                  {BASEMAP_OPTIONS.map((bm) => {
                    const active = basemapKey === bm.key;
                    return (
                      <button
                        key={bm.key}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          onChangeBasemap?.(bm.key);
                          setIsLayersPopoverOpen(false);
                          layersButtonRef.current?.focus();
                        }}
                        className={
                          'harvest-table-focus-inset flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ' +
                          (active ? 'harvest-table-selected font-bold' : 'harvest-table-hover font-medium')
                        }
                      >
                        <span>{bm.label}</span>
                        {active && (
                          <Check className="w-4 h-4 harvest-table-accent shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <IconButton
            icon={Maximize2}
            label="Fit all polygons in view"
            onClick={onFitAll}
          />
        </ButtonGroup>

        {/* Phone Draw + More tools trigger */}
        {isPhone && !effectiveReadOnly && drawButton}

        {isPhone && !effectiveReadOnly && (
          <IconButton
            buttonRef={moreMapToolsRef}
            icon={MoreHorizontal}
            label="More map tools"
            active={mapToolsOpen}
            aria-haspopup="dialog"
            aria-expanded={mapToolsOpen}
            aria-controls="planting-mobile-map-tools"
            className="cane-map-more-tools"
            onClick={(event) => {
              const trigger = event.currentTarget.getBoundingClientRect();
              const menu = mapToolsRef.current;
              if (!menu) return;
              menu.style.setProperty('--cane-map-tools-top', `${trigger.bottom + 8}px`);
              menu.style.setProperty('--cane-map-tools-right', `${window.innerWidth - trigger.right}px`);
              menu.showModal();
              setMapToolsOpen(true);
            }}
          >
            <span
              className="cane-map-tool-indicator absolute right-2 top-2 size-2 rounded-full bg-[var(--harvest-primary-solid)]"
              aria-hidden="true"
            />
          </IconButton>
        )}

        <MapToolsOverflow {...mapToolsProps}>
          {isPhone && !effectiveReadOnly && (
            <header className="shrink-0">
              <div className="flex items-center justify-between gap-3 px-1 pb-1">
                <h2 id="planting-mobile-map-tools-title" className="whitespace-nowrap text-base font-bold">
                  Map tools
                </h2>
                <button
                  type="button"
                  aria-label="Close map tools"
                  onClick={() => mapToolsRef.current?.close()}
                  className="harvest-table-control grid size-10 shrink-0 place-items-center rounded-lg cursor-pointer"
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                data-map-overflow-action
                disabled={!canUndoVertex}
                onClick={onUndoVertex}
                className="harvest-table-control flex min-h-12 items-center font-semibold"
              >
                <RotateCcw className="size-4 shrink-0" aria-hidden="true" />
                <span>Undo last vertex</span>
              </button>
            </header>
          )}

          {/* Group 3: Parcel editing tools */}
          {!effectiveReadOnly &&
            (isPhone ? (
              <div className="inline-flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  data-map-overflow-action
                  disabled
                  aria-label="Merge fields"
                  title={COMING_SOON_LABEL}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <Merge className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Merge fields</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled
                  aria-label="Split Plot"
                  title={COMING_SOON_LABEL}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <Scissors className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Split Plot</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled
                  aria-label="Cut Hole"
                  title={COMING_SOON_LABEL}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <CircleMinus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Cut Hole</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled
                  aria-label="Reset Cut"
                  title={COMING_SOON_LABEL}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Reset Cut</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled
                  aria-label="Delete field"
                  title={COMING_SOON_LABEL}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>
            ) : (
              <ButtonGroup ariaLabel="Parcel editing tools">
                <IconButton
                  icon={Merge}
                  label="Merge fields"
                  disabled
                  disabledReason={COMING_SOON_LABEL}
                />
                <IconButton
                  icon={Scissors}
                  label="Split Plot"
                  disabled
                  disabledReason={COMING_SOON_LABEL}
                />
                <IconButton
                  icon={CircleMinus}
                  label="Cut Hole"
                  disabled
                  disabledReason={COMING_SOON_LABEL}
                />
                <IconButton
                  icon={RotateCcw}
                  label="Reset Cut"
                  disabled
                  disabledReason={COMING_SOON_LABEL}
                />
                <IconButton
                  icon={Trash2}
                  label="Delete field"
                  variant="danger"
                  disabled
                  disabledReason={COMING_SOON_LABEL}
                />
              </ButtonGroup>
            ))}

          {/* Group 4: Import and export */}
          {!effectiveReadOnly &&
            (isPhone ? (
              <div className="inline-flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-map-overflow-action
                  disabled
                  aria-label="Import KML / GeoJSON"
                  title={COMING_SOON_LABEL}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Import KML or GeoJSON</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled
                  aria-label="Export KML"
                  title={COMING_SOON_LABEL}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <FileDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Export KML</span>
                </button>
              </div>
            ) : (
              <ButtonGroup ariaLabel="Import and export">
                <IconButton
                  icon={Upload}
                  label="Import KML / GeoJSON file"
                  disabled
                  disabledReason={COMING_SOON_LABEL}
                />
                <IconButton
                  icon={FileDown}
                  label="Export KML"
                  disabled
                  disabledReason={COMING_SOON_LABEL}
                />
              </ButtonGroup>
            ))}

          {/* Group 5: Draw */}
          {!effectiveReadOnly && !isPhone && drawButton}
        </MapToolsOverflow>
      </div>

      {/* Phone active-tool indicator chip */}
      {isPhone && isDrawing && (
        <div className="cane-map-toolbar-chips flex flex-wrap items-center gap-2">
          <span
            role="status"
            className="cane-map-active-tool harvest-table-control rounded-full px-3 py-1 text-xs font-semibold"
          >
            <span>Draw planting field</span>
          </span>
        </div>
      )}
    </div>
  );
}


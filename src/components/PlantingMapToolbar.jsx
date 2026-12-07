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
  Spline,
  Trash2,
  Unlink,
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
  // Phase 4 Mapping & Report tools
  canUseTodayMapping = true,
  isTodayMappingActive = false,
  onToggleTodayMapping,
  canUseReport = true,
  isPickingReport = false,
  reportLabel = 'Plotted area report',
  onReportAction,
  photosTotal = 0,
  onOpenDrivePhotos,
  // Phase 3 GIS tools
  activeToolLabel = '',
  isToolBusy = false,
  isMergeMode = false,
  onToggleMergeMode,
  canSplit = false,
  isSplitting = false,
  onStartSplit,
  canUnmerge = false,
  onUnmerge,
  canReshape = false,
  isReshaping = false,
  onStartReshape,
  canCutHole = false,
  isCuttingHole = false,
  onStartCutHole,
  canResetCut = false,
  onResetCut,
  canDelete = false,
  deleteLabel = 'Delete field',
  onDeleteField,
  canImportKml = true,
  onImportKmlFile,
  canExportKml = false,
  onExportKml,
  overlayEvents,
}) {
  const effectiveReadOnly = Boolean(isReadOnly) || (user ? checkIsReadOnly(user) : false);

  const [isLayersPopoverOpen, setIsLayersPopoverOpen] = useState(false);
  const [mapToolsOpen, setMapToolsOpen] = useState(false);

  const layersPopoverRef = useRef(null);
  const layersButtonRef = useRef(null);
  const mapToolsRef = useRef(null);
  const moreMapToolsRef = useRef(null);
  const fileInputRef = useRef(null);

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

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onImportKmlFile?.(file);
  };

  const drawDisabled = !isDrawing && (!canDraw || isToolBusy || isSplitting || isCuttingHole || isReshaping);

  const drawButton = !effectiveReadOnly && (
    <IconButton
      icon={Pencil}
      variant="primary"
      isToggle
      active={isDrawing}
      disabled={drawDisabled}
      disabledReason={
        !canDraw
          ? 'Wait for planting fields to finish loading'
          : 'Finish or cancel the active map tool first'
      }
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

      {/* Right: [today's mapping, report, photos] [layers, fit] [merge, split, unmerge, reshape, cut hole, reset, delete] [import, export KML] [draw] */}
      <div className="cane-map-toolbar-actions flex flex-wrap md:flex-nowrap items-center justify-between sm:justify-end gap-2 w-full sm:w-auto max-w-full shrink-0 sm:ml-auto">
        {/* Group 1: Mapping and reports */}
        <ButtonGroup ariaLabel="Mapping and reports">
          <IconButton
            icon={CalendarDays}
            label="Today’s mapping"
            disabled={!canUseTodayMapping}
            disabledReason="Finish or cancel the active map tool first"
            active={isTodayMappingActive}
            onClick={onToggleTodayMapping}
          />
          {!effectiveReadOnly && (
            <IconButton
              icon={Camera}
              label={reportLabel}
              disabled={!canUseReport}
              disabledReason="Finish or cancel the active map tool first"
              active={isPickingReport}
              onClick={onReportAction}
            />
          )}
          {onOpenDrivePhotos && (
            <IconButton
              icon={Images}
              label={photosTotal > 0 ? `Field Photos (${photosTotal})` : 'Field Photos'}
              onClick={onOpenDrivePhotos}
            />
          )}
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
                  disabled={isToolBusy || isSplitting || isCuttingHole || isReshaping}
                  onClick={onToggleMergeMode}
                  aria-pressed={isMergeMode}
                  aria-label={isMergeMode ? 'Exit Merge Mode' : 'Merge Fields'}
                  className={
                    'harvest-table-control flex min-h-12 items-center font-semibold ' +
                    (isMergeMode ? 'harvest-table-selected' : '')
                  }
                >
                  <Merge className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{isMergeMode ? 'Exit merge mode' : 'Merge fields'}</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled={isToolBusy || !canSplit}
                  onClick={onStartSplit}
                  aria-label="Split Plot"
                  title={canSplit ? 'Draw a line to divide this field' : 'Select a single unmerged field to split'}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <Scissors className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Split Plot</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled={isToolBusy || !canUnmerge}
                  onClick={onUnmerge}
                  aria-label="Unmerge"
                  title={canUnmerge ? 'Split merged field back into separate polygons' : 'Select a merged field to unmerge'}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <Unlink className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Unmerge</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled={isToolBusy || !canReshape}
                  onClick={onStartReshape}
                  aria-pressed={isReshaping}
                  aria-label="Reshape field"
                  title={canReshape ? 'Drag boundary corners to reshape' : 'Select an unmerged field to reshape'}
                  className={
                    'harvest-table-control flex min-h-12 items-center font-semibold ' +
                    (isReshaping ? 'harvest-table-selected' : '')
                  }
                >
                  <Spline className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Reshape Area</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled={isToolBusy || !canCutHole}
                  onClick={onStartCutHole}
                  aria-pressed={isCuttingHole}
                  aria-label="Cut Hole"
                  title={canCutHole ? 'Draw a hole to subtract from this field' : 'Select a field first to cut a hole'}
                  className={
                    'harvest-table-control flex min-h-12 items-center font-semibold ' +
                    (isCuttingHole ? 'harvest-table-selected' : '')
                  }
                >
                  <CircleMinus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Cut Hole</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled={isToolBusy || !canResetCut}
                  onClick={onResetCut}
                  aria-label="Reset Cut"
                  title={canResetCut ? 'Restore original field boundary before cuts' : 'No holes or cuts on this field to reset'}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Reset Cut</span>
                </button>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled={isToolBusy || !canDelete}
                  onClick={onDeleteField}
                  aria-label={deleteLabel}
                  title={canDelete ? deleteLabel : 'Select a planting field first to delete'}
                  className="harvest-table-control flex min-h-12 items-center font-semibold text-rose-600 dark:text-rose-400"
                >
                  <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>
            ) : (
              <ButtonGroup ariaLabel="Parcel editing tools">
                <IconButton
                  icon={Merge}
                  label={isMergeMode ? 'Exit Merge Mode' : 'Merge Fields (Combine polygons)'}
                  isToggle
                  active={isMergeMode}
                  disabled={isToolBusy || isSplitting || isCuttingHole || isReshaping}
                  disabledReason="Finish the active map tool first"
                  onClick={onToggleMergeMode}
                />
                <IconButton
                  icon={Scissors}
                  label="Split Plot"
                  active={isSplitting}
                  disabled={isToolBusy || !canSplit}
                  disabledReason="Select a single unmerged planting field to split"
                  onClick={onStartSplit}
                />
                <IconButton
                  icon={Unlink}
                  label="Unmerge"
                  disabled={isToolBusy || !canUnmerge}
                  disabledReason="Select a merged planting field to unmerge"
                  onClick={onUnmerge}
                />
                <IconButton
                  icon={Spline}
                  label="Reshape Area"
                  isToggle
                  active={isReshaping}
                  disabled={isToolBusy || !canReshape}
                  disabledReason="Select a single unmerged planting field to reshape"
                  onClick={onStartReshape}
                />
                <IconButton
                  icon={CircleMinus}
                  label="Cut Hole"
                  isToggle
                  active={isCuttingHole}
                  disabled={isToolBusy || !canCutHole}
                  disabledReason="Select a planting field first to cut a hole"
                  onClick={onStartCutHole}
                />
                <IconButton
                  icon={RotateCcw}
                  label="Reset Cut"
                  disabled={isToolBusy || !canResetCut}
                  disabledReason="No holes or cuts on this field to reset"
                  onClick={onResetCut}
                />
                <IconButton
                  icon={Trash2}
                  label={deleteLabel}
                  variant="danger"
                  disabled={isToolBusy || !canDelete}
                  disabledReason="Select a planting field first to delete"
                  onClick={onDeleteField}
                />
              </ButtonGroup>
            ))}

          {/* Group 4: Import and export */}
          {!effectiveReadOnly && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                data-map-import
                accept=".kml,.geojson,.json,.xml"
                onChange={handleFileChange}
                className="hidden"
              />
              {isPhone ? (
                <div className="inline-flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-map-overflow-action
                    disabled={isToolBusy || !canImportKml}
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Import KML / GeoJSON"
                    className="harvest-table-control flex min-h-12 items-center font-semibold"
                  >
                    <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Import KML or GeoJSON</span>
                  </button>
                  <button
                    type="button"
                    data-map-overflow-action
                    disabled={isToolBusy || !canExportKml}
                    onClick={onExportKml}
                    aria-label="Export KML"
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
                    disabled={isToolBusy || !canImportKml}
                    disabledReason="Import in progress"
                    onClick={() => fileInputRef.current?.click()}
                  />
                  <IconButton
                    icon={FileDown}
                    label="Export planting fields as KML"
                    disabled={isToolBusy || !canExportKml}
                    disabledReason="No planting fields or KML plots to export"
                    onClick={onExportKml}
                  />
                </ButtonGroup>
              )}
            </>
          )}

          {/* Group 5: Draw */}
          {!effectiveReadOnly && !isPhone && drawButton}
        </MapToolsOverflow>
      </div>

      {/* Phone active-tool indicator chip */}
      {isPhone && activeToolLabel && (
        <div className="cane-map-toolbar-chips flex flex-wrap items-center gap-2">
          <span
            role="status"
            className="cane-map-active-tool harvest-table-control rounded-full px-3 py-1 text-xs font-semibold"
          >
            <span>{activeToolLabel}</span>
          </span>
        </div>
      )}
    </div>
  );
}

import React, { useCallback, useEffect, useRef } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  GripVertical,
  Images,
  Layers,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { getFieldLegendBand } from '../utils/plantingCalculations.js';
import Skeleton from './Skeleton.jsx';

const PolygonNodeIcon = React.memo(function PolygonNodeIcon({
  color = '#14b8a6',
  className = 'w-4 h-4 shrink-0',
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M6 6L18 5L19 17L5 18L6 6Z"
        stroke={color}
        strokeWidth="2"
        fill={color}
        fillOpacity="0.18"
      />
      <circle cx="6" cy="6" r="2.5" fill="var(--harvest-surface)" stroke={color} strokeWidth="1.8" />
      <circle cx="18" cy="5" r="2.5" fill="var(--harvest-surface)" stroke={color} strokeWidth="1.8" />
      <circle cx="19" cy="17" r="2.5" fill="var(--harvest-surface)" stroke={color} strokeWidth="1.8" />
      <circle cx="5" cy="18" r="2.5" fill="var(--harvest-surface)" stroke={color} strokeWidth="1.8" />
    </svg>
  );
});

const PlantingTreeFieldRow = React.memo(function PlantingTreeFieldRow({
  field,
  isSel,
  isMergeMode,
  isPickingReport,
  isMapHovered,
  isHidden,
  paletteFill,
  photoCount,
  onSelectField,
  onHoverField,
  onToggleHideField,
  registerRowRef,
}) {
  const fieldId = String(field.id);
  const displayName = field.planterName || 'Unnamed planter';
  const areaLabel = `${Number(field.areaHa || 0).toFixed(2)} ha`;
  const tooltipParts = [
    displayName,
    field.variety || null,
    [field.barangay, field.city].filter(Boolean).join(', ') || field.hacienda || null,
    areaLabel,
  ].filter(Boolean);

  const selectedBg = isMergeMode
    ? 'bg-violet-700 text-white'
    : isPickingReport
      ? 'bg-sky-600 text-white'
      : 'bg-[var(--harvest-primary-solid)] text-[var(--harvest-on-primary)]';

  return (
    <div
      ref={(node) => registerRowRef?.(fieldId, node)}
      onMouseEnter={() => onHoverField?.(field.id)}
      onMouseLeave={() => onHoverField?.(null)}
      className={
        'cane-map-tree-row group w-full px-2.5 py-2 lg:py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ' +
        (isSel
          ? `${selectedBg} font-bold shadow-2xs`
          : isMapHovered
            ? 'bg-[var(--harvest-track)] ring-1 ring-[var(--harvest-primary-border)] text-[var(--harvest-ink)]'
            : 'hover:bg-[var(--harvest-track)] text-[var(--harvest-ink)]')
      }
    >
      <button
        type="button"
        onClick={() => onSelectField?.(field)}
        title={tooltipParts.join(' · ')}
        className={
          'flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] rounded ' +
          (isHidden ? 'opacity-45' : '')
        }
      >
        <PolygonNodeIcon
          color={isHidden ? '#64748b' : isSel ? 'currentColor' : paletteFill}
        />
        <span
          className={
            'truncate font-semibold tracking-tight text-xs ' +
            (isHidden ? 'line-through' : '')
          }
        >
          {displayName}
        </span>
      </button>

      <div className="flex items-center gap-1.5 shrink-0">
        {photoCount > 0 && (
          <span
            title={`${photoCount} Drive photo${photoCount === 1 ? '' : 's'}`}
            className={
              'inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-bold tabular-nums ' +
              (isSel
                ? 'bg-emerald-950/30 text-[var(--harvest-on-primary)]'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300')
            }
          >
            <Images className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            <span>{photoCount}</span>
          </span>
        )}
        <span
          className={
            'text-[11px] font-mono tabular-nums ' +
            (isSel ? 'text-[var(--harvest-on-primary)]/90' : 'text-[var(--harvest-muted)]')
          }
        >
          {areaLabel}
        </span>
        {onToggleHideField && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleHideField(field);
            }}
            aria-label={
              isHidden ? `Show ${displayName} on map` : `Hide ${displayName} on map`
            }
            title={isHidden ? 'Show plotted area' : 'Hide plotted area'}
            className={
              'p-1 rounded transition-opacity cursor-pointer shrink-0 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] ' +
              (isHidden
                ? 'opacity-100'
                : 'cane-sidebar-action opacity-60 lg:opacity-0 lg:group-hover:opacity-100') +
              (isSel
                ? ' text-[var(--harvest-on-primary)]/85 hover:text-[var(--harvest-on-primary)]'
                : ' text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]')
            }
          >
            {isHidden ? (
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </div>
  );
});

export function PlantingTreePanelBody({
  fieldsCount = 0,
  filteredCount = 0,
  groupedByHacienda = [],
  openGroups = {},
  onToggleGroup,
  allExpanded = true,
  onToggleAllGroups,
  sidebarSearch = '',
  onSidebarSearchChange,
  selectedFieldId = null,
  hoveredFieldId = null,
  isMergeMode = false,
  mergeSet = null,
  isPickingReport = false,
  reportSelectedSet = null,
  hiddenFieldSet,
  hiddenCount = 0,
  onShowAllHidden,
  onToggleHideField,
  onToggleHideFolder,
  onSelectField,
  onFocusFolder,
  onHoverField,
  onHoverFolder,
  darkMode = false,
  legendMode = 'age',
  isLoading = false,
  showSidebarSkeleton = false,
  loadError = '',
  onRetry,
  getPhotosForField = null,
  kmlSection = null,
}) {
  const themeKey = darkMode ? 'dark' : 'light';
  const rowRefs = useRef(new Map());

  const registerRowRef = useCallback((id, node) => {
    if (node) rowRefs.current.set(id, node);
    else rowRefs.current.delete(id);
  }, []);

  useEffect(() => {
    if (selectedFieldId == null) return;
    const el = rowRefs.current.get(String(selectedFieldId));
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selectedFieldId, openGroups]);

  const renderFieldRow = (field) => {
    const fieldId = String(field.id);
    const isMergeSel = Boolean(isMergeMode && mergeSet?.has(fieldId));
    const isReportSel = Boolean(isPickingReport && reportSelectedSet?.has(fieldId));
    const isSel = isMergeMode
      ? isMergeSel
      : isPickingReport
        ? isReportSel
        : String(selectedFieldId) === fieldId;
    const isMapHovered = hoveredFieldId != null && String(hoveredFieldId) === fieldId;
    const isHidden = Boolean(hiddenFieldSet?.has(fieldId));
    const band = getFieldLegendBand(field, legendMode);
    const palette = band?.[themeKey] || band || { fill: '#14b8a6' };
    const photos = getPhotosForField ? getPhotosForField(field) : null;

    return (
      <PlantingTreeFieldRow
        key={field.id}
        field={field}
        isSel={isSel}
        isMergeMode={isMergeMode}
        isPickingReport={isPickingReport}
        isMapHovered={isMapHovered}
        isHidden={isHidden}
        paletteFill={palette.fill}
        photoCount={photos?.totalPhotos || 0}
        onSelectField={onSelectField}
        onHoverField={onHoverField}
        onToggleHideField={onToggleHideField}
        registerRowRef={registerRowRef}
      />
    );
  };

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-[var(--harvest-surface)] text-[var(--harvest-ink)]">
      {/* Header: Field Polygons & KML Tree + item count badge */}
      <div className="p-3 border-b border-[var(--cr-border)] space-y-2 bg-[var(--harvest-canvas)]/70 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-[var(--harvest-ink)] truncate">
            Field Polygons &amp; KML Tree
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {hiddenCount > 0 && onShowAllHidden && (
              <button
                type="button"
                onClick={onShowAllHidden}
                title="Show all hidden plotted areas"
                className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
              >
                <Eye className="w-3 h-3" aria-hidden="true" />
                <span>Show {hiddenCount}</span>
              </button>
            )}
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 tabular-nums">
              {fieldsCount.toLocaleString()} {fieldsCount === 1 ? 'item' : 'items'}
            </span>
          </div>
        </div>

        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-[var(--harvest-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={sidebarSearch}
            onChange={(e) => onSidebarSearchChange?.(e.target.value)}
            placeholder="Filter planters, city, barangay, hacienda, variety..."
            aria-label="Filter planting fields"
            className="cane-map-search w-full pl-8 pr-7 py-2 sm:py-1.5 text-base sm:text-xs rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] placeholder:text-[var(--harvest-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
          />
          {sidebarSearch && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => onSidebarSearchChange?.('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] cursor-pointer p-0.5 rounded"
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Tree list */}
      <div className="cane-map-tree-list flex-1 overflow-y-auto py-2 divide-y divide-[var(--cr-border)]/60 text-xs">
        {kmlSection}

        <div>
          <div className="px-3 py-1.5 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span>Planting Fields</span>
              {showSidebarSkeleton ? (
                <Skeleton className="h-3 w-6" rounded="sm" />
              ) : isLoading && fieldsCount === 0 ? null : (
                <span className="tabular-nums">({filteredCount})</span>
              )}
            </span>
            {groupedByHacienda.length > 1 && onToggleAllGroups && (
              <button
                type="button"
                onClick={() => onToggleAllGroups(!allExpanded)}
                title={allExpanded ? 'Collapse all folders' : 'Expand all folders'}
                className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[var(--harvest-muted)] hover:text-[var(--harvest-teal)] transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] rounded px-1"
              >
                <ChevronsUpDown className="w-3 h-3" aria-hidden="true" />
                <span>{allExpanded ? 'Collapse' : 'Expand'}</span>
              </button>
            )}
          </div>

          {showSidebarSkeleton ? (
            <div role="status" aria-label="Loading planting fields" aria-busy="true" className="py-1">
              <span className="sr-only">Loading planting fields…</span>
              {[
                { folderW: '52%', rows: ['64%', '54%', '70%', '48%'] },
                { folderW: '44%', rows: ['58%', '66%', '50%'] },
              ].map((group, gIdx) => (
                <div key={gIdx} className="mt-1">
                  <div className="cane-map-tree-row w-full px-3 py-1.5 flex items-center gap-2">
                    <Skeleton className="size-3.5 shrink-0" rounded="sm" />
                    <Skeleton className="size-4 shrink-0" rounded="sm" />
                    <Skeleton className="h-3.5" style={{ width: group.folderW }} />
                    <Skeleton className="ml-auto h-3 w-6 shrink-0" rounded="full" />
                  </div>
                  <div className="space-y-0.5">
                    {group.rows.map((rowW, rIdx) => (
                      <div key={rIdx} className="cane-map-tree-row pl-8 pr-3 py-1.5 flex items-center gap-2">
                        <Skeleton rounded="full" className="size-2.5 shrink-0" />
                        <Skeleton className="h-3" style={{ width: rowW }} />
                        <Skeleton className="ml-auto h-3 w-11 shrink-0" />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : isLoading && fieldsCount === 0 ? (
            <div role="status" aria-busy="true" className="min-h-[200px]">
              <span className="sr-only">Loading planting fields…</span>
            </div>
          ) : loadError && fieldsCount === 0 ? (
            <div role="alert" className="px-3 py-6 text-center space-y-2">
              <p className="text-xs font-semibold text-[var(--harvest-ink)]">
                Couldn’t load planting fields
              </p>
              <p className="text-[11px] text-[var(--harvest-muted)] break-words">
                {loadError || 'Check your connection and try again.'}
              </p>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-3 text-xs font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry
                </button>
              )}
            </div>
          ) : groupedByHacienda.length === 0 ? (
            <div className="px-3 py-6 text-center space-y-2 text-[var(--harvest-muted)]">
              <p className="text-xs">
                {fieldsCount === 0 ? 'No planting fields yet.' : 'No fields match this filter.'}
              </p>
              {sidebarSearch && (
                <button
                  type="button"
                  onClick={() => onSidebarSearchChange?.('')}
                  className="inline-flex min-h-8 items-center rounded-lg border border-[var(--cr-border)] px-2.5 text-[11px] font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] cursor-pointer"
                >
                  Clear filter
                </button>
              )}
            </div>
          ) : (
            groupedByHacienda.map((group) => {
              const groupKey = group.key || group.name;
              const expanded = openGroups[groupKey] !== false;
              const allFolderHidden =
                group.fields.length > 0 &&
                group.fields.every((f) => hiddenFieldSet?.has(String(f.id)));
              const hasSubgroups = Array.isArray(group.subgroups) && group.subgroups.length > 0;
              const folderIconClass = group.isNeedsReview
                ? 'w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0'
                : 'w-4 h-4 text-emerald-600 dark:text-emerald-500 shrink-0';

              return (
                <div key={groupKey} className="mb-0.5">
                  <div
                    onMouseEnter={() => onHoverFolder?.(group.fields)}
                    onMouseLeave={() => onHoverFolder?.(null)}
                    className="cane-map-tree-row w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--harvest-track)] font-bold text-[var(--harvest-ink)] text-left group"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onToggleGroup?.(groupKey, expanded);
                        if (!expanded) onFocusFolder?.(group.fields);
                      }}
                      title={`${group.name} (${group.fields.length} ${group.fields.length === 1 ? 'field' : 'fields'} · ${Number(group.totalHa || 0).toFixed(2)} ha)`}
                      aria-expanded={expanded}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] rounded"
                    >
                      {expanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[var(--harvest-muted)] shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[var(--harvest-muted)] shrink-0" aria-hidden="true" />
                      )}
                      {expanded ? (
                        <FolderOpen className={folderIconClass} aria-hidden="true" />
                      ) : (
                        <Folder className={folderIconClass} aria-hidden="true" />
                      )}
                      <span
                        className={
                          'truncate flex-1 ' + (allFolderHidden ? 'opacity-45 line-through' : '')
                        }
                      >
                        {group.name}
                      </span>
                    </button>

                    <span className="text-[10px] font-mono text-[var(--harvest-muted)] shrink-0 tabular-nums">
                      {group.fields.length} · {Number(group.totalHa || 0).toFixed(1)} ha
                    </span>

                    {onToggleHideFolder && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleHideFolder(group.fields, !allFolderHidden);
                        }}
                        aria-label={
                          allFolderHidden
                            ? `Show ${group.name} fields on map`
                            : `Hide ${group.name} fields on map`
                        }
                        title={
                          allFolderHidden
                            ? 'Show folder fields on map'
                            : 'Hide folder fields on map'
                        }
                        className={
                          'p-1 rounded transition-opacity cursor-pointer shrink-0 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] ' +
                          (allFolderHidden
                            ? 'opacity-100 text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]'
                            : 'cane-sidebar-action opacity-60 lg:opacity-0 lg:group-hover:opacity-100 text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]')
                        }
                      >
                        {allFolderHidden ? (
                          <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>

                  {expanded && hasSubgroups && (
                    <div className="pl-4 pr-1 space-y-0.5 mt-0.5 pb-1">
                      {group.subgroups.map((sub) => {
                        const subKey = sub.key || `${groupKey}|${sub.name}`;
                        const subExpanded = openGroups[subKey] !== false;
                        const allSubHidden =
                          sub.fields.length > 0 &&
                          sub.fields.every((f) => hiddenFieldSet?.has(String(f.id)));
                        return (
                          <div key={subKey} className="mb-0.5">
                            <div
                              onMouseEnter={() => onHoverFolder?.(sub.fields)}
                              onMouseLeave={() => onHoverFolder?.(null)}
                              className="cane-map-tree-row w-full px-2.5 py-1 flex items-center gap-1.5 hover:bg-[var(--harvest-track)] rounded-lg font-semibold text-[var(--harvest-ink)] text-left group"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  onToggleGroup?.(subKey, subExpanded);
                                  if (!subExpanded) onFocusFolder?.(sub.fields);
                                }}
                                title={`${group.name} · ${sub.name} (${sub.fields.length} ${sub.fields.length === 1 ? 'field' : 'fields'} · ${Number(sub.totalHa || 0).toFixed(2)} ha)`}
                                aria-expanded={subExpanded}
                                className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] rounded"
                              >
                                {subExpanded ? (
                                  <ChevronDown className="w-3 h-3 text-[var(--harvest-muted)] shrink-0" aria-hidden="true" />
                                ) : (
                                  <ChevronRight className="w-3 h-3 text-[var(--harvest-muted)] shrink-0" aria-hidden="true" />
                                )}
                                {subExpanded ? (
                                  <FolderOpen className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                                ) : (
                                  <Folder className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                                )}
                                <span
                                  className={
                                    'truncate flex-1 text-xs ' +
                                    (allSubHidden ? 'opacity-45 line-through' : '')
                                  }
                                >
                                  {sub.name}
                                </span>
                              </button>
                              <span className="text-[10px] font-mono text-[var(--harvest-muted)] shrink-0 tabular-nums">
                                {sub.fields.length} · {Number(sub.totalHa || 0).toFixed(1)} ha
                              </span>
                              {onToggleHideFolder && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleHideFolder(sub.fields, !allSubHidden);
                                  }}
                                  aria-label={
                                    allSubHidden
                                      ? `Show ${sub.name} fields on map`
                                      : `Hide ${sub.name} fields on map`
                                  }
                                  title={
                                    allSubHidden
                                      ? 'Show barangay fields on map'
                                      : 'Hide barangay fields on map'
                                  }
                                  className={
                                    'p-1 rounded transition-opacity cursor-pointer shrink-0 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] ' +
                                    (allSubHidden
                                      ? 'opacity-100 text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]'
                                      : 'cane-sidebar-action opacity-60 lg:opacity-0 lg:group-hover:opacity-100 text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]')
                                  }
                                >
                                  {allSubHidden ? (
                                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                  )}
                                </button>
                              )}
                            </div>
                            {subExpanded && (
                              <div className="pl-4 pr-1 space-y-0.5 mt-0.5 pb-1">
                                {sub.fields.map(renderFieldRow)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {expanded && !hasSubgroups && (
                    <div className="pl-5 pr-2 space-y-0.5 mt-0.5 pb-1">
                      {group.fields.map(renderFieldRow)}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export function PlantingDesktopSidebar({
  isOpen = true,
  width = 330,
  isResizing = false,
  onStartResize,
  onResetWidth,
  onToggleOpen,
  children,
}) {
  return (
    <aside
      aria-label="Field polygons and KML tree"
      style={{
        width: isOpen ? `${width}px` : '0px',
        transition: isResizing ? 'none' : 'width 200ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      className={
        'relative z-[420] h-full bg-[var(--harvest-surface)] flex flex-col shrink-0 select-none ' +
        (isOpen ? 'border-r border-[var(--cr-border)]' : 'border-r-0')
      }
    >
      {isOpen && children}

      {/* Draggable vertical resize splitter bar */}
      {isOpen && (
        <div
          onMouseDown={onStartResize}
          onTouchStart={onStartResize}
          onDoubleClick={onResetWidth}
          title="Drag left or right to resize panel • Double-click to reset width"
          className={
            'absolute top-0 -right-1.5 bottom-0 w-3 z-[455] cursor-col-resize group hidden lg:flex items-center justify-center transition-colors ' +
            (isResizing ? 'bg-emerald-500/30' : 'hover:bg-emerald-500/20')
          }
        >
          <div
            className={
              'w-[2px] h-full transition-colors ' +
              (isResizing
                ? 'bg-emerald-600'
                : 'bg-transparent group-hover:bg-emerald-500')
            }
          />
        </div>
      )}

      {/* Protruding collapse / expand handle tab */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-label={isOpen ? 'Collapse side panel' : 'Open side panel'}
        title={isOpen ? 'Collapse side panel' : 'Open side panel'}
        className="absolute top-1/2 -right-7 -translate-y-1/2 z-[460] w-7 h-16 bg-[var(--harvest-surface)] border border-l-0 border-[var(--cr-border)] rounded-r-xl shadow-md flex items-center justify-center gap-0.5 text-[var(--harvest-muted)] hover:text-[var(--harvest-teal)] hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] transition-colors cursor-pointer"
      >
        <GripVertical
          onMouseDown={(e) => {
            if (isOpen) onStartResize?.(e);
          }}
          className="hidden lg:block w-3 h-4 text-[var(--harvest-muted)] cursor-col-resize"
          aria-hidden="true"
        />
        {isOpen ? (
          <ChevronLeft className="w-4 h-4 lg:-ml-1" aria-hidden="true" />
        ) : (
          <ChevronRight className="w-4 h-4 lg:-ml-1" aria-hidden="true" />
        )}
      </button>
    </aside>
  );
}

export function PlantingMobileSheet({
  isPhone = false,
  sheetHeight = 64,
  sheetDragH = null,
  sheetSnap = 'peek',
  sheetSnapPoints = [],
  showSheetBody = false,
  fieldsCount = 0,
  onSetSnap,
  onStartDrag,
  onMoveDrag,
  onFinishDrag,
  overlayEvents,
  children,
}) {
  return (
    <div
      {...overlayEvents}
      role={isPhone ? 'dialog' : undefined}
      aria-label={isPhone ? 'Field polygons' : undefined}
      style={{
        height: `${sheetHeight}px`,
        transition: isPhone
          ? undefined
          : sheetDragH != null
            ? 'none'
            : 'height 240ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      className={
        'cane-map-sheet flex flex-col rounded-t-3xl border-t overflow-hidden ' +
        (isPhone
          ? 'relative w-full shrink-0 border-[var(--harvest-divider)] bg-[var(--harvest-surface)] shadow-[var(--cane-map-shadow)]'
          : 'absolute inset-x-0 bottom-0 z-[430] bg-[var(--harvest-surface)] border-[var(--cr-border)] shadow-[0_-8px_30px_rgba(0,0,0,0.25)]')
      }
    >
      <div
        role="button"
        tabIndex={0}
        aria-label={
          showSheetBody ? 'Collapse the polygon list or drag to resize' : 'Open the polygon list'
        }
        aria-expanded={isPhone ? showSheetBody : undefined}
        onPointerDown={onStartDrag}
        onPointerMove={onMoveDrag}
        onPointerUp={(e) => onFinishDrag?.(e, false)}
        onPointerCancel={(e) => onFinishDrag?.(e, true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSetSnap?.((cur) => (cur === 'peek' ? 'half' : 'peek'));
          } else if (isPhone && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
            e.preventDefault();
            const current = sheetSnapPoints.findIndex(([name]) => name === sheetSnap);
            const next = {
              ArrowUp: current + 1,
              ArrowDown: current - 1,
              Home: 0,
              End: sheetSnapPoints.length - 1,
            }[e.key];
            const clamped = Math.max(0, Math.min(sheetSnapPoints.length - 1, next));
            if (sheetSnapPoints[clamped]) onSetSnap?.(sheetSnapPoints[clamped][0]);
          }
        }}
        className="cane-map-sheet-handle relative min-h-8 shrink-0 touch-none select-none cursor-grab active:cursor-grabbing focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
      >
        <div className="flex justify-center pt-2.5 pb-2">
          <span className="block w-10 h-1.5 rounded-full bg-[var(--cr-border)]" />
        </div>
        {showSheetBody ? (
          <span className="absolute right-[max(1rem,env(safe-area-inset-right,0px))] top-1/2 -translate-y-1/2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--harvest-ink)]">
            Collapse <ChevronDown className="w-4 h-4" aria-hidden="true" />
          </span>
        ) : (
          <div className="px-4 pb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Layers className="w-4 h-4 text-[var(--harvest-teal)] shrink-0" aria-hidden="true" />
              <span className="text-sm font-extrabold text-[var(--harvest-ink)] truncate">
                Field polygons
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 tabular-nums">
                {fieldsCount.toLocaleString()} {fieldsCount === 1 ? 'item' : 'items'}
              </span>
              <ChevronDown className="w-4 h-4 text-[var(--harvest-muted)] rotate-180" aria-hidden="true" />
            </div>
          </div>
        )}
      </div>

      {showSheetBody && (
        <div className="relative flex-1 min-h-0">
          <div className="absolute inset-0">{children}</div>
        </div>
      )}
    </div>
  );
}


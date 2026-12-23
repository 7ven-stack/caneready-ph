import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Plus,
  Trash2,
} from 'lucide-react';

export default React.memo(function PlantingKmlTreeSection({
  features = [],
  activeFeatureId = null,
  hiddenKmlSet,
  isReadOnly = false,
  isBusy = false,
  onSelectFeature,
  onClearAll,
  onRegisterSingle,
  onRegisterFolder,
  onToggleHideFeature,
  onToggleHideFolder,
}) {
  const [openFolders, setOpenFolders] = useState({});

  const grouped = useMemo(() => {
    const map = new Map();
    for (const feat of features) {
      const folder = String(feat.folder || '').trim() || 'Imported KML';
      if (!map.has(folder)) map.set(folder, []);
      map.get(folder).push(feat);
    }
    return Array.from(map.entries());
  }, [features]);

  if (features.length === 0) return null;

  return (
    <div className="pb-2 mb-1">
      <div className="px-3 py-1.5 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
        <span className="truncate">Imported KML Layers ({features.length.toLocaleString()})</span>
        {onClearAll && (
          <button
            type="button"
            disabled={isBusy}
            onClick={onClearAll}
            className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-40"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>Clear KML</span>
          </button>
        )}
      </div>

      {grouped.map(([folderName, feats]) => {
        const expanded = openFolders[folderName] !== false;
        const allHidden =
          feats.length > 0 && feats.every((f) => hiddenKmlSet?.has(String(f.id)));

        return (
          <div key={folderName} className="mb-0.5">
            <div className="cane-map-tree-row w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--harvest-track)] font-bold text-[var(--harvest-ink)] text-left group">
              <button
                type="button"
                onClick={() =>
                  setOpenFolders((prev) => ({ ...prev, [folderName]: !expanded }))
                }
                title={`${folderName} (${feats.length} ${feats.length === 1 ? 'plot' : 'plots'})`}
                aria-expanded={expanded}
                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
              >
                {expanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--harvest-muted)] shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--harvest-muted)] shrink-0" aria-hidden="true" />
                )}
                {expanded ? (
                  <FolderOpen className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                ) : (
                  <Folder className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                )}
                <span className={'truncate flex-1 ' + (allHidden ? 'opacity-45 line-through' : '')}>
                  {folderName}
                </span>
              </button>

              <span className="text-[10px] font-mono text-[var(--harvest-muted)] shrink-0 tabular-nums">
                {feats.length}
              </span>

              {!isReadOnly && onRegisterFolder && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRegisterFolder(folderName, feats);
                  }}
                  title={`Register all ${feats.length} plot(s) in "${folderName}" as planting fields`}
                  aria-label={`Register all ${feats.length} plots in ${folderName}`}
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-40 shrink-0"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  <span>All</span>
                </button>
              )}

              {onToggleHideFolder && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleHideFolder(feats, !allHidden);
                  }}
                  title={allHidden ? 'Show folder on map' : 'Hide folder on map'}
                  aria-label={allHidden ? `Show ${folderName} on map` : `Hide ${folderName} on map`}
                  className="p-1 rounded text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] cursor-pointer shrink-0"
                >
                  {allHidden ? (
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>

            {expanded && (
              <div className="pl-5 pr-2 space-y-0.5 mt-0.5 pb-1">
                {feats.map((feat) => {
                  const isActive = String(activeFeatureId) === String(feat.id);
                  const isHidden = Boolean(hiddenKmlSet?.has(String(feat.id)));
                  return (
                    <div
                      key={feat.id}
                      className={
                        'cane-map-tree-row group w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors ' +
                        (isActive
                          ? 'bg-sky-700 text-white font-bold'
                          : 'hover:bg-[var(--harvest-track)] text-[var(--harvest-ink)]')
                      }
                    >
                      <button
                        type="button"
                        onClick={() => onSelectFeature?.(feat)}
                        className={
                          'flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer ' +
                          (isHidden ? 'opacity-45' : '')
                        }
                      >
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0 rounded-xs border border-sky-400 bg-sky-500/40"
                        />
                        <span className={'truncate text-xs font-semibold ' + (isHidden ? 'line-through' : '')}>
                          {feat.name}
                        </span>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={
                            'text-[10.5px] font-mono tabular-nums ' +
                            (isActive ? 'text-white/90' : 'text-[var(--harvest-muted)]')
                          }
                        >
                          {Number(feat.areaHa || 0).toFixed(2)} ha
                        </span>

                        {!isReadOnly && onRegisterSingle && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={(e) => {
                              e.stopPropagation();
                              onRegisterSingle(feat);
                            }}
                            title={`Register "${feat.name}" (${Number(feat.areaHa || 0).toFixed(2)} ha) as planting field`}
                            aria-label={`Register ${feat.name} as planting field`}
                            className={
                              'p-1 rounded transition-colors cursor-pointer disabled:opacity-40 ' +
                              (isActive
                                ? 'bg-white/20 text-white hover:bg-white/30'
                                : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15')
                            }
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}

                        {onToggleHideFeature && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleHideFeature(feat);
                            }}
                            title={isHidden ? 'Show KML plot' : 'Hide KML plot'}
                            aria-label={isHidden ? `Show ${feat.name}` : `Hide ${feat.name}`}
                            className={
                              'p-1 rounded cursor-pointer ' +
                              (isActive
                                ? 'text-white/85 hover:text-white'
                                : 'text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]')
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
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});


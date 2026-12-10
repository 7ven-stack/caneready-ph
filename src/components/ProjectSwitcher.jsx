import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sprout,
  X,
} from 'lucide-react';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';

export default function ProjectSwitcher({
  projects = [],
  activeProjectId = null,
  activeProject = null,
  isReadOnly = false,
  isLoading = false,
  loadError = '',
  showArchived = false,
  onToggleShowArchived,
  onRetryLoad,
  onSelectProject,
  onOpenNewProject,
  onRenameProject,
  onArchiveProject,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [openMenuId, setOpenMenuId] = useState(null);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const searchInputRef = useRef(null);
  const popoverId = useId();

  const showSkeleton = useDelayedSkeleton(isLoading && projects.length === 0);

  useEffect(() => {
    if (!isOpen) {
      setOpenMenuId(null);
      setQuery('');
      return undefined;
    }

    const frame = requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    });

    const handlePointerDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }));
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const normalizedQuery = query.trim().toLowerCase();

  const showHarvestItem = useMemo(() => {
    if (!normalizedQuery) return true;
    return (
      'hpco harvest profile'.includes(normalizedQuery) ||
      'harvest profile'.includes(normalizedQuery) ||
      'default'.includes(normalizedQuery)
    );
  }, [normalizedQuery]);

  const { activeProjects, archivedProjects } = useMemo(() => {
    const active = [];
    const archived = [];
    for (const project of projects) {
      if (normalizedQuery) {
        const hay = `${project.name || ''} ${project.description || ''}`.toLowerCase();
        if (!hay.includes(normalizedQuery)) continue;
      }
      if (project.archivedAt) {
        if (showArchived) archived.push(project);
      } else {
        active.push(project);
      }
    }
    return { activeProjects: active, archivedProjects: archived };
  }, [projects, normalizedQuery, showArchived]);

  const activeLabel = activeProject ? activeProject.name : 'Harvest Profile';
  const isPlantingActive = Boolean(activeProjectId && activeProject);

  const handleSelect = (projectId) => {
    setIsOpen(false);
    setOpenMenuId(null);
    onSelectProject?.(projectId);
  };

  return (
    <div ref={containerRef} className="relative min-w-0 max-w-[138px] sm:max-w-[185px] md:max-w-[220px]">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={popoverId}
        aria-label={`Active project: ${activeLabel}. Switch map project.`}
        title={activeLabel}
        onClick={() => setIsOpen((prev) => !prev)}
        className={
          'inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border px-2 sm:px-2.5 text-xs font-semibold transition-colors cursor-pointer ' +
          'border-[var(--cr-border)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] ' +
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)]'
        }
      >
        {isPlantingActive ? (
          <Sprout className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
        ) : (
          <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-teal)]" aria-hidden="true" />
        )}
        <span className="min-w-0 truncate">{activeLabel}</span>
        <ChevronDown
          className={
            'h-3.5 w-3.5 shrink-0 text-[var(--harvest-muted)] motion-safe:transition-transform ' +
            (isOpen ? 'rotate-180' : '')
          }
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Switch map project"
          className="fixed sm:absolute left-2 right-2 sm:left-0 sm:right-auto top-[3.75rem] sm:top-full sm:mt-2 z-50 sm:w-[312px] rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-xl overflow-hidden"
        >
          {/* Search box */}
          <div className="p-2.5 border-b border-[var(--cr-border)]">
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--harvest-muted)]"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search projects…"
                aria-label="Search projects"
                className="w-full min-h-9 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)] pl-8 pr-8 text-xs text-[var(--harvest-ink)] placeholder:text-[var(--harvest-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear project search"
                  onClick={() => setQuery('')}
                  className="absolute right-1.5 inline-flex h-6 w-6 items-center justify-center rounded text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Project list */}
          <div className="max-h-[min(60dvh,320px)] overflow-y-auto p-1.5 space-y-1">
            {showHarvestItem && (
              <button
                type="button"
                onClick={() => handleSelect(null)}
                aria-current={!activeProjectId ? 'true' : undefined}
                className={
                  'w-full min-h-10 flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ' +
                  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] ' +
                  (!activeProjectId
                    ? 'bg-[var(--harvest-selected)] text-[var(--harvest-ink)] font-semibold'
                    : 'hover:bg-[var(--harvest-track)] text-[var(--harvest-ink)]')
                }
              >
                <Layers className="h-4 w-4 shrink-0 text-[var(--harvest-teal)]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">HPCO Harvest Profile</div>
                  <div className="truncate text-[10.5px] text-[var(--harvest-muted)]">
                    Default harvest schedule &amp; lots
                  </div>
                </div>
                {!activeProjectId && (
                  <Check className="h-4 w-4 shrink-0 text-[var(--harvest-teal)]" aria-hidden="true" />
                )}
              </button>
            )}

            <div className="px-2 pt-2 pb-1 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
              <span>Planting Projects</span>
              <label className="inline-flex items-center gap-1.5 font-medium normal-case tracking-normal cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => onToggleShowArchived?.(e.target.checked)}
                  className="h-3.5 w-3.5 rounded cursor-pointer"
                />
                <span>Show archived</span>
              </label>
            </div>

            {showSkeleton ? (
              <div role="status" aria-label="Loading planting projects" className="space-y-1.5 px-2 py-1.5">
                <span className="sr-only">Loading planting projects…</span>
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="flex items-center gap-2 py-1">
                    <Skeleton className="size-4 shrink-0" rounded="sm" />
                    <Skeleton className="h-3.5 flex-1" />
                    <Skeleton className="h-4 w-12 shrink-0" rounded="full" />
                  </div>
                ))}
              </div>
            ) : loadError && activeProjects.length === 0 && archivedProjects.length === 0 ? (
              <div role="alert" className="rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)] p-3 text-center space-y-2">
                <p className="text-xs font-medium text-[var(--harvest-ink)]">
                  Couldn’t load planting projects
                </p>
                <p className="text-[11px] text-[var(--harvest-muted)]">{loadError}</p>
                {onRetryLoad && (
                  <button
                    type="button"
                    onClick={onRetryLoad}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-md bg-[var(--harvest-primary-solid)] px-3 py-1 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            ) : activeProjects.length === 0 && archivedProjects.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-xs text-[var(--harvest-muted)]">
                {normalizedQuery ? 'No projects match your search.' : 'No planting projects yet.'}
              </p>
            ) : (
              <>
                {activeProjects.map((project) => {
                  const isSelected = String(activeProjectId) === String(project.id);
                  const isMenuOpen = openMenuId === project.id;
                  return (
                    <div key={project.id} className="relative">
                      <div
                        className={
                          'flex items-center gap-1 rounded-lg transition-colors ' +
                          (isSelected
                            ? 'bg-[var(--harvest-selected)]'
                            : 'hover:bg-[var(--harvest-track)]')
                        }
                      >
                        <button
                          type="button"
                          onClick={() => handleSelect(project.id)}
                          aria-current={isSelected ? 'true' : undefined}
                          className="min-h-10 min-w-0 flex-1 flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                        >
                          <Sprout
                            className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400"
                            aria-hidden="true"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate font-semibold text-[var(--harvest-ink)]">
                                {project.name}
                              </span>
                              <span className="shrink-0 rounded-full border border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950/70 px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-teal-800 dark:text-teal-200">
                                Planting
                              </span>
                            </div>
                            {project.description && (
                              <div className="truncate text-[10.5px] text-[var(--harvest-muted)]">
                                {project.description}
                              </div>
                            )}
                          </div>
                          {isSelected && (
                            <Check className="h-4 w-4 shrink-0 text-[var(--harvest-teal)]" aria-hidden="true" />
                          )}
                        </button>

                        {!isReadOnly && (
                          <button
                            type="button"
                            aria-label={`Project actions for ${project.name}`}
                            aria-expanded={isMenuOpen}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId((prev) => (prev === project.id ? null : project.id));
                            }}
                            className="mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--harvest-muted)] hover:bg-[var(--harvest-surface)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                          >
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      {!isReadOnly && isMenuOpen && (
                        <div className="mt-1 mb-1 ml-8 mr-1 flex items-center gap-1.5 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)] p-1 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setIsOpen(false);
                              onRenameProject?.(project);
                            }}
                            className="flex-1 inline-flex min-h-8 items-center justify-center gap-1 rounded-md px-2 font-medium text-[var(--harvest-ink)] hover:bg-[var(--harvest-surface)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>Rename</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setIsOpen(false);
                              onArchiveProject?.(project);
                            }}
                            className="flex-1 inline-flex min-h-8 items-center justify-center gap-1 rounded-md px-2 font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                          >
                            <Archive className="h-3 w-3" aria-hidden="true" />
                            <span>Archive</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}

                {archivedProjects.length > 0 && (
                  <div className="pt-1 space-y-1">
                    {archivedProjects.map((project) => (
                      <div
                        key={project.id}
                        aria-disabled="true"
                        className="flex min-h-9 items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs opacity-65"
                      >
                        <Archive className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-muted)]" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate text-[var(--harvest-muted)]">
                          {project.name}
                        </span>
                        <span className="shrink-0 rounded-full border border-[var(--cr-border)] bg-[var(--harvest-track)] px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-[var(--harvest-muted)]">
                          Archived
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Admin-only footer */}
          {!isReadOnly && (
            <div className="border-t border-[var(--cr-border)] bg-[var(--harvest-canvas)]/60 p-2">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenNewProject?.();
                }}
                className="w-full min-h-10 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-3 py-2 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)] transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>New Map Project</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}


import React from 'react';
import { AlertCircle, ArrowLeft, RefreshCw, Sprout } from 'lucide-react';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';

export default function PlantingPlaceholderPanel({
  project,
  fieldCount = 0,
  viewMode = 'map',
  isLoading = false,
  loadError = '',
  onRetry,
  onBackToHarvest,
}) {
  const showSkeleton = useDelayedSkeleton(isLoading && fieldCount === 0);

  if (showSkeleton) {
    return (
      <main
        role="status"
        aria-busy="true"
        aria-label="Loading planting project"
        className="flex-1 min-h-0 w-full flex items-center justify-center p-4 sm:p-6 bg-[var(--harvest-canvas)]"
      >
        <span className="sr-only">Loading planting project…</span>
        <div className="harvest-table-card w-full max-w-lg p-6 sm:p-8 space-y-4">
          <div className="flex items-center gap-3">
            <Skeleton className="size-11 shrink-0" rounded="xl" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-44 max-w-full" />
              <Skeleton className="h-3 w-28" />
            </div>
          </div>
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-3/4" />
          <div className="pt-2 flex gap-2">
            <Skeleton className="h-9 w-36" rounded="lg" />
          </div>
        </div>
      </main>
    );
  }

  if (isLoading && fieldCount === 0) {
    return (
      <main
        role="status"
        aria-busy="true"
        className="flex-1 min-h-0 w-full flex items-center justify-center p-4 sm:p-6 bg-[var(--harvest-canvas)]"
      >
        <span className="sr-only">Loading planting project…</span>
      </main>
    );
  }

  if (loadError && fieldCount === 0) {
    return (
      <main className="flex-1 min-h-0 w-full flex items-center justify-center p-4 sm:p-6 bg-[var(--harvest-canvas)]">
        <div
          role="alert"
          className="harvest-table-card w-full max-w-md p-6 sm:p-8 text-center space-y-3"
        >
          <div className="mx-auto grid size-12 place-items-center rounded-full bg-[var(--harvest-track)] text-amber-600 dark:text-amber-400">
            <AlertCircle className="size-6" aria-hidden="true" />
          </div>
          <h2 className="text-base font-bold text-[var(--harvest-ink)]">
            Couldn’t load planting fields
          </h2>
          <p className="text-xs text-[var(--harvest-muted)]">{loadError}</p>
          <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-4 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
            {onBackToHarvest && (
              <button
                type="button"
                onClick={onBackToHarvest}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-4 text-xs font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back to Harvest Profile</span>
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }

  const countLabel = `${fieldCount} ${fieldCount === 1 ? 'field' : 'fields'}`;
  const tabLabel =
    viewMode === 'table' ? 'Table' : viewMode === 'analytics' ? 'Analytics' : 'Map';

  return (
    <main className="flex-1 min-h-0 w-full flex items-center justify-center p-4 sm:p-6 bg-[var(--harvest-canvas)] text-[var(--harvest-ink)]">
      <section
        aria-label={`Planting project ${project?.name || ''}`}
        className="harvest-table-card w-full max-w-lg p-6 sm:p-8 space-y-4"
      >
        <div className="flex items-start gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300">
            <Sprout className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold leading-snug break-words">
                {project?.name || 'Planting Project'}
              </h2>
              <span className="rounded-full border border-teal-300 dark:border-teal-700 bg-teal-50 dark:bg-teal-950/70 px-2 py-0.5 text-[10px] font-semibold text-teal-800 dark:text-teal-200">
                Planting
              </span>
            </div>
            <p className="mt-1 text-xs font-medium text-[var(--harvest-muted)] tabular-nums">
              {countLabel} · {tabLabel} view
            </p>
          </div>
        </div>

        {project?.description && (
          <p className="text-xs leading-relaxed text-[var(--harvest-muted)]">
            {project.description}
          </p>
        )}

        <div className="rounded-xl border border-dashed border-[var(--cr-border)] bg-[var(--harvest-canvas)]/75 px-4 py-5 text-center space-y-1">
          <p className="text-sm font-semibold text-[var(--harvest-ink)]">
            Planting map coming next
          </p>
          <p className="text-xs text-[var(--harvest-muted)]">
            This planting workspace is isolated from harvest lots, KPIs, and harvest reminders.
          </p>
        </div>

        {onBackToHarvest && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onBackToHarvest}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-3.5 text-xs font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Harvest Profile</span>
            </button>
          </div>
        )}
      </section>
    </main>
  );
}


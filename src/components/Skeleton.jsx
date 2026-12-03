import React, { useEffect, useRef, useState } from 'react';

const ROUNDED_CLASS = {
  none: 'rounded-none',
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  full: 'rounded-full',
};

/**
 * Delays showing a skeleton by ~150ms so quick loads never flash, and once shown
 * keeps it visible for at least ~300ms to avoid jarring flicker.
 */
export function useDelayedSkeleton(isLoading, { delayMs = 150, minVisibleMs = 300 } = {}) {
  const [visible, setVisible] = useState(false);
  const shownAtRef = useRef(0);
  const timerRef = useRef(null);

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (isLoading) {
      if (visible) return undefined;
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        shownAtRef.current = Date.now();
        setVisible(true);
      }, delayMs);
    } else if (visible) {
      const elapsed = Date.now() - shownAtRef.current;
      const remaining = Math.max(0, minVisibleMs - elapsed);
      if (remaining === 0) {
        setVisible(false);
      } else {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setVisible(false);
        }, remaining);
      }
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isLoading, visible, delayMs, minVisibleMs]);

  return visible;
}

/**
 * Reusable theme-tokenized skeleton block with a slow transform/opacity shimmer.
 * Respects light/dark theme tokens and disables motion under prefers-reduced-motion.
 */
export default function Skeleton({
  className = '',
  rounded = 'md',
  as: Component = 'span',
  style,
  ...rest
}) {
  const radiusClass = ROUNDED_CLASS[rounded] ?? ROUNDED_CLASS.md;
  return (
    <Component
      aria-hidden="true"
      style={style}
      className={`cr-skeleton block ${radiusClass}${className ? ` ${className}` : ''}`}
      {...rest}
    />
  );
}

/**
 * Full-page app-shell skeleton matching Navbar (h-14) + workspace layout.
 */
export function AppShellSkeleton({ label = 'Loading harvest profile…' }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="cr-skeleton-delayed min-h-dvh flex flex-col bg-[var(--harvest-canvas)] text-[var(--harvest-ink)]"
    >
      <span className="sr-only">{label}</span>

      {/* Header bar matching Navbar h-14 */}
      <header className="sticky top-0 z-40 h-14 shrink-0 flex items-center border-b border-[var(--cr-border)] bg-[var(--harvest-surface)]">
        <div className="max-w-[1920px] w-full mx-auto px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Skeleton className="size-10 shrink-0" rounded="xl" />
            <Skeleton className="h-5 w-24 md:hidden" />
            <div className="hidden md:flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="hidden xl:block h-4 w-20" rounded="full" />
              </div>
              <Skeleton className="h-2.5 w-64" />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center gap-1 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-canvas)] p-1">
              <Skeleton className="size-8" rounded="lg" />
              <Skeleton className="size-8" rounded="lg" />
              <Skeleton className="size-8" rounded="lg" />
            </div>
            <Skeleton className="size-9" rounded="lg" />
            <Skeleton className="size-9" rounded="lg" />
            <Skeleton className="hidden sm:block size-9" rounded="lg" />
          </div>
        </div>
      </header>

      {/* Workspace content placeholder matching Table screen rhythm */}
      <main className="flex-1 min-h-0 max-w-[1560px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 flex flex-col gap-3.5">
        <div className="harvest-table-card overflow-hidden">
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 divide-x divide-[var(--harvest-divider)]">
            {Array.from({ length: 7 }).map((_, idx) => (
              <div
                key={idx}
                className={
                  'min-h-[88px] px-3.5 py-3 flex flex-col justify-between gap-2.5 ' +
                  (idx >= 2 ? 'hidden sm:flex ' : '') +
                  (idx >= 4 ? 'sm:hidden xl:flex' : '')
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-9" rounded="full" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <Skeleton className="h-6 w-12" />
                  <Skeleton className="h-3 w-14" />
                </div>
              </div>
            ))}
          </div>
          <div className="border-t border-[var(--cr-border)] px-4 py-2.5 hidden md:flex items-center gap-4">
            <Skeleton className="h-3 w-32 shrink-0" />
            <Skeleton className="h-2.5 flex-1" rounded="full" />
          </div>
        </div>

        <div className="harvest-table-card px-3.5 py-2.5 flex flex-wrap items-center gap-2.5">
          <Skeleton className="h-9 w-56 max-w-full" rounded="lg" />
          <Skeleton className="h-9 w-32" rounded="lg" />
          <Skeleton className="hidden sm:block h-9 w-32" rounded="lg" />
          <Skeleton className="ml-auto h-9 w-24" rounded="lg" />
        </div>

        <div className="harvest-table-card flex-1 min-h-[320px] overflow-hidden divide-y divide-[var(--harvest-divider)]">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div key={idx} className="grid grid-cols-2 md:grid-cols-6 items-center gap-4 px-4 h-12">
              <div className="col-span-2 space-y-1.5">
                <Skeleton className="h-3.5 w-36 max-w-full" />
                <Skeleton className="h-2.5 w-24" />
              </div>
              <Skeleton className="hidden md:block h-3.5 w-28" />
              <Skeleton className="hidden md:block h-3.5 w-16" />
              <Skeleton className="hidden md:block h-2 w-24" rounded="full" />
              <div className="flex justify-end md:justify-start">
                <Skeleton className="h-6 w-20" rounded="full" />
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

/**
 * Map tab Suspense skeleton matching ParcelMapView desktop sidebar (330px) + map canvas,
 * and full-width map canvas on mobile widths.
 */
export function MapViewSkeleton({ label = 'Loading map…' }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="cr-skeleton-delayed flex-1 min-h-0 w-full flex overflow-hidden bg-[var(--harvest-canvas)]"
    >
      <span className="sr-only">{label}</span>

      {/* Desktop sidebar lot tree skeleton (matches default 330px panelWidth) */}
      <aside
        aria-hidden="true"
        className="hidden lg:flex lg:w-[330px] shrink-0 flex-col border-r border-[var(--cr-border)] bg-[var(--harvest-surface)] overflow-hidden"
      >
        <div className="p-3 border-b border-[var(--cr-border)] space-y-2">
          <Skeleton className="h-9 w-full" rounded="lg" />
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-3 w-12" />
          </div>
        </div>

        <div className="flex-1 overflow-hidden py-2">
          <div className="px-3 py-1.5 flex items-center justify-between">
            <Skeleton className="h-2.5 w-32" />
            <Skeleton className="h-2.5 w-10" />
          </div>
          {[
            { folderW: '54%', rows: ['66%', '52%', '72%', '48%'] },
            { folderW: '46%', rows: ['60%', '68%', '50%'] },
          ].map((group, gIdx) => (
            <div key={gIdx} className="mt-1">
              <div className="px-3 py-1.5 flex items-center gap-2">
                <Skeleton className="size-3.5 shrink-0" rounded="sm" />
                <Skeleton className="size-4 shrink-0" rounded="sm" />
                <Skeleton className="h-3.5" style={{ width: group.folderW }} />
                <Skeleton className="ml-auto h-3 w-6 shrink-0" rounded="full" />
              </div>
              <div className="space-y-0.5">
                {group.rows.map((rowW, rIdx) => (
                  <div key={rIdx} className="pl-8 pr-3 py-1.5 flex items-center gap-2">
                    <Skeleton rounded="full" className="size-2.5 shrink-0" />
                    <Skeleton className="h-3" style={{ width: rowW }} />
                    <Skeleton className="ml-auto h-3 w-11 shrink-0" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </aside>

      {/* Neutral map canvas block with floating toolbar and zoom control placeholders */}
      <div
        aria-hidden="true"
        className="relative flex-1 min-w-0 min-h-0 bg-[var(--harvest-header-bg)] overflow-hidden"
      >
        {/* Top-left floating toolbar placeholder */}
        <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] p-1.5 shadow-sm">
          <Skeleton className="size-8" rounded="lg" />
          <Skeleton className="size-8" rounded="lg" />
          <Skeleton className="hidden sm:block h-8 w-24" rounded="lg" />
        </div>

        {/* Top-right basemap / layer controls placeholder */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] p-1.5 shadow-sm">
          <Skeleton className="h-7 w-20" rounded="md" />
          <Skeleton className="hidden sm:block h-7 w-12" rounded="md" />
          <Skeleton className="hidden sm:block h-7 w-16" rounded="md" />
        </div>

        {/* Bottom-left legend pill placeholder */}
        <div className="absolute bottom-5 left-3 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-3 py-2 shadow-sm">
          <Skeleton className="h-3.5 w-24" />
        </div>

        {/* Bottom-right zoom controls placeholder */}
        <div className="absolute bottom-5 right-3 flex flex-col gap-1.5 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] p-1.5 shadow-sm">
          <Skeleton className="size-8" rounded="lg" />
          <Skeleton className="size-8" rounded="lg" />
          <Skeleton className="size-8" rounded="lg" />
        </div>
      </div>
    </div>
  );
}


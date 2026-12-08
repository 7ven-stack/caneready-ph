import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CircleMinus,
  Info,
  LoaderCircle,
  Merge,
  Pencil,
  Scissors,
  X,
} from 'lucide-react';

const MODE_CONFIG = {
  draw: {
    defaultIcon: Pencil,
    colorVar: 'var(--mode-draw)',
    bgVar: 'var(--mode-draw-bg)',
    fgVar: 'var(--mode-draw-fg)',
    borderVar: 'var(--mode-draw-border)',
  },
  merge: {
    defaultIcon: Merge,
    colorVar: 'var(--mode-merge)',
    bgVar: 'var(--mode-merge-bg)',
    fgVar: 'var(--mode-merge-fg)',
    borderVar: 'var(--mode-merge-border)',
  },
  split: {
    defaultIcon: Scissors,
    colorVar: 'var(--mode-split)',
    bgVar: 'var(--mode-split-bg)',
    fgVar: 'var(--mode-split-fg)',
    borderVar: 'var(--mode-split-border)',
  },
  cutHole: {
    defaultIcon: CircleMinus,
    colorVar: 'var(--mode-cut)',
    bgVar: 'var(--mode-cut-bg)',
    fgVar: 'var(--mode-cut-fg)',
    borderVar: 'var(--mode-cut-border)',
  },
};

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857] focus-visible:ring-offset-1 dark:focus-visible:ring-emerald-400';

const TIP_PILL =
  'pointer-events-none invisible absolute bottom-full left-1/2 z-[1300] mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-100 opacity-0 shadow-lg transition-opacity duration-150 group-hover/abtip:visible group-hover/abtip:opacity-100 group-focus-within/abtip:visible group-focus-within/abtip:opacity-100 motion-reduce:transition-none dark:bg-slate-100 dark:text-slate-900';

export function CountChip({ count = 0, label = 'selected', detail = '', ready = false }) {
  return (
    <span
      className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2 text-xs transition-colors duration-150 motion-reduce:transition-none ${
        ready
          ? 'border-emerald-600/35 bg-emerald-500/15 text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-500/20 dark:text-emerald-200'
          : 'border-slate-300/80 bg-slate-200/70 text-slate-800 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200'
      }`}
    >
      {ready && <Check className="h-3.5 w-3.5 shrink-0 text-[#047857] dark:text-emerald-400" aria-hidden="true" />}
      <span className="font-bold tabular-nums">{count}</span>
      <span className={ready ? 'font-medium' : 'font-medium text-slate-600 dark:text-slate-400'}>{label}</span>
      {detail && (
        <>
          <span aria-hidden="true" className="h-3 w-px bg-current opacity-25" />
          <span className="font-bold tabular-nums">{detail}</span>
        </>
      )}
    </span>
  );
}

export function SplitStepIndicator({ currentStep = 1, ready = false, areasHa = [], colors = ['#047857', '#2563eb'] }) {
  const steps = [
    [1, 'Pick edge'],
    [2, 'Draw across'],
    [3, 'Pick opposite edge'],
  ];
  const activeStepObj = steps.find(([num]) => num === currentStep) || steps[0];

  if (ready && areasHa.length >= 2) {
    return (
      <div className="flex min-w-0 items-center gap-2 text-xs transition-all duration-150 motion-reduce:transition-none">
        <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-emerald-600/35 bg-emerald-500/15 px-2 text-xs font-semibold text-emerald-900 dark:border-emerald-400/35 dark:bg-emerald-500/20 dark:text-emerald-200">
          <Check className="h-3.5 w-3.5 shrink-0 text-[#047857] dark:text-emerald-400" aria-hidden="true" />
          <span>Split ready</span>
        </span>
        <span aria-hidden="true" className="h-4 w-px shrink-0 bg-slate-300/80 dark:bg-slate-700" />
        <div className="flex shrink-0 items-center gap-2 text-xs font-bold tabular-nums">
          {areasHa.map((ha, index) => (
            <span key={index} className="inline-flex items-center gap-1 whitespace-nowrap">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: colors[index] }}
              />
              <span>
                {index === 0 ? 'A' : 'B'}: {Number(ha).toFixed(2)} ha
              </span>
            </span>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-1 text-[11px] transition-all duration-150 motion-reduce:transition-none">
      {/* Wide view (>= 275px status slot width): 3 steps with connector lines, never truncated */}
      <ol className="cane-split-steps-wide items-center gap-1 text-[11px]" aria-label="Split steps">
        {steps.map(([num, label], idx) => {
          const isCurrent = !ready && currentStep === num;
          const isDone = ready || currentStep > num;
          return (
            <React.Fragment key={num}>
              {idx > 0 && (
                <span
                  aria-hidden="true"
                  className={`h-px w-2 shrink-0 transition-colors duration-150 ${
                    isDone ? 'bg-[#047857] dark:bg-emerald-400' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                />
              )}
              <li
                aria-current={isCurrent ? 'step' : undefined}
                className={`inline-flex shrink-0 items-center gap-1 rounded py-0.5 transition-colors duration-150 motion-reduce:transition-none ${
                  isCurrent
                    ? 'font-bold text-slate-900 dark:text-slate-100'
                    : isDone
                    ? 'font-semibold text-emerald-800 dark:text-emerald-300'
                    : 'font-medium text-slate-500 dark:text-slate-400'
                }`}
              >
                <span
                  className={`grid h-4 w-4 shrink-0 place-items-center rounded-full text-[10px] font-bold tabular-nums transition-colors duration-150 ${
                    isDone
                      ? 'bg-[#047857] text-emerald-50 dark:bg-emerald-500 dark:text-slate-950'
                      : isCurrent
                      ? ''
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                  style={
                    isCurrent
                      ? {
                          backgroundColor: 'var(--mode-split-bg)',
                          color: 'var(--mode-split-fg)',
                          boxShadow: 'inset 0 0 0 1px var(--mode-split-border)',
                        }
                      : undefined
                  }
                >
                  {isDone ? <Check className="h-2.5 w-2.5" aria-hidden="true" /> : num}
                </span>
                <span className="whitespace-nowrap">{label}</span>
              </li>
            </React.Fragment>
          );
        })}
      </ol>

      {/* Narrow view (< 255px status slot width): "Step X of 3 · Label" with 3 progress dots */}
      <div className="cane-split-steps-narrow items-center gap-2 text-xs">
        <div className="flex items-center gap-1" aria-hidden="true">
          {steps.map(([num]) => {
            const isDone = ready || currentStep > num;
            const isCurrent = !ready && currentStep === num;
            return (
              <span
                key={num}
                className={`h-2 w-2 rounded-full transition-colors duration-150 ${
                  isDone
                    ? 'bg-[#047857] dark:bg-emerald-400'
                    : isCurrent
                    ? 'bg-amber-500 dark:bg-amber-400'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              />
            );
          })}
        </div>
        <span className="whitespace-nowrap font-semibold text-slate-800 dark:text-slate-100">
          {`Step ${activeStepObj[0]} of 3 · ${activeStepObj[1]}`}
        </span>
      </div>
    </div>
  );
}

export default function MapActionBar({
  mode = 'draw',
  icon,
  title,
  status,
  hint,
  infoTooltip,
  extraControls,
  secondaryActions = [],
  primaryAction,
  onCancel,
  cancelDisabled = false,
  onUndo,
  error,
  onDismissError,
  busy = false,
  overlayProps,
}) {
  const barRef = useRef(null);
  const previousFocusRef = useRef(null);
  const liveId = useId();
  const [dismissedError, setDismissedError] = useState('');
  const theme = MODE_CONFIG[mode] ?? MODE_CONFIG.draw;
  const BadgeIcon = icon ?? theme.defaultIcon;

  useEffect(() => {
    setDismissedError('');
  }, [error]);

  // Save prior focus on mount, focus the bar, and restore focus when the mode ends.
  useEffect(() => {
    const active = document.activeElement;
    if (active && active !== document.body) {
      previousFocusRef.current = active;
    }
    const timer = requestAnimationFrame(() => {
      if (barRef.current && !barRef.current.contains(document.activeElement)) {
        barRef.current.focus({ preventScroll: true });
      }
    });
    return () => {
      cancelAnimationFrame(timer);
      const prev = previousFocusRef.current;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        try {
          prev.focus({ preventScroll: true });
        } catch {
          // ignore focus restoration failures
        }
      }
    };
  }, []);

  // Keyboard shortcuts: Esc = cancel, Enter = primary when enabled, Ctrl+Z = undo.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.closest('input, textarea, select, [contenteditable="true"]') ||
          target.closest('[role="alertdialog"], dialog[open]'))
      ) {
        return;
      }

      if (event.key === 'Escape') {
        if (!busy && !cancelDisabled && onCancel) {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
        return;
      }

      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        const undoAction =
          onUndo ??
          secondaryActions.find((act) => /undo/i.test(act.label || act.key || '') && !act.disabled)?.onClick;
        if (undoAction && !busy) {
          event.preventDefault();
          event.stopPropagation();
          undoAction();
        }
        return;
      }

      if (
        event.key === 'Enter' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        primaryAction &&
        !primaryAction.disabled &&
        !primaryAction.loading &&
        !busy
      ) {
        if (
          target instanceof HTMLElement &&
          barRef.current?.contains(target) &&
          target.closest('button') &&
          !target.closest('[data-map-action-primary="true"]')
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        primaryAction.onClick?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [busy, cancelDisabled, onCancel, onUndo, primaryAction, secondaryActions]);

  const isPrimaryLoading = Boolean(busy || primaryAction?.loading);
  const isPrimaryDisabled = Boolean(busy || primaryAction?.disabled || isPrimaryLoading);
  const primaryTooltip = isPrimaryDisabled
    ? primaryAction?.disabledReason || (isPrimaryLoading ? 'Saving…' : '')
    : `${primaryAction?.label || 'Apply'} (Enter)`;
  const visibleError = error && error !== dismissedError ? error : '';

  return (
    <div
      ref={barRef}
      role="toolbar"
      tabIndex={-1}
      aria-label={title || 'Map mode actions'}
      data-gis-toolbar="true"
      {...overlayProps}
      style={{ borderColor: theme.borderVar }}
      className="cane-map-tool-banner cane-map-action-bar pointer-events-auto fixed left-1/2 z-[1200] -translate-x-1/2 select-none overflow-visible rounded-2xl border bg-[color-mix(in_oklab,var(--harvest-surface,#f8fafc)_92%,transparent)] text-[var(--harvest-ink,#0f172a)] backdrop-blur-md transition-all duration-150 motion-reduce:transition-none focus:outline-none dark:bg-slate-900/92 dark:text-slate-100"
    >
      {/* Fixed Anatomy Row: [mode pill] | [status/steps, flexible] | [tool toggles, undo, clear] | [primary, cancel X] */}
      <div className="flex min-h-[56px] flex-col justify-center gap-2 px-2.5 py-2 max-sm:pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] sm:flex-row sm:flex-nowrap sm:items-center sm:justify-between sm:gap-2">
        {/* Top on <640px / Left+Center on >=640px: Mode Pill + Info Icon | Status/Steps */}
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          {/* Slot 1: Mode Pill (+ Info Tooltip trigger right beside it) */}
          <div className="flex min-w-0 shrink items-center gap-1">
            <span
              title={title}
              style={{
                backgroundColor: theme.bgVar,
                color: theme.fgVar,
                borderColor: theme.borderVar,
              }}
              className="inline-flex h-9 max-w-[9.5rem] min-w-0 items-center gap-1.5 rounded-xl border px-2.5 text-[13px] font-semibold tracking-tight transition-colors duration-150 motion-reduce:transition-none"
            >
              <span
                aria-hidden="true"
                style={{ backgroundColor: theme.colorVar }}
                className="grid h-5 w-5 shrink-0 place-items-center rounded-md text-slate-950/90 dark:text-slate-950"
              >
                <BadgeIcon className="h-3.5 w-3.5 stroke-[2.25] text-white dark:text-slate-950" />
              </span>
              <span className="truncate">{title}</span>
            </span>

            {infoTooltip && (
              <span className="group/abtip relative inline-flex shrink-0">
                <button
                  type="button"
                  aria-label={infoTooltip}
                  className={`grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition-colors duration-150 enabled:hover:bg-slate-200/75 enabled:hover:text-slate-800 motion-reduce:transition-none dark:text-slate-400 dark:enabled:hover:bg-slate-800 dark:enabled:hover:text-slate-200 ${FOCUS_RING}`}
                >
                  <Info className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <span role="tooltip" className={TIP_PILL}>
                  {infoTooltip}
                </span>
              </span>
            )}
          </div>

          {/* 1px Vertical Divider between Mode Pill and Status */}
          <span aria-hidden="true" className="h-6 w-px shrink-0 bg-slate-300/80 dark:bg-slate-700/80" />

          {/* Slot 2: Flexible Status / Steps / Hint / Extra Controls */}
          <div
            id={liveId}
            aria-live="polite"
            className="cane-map-status-slot flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-[13px] transition-opacity duration-150 motion-reduce:transition-none"
          >
            {status && <div className="flex min-w-0 shrink-0 items-center">{status}</div>}

            {status && hint && (
              <span aria-hidden="true" className="h-4 w-px shrink-0 bg-slate-300/80 dark:bg-slate-700/80" />
            )}

            {hint && (
              <span
                className={`${
                  typeof hint === 'string' && hint.length <= 28
                    ? 'shrink-0 whitespace-nowrap'
                    : 'min-w-0 flex-1 truncate'
                } text-[13px] font-medium text-slate-600 dark:text-slate-300`}
                title={hint}
              >
                {hint}
              </span>
            )}

            {extraControls && <div className="flex min-w-0 shrink-0 items-center gap-1.5">{extraControls}</div>}
          </div>
        </div>

        {/* Bottom on <640px / Right on >=640px: [tool toggles, undo, clear] | [primary, cancel X] */}
        <div className="flex w-full shrink-0 items-center justify-between gap-2 border-t border-slate-200/80 pt-1.5 sm:w-auto sm:justify-end sm:border-t-0 sm:pt-0 dark:border-slate-800">
          {/* Desktop 1px Divider between Status and Tools */}
          {secondaryActions.length > 0 && (
            <span aria-hidden="true" className="hidden h-6 w-px shrink-0 bg-slate-300/80 sm:inline-block dark:bg-slate-700/80" />
          )}

          {/* Slot 3: Tool Toggles + Undo + Clear */}
          {secondaryActions.length > 0 && (
            <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Mode tools">
              {secondaryActions.map((act) => {
                const ActIcon = act.icon;
                const isDisabled = Boolean(busy || act.disabled);
                const tipText = isDisabled
                  ? act.disabledReason || act.label
                  : act.shortcut
                  ? `${act.label} (${act.shortcut})`
                  : act.label;

                return (
                  <span key={act.key || act.label} className="group/abtip relative inline-flex shrink-0">
                    <button
                      type="button"
                      onClick={act.onClick}
                      disabled={isDisabled}
                      aria-label={tipText}
                      aria-pressed={act.isToggle ? Boolean(act.active) : undefined}
                      style={
                        act.isToggle && act.active
                          ? {
                              backgroundColor: theme.bgVar,
                              color: theme.fgVar,
                              boxShadow: `inset 0 0 0 1px ${theme.borderVar}`,
                            }
                          : undefined
                      }
                      className={`grid h-9 w-9 max-sm:h-11 max-sm:w-11 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 shrink-0 place-items-center rounded-lg transition-colors duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-40 ${
                        act.isToggle && act.active
                          ? ''
                          : act.destructive
                          ? 'text-slate-600 enabled:hover:bg-rose-500/15 enabled:hover:text-rose-700 focus-visible:text-rose-700 dark:text-slate-300 dark:enabled:hover:text-rose-300'
                          : 'text-slate-600 enabled:hover:bg-slate-200/75 enabled:hover:text-slate-900 dark:text-slate-300 dark:enabled:hover:bg-slate-800 dark:enabled:hover:text-slate-100'
                      } ${FOCUS_RING}`}
                    >
                      {ActIcon ? <ActIcon className="h-4 w-4" aria-hidden="true" /> : null}
                    </button>
                    {tipText && (
                      <span role="tooltip" className={TIP_PILL}>
                        {tipText}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          )}

          {/* 1px Vertical Divider between Tools and Commit */}
          <span aria-hidden="true" className="h-6 w-px shrink-0 bg-slate-300/80 dark:bg-slate-700/80" />

          {/* Slot 4: Primary Commit + Cancel X */}
          <div className="flex shrink-0 items-center gap-1.5">
            {primaryAction && (
              <span className="group/abtip relative inline-flex shrink-0">
                <button
                  type="button"
                  data-map-action-primary="true"
                  onClick={primaryAction.onClick}
                  disabled={isPrimaryDisabled}
                  aria-label={
                    isPrimaryDisabled && primaryAction.disabledReason
                      ? `${primaryAction.label} — ${primaryAction.disabledReason}`
                      : primaryAction.label
                  }
                  className={`inline-flex h-10 max-sm:min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-xs font-bold transition-all duration-150 motion-reduce:transition-none ${
                    isPrimaryDisabled
                      ? 'cursor-not-allowed bg-[#047857]/40 text-emerald-50/90 dark:bg-emerald-600/40 dark:text-emerald-50/85'
                      : 'bg-[#047857] text-emerald-50 shadow-2xs hover:bg-[#065f46] active:scale-[0.98] dark:bg-emerald-600 dark:hover:bg-emerald-500'
                  } ${FOCUS_RING}`}
                >
                  {isPrimaryLoading ? (
                    <LoaderCircle
                      className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                  ) : (
                    <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{isPrimaryLoading ? primaryAction.loadingLabel || 'Saving…' : primaryAction.label}</span>
                </button>
                {primaryTooltip && (
                  <span role="tooltip" className={TIP_PILL}>
                    {primaryTooltip}
                  </span>
                )}
              </span>
            )}

            {onCancel && (
              <span className="group/abtip relative inline-flex shrink-0">
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={busy || cancelDisabled}
                  aria-label="Cancel (Esc)"
                  className={`grid h-9 w-9 max-sm:h-11 max-sm:w-11 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11 shrink-0 place-items-center rounded-lg text-slate-500 transition-colors duration-150 motion-reduce:transition-none enabled:hover:bg-rose-500/15 enabled:hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-400 dark:enabled:hover:bg-rose-500/20 dark:enabled:hover:text-rose-300 ${FOCUS_RING}`}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
                <span role="tooltip" className={`${TIP_PILL} right-0 left-auto translate-x-0`}>
                  Cancel (Esc)
                </span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Inline Error Row (Danger icon + message + Dismiss) */}
      {visibleError && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-center justify-between gap-2 rounded-b-2xl border-t border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-800 transition-all duration-150 motion-reduce:transition-none dark:text-rose-200"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <span className="min-w-0 flex-1 break-words">{visibleError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setDismissedError(visibleError);
              onDismissError?.();
            }}
            aria-label="Dismiss error"
            className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold text-rose-800 hover:bg-rose-500/20 dark:text-rose-200 ${FOCUS_RING}`}
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}

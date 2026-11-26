import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, LoaderCircle, Trash2 } from 'lucide-react';

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#047857] focus-visible:ring-offset-1 dark:focus-visible:ring-emerald-400';

export default function ConfirmDialog({
  isOpen,
  title,
  details,
  message,
  confirmLabel = 'Delete lot',
  cancelLabel = 'Cancel',
  busyLabel = 'Deleting…',
  busy = false,
  error = '',
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null);
  const cancelBtnRef = useRef(null);
  const previousFocusRef = useRef(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!isOpen) return undefined;
    const active = document.activeElement;
    if (active && active !== document.body) {
      previousFocusRef.current = active;
    }
    const timer = requestAnimationFrame(() => {
      cancelBtnRef.current?.focus({ preventScroll: true });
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
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!busy) onCancel?.();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll(
            'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, busy, onCancel]);

  if (!isOpen) return null;

  const content = (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel?.();
        }
      }}
      className="fixed inset-0 z-[1400] grid place-items-center bg-slate-950/55 p-4 backdrop-blur-xs"
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="cane-confirm-dialog-card w-full max-w-md overflow-hidden rounded-2xl border border-[var(--harvest-border,#cbd5e1)] bg-[var(--harvest-surface,#f8fafc)] p-5 text-[var(--harvest-ink,#0f172a)] shadow-2xl transition-all duration-150 motion-reduce:transition-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
      >
        <div className="flex items-start gap-3.5">
          <span
            aria-hidden="true"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-rose-500/25 bg-rose-100 text-rose-700 dark:border-rose-400/30 dark:bg-rose-950/80 dark:text-rose-300"
          >
            <Trash2 className="h-5 w-5" />
          </span>

          <div className="min-w-0 flex-1 space-y-3">
            <h2 id={titleId} className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {title}
            </h2>

            {details && (
              <dl className="grid grid-cols-2 divide-x divide-slate-200/90 rounded-xl border border-slate-200/90 bg-slate-100/70 py-2.5 text-xs dark:divide-slate-700/80 dark:border-slate-800 dark:bg-slate-800/70">
                <div className="min-w-0 px-3">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Lot ID
                  </dt>
                  <dd
                    title={details.id || '—'}
                    className="mt-0.5 truncate text-[14px] font-semibold tabular-nums text-slate-900 dark:text-slate-100"
                  >
                    {details.id || '—'}
                  </dd>
                </div>
                <div className="min-w-0 px-3">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Planter
                  </dt>
                  <dd
                    title={details.planter || 'Unassigned'}
                    className="mt-0.5 truncate text-[14px] font-semibold text-slate-800 dark:text-slate-200"
                  >
                    {details.planter || 'Unassigned'}
                  </dd>
                </div>
              </dl>
            )}

            <p id={descId} className="flex items-start gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>{message}</span>
            </p>

            {error && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-800 dark:text-rose-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                <span className="min-w-0 flex-1 break-words">{error}</span>
              </div>
            )}
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            ref={cancelBtnRef}
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={`inline-flex h-10 flex-1 sm:flex-none sm:min-w-24 items-center justify-center rounded-lg border border-slate-300 bg-slate-100/80 px-3.5 text-xs font-semibold text-slate-700 transition-colors duration-150 motion-reduce:transition-none enabled:hover:bg-slate-200/75 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:enabled:hover:bg-slate-700 ${FOCUS_RING}`}
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`inline-flex h-10 flex-1 sm:flex-none sm:min-w-32 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-4 text-xs font-bold text-rose-50 shadow-2xs transition-all duration-150 motion-reduce:transition-none enabled:hover:bg-rose-700 enabled:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-rose-600 dark:enabled:hover:bg-rose-500 ${FOCUS_RING}`}
          >
            {busy ? (
              <>
                <LoaderCircle className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span>{busyLabel}</span>
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{confirmLabel}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}

export function useConfirm() {
  const [state, setState] = useState(null);
  const resolverRef = useRef(null);

  const confirm = useCallback((options) => {
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setState({
        ...options,
        busy: false,
        error: '',
      });
    });
  }, []);

  const handleCancel = useCallback(() => {
    setState((current) => {
      if (current?.busy) return current;
      const resolve = resolverRef.current;
      resolverRef.current = null;
      resolve?.(false);
      return null;
    });
  }, []);

  const handleConfirm = useCallback(async () => {
    if (!state || state.busy) return;
    if (typeof state.onConfirm === 'function') {
      setState((current) => (current ? { ...current, busy: true, error: '' } : current));
      try {
        await state.onConfirm();
        const resolve = resolverRef.current;
        resolverRef.current = null;
        setState(null);
        resolve?.(true);
      } catch (err) {
        setState((current) =>
          current
            ? {
                ...current,
                busy: false,
                error: err?.message || 'Could not delete this lot. Please try again.',
              }
            : current
        );
      }
      return;
    }
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setState(null);
    resolve?.(true);
  }, [state]);

  const confirmDialog = (
    <ConfirmDialog
      isOpen={Boolean(state)}
      title={state?.title || ''}
      details={state?.details}
      message={state?.message || ''}
      confirmLabel={state?.confirmLabel || 'Delete lot'}
      cancelLabel={state?.cancelLabel || 'Cancel'}
      busyLabel={state?.busyLabel || 'Deleting…'}
      busy={Boolean(state?.busy)}
      error={state?.error || ''}
      onConfirm={handleConfirm}
      onCancel={handleCancel}
    />
  );

  return { confirm, confirmDialog };
}

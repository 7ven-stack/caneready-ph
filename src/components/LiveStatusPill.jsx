import React from 'react';
import { RefreshCw } from 'lucide-react';

// Hidden for now; change to true to display the Live/Connecting/Offline pill again.
const SHOW_LIVE_PILL = false;

const STATUS_META = {
  live: {
    label: 'Live',
    dotAriaLabel: 'Live updates connected',
    dotTitle: 'Live updates connected',
    pillTitle: 'Connected to live updates',
    dotClass: 'bg-emerald-500 dark:bg-emerald-400',
    pillClass:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800/80',
  },
  connecting: {
    label: 'Connecting',
    dotAriaLabel: 'Connecting to live updates',
    dotTitle: 'Connecting to live updates',
    pillTitle: 'Connecting to live updates',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
    pillClass:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800/80',
  },
  offline: {
    label: 'Offline',
    dotAriaLabel: 'Live updates offline',
    dotTitle: 'Live updates offline. Click to reconnect and refresh.',
    pillTitle: 'Live updates offline — click to retry connection and refresh',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
    pillClass:
      'bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-200/80 dark:hover:bg-slate-700/80 cursor-pointer',
  },
};

export default React.memo(function LiveStatusPill({
  status = 'offline',
  onRetry,
  className = '',
}) {
  if (!SHOW_LIVE_PILL) return null;
  const key = status === 'live' || status === 'connecting' ? status : 'offline';
  const meta = STATUS_META[key];

  const dot = (
    <span
      role="img"
      aria-label={meta.dotAriaLabel}
      title={meta.dotTitle}
      className="relative inline-flex h-2 w-2 shrink-0 items-center justify-center"
    >
      {key === 'live' && (
        <span
          aria-hidden="true"
          className="cr-live-dot-ring absolute inset-0 rounded-full bg-emerald-500/60 dark:bg-emerald-400/60"
        />
      )}
      <span
        aria-hidden="true"
        className={
          'relative inline-block h-2 w-2 rounded-full ' +
          meta.dotClass +
          (key === 'connecting' ? ' cr-live-dot-connecting' : '')
        }
      />
    </span>
  );

  const baseClass =
    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none whitespace-nowrap transition-colors ' +
    meta.pillClass +
    (className ? ` ${className}` : '');

  if (key === 'offline') {
    return (
      <button
        type="button"
        onClick={onRetry}
        title={meta.pillTitle}
        aria-label="Live updates offline. Retry connection and refresh."
        className={
          baseClass +
          ' min-h-8 sm:min-h-7 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:focus-visible:outline-emerald-400'
        }
      >
        {dot}
        <span>{meta.label}</span>
        <RefreshCw className="h-3 w-3 shrink-0 opacity-80" strokeWidth={2.2} aria-hidden="true" />
      </button>
    );
  }

  return (
    <span
      role="status"
      aria-live="polite"
      title={meta.pillTitle}
      className={baseClass + ' min-h-7'}
    >
      {dot}
      <span>{meta.label}</span>
    </span>
  );
});


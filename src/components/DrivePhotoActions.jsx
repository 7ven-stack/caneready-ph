import { useEffect, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { copyPhotoToClipboard, getDirectDownloadUrl } from '../services/drivePhotosService.js';

export default function DrivePhotoActions({ photo, source, overlay = false }) {
  const [copyState, setCopyState] = useState('idle');
  const [error, setError] = useState('');
  const isCopying = copyState === 'copying';
  const copyLabel = isCopying ? 'Copying…' : copyState === 'copied' ? 'Copied' : 'Copy';

  useEffect(() => {
    if (copyState !== 'copied') return;
    const timer = window.setTimeout(() => setCopyState('idle'), 1800);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  async function handleCopy(event) {
    event.stopPropagation();
    setError('');
    setCopyState('copying');
    try {
      await copyPhotoToClipboard(photo, source);
      setCopyState('copied');
    } catch (err) {
      setCopyState('idle');
      setError(err?.name === 'NotAllowedError' ? 'Clipboard access was denied.' : err?.message || 'Could not copy this image.');
    }
  }

  const placement = overlay
    ? 'absolute right-1 top-1 z-10 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100'
    : 'relative z-20';
  const visibility = overlay && copyState === 'idle' && !error ? '[@media(hover:hover)]:opacity-0' : '';
  const colors = overlay
    ? 'border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] focus-visible:outline-[var(--harvest-focus)]'
    : 'border-white/20 bg-white/10 text-slate-100 hover:bg-white/20 focus-visible:outline-emerald-400';
  const buttonClassName = 'inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded border px-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ' + colors;

  return (
    <div className={`flex shrink-0 items-center gap-1 ${placement} ${visibility}`}>
      <button
        type="button"
        aria-label="Copy image"
        title="Copy image"
        onClick={handleCopy}
        disabled={isCopying}
        className={buttonClassName + ' disabled:opacity-75'}
      >
        {!overlay && <Copy className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />}
        <span className="min-w-[3.25rem] text-center">{copyLabel}</span>
      </button>
      <a
        href={getDirectDownloadUrl(photo)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Download image"
        title="Download image"
        onClick={(event) => event.stopPropagation()}
        className={buttonClassName}
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        {!overlay && <span className="hidden sm:inline">Download</span>}
      </a>
      <span role="status" className="sr-only">{copyState !== 'idle' ? copyLabel : ''}</span>
      {error && (
        <p role="alert" className={`absolute right-0 top-full mt-1 max-w-[calc(100vw-2rem)] rounded border p-2 text-[11px] shadow-sm ${overlay ? 'w-full ' + colors : 'w-56 border-white/20 bg-slate-900 text-slate-100'}`}>
          {error}
        </p>
      )}
    </div>
  );
}

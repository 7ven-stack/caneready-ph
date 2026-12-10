import { useEffect, useState } from 'react';
import { Copy, Download, ExternalLink } from 'lucide-react';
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
    ? 'absolute right-2 top-2 z-10 rounded-lg border border-slate-100/15 bg-slate-900/80 p-0.5 text-slate-50 shadow-sm transition-opacity duration-150 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100'
    : 'relative z-20';
  const visibility = overlay && copyState === 'idle' && !error ? '[@media(hover:hover)]:opacity-0' : '';
  const buttonClassName = overlay
    ? 'inline-flex min-h-[44px] min-w-[44px] lg:min-h-[28px] lg:min-w-0 items-center justify-center gap-1 rounded-md px-2 text-xs font-semibold text-slate-50 transition-colors hover:bg-slate-100/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400'
    : 'inline-flex min-h-11 min-w-11 lg:min-h-9 lg:min-w-9 items-center justify-center gap-1 rounded-lg border border-slate-100/20 bg-slate-800/70 px-2.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400';

  return (
    <div className={`flex shrink-0 items-center gap-0.5 ${placement} ${visibility}`}>
      <button
        type="button"
        aria-label="Copy image"
        title="Copy image to clipboard"
        onClick={handleCopy}
        disabled={isCopying}
        className={buttonClassName + ' disabled:opacity-75'}
      >
        <Copy className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{copyLabel}</span>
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
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {!overlay && <span className="hidden sm:inline">Download</span>}
      </a>
      {overlay && photo?.driveUrl && (
        <a
          href={photo.driveUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open in Google Drive"
          title="Open in Google Drive"
          onClick={(event) => event.stopPropagation()}
          className={buttonClassName}
        >
          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </a>
      )}
      <span role="status" className="sr-only">{copyState !== 'idle' ? copyLabel : ''}</span>
      {error && (
        <p role="alert" className="absolute right-0 top-full mt-1 w-48 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-100/20 bg-slate-900 p-2 text-[11px] text-slate-100 shadow-md">
          {error}
        </p>
      )}
    </div>
  );
}

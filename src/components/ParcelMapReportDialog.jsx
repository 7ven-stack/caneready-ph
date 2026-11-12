import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, Images, LoaderCircle, Map, RotateCcw, X } from 'lucide-react';
import { getMapReportTitle, MAP_REPORT_RESOLUTIONS, prepareParcelMapReport } from '../utils/parcelMapReport.js';

// Chrome, Edge and Opera can ask where to save a file; other browsers fall back to a normal download.
const canPickLocation = typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';

export default function ParcelMapReportDialog({ report, imagery, onClose }) {
  const dialogRef = useRef(null);
  const photoInputRef = useRef(null);
  const requestRef = useRef(null);
  const [photos, setPhotos] = useState([]);
  const [thumbnails, setThumbnails] = useState([]);
  const [preview, setPreview] = useState(null);
  const [width, setWidth] = useState(3200);
  const [dpi, setDpi] = useState(300);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const reportRef = useRef(null); // { prepared, width, dpi } behind the preview on screen
  const arrowsRef = useRef(null); // latest arrow positions; source of truth while dragging
  const versionRef = useRef(0);
  const renderRef = useRef({ busy: false, queued: false });
  const stageRef = useRef(null);
  const [arrows, setArrows] = useState(null);
  const [defaultArrows, setDefaultArrows] = useState(null);
  const [savedAs, setSavedAs] = useState('');
  const [stale, setStale] = useState(false); // the PNG does not show the latest arrow positions yet
  const [stageBox, setStageBox] = useState({ width: 0, height: 0 });

  useEffect(() => {
    dialogRef.current?.showModal();
    return () => {
      requestRef.current?.abort();
      reportRef.current?.prepared.dispose();
    };
  }, []);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setStageBox({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(stageRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);

  useEffect(() => setSavedAs(''), [preview]);

  useEffect(() => {
    const urls = photos.map((file) => ({ name: file.name, url: URL.createObjectURL(file) }));
    setThumbnails(urls);
    return () => urls.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [photos]);

  useEffect(() => {
    const input = photoInputRef.current;
    const selectPhotos = () => {
      const files = Array.from(input.files);
      setPhotos(files.length <= 4 ? files : []);
      discardReport();
      setError(files.length > 4 ? 'Choose up to four photos.' : '');
    };
    input.addEventListener('change', selectPhotos);
    return () => input.removeEventListener('change', selectPhotos);
  }, []);

  function discardReport() {
    reportRef.current?.prepared.dispose();
    reportRef.current = null;
    arrowsRef.current = null;
    setArrows(null);
    setDefaultArrows(null);
    setStale(false);
    setPreview(null);
  }

  async function generatePreview(event) {
    event.preventDefault();
    if (requestRef.current) return;
    const files = Array.from(photoInputRef.current.files);
    setPreview(null);
    if (files.length > 4) {
      setError('Choose up to four photos.');
      return;
    }
    setPhotos(files);
    const request = new AbortController();
    requestRef.current = request;
    setWorking(true);
    setError('');
    let prepared = null;
    try {
      prepared = await prepareParcelMapReport({ ...report, photos: files, imagery, width, dpi, signal: request.signal });
      // Arrows the user already moved survive a resolution or DPI change.
      const initial = arrowsRef.current?.length === prepared.arrows.length ? arrowsRef.current : prepared.arrows;
      const blob = await prepared.render(initial);
      if (request.signal.aborted) {
        prepared.dispose();
        return;
      }
      reportRef.current?.prepared.dispose();
      reportRef.current = { prepared, width, dpi };
      arrowsRef.current = initial;
      versionRef.current = 0;
      setArrows(initial);
      setDefaultArrows(prepared.arrows);
      setStale(false);
      setPreview({ url: URL.createObjectURL(blob), width, dpi });
    } catch (err) {
      prepared?.dispose();
      if (!request.signal.aborted) setError(err.message || 'Could not generate the map report.');
    } finally {
      requestRef.current = null;
      if (!request.signal.aborted) setWorking(false);
      request.abort();
    }
  }

  // Re-draws the PNG with the latest arrows. Only one render runs at a time;
  // changes that arrive meanwhile are folded into one follow-up render.
  async function applyArrows() {
    const state = renderRef.current;
    if (state.busy) {
      state.queued = true;
      return;
    }
    state.busy = true;
    try {
      do {
        state.queued = false;
        const current = reportRef.current;
        if (!current) break;
        const version = versionRef.current;
        const blob = await current.prepared.render(arrowsRef.current);
        if (reportRef.current !== current) break;
        setPreview({ url: URL.createObjectURL(blob), width: current.width, dpi: current.dpi });
        if (versionRef.current === version) setStale(false);
      } while (state.queued);
    } catch (err) {
      setError(err.message || 'Could not update the arrows.');
      setStale(false);
    } finally {
      state.busy = false;
    }
  }

  function setArrowPositions(next) {
    versionRef.current += 1;
    arrowsRef.current = next;
    setArrows(next);
    setStale(true);
  }

  function moveArrow(index, arrow) {
    setArrowPositions(arrowsRef.current.map((current, position) => (position === index ? arrow : current)));
  }

  function resetArrows() {
    setArrowPositions(defaultArrows);
    applyArrows();
  }

  // Opens the system "Save as" dialog so the user picks the folder and file name.
  // The browser remembers the last folder used for this dialog.
  async function saveReport() {
    setError('');
    try {
      const handle = await window.showSaveFilePicker({
        id: 'parcel-report',
        startIn: 'downloads',
        suggestedName: downloadName,
        types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }],
      });
      const blob = await (await fetch(preview.url)).blob();
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      setSavedAs(handle.name);
    } catch (err) {
      if (err.name === 'AbortError') return; // the user closed the dialog
      setError(err.message || 'Could not save the file.');
    }
  }

  function clearPhotos() {
    photoInputRef.current.value = '';
    setPhotos([]);
    discardReport();
    setError('');
  }

  const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4';
  const secondaryButton = ' border border-slate-200 bg-white text-slate-700 enabled:hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:enabled:hover:bg-slate-800';
  const primaryButton = ' bg-emerald-700 text-white enabled:hover:bg-emerald-800 dark:bg-emerald-600 dark:enabled:hover:bg-emerald-500';
  const select = 'mt-1.5 block min-h-11 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900';
  const previewMatchesSettings = preview?.width === width && preview.dpi === dpi;
  const dimensions = MAP_REPORT_RESOLUTIONS.find((size) => size.width === (preview?.width ?? width));
  // Largest box with the report's aspect ratio that fits the preview area (minus 12px padding).
  const aspect = dimensions.width / dimensions.height;
  const stageWidth = Math.max(0, Math.min(stageBox.width - 24, (stageBox.height - 24) * aspect));
  const stageHeight = stageWidth / aspect;
  const arrowsEdited = Boolean(preview && arrows && defaultArrows && JSON.stringify(arrows) !== JSON.stringify(defaultArrows));
  const previewMessage = preview && !previewMatchesSettings
    ? 'Generate a new preview to apply your settings.'
    : stale
      ? 'Updating arrows…'
      : savedAs
        ? `Saved as ${savedAs}.`
        : preview && arrows?.length > 0
        ? 'Drag a dot to move an arrow end, or drag the line to move it whole. Arrow keys nudge a focused dot.'
        : '';
  const parcels = report.parcels ?? [report];
  const reportTitle = getMapReportTitle(parcels);
  const fileTitle = reportTitle.join(' ').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 100);
  const downloadName = fileTitle ? `${fileTitle}_plotted_area.png` : 'plotted_area.png';
  const downloadLabel = canPickLocation ? 'Save PNG as…' : 'Download PNG';
  const downloadClass = button + ' min-w-0 flex-1 bg-emerald-700 text-white hover:bg-emerald-800 sm:min-w-40 sm:flex-none dark:bg-emerald-600 dark:hover:bg-emerald-500';
  return (
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      aria-labelledby="parcel-report-title"
      className="m-auto h-[min(43rem,calc(100dvh_-_max(1rem,env(safe-area-inset-top)_+_env(safe-area-inset-bottom))))] max-h-none w-[calc(100%_-_1rem)] max-w-[68rem] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/65 sm:h-[min(43rem,calc(100dvh_-_2rem))] sm:w-[calc(100%_-_2rem)] dark:border-slate-700 dark:bg-slate-900 dark:text-white"
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-4 py-2.5 sm:px-6 sm:py-3 dark:border-slate-700">
          <div className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700 sm:grid dark:bg-emerald-950 dark:text-emerald-300">
            <Map className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="parcel-report-title" className="text-lg font-bold tracking-tight sm:text-xl">Plotted area report</h2>
            <p title={reportTitle.join(' · ')} className="truncate text-xs text-slate-600 sm:text-sm dark:text-slate-300">{reportTitle.join(' · ')}</p>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label="Close report" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-slate-800">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] md:grid-cols-[19rem_minmax(0,1fr)] md:grid-rows-1">
          <form id="parcel-report-form" onSubmit={generatePreview} aria-label="Report settings" className="min-h-0 min-w-0 space-y-4 overflow-y-auto overscroll-contain border-b border-slate-200 px-4 py-3 sm:p-5 md:border-b-0 md:border-r dark:border-slate-700">
            <fieldset className="grid min-w-0 grid-cols-2 gap-2" disabled={working}>
              <legend className="mb-2 text-sm font-semibold">Export settings</legend>
              <label className="min-w-0 text-xs font-medium text-slate-600 dark:text-slate-300">
                Resolution
                <select value={width} onChange={(event) => setWidth(Number(event.target.value))} className={select}>
                  {MAP_REPORT_RESOLUTIONS.map((size) => (
                    <option key={size.width} value={size.width}>{size.width} × {size.height}</option>
                  ))}
                </select>
              </label>
              <label className="min-w-0 text-xs font-medium text-slate-600 dark:text-slate-300">
                Print DPI
                <select value={dpi} onChange={(event) => setDpi(Number(event.target.value))} className={select}>
                  {[96, 150, 300, 600].map((value) => <option key={value} value={value}>{value} DPI</option>)}
                </select>
              </label>
            </fieldset>

            <section aria-labelledby="parcel-report-photos-title" className="border-t border-slate-200 pt-3 dark:border-slate-700">
              <div className="flex items-baseline justify-between gap-2">
                <h3 id="parcel-report-photos-title" className="text-sm font-semibold">Field photos</h3>
                <p id="parcel-report-photo-count" aria-live="polite" className="text-xs tabular-nums text-slate-600 dark:text-slate-300">{photos.length} of 4 selected</p>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-2">
                <input
                  id="parcel-report-photos"
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={working}
                  aria-describedby="parcel-report-photo-count"
                  className="peer sr-only"
                />
                <label htmlFor="parcel-report-photos" className={button + secondaryButton + ' cursor-pointer hover:bg-slate-100 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-600 peer-disabled:cursor-default peer-disabled:opacity-50 dark:hover:bg-slate-800'}>
                  <Images className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Choose photos
                </label>
                <button type="button" disabled={working || photos.length === 0} onClick={clearPhotos} className={button + ' px-2 text-xs text-slate-600 enabled:hover:bg-slate-100 dark:text-slate-300 dark:enabled:hover:bg-slate-800'}>
                  Clear
                </button>
              </div>
              <div className="mt-2 h-[4.25rem]">
                {thumbnails.length > 0 ? (
                  <ul aria-label="Selected field photos" className="grid h-full grid-cols-4 gap-1.5">
                    {thumbnails.map(({ url, name }) => (
                      <li key={url} className="min-w-0 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                        <img src={url} alt={name} title={name} className="h-full w-full bg-slate-100 object-contain dark:bg-slate-800" />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="grid h-full place-items-center rounded-lg border border-dashed border-slate-200 px-2 text-center text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">No photos added</p>
                )}
              </div>
            </section>

            {parcels.length > 1 && (
              <details className="group rounded-lg border border-slate-200 text-sm dark:border-slate-700">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 font-semibold hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-slate-800">
                  Selected plots ({parcels.length})
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180 dark:text-slate-400" aria-hidden="true" />
                </summary>
                <ol className="list-outside list-decimal space-y-2 border-t border-slate-200 py-3 pl-8 pr-3 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  {parcels.map(({ lot }) => <li key={lot.id} className="break-words">{[lot.planter, lot.hacienda].filter(Boolean).join(' · ')}</li>)}
                </ol>
              </details>
            )}
          </form>

          <section aria-labelledby="parcel-report-preview-title" className="flex min-h-0 min-w-0 flex-col gap-2 bg-slate-100 px-4 py-2.5 sm:gap-3 sm:p-5 dark:bg-slate-950">
            <div className="flex shrink-0 items-center justify-between gap-2">
              <h3 id="parcel-report-preview-title" className="text-sm font-semibold">Preview</h3>
              <div className="flex items-center gap-2">
                {arrowsEdited && (
                  <button type="button" onClick={resetArrows} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-emerald-800 hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-300 dark:hover:bg-slate-800">
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Reset arrows
                  </button>
                )}
                <p className="text-xs tabular-nums text-slate-600 dark:text-slate-300">{dimensions.width} × {dimensions.height} px</p>
              </div>
            </div>
            <div ref={stageRef} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
              {preview ? (
                <div className="relative shrink-0" style={{ width: stageWidth, height: stageHeight }}>
                  <img src={preview.url} alt="Plotted area report preview" draggable={false} className="block h-full w-full select-none" />
                  {arrows?.length > 0 && (
                    <ArrowEditor arrows={arrows} showGuides={stale} onMove={moveArrow} onCommit={applyArrows} />
                  )}
                </div>
              ) : (
                <div role="status" className="flex flex-col items-center gap-2 px-4 text-center text-xs text-slate-600 sm:text-sm dark:text-slate-300">
                  {working ? (
                    <LoaderCircle className="h-6 w-6 animate-spin text-emerald-700 motion-reduce:animate-none dark:text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Map className="h-6 w-6 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  )}
                  {working ? 'Loading satellite imagery…' : 'Generate a preview to see the report.'}
                </div>
              )}
            </div>
            <div className="h-8 shrink-0 overflow-y-auto text-xs sm:h-5">
              {error ? (
                <p role="alert" className="text-rose-700 dark:text-rose-300">{error}</p>
              ) : (
                <p role="status" className="text-slate-600 dark:text-slate-300">{previewMessage}</p>
              )}
            </div>
          </section>
        </div>

        <footer className="flex shrink-0 gap-2 border-t border-slate-200 px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:justify-end sm:px-6 sm:py-3 dark:border-slate-700">
          <button type="submit" form="parcel-report-form" disabled={working} className={button + ' min-w-0 flex-1 sm:min-w-40 sm:flex-none' + (previewMatchesSettings ? secondaryButton : primaryButton)}>
            {working ? 'Generating…' : 'Generate preview'}
          </button>
          {previewMatchesSettings && !stale ? (
            canPickLocation ? (
              <button type="button" onClick={saveReport} className={downloadClass}>
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" /> {downloadLabel}
              </button>
            ) : (
              <a href={preview.url} download={downloadName} className={downloadClass}>
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" /> {downloadLabel}
              </a>
            )
          ) : (
            <button type="button" disabled className={button + secondaryButton + ' min-w-0 flex-1 sm:min-w-40 sm:flex-none'}>
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" /> {downloadLabel}
            </button>
          )}
        </footer>
      </div>
    </dialog>
  );
}

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const NUDGE = 0.002; // fraction of the report per key press (x5 with Shift)

// Draggable arrow ends drawn over the preview. Points are fractions (0-1) of the
// report, so they map 1:1 onto the exported PNG at any resolution.
function ArrowEditor({ arrows, showGuides, onMove, onCommit }) {
  const svgRef = useRef(null);
  const dragRef = useRef(null);

  function pointerPosition(event) {
    const rect = svgRef.current.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  }

  function beginDrag(event, index, part) {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, index, part, origin: pointerPosition(event), arrow: arrows[index] };
  }

  function drag(event) {
    const state = dragRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const point = pointerPosition(event);
    const { start, end } = state.arrow;
    if (state.part === 'body') {
      const dx = clamp(point.x - state.origin.x, -Math.min(start.x, end.x), 1 - Math.max(start.x, end.x));
      const dy = clamp(point.y - state.origin.y, -Math.min(start.y, end.y), 1 - Math.max(start.y, end.y));
      onMove(state.index, { start: { x: start.x + dx, y: start.y + dy }, end: { x: end.x + dx, y: end.y + dy } });
    } else {
      onMove(state.index, { ...state.arrow, [state.part]: { x: clamp(point.x), y: clamp(point.y) } });
    }
  }

  function endDrag(event) {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    onCommit();
  }

  function nudge(event, index, part) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const size = event.shiftKey ? NUDGE * 5 : NUDGE;
    const arrow = arrows[index];
    const point = arrow[part];
    onMove(index, { ...arrow, [part]: { x: clamp(point.x + step[0] * size), y: clamp(point.y + step[1] * size) } });
    onCommit();
  }

  const percent = (value) => `${value * 100}%`;
  const dragEvents = { onPointerMove: drag, onPointerUp: endDrag, onPointerCancel: endDrag };

  return (
    <svg ref={svgRef} role="group" aria-label="Photo arrows" className="absolute inset-0 h-full w-full touch-none overflow-visible">
      {arrows.map(({ start, end }, index) => (
        <g key={index}>
          {showGuides && (
            <line x1={percent(start.x)} y1={percent(start.y)} x2={percent(end.x)} y2={percent(end.y)} stroke="#f59e0b" strokeWidth="2" strokeDasharray="6 6" pointerEvents="none" />
          )}
          <line
            x1={percent(start.x)}
            y1={percent(start.y)}
            x2={percent(end.x)}
            y2={percent(end.y)}
            stroke="transparent"
            strokeWidth="24"
            strokeLinecap="round"
            className="cursor-move"
            onPointerDown={(event) => beginDrag(event, index, 'body')}
            {...dragEvents}
          />
          {[['start', start, 'tail'], ['end', end, 'tip']].map(([part, point, name]) => (
            <g
              key={part}
              tabIndex={0}
              role="button"
              aria-label={`Photo ${index + 1} arrow ${name}. Use the arrow keys to move it.`}
              className="group cursor-grab outline-none active:cursor-grabbing"
              onPointerDown={(event) => beginDrag(event, index, part)}
              onKeyDown={(event) => nudge(event, index, part)}
              {...dragEvents}
            >
              <circle cx={percent(point.x)} cy={percent(point.y)} r="18" fill="transparent" />
              <circle cx={percent(point.x)} cy={percent(point.y)} r="10" fill="rgba(15, 23, 42, .45)" pointerEvents="none" />
              <circle cx={percent(point.x)} cy={percent(point.y)} r="7" fill={part === 'end' ? '#f59e0b' : '#fff'} stroke={part === 'end' ? '#fff' : '#f59e0b'} strokeWidth="3" pointerEvents="none" />
              <circle cx={percent(point.x)} cy={percent(point.y)} r="14" fill="none" stroke="#0ea5e9" strokeWidth="2.5" pointerEvents="none" className="opacity-0 group-focus-visible:opacity-100" />
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}
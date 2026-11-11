import React, { useEffect, useRef, useState } from 'react';
import { Download, Images, X } from 'lucide-react';
import { createParcelMapReport, getMapReportTitle, MAP_REPORT_RESOLUTIONS } from '../utils/parcelMapReport.js';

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

  useEffect(() => {
    dialogRef.current?.showModal();
    return () => requestRef.current?.abort();
  }, []);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);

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
      setPreview(null);
      setError(files.length > 4 ? 'Choose up to four photos.' : '');
    };
    input.addEventListener('change', selectPhotos);
    return () => input.removeEventListener('change', selectPhotos);
  }, []);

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
    try {
      const blob = await createParcelMapReport({ ...report, photos: files, imagery, width, dpi, signal: request.signal });
      if (!request.signal.aborted) setPreview({ url: URL.createObjectURL(blob), width, dpi });
    } catch (err) {
      if (!request.signal.aborted) setError(err.message || 'Could not generate the map report.');
    } finally {
      requestRef.current = null;
      if (!request.signal.aborted) setWorking(false);
      request.abort();
    }
  }

  function clearPhotos() {
    photoInputRef.current.value = '';
    setPhotos([]);
    setPreview(null);
    setError('');
  }

  const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 sm:px-4';
  const select = 'mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900';
  const previewMatchesSettings = preview?.width === width && preview.dpi === dpi;
  const parcels = report.parcels ?? [report];
  const reportTitle = getMapReportTitle(parcels);
  const fileTitle = reportTitle.join(' ').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 100);
  return (
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      aria-labelledby="parcel-report-title"
      className="m-auto max-h-none w-[calc(100%_-_1rem)] max-w-6xl overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/60 sm:w-[calc(100%_-_2rem)] dark:border-slate-700 dark:bg-slate-900 dark:text-white"
    >
      <div className="flex max-h-[calc(100dvh_-_max(1rem,env(safe-area-inset-top)_+_env(safe-area-inset-bottom)))] flex-col sm:max-h-[calc(100dvh_-_2rem)]">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-3 py-2 sm:px-6 sm:py-3 dark:border-slate-700">
          <div className="min-w-0">
            <h2 id="parcel-report-title" className="text-base font-bold sm:text-lg">Plotted area report</h2>
            <p title={reportTitle.join(' · ')} className="truncate text-sm text-slate-600 dark:text-slate-300">{reportTitle.join(' · ')}</p>
          </div>
          <button type="button" autoFocus onClick={onClose} aria-label="Close report" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-slate-800">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 overflow-y-auto overscroll-contain px-3 py-3 sm:px-6 sm:py-4">
          <div className={preview ? 'grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start' : 'grid gap-4'}>
            <section aria-labelledby="parcel-report-photos-title" className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
              {parcels.length > 1 && (
                <details className="mb-3 border-b border-slate-200 pb-3 text-sm dark:border-slate-700">
                  <summary className="min-h-11 cursor-pointer py-3 font-semibold">Selected plots ({parcels.length})</summary>
                  <ol className="max-h-40 list-inside list-decimal space-y-2 overflow-y-auto text-xs text-slate-600 dark:text-slate-300">
                    {parcels.map(({ lot }) => <li key={lot.id} className="break-words">{[lot.planter, lot.hacienda].filter(Boolean).join(' · ')}</li>)}
                  </ol>
                </details>
              )}
              <div className="flex flex-wrap items-baseline justify-between gap-1">
                <h3 id="parcel-report-photos-title" className="text-sm font-semibold">Field photos</h3>
                <p id="parcel-report-photo-count" aria-live="polite" className="text-xs tabular-nums text-slate-600 dark:text-slate-300">{photos.length} of 4 selected</p>
              </div>
              <form id="parcel-report-form" onSubmit={generatePreview} className="mt-2 flex flex-wrap items-center gap-2">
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
                <label htmlFor="parcel-report-photos" className={button + ' cursor-pointer border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-600 peer-disabled:cursor-default peer-disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800'}>
                  <Images className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Choose photos
                </label>
                {photos.length > 0 && (
                  <button type="button" disabled={working} onClick={clearPhotos} className={button + ' px-2 text-slate-600 hover:bg-slate-200 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-700'}>
                    Clear photos
                  </button>
                )}
              </form>
              {thumbnails.length > 0 && (
                <ul aria-label="Selected field photos" className={`mt-3 grid grid-cols-4 gap-2 ${preview ? 'lg:grid-cols-2' : 'sm:max-w-xl'}`}>
                  {thumbnails.map(({ url, name }) => (
                    <li key={url} className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                      <img src={url} alt="" className="h-12 w-full bg-slate-100 object-contain sm:h-16 dark:bg-slate-800" />
                      <p title={name} className="truncate px-1.5 py-1 text-xs text-slate-600 dark:text-slate-300">{name}</p>
                    </li>
                  ))}
                </ul>
              )}
              <fieldset className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-200 pt-3 dark:border-slate-700" disabled={working}>
                <legend className="sr-only">PNG export settings</legend>
                <label className="min-w-0 text-xs font-semibold">
                  Resolution
                  <select value={width} onChange={(event) => setWidth(Number(event.target.value))} className={select}>
                    {MAP_REPORT_RESOLUTIONS.map((size) => (
                      <option key={size.width} value={size.width}>{size.width} × {size.height}</option>
                    ))}
                  </select>
                </label>
                <label className="min-w-0 text-xs font-semibold">
                  Print DPI
                  <select value={dpi} onChange={(event) => setDpi(Number(event.target.value))} className={select}>
                    {[96, 150, 300, 600].map((value) => <option key={value} value={value}>{value} DPI</option>)}
                  </select>
                </label>
              </fieldset>
              {preview && !previewMatchesSettings && <p role="status" className="mt-2 text-xs text-slate-600 dark:text-slate-300">Generate a new preview to apply these settings.</p>}
              {working && <p role="status" className="mt-3 text-sm text-slate-600 dark:text-slate-300">Loading satellite imagery and assembling the report…</p>}
              {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</p>}
            </section>
            {preview && <img src={preview.url} alt="Plotted area report preview" className="block h-auto w-full min-w-0 rounded-lg border border-slate-200 dark:border-slate-700" />}
          </div>
        </div>

        <footer className="flex shrink-0 gap-2 border-t border-slate-200 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:justify-end sm:px-6 sm:py-3 dark:border-slate-700">
          <button type="submit" form="parcel-report-form" disabled={working} className={button + ' min-w-0 flex-1 disabled:opacity-50 sm:flex-none ' + (preview ? 'border border-slate-300 hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800' : 'bg-emerald-700 text-white hover:bg-emerald-800')}>
            {working ? 'Generating…' : 'Generate preview'}
          </button>
          {previewMatchesSettings && (
            <a href={preview.url} download={fileTitle ? `${fileTitle}_plotted_area.png` : 'plotted_area.png'} className={button + ' min-w-0 flex-1 bg-emerald-700 text-white hover:bg-emerald-800 sm:flex-none'}>
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" /> Download PNG
            </a>
          )}
        </footer>
      </div>
    </dialog>
  );
}

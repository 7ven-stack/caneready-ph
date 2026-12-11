import { useEffect, useRef, useState } from 'react';
import { Camera, FileImage, LoaderCircle, Truck } from 'lucide-react';
import { combineMillReports, parseMillReport, parseMillTicket, removeMillReportRules } from '../utils/parseMillTicket.js';

const reportDateFormat = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' });
const reportRateFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const ACTION_CLASS = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:opacity-60';
const SECONDARY_ACTION = ACTION_CLASS + ' border border-slate-300 text-slate-700 enabled:hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:enabled:hover:bg-slate-800';

async function loadTicketImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = url;
    });
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function prepareTicketImage(image, cleanTable = false) {
  const scale = Math.min(1, (cleanTable ? 2400 : 1600) / Math.max(image.naturalWidth, image.naturalHeight));
  let canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The photo could not be prepared.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  if (cleanTable) {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    removeMillReportRules(pixels.data, pixels.width, pixels.height);
    ctx.putImageData(pixels, 0, 0);

    // Enlarge small text after removing the grid and leave a margin around cropped tables.
    const detailScale = Math.min(3, 2400 / Math.max(canvas.width, canvas.height));
    const padding = 16;
    const detail = document.createElement('canvas');
    detail.width = Math.round(canvas.width * detailScale) + padding * 2;
    detail.height = Math.round(canvas.height * detailScale) + padding * 2;
    const detailContext = detail.getContext('2d');
    if (!detailContext) throw new Error('The photo could not be prepared.');
    detailContext.fillStyle = '#fff';
    detailContext.fillRect(0, 0, detail.width, detail.height);
    detailContext.drawImage(canvas, padding, padding, detail.width - padding * 2, detail.height - padding * 2);
    canvas.width = 0;
    canvas.height = 0;
    canvas = detail;
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      canvas.width = 0;
      canvas.height = 0;
      if (blob) resolve(blob);
      else reject(new Error('The photo could not be encoded.'));
    });
  });
}

export default function MillTicketScanner({ lotId, today, entries, onRead, onImport, disabled }) {
  const input = useRef(null);
  const camera = useRef(null);
  const currentScan = useRef(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [report, setReport] = useState(null);
  const [excludedIds, setExcludedIds] = useState(new Set());
  const existingIds = new Set(entries.map(({ id }) => id));
  const available = report?.rows.filter(({ id, date, conflict }) => !existingIds.has(id) && !conflict && date <= today) ?? [];
  const selected = available.filter(({ id }) => !excludedIds.has(id));
  const controlsDisabled = disabled || busy || saving;

  useEffect(() => () => {
    const scan = currentScan.current;
    currentScan.current = null;
    if (scan?.worker) {
      void scan.worker.terminate().catch(() => {});
      scan.worker = null;
    }
  }, []);

  async function scanFile(file) {
    if (!file || currentScan.current) return;
    const scan = { worker: null };
    currentScan.current = scan;
    setBusy(true);
    setNotice('Opening the photo…');
    setReport(null);
    setExcludedIds(new Set());
    let failureMessage = 'This photo couldn’t be opened. Choose a JPG or PNG, or take a new photo.';
    try {
      const image = await loadTicketImage(file);
      if (currentScan.current !== scan) return;
      const preparedImage = await prepareTicketImage(image);
      if (currentScan.current !== scan) return;
      failureMessage = 'The scanner couldn’t start. Reload this page and try again, or enter the readings manually.';
      setNotice('Starting the scanner…');
      const { createMillTicketWorker, PSM } = await import('../utils/millTicketOcr.js');
      if (currentScan.current !== scan) return;
      scan.worker = await createMillTicketWorker();
      if (currentScan.current !== scan) return;
      failureMessage = 'The scan stopped while reading the photo. Try a closer photo or enter the readings manually.';
      setNotice('Reading the photo for delivery dates, weights, and mill rates.');
      const { data } = await scan.worker.recognize(preparedImage);
      if (currentScan.current !== scan) return;
      const firstReport = parseMillReport(data.text);
      let secondReport = null;
      let detailedScanFailed = false;
      let values = firstReport ? null : parseMillTicket(data.text);
      if (firstReport || values.netTons === null || values.lkgTc === null) {
        try {
          const detailedImage = await prepareTicketImage(image, true);
          if (currentScan.current !== scan) return;
          await scan.worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
          if (currentScan.current !== scan) return;
          const { data: detailed } = await scan.worker.recognize(detailedImage);
          if (currentScan.current !== scan) return;
          secondReport = parseMillReport(detailed.text);
          if (!firstReport && !secondReport) {
            const detailedValues = parseMillTicket(detailed.text);
            values = {
              netTons: values.netTons ?? detailedValues.netTons,
              lkgTc: values.lkgTc ?? detailedValues.lkgTc,
            };
          }
        } catch {
          detailedScanFailed = true;
        }
      }
      if (currentScan.current !== scan) return;
      if (firstReport || secondReport) {
        const combined = combineMillReports(firstReport, secondReport);
        setReport(combined);
        if (!combined.rows.length) setNotice('No delivery rows could be read. Try a closer, straight-on photo of the table.');
        else if (detailedScanFailed) setNotice('The detailed scan stopped. Compare the recovered deliveries with your report.');
        else setNotice('');
        return;
      }
      if (values.netTons === null && values.lkgTc === null) {
        setNotice('No net cane weight or LKG/TC was found. Try a close-up of those fields or enter the readings manually.');
        return;
      }
      onRead(values);
      setNotice('Ticket readings added to the manual entry. Review them before saving.');
    } catch {
      if (currentScan.current === scan) setNotice(failureMessage);
    } finally {
      if (scan.worker) void scan.worker.terminate().catch(() => {});
      if (currentScan.current === scan) {
        currentScan.current = null;
        setBusy(false);
      }
    }
  }

  function chooseFile(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!controlsDisabled) void scanFile(file);
  }

  async function importSelected() {
    if (controlsDisabled || !selected.length) return;
    setSaving(true);
    setNotice('');
    try {
      const result = await onImport(selected);
      const count = result.importedCount;
      if (result.queued) {
        setNotice(`${count} ${count === 1 ? 'delivery' : 'deliveries'} added to this parcel and pending sync.`);
      } else if (result.ok) {
        setNotice(count
          ? `Imported ${count} ${count === 1 ? 'delivery' : 'deliveries'} to this parcel.`
          : 'These deliveries are already in this parcel’s harvest log.');
      } else {
        setNotice(result.error || 'Couldn’t import these deliveries. Try again.');
      }
    } catch {
      setNotice('Couldn’t import these deliveries. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Scan mill ticket" className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700 dark:bg-slate-800/40">
      <div className="flex items-start gap-3">
        <Truck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Scan mill ticket</h4>
          <p className="mt-1 break-words text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Scan a ticket, weekly report, or delivery spreadsheet for <strong className="font-semibold">{lotId}</strong>.
          </p>
        </div>
      </div>
      <input ref={input} type="file" accept="image/*" hidden onChange={chooseFile} />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={chooseFile} />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={controlsDisabled} onClick={() => input.current?.click()} className={SECONDARY_ACTION}>
          {busy ? <LoaderCircle className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : <FileImage className="h-4 w-4" aria-hidden="true" />}
          {busy ? 'Scanning…' : 'Choose photo'}
        </button>
        <button type="button" disabled={controlsDisabled} onClick={() => camera.current?.click()} className={SECONDARY_ACTION}>
          <Camera className="h-4 w-4" aria-hidden="true" />
          Take photo
        </button>
      </div>
      <p role="status" className="text-xs leading-relaxed text-slate-700 empty:hidden dark:text-slate-200">
        {notice}
      </p>
      {report?.rows.length > 0 && (
        <fieldset disabled={controlsDisabled} className="min-w-0 space-y-2.5 border-t border-slate-200 pt-3 dark:border-slate-700">
          <legend className="sr-only">Review deliveries</legend>
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <h5 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Review deliveries</h5>
            {available.length > 1 && (
              <button type="button" onClick={() => setExcludedIds(new Set(selected.length === available.length ? available.map(({ id }) => id) : []))}
                className={ACTION_CLASS + ' text-emerald-800 enabled:hover:bg-emerald-100 dark:text-emerald-300 dark:enabled:hover:bg-emerald-900'}>
                {selected.length === available.length ? 'Clear selection' : 'Select all'}
              </button>
            )}
          </div>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Compare the rows with your report. Imported deliveries count toward production and leave hectares unchanged.
          </p>
          {report.hasUnreadRows && (
            <p className="text-xs font-medium text-amber-800 dark:text-amber-200">Some rows couldn’t be read. Scan a closer photo to pick up missing deliveries.</p>
          )}
          <ul className="max-h-64 divide-y divide-slate-200 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-700 dark:border-slate-700">
            {report.rows.map((row) => {
              const status = existingIds.has(row.id) ? 'Already logged'
                : row.conflict ? 'Readings differ · rescan' : row.date > today ? 'Future delivery date' : '';
              return (
                <li key={row.id}>
                  <label className="flex min-h-12 items-center gap-3 px-3 py-2 text-xs has-[:enabled]:cursor-pointer has-[:enabled]:hover:bg-emerald-50 dark:has-[:enabled]:hover:bg-emerald-950/40">
                    <input type="checkbox" checked={!status && !excludedIds.has(row.id)} disabled={Boolean(status)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setExcludedIds((current) => {
                          const next = new Set(current);
                          if (checked) next.delete(row.id);
                          else next.add(row.id);
                          return next;
                        });
                      }}
                      className="h-4 w-4 shrink-0 accent-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600" />
                    <span className="min-w-0 flex-1 space-y-0.5 break-words">
                      <span className="block font-semibold text-slate-900 dark:text-slate-100">
                        <time dateTime={row.date}>{reportDateFormat.format(new Date(row.date))}</time>
                        {row.ticket && ` · Ticket ${row.ticket}`}
                      </span>
                      <span className="block tabular-nums text-slate-600 dark:text-slate-300">
                        {status || `${row.car ? `Car ${row.car} · ` : ''}${row.netTons.toFixed(3)} MT · ${reportRateFormat.format(row.lkgTc)} LKG/TC`}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          <button type="button" disabled={!selected.length} onClick={() => void importSelected()}
            className={ACTION_CLASS + ' w-full bg-emerald-700 text-emerald-50 enabled:hover:bg-emerald-800'}>
            {saving ? 'Importing…' : selected.length > 0
              ? `Import ${selected.length} ${selected.length === 1 ? 'delivery' : 'deliveries'}`
              : available.length ? 'Select deliveries to import' : 'No deliveries ready to import'}
          </button>
        </fieldset>
      )}
    </section>
  );
}

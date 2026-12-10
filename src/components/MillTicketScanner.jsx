import { useEffect, useRef, useState } from 'react';
import { Camera, LoaderCircle } from 'lucide-react';
import { parseMillTicket, parseSpreadsheetMillReport, parseWeeklyMillReport, removeMillReportRules } from '../utils/parseMillTicket.js';

const reportDateFormat = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' });
const reportRateFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 3 });

async function prepareTicketImage(file, cleanTable = false) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, (cleanTable ? 2400 : 1600) / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (cleanTable) {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      removeMillReportRules(pixels.data, pixels.width, pixels.height);
      ctx.putImageData(pixels, 0, 0);
    }
    if (!cleanTable) return canvas;

    // Enlarge small text after clearing the grid and leave room around cropped tables.
    const detailScale = Math.min(3, 2400 / Math.max(canvas.width, canvas.height));
    const padding = 16;
    const detail = document.createElement('canvas');
    detail.width = Math.round(canvas.width * detailScale) + padding * 2;
    detail.height = Math.round(canvas.height * detailScale) + padding * 2;
    const detailContext = detail.getContext('2d');
    detailContext.fillStyle = '#fff';
    detailContext.fillRect(0, 0, detail.width, detail.height);
    detailContext.drawImage(canvas, padding, padding, detail.width - padding * 2, detail.height - padding * 2);
    return detail;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function MillTicketScanner({ onRead }) {
  const input = useRef(null);
  const currentScan = useRef(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [deliveries, setDeliveries] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const selected = deliveries.find(({ id }) => id === selectedId);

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
    setNotice('');
    setDeliveries([]);
    setSelectedId('');
    try {
      const canvas = await prepareTicketImage(file);
      const { createWorker, PSM } = await import('tesseract.js');
      if (currentScan.current !== scan) return;
      scan.worker = await createWorker('eng');
      if (currentScan.current !== scan) return;
      const { data } = await scan.worker.recognize(canvas);
      if (currentScan.current !== scan) return;
      let report = parseSpreadsheetMillReport(data.text) ?? parseWeeklyMillReport(data.text);
      let values = report === null ? parseMillTicket(data.text) : null;
      if (report !== null || (values.netTons === null && values.lkgTc === null)) {
        const detailedImage = await prepareTicketImage(file, true);
        if (currentScan.current !== scan) return;
        await scan.worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
        if (currentScan.current !== scan) return;
        const { data: detailed } = await scan.worker.recognize(detailedImage);
        if (currentScan.current !== scan) return;
        const detailedReport = parseSpreadsheetMillReport(detailed.text) ?? parseWeeklyMillReport(detailed.text);
        if (detailedReport !== null && (report === null || detailedReport.length >= report.length)) report = detailedReport;
        if (report === null) values = parseMillTicket(detailed.text);
      }
      if (report !== null) {
        setDeliveries(report);
        setNotice(report.length
          ? `${report.length} ${report.length === 1 ? 'delivery' : 'deliveries'} read. Choose one and check the readings before applying.`
          : 'Delivery table detected. Try a clearer image of the table to read the rows.');
        return;
      }
      if (values.netTons === null && values.lkgTc === null) {
        setNotice('No net cane weight or LKG/TC was found. Try a close-up of those fields or enter the readings manually.');
        return;
      }
      onRead(values);
      setNotice('Review any scanned values before saving.');
    } catch {
      if (currentScan.current === scan) setNotice('Scanning couldn’t finish. Try again or enter the readings manually.');
    } finally {
      if (scan.worker) void scan.worker.terminate().catch(() => {});
      if (currentScan.current === scan) {
        currentScan.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <div className="space-y-1.5">
      <input ref={input} type="file" accept="image/*" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        void scanFile(file);
      }} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-700 px-3 text-xs font-semibold text-emerald-800 enabled:hover:bg-emerald-50 focus-visible:outline-emerald-600 disabled:opacity-60 dark:border-emerald-500 dark:text-emerald-200 dark:enabled:hover:bg-emerald-950">
        {busy ? <LoaderCircle className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : <Camera className="h-4 w-4" aria-hidden="true" />}
        {busy ? 'Scanning…' : 'Scan Mill Ticket'}
      </button>
      <p role="status" className="text-xs text-slate-600 empty:hidden dark:text-slate-300">{notice}</p>
      {deliveries.length > 0 && (
        <div className="space-y-2">
          <label className="block space-y-1 text-xs font-medium text-slate-700 dark:text-slate-200">
            <span>Delivery from report</span>
            <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}
              className="block min-h-10 w-full rounded-lg border border-slate-300 bg-slate-50 px-2 text-slate-900 focus-visible:outline-emerald-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100">
              <option value="">Choose a delivery</option>
              {deliveries.map((row) => (
                <option key={row.id} value={row.id}>
                  {reportDateFormat.format(new Date(row.date))}
                  {row.ticket ? ` · Car ${row.car} · Ticket ${row.ticket}` : ` · ${row.netTons.toFixed(3)} MT`}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs tabular-nums text-slate-700 dark:text-slate-200">
                {selected.netTons.toFixed(3)} MT · {reportRateFormat.format(selected.lkgTc)} LKG/TC
              </span>
              <button type="button" onClick={() => {
                onRead(selected);
                setNotice('Readings applied. Confirm the harvest date and review the form before saving.');
              }} className="min-h-10 rounded-lg border border-emerald-700 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 focus-visible:outline-emerald-600 dark:border-emerald-500 dark:text-emerald-200 dark:hover:bg-emerald-950">
                Use delivery
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Camera, LoaderCircle } from 'lucide-react';
import { parseMillTicket } from '../utils/parseMillTicket.js';

async function prepareTicketImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function MillTicketScanner({ onRead }) {
  const input = useRef(null);
  const currentScan = useRef(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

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
    try {
      const canvas = await prepareTicketImage(file);
      const { createWorker } = await import('tesseract.js');
      if (currentScan.current !== scan) return;
      scan.worker = await createWorker('eng');
      if (currentScan.current !== scan) return;
      const { data } = await scan.worker.recognize(canvas);
      if (currentScan.current !== scan) return;
      const values = parseMillTicket(data.text);
      if (values.netTons === null && values.lkgTc === null) {
        setNotice('No net cane weight or LKG/TC was found. Try a clearer photo or enter the readings manually.');
        return;
      }
      onRead(values);
      setNotice('Review any scanned values before saving.');
    } catch {
      if (currentScan.current === scan) setNotice('The ticket could not be scanned. Try a clear, well-lit photo or enter the readings manually.');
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
      <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={(event) => {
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
    </div>
  );
}

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Copy } from 'lucide-react';
import { DEFAULT_PLOT_APPEARANCE } from '../utils/parcelMapReport.js';

const OUTLINE_WIDTHS = [2, 4, 6];
const FILL_OPACITIES = [0.25, 0.5, 0.55, 0.75, 1];
const STATUS_SWATCH = 'linear-gradient(135deg, #38a582 33%, #e6b250 33% 66%, #8793a4 66%)';
const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600';
const clamp = (value, max = 1) => Math.max(0, Math.min(max, value));

function hexToHsv(color) {
  const [r, g, b] = color.slice(1).match(/../g).map((part) => parseInt(part, 16) / 255);
  const v = Math.max(r, g, b);
  const delta = v - Math.min(r, g, b);
  if (!delta) return { h: 0, s: 0, v };
  const hue = v === r ? (g - b) / delta : v === g ? 2 + (b - r) / delta : 4 + (r - g) / delta;
  return { h: (hue * 60 + 360) % 360, s: delta / v, v };
}

function hsvToHex({ h, s, v }) {
  const channel = (offset) => {
    const step = (offset + h / 60) % 6;
    const value = v - v * s * Math.max(0, Math.min(step, 4 - step, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

function CustomColorDialog({ color, onDone, onCancel }) {
  const id = useId();
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const cancelRef = useRef(null);
  const doneRef = useRef(null);
  const [digits, setDigits] = useState(color.slice(1));
  const [copyStatus, setCopyStatus] = useState('');
  const isValid = /^[0-9a-f]{6}$/i.test(digits);
  const invalid = /[^0-9a-f]/i.test(digits);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    inputRef.current.focus();
    inputRef.current.select();
    return () => dialog.close();
  }, []);

  function dismiss() {
    dialogRef.current.close();
    onCancel();
  }

  function apply() {
    if (!isValid) return;
    dialogRef.current.close();
    onDone(`#${digits.toLowerCase()}`);
  }

  async function copyColor() {
    try {
      await navigator.clipboard.writeText(`#${digits.toLowerCase()}`);
      setCopyStatus('Copied hex code.');
    } catch {
      inputRef.current?.focus();
      inputRef.current?.select();
      setCopyStatus('Copy unavailable. The code is selected for manual copying.');
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={id}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); dismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter' && event.target === inputRef.current) {
          event.preventDefault();
          apply();
        }
        if (event.key !== 'Tab') return;
        const last = isValid ? doneRef.current : cancelRef.current;
        if (event.shiftKey && event.target === inputRef.current) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && event.target === last) {
          event.preventDefault();
          inputRef.current.focus();
        }
      }}
      className="fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-[17.5rem] rounded-[1.75rem] border-0 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-black/50 dark:bg-slate-900 dark:text-white"
    >
      <div className="space-y-4 p-6">
        <h4 id={id} className="text-xl font-semibold tracking-tight">Custom color</h4>
        <div>
          <div className="flex items-center gap-2 rounded-t border-b-2 border-[#172c64] bg-slate-100 px-3 dark:border-blue-400 dark:bg-slate-800">
            <span aria-hidden="true" className="font-mono text-sm text-slate-500 dark:text-slate-400">#</span>
            <input
              ref={inputRef}
              aria-label="Hex color code"
              aria-describedby={id + '-hint'}
              aria-invalid={invalid}
              autoComplete="off"
              spellCheck={false}
              value={digits}
              onChange={(event) => {
                setDigits(event.target.value.trim().replace(/^#/, '').slice(0, 6));
                setCopyStatus('');
              }}
              className="min-h-11 min-w-0 flex-1 bg-transparent font-mono text-base lg:text-sm outline-none"
            />
            <button type="button" aria-label="Copy hex code" title="Copy hex code" disabled={!isValid} onClick={copyColor} className={`grid h-11 w-11 lg:h-8 lg:w-8 shrink-0 place-items-center rounded text-slate-600 hover:bg-slate-200 disabled:opacity-40 dark:text-slate-300 dark:hover:bg-slate-700 ${focusRing}`}>
              <Copy className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-1 flex justify-between gap-2 text-xs">
            <span id={id + '-hint'} className={invalid ? 'text-rose-700 dark:text-rose-300' : 'sr-only'}>Enter six hexadecimal digits (0–9 or A–F).</span>
            <span className="ml-auto shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{digits.length}/6</span>
          </div>
          <p role="status" className={copyStatus ? 'mt-1 text-xs text-slate-600 dark:text-slate-300' : 'sr-only'}>{copyStatus}</p>
        </div>
        <div className="flex justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={dismiss} className={`min-h-11 lg:min-h-10 rounded-full px-3 text-sm font-semibold text-[#172c64] hover:bg-slate-100 dark:text-blue-200 dark:hover:bg-slate-800 ${focusRing}`}>Cancel</button>
          <button ref={doneRef} type="button" onClick={apply} disabled={!isValid} className={`min-h-11 lg:min-h-10 rounded-full bg-[#172c64] px-5 text-sm font-semibold text-white hover:bg-[#204382] disabled:opacity-50 ${focusRing}`}>Done</button>
        </div>
      </div>
    </dialog>
  );
}

export function ColorPicker({ label, color, onSave, onCancel }) {
  const id = useId();
  const dialogRef = useRef(null);
  const gradientRef = useRef(null);
  const hexButtonRef = useRef(null);
  const saveRef = useRef(null);
  const [hsv, setHsv] = useState(() => hexToHsv(color));
  const [editingHex, setEditingHex] = useState(false);
  const hex = hsvToHex(hsv);
  const saturation = Math.round(hsv.s * 100);
  const brightness = Math.round(hsv.v * 100);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    gradientRef.current.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  function pickColor(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    setHsv((current) => ({
      ...current,
      s: clamp((event.clientX - bounds.left) / bounds.width),
      v: 1 - clamp((event.clientY - bounds.top) / bounds.height),
    }));
  }

  function nudgeColor(event) {
    const step = event.shiftKey ? 0.1 : 0.01;
    const direction = {
      ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowDown: [0, -step], ArrowUp: [0, step],
      Home: [-1, 0], End: [1, 0],
    }[event.key];
    if (!direction) return;
    event.preventDefault();
    setHsv(({ h, s, v }) => ({ h, s: clamp(s + direction[0]), v: clamp(v + direction[1]) }));
  }

  function dismiss() {
    dialogRef.current.close();
    onCancel();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target.tagName !== 'BUTTON') event.preventDefault();
        if (event.key !== 'Tab') return;
        const fromFirst = event.shiftKey && event.target === hexButtonRef.current;
        const fromLast = !event.shiftKey && event.target === saveRef.current;
        if (!fromFirst && !fromLast) return;
        event.preventDefault();
        (fromFirst ? saveRef : hexButtonRef).current.focus();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh_-_1.5rem)] w-[calc(100%_-_1.5rem)] max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/45 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
    >
      <div className="space-y-4 p-4 sm:p-6">
        <header className="flex items-center gap-3">
          <span aria-hidden="true" className="h-12 w-12 shrink-0 rounded-lg border border-black/15" style={{ backgroundColor: hex }} />
          <div>
            <h3 id={id} className="text-sm font-semibold">{label} color</h3>
            <button ref={hexButtonRef} type="button" aria-haspopup="dialog" aria-label={`Enter custom color, current value ${hex}`} onClick={() => {
              hexButtonRef.current.focus({ preventScroll: true });
              setEditingHex(true);
            }} className={`mt-1 min-h-8 rounded-full bg-[#10466e] px-3 font-mono text-xs font-semibold text-white hover:bg-[#155780] ${focusRing}`}>
              {hex}
            </button>
          </div>
        </header>
        <div
          ref={gradientRef}
          tabIndex={0}
          role="slider"
          aria-label="Saturation and brightness"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={saturation}
          aria-valuetext={`Saturation ${saturation}%, brightness ${brightness}%`}
          aria-describedby={id + '-keys'}
          onKeyDown={nudgeColor}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            pickColor(event);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) pickColor(event);
          }}
          className={`relative h-[min(32dvh,14rem)] min-h-24 touch-none cursor-crosshair rounded-md ${focusRing}`}
          style={{ background: `linear-gradient(transparent, #000), linear-gradient(90deg, #fff, hsl(${hsv.h} 100% 50%))` }}
        >
          <span aria-hidden="true" className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_#0008]" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hex }} />
        </div>
        <p id={id + '-keys'} className="sr-only">Use left and right for saturation, up and down for brightness. Hold Shift for larger changes.</p>
        <input
          aria-label="Hue"
          type="range"
          min="0"
          max="360"
          value={hsv.h}
          onChange={(event) => setHsv((current) => ({ ...current, h: Number(event.target.value) }))}
          className={`h-11 lg:h-9 w-full cursor-pointer appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[linear-gradient(90deg,red,yellow,lime,cyan,blue,magenta,red)] [&::-webkit-slider-thumb]:-mt-2 [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-[#172c64] [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-[linear-gradient(90deg,red,yellow,lime,cyan,blue,magenta,red)] [&::-moz-range-thumb]:h-5 [&::-moz-range-thumb]:w-5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-[#172c64] ${focusRing}`}
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={dismiss} className={`min-h-11 lg:min-h-10 rounded-full px-4 text-sm font-semibold text-[#172c64] hover:bg-slate-100 dark:text-blue-200 dark:hover:bg-slate-800 ${focusRing}`}>Cancel</button>
          <button ref={saveRef} type="button" onClick={() => { dialogRef.current.close(); onSave(hex); }} className={`min-h-11 lg:min-h-10 rounded-full bg-[#172c64] px-5 text-sm font-semibold text-white hover:bg-[#204382] ${focusRing}`}>Save</button>
        </div>
      </div>
      {editingHex && <CustomColorDialog color={hex} onCancel={() => setEditingHex(false)} onDone={(value) => {
        setHsv(hexToHsv(value));
        setEditingHex(false);
      }} />}
    </dialog>
  );
}

export default function PlotAppearanceSettings({ appearance, onChange, disabled, expanded }) {
  const [picker, setPicker] = useState(null);
  const inputFrame = 'min-w-0 rounded-md border border-slate-300 px-1.5 dark:border-slate-600';
  const control = `flex h-11 lg:h-8 w-full items-center justify-between gap-1 rounded-sm px-1 text-base lg:text-xs ${focusRing}`;
  const rows = [
    { label: 'Outline', property: 'outlineWidth', caption: 'Width', values: OUTLINE_WIDTHS, format: (value) => `${value} px`, colorKey: 'outlineColor', initialColor: '#ffffff' },
    { label: 'Fill', property: 'fillOpacity', caption: 'Opacity', values: FILL_OPACITIES, format: (value) => `${Math.round(value * 100)}%`, colorKey: 'fillColor', initialColor: '#8793a4' },
  ];

  return (
    <details open={expanded || undefined} className="group shrink-0 rounded-lg border border-slate-200 text-sm dark:border-slate-700">
      <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 [&::-webkit-details-marker]:hidden ${focusRing}`}>
        Plot appearance
        <ChevronDown className="h-4 w-4 text-slate-500 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <fieldset disabled={disabled} className="min-w-0 space-y-2 border-t border-slate-200 px-3 pb-3 pt-2 disabled:opacity-60 dark:border-slate-700">
        {rows.map((row) => (
          <div key={row.label} className="grid grid-cols-[3.25rem_1fr_1fr] items-center gap-1.5">
            <span className="text-xs font-semibold">{row.label}</span>
            <fieldset className={inputFrame}>
              <legend className="px-1 text-xs text-slate-500 dark:text-slate-400">{row.caption}</legend>
              <select aria-label={`${row.label} ${row.caption.toLowerCase()}`} value={appearance[row.property]} onChange={(event) => onChange({ ...appearance, [row.property]: Number(event.target.value) })} className={control + ' bg-transparent dark:[color-scheme:dark]'}>
                {row.values.map((value) => <option key={value} value={value}>{row.format(value)}</option>)}
              </select>
            </fieldset>
            <fieldset className={inputFrame}>
              <legend className="px-1 text-xs text-slate-500 dark:text-slate-400">Color</legend>
              <button type="button" aria-haspopup="dialog" aria-label={`${row.label} color, ${appearance[row.colorKey] ?? 'by harvest status'}`} onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                setPicker(row);
              }} className={control}>
                <span aria-hidden="true" className="h-5 w-5 rounded border border-slate-500/40" style={{ background: appearance[row.colorKey] ?? STATUS_SWATCH }} />
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              </button>
            </fieldset>
          </div>
        ))}
        {Object.entries(DEFAULT_PLOT_APPEARANCE).some(([key, value]) => appearance[key] !== value) && (
          <button type="button" onClick={() => onChange(DEFAULT_PLOT_APPEARANCE)} className={`inline-flex min-h-11 lg:min-h-0 items-center rounded text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-300 ${focusRing}`}>Reset appearance</button>
        )}
      </fieldset>
      {picker && (
        <ColorPicker
          label={picker.label}
          color={appearance[picker.colorKey] ?? picker.initialColor}
          onCancel={() => setPicker(null)}
          onSave={(color) => {
            onChange({ ...appearance, [picker.colorKey]: color });
            setPicker(null);
          }}
        />
      )}
    </details>
  );
}

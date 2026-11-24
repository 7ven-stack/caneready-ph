import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight, Check, ChevronDown, Download, ImagePlus, LoaderCircle,
  Map as MapIcon, Maximize2, Minimize2, Minus, PanelLeftClose, PanelLeftOpen,
  Plus, RefreshCw, RotateCcw, Sparkles, X, Undo2, Redo2, MessageSquare, Share2,
  SlidersHorizontal, Images, Palette, Type, Layers, Grip, Mouse, BringToFront, Trash2,
} from 'lucide-react';
import { DEFAULT_PLOT_APPEARANCE, getMapReportTitle, getReportTextDefaults, MAP_REPORT_RESOLUTIONS, prepareParcelMapReport, scaleMapReportPoint } from '../utils/parcelMapReport.js';
import { ReportPreviewCanvas, ReportTextSettings } from './ParcelMapReportEditing.jsx';
import PlotAppearanceSettings, { ColorPicker } from './PlotAppearanceSettings.jsx';
import { useMapReportDraft } from './useMapReportDraft.js';

// Chrome, Edge and Opera can ask where to save a file; other browsers fall back to a normal download.
const canPickLocation = typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
const areaFormat = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const resolutionOptions = MAP_REPORT_RESOLUTIONS.map(({ width, height }, index) => ({
  value: width,
  label: `${width} × ${height} px`,
  quality: ['Compact', 'Standard', 'High', 'Ultra HD'][index],
}));
const dpiOptions = [96, 150, 300, 600].map((value) => ({ value, label: `${value} DPI` }));
const photoCorners = ['TL', 'TR', 'BL', 'BR'];
const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600';
const editorTabs = [
  ['settings', 'Settings', SlidersHorizontal], ['photos', 'Photos', Images],
  ['styling', 'Styling', Palette], ['text', 'Text', Type], ['layers', 'Layers', Layers],
];

function focusDropdownOption(menu, option) {
  if (!option) return;
  option.focus({ preventScroll: true });
  const top = option.offsetTop;
  const bottom = top + option.offsetHeight;
  if (top < menu.scrollTop) menu.scrollTop = top;
  else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
}

function ExportDropdown({ label, value, options, onChange }) {
  const id = useId();
  const trigger = useRef(null);
  const list = useRef(null);
  const [position, setPosition] = useState(null);
  const isOpen = position !== null;
  const selection = options.find((option) => option.value === value);

  useEffect(() => {
    if (!isOpen) return;
    const menu = list.current;
    focusDropdownOption(menu, menu.querySelector('[aria-selected="true"]'));

    const dismissOnMovement = (event) => {
      if (event.target instanceof Node && menu.contains(event.target)) return;
      if (menu.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
      setPosition(null);
    };
    const dismissOnOutsideClick = (event) => {
      if (!menu.contains(event.target) && !trigger.current?.contains(event.target)) setPosition(null);
    };
    window.addEventListener('scroll', dismissOnMovement, true);
    window.addEventListener('resize', dismissOnMovement);
    document.addEventListener('pointerdown', dismissOnOutsideClick);
    return () => {
      window.removeEventListener('scroll', dismissOnMovement, true);
      window.removeEventListener('resize', dismissOnMovement);
      document.removeEventListener('pointerdown', dismissOnOutsideClick);
    };
  }, [isOpen]);

  function open() {
    const anchor = trigger.current.getBoundingClientRect();
    const dialog = trigger.current.closest('dialog').getBoundingClientRect();
    const gap = 4;
    const inset = 8;
    const below = Math.min(dialog.bottom, window.innerHeight) - anchor.bottom - gap - inset;
    const above = anchor.top - Math.max(dialog.top, 0) - gap - inset;
    const menuHeight = options.length * 40 + 10;
    const opensAbove = below < menuHeight && above > below;
    setPosition({
      left: anchor.left,
      width: anchor.width,
      maxHeight: Math.max(0, Math.min(menuHeight, opensAbove ? above : below)),
      ...(opensAbove ? { bottom: window.innerHeight - anchor.top + gap } : { top: anchor.bottom + gap }),
    });
  }

  function close() {
    setPosition(null);
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <div onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setPosition(null);
    }}>
      <span id={id + '-label'} className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-300">{label}</span>
      <button
        ref={trigger}
        type="button"
        aria-labelledby={`${id}-label ${id}-value`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? id : undefined}
        onClick={isOpen ? close : open}
        onKeyDown={(event) => {
          if (!isOpen && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault();
            open();
          } else if (isOpen && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
        className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium hover:border-emerald-600 aria-expanded:border-emerald-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 ${focusRing}`}
      >
        <span id={id + '-value'}>{selection.label}</span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 text-slate-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>
      {isOpen && (
        <div
          ref={list}
          id={id}
          role="listbox"
          aria-labelledby={id + '-label'}
          style={position}
          className="fixed z-30 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              close();
              return;
            }
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const items = Array.from(event.currentTarget.children);
            const index = items.indexOf(document.activeElement);
            const next = event.key === 'Home' ? 0
              : event.key === 'End' ? items.length - 1
              : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            focusDropdownOption(event.currentTarget, items[next]);
          }}
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={option.value === value}
              onClick={() => {
                onChange(option.value);
                close();
              }}
              className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-sm hover:bg-slate-50 aria-selected:bg-emerald-50 aria-selected:font-medium aria-selected:text-emerald-900 dark:hover:bg-slate-800 dark:aria-selected:bg-emerald-950 dark:aria-selected:text-emerald-200 focus-visible:ring-inset ${focusRing}`}
            >
              {option.label}
              {option.quality ? (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">{option.quality}</span>
              ) : option.value === value && <Check aria-hidden="true" className="h-4 w-4" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ParcelMapReportDialog({ report, imagery, onClose }) {
  const dialogRef = useRef(null);
  const photoInputRef = useRef(null);
  const appendPhotos = useRef(false);
  const requestRef = useRef(null);
  const shareButtonRef = useRef(null);
  const { draft, update, ready, status: draftStatus, travel, canUndo, canRedo } = useMapReportDraft(report);
  const { photos, excludedPlots, dirtyTextFields, photoPlacements, legendCenter, legendSize, headerSize, width, dpi,
    mapScale, arrows, transforms, plotStyles, plotOrder, comment, snapping } = draft;
  const plotAppearance = draft.plotAppearance ?? DEFAULT_PLOT_APPEARANCE;
  const [thumbnails, setThumbnails] = useState([]);
  const [preview, setPreview] = useState(null);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(true);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [panel, setPanel] = useState('settings');
  const [showComment, setShowComment] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [copying, setCopying] = useState(false);
  const [selection, setSelection] = useState([]);
  const [selectedPlotColor, setSelectedPlotColor] = useState(null);
  const [layoutDraft, setLayoutDraft] = useState(null);
  const [swapSource, setSwapSource] = useState(null);
  const thumbnailDrag = useRef(null);
  const [working, setWorking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const reportRef = useRef(null);
  const stageRef = useRef(null);
  const settingsRef = useRef(null);
  const pageRef = useRef(null);
  const zoomAnchor = useRef(null);
  const [savedAs, setSavedAs] = useState('');
  const [stageBox, setStageBox] = useState({ width: 0, height: 0 });

  useEffect(() => {
    dialogRef.current?.showModal();
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
      reportRef.current?.dispose();
    };
  }, []);

  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    zoomAnchor.current = null;
    if (!anchor || !pageRef.current) return;
    const stage = stageRef.current;
    const viewport = stage.getBoundingClientRect();
    const page = pageRef.current.getBoundingClientRect();
    stage.scrollLeft += page.left + page.width * anchor.x - viewport.left - stage.clientWidth / 2;
    stage.scrollTop += page.top + page.height * anchor.y - viewport.top - stage.clientHeight / 2;
  }, [previewZoom]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setStageBox({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(stageRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => setSavedAs(''), [preview, dirtyTextFields, excludedPlots, arrows, photoPlacements,
    legendCenter, legendSize, headerSize, mapScale, plotAppearance, plotStyles, plotOrder, transforms]);

  useEffect(() => {
    const urls = photos.map((file) => ({ file, url: URL.createObjectURL(file) }));
    setThumbnails(urls);
    return () => urls.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [photos]);

  function pickPhotos(append) {
    appendPhotos.current = append;
    photoInputRef.current?.click();
  }

  function selectPhotos(fileList, append = false) {
    if (!ready || saving) return;
    const files = Array.from(fileList);
    if (!files.length) return;
    if (files.length + (append ? photos.length : 0) > 4 || files.some((file) => file.type && !file.type.startsWith('image/'))) {
      setError('Choose up to four image files.');
      return;
    }
    if (append) {
      const usedSlots = new Set(photos.map((file, index) => photoPlacements.get(file)?.slot ?? index));
      const freeSlots = [0, 1, 2, 3].filter((slot) => !usedSlots.has(slot));
      update({ photos: [...photos, ...files], photoPlacements: new Map([...photoPlacements,
        ...files.map((file, index) => [file, { slot: freeSlots[index] }])]) });
    } else {
      update({ photos: files, photoPlacements: new Map(files.map((file, slot) => [file, { slot }])), arrows: {},
        transforms: Object.fromEntries(Object.entries(transforms).filter(([id]) => !id.startsWith('photo:'))) });
      setSelection((current) => current.filter((id) => !id.startsWith('photo:')));
    }
    setSwapSource(null);
    setError('');
  }

  async function generatePreview() {
    if (!ready || saving || !selectedParcels.length) return;
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setLayoutDraft(null);
    setWorking(true);
    setError('');
    let prepared = null;
    try {
      const settings = { width, dpi, photos, plotIds: selectedParcels.map(({ lot }) => String(lot.id)) };
      prepared = await prepareParcelMapReport({ ...report, parcels: selectedParcels, photos, imagery, width, dpi, signal: request.signal });
      if (request.signal.aborted) {
        prepared.dispose();
        return;
      }
      reportRef.current?.dispose();
      reportRef.current = prepared;
      setPreview({ prepared, ...settings });
    } catch (err) {
      prepared?.dispose();
      if (!request.signal.aborted) setError(err.message || 'Could not generate the map report.');
    } finally {
      if (requestRef.current === request) {
        requestRef.current = null;
        setWorking(false);
      }
      request.abort();
    }
  }

  useEffect(() => {
    if (!ready || saving || (preview && !isPreviewDirty)) return;
    const timer = setTimeout(() => { void generatePreview(); }, 120);
    return () => clearTimeout(timer);
  }, [ready, width, dpi, photos, excludedPlots, saving]);

  function moveArrow(index, arrow) {
    setLayoutDraft(null);
    update((current) => ({ arrows: { ...current.arrows,
      [index]: { ...arrow, end: scaleMapReportPoint(arrow.end, 1 / current.mapScale) } } }), `arrow:${index}`);
  }

  // Opens the system "Save as" dialog so the user picks the folder and file name.
  // The browser remembers the last folder used for this dialog.
  async function saveReport(pickLocation = canPickLocation) {
    if (!canSave) return;
    setSaving(true);
    setError('');
    try {
      const handle = pickLocation ? await window.showSaveFilePicker({
        id: 'parcel-report',
        startIn: 'downloads',
        suggestedName: downloadName,
        types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }],
      }) : null;
      const blob = await preview.prepared.render(null, previewLayout);
      if (handle) {
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = downloadName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setSavedAs(handle?.name ?? downloadName);
    } catch (err) {
      if (err.name === 'AbortError') return; // the user closed the dialog
      setError(err.message || 'Could not save the file.');
    } finally {
      setSaving(false);
    }
  }

  function removePhoto(index) {
    const remap = (items, prefix = '') => Object.fromEntries(Object.entries(items).flatMap(([key, value]) => {
      if (prefix && !key.startsWith(prefix)) return [[key, value]];
      const position = Number(key.slice(prefix.length));
      return position === index ? [] : [[prefix + (position > index ? position - 1 : position), value]];
    }));
    update((current) => {
      const placements = new Map(current.photoPlacements);
      placements.delete(current.photos[index]);
      return { photos: current.photos.filter((_, position) => position !== index), photoPlacements: placements,
        arrows: remap(current.arrows), transforms: remap(current.transforms, 'photo:') };
    });
    setSelection((current) => current.flatMap((id) => {
      if (!id.startsWith('photo:')) return [id];
      const position = Number(id.slice(6));
      return position === index ? [] : [`photo:${position > index ? position - 1 : position}`];
    }));
    setSwapSource(null);
    setError('');
  }

  function togglePlot(index) {
    if (!excludedPlots.has(index)) {
      setSelection((current) => current.filter((id) => id !== `plot:${parcels[index].lot.id}`));
    }
    update((current) => {
      const next = new Set(current.excludedPlots);
      if (next.has(index)) next.delete(index);
      else if (parcels.length - next.size > 1) next.add(index);
      return { excludedPlots: next };
    });
  }

  function editReportText(field, value) {
    update((current) => ({ dirtyTextFields: { ...current.dirtyTextFields, [field]: value } }), `text:${field}`);
  }

  function swapPhotos(files, from, to) {
    if (from === to || !files[from] || !files[to]) return;
    const first = files[from];
    const second = files[to];
    update((current) => {
      const next = new Map(current.photoPlacements);
      next.set(first, next.get(second) ?? { slot: to });
      next.set(second, current.photoPlacements.get(first) ?? { slot: from });
      return { photoPlacements: next, arrows: reattachedArrows(current, [first, second]) };
    });
    setSwapSource(null);
  }

  function reattachedArrows(current, files) {
    return Object.fromEntries(Object.entries(current.arrows).map(([index, arrow]) =>
      [index, files.includes(current.photos[index]) ? { ...arrow, attachToPhoto: true } : arrow]));
  }

  function placeReportItem(index, center, swapTarget) {
    setLayoutDraft(null);
    if (index === 'legend') {
      update({ legendCenter: center });
    } else if (swapTarget >= 0) {
      swapPhotos(preview.photos, index, swapTarget);
    } else {
      const file = preview.photos[index];
      update((current) => ({
        photoPlacements: new Map(current.photoPlacements).set(file, { slot: current.photoPlacements.get(file)?.slot ?? index, center }),
        arrows: reattachedArrows(current, [file]),
      }));
    }
  }

  function resetLayout() {
    update({ photoPlacements: new Map(photos.map((file, slot) => [file, { slot }])),
      legendCenter: null, legendSize: null, headerSize: null, mapScale: 1, arrows: {}, transforms: {}, plotOrder: [] });
    setLayoutDraft(null);
    setSwapSource(null);
  }

  function resizeReportBox({ index, size, center, scale }) {
    setLayoutDraft(null);
    if (index === 'map') {
      update({ mapScale: scale }, 'map-scale');
    } else if (index === 'legend-size') {
      update({ legendSize: size, legendCenter: center });
    } else {
      update((current) => ({ headerSize: { ...current.headerSize, ...size } }));
    }
  }

  function updatePlotStyle(patch) {
    update((current) => ({ plotStyles: {
      ...current.plotStyles,
      ...Object.fromEntries(plotSelection.map((id) => [id, { ...current.plotStyles[id], ...patch }])),
    } }));
  }

  function resetSelectedPlotStyles() {
    update((current) => ({ plotStyles: Object.fromEntries(Object.entries(current.plotStyles)
      .filter(([id]) => !plotSelection.includes(id))) }));
  }

  function removeSelectedPlots() {
    const ids = new Set(plotSelection);
    update((current) => {
      const next = new Set(current.excludedPlots);
      parcels.forEach(({ lot }, index) => {
        if (ids.has(String(lot.id)) && parcels.length - next.size > 1) next.add(index);
      });
      return { excludedPlots: next };
    });
    setSelection((current) => current.filter((id) => !id.startsWith('plot:')));
  }

  function renderPlotTools() {
    return <div role="group" aria-label="Selected plot styling" className="flex flex-wrap items-center justify-center gap-1 text-xs">
      {['outlineColor', 'fillColor'].map((field) => {
        const label = field === 'outlineColor' ? 'Outline' : 'Fill';
        const color = selectedPlotStyle[field] ?? (field === 'fillColor' ? '#8793a4' : '#ffffff');
        return <button type="button" key={field} aria-haspopup="dialog" aria-label={`Selected plot ${label.toLowerCase()} color`}
          onClick={() => setSelectedPlotColor({ field, label, color })} className={`flex min-h-8 items-center gap-1 rounded bg-slate-800 px-1.5 hover:bg-slate-700 ${focusRing}`}>
          <span aria-hidden="true" className="h-4 w-4 rounded border border-slate-400" style={{ background: color }} />
          <span>{label}</span>
        </button>;
      })}
      <div className="flex items-center">
        <button type="button" aria-label="Decrease outline thickness" disabled={selectedPlotStyle.outlineWidth <= 1} onClick={() => updatePlotStyle({ outlineWidth: selectedPlotStyle.outlineWidth - 1 })} className={plotToolButton}><Minus className="h-3.5 w-3.5" /></button>
        <span className="min-w-7 text-center tabular-nums">{selectedPlotStyle.outlineWidth}px</span>
        <button type="button" aria-label="Increase outline thickness" disabled={selectedPlotStyle.outlineWidth >= 12} onClick={() => updatePlotStyle({ outlineWidth: selectedPlotStyle.outlineWidth + 1 })} className={plotToolButton}><Plus className="h-3.5 w-3.5" /></button>
      </div>
      <button type="button" aria-label="Bring to front" title="Bring to front" onClick={() => update((current) => ({
        plotOrder: [...current.plotOrder.filter((id) => !plotSelection.includes(id)), ...plotSelection],
      }))} className={plotToolButton}><BringToFront className="h-4 w-4" /></button>
      <button type="button" aria-label="Reset selected plot appearance" title="Reset selected plot appearance"
        disabled={!plotSelection.some((id) => plotStyles[id])} onClick={resetSelectedPlotStyles} className={plotToolButton}><RotateCcw className="h-4 w-4" /></button>
      <button type="button" aria-label="Remove selected plots from report" title="Remove from report" disabled={plotIds.length <= plotSelection.length} onClick={removeSelectedPlots} className={plotToolButton + ' text-rose-300'}><Trash2 className="h-4 w-4" /></button>
    </div>;
  }

  function closeShare() {
    setShowShare(false);
    shareButtonRef.current?.focus();
  }

  async function copyReport() {
    if (!canSave || !canCopyPng || copying) return;
    closeShare();
    setCopying(true);
    setError('');
    const png = Promise.resolve().then(() => preview.prepared.render(null, previewLayout));
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      setSavedAs('clipboard');
    } catch (err) {
      void png.catch(() => {});
      if (err.name !== 'AbortError') setError('Could not copy the image. Download the PNG to share it.');
    } finally {
      setCopying(false);
    }
  }

  const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4';
  const secondaryButton = ' border border-slate-300 bg-white text-slate-700 enabled:hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:enabled:hover:bg-slate-800';
  const primaryButton = ' bg-[#047857] text-white enabled:hover:bg-[#065f46]';
  const pill = 'rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200';
  const iconButton = `grid min-h-10 min-w-10 place-items-center rounded-full text-slate-600 enabled:hover:bg-slate-100 disabled:opacity-40 dark:text-slate-200 dark:enabled:hover:bg-slate-800 ${focusRing}`;
  const dimensions = MAP_REPORT_RESOLUTIONS.find((size) => size.width === (preview?.width ?? width));
  // Fit follows the observed stage size, including fullscreen and sidebar changes.
  const aspect = dimensions.width / dimensions.height;
  const stageWidth = Math.max(0, Math.min(stageBox.width - 24, (stageBox.height - 24) * aspect));
  const stageHeight = stageWidth / aspect;
  const parcels = useMemo(() => report.parcels ?? [report], [report]);
  const selectedParcels = useMemo(() => parcels.filter((_, index) => !excludedPlots.has(index)), [parcels, excludedPlots]);
  const plotIds = useMemo(() => selectedParcels.map(({ lot }) => String(lot.id)), [selectedParcels]);
  const plotSelection = selection.filter((id) => id.startsWith('plot:') && plotIds.includes(id.slice(5))).map((id) => id.slice(5));
  const isPreviewDirty = Boolean(preview && (
    preview.width !== width || preview.dpi !== dpi || preview.photos !== photos ||
    plotIds.some((id) => !preview.plotIds.includes(id))
  ));
  const textDefaults = useMemo(() => getReportTextDefaults(selectedParcels, plotAppearance), [selectedParcels, plotAppearance]);
  const reportCustomText = useMemo(() => ({
    ...textDefaults,
    ...(plotIds.some((id) => plotStyles[id]?.outlineColor || plotStyles[id]?.fillColor) ? { legendSubtitle: 'Includes custom plot colors' } : {}),
    ...dirtyTextFields,
    stats: textDefaults.stats.map((stat, index) => ({
      label: dirtyTextFields[`stats.${index}.label`] ?? stat.label,
      value: dirtyTextFields[`stats.${index}.value`] ?? stat.value,
      visible: dirtyTextFields[`stats.${index}.visible`] ?? stat.visible,
    })),
  }), [textDefaults, dirtyTextFields, plotIds, plotStyles]);
  const previewLayout = useMemo(() => preview?.prepared.getLayout({
    text: reportCustomText,
    appearance: plotAppearance,
    plotIds, plotStyles, plotOrder,
    mapScale: layoutDraft?.index === 'map' ? layoutDraft.scale : mapScale,
    transforms: layoutDraft?.index === 'transform'
      ? { ...transforms, [layoutDraft.id]: layoutDraft.transform } : transforms,
    headerSize: layoutDraft?.index === 'header' ? { ...headerSize, ...layoutDraft.size } : headerSize,
    legendSize: layoutDraft?.index === 'legend-size' ? layoutDraft.size : legendSize,
    placements: preview.photos.map((file, index) => {
      const placement = photoPlacements.get(file) ?? { slot: index };
      return layoutDraft?.index === index ? { ...placement, center: layoutDraft.center } : placement;
    }),
    legendCenter: layoutDraft?.index === 'legend' || layoutDraft?.index === 'legend-size' ? layoutDraft.center : legendCenter,
    arrows: preview.photos.map((_, index) => {
      if (layoutDraft?.index === 'arrow' && layoutDraft.position === index) {
        const arrow = layoutDraft.arrow;
        return { ...arrow, end: scaleMapReportPoint(arrow.end, 1 / mapScale) };
      }
      const arrow = arrows[index];
      return arrow && (layoutDraft?.index === index ? { ...arrow, attachToPhoto: true } : arrow);
    }),
  }), [preview, reportCustomText, photoPlacements, legendCenter, legendSize, headerSize, mapScale, layoutDraft, arrows, plotAppearance, plotIds, plotStyles, plotOrder, transforms]);
  const reportTitle = getMapReportTitle(selectedParcels);
  const fileTitle = [reportCustomText.title, reportCustomText.subtitle].join(' ').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 100);
  const downloadName = fileTitle ? `${fileTitle}_plotted_area.png` : 'plotted_area.png';
  const downloadLabel = canPickLocation ? 'Save PNG as…' : 'Download PNG';
  const previewReady = Boolean(preview && !isPreviewDirty);
  const canSave = previewReady && !working && !saving && !layoutDraft;
  const canCopyPng = typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write);
  const saveStatus = saving ? 'Rendering high-res PNG…'
    : working ? 'Generating preview…'
    : isPreviewDirty ? 'Updating preview…'
    : savedAs === 'clipboard' ? 'PNG copied to clipboard'
    : savedAs ? `Saved as ${savedAs}`
    : previewReady ? 'Ready to export high-res PNG' : 'Generate a preview to enable export';
  const generateLabel = working ? 'Generating…' : isPreviewDirty ? 'Refresh preview' : previewReady ? 'Regenerate preview' : 'Generate preview';
  const GenerateIcon = preview ? RefreshCw : Sparkles;
  const downloadClass = button + ' min-w-0 flex-1 bg-[#047857] text-white hover:bg-[#065f46] sm:flex-none';
  const FullscreenIcon = isFullscreen ? Minimize2 : Maximize2;
  const fullscreenLabel = isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
  const toggleFullscreen = () => setIsFullscreen((current) => !current);
  const SidebarIcon = isSidebarCollapsed ? PanelLeftOpen : PanelLeftClose;
  const sidebarLabel = isSidebarCollapsed ? 'Show report settings' : 'Hide report settings to focus the canvas';
  const selectedPlotStyle = { ...plotAppearance, ...plotStyles[plotSelection.at(-1)] };
  const plotToolButton = `grid h-8 w-7 place-items-center rounded enabled:hover:bg-slate-700 disabled:opacity-35 ${focusRing}`;
  const showPanel = (name) => panel === 'settings' || panel === name;

  function zoomBy(amount) {
    if (!pageRef.current) return;
    const next = clamp(Math.round((previewZoom + amount) * 100) / 100, 0.5, 2.5);
    if (next === previewZoom) return;
    const page = pageRef.current.getBoundingClientRect();
    const stage = stageRef.current;
    const rect = stage.getBoundingClientRect();
    if (page.width && page.height) {
      zoomAnchor.current = {
        x: clamp((rect.left + stage.clientWidth / 2 - page.left) / page.width),
        y: clamp((rect.top + stage.clientHeight / 2 - page.top) / page.height),
      };
    }
    setPreviewZoom(next);
  }

  function fitPreview() {
    zoomAnchor.current = null;
    setPreviewZoom(1);
    stageRef.current?.scrollTo(0, 0);
  }

  function openPanel(id) {
    setPanel(id);
    settingsRef.current?.scrollTo(0, 0);
  }

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => {
        if (showShare) {
          event.preventDefault();
          closeShare();
        } else if (showComment) {
          event.preventDefault();
          setShowComment(false);
        } else if (isFullscreen) {
          event.preventDefault();
          setIsFullscreen(false);
        } else {
          onClose(event);
        }
      }}
      onKeyDown={(event) => {
        if (event.defaultPrevented || working || saving || layoutDraft ||
          event.target.closest('dialog') !== dialogRef.current || event.target.closest('input,textarea,[contenteditable]')) return;
        const key = event.key.toLowerCase();
        if (!event.ctrlKey && !event.metaKey && !event.altKey) {
          if (!preview || !['+', '-', '0'].includes(key)) return;
          event.preventDefault();
          if (key === '0') fitPreview();
          else zoomBy(key === '+' ? 0.15 : -0.15);
          return;
        }
        if (!event.ctrlKey && !event.metaKey) return;
        if (key !== 'z' && key !== 'y') return;
        event.preventDefault();
        travel(key === 'y' || event.shiftKey);
      }}
      aria-labelledby="parcel-report-title"
      className={`max-h-none overflow-hidden bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/65 dark:bg-slate-900 dark:text-white ${isFullscreen
        ? 'fixed inset-0 m-0 h-dvh w-screen max-w-none rounded-none border-0'
        : 'm-auto h-[min(43rem,calc(100dvh_-_max(1rem,env(safe-area-inset-top)_+_env(safe-area-inset-bottom))))] w-[calc(100%_-_1rem)] max-w-[68rem] rounded-2xl border border-slate-200 sm:h-[min(43rem,calc(100dvh_-_2rem))] sm:w-[calc(100%_-_2rem)] dark:border-slate-700'}`}
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="relative z-30 flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-slate-200 px-3 py-2 sm:px-4 dark:border-slate-700">
          <div className="flex min-w-0 flex-1 items-center gap-2">
          <button type="button" aria-label={sidebarLabel} title={sidebarLabel} aria-expanded={!isSidebarCollapsed} onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)} className={iconButton}>
            <SidebarIcon className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="hidden h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#047857] text-white sm:grid">
            <MapIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="parcel-report-title" className="truncate text-sm font-bold tracking-tight">Plotted area report <span className="font-medium text-slate-500 dark:text-slate-300">/ {reportTitle[0]}</span></h2>
            <p role="status" className="truncate text-xs text-emerald-800 dark:text-emerald-300">{draftStatus}</p>
          </div>
          <button type="button" title="Undo" aria-label="Undo" disabled={!canUndo || working || saving || !!layoutDraft} onClick={() => travel(false)} className={iconButton}><Undo2 className="h-4 w-4" /></button>
          <button type="button" title="Redo" aria-label="Redo" disabled={!canRedo || working || saving || !!layoutDraft} onClick={() => travel(true)} className={iconButton}><Redo2 className="h-4 w-4" /></button>
          </div>
          <div className="order-3 flex w-full flex-wrap items-center justify-center gap-1 border-t border-slate-100 pt-1 lg:order-none lg:w-auto lg:border-0 lg:pt-0 dark:border-slate-800">
            <button type="button" role="switch" aria-checked={snapping} disabled={!ready} onClick={() => update({ snapping: !snapping })} className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-xs font-semibold ${focusRing}`}>
              <span aria-hidden="true" className={`relative h-4 w-7 rounded-full ${snapping ? 'bg-[#047857]' : 'bg-slate-400'}`}><span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white ${snapping ? 'right-0.5' : 'left-0.5'}`} /></span>
              Grid snapping
            </button>
            <div role="group" aria-label="Preview zoom" className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700">
              <button type="button" aria-label="Zoom out" title="Zoom out (−)" disabled={!preview || previewZoom <= 0.5} onClick={() => zoomBy(-0.15)} className={iconButton}><Minus className="h-4 w-4" /></button>
              <button type="button" title="Fit screen (0)" aria-label={`Fit screen, current zoom ${Math.round(previewZoom * 100)}%`} disabled={!preview} onClick={fitPreview} className={`min-h-10 min-w-16 text-xs font-semibold tabular-nums ${focusRing}`}>{previewZoom === 1 ? 'Fit screen' : `${Math.round(previewZoom * 100)}%`}</button>
              <button type="button" aria-label="Zoom in" title="Zoom in (+)" disabled={!preview || previewZoom >= 2.5} onClick={() => zoomBy(0.15)} className={iconButton}><Plus className="h-4 w-4" /></button>
            </div>
            <button type="button" onClick={resetLayout} disabled={!preview || working || saving || !!layoutDraft} className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-emerald-800 disabled:opacity-40 dark:text-emerald-300 ${focusRing}`}><RotateCcw className="h-4 w-4" /> Reset layout</button>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" aria-label="Comment" title="Comment" aria-expanded={showComment} disabled={!ready} onClick={() => { setShowShare(false); setShowComment(!showComment); }} className={iconButton + ' xl:flex xl:gap-1.5 xl:px-2 xl:text-xs'}><MessageSquare className="h-4 w-4" /><span className="hidden xl:inline">Comment</span></button>
            <button ref={shareButtonRef} type="button" aria-label="Share" title="Share PNG" aria-expanded={showShare} aria-controls={showShare ? 'report-share-options' : undefined}
              disabled={!canSave} onClick={() => { setShowComment(false); setShowShare(!showShare); }} className={iconButton + ' xl:flex xl:gap-1.5 xl:px-2 xl:text-xs'}><Share2 className="h-4 w-4" /><span className="hidden xl:inline">Share</span></button>
            <button type="button" onClick={toggleFullscreen} title={fullscreenLabel} aria-label={fullscreenLabel} className={`${iconButton} h-11 w-11`}>
              <FullscreenIcon className="h-5 w-5" aria-hidden="true" />
            </button>
            <button type="button" autoFocus onClick={onClose} aria-label="Close report" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:hover:bg-slate-800">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          {showShare && <div id="report-share-options" role="group" aria-label="Share PNG"
            onBlur={(event) => {
              if (event.relatedTarget !== shareButtonRef.current && !event.currentTarget.contains(event.relatedTarget)) setShowShare(false);
            }}
            className="absolute right-3 top-full z-40 w-64 max-w-[calc(100%_-_1.5rem)] rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Share PNG</h3>
              <button type="button" autoFocus aria-label="Close share options" onClick={closeShare} className={iconButton}><X className="h-4 w-4" aria-hidden="true" /></button>
            </div>
            <div className="grid gap-2">
              {canCopyPng && <button type="button" disabled={!canSave || copying} onClick={copyReport} className={button + secondaryButton}>{copying ? 'Copying PNG…' : 'Copy PNG'}</button>}
              <button type="button" disabled={!canSave} onClick={() => { closeShare(); void saveReport(false); }} className={button + primaryButton}>Download PNG</button>
            </div>
          </div>}
          {showComment && <div className="absolute right-3 top-full z-40 w-72 max-w-[calc(100%_-_1.5rem)] rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <label className="block space-y-2 text-xs font-semibold">Draft comment
              <textarea autoFocus rows={3} value={comment} onChange={(event) => update({ comment: event.target.value }, 'comment')} className="block w-full rounded-md border border-slate-300 bg-transparent p-2 text-sm dark:border-slate-700" />
            </label>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Saved on this device.</p>
          </div>}
        </header>

        <div className={`grid min-h-0 flex-1 ${isSidebarCollapsed ? 'grid-cols-1 grid-rows-1' : 'grid-rows-[minmax(0,2fr)_minmax(0,3fr)] md:grid-cols-[19rem_minmax(0,1fr)] md:grid-rows-1'}`}>
          <aside hidden={isSidebarCollapsed} className="min-h-0 min-w-0 border-b border-slate-200 md:border-b-0 md:border-r dark:border-slate-700">
           <div className="flex h-full min-h-0">
            <nav aria-label="Report editor panels" className="flex w-14 shrink-0 flex-col gap-1 overflow-auto border-r border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950">
              {editorTabs.map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={panel === id} onClick={() => openPanel(id)} className={`grid min-h-12 shrink-0 place-items-center content-center gap-1 rounded-lg text-[10px] font-semibold text-slate-600 hover:bg-slate-100 aria-pressed:bg-emerald-50 aria-pressed:text-emerald-800 dark:text-slate-300 dark:hover:bg-slate-800 dark:aria-pressed:bg-emerald-950 dark:aria-pressed:text-emerald-200 ${focusRing}`}><Icon className="h-4 w-4" aria-hidden="true" />{label}</button>)}
            </nav>
          <section ref={settingsRef} aria-label="Report settings" className={isSidebarCollapsed
            ? 'hidden w-0 overflow-hidden border-0'
            : 'flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-3'}>
            {panel === 'settings' && <fieldset className="grid min-w-0 shrink-0 gap-3" disabled={working || saving || !ready}>
              <legend className="mb-3 text-sm font-semibold">Export settings</legend>
              <ExportDropdown label="Resolution" value={width} options={resolutionOptions} onChange={(value) => update({ width: value })} />
              <ExportDropdown label="Print DPI" value={dpi} options={dpiOptions} onChange={(value) => update({ dpi: value })} />
            </fieldset>}

            {showPanel('photos') && <section aria-labelledby="parcel-report-photos-title" className="shrink-0 border-t border-slate-200 pt-3 dark:border-slate-700">
              <div className="flex items-baseline justify-between gap-2">
                <h3 id="parcel-report-photos-title" className="text-sm font-semibold">Field photos</h3>
                <p id="parcel-report-photo-count" aria-live="polite" className={pill + ' tabular-nums'}>{photos.length} of 4 selected</p>
              </div>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                multiple
                disabled={working}
                onChange={(event) => {
                  selectPhotos(event.currentTarget.files, appendPhotos.current);
                  event.currentTarget.value = '';
                }}
                hidden
              />
              {photos.length === 0 ? (
                <button
                  type="button"
                  disabled={working}
                  onClick={() => pickPhotos(false)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (!working) selectPhotos(event.dataTransfer.files);
                  }}
                  className={`mt-2 flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed border-slate-300 p-4 text-center text-sm font-semibold text-slate-700 transition-colors enabled:hover:border-emerald-600 enabled:hover:bg-emerald-50/30 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:enabled:hover:bg-emerald-950/40 ${focusRing}`}
                >
                  <ImagePlus className="mb-1 h-5 w-5 text-[#047857] dark:text-emerald-400" aria-hidden="true" />
                  Click to choose field photos
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">Up to 4 photos</span>
                </button>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-x-2">
                    {photos.length < 4 && <button type="button" disabled={working || saving} onClick={() => pickPhotos(true)} className={`min-h-10 rounded-md px-1 text-xs font-semibold text-emerald-800 enabled:hover:underline disabled:opacity-50 dark:text-emerald-300 ${focusRing}`}>Add photos</button>}
                    <button type="button" disabled={working || saving} onClick={() => pickPhotos(false)} className={`min-h-10 rounded-md px-1 text-xs font-semibold text-emerald-800 enabled:hover:underline disabled:opacity-50 dark:text-emerald-300 ${focusRing}`}>Replace all</button>
                    <button type="button" disabled={working} onClick={() => {
                      update({ photos: [], photoPlacements: new Map(), arrows: {},
                        transforms: Object.fromEntries(Object.entries(transforms).filter(([id]) => !id.startsWith('photo:'))) });
                      setSelection((current) => current.filter((id) => !id.startsWith('photo:')));
                      setSwapSource(null);
                      setError('');
                    }} className={`ml-auto min-h-10 rounded-md px-1 text-xs font-medium text-slate-600 enabled:hover:underline disabled:opacity-50 dark:text-slate-300 ${focusRing}`}>
                      Clear all
                    </button>
                  </div>
                  {swapSource !== null && <p role="status" className="mb-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">Choose another photo to swap positions.</p>}
                  <ul aria-label="Selected field photos" className="grid grid-cols-2 gap-2">
                    {thumbnails.map(({ url, file }) => {
                      const index = photos.indexOf(file);
                      if (index < 0) return null;
                      const { name } = file;
                      const slot = photoPlacements.get(file)?.slot ?? index;
                      return (
                      <li
                        key={url}
                        style={{ gridColumnStart: slot % 2 + 1, gridRowStart: Math.floor(slot / 2) + 1 }}
                        draggable={!working && ready}
                        onDragStart={(event) => {
                          thumbnailDrag.current = index;
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('application/x-caneready-photo', String(index));
                        }}
                        onDragEnd={() => { thumbnailDrag.current = null; }}
                        onDragOver={(event) => {
                          if (thumbnailDrag.current === null || working) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = 'move';
                        }}
                        onDrop={(event) => {
                          if (thumbnailDrag.current === null || working) return;
                          event.preventDefault();
                          swapPhotos(photos, thumbnailDrag.current, index);
                          thumbnailDrag.current = null;
                        }}
                        className={`group relative h-20 min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800 ${swapSource === index ? 'ring-2 ring-emerald-600' : ''}`}
                      >
                        <img src={url} alt={name} title={name} draggable={false} className="h-full w-full object-cover" />
                        <span className="pointer-events-none absolute left-1 top-1 rounded-md bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-bold text-white">{photoCorners[slot]}</span>
                        {photos.length > 1 && (
                          <button
                            type="button"
                            disabled={working}
                            title={`Swap photo in ${photoCorners[slot]}`}
                            aria-label={`Swap ${name} in ${photoCorners[slot]}`}
                            aria-pressed={swapSource === index}
                            onClick={() => {
                              if (swapSource === null || swapSource === index) setSwapSource(swapSource === index ? null : index);
                              else swapPhotos(photos, swapSource, index);
                            }}
                            className={`absolute bottom-1 left-1 grid h-8 w-8 place-items-center rounded-full bg-slate-950/80 text-white hover:bg-slate-950 disabled:opacity-50 ${focusRing}`}
                          >
                            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                        <span title="Drag onto the canvas" className="pointer-events-none absolute right-1 top-1 rounded bg-slate-950/80 p-0.5 text-white group-hover:opacity-100 md:opacity-0"><Grip className="h-3.5 w-3.5" aria-hidden="true" /></span>
                        <button
                          type="button"
                          disabled={working}
                          aria-label={`Remove ${name}`}
                          title={`Remove ${name}`}
                          onClick={() => removePhoto(index)}
                          className={`absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-full bg-slate-950/80 text-white transition-opacity enabled:hover:bg-slate-950 disabled:opacity-50 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100 ${focusRing}`}
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>}

            {showPanel('layers') && <details open={panel === 'layers' || undefined} className="group rounded-lg border border-slate-200 text-sm dark:border-slate-700">
              <summary className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 [&::-webkit-details-marker]:hidden ${focusRing}`}>
                Selected plots ({selectedParcels.length})
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180 motion-reduce:transition-none dark:text-slate-400" aria-hidden="true" />
              </summary>
              <ul className={`divide-y divide-slate-100 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-700 ${panel === 'layers' ? '' : 'max-h-40 overflow-y-auto overscroll-contain'}`}>
                {parcels.map(({ lot }, index) => {
                  const checked = !excludedPlots.has(index);
                  return (
                    <li key={lot.id} className="flex items-center pr-1">
                      <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 py-2 text-xs">
                        <input type="checkbox" checked={checked} disabled={working || saving || (checked && selectedParcels.length === 1)} onChange={() => togglePlot(index)} className={`h-4 w-4 shrink-0 accent-[#047857] ${focusRing}`} />
                        <span className="min-w-0 flex-1 break-words text-slate-700 dark:text-slate-200">{[lot.planter, lot.hacienda].filter(Boolean).join(' · ') || lot.id}</span>
                        <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{areaFormat.format(Number(lot.areaHa) || 0)} ha</span>
                      </label>
                      {checked && previewReady && <button type="button" aria-label={`Select plot ${lot.id} on canvas`} title="Select on canvas"
                        aria-pressed={selection.includes(`plot:${lot.id}`)}
                        onClick={(event) => {
                          const id = `plot:${lot.id}`;
                          setSelection((current) => event.shiftKey
                            ? current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
                            : [id]);
                        }} className={`grid h-8 w-7 shrink-0 place-items-center rounded text-slate-600 aria-pressed:bg-emerald-100 aria-pressed:text-emerald-800 ${focusRing}`}><Layers className="h-3.5 w-3.5" /></button>}
                    </li>
                  );
                })}
              </ul>
            </details>}
            {showPanel('styling') && <PlotAppearanceSettings appearance={plotAppearance} onChange={(value) => update({ plotAppearance: value })} disabled={saving || !ready} expanded={panel === 'styling'} />}
            {showPanel('text') && <ReportTextSettings text={reportCustomText} onChange={editReportText} onReset={() => update({ dirtyTextFields: {} })} expanded={panel === 'text'} />}
          </section>
           </div>
          </aside>

          <section aria-label="Report canvas workspace" className="relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-slate-100 bg-[radial-gradient(#c1cddd_1px,transparent_1px)] [background-size:18px_18px] dark:bg-slate-950 dark:bg-[radial-gradient(#334155_1px,transparent_1px)]">
            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              <div ref={stageRef} className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain">
                {preview ? (
                  <div className="grid min-h-full min-w-full place-items-center" style={{ width: stageWidth * previewZoom + 24, height: stageHeight * previewZoom + 24 }}>
                    <div ref={pageRef} className="relative" style={{ width: stageWidth * previewZoom, height: stageHeight * previewZoom }}>
                      <div className="absolute left-0 top-0 origin-top-left shadow-[0_18px_55px_-12px_#0f172a55] ring-1 ring-slate-300 dark:ring-slate-700" style={{ width: stageWidth, height: stageHeight, transform: `scale(${previewZoom})` }}>
                        <ReportPreviewCanvas
                          prepared={preview.prepared}
                          layout={previewLayout}
                          text={reportCustomText}
                          onChangeText={editReportText}
                          onDraft={setLayoutDraft}
                          onDrop={placeReportItem}
                          onThumbnailDrop={(index, point) => {
                            const target = preview.photos.indexOf(photos[index]);
                            if (target < 0) {
                              setError('Refresh the preview to place this photo.');
                              return;
                            }
                            setSelection([`photo:${target}`]);
                            placeReportItem(target, point, -1);
                          }}
                          selection={selection}
                          onSelection={setSelection}
                          snapping={snapping}
                          onTransform={(id, transform) => {
                            update((current) => ({ transforms: { ...current.transforms, [id]: transform } }));
                            setLayoutDraft(null);
                          }}
                          renderPlotTools={renderPlotTools}
                          onResize={resizeReportBox}
                          interactive={!working && !saving && !isPreviewDirty}
                        >
                          {previewLayout.arrows.length > 0 && <ArrowEditor arrows={previewLayout.arrows} onMove={moveArrow}
                            onDraft={(position, arrow) => setLayoutDraft(arrow ? { index: 'arrow', position, arrow } : null)} />}
                        </ReportPreviewCanvas>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid min-h-full place-items-center p-2 sm:p-4">
                    <div className="flex w-full max-w-sm flex-col items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-center shadow-sm sm:p-5 dark:border-slate-700 dark:bg-slate-900">
                      {working ? (
                        <p role="status" className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                          <LoaderCircle className="h-5 w-5 animate-spin text-[#047857] motion-reduce:animate-none dark:text-emerald-400" aria-hidden="true" />
                          Loading satellite imagery…
                        </p>
                      ) : (
                        <>
                          <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-50 text-[#047857] sm:h-11 sm:w-11 dark:bg-emerald-950 dark:text-emerald-300">
                            <MapIcon className="h-5 w-5" aria-hidden="true" />
                          </span>
                          <p className="text-sm font-bold sm:text-base">No preview generated yet</p>
                          <p className="text-xs text-slate-600 sm:text-sm dark:text-slate-300">Generate a preview to edit the report on the canvas.</p>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
              {preview && (
                <div className="pointer-events-none flex shrink-0 justify-center px-2 pb-2">
                  <p className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-slate-900/80 px-3.5 py-1.5 text-xs text-white shadow-lg backdrop-blur-sm">
                    <Mouse className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Drag the map’s bottom-right handle to resize it. Select text to edit.</span>
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>

        <footer className="flex shrink-0 flex-col gap-2 border-t border-slate-200 px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-3 dark:border-slate-700">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span className={`h-2 w-2 shrink-0 rounded-full ${error ? 'bg-rose-600' : isPreviewDirty ? 'bg-amber-500' : canSave ? 'bg-[#0d9488]' : 'bg-slate-400'}`} aria-hidden="true" />
            {error ? (
              <p role="alert" className="min-w-0 break-words text-rose-700 dark:text-rose-300">{error}</p>
            ) : (
              <p role="status" className="min-w-0 break-words text-slate-600 dark:text-slate-300">{saveStatus}</p>
            )}
          </div>
          <div className="flex shrink-0 items-stretch gap-2 sm:gap-3">
            <button type="button" onClick={() => void generatePreview()} disabled={!ready || working || saving} className={button + ' min-w-0 flex-1 sm:flex-none' + (previewReady ? secondaryButton : primaryButton)}>
              <GenerateIcon className="h-4 w-4 shrink-0" aria-hidden="true" /> {generateLabel}
            </button>
            <button type="button" disabled={!canSave} onClick={() => void saveReport()} className={canSave ? downloadClass : button + ' min-w-0 flex-1 bg-slate-100 text-slate-400 disabled:opacity-100 sm:flex-none dark:bg-slate-800 dark:text-slate-500'}>
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" /> {downloadLabel}
            </button>
          </div>
        </footer>
      </div>
      {selectedPlotColor && <ColorPicker label={selectedPlotColor.label} color={selectedPlotColor.color}
        onCancel={() => setSelectedPlotColor(null)} onSave={(value) => {
          updatePlotStyle({ [selectedPlotColor.field]: value });
          setSelectedPlotColor(null);
        }} />}
    </dialog>
  );
}

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const NUDGE = 0.002; // fraction of the report per key press (x5 with Shift)

// Dragging uses report fractions. The editor stores arrow tips relative to the map at 100%.
function ArrowEditor({ arrows, onMove, onDraft }) {
  const svgRef = useRef(null);
  const dragRef = useRef(null);

  function pointerPosition(event) {
    const rect = svgRef.current.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  }

  function beginDrag(event, index, part) {
    if (event.button !== 0 || dragRef.current) return;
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
      state.next = { start: { x: start.x + dx, y: start.y + dy }, end: { x: end.x + dx, y: end.y + dy }, attachToPhoto: false };
    } else {
      state.next = { ...state.arrow, [state.part]: { x: clamp(point.x), y: clamp(point.y) },
        attachToPhoto: state.part === 'end' && state.arrow.attachToPhoto };
    }
    onDraft(state.index, state.next);
  }

  function endDrag(event) {
    const state = dragRef.current;
    if (state?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.type === 'pointerup' && state.next) onMove(state.index, state.next);
    else onDraft(state.index, null);
  }

  function nudge(event, index, part) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const size = event.shiftKey ? NUDGE * 5 : NUDGE;
    const arrow = arrows[index];
    const point = arrow[part];
    onMove(index, { ...arrow, [part]: { x: clamp(point.x + step[0] * size), y: clamp(point.y + step[1] * size) },
      attachToPhoto: part === 'end' && arrow.attachToPhoto });
  }

  const percent = (value) => `${value * 100}%`;
  const dragEvents = { onPointerMove: drag, onPointerUp: endDrag, onLostPointerCapture: endDrag };

  return (
    <svg ref={svgRef} role="group" aria-label="Photo arrows" className="pointer-events-none absolute inset-0 h-full w-full touch-none overflow-visible">
      {arrows.map(({ start, end }, index) => (
        <g key={index}>
          <line
            x1={percent(start.x)}
            y1={percent(start.y)}
            x2={percent(end.x)}
            y2={percent(end.y)}
            stroke="transparent"
            strokeWidth="24"
            strokeLinecap="round"
            pointerEvents="stroke"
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
              <circle cx={percent(point.x)} cy={percent(point.y)} r="18" fill="transparent" pointerEvents="all" />
              <circle cx={percent(point.x)} cy={percent(point.y)} r="10" fill="rgba(15, 23, 42, .45)" pointerEvents="none" />
              <circle cx={percent(point.x)} cy={percent(point.y)} r="7" fill="#f59e0b" stroke="#fff" strokeWidth="3" pointerEvents="none" />
              <circle cx={percent(point.x)} cy={percent(point.y)} r="14" fill="none" stroke="#0ea5e9" strokeWidth="2.5" pointerEvents="none" className="opacity-0 group-focus-visible:opacity-100" />
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}

import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight, Check, ChevronDown, Download, ImagePlus, LoaderCircle,
  Map as MapIcon, Maximize2, Minimize2, Minus, PanelLeftClose, PanelLeftOpen,
  Plus, RefreshCw, RotateCcw, Search, Sparkles, X, Undo2, Redo2, MessageSquare, Share2,
  SlidersHorizontal, Images, Palette, Type, Layers, Grip, Mouse, BringToFront, Trash2, MoreHorizontal,
} from 'lucide-react';
import { DESKTOP_MEDIA_QUERY, matchesMediaQuery, useIsDesktopViewport, useIsPhoneViewport } from '../utils/viewport.js';
import { DEFAULT_PLOT_APPEARANCE, getMapReportTitle, getReportTextDefaults, getUniqueReportParcels, MAP_REPORT_RESOLUTIONS, MAP_REPORT_ZOOM, prepareParcelMapReport } from '../utils/parcelMapReport.js';
import { sumParcelAreaHa } from '../utils/caneCalculations.js';
import { ReportMapZoomControl, ReportPreviewCanvas } from './ParcelMapReportEditing.jsx';
import DriveReportPanel from './DriveReportPanel.jsx';
import { addDriveReportPhoto, DRIVE_REPORT_PHOTO_TYPE, findDriveReportPhoto, getDriveReportPhotoSlot, importDriveReportPhoto } from '../utils/driveReportPhoto.js';
import { ColorPicker } from './PlotAppearanceSettings.jsx';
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
  ['settings', 'Settings', SlidersHorizontal],
  ['photos', 'Photos', Images],
  ['drive', 'Drive', ImagePlus],
  ['styling', 'Styling', Palette],
  ['text', 'Text', Type],
  ['layers', 'Plots', Layers],
];

const FILL_SWATCHES = [
  { value: null, label: 'Status' },
  { value: '#f43f5e', label: 'Rose' },
  { value: '#10b981', label: 'Emerald' },
  { value: '#f59e0b', label: 'Amber' },
  { value: '#3b82f6', label: 'Blue' },
  { value: '#a855f7', label: 'Purple' },
  { value: '#14b8a6', label: 'Teal' },
];

const OUTLINE_SWATCHES = [
  { value: null, label: 'Status' },
  { value: '#f8fafc', label: 'Light' },
  { value: '#fde047', label: 'Yellow' },
  { value: '#10b981', label: 'Emerald' },
  { value: '#38bdf8', label: 'Sky' },
  { value: '#f43f5e', label: 'Rose' },
  { value: '#0f172a', label: 'Dark' },
];

function isOneEditAway(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let edits = 0;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      edits += 1;
      if (edits > 1) return false;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else {
        i += 1;
        j += 1;
      }
    }
  }
  return true;
}

function dedupeReportDisplayTitle(rawTitle) {
  const parts = String(rawTitle || '')
    .split(',')
    .map((part) => part.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  if (parts.length <= 1) return parts[0] || 'Unnamed planters';
  const kept = [];
  const keptNorms = [];
  for (const name of parts) {
    const norm = name.normalize('NFC').replace(/[.,;\s]+$/g, '').toLowerCase();
    const words = norm.split(' ');
    const isDuplicate = keptNorms.some((existing) => {
      if (existing.norm === norm) return true;
      if (
        norm.length >= 10 &&
        existing.words.length >= 2 &&
        words.length === existing.words.length &&
        words[0] === existing.words[0] &&
        words[words.length - 1] === existing.words[existing.words.length - 1]
      ) {
        return isOneEditAway(existing.norm, norm);
      }
      return false;
    });
    if (!isDuplicate) {
      kept.push(name);
      keptNorms.push({ norm, words });
    }
  }
  return kept.join(', ') || 'Unnamed planters';
}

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

export default function ParcelMapReportDialog({ report, imagery, drivePhotos, onClose }) {
  const dialogRef = useRef(null);
  const photoInputRef = useRef(null);
  const appendPhotos = useRef(false);
  const requestRef = useRef(null);
  const shareButtonRef = useRef(null);
  const { draft, update, ready, status: draftStatus, travel, canUndo, canRedo } = useMapReportDraft(report);
  const { photos, excludedPlots, dirtyTextFields, photoPlacements, legendCenter, legendSize, headerSize, width, dpi,
    mapScale, mapZoom, arrows, transforms, plotStyles, plotOrder, comment, snapping } = draft;
  const plotAppearance = draft.plotAppearance ?? DEFAULT_PLOT_APPEARANCE;
  const [thumbnails, setThumbnails] = useState([]);
  const [preview, setPreview] = useState(null);
  const [previewZoom, setPreviewZoom] = useState(1);
  const isDesktop = useIsDesktopViewport();
  const isPhone = useIsPhoneViewport();
  const [isFullscreen, setIsFullscreen] = useState(true);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => !matchesMediaQuery(DESKTOP_MEDIA_QUERY));
  const [panel, setPanel] = useState('settings');
  const [showComment, setShowComment] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showHeaderMore, setShowHeaderMore] = useState(false);
  const [showTabMore, setShowTabMore] = useState(false);
  const [copying, setCopying] = useState(false);
  const [selection, setSelection] = useState([]);
  const [selectedPlotColor, setSelectedPlotColor] = useState(null);
  const [plotSearch, setPlotSearch] = useState('');
  const [isPhotoDragOver, setIsPhotoDragOver] = useState(false);
  const [isCanvasHintDismissed, setIsCanvasHintDismissed] = useState(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [layoutDraft, setLayoutDraft] = useState(null);
  const [swapSource, setSwapSource] = useState(null);
  const thumbnailDrag = useRef(null);
  const [working, setWorking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [driveImport, setDriveImport] = useState(null);
  const [driveDropTarget, setDriveDropTarget] = useState(null);
  const driveRequest = useRef(null);
  const latestDraft = useRef(draft);
  useLayoutEffect(() => { latestDraft.current = draft; }, [draft]);
  useEffect(() => () => { driveRequest.current = null; }, []);
  const [actionError, setError] = useState('');
  const [previewError, setPreviewError] = useState('');
  const error = previewError || actionError;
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
    legendCenter, legendSize, headerSize, mapScale, mapZoom, plotAppearance, plotStyles, plotOrder, transforms]);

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

  async function addDrivePhoto(reference, slot) {
    if (!ready || working || saving || driveRequest.current) return;
    const photo = findDriveReportPhoto(reference, drivePhotos);
    if (!photo) return;
    const { error } = getDriveReportPhotoSlot(latestDraft.current, photo.id, slot);
    if (error) {
      setDriveImport({ message: error, reference });
      return;
    }

    const request = { reference, slot };
    driveRequest.current = request;
    setDriveImport({ addingId: photo.id });
    try {
      const file = await importDriveReportPhoto(photo, reference.source);
      if (driveRequest.current !== request) return;
      const destination = getDriveReportPhotoSlot(latestDraft.current, photo.id, slot);
      if (destination.error) {
        setDriveImport({ message: destination.error, reference });
        return;
      }
      setLayoutDraft(null);
      setSwapSource(null);
      setError('');
      update((current) => addDriveReportPhoto(current, photo.id, file, slot));
      setDriveImport(null);
    } catch (err) {
      if (driveRequest.current === request) {
        setDriveImport({ message: err?.message || 'Could not import the Drive photo.', reference, retry: request });
      }
    } finally {
      if (driveRequest.current === request) driveRequest.current = null;
    }
  }

  function allowDrivePhotoDrop(event, target) {
    if (!event.dataTransfer.types.includes(DRIVE_REPORT_PHOTO_TYPE)) return false;
    event.stopPropagation();
    if (ready && !working && !saving && !driveRequest.current) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDriveDropTarget(target);
    }
    return true;
  }

  function handleDrivePhotoDrop(event, slot) {
    if (!event.dataTransfer.types.includes(DRIVE_REPORT_PHOTO_TYPE)) return false;
    event.preventDefault();
    event.stopPropagation();
    setDriveDropTarget(null);
    let reference;
    try { reference = JSON.parse(event.dataTransfer.getData(DRIVE_REPORT_PHOTO_TYPE)); }
    catch { return true; }
    void addDrivePhoto(reference, slot);
    return true;
  }

  function leaveDriveDropTarget(event) {
    if (!event.currentTarget.contains(event.relatedTarget)) setDriveDropTarget(null);
  }

  async function generatePreview() {
    if (!ready || saving || !selectedParcels.length) return;
    requestRef.current?.abort();
    const request = new AbortController();
    requestRef.current = request;
    setLayoutDraft(null);
    setWorking(true);
    setError('');
    setPreviewError('');
    let prepared = null;
    try {
      // Zoom around the same fit bounds when the preview already contains the selected plots.
      const fitParcels = isMapZoomDirty && !isPreviewAssetDirty
        ? parcels.filter(({ lot }) => preview.plotIds.includes(String(lot.id)))
        : selectedParcels;
      const settings = { width, dpi, photos, mapZoom, plotIds: fitParcels.map(({ lot }) => String(lot.id)) };
      prepared = await prepareParcelMapReport({ ...report, parcels: fitParcels, photos, imagery, width, dpi, mapZoom, signal: request.signal });
      const current = latestDraft.current;
      if (request.signal.aborted || current.mapZoom !== mapZoom || current.width !== width ||
        current.photos !== photos || current.excludedPlots !== excludedPlots) {
        prepared.dispose();
        return;
      }
      reportRef.current?.dispose();
      reportRef.current = prepared;
      setPreview({ prepared, ...settings });
    } catch (err) {
      prepared?.dispose();
      if (!request.signal.aborted) setPreviewError(err.message || 'Could not generate the map report.');
    } finally {
      if (requestRef.current === request) {
        requestRef.current = null;
        setWorking(false);
      }
      request.abort();
    }
  }

  function moveArrow(index, arrow) {
    setLayoutDraft(null);
    update((current) => ({ arrows: { ...current.arrows,
      [index]: { ...arrow, end: preview.prepared.toFitMapPoint(arrow.end, current.mapScale) } } }), `arrow:${index}`);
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
      const blob = await preview.prepared.render(null, previewLayout, dpi);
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

  function togglePlot(index, lotId) {
    if (!excludedPlots.has(index)) {
      setSelection((current) => current.filter((id) => id !== `plot:${lotId}`));
    }
    update((current) => {
      const next = new Set(current.excludedPlots);
      if (next.has(index)) next.delete(index);
      else next.add(index);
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
      const next = new Set(parcels.filter(({ index }) => current.excludedPlots.has(index)).map(({ index }) => index));
      parcels.forEach(({ lot, index }) => {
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
    const png = Promise.resolve().then(() => preview.prepared.render(null, previewLayout, dpi));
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
  const iconButton = `grid h-11 w-11 lg:h-9 lg:w-9 shrink-0 place-items-center rounded-lg text-slate-600 transition-colors enabled:hover:bg-slate-100 enabled:hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-300 dark:enabled:hover:bg-slate-800 dark:enabled:hover:text-slate-100 ${focusRing}`;
  const ghostTopButton = `inline-flex h-11 min-w-11 lg:h-9 lg:min-w-0 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-600 transition-colors enabled:hover:bg-slate-100 enabled:hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-300 dark:enabled:hover:bg-slate-800 dark:enabled:hover:text-slate-100 ${focusRing}`;
  const tipBadge = 'pointer-events-none invisible absolute top-full z-50 mt-1.5 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-slate-100 opacity-0 shadow-md transition-opacity duration-150 [@media(hover:hover)]:group-hover/tip:visible [@media(hover:hover)]:group-hover/tip:opacity-100 [@media(hover:hover)]:group-has-[:focus-visible]/tip:visible [@media(hover:hover)]:group-has-[:focus-visible]/tip:opacity-100 motion-reduce:transition-none dark:bg-slate-100 dark:text-slate-900';
  const dimensions = MAP_REPORT_RESOLUTIONS.find((size) => size.width === (preview?.width ?? width)) ?? MAP_REPORT_RESOLUTIONS[2];
  // Fit follows the observed stage size, including fullscreen and sidebar changes.
  const aspect = dimensions.width / dimensions.height;
  const stageWidth = Math.max(0, Math.min(stageBox.width - 24, (stageBox.height - 24) * aspect));
  const stageHeight = stageWidth / aspect;
  // Draft exclusions use the source indices, including after duplicate IDs are removed.
  const parcels = useMemo(() => getUniqueReportParcels((report.parcels ?? [report])
    .map((parcel, index) => ({ ...parcel, index }))), [report]);
  const reportPlanters = useMemo(() => [...new Set(parcels.map(({ lot }) => lot.planter).filter(Boolean))], [parcels]);
  const selectedParcels = useMemo(() => parcels.filter(({ index }) => !excludedPlots.has(index)), [parcels, excludedPlots]);
  const plotIds = useMemo(() => selectedParcels.map(({ lot }) => String(lot.id)), [selectedParcels]);
  const plotSelection = selection.filter((id) => id.startsWith('plot:') && plotIds.includes(id.slice(5))).map((id) => id.slice(5));
  const isMapZoomDirty = Boolean(preview && preview.mapZoom !== mapZoom);
  const isPreviewAssetDirty = Boolean(preview && (
    preview.width !== width || preview.photos !== photos ||
    plotIds.some((id) => !preview.plotIds.includes(id))
  ));
  const isPreviewDirty = isMapZoomDirty || isPreviewAssetDirty;
  useEffect(() => {
    // A slider change or Undo can make an in-flight request obsolete, including a return to the visible zoom.
    requestRef.current?.abort();
    setPreviewError('');
    if (!ready || saving || !selectedParcels.length || (preview && !isPreviewDirty)) return;
    const timer = setTimeout(() => { void generatePreview(); }, 120);
    return () => clearTimeout(timer);
  }, [ready, width, photos, selectedParcels, saving, mapZoom, imagery]);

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
        return { ...arrow, end: preview.prepared.toFitMapPoint(arrow.end, mapScale) };
      }
      const arrow = arrows[index];
      return arrow && (layoutDraft?.index === index ? { ...arrow, attachToPhoto: true } : arrow);
    }),
  }), [preview, reportCustomText, photoPlacements, legendCenter, legendSize, headerSize, mapScale, layoutDraft, arrows, plotAppearance, plotIds, plotStyles, plotOrder, transforms]);
  const reportTitle = getMapReportTitle(selectedParcels);
  const displayReportTitle = useMemo(() => dedupeReportDisplayTitle(reportTitle[0]), [reportTitle]);
  const draftChipState = Boolean(error) || /error|fail|could not|unable/i.test(draftStatus)
    ? {
        tone: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-300',
        dot: 'bg-rose-500',
        label: /error|fail|could not|unable/i.test(draftStatus) ? draftStatus : 'Error saving',
      }
    : !ready || saving || working || /saving|updating|loading|working/i.test(draftStatus)
    ? {
        tone: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
        dot: 'bg-amber-500 animate-pulse motion-reduce:animate-none',
        label: saving ? 'Exporting…' : !ready ? 'Loading…' : /saving/i.test(draftStatus) ? draftStatus : 'Saving…',
      }
    : {
        tone: 'border-emerald-200/80 bg-emerald-50/80 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300',
        dot: 'bg-emerald-500',
        label: draftStatus || 'Changes saved',
      };
  const fileTitle = [reportCustomText.title, reportCustomText.subtitle].join(' ').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 100);
  const downloadName = fileTitle ? `${fileTitle}_plotted_area.png` : 'plotted_area.png';
  const downloadLabel = saving ? 'Exporting…' : canPickLocation ? 'Save PNG as…' : 'Download PNG';
  const previewReady = Boolean(preview && !isPreviewDirty && selectedParcels.length > 0);
  const canSave = previewReady && !working && !saving && !layoutDraft && !driveImport?.addingId;
  const canCopyPng = typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write);
  const hasUnsavedLayoutChanges = Boolean(
    canUndo ||
    layoutDraft ||
    isPreviewDirty ||
    legendCenter ||
    headerSize ||
    legendSize ||
    mapScale !== 1 ||
    mapZoom !== MAP_REPORT_ZOOM.fit ||
    Object.keys(transforms).length > 0
  );
  const saveDisabledReason = selectedParcels.length === 0
    ? 'Select at least one plot to export'
    : saving
    ? 'Export in progress…'
    : working
    ? 'Waiting for preview generation…'
    : !preview
    ? 'Generate a preview first to enable export'
    : isMapZoomDirty
    ? previewError ? 'Retry or change the map zoom to enable export' : 'Wait for the selected map zoom to render'
    : isPreviewDirty
    ? 'Regenerate preview to apply resolution, DPI, photo, or plot changes'
    : '';
  const regenerateDisabledReason = !ready
    ? 'Loading report draft…'
    : selectedParcels.length === 0
    ? 'Select at least one plot first'
    : working
    ? 'Generating preview…'
    : saving
    ? 'Export in progress…'
    : '';
  const saveStatus = selectedParcels.length === 0 ? 'Select at least one plot to generate a report'
    : saving ? 'Exporting high-res PNG…'
    : isMapZoomDirty ? 'Refreshing satellite imagery…'
    : working ? 'Generating preview…'
    : isPreviewDirty ? 'Preview out of date — click Regenerate preview'
    : savedAs === 'clipboard' ? 'PNG copied to clipboard'
    : savedAs ? `Saved as ${savedAs}`
    : previewReady ? 'Ready to export high-res PNG' : 'Generate a preview to enable export';
  const generateLabel = working ? 'Generating…' : 'Regenerate preview';
  const GenerateIcon = preview ? RefreshCw : Sparkles;
  const downloadClass = button + ' min-w-0 flex-1 bg-[#047857] text-white hover:bg-[#065f46] sm:flex-none';
  const FullscreenIcon = isFullscreen ? Minimize2 : Maximize2;
  const fullscreenLabel = isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
  const toggleFullscreen = () => setIsFullscreen((current) => !current);
  const SidebarIcon = isSidebarCollapsed ? PanelLeftOpen : PanelLeftClose;
  const sidebarLabel = isSidebarCollapsed ? 'Show report settings' : 'Hide report settings to focus the canvas';
  const selectedPlotStyle = { ...plotAppearance, ...plotStyles[plotSelection.at(-1)] };
  const plotToolButton = `grid h-11 w-11 lg:h-8 lg:w-7 place-items-center rounded enabled:hover:bg-slate-700 disabled:opacity-35 ${focusRing}`;
  const selectedResolution = MAP_REPORT_RESOLUTIONS.find((size) => size.width === width) ?? dimensions;
  const printWidthIn = (selectedResolution.width / dpi).toFixed(1);
  const printHeightIn = (selectedResolution.height / dpi).toFixed(1);
  const totalSelectedAreaHa = useMemo(
    () => sumParcelAreaHa(selectedParcels.map(({ lot }) => lot), { round: false }),
    [selectedParcels]
  );
  const filteredParcels = useMemo(() => {
    const query = plotSearch.trim().toLowerCase();
    return parcels.filter(({ lot }) => {
      if (!query) return true;
      return [lot.planter, lot.hacienda, lot.id, lot.barangay, lot.city]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(query));
    });
  }, [parcels, plotSearch]);
  const hasCustomPlotStyles = useMemo(
    () => plotIds.some((id) => plotStyles[id]?.outlineColor || plotStyles[id]?.fillColor),
    [plotIds, plotStyles]
  );
  const legendColorModeNote = hasCustomPlotStyles
    ? 'Includes custom per-plot colors'
    : plotAppearance.fillColor && plotAppearance.outlineColor
    ? 'Custom plot colors (overrides harvest status)'
    : plotAppearance.fillColor
    ? 'Outline shows harvest status'
    : plotAppearance.outlineColor
    ? 'Fill shows harvest status'
    : 'Plot color shows harvest status';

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
    setShowTabMore(false);
    if (isSidebarCollapsed) setIsSidebarCollapsed(false);
    settingsRef.current?.scrollTo(0, 0);
  }

  function requestClose(event) {
    if (hasUnsavedLayoutChanges && !savedAs && !showCloseConfirm) {
      event?.preventDefault?.();
      setShowCloseConfirm(true);
      return;
    }
    setShowCloseConfirm(false);
    onClose(event);
  }

  function nudgeSelection(dx, dy) {
    if (!previewLayout || !selection.length) return false;
    const activeId = selection[selection.length - 1];
    if (activeId.startsWith('photo:')) {
      const idx = Number(activeId.slice(6));
      const box = previewLayout.photoBoxes?.[idx];
      if (!box) return false;
      placeReportItem(idx, { x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy }, -1);
      return true;
    }
    if (activeId.startsWith('text:legend') && previewLayout.legendBox) {
      const box = previewLayout.legendBox;
      placeReportItem('legend', { x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy }, -1);
      return true;
    }
    update((current) => {
      const prev = current.transforms[activeId] ?? { angle: 0, scale: 1, dx: 0, dy: 0 };
      return {
        transforms: {
          ...current.transforms,
          [activeId]: {
            ...prev,
            angle: prev.angle ?? 0,
            scale: prev.scale ?? 1,
            dx: (prev.dx ?? 0) + dx,
            dy: (prev.dy ?? 0) + dy,
          },
        },
      };
    });
    return true;
  }

  return (
    <dialog
      ref={dialogRef}
      onCancel={(event) => {
        if (showCloseConfirm) {
          event.preventDefault();
          setShowCloseConfirm(false);
        } else if (showHeaderMore) {
          event.preventDefault();
          setShowHeaderMore(false);
        } else if (showTabMore) {
          event.preventDefault();
          setShowTabMore(false);
        } else if (showShare) {
          event.preventDefault();
          closeShare();
        } else if (showComment) {
          event.preventDefault();
          setShowComment(false);
        } else if (hasUnsavedLayoutChanges && !savedAs) {
          event.preventDefault();
          setShowCloseConfirm(true);
        } else if (isFullscreen) {
          event.preventDefault();
          setIsFullscreen(false);
        } else {
          onClose(event);
        }
      }}
      onKeyDown={(event) => {
        if (event.defaultPrevented || saving || layoutDraft || event.target.closest('dialog') !== dialogRef.current ||
          event.target.closest('input:not([type="range"]),textarea,[contenteditable]')) return;
        const key = event.key.toLowerCase();
        if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(key)) {
          if (working && !isMapZoomDirty) return;
          event.preventDefault();
          travel(key === 'y' || event.shiftKey);
          return;
        }
        if (working || isMapZoomDirty || event.target.closest('input')) return;
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (delta && !event.ctrlKey && !event.metaKey && !event.altKey && selection.length > 0) {
          const step = event.shiftKey ? 20 : 4;
          if (nudgeSelection(delta[0] * step, delta[1] * step)) {
            event.preventDefault();
            return;
          }
        }
        if (event.ctrlKey || event.metaKey || event.altKey || !preview || !['+', '-', '0'].includes(key)) return;
        event.preventDefault();
        if (key === '0') fitPreview();
        else zoomBy(key === '+' ? 0.15 : -0.15);
      }}
      aria-labelledby="parcel-report-title"
      className={`max-h-none overflow-hidden bg-slate-50 p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/65 dark:bg-slate-900 dark:text-slate-100 ${isFullscreen
        ? 'fixed inset-0 m-0 h-dvh w-screen max-w-none rounded-none border-0'
        : 'm-auto h-[min(43rem,calc(100dvh_-_max(1rem,env(safe-area-inset-top)_+_env(safe-area-inset-bottom))))] w-[calc(100%_-_1rem)] max-w-[68rem] rounded-2xl border border-slate-200 sm:h-[min(43rem,calc(100dvh_-_2rem))] sm:w-[calc(100%_-_2rem)] dark:border-slate-700'}`}
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className={`relative z-30 flex shrink-0 items-center justify-between border-b border-slate-200/90 bg-slate-50/95 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] dark:border-slate-800 dark:bg-slate-900/95 ${isDesktop ? 'flex-wrap gap-x-3 gap-y-1.5 sm:px-4' : 'flex-nowrap gap-1.5'}`}>
          {/* Left: Sidebar toggle, report identity, status chip, Undo/Redo */}
          <div className="flex min-w-0 flex-1 items-center gap-1.5 lg:gap-2">
            <span className="group/tip relative inline-flex shrink-0">
              <button
                type="button"
                aria-label={sidebarLabel}
                title={sidebarLabel}
                aria-expanded={!isSidebarCollapsed}
                onClick={() => { setShowHeaderMore(false); setIsSidebarCollapsed(!isSidebarCollapsed); }}
                className={iconButton}
              >
                <SidebarIcon className="h-4 w-4" aria-hidden="true" />
              </button>
              <span role="tooltip" className={`${tipBadge} left-0`}>{sidebarLabel}</span>
            </span>

            <div className="hidden h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#047857] text-emerald-50 lg:grid">
              <MapIcon className="h-4 w-4" aria-hidden="true" />
            </div>

            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <h2
                id="parcel-report-title"
                title={`Plotted area report / ${displayReportTitle}`}
                className="min-w-0 max-w-full truncate text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100"
              >
                Plotted area report{' '}
                <span className="font-medium text-slate-500 dark:text-slate-400">/ {displayReportTitle}</span>
              </h2>
              {isDesktop && (
                <span
                  role="status"
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium leading-tight ${draftChipState.tone}`}
                >
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${draftChipState.dot}`} />
                  <span className="truncate max-w-[11rem]">{draftChipState.label}</span>
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-0.5 border-l border-slate-200 pl-1.5 lg:ml-1 lg:pl-2 dark:border-slate-800" role="group" aria-label="History">
              <span className="group/tip relative inline-flex">
                <button
                  type="button"
                  title={!canUndo ? 'Nothing to undo' : 'Undo (Ctrl+Z)'}
                  aria-label="Undo (Ctrl+Z)"
                  disabled={!canUndo || (working && !isMapZoomDirty) || saving || !!layoutDraft}
                  onClick={() => travel(false)}
                  className={iconButton}
                >
                  <Undo2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <span role="tooltip" className={`${tipBadge} left-1/2 -translate-x-1/2`}>
                  {!canUndo ? 'Nothing to undo' : 'Undo (Ctrl+Z)'}
                </span>
              </span>
              <span className="group/tip relative inline-flex">
                <button
                  type="button"
                  title={!canRedo ? 'Nothing to redo' : 'Redo (Ctrl+Shift+Z)'}
                  aria-label="Redo (Ctrl+Shift+Z)"
                  disabled={!canRedo || (working && !isMapZoomDirty) || saving || !!layoutDraft}
                  onClick={() => travel(true)}
                  className={iconButton}
                >
                  <Redo2 className="h-4 w-4" aria-hidden="true" />
                </button>
                <span role="tooltip" className={`${tipBadge} left-1/2 -translate-x-1/2`}>
                  {!canRedo ? 'Nothing to redo' : 'Redo (Ctrl+Shift+Z)'}
                </span>
              </span>
            </div>
          </div>

          {/* Center: Grid snapping & Zoom (- Fit screen + with zoom %) — inline on desktop only */}
          {isDesktop && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={snapping}
              disabled={!ready}
              onClick={() => update({ snapping: !snapping })}
              className={`inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200/90 bg-slate-100/70 px-2.5 text-xs font-semibold text-slate-700 transition-colors enabled:hover:bg-slate-200/70 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:enabled:hover:bg-slate-800 ${focusRing}`}
            >
              <span aria-hidden="true" className={`relative h-4 w-7 rounded-full transition-colors ${snapping ? 'bg-[#047857]' : 'bg-slate-400 dark:bg-slate-600'}`}>
                <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-slate-50 transition-all ${snapping ? 'right-0.5' : 'left-0.5'}`} />
              </span>
              <span>Grid snapping</span>
            </button>

            <div role="group" aria-label="Preview zoom" className="inline-flex h-9 items-center rounded-lg border border-slate-200/90 bg-slate-100/70 p-0.5 dark:border-slate-700 dark:bg-slate-800/70">
              <span className="group/tip relative inline-flex">
                <button
                  type="button"
                  aria-label="Zoom out (−)"
                  title="Zoom out (−)"
                  disabled={!preview || previewZoom <= 0.5}
                  onClick={() => zoomBy(-0.15)}
                  className={`grid h-8 w-8 place-items-center rounded-md text-slate-600 transition-colors enabled:hover:bg-slate-200/70 enabled:hover:text-slate-900 disabled:opacity-40 dark:text-slate-300 dark:enabled:hover:bg-slate-700 dark:enabled:hover:text-slate-100 ${focusRing}`}
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <span role="tooltip" className={`${tipBadge} left-1/2 -translate-x-1/2`}>Zoom out (−)</span>
              </span>

              <button
                type="button"
                title="Fit screen (0)"
                aria-label={`Fit screen (0), current zoom ${Math.round(previewZoom * 100)}%`}
                disabled={!preview}
                onClick={fitPreview}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-slate-700 transition-colors enabled:hover:bg-slate-200/70 disabled:opacity-40 dark:text-slate-200 dark:enabled:hover:bg-slate-700 ${focusRing}`}
              >
                <span>Fit screen</span>
                <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                  {Math.round(previewZoom * 100)}%
                </span>
              </button>

              <span className="group/tip relative inline-flex">
                <button
                  type="button"
                  aria-label="Zoom in (+)"
                  title="Zoom in (+)"
                  disabled={!preview || previewZoom >= 2.5}
                  onClick={() => zoomBy(0.15)}
                  className={`grid h-8 w-8 place-items-center rounded-md text-slate-600 transition-colors enabled:hover:bg-slate-200/70 enabled:hover:text-slate-900 disabled:opacity-40 dark:text-slate-300 dark:enabled:hover:bg-slate-700 dark:enabled:hover:text-slate-100 ${focusRing}`}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
                <span role="tooltip" className={`${tipBadge} left-1/2 -translate-x-1/2`}>Zoom in (+)</span>
              </span>
            </div>

            <button
              type="button"
              title="Fit map to plots"
              aria-label="Fit map to plots"
              disabled={!preview || working || saving || !!layoutDraft}
              onClick={() => {
                update((current) => ({
                  mapScale: 1,
                  transforms: Object.fromEntries(
                    Object.entries(current.transforms).filter(([id]) => !id.startsWith('plot:'))
                  ),
                }));
                fitPreview();
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-slate-100/70 px-2.5 text-xs font-semibold text-slate-700 transition-colors enabled:hover:bg-slate-200/70 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:enabled:hover:bg-slate-800 ${focusRing}`}
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fit to plots</span>
            </button>
          </div>
          )}

          {/* Right: Quiet ghost collaboration buttons, Reset layout, Fullscreen, Close (or More menu on mobile/tablet) */}
          <div className="flex shrink-0 items-center gap-0.5 lg:gap-1">
            {isDesktop ? (
              <>
                <button
                  type="button"
                  aria-label="Draft comment"
                  title="Draft comment"
                  aria-expanded={showComment}
                  disabled={!ready}
                  onClick={() => { setShowShare(false); setShowComment(!showComment); }}
                  className={ghostTopButton}
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden xl:inline">Comment</span>
                </button>

                <button
                  ref={shareButtonRef}
                  type="button"
                  aria-label="Share PNG"
                  title="Share PNG"
                  aria-expanded={showShare}
                  aria-controls={showShare ? 'report-share-options' : undefined}
                  disabled={!canSave}
                  onClick={() => { setShowComment(false); setShowShare(!showShare); }}
                  className={ghostTopButton}
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden xl:inline">Share</span>
                </button>

                <button
                  type="button"
                  aria-label="Reset layout"
                  title="Reset layout to default positions"
                  onClick={resetLayout}
                  disabled={!preview || working || saving || !!layoutDraft}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200/90 px-2.5 text-xs font-semibold text-slate-700 transition-colors enabled:hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:enabled:hover:bg-slate-800 ${focusRing}`}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Reset layout</span>
                </button>

                <span className="group/tip relative inline-flex">
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    title={fullscreenLabel}
                    aria-label={fullscreenLabel}
                    className={iconButton}
                  >
                    <FullscreenIcon className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span role="tooltip" className={`${tipBadge} right-0`}>{fullscreenLabel}</span>
                </span>
              </>
            ) : (
              <button
                type="button"
                aria-label="More report tools"
                title="More report tools"
                aria-expanded={showHeaderMore}
                onClick={() => { setShowShare(false); setShowComment(false); setShowHeaderMore((open) => !open); }}
                className={iconButton}
              >
                <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
              </button>
            )}

            <span className="group/tip relative inline-flex">
              <button
                type="button"
                autoFocus
                onClick={requestClose}
                title="Close report (Esc)"
                aria-label="Close report (Esc)"
                className={iconButton}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
              <span role="tooltip" className={`${tipBadge} right-0`}>Close (Esc)</span>
            </span>
          </div>

          {!isDesktop && showHeaderMore && (
            <div
              role="group"
              aria-label="More report tools"
              className="absolute right-3 top-full z-40 mt-1 flex max-h-[min(68dvh,26rem)] w-72 max-w-[calc(100%_-_1.5rem)] flex-col gap-2 overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-slate-50 p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  role="status"
                  className={`inline-flex min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium leading-tight ${draftChipState.tone}`}
                >
                  <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${draftChipState.dot}`} />
                  <span className="truncate">{draftChipState.label}</span>
                </span>
                <button
                  type="button"
                  aria-label="Close more tools"
                  onClick={() => setShowHeaderMore(false)}
                  className={iconButton}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={snapping}
                disabled={!ready}
                onClick={() => update({ snapping: !snapping })}
                className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-slate-100/70 px-3 text-xs font-semibold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 ${focusRing}`}
              >
                <span>Grid snapping</span>
                <span aria-hidden="true" className={`relative h-5 w-9 rounded-full transition-colors ${snapping ? 'bg-[#047857]' : 'bg-slate-400 dark:bg-slate-600'}`}>
                  <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-slate-50 transition-all ${snapping ? 'right-0.5' : 'left-0.5'}`} />
                </span>
              </button>

              <div role="group" aria-label="Preview zoom" className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-1 rounded-lg border border-slate-200/90 bg-slate-100/70 p-1 dark:border-slate-700 dark:bg-slate-800/70">
                <button
                  type="button"
                  aria-label="Zoom out (−)"
                  disabled={!preview || previewZoom <= 0.5}
                  onClick={() => zoomBy(-0.15)}
                  className={`grid h-11 w-11 place-items-center rounded-md text-slate-700 disabled:opacity-40 dark:text-slate-200 ${focusRing}`}
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={`Fit screen (0), current zoom ${Math.round(previewZoom * 100)}%`}
                  disabled={!preview}
                  onClick={() => { fitPreview(); setShowHeaderMore(false); }}
                  className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-semibold text-slate-700 disabled:opacity-40 dark:text-slate-200 ${focusRing}`}
                >
                  <span>Fit screen</span>
                  <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                    {Math.round(previewZoom * 100)}%
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Zoom in (+)"
                  disabled={!preview || previewZoom >= 2.5}
                  onClick={() => zoomBy(0.15)}
                  className={`grid h-11 w-11 place-items-center rounded-md text-slate-700 disabled:opacity-40 dark:text-slate-200 ${focusRing}`}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                disabled={!preview || working || saving || !!layoutDraft}
                onClick={() => {
                  update((current) => ({
                    mapScale: 1,
                    transforms: Object.fromEntries(
                      Object.entries(current.transforms).filter(([id]) => !id.startsWith('plot:'))
                    ),
                  }));
                  fitPreview();
                  setShowHeaderMore(false);
                }}
                className={`flex min-h-11 w-full items-center gap-2 rounded-lg border border-slate-200/90 bg-slate-100/70 px-3 text-xs font-semibold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 ${focusRing}`}
              >
                <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Fit map to plots</span>
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={!ready}
                  onClick={() => { setShowHeaderMore(false); setShowShare(false); setShowComment(true); }}
                  className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-200/90 bg-slate-100/70 px-2.5 text-xs font-semibold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 ${focusRing}`}
                >
                  <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Comment</span>
                </button>
                <button
                  type="button"
                  disabled={!canSave}
                  onClick={() => { setShowHeaderMore(false); setShowComment(false); setShowShare(true); }}
                  className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-200/90 bg-slate-100/70 px-2.5 text-xs font-semibold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 ${focusRing}`}
                >
                  <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Share</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => { resetLayout(); setShowHeaderMore(false); }}
                disabled={!preview || working || saving || !!layoutDraft}
                className={`flex min-h-11 w-full items-center gap-2 rounded-lg border border-slate-200/90 px-3 text-xs font-semibold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 ${focusRing}`}
              >
                <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Reset layout</span>
              </button>

              <button
                type="button"
                onClick={() => { toggleFullscreen(); setShowHeaderMore(false); }}
                className={`flex min-h-11 w-full items-center gap-2 rounded-lg border border-slate-200/90 px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200 ${focusRing}`}
              >
                <FullscreenIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{fullscreenLabel}</span>
              </button>
            </div>
          )}

          {showShare && <div id="report-share-options" role="group" aria-label="Share PNG"
            onBlur={(event) => {
              if (event.relatedTarget !== shareButtonRef.current && !event.currentTarget.contains(event.relatedTarget)) setShowShare(false);
            }}
            className="absolute right-3 top-full z-40 mt-1 w-64 max-w-[calc(100%_-_1.5rem)] rounded-xl border border-slate-200 bg-slate-50 p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Share PNG</h3>
              <button type="button" autoFocus aria-label="Close share options (Esc)" title="Close share options (Esc)" onClick={closeShare} className={iconButton}><X className="h-4 w-4" aria-hidden="true" /></button>
            </div>
            <div className="grid gap-2">
              {canCopyPng && <button type="button" disabled={!canSave || copying} onClick={copyReport} className={button + secondaryButton}>{copying ? 'Copying PNG…' : 'Copy PNG'}</button>}
              <button type="button" disabled={!canSave} onClick={() => { closeShare(); void saveReport(false); }} className={button + primaryButton}>Download PNG</button>
            </div>
          </div>}
          {showComment && <div className="absolute right-3 top-full z-40 mt-1 w-72 max-w-[calc(100%_-_1.5rem)] rounded-xl border border-slate-200 bg-slate-50 p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <label className="block space-y-2 text-xs font-semibold">Draft comment
              <textarea autoFocus rows={3} value={comment} onChange={(event) => update({ comment: event.target.value }, 'comment')} className="block w-full rounded-md border border-slate-300 bg-transparent p-2 text-base lg:text-sm dark:border-slate-700" />
            </label>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Saved on this device.</p>
          </div>}
        </header>

        <div className={`relative grid min-h-0 flex-1 grid-cols-1 grid-rows-1 ${isDesktop && !isSidebarCollapsed ? 'lg:grid-cols-[21rem_minmax(0,1fr)]' : ''}`}>
          <aside
            hidden={isSidebarCollapsed}
            className={`min-h-0 min-w-0 border-slate-200 bg-slate-50/95 transition-transform duration-150 motion-reduce:transition-none dark:border-slate-800 dark:bg-slate-900/95 ${
              isDesktop
                ? 'border-r bg-slate-50/60 dark:bg-slate-900/60'
                : 'absolute inset-x-0 bottom-0 z-30 flex max-h-[min(62%,26rem)] [@media(max-height:500px)]:max-h-[78%] flex-col rounded-t-2xl border-t shadow-2xl pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]'
            }`}
          >
            {/* Mobile / Tablet Bottom-Sheet Handle & Collapse Bar (<1024px or landscape phone) */}
            {!isDesktop && (
              <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 px-3 py-1 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Report tools · {editorTabs.find(([id]) => id === panel)?.[1]}
                </span>
                <button
                  type="button"
                  onClick={() => { setShowTabMore(false); setIsSidebarCollapsed(true); }}
                  aria-label="Collapse tools drawer"
                  className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md px-3 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800 ${focusRing}`}
                >
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  <span>Hide</span>
                </button>
              </div>
            )}
            <div className={`flex h-full min-h-0 ${isDesktop ? 'flex-row' : 'flex-col'}`}>
              {/* Non-scrolling Tab Bar: 4+More grid on phone, 6-col grid on tablet, vertical rail on desktop */}
              <div className={isDesktop ? 'flex shrink-0' : 'relative shrink-0'}>
                <nav
                  aria-label="Report editor panels"
                  className={
                    isDesktop
                      ? 'flex w-[4.5rem] shrink-0 flex-col gap-1 overflow-x-hidden overflow-y-auto border-r border-slate-200 bg-slate-100/70 p-1.5 dark:border-slate-800 dark:bg-slate-950/80'
                      : `grid shrink-0 gap-1 border-b border-slate-200 bg-slate-100/70 p-1.5 dark:border-slate-800 dark:bg-slate-950/80 ${isPhone ? 'grid-cols-5' : 'grid-cols-6'}`
                  }
                >
                  {(isDesktop || !isPhone
                    ? editorTabs
                    : editorTabs.filter(([id]) => ['settings', 'photos', 'styling', 'layers'].includes(id))
                  ).map(([id, label, Icon]) => {
                    const isActive = panel === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => openPanel(id)}
                        onDragOver={id === 'photos' ? (event) => allowDrivePhotoDrop(event, 'photos-tab') : undefined}
                        onDragLeave={id === 'photos' ? leaveDriveDropTarget : undefined}
                        onDrop={id === 'photos' ? handleDrivePhotoDrop : undefined}
                        className={`relative flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-xs font-semibold leading-tight transition-colors duration-150 motion-reduce:transition-none lg:min-h-12 lg:w-full ${
                          isActive
                            ? 'bg-emerald-50/90 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200'
                            : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
                        } ${driveDropTarget === 'photos-tab' && id === 'photos' ? 'ring-2 ring-inset ring-emerald-500' : ''} ${focusRing}`}
                      >
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute bottom-0 left-2 right-2 h-0.5 rounded-t-full bg-[#047857] lg:bottom-2 lg:left-0 lg:right-auto lg:top-2 lg:h-auto lg:w-1 lg:rounded-r-full lg:rounded-tl-none dark:bg-emerald-400"
                          />
                        )}
                        <span
                          className={`grid h-6 w-8 place-items-center rounded-md transition-colors duration-150 motion-reduce:transition-none ${
                            isActive
                              ? 'bg-[#047857] text-emerald-50 shadow-2xs dark:bg-emerald-500 dark:text-slate-950'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="truncate max-w-full">{label}</span>
                      </button>
                    );
                  })}
                  {!isDesktop && isPhone && (
                    <button
                      type="button"
                      aria-expanded={showTabMore}
                      aria-label="More report panels"
                      onClick={() => setShowTabMore((open) => !open)}
                      className={`relative flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-1.5 text-xs font-semibold leading-tight transition-colors duration-150 motion-reduce:transition-none ${
                        showTabMore || panel === 'drive' || panel === 'text'
                          ? 'bg-emerald-50/90 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200'
                          : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
                      } ${focusRing}`}
                    >
                      {(panel === 'drive' || panel === 'text') && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0 left-2 right-2 h-0.5 rounded-t-full bg-[#047857] dark:bg-emerald-400"
                        />
                      )}
                      <span
                        className={`grid h-6 w-8 place-items-center rounded-md transition-colors duration-150 motion-reduce:transition-none ${
                          showTabMore || panel === 'drive' || panel === 'text'
                            ? 'bg-[#047857] text-emerald-50 shadow-2xs dark:bg-emerald-500 dark:text-slate-950'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="truncate max-w-full">More</span>
                    </button>
                  )}
                </nav>
                {!isDesktop && isPhone && showTabMore && (
                  <div
                    role="group"
                    aria-label="More report panels"
                    className="grid grid-cols-2 gap-1.5 border-b border-slate-200 bg-slate-50 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900"
                  >
                    {editorTabs
                      .filter(([id]) => id === 'drive' || id === 'text')
                      .map(([id, label, Icon]) => {
                        const isActive = panel === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() => openPanel(id)}
                            className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                              isActive
                                ? 'border-[#047857] bg-emerald-50/90 text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/70 dark:text-emerald-200'
                                : 'border-slate-200 bg-slate-100/70 text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200'
                            } ${focusRing}`}
                          >
                            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>{label}</span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* Focused Panel Content */}
              <section
                ref={settingsRef}
                aria-label="Report settings"
                className={
                  isSidebarCollapsed
                    ? 'hidden w-0 overflow-hidden border-0'
                    : 'flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4'
                }
              >
                {/* 1. SETTINGS PANEL */}
                {panel === 'settings' && (
                  <ReportMapZoomControl zoom={mapZoom} range={preview?.prepared.zoomRange}
                    disabled={!ready || saving || !selectedParcels.length || Boolean(layoutDraft)}
                    onChange={(value, group) => update({ mapZoom: value }, group)} />
                )}
                {panel === 'settings' && (
                  <fieldset className="flex min-w-0 shrink-0 flex-col gap-4" disabled={saving || !ready}>
                    <header className="space-y-1 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                      <legend className="text-sm font-bold text-slate-900 dark:text-slate-100">Export settings</legend>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Choose output resolution and print density for your high-resolution PNG report.
                      </p>
                    </header>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span id="report-res-heading" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Resolution
                        </span>
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">16:11.3 aspect</span>
                      </div>
                      <div role="radiogroup" aria-labelledby="report-res-heading" className="grid grid-cols-2 gap-1.5">
                        {resolutionOptions.map((option) => {
                          const active = width === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => update({ width: option.value })}
                              className={`flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                                active
                                  ? 'border-[#047857] bg-emerald-50/80 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-100'
                                  : 'border-slate-200 bg-slate-100/60 text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:bg-slate-800'
                              } ${focusRing}`}
                            >
                              <span className="text-xs font-bold">{option.quality}</span>
                              <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">{option.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span id="report-dpi-heading" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Print DPI
                      </span>
                      <div
                        role="radiogroup"
                        aria-labelledby="report-dpi-heading"
                        className="grid grid-cols-4 gap-1 rounded-lg border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-700 dark:bg-slate-800/80"
                      >
                        {dpiOptions.map((option) => {
                          const active = dpi === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => update({ dpi: option.value })}
                              className={`min-h-11 lg:min-h-8 rounded-md px-1.5 text-xs font-semibold tabular-nums transition-colors ${
                                active
                                  ? 'bg-[#047857] text-emerald-50 shadow-2xs dark:bg-emerald-600'
                                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
                              } ${focusRing}`}
                            >
                              {option.value}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      role="status"
                      aria-label="Export dimensions summary"
                      className="rounded-xl border border-slate-200/90 bg-slate-100/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Output specification
                        </p>
                        {working ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
                            <LoaderCircle className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                            <span>Rendering {selectedResolution.width}px…</span>
                          </span>
                        ) : previewReady ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#047857] dark:text-emerald-400">
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>Applied</span>
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                        {selectedResolution.width} × {selectedResolution.height} px · {dpi} DPI · ~{printWidthIn} × {printHeightIn} in
                      </p>
                    </div>
                  </fieldset>
                )}

                {panel === 'drive' && (
                  <DriveReportPanel drivePhotos={drivePhotos} planters={reportPlanters}
                    busy={!ready || working || saving || Boolean(driveImport?.addingId)}
                    driveImport={driveImport} reportPhotos={photos} drivePhotoFiles={draft.drivePhotoFiles}
                    onAdd={addDrivePhoto} />
                )}

                {/* 2. PHOTOS PANEL */}
                {panel === 'photos' && (
                  <section aria-labelledby="parcel-report-photos-title"
                    onDragOver={(event) => allowDrivePhotoDrop(event, 'photos')}
                    onDragLeave={leaveDriveDropTarget}
                    onDrop={handleDrivePhotoDrop}
                    className={`flex min-w-0 shrink-0 flex-col gap-4 ${driveDropTarget === 'photos' ? 'rounded-lg ring-2 ring-emerald-500' : ''}`}>
                    <header className="space-y-1 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <h3 id="parcel-report-photos-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          Field photos
                        </h3>
                        <span id="parcel-report-photo-count" aria-live="polite" className={pill + ' tabular-nums font-semibold'}>
                          {photos.length} of 4
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Attach up to 4 field photos to pin around the map corners with leader arrows.
                      </p>
                    </header>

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

                    {photos.length < 4 && (
                      <button
                        type="button"
                        disabled={working || saving}
                        onClick={() => pickPhotos(photos.length > 0)}
                        onDragEnter={(event) => {
                          if (!event.dataTransfer.types.includes('Files')) return;
                          event.preventDefault();
                          if (!working) setIsPhotoDragOver(true);
                        }}
                        onDragOver={(event) => {
                          if (allowDrivePhotoDrop(event, 'photos')) return;
                          if (!event.dataTransfer.types.includes('Files')) return;
                          event.preventDefault();
                          if (!working && !isPhotoDragOver) setIsPhotoDragOver(true);
                        }}
                        onDragLeave={(event) => {
                          if (!event.currentTarget.contains(event.relatedTarget)) setIsPhotoDragOver(false);
                        }}
                        onDrop={(event) => {
                          if (handleDrivePhotoDrop(event) || !event.dataTransfer.files.length) return;
                          event.preventDefault();
                          setIsPhotoDragOver(false);
                          if (!working) selectPhotos(event.dataTransfer.files, photos.length > 0);
                        }}
                        className={`flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed p-4 text-center transition-colors disabled:opacity-50 ${
                          isPhotoDragOver
                            ? 'border-[#047857] bg-emerald-50/80 text-emerald-950 dark:border-emerald-400 dark:bg-emerald-950/60 dark:text-emerald-100'
                            : 'border-slate-300 bg-slate-100/50 text-slate-700 enabled:hover:border-[#047857] enabled:hover:bg-emerald-50/40 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-200 dark:enabled:hover:border-emerald-500 dark:enabled:hover:bg-emerald-950/40'
                        } ${focusRing}`}
                      >
                        <span className="grid h-9 w-9 place-items-center rounded-lg bg-emerald-100/80 text-[#047857] dark:bg-emerald-950 dark:text-emerald-300">
                          <ImagePlus className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="text-xs font-bold">
                          {isPhotoDragOver
                            ? 'Drop photos to attach'
                            : photos.length === 0
                            ? 'Click or drop field photos here'
                            : `Add more photos (${4 - photos.length} remaining)`}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          PNG, JPG, or WebP · Up to 4 corner photos
                        </span>
                      </button>
                    )}

                    {photos.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={working || saving}
                            onClick={() => pickPhotos(false)}
                            className={`inline-flex min-h-11 lg:min-h-0 items-center rounded-md px-2 py-1 text-xs font-semibold text-emerald-800 enabled:hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300 dark:enabled:hover:bg-emerald-950/50 ${focusRing}`}
                          >
                            Replace all
                          </button>
                          <button
                            type="button"
                            disabled={working}
                            onClick={() => {
                              update({
                                photos: [],
                                photoPlacements: new Map(),
                                arrows: {},
                                transforms: Object.fromEntries(
                                  Object.entries(transforms).filter(([id]) => !id.startsWith('photo:'))
                                ),
                              });
                              setSelection((current) => current.filter((id) => !id.startsWith('photo:')));
                              setSwapSource(null);
                              setError('');
                            }}
                            className={`inline-flex min-h-11 lg:min-h-0 items-center rounded-md px-2 py-1 text-xs font-medium text-rose-700 enabled:hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:enabled:hover:bg-rose-950/50 ${focusRing}`}
                          >
                            Clear all
                          </button>
                        </div>

                        {swapSource !== null && (
                          <p role="status" className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200">
                            Choose another photo thumbnail to swap corner positions.
                          </p>
                        )}

                        <ul aria-label="Selected field photos" className="grid grid-cols-2 gap-2">
                          {thumbnails.map(({ url, file }) => {
                            const index = photos.indexOf(file);
                            if (index < 0) return null;
                            const { name } = file;
                            const slot = photoPlacements.get(file)?.slot ?? index;
                            return (
                              <li
                                key={url}
                                style={{ gridColumnStart: (slot % 2) + 1, gridRowStart: Math.floor(slot / 2) + 1 }}
                                draggable={!working && ready}
                                onDragStart={(event) => {
                                  thumbnailDrag.current = index;
                                  event.dataTransfer.effectAllowed = 'move';
                                  event.dataTransfer.setData('application/x-caneready-photo', String(index));
                                }}
                                onDragEnd={() => {
                                  thumbnailDrag.current = null;
                                }}
                                onDragOver={(event) => {
                                  if (allowDrivePhotoDrop(event, slot)) return;
                                  if (thumbnailDrag.current === null || working) return;
                                  event.preventDefault();
                                  event.dataTransfer.dropEffect = 'move';
                                }}
                                onDragLeave={leaveDriveDropTarget}
                                onDrop={(event) => {
                                  if (handleDrivePhotoDrop(event, slot)) return;
                                  if (thumbnailDrag.current === null || working) return;
                                  event.preventDefault();
                                  swapPhotos(photos, thumbnailDrag.current, index);
                                  thumbnailDrag.current = null;
                                }}
                                className={`group relative h-24 min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800 ${
                                  swapSource === index || driveDropTarget === slot ? 'ring-2 ring-[#047857]' : ''
                                }`}
                              >
                                <img src={url} alt={name} title={name} draggable={false} className="h-full w-full object-cover" />
                                <div className="pointer-events-none absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-slate-900/85 px-1.5 py-0.5 text-xs font-bold text-slate-100 shadow-xs">
                                  <Grip className="h-3 w-3 text-slate-300" aria-hidden="true" />
                                  <span>{photoCorners[slot]}</span>
                                </div>
                                {photos.length > 1 && (
                                  <button
                                    type="button"
                                    disabled={working}
                                    title={`Swap photo in ${photoCorners[slot]}`}
                                    aria-label={`Reorder or swap ${name} in ${photoCorners[slot]}`}
                                    aria-pressed={swapSource === index}
                                    onClick={() => {
                                      if (swapSource === null || swapSource === index) {
                                        setSwapSource(swapSource === index ? null : index);
                                      } else {
                                        swapPhotos(photos, swapSource, index);
                                      }
                                    }}
                                    className={`absolute bottom-1.5 left-1.5 inline-flex h-11 lg:h-7 items-center gap-1 rounded-md bg-slate-900/85 px-2.5 lg:px-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-900 disabled:opacity-50 ${focusRing}`}
                                  >
                                    <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
                                    <span>Swap</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={working}
                                  aria-label={`Remove ${name}`}
                                  title={`Remove ${name}`}
                                  onClick={() => removePhoto(index)}
                                  className={`absolute right-1.5 top-1.5 grid h-11 w-11 lg:h-7 lg:w-7 place-items-center rounded-md bg-slate-900/85 text-slate-100 transition-colors enabled:hover:bg-rose-600 disabled:opacity-50 ${focusRing}`}
                                >
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </section>
                )}

                {/* 3. STYLING PANEL (Plot appearance) */}
                {panel === 'styling' && (
                  <fieldset className="flex min-w-0 shrink-0 flex-col gap-4" disabled={saving || !ready}>
                    <header className="space-y-1 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                      <legend className="text-sm font-bold text-slate-900 dark:text-slate-100">Plot appearance</legend>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Adjust parcel polygon fill, outline contrast, and legend color mode across the map.
                      </p>
                    </header>

                    {/* Live Mini-Preview */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Live preview</span>
                        <span className="text-xs text-slate-500 dark:text-slate-400">Satellite contrast</span>
                      </div>
                      <div className="relative flex h-24 items-center justify-center overflow-hidden rounded-xl border border-slate-300/80 bg-gradient-to-br from-emerald-950 via-slate-900 to-emerald-900 p-3 shadow-inner dark:border-slate-700">
                        <svg viewBox="0 0 180 72" className="h-full w-full max-w-[180px] overflow-visible" aria-label="Sample parcel style preview">
                          <polygon
                            points="22,56 48,14 118,10 156,36 132,62 66,60"
                            fill={plotAppearance.fillColor ?? '#fb7185'}
                            fillOpacity={plotAppearance.fillOpacity ?? 0.55}
                            stroke={plotAppearance.outlineColor ?? '#f8fafc'}
                            strokeWidth={Math.min(8, Math.max(1.5, plotAppearance.outlineWidth ?? 4))}
                            strokeLinejoin="round"
                          />
                        </svg>
                        <span className="absolute bottom-1.5 right-2 rounded bg-slate-950/75 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-slate-200">
                          {Math.round((plotAppearance.fillOpacity ?? 0.55) * 100)}% fill · {plotAppearance.outlineWidth ?? 4}px border
                        </span>
                      </div>
                    </div>

                    {/* Fill Color Swatches */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Fill color</span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPlotColor({
                              scope: 'appearance',
                              field: 'fillColor',
                              label: 'All plots fill',
                              color: plotAppearance.fillColor ?? '#f43f5e',
                            })
                          }
                          className={`inline-flex min-h-11 lg:min-h-0 items-center px-2 lg:px-0 text-xs font-semibold text-[#047857] hover:underline dark:text-emerald-400 ${focusRing}`}
                        >
                          Custom hex…
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {FILL_SWATCHES.map((swatch) => {
                          const active = (plotAppearance.fillColor ?? null) === swatch.value;
                          return (
                            <button
                              key={swatch.label}
                              type="button"
                              aria-pressed={active}
                              onClick={() => update({ plotAppearance: { ...plotAppearance, fillColor: swatch.value } })}
                              className={`flex min-h-11 lg:min-h-9 items-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition-colors ${
                                active
                                  ? 'border-[#047857] bg-emerald-50/90 text-emerald-950 dark:border-emerald-400 dark:bg-emerald-950/60 dark:text-emerald-100'
                                  : 'border-slate-200 bg-slate-100/70 text-slate-700 hover:bg-slate-200/60 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200'
                              } ${focusRing}`}
                            >
                              <span
                                aria-hidden="true"
                                className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-400/60"
                                style={{
                                  background:
                                    swatch.value ??
                                    'conic-gradient(#10b981 0 120deg, #f59e0b 120deg 240deg, #f43f5e 240deg 360deg)',
                                }}
                              />
                              <span className="truncate">{swatch.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Fill Opacity Slider */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor="report-fill-opacity" className="font-semibold text-slate-700 dark:text-slate-300">
                          Fill opacity
                        </label>
                        <span className="font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                          {Math.round((plotAppearance.fillOpacity ?? 0.55) * 100)}%
                        </span>
                      </div>
                      <input
                        id="report-fill-opacity"
                        type="range"
                        min="0.1"
                        max="0.95"
                        step="0.05"
                        value={plotAppearance.fillOpacity ?? 0.55}
                        onChange={(event) =>
                          update({ plotAppearance: { ...plotAppearance, fillOpacity: Number(event.target.value) } })
                        }
                        className="h-11 lg:h-2 w-full cursor-pointer accent-[#047857]"
                      />
                    </div>

                    {/* Outline Color Swatches */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Outline color</span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPlotColor({
                              scope: 'appearance',
                              field: 'outlineColor',
                              label: 'All plots outline',
                              color: plotAppearance.outlineColor ?? '#f8fafc',
                            })
                          }
                          className={`inline-flex min-h-11 lg:min-h-0 items-center px-2 lg:px-0 text-xs font-semibold text-[#047857] hover:underline dark:text-emerald-400 ${focusRing}`}
                        >
                          Custom hex…
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {OUTLINE_SWATCHES.map((swatch) => {
                          const active = (plotAppearance.outlineColor ?? null) === swatch.value;
                          return (
                            <button
                              key={swatch.label}
                              type="button"
                              aria-pressed={active}
                              onClick={() => update({ plotAppearance: { ...plotAppearance, outlineColor: swatch.value } })}
                              className={`flex min-h-11 lg:min-h-9 items-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition-colors ${
                                active
                                  ? 'border-[#047857] bg-emerald-50/90 text-emerald-950 dark:border-emerald-400 dark:bg-emerald-950/60 dark:text-emerald-100'
                                  : 'border-slate-200 bg-slate-100/70 text-slate-700 hover:bg-slate-200/60 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200'
                              } ${focusRing}`}
                            >
                              <span
                                aria-hidden="true"
                                className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-400/60"
                                style={{
                                  background:
                                    swatch.value ??
                                    'conic-gradient(#10b981 0 120deg, #f59e0b 120deg 240deg, #f43f5e 240deg 360deg)',
                                }}
                              />
                              <span className="truncate">{swatch.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Outline Width */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor="report-outline-width" className="font-semibold text-slate-700 dark:text-slate-300">
                          Outline width
                        </label>
                        <span className="font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                          {plotAppearance.outlineWidth ?? 4} px
                        </span>
                      </div>
                      <input
                        id="report-outline-width"
                        type="range"
                        min="1"
                        max="10"
                        step="1"
                        value={plotAppearance.outlineWidth ?? 4}
                        onChange={(event) =>
                          update({ plotAppearance: { ...plotAppearance, outlineWidth: Number(event.target.value) } })
                        }
                        className="h-11 lg:h-2 w-full cursor-pointer accent-[#047857]"
                      />
                    </div>

                    {/* Clearly labeled "Custom plot colors" legend note */}
                    <div className="space-y-1.5 rounded-xl border border-slate-200/90 bg-slate-100/70 p-3 dark:border-slate-800 dark:bg-slate-800/60">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Map legend note
                        </span>
                        {(plotAppearance.fillColor || plotAppearance.outlineColor || hasCustomPlotStyles) && (
                          <button
                            type="button"
                            onClick={() => update({ plotAppearance: DEFAULT_PLOT_APPEARANCE, plotStyles: {} })}
                            className={`inline-flex min-h-11 lg:min-h-0 items-center px-2 lg:px-0 text-xs font-semibold text-[#047857] hover:underline dark:text-emerald-400 ${focusRing}`}
                          >
                            Reset to status
                          </button>
                        )}
                      </div>
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{legendColorModeNote}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        When both fill and outline use custom colors, the legend displays &ldquo;Custom plot colors&rdquo; instead of harvest status.
                      </p>
                    </div>
                  </fieldset>
                )}

                {/* 4. TEXT PANEL */}
                {panel === 'text' && (
                  <div className="flex min-w-0 shrink-0 flex-col gap-4">
                    <header className="space-y-1 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Text &amp; labels</h3>
                        {Object.keys(dirtyTextFields).length > 0 && (
                          <button
                            type="button"
                            onClick={() => update({ dirtyTextFields: {} })}
                            className={`inline-flex min-h-11 lg:min-h-0 items-center px-2 lg:px-0 text-xs font-semibold text-[#047857] hover:underline dark:text-emerald-400 ${focusRing}`}
                          >
                            Reset defaults
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Edit the report heading, location subtitle, summary metrics, and legend labels.
                      </p>
                    </header>

                    <div className="space-y-3">
                      <label className="block space-y-1">
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Header kicker</span>
                        <input
                          type="text"
                          value={reportCustomText.kicker}
                          onChange={(event) => editReportText('kicker', event.target.value)}
                          className={`h-11 lg:h-9 w-full rounded-lg border border-slate-200 bg-slate-100/70 px-2.5 text-base lg:text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 ${focusRing}`}
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Report title</span>
                        <input
                          type="text"
                          value={reportCustomText.title}
                          onChange={(event) => editReportText('title', event.target.value)}
                          className={`h-11 lg:h-9 w-full rounded-lg border border-slate-200 bg-slate-100/70 px-2.5 text-base lg:text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 ${focusRing}`}
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Location subtitle</span>
                        <input
                          type="text"
                          value={reportCustomText.subtitle}
                          onChange={(event) => editReportText('subtitle', event.target.value)}
                          className={`h-11 lg:h-9 w-full rounded-lg border border-slate-200 bg-slate-100/70 px-2.5 text-base lg:text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 ${focusRing}`}
                        />
                      </label>
                    </div>

                    <div className="space-y-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Summary stat cards</span>
                      <div className="space-y-2">
                        {reportCustomText.stats.map((stat, index) => (
                          <div
                            key={index}
                            className="space-y-1.5 rounded-xl border border-slate-200/90 bg-slate-100/60 p-2.5 dark:border-slate-800 dark:bg-slate-800/50"
                          >
                            <label className="flex min-h-11 lg:min-h-0 items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                              <span>Card {index + 1}</span>
                              <input
                                type="checkbox"
                                checked={stat.visible}
                                onChange={(event) => editReportText(`stats.${index}.visible`, event.target.checked)}
                                className={`h-4 w-4 accent-[#047857] ${focusRing}`}
                              />
                            </label>
                            {stat.visible && (
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="text"
                                  aria-label={`Stat ${index + 1} label`}
                                  value={stat.label}
                                  onChange={(event) => editReportText(`stats.${index}.label`, event.target.value)}
                                  className={`h-11 lg:h-8 rounded-md border border-slate-200 bg-slate-50 px-2 text-base lg:text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 ${focusRing}`}
                                />
                                <input
                                  type="text"
                                  aria-label={`Stat ${index + 1} value`}
                                  value={stat.value}
                                  onChange={(event) => editReportText(`stats.${index}.value`, event.target.value)}
                                  className={`h-11 lg:h-8 rounded-md border border-slate-200 bg-slate-50 px-2 text-base lg:text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 ${focusRing}`}
                                />
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                      <label className="block space-y-1">
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Legend heading</span>
                        <input
                          type="text"
                          value={reportCustomText.legendTitle}
                          onChange={(event) => editReportText('legendTitle', event.target.value)}
                          className={`h-11 lg:h-9 w-full rounded-lg border border-slate-200 bg-slate-100/70 px-2.5 text-base lg:text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 ${focusRing}`}
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">Legend note</span>
                        <input
                          type="text"
                          value={reportCustomText.legendSubtitle}
                          onChange={(event) => editReportText('legendSubtitle', event.target.value)}
                          className={`h-11 lg:h-9 w-full rounded-lg border border-slate-200 bg-slate-100/70 px-2.5 text-base lg:text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 ${focusRing}`}
                        />
                      </label>
                    </div>
                  </div>
                )}

                {/* 5. LAYERS / SELECTED PLOTS PANEL */}
                {panel === 'layers' && (
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
                    <header className="space-y-1 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          Selected plots ({selectedParcels.length})
                        </h3>
                        <span className={pill + ' tabular-nums'}>
                          {areaFormat.format(totalSelectedAreaHa)} ha
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Search and toggle parcels included in the report or customize individual plot colors.
                      </p>
                    </header>

                    {/* Summary & Select all / Clear actions */}
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-100/60 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                      <span className="font-medium tabular-nums text-slate-600 dark:text-slate-300">
                        {selectedParcels.length} of {parcels.length} active
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={working || saving || selectedParcels.length === parcels.length}
                          onClick={() => update({ excludedPlots: new Set() })}
                          className={`inline-flex min-h-11 lg:min-h-0 items-center px-2 lg:px-0 font-semibold text-[#047857] enabled:hover:underline disabled:opacity-40 dark:text-emerald-400 ${focusRing}`}
                        >
                          Select all
                        </button>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                        <button
                          type="button"
                          disabled={working || saving || selectedParcels.length === 0}
                          title="Deselect all plots"
                          onClick={() => {
                            const nextExcluded = new Set(parcels.map(({ index }) => index));
                            update({ excludedPlots: nextExcluded });
                            setSelection([]);
                          }}
                          className={`inline-flex min-h-11 lg:min-h-0 items-center px-2 lg:px-0 font-semibold text-slate-600 enabled:hover:underline disabled:opacity-40 dark:text-slate-300 ${focusRing}`}
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    {/* Search Plots */}
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                      <input
                        type="search"
                        value={plotSearch}
                        onChange={(event) => setPlotSearch(event.target.value)}
                        placeholder="Search planter, hacienda, lot ID…"
                        aria-label="Search plots"
                        className={`h-11 lg:h-9 w-full rounded-lg border border-slate-200 bg-slate-100/70 pl-8 pr-11 lg:pr-7 text-base lg:text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 ${focusRing}`}
                      />
                      {plotSearch && (
                        <button
                          type="button"
                          aria-label="Clear plot search"
                          onClick={() => setPlotSearch('')}
                          className="absolute right-0 lg:right-1.5 top-1/2 grid h-11 w-11 lg:h-6 lg:w-6 -translate-y-1/2 place-items-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {/* Plot List */}
                    <ul className="min-h-0 flex-1 divide-y divide-slate-200/70 overflow-y-auto overscroll-contain rounded-xl border border-slate-200/90 bg-slate-100/40 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900/40">
                      {filteredParcels.length === 0 ? (
                        <li className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                          No plots match &ldquo;{plotSearch}&rdquo;.
                        </li>
                      ) : (
                        filteredParcels.map(({ lot, index }) => {
                          const checked = !excludedPlots.has(index);
                          const lotId = String(lot.id);
                          const customStyle = plotStyles[lotId];
                          const swatchFill = customStyle?.fillColor ?? plotAppearance.fillColor ?? '#fb7185';
                          const swatchOutline = customStyle?.outlineColor ?? plotAppearance.outlineColor ?? '#f8fafc';
                          return (
                            <li key={lot.id} className="flex items-center gap-1.5 px-2 py-1.5">
                              <label className="grid h-11 w-11 lg:h-6 lg:w-6 shrink-0 cursor-pointer place-items-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  aria-label={`Include ${lot.planter || lot.id}`}
                                  disabled={working || saving}
                                  onChange={() => togglePlot(index, lotId)}
                                  className={`h-4 w-4 shrink-0 cursor-pointer accent-[#047857] ${focusRing}`}
                                />
                              </label>

                              <button
                                type="button"
                                disabled={!checked || working || saving}
                                title={`Customize color for ${lot.planter || lot.id}`}
                                aria-label={`Customize fill color for ${lot.planter || lot.id}`}
                                onClick={() =>
                                  setSelectedPlotColor({
                                    plotId: lotId,
                                    field: 'fillColor',
                                    label: `${lot.planter || lot.id} fill`,
                                    color: swatchFill,
                                  })
                                }
                                className={`grid h-11 w-11 lg:h-6 lg:w-6 shrink-0 place-items-center rounded-md border border-slate-300/80 disabled:opacity-40 dark:border-slate-700 ${focusRing}`}
                              >
                                <span
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 rounded-sm"
                                  style={{
                                    background: swatchFill,
                                    boxShadow: `inset 0 0 0 1.5px ${swatchOutline}`,
                                  }}
                                />
                              </button>

                              <button
                                type="button"
                                onClick={() => togglePlot(index)}
                                disabled={working || saving}
                                className="min-h-11 lg:min-h-0 min-w-0 flex-1 py-1 text-left"
                              >
                                <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                                  {lot.planter || lot.id}
                                </p>
                                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                                  {[lot.hacienda, `${areaFormat.format(Number(lot.areaHa) || 0)} ha`].filter(Boolean).join(' · ')}
                                </p>
                              </button>

                              {checked && previewReady && (
                                <button
                                  type="button"
                                  aria-label={`Select plot ${lot.id} on canvas`}
                                  title="Select on canvas"
                                  aria-pressed={selection.includes(`plot:${lot.id}`)}
                                  onClick={(event) => {
                                    const id = `plot:${lot.id}`;
                                    setSelection((current) =>
                                      event.shiftKey
                                        ? current.includes(id)
                                          ? current.filter((item) => item !== id)
                                          : [...current, id]
                                        : [id]
                                    );
                                  }}
                                  className={`grid h-11 w-11 lg:h-7 lg:w-7 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-200/70 aria-pressed:bg-emerald-100 aria-pressed:text-emerald-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:aria-pressed:bg-emerald-950 dark:aria-pressed:text-emerald-300 ${focusRing}`}
                                >
                                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </li>
                          );
                        })
                      )}
                    </ul>
                  </div>
                )}
              </section>
            </div>
          </aside>

          <section aria-label="Report canvas workspace" className="relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-slate-100/90 bg-[radial-gradient(#cbd5e1_1px,transparent_1px)] [background-size:20px_20px] dark:bg-slate-950 dark:bg-[radial-gradient(#1e293b_1px,transparent_1px)]">
            {driveImport?.message && (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--harvest-divider)] bg-[var(--harvest-surface)] px-3 py-2 text-xs text-[var(--harvest-ink)]">
                <p role={driveImport.retry ? 'alert' : 'status'}>{driveImport.message}</p>
                {driveImport.retry && (
                  <button type="button" className={`min-h-11 lg:min-h-9 rounded-md px-3 lg:px-2 font-semibold ${focusRing}`}
                    disabled={!ready || working || saving}
                    onClick={() => void addDrivePhoto(driveImport.retry.reference, driveImport.retry.slot)}>Retry</button>
                )}
              </div>
            )}
            {preview && !isCanvasHintDismissed && (
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/90 px-3 py-1.5 text-xs text-slate-600 [@media(hover:none)]:hidden [@media(max-height:500px)]:hidden dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-300">
                <p className="inline-flex min-w-0 items-center gap-1.5">
                  <Mouse className="h-3.5 w-3.5 shrink-0 text-[#047857] dark:text-emerald-400" aria-hidden="true" />
                  <span className="truncate">
                    Hover the artboard to reveal corner resize handles for the header, legend, or map. Click any text or plot to edit.
                  </span>
                </p>
                <button
                  type="button"
                  aria-label="Dismiss canvas hint"
                  title="Dismiss hint"
                  onClick={() => setIsCanvasHintDismissed(true)}
                  className={`grid h-11 w-11 lg:h-6 lg:w-6 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 ${focusRing}`}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              {preview && (
                <div
                  role="status"
                  aria-live="polite"
                  className="pointer-events-none absolute right-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-slate-50/90 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700 shadow-xs backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-200"
                >
                  {isMapZoomDirty ? (
                    previewError ? (
                      <>
                        <span className="h-1.5 w-1.5 rounded-full bg-rose-600 dark:bg-rose-400" aria-hidden="true" />
                        <span>Map zoom unavailable</span>
                      </>
                    ) : (
                      <>
                        <LoaderCircle className="h-3 w-3 animate-spin text-amber-600 motion-reduce:animate-none dark:text-amber-400" aria-hidden="true" />
                        <span>Refreshing satellite imagery…</span>
                      </>
                    )
                  ) : working ? (
                    <>
                      <LoaderCircle className="h-3 w-3 animate-spin text-amber-600 motion-reduce:animate-none dark:text-amber-400" aria-hidden="true" />
                      <span>Rendering {selectedResolution.width} × {selectedResolution.height} px…</span>
                    </>
                  ) : (
                    <>
                      <span className="h-1.5 w-1.5 rounded-full bg-[#047857] dark:bg-emerald-400" aria-hidden="true" />
                      <span>{selectedResolution.width} × {selectedResolution.height} px · {dpi} DPI</span>
                    </>
                  )}
                </div>
              )}
              <div ref={stageRef} className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain">
                {selectedParcels.length === 0 ? (
                  <div className="grid min-h-full place-items-center p-4">
                    <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-5 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
                      <span className="grid h-11 w-11 place-items-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
                        <Layers className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">No plots selected</p>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          Select one or more sugarcane parcels in the Plots tab to preview and export your report.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => update({ excludedPlots: new Set() })}
                          className={`inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#047857] px-3 text-xs font-semibold text-emerald-50 transition-colors duration-150 hover:bg-[#065f46] motion-reduce:transition-none ${focusRing}`}
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Select all plots ({parcels.length})</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openPanel('layers')}
                          className={`inline-flex h-11 lg:h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100/80 px-3 text-xs font-semibold text-slate-700 transition-colors duration-150 hover:bg-slate-200/70 motion-reduce:transition-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 ${focusRing}`}
                        >
                          <span>Choose plots</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : working && !preview ? (
                  <div className="grid min-h-full place-items-center p-4">
                    <div
                      role="status"
                      aria-label="Loading map preview skeleton"
                      className="flex aspect-[1600/1132] w-full max-w-2xl flex-col justify-between rounded-xl border border-slate-200/90 bg-slate-200/70 p-4 shadow-md dark:border-slate-800 dark:bg-slate-900/80"
                    >
                      {/* Header Card Skeleton */}
                      <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/90 p-3.5 animate-pulse motion-reduce:animate-none dark:border-slate-800 dark:bg-slate-800/80">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1.5 flex-1 min-w-[10rem]">
                            <div className="h-2.5 w-28 rounded bg-emerald-600/40" />
                            <div className="h-5 w-48 rounded bg-slate-300 dark:bg-slate-700" />
                            <div className="h-3 w-36 rounded bg-slate-200 dark:bg-slate-700/70" />
                          </div>
                          <div className="flex gap-2">
                            <div className="h-14 w-24 rounded-lg bg-emerald-50/80 dark:bg-slate-700/60" />
                            <div className="h-14 w-24 rounded-lg bg-emerald-50/80 dark:bg-slate-700/60" />
                            <div className="h-14 w-20 rounded-lg bg-emerald-50/80 dark:bg-slate-700/60" />
                          </div>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700" />
                      </div>

                      {/* Legend & Center Loading Pill */}
                      <div className="flex flex-1 items-center justify-center">
                        <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 bg-slate-50/95 px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200">
                          <LoaderCircle className="h-4 w-4 animate-spin text-[#047857] motion-reduce:animate-none dark:text-emerald-400" aria-hidden="true" />
                          <span>Loading satellite imagery &amp; parcel geometry…</span>
                        </div>
                      </div>

                      {/* Bottom Bar Skeleton */}
                      <div className="flex items-center justify-between animate-pulse motion-reduce:animate-none">
                        <div className="h-5 w-44 rounded-md bg-slate-50/80 dark:bg-slate-800/80" />
                        <div className="flex items-center gap-1.5">
                          <div className="h-5 w-20 rounded-md bg-slate-50/80 dark:bg-slate-800/80" />
                          <div className="h-6 w-6 rounded-full bg-slate-50/80 dark:bg-slate-800/80" />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : error && !preview ? (
                  <div className="grid min-h-full place-items-center p-4">
                    <div role="alert" className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-rose-200 bg-rose-50/90 p-5 text-center shadow-sm dark:border-rose-900/70 dark:bg-rose-950/50">
                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-rose-100 text-rose-700 dark:bg-rose-900/70 dark:text-rose-200">
                        <RefreshCw className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-rose-950 dark:text-rose-100">Could not generate preview</p>
                        <p className="text-xs text-rose-800 dark:text-rose-300">{error}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void generatePreview()}
                        disabled={!ready || working || saving}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#047857] px-3.5 text-xs font-semibold text-emerald-50 transition-colors duration-150 hover:bg-[#065f46] motion-reduce:transition-none ${focusRing}`}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Retry preview</span>
                      </button>
                    </div>
                  </div>
                ) : preview ? (
                  <div className="grid min-h-full min-w-full place-items-center" style={{ width: stageWidth * previewZoom + 24, height: stageHeight * previewZoom + 24 }}>
                    <div ref={pageRef} className="relative" style={{ width: stageWidth * previewZoom, height: stageHeight * previewZoom }}>
                      <div
                        data-has-selection={selection.length > 0 || Boolean(layoutDraft) ? 'true' : undefined}
                        className="cane-report-artboard absolute left-0 top-0 origin-top-left rounded-sm shadow-[0_12px_36px_-8px_rgba(15,23,42,0.28)] ring-1 ring-slate-300/90 dark:ring-slate-700/90"
                        style={{ width: stageWidth, height: stageHeight, transform: `scale(${previewZoom})` }}
                      >
                        <ReportPreviewCanvas
                          prepared={preview.prepared}
                          layout={previewLayout}
                          text={reportCustomText}
                          onChangeText={editReportText}
                          onDraft={setLayoutDraft}
                          onDrop={placeReportItem}
                          onDriveDrop={driveImport?.addingId ? undefined : handleDrivePhotoDrop}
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
                          {(() => {
                            const activeContainerBox =
                              layoutDraft?.index === 'header' ||
                              selection.some((id) =>
                                id === 'text:kicker' || id === 'text:title' || id === 'text:subtitle' || id.startsWith('text:stats.')
                              )
                                ? previewLayout.headerBox
                                : layoutDraft?.index === 'legend' ||
                                  layoutDraft?.index === 'legend-size' ||
                                  selection.some((id) => id.startsWith('text:legend'))
                                ? previewLayout.legendBox
                                : layoutDraft?.index === 'map'
                                ? previewLayout.mapBox
                                : null;
                            if (!activeContainerBox) return null;
                            return (
                              <div
                                aria-hidden="true"
                                className="pointer-events-none absolute z-20 rounded-xl ring-2 ring-[#047857] dark:ring-emerald-400"
                                style={{
                                  left: `${(100 * activeContainerBox.x) / 1600}%`,
                                  top: `${(100 * activeContainerBox.y) / 1132}%`,
                                  width: `${(100 * activeContainerBox.width) / 1600}%`,
                                  height: `${(100 * activeContainerBox.height) / 1132}%`,
                                }}
                              >
                                <span className="absolute -left-1.5 -top-1.5 h-3 w-3 rounded-xs border-2 border-[#047857] bg-slate-50 shadow-2xs" />
                                <span className="absolute -right-1.5 -top-1.5 h-3 w-3 rounded-xs border-2 border-[#047857] bg-slate-50 shadow-2xs" />
                                <span className="absolute -bottom-1.5 -left-1.5 h-3 w-3 rounded-xs border-2 border-[#047857] bg-slate-50 shadow-2xs" />
                                <span className="absolute -bottom-1.5 -right-1.5 h-3 w-3 rounded-xs border-2 border-[#047857] bg-slate-50 shadow-2xs" />
                              </div>
                            );
                          })()}
                          {previewReady && !working && !saving && previewLayout.arrows.length > 0 && <ArrowEditor arrows={previewLayout.arrows} onMove={moveArrow}
                            onDraft={(position, arrow) => setLayoutDraft(arrow ? { index: 'arrow', position, arrow } : null)} />}
                        </ReportPreviewCanvas>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid min-h-full place-items-center p-4">
                    <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-5 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
                      <span className="grid h-11 w-11 place-items-center rounded-xl bg-emerald-50 text-[#047857] dark:bg-emerald-950 dark:text-emerald-300">
                        <MapIcon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">No preview generated yet</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          Generate a high-resolution satellite preview to arrange labels, photos, and parcel styles on the canvas.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void generatePreview()}
                        disabled={!ready || working || saving}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#047857] px-3.5 text-xs font-semibold text-emerald-50 transition-colors duration-150 hover:bg-[#065f46] motion-reduce:transition-none ${focusRing}`}
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Generate preview</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Floating Success Toast after saving PNG */}
              {savedAs && (
                <div
                  role="status"
                  aria-live="polite"
                  className="pointer-events-auto absolute bottom-3 right-3 z-40 flex max-w-sm items-center gap-2.5 rounded-xl border border-emerald-300/80 bg-emerald-950/95 px-3.5 py-2.5 text-xs font-medium text-emerald-50 shadow-xl backdrop-blur-xs dark:border-emerald-700"
                >
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-emerald-300">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {savedAs === 'clipboard' ? 'Copied PNG report to clipboard' : `Saved report as ${savedAs}`}
                  </span>
                  <button
                    type="button"
                    aria-label="Dismiss save notification"
                    onClick={() => setSavedAs('')}
                    className={`grid h-5 w-5 shrink-0 place-items-center rounded text-emerald-300 hover:bg-emerald-900 hover:text-emerald-100 ${focusRing}`}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>

        <footer className="relative z-30 flex shrink-0 flex-col gap-2 border-t border-slate-200/90 bg-slate-50/95 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:pl-[max(1.25rem,env(safe-area-inset-left))] sm:pr-[max(1.25rem,env(safe-area-inset-right))] sm:pt-3 sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                error
                  ? 'bg-rose-600'
                  : selectedParcels.length === 0 || isPreviewDirty
                  ? 'bg-amber-500'
                  : canSave
                  ? 'bg-[#047857] dark:bg-emerald-400'
                  : 'bg-slate-400'
              }`}
              aria-hidden="true"
            />
            {error ? (
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <p role="alert" className="min-w-0 break-words font-medium text-rose-700 dark:text-rose-300">
                  {error}
                </p>
                <button
                  type="button"
                  onClick={() => void generatePreview()}
                  disabled={!ready || working || saving || selectedParcels.length === 0}
                  className={`inline-flex min-h-11 lg:min-h-7 items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-3 lg:px-2 py-0.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-40 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 ${focusRing}`}
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              </div>
            ) : (
              <p role="status" className="min-w-0 break-words text-slate-600 dark:text-slate-300">
                {saveStatus}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-stretch gap-2 sm:gap-2.5">
            <span className="flex min-w-0 flex-1 sm:flex-none" title={regenerateDisabledReason || 'Regenerate map preview'}>
              <button
                type="button"
                onClick={() => void generatePreview()}
                disabled={!ready || working || saving || selectedParcels.length === 0}
                className={`${button}${secondaryButton} min-h-11 lg:min-h-10 w-full duration-150 motion-reduce:transition-none`}
              >
                <GenerateIcon className={`h-4 w-4 shrink-0 ${working ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
                <span>{generateLabel}</span>
              </button>
            </span>

            <span className="flex min-w-0 flex-1 sm:flex-none" title={saveDisabledReason || downloadLabel}>
              <button
                type="button"
                disabled={!canSave}
                onClick={() => void saveReport()}
                className={`${button} min-h-11 lg:min-h-10 w-full duration-150 motion-reduce:transition-none ${
                  canSave
                    ? 'bg-[#047857] text-emerald-50 hover:bg-[#065f46]'
                    : 'bg-slate-200/80 text-slate-400 disabled:opacity-100 dark:bg-slate-800 dark:text-slate-500'
                }`}
              >
                {saving ? (
                  <LoaderCircle className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{downloadLabel}</span>
              </button>
            </span>
          </div>
        </footer>

        {showCloseConfirm && (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="report-close-confirm-title"
            aria-describedby="report-close-confirm-desc"
            className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4 backdrop-blur-2xs"
          >
            <div className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
              <div className="space-y-1">
                <h3 id="report-close-confirm-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Close report editor?
                </h3>
                <p id="report-close-confirm-desc" className="text-xs text-slate-600 dark:text-slate-400">
                  You have unsaved layout changes that haven&rsquo;t been exported to PNG yet. Your draft is saved on this device.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setShowCloseConfirm(false)}
                  className={`inline-flex h-9 items-center rounded-lg border border-slate-300 bg-slate-100/80 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-200/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 ${focusRing}`}
                >
                  Keep editing
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    setShowCloseConfirm(false);
                    onClose(event);
                  }}
                  className={`inline-flex h-9 items-center rounded-lg bg-rose-600 px-3 text-xs font-semibold text-rose-50 hover:bg-rose-700 ${focusRing}`}
                >
                  Close anyway
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      {selectedPlotColor && <ColorPicker label={selectedPlotColor.label} color={selectedPlotColor.color}
        onCancel={() => setSelectedPlotColor(null)} onSave={(value) => {
          if (selectedPlotColor.scope === 'appearance') {
            update({ plotAppearance: { ...plotAppearance, [selectedPlotColor.field]: value } });
          } else if (selectedPlotColor.plotId) {
            const targetId = selectedPlotColor.plotId;
            update((current) => ({
              plotStyles: {
                ...current.plotStyles,
                [targetId]: { ...current.plotStyles[targetId], [selectedPlotColor.field]: value },
              },
            }));
          } else {
            updatePlotStyle({ [selectedPlotColor.field]: value });
          }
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

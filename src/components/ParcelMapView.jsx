import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import MapActionBar, { CountChip } from './MapActionBar.jsx';
import {
  ArrowRight,
  Calendar,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsUpDown,
  Compass,
  Copy,
  Crosshair,
  Download,
  Eraser,
  ExternalLink,
  Eye,
  EyeOff,
  FileDown,
  Folder,
  FolderOpen,
  GripVertical,
  Images,
  Layers,
  MapPin,
  Maximize2,
  Merge,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  calculatePolygonAreaHa,
  sumParcelAreaHa,
  computeCentroidLatLng,
  pointInRing,
  PLANTER_ASSOCIATIONS,
  getHarvestPlanSummary,
  getHarvestDay,
} from '../utils/caneCalculations';
import { STATUS_LEGEND_ITEMS, getStatusColors, summarizeMapLegend } from '../utils/statusColors.js';
import { getAllKnownLotIds, getSavedHolesMap } from '../services/lotService';
import { getLotStorageScope, getLotStorageItem, setLotStorageItem, removeLotStorageItem } from '../services/lotStorage.js';
import { createMapImportBudget, validateGeoJsonFeatures, validateMapCoordinate, validateMapImportFile } from '../utils/mapImportLimits.js';
import { downloadKml } from '../utils/kmlExporter.js';
import ParcelMapReportDialog from './ParcelMapReportDialog.jsx';
import HarvestOngoingCard from './HarvestOngoingCard.jsx';
import LotHeaderBadges from './LotHeaderBadges.jsx';
import TodaysMappingPanel from './TodaysMappingPanel.jsx';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';
import { IconButton, ButtonGroup, Tooltip } from './IconButton.jsx';
import { getTodaysMapping, isValidHarvestDay } from '../utils/todaysMapping.js';
import {
  DESKTOP_MEDIA_QUERY,
  matchesMediaQuery,
  useIsDesktopViewport,
  useIsPhoneViewport,
} from '../utils/viewport.js';
import { initMapPerfObserver, markMapGestureEnd, recordLabelBuild, recordPolygonBuild } from '../utils/mapPerf.js';
import {
  LABEL_REFRESH_DEBOUNCE_MS,
  buildLotLabelModels,
  buildKmlLabelModel,
  createLabelReconciler,
} from '../utils/mapLabels.js';
import { lowZoomSmoothFactor, reconcileLotPolygons } from '../utils/mapPolygons.js';

if (typeof window !== 'undefined' && L && L.Map && !L.Map.__canereadyHooked) {
  L.Map.__canereadyHooked = true;
  L.Map.addInitHook(function () {
    window.__canereadyMap = this;
  });
}

// Diagonal stripe hatch overlay on Leaflet Canvas for Partially Harvested lots
if (typeof L !== 'undefined' && L.Canvas) {
  if (!L.Canvas.prototype._origFillStrokeCane) {
    L.Canvas.prototype._origFillStrokeCane = L.Canvas.prototype._fillStroke;
  }
  L.Canvas.prototype._fillStroke = function (ctx, layer) {
    L.Canvas.prototype._origFillStrokeCane.call(this, ctx, layer);
    if (!layer || !layer._pxBounds) return;
    const b = layer._pxBounds;
    const w = b.max.x - b.min.x;
    const h = b.max.y - b.min.y;
    if (w < 4 || h < 4) return;

    // Case A: Exact drawn cut sub-polygon inside a lot
    if (layer.options && layer.options.isCutSubPolygon) {
      ctx.save();
      ctx.clip('evenodd');
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.92)';
      ctx.lineWidth = 2.5;
      const step = 9;
      const minX = Math.floor(b.min.x) - h;
      const maxX = Math.ceil(b.max.x) + h;
      ctx.beginPath();
      for (let x = minX; x <= maxX; x += step) {
        ctx.moveTo(x, b.min.y);
        ctx.lineTo(x + h, b.max.y);
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Case B: Percentage-only partial harvest (no sub-polygon drawn yet)
    // Clips the harvested shading to ONLY pct% of the polygon instead of 100%
    const pct = Number(layer.options && layer.options.stripedProgress) || 0;
    if (pct > 0 && pct < 100) {
      const ratio = Math.max(0.05, Math.min(0.98, pct / 100));
      const cutY = b.min.y + h * ratio;

      ctx.save();
      ctx.clip('evenodd');

      // Restrict drawing to the harvested pct% portion of the polygon
      ctx.beginPath();
      ctx.rect(b.min.x - 4, b.min.y - 4, w + 8, h * ratio + 4);
      ctx.clip();

      ctx.fillStyle = 'rgba(245, 158, 11, 0.34)';
      ctx.fillRect(b.min.x - 4, b.min.y - 4, w + 8, h * ratio + 4);

      ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
      ctx.lineWidth = 2.2;
      const step = 9;
      const minX = Math.floor(b.min.x) - h;
      const maxX = Math.ceil(b.max.x) + h;
      ctx.beginPath();
      for (let x = minX; x <= maxX; x += step) {
        ctx.moveTo(x, b.min.y);
        ctx.lineTo(x + h, b.max.y);
      }
      ctx.stroke();
      ctx.restore();

      // Draw a crisp amber progress line across the polygon at the exact cut boundary
      ctx.save();
      ctx.clip('evenodd');
      ctx.beginPath();
      ctx.moveTo(b.min.x - 2, cutY);
      ctx.lineTo(b.max.x + 2, cutY);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }
  };
}

const KML_STORAGE_KEY = 'caneready_kml_overlays_v1';
const PANEL_WIDTH_KEY = 'caneready_map_panel_width_v1';
const KML_DEFAULTS_KEY = 'caneready_kml_quick_defaults_v1';

// ---- Performance tuning knobs -------------------------------------------------
const KML_PERSIST_MAX_CHARS = 3000000;
const KML_DRAW_CHUNK = 300;
const LABEL_MIN_ZOOM_LOTS = 14;
const LABEL_MIN_ZOOM_KML = 16;
const LABEL_DETAIL_MIN_ZOOM = 16;
const MAX_VISIBLE_LABELS = 110;
const LABEL_BOX_W = 122;
const LABEL_BOX_H = 34;
const stopMapOverlayEvent = (event) => event.stopPropagation();
const MOBILE_MAP_OVERLAY_EVENTS = {
  onPointerDown: stopMapOverlayEvent,
  onMouseDown: stopMapOverlayEvent,
  onTouchStart: stopMapOverlayEvent,
  onTouchMove: stopMapOverlayEvent,
  onClick: stopMapOverlayEvent,
  onDoubleClick: stopMapOverlayEvent,
  onWheel: stopMapOverlayEvent,
};
const MAX_MIDPOINT_HANDLES = 150;
const KML_FOLDER_AUTO_COLLAPSE = 40;
const KML_PAGE_SIZE = 150;
const NORTH_SNAP_DEGREES = 3;

function snapBearingToNorth(bearing) {
  const heading = ((bearing % 360) + 360) % 360;
  return Math.min(heading, 360 - heading) <= NORTH_SNAP_DEGREES ? 0 : heading;
}

const ENABLE_LOW_RES_BACKDROP = true;

const BASEMAPS = {
  googleHybrid: {
    name: 'Google Earth',
    tone: 'dark',
    url: 'https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    attribution: 'Imagery &copy; Google Earth',
    maxNativeZoom: 20,
    maxZoom: 22,
  },
  esriWorld: {
    name: 'Esri World Imagery',
    tone: 'dark',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    overlayUrl:
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxNativeZoom: 19,
    maxZoom: 22,
  },
  googleSat: {
    name: 'Clean Sat',
    tone: 'dark',
    url: 'https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
    subdomains: ['mt0', 'mt1', 'mt2', 'mt3'],
    attribution: 'Imagery &copy; Google Satellite',
    maxNativeZoom: 20,
    maxZoom: 22,
  },
};

const ZOOM_MARKER_THRESHOLD = 13;
const ZOOM_DETAIL_THRESHOLD = 17;

function resolveMapHaloColor(basemapKey) {
  const isLightBasemap = BASEMAPS[basemapKey]?.tone === 'light';
  const token = isLightBasemap ? '--cr-map-halo-on-light' : '--cr-map-halo-on-dark';
  if (typeof window !== 'undefined' && document.documentElement) {
    const val = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    if (val) return val;
  }
  return isLightBasemap ? 'rgba(15, 23, 42, 0.72)' : 'rgba(248, 250, 252, 0.88)';
}

const POPUP_BTN_BASE =
  'inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-40';
const POPUP_BTN_PRIMARY = POPUP_BTN_BASE + ' bg-emerald-700 text-white shadow-sm hover:bg-emerald-800';
const POPUP_BTN_OUTLINE =
  POPUP_BTN_BASE +
  ' border border-emerald-600 text-emerald-800 hover:bg-emerald-50 disabled:hover:bg-transparent dark:text-emerald-300 dark:hover:bg-emerald-950/40';
const POPUP_ICON_BTN =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors cursor-pointer hover:bg-slate-100 hover:text-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white';

const POPUP_BTN_NEUTRAL =
  POPUP_BTN_BASE +
  ' border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700';

function describeSelectionMix(summary) {
  const lots = summary?.selectedLots?.length || 0;
  const kmls = summary?.selectedKmls?.length || 0;
  const parts = [];
  if (lots > 0) parts.push(`${lots} registered ${lots === 1 ? 'lot' : 'lots'}`);
  if (kmls > 0) parts.push(`${kmls} KML ${kmls === 1 ? 'plot' : 'plots'}`);
  return parts.join(' · ');
}

function PopupCoordinates({ latitude, longitude }) {
  const [copied, setCopied] = useState(false);
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(`${lat.toFixed(6)}, ${lng.toFixed(6)}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable (insecure context or permission denied) */
    }
  };

  return (
    <div className="flex items-center justify-between gap-2">
      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs">
        <Compass className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden="true" />
        <span className="truncate font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
          {lat.toFixed(5)}° N, {lng.toFixed(5)}° E
        </span>
      </span>
      <button
        type="button"
        onClick={handleCopy}
        aria-label="Copy coordinates"
        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold text-slate-600 transition-colors cursor-pointer hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-slate-300 dark:hover:bg-slate-800"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </button>
    </div>
  );
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(value, max = 24) {
  const text = String(value ?? '');
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function normalizePlanterKey(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/\(\d+\)$/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function formatPlanterTitleCase(rawName) {
  const cleaned = String(rawName ?? '')
    .replace(/\(\d+\)$/g, '')
    .trim();
  if (!cleaned) return 'Unnamed Planter';
  return cleaned
    .split(/\s+/)
    .map((w) =>
      w.length <= 2 && w === w.toUpperCase()
        ? w
        : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
    )
    .join(' ');
}

function generateUniqueLotId(planterName, existingIdsSet) {
  const words = String(planterName || 'P')
    .trim()
    .replace(/[^a-zA-Z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const initials =
    words.length >= 2
      ? (words[0][0] + words[words.length - 1][0]).toUpperCase()
      : (words[0]?.[0] || 'L').toUpperCase();
  const prefix = `LOT-${initials}`;

  let maxNum = 99;
  for (const id of existingIdsSet) {
    const upper = String(id).toUpperCase();
    if (upper.startsWith(prefix)) {
      const rest = upper.slice(prefix.length);
      if (/^\d+$/.test(rest)) {
        const n = parseInt(rest, 10);
        if (n > maxNum) maxNum = n;
      }
    }
  }

  let num = maxNum + 1;
  while (existingIdsSet.has(`${prefix}${num}`)) {
    num++;
  }
  const newId = `${prefix}${num}`;
  existingIdsSet.add(newId);
  return newId;
}

// 2D rotation-only drag patch
function patchDraggableForRotation(draggable, bearingRef) {
  if (!draggable || draggable._rotationPatched) return;
  draggable._rotationPatched = true;
  const origUpdate = draggable._updatePosition.bind(draggable);
  draggable._updatePosition = function () {
    const deg = bearingRef.current || 0;
    if (deg !== 0 && this._startPos && this._newPos && !this._newPos._rotAdjusted) {
      const rawOffset = this._newPos.subtract(this._startPos);
      const rad = (-deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rx = rawOffset.x * cos - rawOffset.y * sin;
      const ry = rawOffset.x * sin + rawOffset.y * cos;
      const nextPt = this._startPos.add(new L.Point(rx, ry));
      nextPt._rotAdjusted = true;
      this._newPos = nextPt;
    }
    return origUpdate();
  };
}

const PolygonNodeIcon = React.memo(function PolygonNodeIcon({
  color = '#10b981',
  className = 'w-4 h-4 shrink-0',
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M6 6L18 5L19 17L5 18L6 6Z"
        stroke={color}
        strokeWidth="2"
        fill={color}
        fillOpacity="0.18"
      />
      <circle cx="6" cy="6" r="2.5" fill="#ffffff" stroke={color} strokeWidth="1.8" />
      <circle cx="18" cy="5" r="2.5" fill="#ffffff" stroke={color} strokeWidth="1.8" />
      <circle cx="19" cy="17" r="2.5" fill="#ffffff" stroke={color} strokeWidth="1.8" />
      <circle cx="5" cy="18" r="2.5" fill="#ffffff" stroke={color} strokeWidth="1.8" />
    </svg>
  );
});

function isPolygonRing(ring) {
  return Array.isArray(ring) && ring.length >= 3;
}

function getStoredLotBoundary(lot) {
  return [lot.coordinates, lot.polygon].find(isPolygonRing);
}

function getLotCoordinates(lot, index) {
  const boundary = getStoredLotBoundary(lot);
  if (boundary) return boundary;
  const lat = Number(lot.latitude) || 10.8185;
  const lng = Number(lot.longitude) || 123.0145;
  const areaHa = Math.max(0.5, Number(lot.areaHa) || 6);
  const halfSideDeg = Math.sqrt(areaHa * 10000) / 2 / 111320;
  const skew = ((index % 5) - 2) * 0.00018;
  return [
    [Number((lat + halfSideDeg + skew).toFixed(6)), Number((lng - halfSideDeg).toFixed(6))],
    [Number((lat + halfSideDeg).toFixed(6)), Number((lng + halfSideDeg + skew).toFixed(6))],
    [Number((lat - halfSideDeg - skew).toFixed(6)), Number((lng + halfSideDeg).toFixed(6))],
    [Number((lat - halfSideDeg).toFixed(6)), Number((lng - halfSideDeg - skew).toFixed(6))],
  ];
}

function isMultiRingLot(lot) {
  return Boolean(lot) && Array.isArray(lot.multiCoordinates) && lot.multiCoordinates.length > 1;
}

function getLotRings(lot, index) {
  if (isMultiRingLot(lot)) {
    const rings = lot.multiCoordinates.filter(isPolygonRing);
    if (rings.length > 1) return rings;
  }
  return [getLotCoordinates(lot, index)];
}

function ringsToLatLngs(rings) {
  return rings.length > 1 ? rings.map((r) => [r]) : rings[0];
}

function ringHasPoint(ring, lat, lng) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = Number(ring[i][0]);
    const xi = Number(ring[i][1]);
    const yj = Number(ring[j][0]);
    const xj = Number(ring[j][1]);
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

// Same as ringsToLatLngs, but punches saved holes out of the polygon (Leaflet: [outer, hole, ...]).
function ringsToLatLngsWithHoles(rings, holes) {
  const validHoles = Array.isArray(holes)
    ? holes.filter((h) => Array.isArray(h) && h.length >= 3)
    : [];
  if (validHoles.length === 0) return ringsToLatLngs(rings);

  if (rings.length > 1) {
    return rings.map((ring) => [
      ring,
      ...validHoles.filter((hole) => hole.some(([lat, lng]) => ringHasPoint(ring, Number(lat), Number(lng)))),
    ]);
  }
  return [
    rings[0],
    ...validHoles.filter((hole) => hole.some(([lat, lng]) => ringHasPoint(rings[0], Number(lat), Number(lng)))),
  ];
}

function getPolygonsWithHoles(rings, holes) {
  const geometry = ringsToLatLngsWithHoles(rings, holes);
  if (rings.length > 1) return geometry;
  return [Array.isArray(geometry[0]?.[0]) ? geometry : [geometry]];
}

function getRingsBounds(rings) {
  return L.latLngBounds(rings.flat());
}

function getFeaturesBounds(features) {
  let south = 90;
  let north = -90;
  let west = 180;
  let east = -180;
  for (const feat of features) {
    const coords = feat.coordinates;
    if (!Array.isArray(coords)) continue;
    for (let i = 0; i < coords.length; i++) {
      const lat = coords[i][0];
      const lng = coords[i][1];
      if (lat < south) south = lat;
      if (lat > north) north = lat;
      if (lng < west) west = lng;
      if (lng > east) east = lng;
    }
  }
  if (south > north || west > east) return null;
  return L.latLngBounds([
    [south, west],
    [north, east],
  ]);
}

function ringCentroid(ring) {
  const n = ring.length;
  const [oy, ox] = ring[0];
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const x1 = ring[i][1] - ox;
    const y1 = ring[i][0] - oy;
    const x2 = ring[(i + 1) % n][1] - ox;
    const y2 = ring[(i + 1) % n][0] - oy;
    const f = x1 * y2 - x2 * y1;
    a += f;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-14) {
    let sy = 0;
    let sx = 0;
    for (let i = 0; i < n; i++) {
      sy += ring[i][0];
      sx += ring[i][1];
    }
    return [sy / n, sx / n];
  }
  return [oy + cy / (3 * a), ox + cx / (3 * a)];
}

function getLotStyle(lot, sel) {
  const statusMap = getStatusColors(lot).map;
  const isMergeSel = Boolean(sel.isMergeMode && sel.mergeSet.has(lot.id));
  const isMultiSel = Boolean(sel.multiLotSet && sel.multiLotSet.has(lot.id));
  const isPopupSel = Boolean(sel.mapMode === 'view' && sel.popupId === lot.id);
  const isTreeHovered = Boolean(sel.treeHoveredSet && sel.treeHoveredSet.has(lot.id));
  const isPulsed = Boolean(sel.pulsedSet && sel.pulsedSet.has(lot.id));
  const isHighZoom = Boolean(sel.isHighZoom);
  const selected = isMergeSel || isMultiSel || isPopupSel;
  const highlighted = selected || isTreeHovered || isPulsed;
  return {
    selected,
    highlighted,
    style: {
      color: isMergeSel
        ? '#7c3aed'
        : isMultiSel
        ? '#f43f5e'
        : isPulsed || isTreeHovered || selected
        ? '#ffffff'
        : statusMap.stroke,
      weight: highlighted ? 2.5 : isHighZoom ? 1.25 : 1.5,
      fillColor: isMergeSel
        ? '#8b5cf6'
        : isMultiSel
        ? '#fb7185'
        : statusMap.fill,
      fillOpacity:
        sel.mapMode !== 'view'
          ? 0.25
          : isMultiSel
          ? 0.56
          : isPulsed
          ? 0.64
          : isTreeHovered
          ? 0.52
          : selected
          ? 0.55
          : 0.35,
      smoothFactor: 1.2,
      stripedProgress: (Array.isArray(lot.harvestEntries) && lot.harvestEntries.some((e) => Array.isArray(e.coordinates) && e.coordinates.length >= 3)) ? 0 : (Number(lot.harvestProgress) > 0 && Number(lot.harvestProgress) < 100 ? Number(lot.harvestProgress) : 0),
    },
  };
}

function getHaloStyle(haloColor, highlighted, isHighZoom) {
  return {
    color: haloColor,
    weight: highlighted ? (isHighZoom ? 4.0 : 4.5) : isHighZoom ? 2.5 : 3.5,
    opacity: highlighted ? 0.72 : 0.6,
    fill: false,
    fillOpacity: 0,
  };
}

function haloStyleKey(style) {
  return `${style.color}|${style.weight}|${style.opacity}`;
}

function getCentroidMarkerStyle(lotStyle, highlighted) {
  return {
    radius: highlighted ? 7.5 : 5.5,
    fillColor: lotStyle.fillColor,
    color: '#ffffff',
    weight: highlighted ? 2.5 : 1.75,
    opacity: 0.96,
    fillOpacity: highlighted ? 1 : 0.92,
  };
}

function centroidMarkerStyleKey(style) {
  return `${style.radius}|${style.fillColor}|${style.color}|${style.weight}|${style.fillOpacity}`;
}

/**
 * Compute and cache a lot's centroid in Leaflet [lat, lng] coordinates without mutating lot data.
 * GeoJSON uses [lng, lat]; getLotRings returns Leaflet [lat, lng] rings converted at load time.
 */
function getCachedLotCentroid(lot, rings, geomKey, cacheMap) {
  const cacheKey = `${lot.id}|${geomKey}`;
  const cached = cacheMap.get(cacheKey);
  if (cached) return cached;

  let latLng = null;
  if (Array.isArray(rings) && rings.length > 0 && Array.isArray(rings[0]) && rings[0].length >= 3) {
    const c = computeCentroidLatLng({ coordinates: rings[0] });
    if (c && Number.isFinite(c.latitude) && Number.isFinite(c.longitude)) {
      latLng = [c.latitude, c.longitude];
    }
  }
  if (!latLng && Number.isFinite(Number(lot.latitude)) && Number.isFinite(Number(lot.longitude))) {
    latLng = [Number(lot.latitude), Number(lot.longitude)];
  }
  if (latLng) cacheMap.set(cacheKey, latLng);
  return latLng;
}

function styleKey(style) {
  return style.color + '|' + style.weight + '|' + style.fillColor + '|' + style.fillOpacity + '|' + (style.stripedProgress || 0);
}

function getKmlStyle(isActive, isMultiSel = false) {
  if (isMultiSel) {
    return {
      color: '#fda4af',
      weight: 3,
      fillColor: '#f43f5e',
      fillOpacity: 0.58,
      smoothFactor: 1.5,
    };
  }
  return {
    color: isActive ? '#ffffff' : '#38bdf8',
    weight: isActive ? 3.2 : 1.8,
    fillColor: '#0284c7',
    fillOpacity: isActive ? 0.62 : 0.35,
    smoothFactor: 1.5,
  };
}

// Restored dark pill background container (rendered in unrotated screen space so it never blurs or spins)
// HPCO map label: planter name, hacienda and hectarage only
function lotLabelHtml(lot) {
  const hda = String(lot.hacienda || '').trim();
  const hasHda = hda !== '' && !/^(not provided|n\/a|—|-)$/i.test(hda);
  const ha = Number(lot.areaHa);
  const haText = Number.isFinite(ha) ? ha.toFixed(2) + ' ha' : '';
  const sub = [hasHda ? truncate(hda, 22) : '', haText].filter(Boolean).join(' • ');
  return (
    '<div class="cane-map-label-pill">' +
    '<div class="cane-map-label-title">' +
    escapeHtml(truncate(lot.planter, 24)) +
    '</div>' +
    (sub ? '<div class="cane-map-label-sub">' + escapeHtml(sub) + '</div>' : '') +
    '</div>'
  );
}

function kmlLabelHtml(feat) {
  return (
    '<div class="cane-map-label-pill cane-map-label-pill-kml">' +
    '<div class="cane-map-label-title" style="color:#e0f2fe;">' +
    escapeHtml(truncate(feat.name, 24)) +
    '</div>' +
    '<div class="cane-map-label-sub">' +
    escapeHtml(feat.areaHa) +
    ' ha</div></div>'
  );
}

function parseCoordinateInput(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return null;
  const text = rawInput.trim();

  const urlMatch = text.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (urlMatch) {
    return {
      lat: Number(parseFloat(urlMatch[1]).toFixed(6)),
      lng: Number(parseFloat(urlMatch[2]).toFixed(6)),
    };
  }

  const dmsRegex =
    /(\d+)[°\s]+(\d+)['’\s]+(\d+(?:\.\d+)?)["”\s]*([NSns])[\s,;/]+(\d+)[°\s]+(\d+)['’\s]+(\d+(?:\.\d+)?)["”\s]*([EWew])/;
  const dmsMatch = text.match(dmsRegex);
  if (dmsMatch) {
    let lat =
      Number(dmsMatch[1]) +
      Number(dmsMatch[2]) / 60 +
      Number(dmsMatch[3]) / 3600;
    if (dmsMatch[4].toUpperCase() === 'S') lat = -lat;

    let lng =
      Number(dmsMatch[5]) +
      Number(dmsMatch[6]) / 60 +
      Number(dmsMatch[7]) / 3600;
    if (dmsMatch[8].toUpperCase() === 'W') lng = -lng;

    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  }

  const numMatches = text.match(/-?\d+(?:\.\d+)?/g);
  if (numMatches && numMatches.length >= 2) {
    const first = parseFloat(numMatches[0]);
    const second = parseFloat(numMatches[1]);

    if (Number.isFinite(first) && Number.isFinite(second)) {
      if (Math.abs(first) > 90 && Math.abs(second) <= 90) {
        return { lat: Number(second.toFixed(6)), lng: Number(first.toFixed(6)) };
      }
      if (Math.abs(first) <= 90 && Math.abs(second) <= 180) {
        return { lat: Number(first.toFixed(6)), lng: Number(second.toFixed(6)) };
      }
    }
  }

  return null;
}

function parseKmlDocument(xmlText, fileName = 'Imported KML') {
  if (/<!DOCTYPE/i.test(xmlText)) throw new Error('KML document type declarations are unsupported.');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
  const parserError = xmlDoc.querySelector('parsererror');
  if (parserError) {
    throw new Error('Invalid KML XML structure.');
  }

  const features = [];
  const budget = createMapImportBudget();
  let counter = 1;
  const batchStamp = Date.now();

  function parseCoordsText(coordStr) {
    if (!coordStr) return [];
    const tuples = coordStr
      .trim()
      .split(/\s+/);
    budget.addVertices(tuples.length);

    const coords = [];
    for (const tuple of tuples) {
      const [lngText, latText] = tuple.split(',');
      const lng = lngText ? Number(lngText) : NaN;
      const lat = latText ? Number(latText) : NaN;
      validateMapCoordinate(lng, lat);
      coords.push([Number(lat.toFixed(6)), Number(lng.toFixed(6))]);
    }
    if (
      coords.length > 3 &&
      coords[0][0] === coords[coords.length - 1][0] &&
      coords[0][1] === coords[coords.length - 1][1]
    ) {
      coords.pop();
    }
    return coords;
  }

  function getDirectChildText(parent, tagName) {
    for (const child of Array.from(parent.children || [])) {
      if (child.localName === tagName) {
        return child.textContent.trim();
      }
    }
    return '';
  }

  function traverseNode(node, folderPath = [], depth = 0) {
    if (!node || !node.children) return;
    if (depth > 32) throw new Error('This KML contains too many nested folders.');

    for (const child of Array.from(node.children)) {
      const tag = child.localName;

      if (tag === 'Document' || tag === 'kml') {
        const docName = getDirectChildText(child, 'name');
        const nextPath = docName ? [...folderPath, docName] : folderPath;
        traverseNode(child, nextPath, depth + 1);
      } else if (tag === 'Folder') {
        const folderName = getDirectChildText(child, 'name') || 'Unnamed Folder';
        traverseNode(child, [...folderPath, folderName], depth + 1);
      } else if (tag === 'Placemark') {
        const name =
          getDirectChildText(child, 'name') || `KML Parcel ${counter}`;
        const description = getDirectChildText(child, 'description') || '';
        const folderLabel =
          folderPath.length > 0
            ? folderPath.join(' / ')
            : fileName.replace(/\.kml$/i, '');

        const polygons = child.getElementsByTagNameNS('*', 'Polygon');
        if (polygons.length > 0) {
          budget.addFeatures(polygons.length);
          for (let i = 0; i < polygons.length; i++) {
            const polyNode = polygons[i];
            const coordNodes = polyNode.getElementsByTagNameNS('*', 'coordinates');
            if (coordNodes.length !== 1) throw new Error('Each KML polygon must have one outer ring. Interior rings are unsupported.');
            if (coordNodes.length > 0) {
              const ringCoords = parseCoordsText(coordNodes[0].textContent);
              if (ringCoords.length >= 3) {
                const areaHa = calculatePolygonAreaHa(ringCoords);
                const centroid = computeCentroidLatLng({ coordinates: ringCoords });
                features.push({
                  id: `KML-${batchStamp}-${counter++}`,
                  name: polygons.length > 1 ? `${name} (${i + 1})` : name,
                  folder: folderLabel,
                  description,
                  type: 'polygon',
                  coordinates: ringCoords,
                  areaHa,
                  latitude: centroid.latitude,
                  longitude: centroid.longitude,
                });
              }
            }
          }
          continue;
        }

        const points = child.getElementsByTagNameNS('*', 'Point');
        if (points.length > 0) {
          budget.addFeatures(points.length);
          const coordNodes = points[0].getElementsByTagNameNS('*', 'coordinates');
          if (coordNodes.length > 0) {
            const ptCoords = parseCoordsText(coordNodes[0].textContent);
            if (ptCoords.length >= 1) {
              const [lat, lng] = ptCoords[0];
              features.push({
                id: `KML-PT-${batchStamp}-${counter++}`,
                name,
                folder: folderLabel,
                description,
                type: 'point',
                coordinates: [
                  [Number((lat + 0.0008).toFixed(6)), Number((lng - 0.0008).toFixed(6))],
                  [Number((lat + 0.0008).toFixed(6)), Number((lng + 0.0008).toFixed(6))],
                  [Number((lat - 0.0008).toFixed(6)), Number((lng + 0.0008).toFixed(6))],
                  [Number((lat - 0.0008).toFixed(6)), Number((lng - 0.0008).toFixed(6))],
                ],
                areaHa: 3.1,
                latitude: lat,
                longitude: lng,
              });
            }
          }
        } else {
          throw new Error('Only KML Polygon and Point placemarks are supported.');
        }
      }
    }
  }

  traverseNode(xmlDoc, []);
  return features;
}

function parseGeoJsonDocument(jsonText, fileName = 'Imported GeoJSON') {
  const geo = JSON.parse(jsonText);
  const features = [];
  let counter = 1;
  const batchStamp = Date.now();
  const rawFeatures = validateGeoJsonFeatures(geo);

  const folderName = fileName.replace(/\.(geo)?json$/i, '');

  for (const f of rawFeatures) {
    const props = f.properties || {};
    const name =
      props.Name ||
      props.name ||
      props.planter ||
      props.hacienda ||
      props.LOT_ID ||
      props.id ||
      `Parcel ${counter}`;
    const folder = props.folder || props.Folder || props.sector || folderName;
    const geom = f.geometry;
    if (!geom) continue;

    const addRing = (lngLatRing) => {
      const coords = lngLatRing
        .map((pt) => [Number(pt[1].toFixed(6)), Number(pt[0].toFixed(6))])
        .filter((pt) => Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
      if (coords.length >= 3) {
        const areaHa = calculatePolygonAreaHa(coords);
        const centroid = computeCentroidLatLng({ coordinates: coords });
        features.push({
          id: `GEO-${batchStamp}-${counter++}`,
          name: String(name),
          folder: String(folder),
          description: '',
          type: 'polygon',
          coordinates: coords,
          areaHa,
          latitude: centroid.latitude,
          longitude: centroid.longitude,
        });
      }
    };

    if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
      addRing(geom.coordinates[0]);
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      geom.coordinates.forEach((poly) => {
        if (Array.isArray(poly?.[0])) addRing(poly[0]);
      });
    }
  }

  return features;
}

// ---------------------------------------------------------------------------------
// Imported KML tree
// ---------------------------------------------------------------------------------
const KmlTreeSection = React.memo(function KmlTreeSection({
  isPhone,
  groups,
  totalCount,
  activeId,
  multiKmlSet,
  hiddenKmlSet,
  openFolders,
  onToggleFolder,
  onFocus,
  onQuickRegisterSingleKml,
  onQuickRegisterKmlFolder,
  onToggleHideKml,
  onToggleHideKmlFolder,
  onClear,
  notPersisted,
}) {
  const [limits, setLimits] = useState({});
  const folderEntries = Object.entries(groups);
  const RowName = isPhone ? 'button' : 'div';

  if (folderEntries.length === 0) return null;

  return (
    <div className="pb-2">
      <div className="px-3 py-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
        <span>Imported KML Layers ({totalCount.toLocaleString()})</span>
        <button
          type="button"
          onClick={onClear}
          className="text-rose-600 hover:underline font-semibold cursor-pointer"
        >
          Clear KML
        </button>
      </div>

      {notPersisted && (
        <div className="px-3 pb-1 text-[10px] font-semibold text-amber-600">
          Layer is too large to remember after a refresh.
        </div>
      )}

      {folderEntries.map(([folderName, feats]) => {
        const fKey = `kml:${folderName}`;
        const stored = openFolders[fKey];
        const expanded =
          stored === undefined ? feats.length <= KML_FOLDER_AUTO_COLLAPSE : stored;
        const limit = limits[fKey] || KML_PAGE_SIZE;
        const shown = expanded ? feats.slice(0, limit) : [];
        const allFolderHidden =
          feats.length > 0 && feats.every((f) => hiddenKmlSet.has(f.id));

        return (
          <div key={fKey} className="mt-0.5">
            <div className="cane-map-tree-row w-full px-3 py-1.5 flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold text-slate-800 dark:text-slate-100 text-left group">
              <button
                type="button"
                onClick={() => onToggleFolder(fKey, expanded)}
                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
              >
                {expanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
                {expanded ? (
                  <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <Folder className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <span
                  className={
                    'truncate flex-1 ' + (allFolderHidden ? 'opacity-45 line-through' : '')
                  }
                >
                  {folderName}
                </span>
              </button>

              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                {feats.length.toLocaleString()}
              </span>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickRegisterKmlFolder(folderName, feats);
                }}
                title={`1-Click Register all ${feats.length} plot(s) in "${folderName}" (auto-merges slices by planter name)`}
                className="cane-sidebar-action opacity-60 lg:opacity-0 lg:group-hover:opacity-100 p-1 rounded text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 transition-opacity cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleHideKmlFolder(feats, !allFolderHidden);
                }}
                title={allFolderHidden ? 'Show folder on map' : 'Hide folder on map'}
                className={
                  'p-1 rounded transition-opacity cursor-pointer shrink-0 ' +
                  (allFolderHidden
                    ? 'opacity-100 text-slate-400 hover:text-white'
                    : 'cane-sidebar-action opacity-60 lg:opacity-0 lg:group-hover:opacity-100 text-slate-400 hover:text-slate-700 dark:hover:text-white')
                }
              >
                {allFolderHidden ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {expanded && (
              <div className="pl-5 pr-2 space-y-0.5 mt-0.5">
                {shown.map((feat) => {
                  const isMulti = multiKmlSet && multiKmlSet.has(feat.id);
                  const isHidden = hiddenKmlSet && hiddenKmlSet.has(feat.id);
                  const isSel = isMulti || activeId === feat.id;
                  return (
                    <div
                      key={feat.id}
                      onMouseDown={(e) => {
                        if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault();
                      }}
                      onClick={(e) => onFocus(feat, e, shown)}
                      title="Click to inspect • Ctrl/Shift+Click to multi-select • + to instant register • Eye to hide"
                      className={
                        'cane-map-tree-row group w-full px-2.5 py-2.5 lg:py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ' +
                        (isMulti
                          ? 'bg-sky-700/90 text-white font-bold ring-1 ring-sky-400/50'
                          : isSel
                          ? 'bg-sky-600 text-white font-bold'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200')
                      }
                    >
                      <RowName type={isPhone ? 'button' : undefined}
                        className={
                          'flex items-center gap-2 min-w-0 flex-1 ' +
                          (isHidden ? 'opacity-45' : '')
                        }
                      >
                        <PolygonNodeIcon
                          color={
                            isHidden
                              ? '#64748b'
                              : isSel
                              ? '#ffffff'
                              : '#0284c7'
                          }
                        />
                        <span
                          className={
                            'truncate uppercase font-semibold ' +
                            (isHidden ? 'line-through' : '')
                          }
                        >
                          {feat.name}
                        </span>
                      </RowName>

                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={
                            'text-[10px] font-mono tabular-nums ' +
                            (isHidden ? 'opacity-45 ' : '') +
                            (isSel ? 'text-sky-100' : 'text-slate-400')
                          }
                        >
                          {feat.areaHa} ha
                        </span>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickRegisterSingleKml(feat);
                          }}
                          title={`1-Click Register "${feat.name}" (${feat.areaHa} ha) as Planter Lot`}
                          className={
                            'p-0.5 rounded transition-opacity cursor-pointer ' +
                            (isSel
                              ? 'opacity-90 hover:opacity-100 text-white hover:bg-white/20'
                              : 'cane-sidebar-action opacity-60 lg:opacity-0 lg:group-hover:opacity-100 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15')
                          }
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleHideKml(feat);
                          }}
                          title={isHidden ? 'Show plotted area' : 'Hide plotted area'}
                          className={
                            'p-0.5 rounded transition-opacity cursor-pointer ' +
                            (isHidden
                              ? 'opacity-100 ' +
                                (isSel
                                  ? 'text-white hover:text-sky-200'
                                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-white')
                              : isSel
                              ? 'opacity-90 hover:opacity-100 text-white'
                              : 'cane-sidebar-action opacity-60 lg:opacity-0 lg:group-hover:opacity-100 text-slate-400 hover:text-slate-700 dark:hover:text-white')
                          }
                        >
                          {isHidden ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}

                {feats.length > limit && (
                  <button
                    type="button"
                    onClick={() =>
                      setLimits((prev) => ({ ...prev, [fKey]: limit + KML_PAGE_SIZE }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-slate-800 text-left cursor-pointer"
                  >
                    Show {Math.min(KML_PAGE_SIZE, feats.length - limit)} more (
                    {(feats.length - limit).toLocaleString()} hidden)
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});

// ---------------------------------------------------------------------------------
// Registered Planter Lots Tree
// ---------------------------------------------------------------------------------
const PlanterTreeSection = React.memo(function PlanterTreeSection({
  isPhone,
  groups,
  totalLotsCount,
  isMergeMode,
  mergeSet,
  multiLotSet,
  hiddenLotSet,
  activePopupLotId,
  openFolders,
  onToggleFolder,
  onToggleAllFolders,
  onFolderFocus,
  onLotClick,
  onLotHover,
  onFolderHover,
  onToggleHideLot,
  onToggleHideLotFolder,
  getPhotosForLot,
  isLoading = false,
  loadError = false,
  onRetry,
  hasSearchFilter = false,
}) {
  const folderEntries = Object.entries(groups);
  const isTreeLoading = isLoading && totalLotsCount === 0;
  const showTreeSkeleton = useDelayedSkeleton(isTreeLoading);
  const RowName = isPhone ? 'button' : 'div';
  const allExpanded = folderEntries.every(
    ([name]) => openFolders[`lot:${name}`] !== false
  );

  const visibleLotsFlat = useMemo(() => {
    const list = [];
    folderEntries.forEach(([folderName, groupLots]) => {
      const fKey = `lot:${folderName}`;
      const expanded = openFolders[fKey] === undefined ? true : openFolders[fKey];
      if (expanded) {
        list.push(...groupLots);
      }
    });
    return list;
  }, [folderEntries, openFolders]);

  return (
    <div className="pt-1">
      <div className="px-3 py-1.5 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span>Registered Planter Lots</span>
          {showTreeSkeleton ? (
            <Skeleton className="h-3 w-6" rounded="sm" />
          ) : isTreeLoading ? null : (
            <span>({totalLotsCount})</span>
          )}
        </span>
        {folderEntries.length > 1 && onToggleAllFolders && (
          <button
            type="button"
            onClick={() => onToggleAllFolders(!allExpanded)}
            title={allExpanded ? 'Collapse all folders' : 'Expand all folders'}
            className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-slate-400 hover:text-emerald-500 transition-colors cursor-pointer"
          >
            <ChevronsUpDown className="w-3 h-3" />
            <span>{allExpanded ? 'Collapse' : 'Expand'}</span>
          </button>
        )}
      </div>

      {showTreeSkeleton ? (
        <div role="status" aria-label="Loading planter lots" aria-busy="true" className="py-1">
          <span className="sr-only">Loading planter lots…</span>
          {[
            { folderW: '52%', rows: ['64%', '54%', '70%', '48%'] },
            { folderW: '44%', rows: ['58%', '66%', '50%'] },
          ].map((group, gIdx) => (
            <div key={gIdx} className="mt-1">
              <div className="cane-map-tree-row w-full px-3 py-1.5 flex items-center gap-2">
                <Skeleton className="size-3.5 shrink-0" rounded="sm" />
                <Skeleton className="size-4 shrink-0" rounded="sm" />
                <Skeleton className="h-3.5" style={{ width: group.folderW }} />
                <Skeleton className="ml-auto h-3 w-6 shrink-0" rounded="full" />
              </div>
              <div className="space-y-0.5">
                {group.rows.map((rowW, rIdx) => (
                  <div key={rIdx} className="cane-map-tree-row pl-8 pr-3 py-1.5 flex items-center gap-2">
                    <Skeleton rounded="full" className="size-2.5 shrink-0" />
                    <Skeleton className="h-3" style={{ width: rowW }} />
                    <Skeleton className="ml-auto h-3 w-11 shrink-0" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : isTreeLoading ? (
        <div role="status" aria-busy="true" className="min-h-[240px]">
          <span className="sr-only">Loading planter lots…</span>
        </div>
      ) : loadError && totalLotsCount === 0 ? (
        <div role="alert" className="px-3 py-6 text-center space-y-2">
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Couldn’t load planter lots
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Check your connection and try again.
          </p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-1 inline-flex min-h-8 items-center justify-center rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      ) : folderEntries.length === 0 ? (
        <p className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          {totalLotsCount === 0 ? 'No lots yet' : hasSearchFilter ? 'No matching lots.' : 'No lots yet'}
        </p>
      ) : null}

      {folderEntries.map(([folderName, groupLots]) => {
        const fKey = `lot:${folderName}`;
        const expanded =
          openFolders[fKey] === undefined ? true : openFolders[fKey];
        const allFolderHidden =
          groupLots.length > 0 && groupLots.every((l) => hiddenLotSet.has(l.id));

        return (
          <div key={fKey} className="mt-0.5">
            <div
              onMouseEnter={() => onFolderHover?.(groupLots)}
              onMouseLeave={() => onLotHover?.(null)}
              className="cane-map-tree-row w-full px-3 py-1.5 flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800/80 font-bold text-slate-800 dark:text-slate-100 text-left group"
            >
              <button
                type="button"
                onClick={() => {
                  onToggleFolder(fKey, expanded);
                  onFolderFocus?.(groupLots);
                }}
                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
              >
                {expanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
                {expanded ? (
                  <FolderOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-500 shrink-0" />
                ) : (
                  <Folder className="w-4 h-4 text-emerald-600 dark:text-emerald-500 shrink-0" />
                )}
                <span
                  className={
                    'truncate flex-1 ' + (allFolderHidden ? 'opacity-45 line-through' : '')
                  }
                >
                  {folderName}
                </span>
              </button>

              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                {groupLots.length}
              </span>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleHideLotFolder(groupLots, !allFolderHidden);
                }}
                title={allFolderHidden ? 'Show folder lots on map' : 'Hide folder lots on map'}
                className={
                  'p-1 rounded transition-opacity cursor-pointer shrink-0 ' +
                  (allFolderHidden
                    ? 'opacity-100 text-slate-400 hover:text-white'
                    : 'cane-sidebar-action opacity-60 lg:opacity-0 lg:group-hover:opacity-100 text-slate-400 hover:text-slate-700 dark:hover:text-white')
                }
              >
                {allFolderHidden ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {expanded && (
              <div className="pl-5 pr-2 space-y-0.5 mt-0.5 pb-1">
                {groupLots.map((lot) => {
                  const isMulti = multiLotSet && multiLotSet.has(lot.id);
                  const isHidden = hiddenLotSet && hiddenLotSet.has(lot.id);
                  const isSel = isMergeMode
                    ? mergeSet.has(lot.id)
                    : isMulti || activePopupLotId === lot.id;
                  const mapPalette = getStatusColors(lot).map;
                  const treePhotos = getPhotosForLot ? getPhotosForLot(lot) : null;

                  return (
                    <div
                      key={lot.id}
                      onMouseEnter={() => onLotHover?.(lot.id)}
                      onMouseLeave={() => onLotHover?.(null)}
                      onMouseDown={(e) => {
                        if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault();
                      }}
                      onClick={(e) => onLotClick(lot, e, visibleLotsFlat)}
                      title={`${lot.planter} — ${lot.id} • ${lot.hacienda} (${Number(lot.areaHa).toFixed(2)} ha) • Ctrl/Shift+Click to multi-select`}
                      className={
                        'cane-map-tree-row group w-full px-2.5 py-2.5 lg:py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ' +
                        (isSel
                          ? (isMergeMode
                              ? 'bg-violet-700'
                              : isMulti
                              ? 'bg-sky-700 ring-1 ring-sky-400/50'
                              : 'bg-emerald-800') + ' text-white font-bold shadow-2xs'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200')
                      }
                    >
                      <RowName type={isPhone ? 'button' : undefined}
                        className={
                          'flex items-center gap-2 min-w-0 flex-1 ' +
                          (isHidden ? 'opacity-45' : '')
                        }
                      >
                        <PolygonNodeIcon
                          color={
                            isHidden
                              ? '#64748b'
                              : isSel
                              ? '#ffffff'
                              : mapPalette.fill
                          }
                        />
                        <span
                          className={
                            'truncate uppercase font-bold tracking-tight text-xs ' +
                            (isHidden ? 'line-through' : '')
                          }
                        >
                          {lot.planter}
                        </span>
                      </RowName>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {treePhotos && treePhotos.totalPhotos > 0 && (
                          <span
                            title={`${treePhotos.totalPhotos} Drive photo${treePhotos.totalPhotos === 1 ? '' : 's'}`}
                            className={
                              'inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-bold tabular-nums ' +
                              (isSel
                                ? 'bg-white/20 text-white'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300')
                            }
                          >
                            <Images className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                            {treePhotos.totalPhotos}
                          </span>
                        )}
                        <span
                          className={
                            'text-[11px] font-mono font-semibold tabular-nums ' +
                            (isHidden ? 'opacity-45 ' : '') +
                            (isSel
                              ? 'text-white'
                              : 'text-slate-400 dark:text-slate-400')
                          }
                        >
                          {Number(lot.areaHa).toFixed(2)} ha
                        </span>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleHideLot(lot);
                          }}
                          title={isHidden ? 'Show plotted area' : 'Hide plotted area'}
                          className={
                            'p-0.5 rounded transition-opacity cursor-pointer ' +
                            (isHidden
                              ? 'opacity-100 ' +
                                (isSel
                                  ? 'text-white hover:text-emerald-200'
                                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-white')
                              : isSel
                              ? 'opacity-90 hover:opacity-100 text-white'
                              : 'cane-sidebar-action opacity-60 lg:opacity-0 lg:group-hover:opacity-100 text-slate-400 hover:text-slate-700 dark:hover:text-white')
                          }
                        >
                          {isHidden ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});

export default React.memo(function ParcelMapView({
  lots = [],
  onSelectLot,
  onPopupLotChange,
  isMergeMode = false,
  isSplittingPlot = false,
  isCuttingHole = false,
  mergeSelectedIds = [],
  onToggleMergeMode,
  onUpdateLotBoundary,
  onCreateLotFromPolygon,
  onUseSavedLot,
  onSaveDispatch,
  onQuickAddLot,
  onBatchAddLots,
  isActive = true,
  isReadOnly = false,
  canExportMapReport = false,
  mappingDay = getHarvestDay(),
  boundaryStatus = null,
  drivePhotos = null,
  onOpenDrivePhotos,
  locateLotRequest = null,
  newlyRegisteredLot = null,
  subscribeRemoteFlash,
  mapViewGetterRef = null,
  isLoadingLots = false,
  loadError = false,
  onRetryLoad,
}) {
  const [storageScope] = useState(getLotStorageScope);
  // On phones and small tablets the list panel starts closed so the map is visible
  const [isSidePanelOpen, setIsSidePanelOpen] = useState(
    () => (typeof window === 'undefined' ? true : matchesMediaQuery(DESKTOP_MEDIA_QUERY))
  );
  const [panelWidth, setPanelWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(PANEL_WIDTH_KEY));
      return saved >= 220 && saved <= 680 ? saved : 330;
    } catch {
      return 330;
    }
  });
  const [viewportW, setViewportW] = useState(() =>
    typeof window === 'undefined' ? 1280 : window.innerWidth
  );
  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  // The panel can never be wider than the screen (leave room for its handle tab)
  const shownPanelWidth = Math.min(panelWidth, Math.max(220, viewportW - 56));
  // Below 1024px (or short landscape phones) the list panel is an overlay/bottom sheet
  const isDesktop = useIsDesktopViewport();
  const isPhone = useIsPhoneViewport();
  const overlayEvents = isPhone ? MOBILE_MAP_OVERLAY_EVENTS : undefined;
  const mapToolsRef = useRef(null);
  const moreMapToolsRef = useRef(null);
  const [mapToolsOpen, setMapToolsOpen] = useState(false);
  useEffect(() => {
    if (isPhone && isActive && !isReadOnly) return;
    if (mapToolsRef.current?.open) mapToolsRef.current.close();
    setMapToolsOpen(false);
  }, [isPhone, isActive, isReadOnly]);
  // The initial open/closed state is only read once at mount. If the screen later crosses
  // the breakpoint (rotating a phone, resizing, DevTools device mode) re-apply the default.
  // ---- Phones/tablets: Google Earth-style bottom sheet instead of a side drawer ----------
  // The full sheet leaves space above it for the navigation dock.
  const SHEET_PEEK_H = isPhone ? 64 : 72;
  const SHEET_DOCK_CLEARANCE = 76;
  const [sheetSnap, setSheetSnap] = useState('peek');
  const [sheetDragH, setSheetDragH] = useState(null); // live height in px while a finger is dragging
  const [workH, setWorkH] = useState(0); // height of the map workspace inside the dvh shell
  const sheetDragRef = useRef(null);
  const sheetHandleRef = useRef(null);
  const bottomInsetRef = useRef(0); // how much of the map's bottom edge the sheet covers
  const wasDesktopRef = useRef(isDesktop);
  useEffect(() => {
    if (wasDesktopRef.current === isDesktop) return;
    wasDesktopRef.current = isDesktop;
    setIsSidePanelOpen(isDesktop);
    setSheetSnap('peek');
    setSheetDragH(null);
  }, [isDesktop]);
  const sheetFullH = workH
    ? Math.max(0, Math.min(workH - SHEET_DOCK_CLEARANCE, Math.round(workH * (isPhone ? 0.85 : 1))))
    : SHEET_PEEK_H;
  const sheetPeekH = Math.min(SHEET_PEEK_H, sheetFullH);
  const sheetHalfH = Math.min(
    sheetFullH,
    Math.max(SHEET_PEEK_H + (isPhone ? 24 : 48), Math.round(workH * (isPhone ? 0.45 : 0.5)))
  );
  const sheetSnapPx =
    sheetSnap === 'full' ? sheetFullH : sheetSnap === 'half' ? sheetHalfH : sheetPeekH;
  const sheetHeight = Math.min(sheetDragH ?? sheetSnapPx, sheetFullH);
  const showSheetBody = sheetHeight > sheetPeekH;
  const [isResizing, setIsResizing] = useState(false);
  const [panelSearch, setPanelSearch] = useState('');
  const [openFolders, setOpenFolders] = useState({});

  const [importedFeatures, setImportedFeatures] = useState(() => {
    try {
      const saved = getLotStorageItem(KML_STORAGE_KEY, storageScope);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [activeKmlFeature, setActiveKmlFeature] = useState(null);
  const [importStatus, setImportStatus] = useState(null);
  const [renderProgress, setRenderProgress] = useState(null);
  const [kmlNotPersisted, setKmlNotPersisted] = useState(false);

  const [kmlDefaults, setKmlDefaults] = useState(() => {
    try {
      const saved = JSON.parse(getLotStorageItem(KML_DEFAULTS_KEY, storageScope) || 'null');
      if (saved && typeof saved === 'object') return saved;
    } catch {}
    return {
      hacienda: 'Hda. San Juan',
      barangay: 'Brgy. Dos Hermanas',
      city: 'Talisay City',
      association: 'Private',
      plannedHarvestDate: '',
    };
  });
  const [quickPlanterName, setQuickPlanterName] = useState('');
  const [showKmlDefaultsForm, setShowKmlDefaultsForm] = useState(false);

  // Ctrl / Shift multi-selection state
  const [multiSelectedLotIds, setMultiSelectedLotIds] = useState([]);
  const [isReportSelectionMode, setIsReportSelectionMode] = useState(false);
  const reportSelectionModeRef = useRef(false);
  const [multiSelectedKmlIds, setMultiSelectedKmlIds] = useState([]);
  const [isMultiBreakdownOpen, setIsMultiBreakdownOpen] = useState(false);
  const lastClickedLotIdRef = useRef(null);
  const lastClickedKmlIdRef = useRef(null);

  // Hidden plotted areas state
  const [hiddenLotIds, setHiddenLotIds] = useState([]);
  const [hiddenKmlIds, setHiddenKmlIds] = useState([]);

  // 2D Map Rotation Only (Bearing 0-360°)
  const [isRotatingMap, setIsRotatingMap] = useState(false);
  const bearingRef = useRef(0);
  const headingBadgeRef = useRef(null);
  const headingValueRef = useRef(null);
  const compassNeedleRef = useRef(null);
  const rotAnimFrameRef = useRef(0);
  const zoomTrackRafRef = useRef(0);
  const suppressContextMenuRef = useRef(false);

  // Use the visible viewport until rotation needs coverage beyond its edges.
  const [canvasBox, setCanvasBox] = useState(null);
  const syncCanvasSizeRef = useRef(null);
  const rotationCanvasExpandedRef = useRef(false);

  const [coordQuery, setCoordQuery] = useState('');
  const [coordError, setCoordError] = useState('');
  const [searchedPin, setSearchedPin] = useState(null);
  const [isSearchPopupOpen, setIsSearchPopupOpen] = useState(false);
  const [copiedSearchPin, setCopiedSearchPin] = useState(false);
  const searchAnchorRef = useRef(null);
  const searchPopupRef = useRef(null);
  const searchChipRef = useRef(null);
  const searchCopyTimerRef = useRef(null);

  const clearSearchPin = useCallback(() => {
    setSearchedPin(null);
    setIsSearchPopupOpen(false);
    setCopiedSearchPin(false);
    setCoordError('');
    if (searchCopyTimerRef.current) {
      clearTimeout(searchCopyTimerRef.current);
      searchCopyTimerRef.current = null;
    }
  }, []);

  const handleCopySearchCoords = useCallback(async () => {
    const text = searchedPin?.coordDisplay || '';
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopiedSearchPin(true);
      if (searchCopyTimerRef.current) clearTimeout(searchCopyTimerRef.current);
      searchCopyTimerRef.current = setTimeout(() => {
        searchCopyTimerRef.current = null;
        setCopiedSearchPin(false);
      }, 1600);
    } catch {
      // Clipboard blocked in restricted contexts; ignore silently.
    }
  }, [searchedPin]);

  useEffect(() => {
    return () => {
      if (searchCopyTimerRef.current) {
        clearTimeout(searchCopyTimerRef.current);
        searchCopyTimerRef.current = null;
      }
    };
  }, []);

  const [activePopupLotId, setActivePopupLotId] = useState(null);
  const [expandedMobileLotId, setExpandedMobileLotId] = useState(null);
  const [mobileLotFocusRequest, setMobileLotFocusRequest] = useState(0);
  const mobileLotSheetRef = useRef(null);
  const mobileLotZoomRef = useRef(null);
  const mobileLotOpenerRef = useRef(null);
  const mobileLotDragStart = useRef(null);
  const toolbarActionsRef = useRef(null);
  const toolbarChipsRef = useRef(null);
  const [mapReport, setMapReport] = useState(null);
  const reportButtonRef = useRef(null);
  const reportOpenerRef = useRef(null);
  const [holesTick, setHolesTick] = useState(0);
  useEffect(() => {
    const bump = () => setHolesTick((t) => t + 1);
    window.addEventListener('caneready:lots-layer-refresh', bump);
    return () => window.removeEventListener('caneready:lots-layer-refresh', bump);
  }, []);

  // Lets the GIS toolbar close the lot popup (e.g. while drawing a hole)
  useEffect(() => {
    const closePopup = () => setActivePopupLotId(null);
    window.addEventListener('caneready:popup-close', closePopup);
    return () => window.removeEventListener('caneready:popup-close', closePopup);
  }, []);
  const [popupPos, setPopupPos] = useState({ x: 320, y: 24 });
  const [basemapKey, setBasemapKey] = useState('googleSat');

  const [mapMode, setMapMode] = useState('view');
  const [isTodayMappingOpen, setIsTodayMappingOpen] = useState(false);
  const [selectedMappingDay, setSelectedMappingDay] = useState(mappingDay);
  const prevMappingDayRef = useRef(mappingDay);
  useEffect(() => {
    const prev = prevMappingDayRef.current;
    prevMappingDayRef.current = mappingDay;
    setSelectedMappingDay((current) => (current === prev || current > mappingDay ? mappingDay : current));
  }, [mappingDay]);
  const [todaySheetSnap, setTodaySheetSnap] = useState('half');
  const [todaySheetDragH, setTodaySheetDragH] = useState(null);
  const [mappingHighlight, setMappingHighlight] = useState(null);
  const todayMappingButtonRef = useRef(null);
  const todayMappingPanelRef = useRef(null);
  const [isLayersPopoverOpen, setIsLayersPopoverOpen] = useState(false);
  const layersButtonRef = useRef(null);
  const layersPopoverRef = useRef(null);

  useEffect(() => {
    if (!isLayersPopoverOpen) return undefined;
    const handlePointerDown = (e) => {
      if (layersPopoverRef.current && !layersPopoverRef.current.contains(e.target)) {
        setIsLayersPopoverOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsLayersPopoverOpen(false);
        layersButtonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isLayersPopoverOpen]);
  const canUseReportTool = isActive && canExportMapReport && !isMergeMode && !isSplittingPlot && mapMode === 'view';
  const isPickingReportPlots = isReportSelectionMode && canUseReportTool;
  reportSelectionModeRef.current = isPickingReportPlots;
  const [editingLotId, setEditingLotId] = useState(null);
  const [cuttingLotId, setCuttingLotId] = useState(null);
  const [draftCoords, setDraftCoords] = useState([]);
  const undoDraftVertex = () => setDraftCoords((vertices) => vertices.slice(0, -1));
  const [autoUpdateArea, setAutoUpdateArea] = useState(true);

  const splitWrapperRef = useRef(null);
  const sheetSpaceRef = useRef(null);
  React.useLayoutEffect(() => {
    if (!isActive) return;
    const el = sheetSpaceRef.current;
    if (!el) return;
    const measureSheetSpace = () => setWorkH(el.clientHeight);
    measureSheetSpace();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measureSheetSpace);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isActive]);
  const mapViewportRef = useRef(null);
  const mapContainerRef = useRef(null);
  const compassBtnRef = useRef(null);
  const popupCardRef = useRef(null);
  const [isLegendOpen, setIsLegendOpen] = useState(false);
  const mapInstanceRef = useRef(null);
  const backdropTileLayerRef = useRef(null);
  const tileLayerRef = useRef(null);
  const labelOverlayRef = useRef(null);
  const haloGroupRef = useRef(null);
  const polygonsGroupRef = useRef(null);
  const centroidMarkersGroupRef = useRef(null);
  const lowZoomActiveGroupRef = useRef(null);
  const kmlGroupRef = useRef(null);
  const screenLabelsRef = useRef(null);
  const searchPinGroupRef = useRef(null);
  const editLayerGroupRef = useRef(null);
  const fileInputRef = useRef(null);

  // Persistent layer & label registries
  const lotLayersRef = useRef(new Map());
  const haloLayersRef = useRef(new Map());
  const centroidMarkersRef = useRef(new Map());
  const centroidCacheRef = useRef(new Map());
  const kmlLayersRef = useRef(new Map());
  const activeLabelsRef = useRef(new Map());
  const lotLabelCacheRef = useRef(new Map());
  const labelReconcilerRef = useRef(null);
  const hoveredLotIdRef = useRef(null);
  const treeHoveredLotIdsRef = useRef(null);
  const pulsedLotIdsRef = useRef(null);
  const pulseTimerRef = useRef(0);
  const haloColorRef = useRef(resolveMapHaloColor('googleSat'));
  const hasFittedRef = useRef(false);
  const prevSidebarFilterRef = useRef('');
  const lotsRef = useRef(lots);
  lotsRef.current = lots;
  const visibleFilteredLotsRef = useRef([]);
  const visibleFilteredKmlsRef = useRef([]);
  const restyleLotsRef = useRef(null);
  const isHighZoomRef = useRef(false);
  const syncLowZoomActivePolygonsRef = useRef(null);
  const labelItemsRef = useRef({ lots: [], kml: [] });
  const labelTimerRef = useRef(0);
  const labelZoomTargetRef = useRef(null);

  const isMergeModeRef = useRef(isMergeMode);
  const onSelectLotRef = useRef(onSelectLot);
  const activePopupLotIdRef = useRef(activePopupLotId);
  const leftInsetRef = useRef(isSidePanelOpen && isDesktop ? shownPanelWidth : 0);
  const activeKmlFeatureRef = useRef(activeKmlFeature);
  useEffect(() => {
    isMergeModeRef.current = isMergeMode;
    onSelectLotRef.current = onSelectLot;
    activePopupLotIdRef.current = activePopupLotId;
    leftInsetRef.current = isSidePanelOpen && isDesktop ? shownPanelWidth : 0;
    activeKmlFeatureRef.current = activeKmlFeature;
  }, [isMergeMode, onSelectLot, activePopupLotId, activeKmlFeature, isSidePanelOpen, isDesktop, shownPanelWidth]);

  // Tell the parent which lot's popup is open (used by the GIS toolbar).
  // Does NOT open the side drawer.
  const onPopupLotChangeRef = useRef(onPopupLotChange);
  useEffect(() => {
    onPopupLotChangeRef.current = onPopupLotChange;
  }, [onPopupLotChange]);
  useEffect(() => {
    if (onPopupLotChangeRef.current) onPopupLotChangeRef.current(activePopupLotId);
  }, [activePopupLotId]);

  // Convert inner containerPoint to outer viewport (screen) pixel coordinates (pure 2D rotation)
  const getViewportProjection = useCallback(() => {
    const container = mapContainerRef.current;
    const viewport = mapViewportRef.current;
    if (!container || !viewport) return null;

    const w = container.clientWidth || 1800;
    const h = container.clientHeight || 1800;
    const vw = viewport.clientWidth || 1200;
    const vh = viewport.clientHeight || 800;

    const rad = (bearingRef.current * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const cx = container.offsetLeft + w / 2;
    const cy = container.offsetTop + h / 2;

    return {
      vw,
      vh,
      project: (pt) => {
        const dx = pt.x - w / 2;
        const dy = pt.y - h / 2;
        return {
          x: cx + dx * cos - dy * sin,
          y: cy + dx * sin + dy * cos,
        };
      },
    };
  }, []);
  const containerPtToViewportPt = useCallback(
    (pt) => getViewportProjection()?.project(pt) ?? pt,
    [getViewportProjection]
  );

  const getLabelReconciler = useCallback(() => {
    if (!labelReconcilerRef.current) {
      labelReconcilerRef.current = createLabelReconciler({
        getMap: () => mapInstanceRef.current,
        getLabelLayer: () => screenLabelsRef.current,
        getProjection: getViewportProjection,
        activeLabelsRef,
        getZoomTarget: () => labelZoomTargetRef.current,
      });
    }
    return labelReconcilerRef.current;
  }, [getViewportProjection]);

  const syncLabelPositions = useCallback(() => {
    getLabelReconciler().syncPositions();
  }, [getLabelReconciler]);

  // Fit any set of [lat, lng] points into the ACTUAL visible screen area
  // (accounts for oversized diagonal rotation canvas, open left side panel, and map rotation angle)
  const flyToVisiblePoints = useCallback(
    (points = [], options = {}) => {
      const map = mapInstanceRef.current;
      const vp = mapViewportRef.current;
      if (!map || !vp || !Array.isArray(points) || points.length === 0) return;

      const validPts = points.filter(
        (pt) =>
          Array.isArray(pt) &&
          pt.length >= 2 &&
          Number.isFinite(Number(pt[0])) &&
          Number.isFinite(Number(pt[1]))
      );
      if (validPts.length === 0) return;

      const {
        padding = 56,
        maxZoom = 18,
        duration = 0.55,
        rightInset = 0,
      } = options;

      const vw = vp.clientWidth || 1200;
      const vh = vp.clientHeight || 800;
      const leftInset = leftInsetRef.current || 0;

      const availW = Math.max(180, vw - leftInset - rightInset - padding * 2);
      const bottomInset = bottomInsetRef.current || 0;
      const availH = Math.max(180, vh - bottomInset - padding * 2);

      const REF_Z = 18;
      const deg = bearingRef.current || 0;
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      let minRx = Infinity;
      let maxRx = -Infinity;
      let minRy = Infinity;
      let maxRy = -Infinity;

      for (let i = 0; i < validPts.length; i++) {
        const p = map.project([Number(validPts[i][0]), Number(validPts[i][1])], REF_Z);
        const rx = p.x * cos - p.y * sin;
        const ry = p.x * sin + p.y * cos;
        if (rx < minRx) minRx = rx;
        if (rx > maxRx) maxRx = rx;
        if (ry < minRy) minRy = ry;
        if (ry > maxRy) maxRy = ry;
      }

      const spanW = Math.max(1, maxRx - minRx);
      const spanH = Math.max(1, maxRy - minRy);
      const scale = Math.min(availW / spanW, availH / spanH);

      const minZ = map.getMinZoom() || 10;
      const idealZoom = REF_Z + Math.log2(scale);
      const targetZoom = Math.max(
        minZ,
        Math.min(maxZoom, Math.floor(idealZoom))
      );

      // Un-rotate the screen-aligned bounding box midpoint back to world coordinates
      const midRx = (minRx + maxRx) / 2;
      const midRy = (minRy + maxRy) / 2;
      const cxRef = midRx * cos + midRy * sin;
      const cyRef = -midRx * sin + midRy * cos;
      const polyCenterLatLng = map.unproject(L.point(cxRef, cyRef), REF_Z);

      // Center the bounds in the unobstructed part of the viewport.
      const screenDx = Math.round((rightInset - leftInset) / 2);
      // The bottom sheet hides the lower part of the map: nudge the camera so shapes sit in the visible part
      const screenDy = Math.round(bottomInset / 2);
      const mapDx = screenDx * cos + screenDy * sin;
      const mapDy = -screenDx * sin + screenDy * cos;

      const centerPtAtTarget = map.project(polyCenterLatLng, targetZoom);
      const shiftedPt = L.point(
        centerPtAtTarget.x + mapDx,
        centerPtAtTarget.y + mapDy
      );
      const targetCenterLatLng = map.unproject(shiftedPt, targetZoom);

      map.flyTo(targetCenterLatLng, targetZoom, {
        animate: true,
        duration,
      });
    },
    []
  );

  const isMapToolActive =
    mapMode === 'draw' ||
    mapMode === 'edit' ||
    isSplittingPlot ||
    isCuttingHole ||
    isMergeMode;

  useEffect(() => {
    if (isMapToolActive && isSearchPopupOpen) {
      setIsSearchPopupOpen(false);
    }
  }, [isMapToolActive, isSearchPopupOpen]);

  useEffect(() => {
    if (!isActive || !searchedPin) return undefined;
    const handleEscapePin = (event) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        document.querySelector('dialog[open], [aria-modal="true"]')
      ) {
        return;
      }
      event.preventDefault();
      clearSearchPin();
    };
    window.addEventListener('keydown', handleEscapePin);
    return () => window.removeEventListener('keydown', handleEscapePin);
  }, [isActive, searchedPin, clearSearchPin]);

  // Keep both the compact search label chip and the open pin info card clamped inside the visible
  // map bounds so they never collide with the sidebar, toolbar, legend, or viewport edges.
  const syncSearchPopupPosition = useCallback(() => {
    const vp = mapViewportRef.current;
    const popup = searchPopupRef.current;
    const chip = searchChipRef.current;
    if (!vp || (!popup && !chip)) return;

    const vpRect = vp.getBoundingClientRect();
    const pin = searchAnchorRef.current?.getElement()?.getBoundingClientRect();
    const minLeft = (leftInsetRef.current || 0) + 12;
    const maxRight = vpRect.width - 12;
    const minTop = 10;
    const maxBottom = Math.max(minTop + 40, vpRect.height - 56);

    const placeElement = (el, gapAbove, gapBelow) => {
      if (!el) return;
      let pos = null;
      if (pin) {
        // Pin iconSize is [0, 0] anchored at the exact tip coordinate, so (pin.left, pin.top)
        // stays locked to the screen pixel of the searched coordinate at every map bearing.
        const x = pin.left - vpRect.left;
        const tipY = pin.top - vpRect.top;
        const pinTopY = tipY - 34;
        const inView =
          x >= minLeft - 16 &&
          x <= vpRect.width + 16 &&
          tipY >= -16 &&
          tipY <= vpRect.height + 16;

        if (inView) {
          const halfWidth = el.offsetWidth / 2;
          const clampedMin = minLeft + halfWidth;
          const clampedMax = Math.max(clampedMin, maxRight - halfWidth);
          const left = Math.max(clampedMin, Math.min(clampedMax, x));
          const below = pinTopY - gapAbove - el.offsetHeight < minTop;
          const rawTop = below ? tipY + gapBelow : pinTopY - gapAbove;
          const top = below
            ? Math.min(rawTop, Math.max(minTop, maxBottom - el.offsetHeight))
            : Math.max(minTop + el.offsetHeight, rawTop);
          const tip = Math.max(12, Math.min(el.offsetWidth - 12, x - left + halfWidth));
          pos = { left, top, below, tip };
        }
      }

      el.style.visibility = pos ? 'visible' : 'hidden';
      if (pos) {
        el.style.left = `${pos.left}px`;
        el.style.top = `${pos.top}px`;
        el.style.setProperty('--search-tip-x', `${pos.tip}px`);
        el.dataset.below = String(pos.below);
      }
    };

    placeElement(popup, 8, 12);
    placeElement(chip, 6, 10);
  }, []);

  React.useLayoutEffect(syncSearchPopupPosition, [
    isSearchPopupOpen,
    searchedPin,
    isSidePanelOpen,
    shownPanelWidth,
    isMapToolActive,
    activePopupLotId,
    activeKmlFeature,
    syncSearchPopupPosition,
  ]);

  // Rotate the map and reposition the viewport labels in the same frame.
  const applyLiveRotationDom = useCallback(
    (nextBearing, { expandForGesture = true } = {}) => {
      const normBearing = ((nextBearing % 360) + 360) % 360;
      // Expand once before rotating, never resize the tile grid on every frame.
      if (expandForGesture && normBearing !== 0 && !rotationCanvasExpandedRef.current) {
        rotationCanvasExpandedRef.current = true;
        syncCanvasSizeRef.current?.();
      }
      bearingRef.current = normBearing;
      syncLabelPositions();

      if (mapContainerRef.current) {
        mapContainerRef.current.style.transform = normBearing ? `rotate(${normBearing}deg)` : 'none';
        mapContainerRef.current.style.setProperty('--map-bearing', `${normBearing}deg`);
      }
      if (compassNeedleRef.current) compassNeedleRef.current.style.transform = `rotate(${normBearing}deg)`;

      const heading = Math.round(normBearing) % 360;
      const headingBadge = headingBadgeRef.current;
      const headingValue = headingValueRef.current;
      const text = `${heading}°`;
      const display = heading === 0 ? 'none' : 'flex';
      if (headingBadge && headingBadge.style.display !== display) headingBadge.style.display = display;
      if (headingValue && headingValue.textContent !== text) headingValue.textContent = text;
      syncSearchPopupPosition();
    },
    [syncLabelPositions, syncSearchPopupPosition]
  );

  const cancelBearingAnimation = useCallback(() => {
    if (rotAnimFrameRef.current) {
      cancelAnimationFrame(rotAnimFrameRef.current);
      rotAnimFrameRef.current = 0;
    }
  }, []);

  const finishRotation = useCallback((nextBearing = bearingRef.current) => {
    const heading = snapBearingToNorth(nextBearing);
    if (heading !== bearingRef.current) {
      applyLiveRotationDom(heading, { expandForGesture: false });
    }
    rotationCanvasExpandedRef.current = false;
    setIsRotatingMap(false);
    syncCanvasSizeRef.current?.();
  }, [applyLiveRotationDom]);

  useEffect(() => {
    try {
      setLotStorageItem(KML_DEFAULTS_KEY, JSON.stringify(kmlDefaults), storageScope);
    } catch {}
  }, [kmlDefaults]);

  const kmlDefaultsRef = useRef(kmlDefaults);
  kmlDefaultsRef.current = kmlDefaults;

  // Find nearest registered lot to a KML coordinate without depending on kmlDefaults state
  const findNearestLotDefaults = useCallback(
    (lat, lng) => {
      const currentDefaults = kmlDefaultsRef.current;
      if (!Array.isArray(lots) || lots.length === 0) return currentDefaults;
      let bestLot = null;
      let bestDist = Infinity;
      for (const l of lots) {
        const dLat = (Number(l.latitude) || 0) - lat;
        const dLng = (Number(l.longitude) || 0) - lng;
        const d2 = dLat * dLat + dLng * dLng;
        if (d2 < bestDist) {
          bestDist = d2;
          bestLot = l;
        }
      }
      if (bestLot && bestDist < 0.002) {
        return {
          hacienda: bestLot.hacienda || currentDefaults.hacienda,
          barangay: bestLot.barangay || currentDefaults.barangay,
          city: bestLot.city || currentDefaults.city,
          association: bestLot.association || currentDefaults.association,
          plannedHarvestDate: currentDefaults.plannedHarvestDate || '',
        };
      }
      return currentDefaults;
    },
    [lots]
  );

  const activeKmlFeatureId = activeKmlFeature ? activeKmlFeature.id : null;
  const firstMultiKmlId = multiSelectedKmlIds[0] || null;

  useEffect(() => {
    if (activeKmlFeature) {
      setQuickPlanterName(formatPlanterTitleCase(activeKmlFeature.name));
      const nearest = findNearestLotDefaults(
        activeKmlFeature.latitude,
        activeKmlFeature.longitude
      );
      setKmlDefaults((prev) => {
        if (
          prev.hacienda === nearest.hacienda &&
          prev.barangay === nearest.barangay &&
          prev.city === nearest.city &&
          prev.association === nearest.association
        ) {
          return prev;
        }
        return {
          ...prev,
          hacienda: nearest.hacienda,
          barangay: nearest.barangay,
          city: nearest.city,
          association: nearest.association,
        };
      });
    } else if (firstMultiKmlId) {
      const firstKml = importedFeatures.find((f) => f.id === firstMultiKmlId);
      if (firstKml) {
        setQuickPlanterName(formatPlanterTitleCase(firstKml.name));
      }
    }
  }, [activeKmlFeatureId, firstMultiKmlId, findNearestLotDefaults]);

  const mergeSet = useMemo(
    () => new Set(Array.isArray(mergeSelectedIds) ? mergeSelectedIds : []),
    [mergeSelectedIds]
  );
  const multiLotSet = useMemo(
    () => new Set(multiSelectedLotIds),
    [multiSelectedLotIds]
  );
  const multiKmlSet = useMemo(
    () => new Set(multiSelectedKmlIds),
    [multiSelectedKmlIds]
  );
  const hiddenLotSet = useMemo(
    () => new Set(hiddenLotIds),
    [hiddenLotIds]
  );
  const hiddenKmlSet = useMemo(
    () => new Set(hiddenKmlIds),
    [hiddenKmlIds]
  );

  const hiddenLotSetRef = useRef(hiddenLotSet);
  hiddenLotSetRef.current = hiddenLotSet;
  const hiddenKmlSetRef = useRef(hiddenKmlSet);
  hiddenKmlSetRef.current = hiddenKmlSet;

  const selectionRef = useRef(null);
  const todaysMapping = useMemo(() => getTodaysMapping(lots, selectedMappingDay), [lots, selectedMappingDay]);
  const todayHighlight = mappingHighlight?.day === selectedMappingDay ? mappingHighlight : null;
  const highlightedLots = useMemo(() => {
    if (!todayHighlight) return null;
    if (todayHighlight.lotId === null) return todaysMapping.mappedLots;
    const lot = todaysMapping.mappedLots.find(({ id }) => id === todayHighlight.lotId);
    return lot ? [lot] : null;
  }, [todayHighlight, todaysMapping]);
  const canUseTodayMapping = isActive && !boundaryStatus && !isMergeMode && !isSplittingPlot && !isPickingReportPlots && mapMode === 'view';
  const showPhoneTodayMapping = isPhone && canUseTodayMapping && isTodayMappingOpen;
  const todaySheetHalfH = Math.min(sheetFullH, Math.max(sheetHalfH, Math.round(workH * 0.54)));
  const todaySheetSnapPx = todaySheetSnap === 'full' ? sheetFullH : todaySheetHalfH;
  const todaySheetHeight = Math.min(todaySheetDragH ?? todaySheetSnapPx, sheetFullH);
  useEffect(() => {
    bottomInsetRef.current = isDesktop ? 0 : (showPhoneTodayMapping ? todaySheetSnapPx : sheetSnapPx);
  }, [isDesktop, showPhoneTodayMapping, todaySheetSnapPx, sheetSnapPx]);
  selectionRef.current = {
    popupId: activePopupLotId,
    mergeSet,
    multiLotSet,
    isMergeMode,
    mapMode,
    editingLotId,
    cuttingLotId,
    isSplittingPlot,
    isHighZoom: isHighZoomRef.current,
    treeHoveredSet: treeHoveredLotIdsRef.current,
    pulsedSet: pulsedLotIdsRef.current,
  };
  const activeKmlIdRef = useRef(null);
  activeKmlIdRef.current = activeKmlFeature ? activeKmlFeature.id : null;
  const multiKmlSetRef = useRef(multiKmlSet);
  multiKmlSetRef.current = multiKmlSet;

  const activePopupLot = useMemo(
    () => lots.find((l) => l.id === activePopupLotId) || null,
    [lots, activePopupLotId]
  );
  const cuttingLot = useMemo(
    () => lots.find((l) => l.id === cuttingLotId) || null,
    [lots, cuttingLotId]
  );
  const editingLot = useMemo(
    () => lots.find((l) => l.id === editingLotId) || null,
    [lots, editingLotId]
  );
  const draftAreaHa = useMemo(() => calculatePolygonAreaHa(draftCoords), [draftCoords]);

  const totalHiddenCount = hiddenLotIds.length + hiddenKmlIds.length;

  const samePlanterKmlGroup = useMemo(() => {
    if (!activeKmlFeature) return [];
    const targetKey = normalizePlanterKey(activeKmlFeature.name);
    if (!targetKey) return [activeKmlFeature];
    return importedFeatures.filter(
      (f) =>
        f.folder === activeKmlFeature.folder &&
        normalizePlanterKey(f.name) === targetKey
    );
  }, [activeKmlFeature, importedFeatures]);

  const samePlanterKmlTotalHa = useMemo(
    () =>
      Number(
        samePlanterKmlGroup
          .reduce((sum, f) => sum + (Number(f.areaHa) || 0), 0)
          .toFixed(2)
      ),
    [samePlanterKmlGroup]
  );

  const buildLotFromKmlFeatures = useCallback(
    (kmlFeats = [], customPlanterName = null, existingIdsSet = new Set()) => {
      if (!Array.isArray(kmlFeats) || kmlFeats.length === 0) return null;
      const validFeats = kmlFeats.filter(
        (f) => Array.isArray(f.coordinates) && f.coordinates.length >= 3
      );
      if (validFeats.length === 0) return null;

      const sortedFeats = [...validFeats].sort(
        (a, b) => (Number(b.areaHa) || 0) - (Number(a.areaHa) || 0)
      );
      const primaryFeat = sortedFeats[0];
      const allRings = sortedFeats.map((f) => f.coordinates);
      const totalAreaHa = Number(
        sortedFeats.reduce((s, f) => s + (Number(f.areaHa) || 0), 0).toFixed(2)
      );
      const centroid = computeCentroidLatLng({ coordinates: allRings[0] });
      const locDefaults = findNearestLotDefaults(
        centroid.latitude,
        centroid.longitude
      );

      const finalPlanter =
        (customPlanterName && customPlanterName.trim()) ||
        formatPlanterTitleCase(primaryFeat.name);

      const newLotId = generateUniqueLotId(finalPlanter, existingIdsSet);
      const curDef = kmlDefaultsRef.current;
      const city = curDef.city?.trim() || locDefaults.city || 'Talisay City';
      const barangay =
        curDef.barangay?.trim() || locDefaults.barangay || 'Brgy. Dos Hermanas';
      const hacienda =
        curDef.hacienda?.trim() ||
        locDefaults.hacienda ||
        `Hda. ${primaryFeat.folder.replace(/^[*._,-]+/, '').trim() || 'San Juan'}`;
      const association =
        curDef.association || locDefaults.association || 'Private';

      return {
        id: newLotId,
        planter: finalPlanter,
        contactNumber: '',
        association,
        hacienda,
        barangay,
        city,
        sector: `${city} - ${barangay}`,
        areaHa: totalAreaHa,
        coordinates: allRings[0],
        multiCoordinates: allRings.length > 1 ? allRings : null,
        parcelCount: allRings.length,
        latitude: centroid.latitude,
        longitude: centroid.longitude,
        plannedHarvestDate: curDef.plannedHarvestDate || null,
        harvestNotes:
          allRings.length > 1
            ? `Imported & merged ${allRings.length} KML slices (${primaryFeat.folder})`
            : `Imported from KML (${primaryFeat.folder})`,
        variety: 'Phil 2006-2289',
        cropClass: 'Plant Cane',
        plantingDate: '2025-11-15',
        cropAgeMonths: 11,
      };
    },
    [findNearestLotDefaults]
  );

  const executeQuickRegisterKml = useCallback(
    async (kmlFeatsToRegister = [], mergeIntoOne = true, overridePlanterName = null) => {
      if (!Array.isArray(kmlFeatsToRegister) || kmlFeatsToRegister.length === 0) return;

      const existingIdsSet = getAllKnownLotIds(lots);
      const createdLots = [];

      if (mergeIntoOne) {
        const mergedLot = buildLotFromKmlFeatures(
          kmlFeatsToRegister,
          overridePlanterName,
          existingIdsSet
        );
        if (mergedLot) createdLots.push(mergedLot);
      } else {
        for (const feat of kmlFeatsToRegister) {
          const singleLot = buildLotFromKmlFeatures(
            [feat],
            overridePlanterName,
            existingIdsSet
          );
          if (singleLot) createdLots.push(singleLot);
        }
      }

      if (createdLots.length === 0) return;

      const consumedKmlIds = new Set(kmlFeatsToRegister.map((f) => f.id));
      setImportedFeatures((prev) => prev.filter((f) => !consumedKmlIds.has(f.id)));
      setMultiSelectedKmlIds((prev) => prev.filter((id) => !consumedKmlIds.has(id)));
      setHiddenKmlIds((prev) => prev.filter((id) => !consumedKmlIds.has(id)));
      if (activeKmlFeature && consumedKmlIds.has(activeKmlFeature.id)) {
        setActiveKmlFeature(null);
      }

      if (createdLots.length === 1 && onQuickAddLot) {
        const res = await onQuickAddLot(createdLots[0]);
        setActivePopupLotId(res?.id || createdLots[0].id);
      } else if (onBatchAddLots) {
        await onBatchAddLots(createdLots);
        setActivePopupLotId(createdLots[0].id);
      } else if (onQuickAddLot) {
        for (const l of createdLots) {
          await onQuickAddLot(l);
        }
        setActivePopupLotId(createdLots[0].id);
      } else if (onCreateLotFromPolygon) {
        const first = createdLots[0];
        onCreateLotFromPolygon(
          first.coordinates,
          first.areaHa,
          first.latitude,
          first.longitude
        );
      }
    },
    [
      lots,
      buildLotFromKmlFeatures,
      activeKmlFeature,
      onQuickAddLot,
      onBatchAddLots,
      onCreateLotFromPolygon,
    ]
  );

  const handleQuickRegisterKmlFolder = useCallback(
    async (folderName, folderFeats = []) => {
      if (!Array.isArray(folderFeats) || folderFeats.length === 0) return;

      const byPlanter = new Map();
      folderFeats.forEach((feat) => {
        const key = normalizePlanterKey(feat.name) || feat.id;
        if (!byPlanter.has(key)) byPlanter.set(key, []);
        byPlanter.get(key).push(feat);
      });

      const existingIdsSet = getAllKnownLotIds(lots);
      const newLots = [];

      byPlanter.forEach((groupFeats) => {
        const lotObj = buildLotFromKmlFeatures(groupFeats, null, existingIdsSet);
        if (lotObj) newLots.push(lotObj);
      });

      if (newLots.length === 0) return;

      const consumedIds = new Set(folderFeats.map((f) => f.id));
      setImportedFeatures((prev) => prev.filter((f) => !consumedIds.has(f.id)));
      setMultiSelectedKmlIds((prev) => prev.filter((id) => !consumedIds.has(id)));
      setHiddenKmlIds((prev) => prev.filter((id) => !consumedIds.has(id)));
      if (activeKmlFeature && consumedIds.has(activeKmlFeature.id)) {
        setActiveKmlFeature(null);
      }

      if (onBatchAddLots) {
        await onBatchAddLots(newLots);
      } else if (onQuickAddLot) {
        for (const l of newLots) {
          await onQuickAddLot(l);
        }
      }
    },
    [lots, buildLotFromKmlFeatures, activeKmlFeature, onBatchAddLots, onQuickAddLot]
  );

  const multiSelectionSummary = useMemo(() => {
    const selectedLots = lots.filter((l) => multiLotSet.has(l.id));
    const selectedKmls = importedFeatures.filter((f) => multiKmlSet.has(f.id));
    const selectedKmlPolygons = selectedKmls.filter((feature) => feature.type === 'polygon');
    const totalCount = selectedLots.length + selectedKmls.length;
    if (totalCount === 0) return null;

    const lotsHa = selectedLots.reduce((sum, l) => sum + (Number(l.areaHa) || 0), 0);
    const kmlHa = selectedKmls.reduce((sum, f) => sum + (Number(f.areaHa) || 0), 0);
    const totalAreaHa = Number((lotsHa + kmlHa).toFixed(2));
    const parcelAreaHa = sumParcelAreaHa([...selectedLots, ...selectedKmlPolygons]);

    const allSelectedHidden =
      selectedLots.every((l) => hiddenLotSet.has(l.id)) &&
      selectedKmls.every((f) => hiddenKmlSet.has(f.id));

    const items = [
      ...selectedLots.map((l) => ({
        key: `lot:${l.id}`,
        kind: 'lot',
        id: l.id,
        title: l.planter,
        subtitle: `${l.id} • ${l.hacienda}`,
        areaHa: Number(l.areaHa) || 0,
        isHidden: hiddenLotSet.has(l.id),
        ref: l,
      })),
      ...selectedKmls.map((f) => ({
        key: `kml:${f.id}`,
        kind: 'kml',
        id: f.id,
        title: f.name,
        subtitle: f.folder,
        areaHa: Number(f.areaHa) || 0,
        isHidden: hiddenKmlSet.has(f.id),
        ref: f,
      })),
    ];

    return {
      totalCount,
      totalAreaHa,
      parcelAreaHa,
      allSelectedHidden,
      selectedLots,
      selectedKmls,
      selectedKmlPolygons,
      items,
    };
  }, [lots, importedFeatures, multiLotSet, multiKmlSet, hiddenLotSet, hiddenKmlSet]);

  const openMapReport = (selectedLots, selectedKmlPolygons = []) => {
    const holesMap = getSavedHolesMap();
    const parcels = selectedLots.map((lot) => {
      const rings = getLotRings(lot, lots.indexOf(lot));
      return { lot, polygons: getPolygonsWithHoles(rings, lot.holes ?? holesMap[String(lot.id)]) };
    });
    selectedKmlPolygons.forEach((feature) => {
      parcels.push({
        lot: { id: feature.id, planter: feature.name, hacienda: feature.folder, areaHa: feature.areaHa, harvestEntries: [], status: 'Unscheduled' },
        polygons: [[feature.coordinates]],
      });
    });
    if (parcels.length) setMapReport({ parcels });
  };

  const reportLots = multiSelectionSummary?.selectedLots ?? (activePopupLot ? [activePopupLot] : []);
  const reportImportedPlots = multiSelectionSummary?.selectedKmlPolygons ??
    (activeKmlFeature?.type === 'polygon' ? [activeKmlFeature] : []);
  const reportPlotCount = reportLots.length + reportImportedPlots.length;
  const reportPlotLabel = `${reportPlotCount} ${reportPlotCount === 1 ? 'plot' : 'plots'}`;
  const reportActionLabel = reportPlotCount
    ? `Create map report for ${reportPlotLabel}`
    : isPickingReportPlots ? 'Select at least one plot to create a map report' : 'Select plots for a map report';

  const handleReportAction = (event) => {
    if (reportPlotCount) {
      reportOpenerRef.current = event.currentTarget;
      openMapReport(reportLots, reportImportedPlots);
      setIsReportSelectionMode(false);
    } else if (!isPickingReportPlots) {
      clearMultiSelection();
      setActiveKmlFeature(null);
      setIsReportSelectionMode(true);
    }
  };

  const hasKmlExportSelection = Boolean(multiSelectionSummary || activePopupLot || activeKmlFeature);
  const kmlExportLabel = hasKmlExportSelection ? 'Export KML (selected features)' : 'Export KML (all unhidden features)';

  const handleExportKml = () => {
    const selectedLots = multiSelectionSummary?.selectedLots ??
      (hasKmlExportSelection ? [activePopupLot].filter(Boolean) : lots.filter((lot) => !hiddenLotSet.has(lot.id)));
    const selectedImports = multiSelectionSummary?.selectedKmls ??
      (hasKmlExportSelection ? [activeKmlFeature].filter(Boolean) : importedFeatures.filter((feature) => !hiddenKmlSet.has(feature.id)));
    const holesMap = getSavedHolesMap();
    const features = [];

    for (const lot of selectedLots) {
      const parts = Array.isArray(lot.multiCoordinates) ? lot.multiCoordinates.filter(isPolygonRing) : [];
      const rings = parts.length ? parts : [getStoredLotBoundary(lot)].filter(Boolean);
      if (rings.length === 0) continue;
      features.push({
        name: [lot.id, lot.planter, lot.hacienda].filter(Boolean).join(' · '),
        folder: 'Registered lots',
        polygons: getPolygonsWithHoles(rings, lot.holes ?? holesMap[String(lot.id)]),
      });
    }
    for (const feature of selectedImports) {
      const geometry = feature.type === 'point'
        ? { point: [feature.latitude, feature.longitude] }
        : { polygons: [[feature.coordinates]] };
      features.push({ name: feature.name, folder: feature.folder || 'Imported features', ...geometry });
    }

    if (!features.length) {
      alert('There are no parcel boundaries or points to export.');
      return;
    }
    try {
      downloadKml(features, hasKmlExportSelection ? 'caneready-selection.kml' : 'caneready-map.kml');
    } catch (error) {
      alert('Could not export KML. ' + error.message);
    }
  };

  const clearMultiSelection = useCallback(() => {
    setMultiSelectedLotIds([]);
    setMultiSelectedKmlIds([]);
    setIsMultiBreakdownOpen(false);
  }, []);

  const cancelReportSelection = useCallback(() => {
    clearMultiSelection();
    setIsReportSelectionMode(false);
  }, [clearMultiSelection]);

  useEffect(() => {
    if (isReportSelectionMode && !canUseReportTool) cancelReportSelection();
  }, [isReportSelectionMode, canUseReportTool, cancelReportSelection]);

  const focusReportButton = useCallback((opener) => {
    requestAnimationFrame(() => {
      const target = opener?.isConnected ? opener : reportButtonRef.current;
      target?.focus({ preventScroll: true });
    });
  }, []);

  const handleToggleHideLot = useCallback(
    (lot) => {
      if (!lot) return;
      const isPartOfMulti =
        multiLotSet.has(lot.id) &&
        multiSelectedLotIds.length + multiSelectedKmlIds.length > 1;
      const targetLotIds = isPartOfMulti ? multiSelectedLotIds : [lot.id];
      const shouldHide = !hiddenLotSet.has(lot.id);

      setHiddenLotIds((prev) => {
        const next = new Set(prev);
        targetLotIds.forEach((id) => {
          if (shouldHide) next.add(id);
          else next.delete(id);
        });
        return Array.from(next);
      });

      if (isPartOfMulti && multiSelectedKmlIds.length > 0) {
        setHiddenKmlIds((prev) => {
          const next = new Set(prev);
          multiSelectedKmlIds.forEach((id) => {
            if (shouldHide) next.add(id);
            else next.delete(id);
          });
          return Array.from(next);
        });
      }

      if (shouldHide && targetLotIds.includes(activePopupLotIdRef.current)) {
        setActivePopupLotId(null);
      }
    },
    [multiLotSet, multiSelectedLotIds, multiSelectedKmlIds, hiddenLotSet]
  );

  const handleToggleHideLotFolder = useCallback((folderLots = [], shouldHide = true) => {
    const ids = folderLots.map((l) => l.id);
    setHiddenLotIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => {
        if (shouldHide) next.add(id);
        else next.delete(id);
      });
      return Array.from(next);
    });
    if (shouldHide && ids.includes(activePopupLotIdRef.current)) {
      setActivePopupLotId(null);
    }
  }, []);

  const handleToggleHideKml = useCallback(
    (feat) => {
      if (!feat) return;
      const isPartOfMulti =
        multiKmlSet.has(feat.id) &&
        multiSelectedKmlIds.length + multiSelectedLotIds.length > 1;
      const targetKmlIds = isPartOfMulti ? multiSelectedKmlIds : [feat.id];
      const shouldHide = !hiddenKmlSet.has(feat.id);

      setHiddenKmlIds((prev) => {
        const next = new Set(prev);
        targetKmlIds.forEach((id) => {
          if (shouldHide) next.add(id);
          else next.delete(id);
        });
        return Array.from(next);
      });

      if (isPartOfMulti && multiSelectedLotIds.length > 0) {
        setHiddenLotIds((prev) => {
          const next = new Set(prev);
          multiSelectedLotIds.forEach((id) => {
            if (shouldHide) next.add(id);
            else next.delete(id);
          });
          return Array.from(next);
        });
      }

      if (
        shouldHide &&
        activeKmlFeatureRef.current &&
        targetKmlIds.includes(activeKmlFeatureRef.current.id)
      ) {
        setActiveKmlFeature(null);
      }
    },
    [multiKmlSet, multiSelectedKmlIds, multiSelectedLotIds, hiddenKmlSet]
  );

  const handleToggleHideKmlFolder = useCallback((folderFeats = [], shouldHide = true) => {
    const ids = folderFeats.map((f) => f.id);
    setHiddenKmlIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => {
        if (shouldHide) next.add(id);
        else next.delete(id);
      });
      return Array.from(next);
    });
    if (
      shouldHide &&
      activeKmlFeatureRef.current &&
      ids.includes(activeKmlFeatureRef.current.id)
    ) {
      setActiveKmlFeature(null);
    }
  }, []);

  const handleToggleHideMultiSelected = useCallback(() => {
    if (!multiSelectionSummary) return;
    const shouldHide = !multiSelectionSummary.allSelectedHidden;

    if (multiSelectedLotIds.length > 0) {
      setHiddenLotIds((prev) => {
        const next = new Set(prev);
        multiSelectedLotIds.forEach((id) => {
          if (shouldHide) next.add(id);
          else next.delete(id);
        });
        return Array.from(next);
      });
    }

    if (multiSelectedKmlIds.length > 0) {
      setHiddenKmlIds((prev) => {
        const next = new Set(prev);
        multiSelectedKmlIds.forEach((id) => {
          if (shouldHide) next.add(id);
          else next.delete(id);
        });
        return Array.from(next);
      });
    }
  }, [multiSelectionSummary, multiSelectedLotIds, multiSelectedKmlIds]);

  const toggleLotInMultiSelection = useCallback((lot) => {
    if (!lot) return;
    setMultiSelectedLotIds((prev) => {
      const seed =
        prev.length === 0 &&
        activePopupLotIdRef.current &&
        activePopupLotIdRef.current !== lot.id
          ? [activePopupLotIdRef.current]
          : prev;
      return seed.includes(lot.id)
        ? seed.filter((id) => id !== lot.id)
        : [...seed, lot.id];
    });
    if (activeKmlFeatureRef.current) {
      const prevKmlId = activeKmlFeatureRef.current.id;
      setMultiSelectedKmlIds((prev) =>
        prev.includes(prevKmlId) ? prev : [...prev, prevKmlId]
      );
    }
    setActivePopupLotId(null);
    setActiveKmlFeature(null);
    lastClickedLotIdRef.current = lot.id;
  }, []);

  const toggleKmlInMultiSelection = useCallback((feat) => {
    if (!feat) return;
    setMultiSelectedKmlIds((prev) => {
      const seed =
        prev.length === 0 &&
        activeKmlFeatureRef.current &&
        activeKmlFeatureRef.current.id !== feat.id
          ? [activeKmlFeatureRef.current.id]
          : prev;
      return seed.includes(feat.id)
        ? seed.filter((id) => id !== feat.id)
        : [...seed, feat.id];
    });
    if (activePopupLotIdRef.current) {
      const prevLotId = activePopupLotIdRef.current;
      setMultiSelectedLotIds((prev) =>
        prev.includes(prevLotId) ? prev : [...prev, prevLotId]
      );
    }
    setActivePopupLotId(null);
    setActiveKmlFeature(null);
    lastClickedKmlIdRef.current = feat.id;
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const json = JSON.stringify(importedFeatures);
        if (json.length > KML_PERSIST_MAX_CHARS) {
          removeLotStorageItem(KML_STORAGE_KEY, storageScope);
          setKmlNotPersisted(true);
          return;
        }
        setLotStorageItem(KML_STORAGE_KEY, json, storageScope);
        setKmlNotPersisted(false);
      } catch {
        setKmlNotPersisted(true);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [importedFeatures]);

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_WIDTH_KEY, String(panelWidth));
    } catch {}
  }, [panelWidth]);

  useEffect(() => {
    if (isMergeMode) {
      setActivePopupLotId(null);
      setActiveKmlFeature(null);
      clearMultiSelection();
    }
  }, [isMergeMode, clearMultiSelection]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && isActive && !mapReport && !e.defaultPrevented) {
        cancelReportSelection();
        if (isPickingReportPlots) focusReportButton();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, mapReport, isPickingReportPlots, cancelReportSelection, focusReportButton]);

  const startResizingPanel = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(true);
  }, []);

  useEffect(() => {
    if (!isResizing) return;

    let raf = 0;
    let pendingWidth = null;

    const handlePointerMove = (e) => {
      const clientX = e.touches ? e.touches[0].clientX : e.clientX;
      const wrapperRect = splitWrapperRef.current?.getBoundingClientRect();
      if (!wrapperRect) return;
      const maxAllowed = Math.min(680, Math.floor(wrapperRect.width * 0.7));
      pendingWidth = Math.max(
        220,
        Math.min(maxAllowed, Math.round(clientX - wrapperRect.left))
      );
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (pendingWidth !== null) setPanelWidth(pendingWidth);
      });
    };

    const handlePointerUp = () => {
      setIsResizing(false);
      if (mapInstanceRef.current) {
        mapInstanceRef.current.invalidateSize({ pan: false });
      }
    };

    window.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('mouseup', handlePointerUp);
    window.addEventListener('touchmove', handlePointerMove);
    window.addEventListener('touchend', handlePointerUp);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('mouseup', handlePointerUp);
      window.removeEventListener('touchmove', handlePointerMove);
      window.removeEventListener('touchend', handlePointerUp);
    };
  }, [isResizing]);

  const groupedPlanterFolders = useMemo(() => {
    const q = panelSearch.trim().toLowerCase();
    const groups = {};
    lots.forEach((lot) => {
      if (
        q &&
        !lot.planter.toLowerCase().includes(q) &&
        !lot.id.toLowerCase().includes(q) &&
        !lot.hacienda.toLowerCase().includes(q) &&
        !String(lot.barangay || '').toLowerCase().includes(q) &&
        !String(lot.city || '').toLowerCase().includes(q) &&
        !String(lot.coordText || '').toLowerCase().includes(q)
      ) {
        return;
      }
      const cleanBrgy = String(lot.barangay || 'All Brgy.')
        .replace(/^Brgy,\s*/i, 'Brgy. ')
        .trim();
      const folderKey = lot.city
        ? `${lot.city} (${cleanBrgy})`
        : lot.sector || 'Mill District Lots';
      if (!groups[folderKey]) groups[folderKey] = [];
      groups[folderKey].push(lot);
    });
    return groups;
  }, [lots, panelSearch]);

  const groupedKmlFolders = useMemo(() => {
    const q = panelSearch.trim().toLowerCase();
    const groups = {};
    importedFeatures.forEach((feat) => {
      if (
        q &&
        !feat.name.toLowerCase().includes(q) &&
        !feat.folder.toLowerCase().includes(q)
      ) {
        return;
      }
      const folderKey = feat.folder || 'Imported KML Layer';
      if (!groups[folderKey]) groups[folderKey] = [];
      groups[folderKey].push(feat);
    });
    return groups;
  }, [importedFeatures, panelSearch]);

  const visibleFilteredLots = useMemo(
    () => Object.values(groupedPlanterFolders).flat(),
    [groupedPlanterFolders]
  );

  const visibleFilteredKmls = useMemo(
    () => Object.values(groupedKmlFolders).flat(),
    [groupedKmlFolders]
  );

  visibleFilteredLotsRef.current = visibleFilteredLots;
  visibleFilteredKmlsRef.current = visibleFilteredKmls;

  // Track ONLY the user's sidebar search/filter string and a one-time boolean
  // for whether plotted fields exist. Never key auto-fit on lot IDs or counts
  // so local saves, deletes, reshapes, and realtime updates never move the map.
  const sidebarFilterQuery = panelSearch.trim().toLowerCase();
  const hasPlottedFields = visibleFilteredLots.length > 0 || visibleFilteredKmls.length > 0;

  const visiblePolygonCount = useMemo(() => {
    let count = 0;
    for (let i = 0; i < visibleFilteredLots.length; i += 1) {
      if (!hiddenLotSet.has(visibleFilteredLots[i].id)) count += 1;
    }
    for (let i = 0; i < visibleFilteredKmls.length; i += 1) {
      if (!hiddenKmlSet.has(visibleFilteredKmls[i].id)) count += 1;
    }
    return count;
  }, [visibleFilteredLots, visibleFilteredKmls, hiddenLotSet, hiddenKmlSet]);

  const mapLegendSummary = useMemo(() => summarizeMapLegend(lots), [lots]);
  const legendStatusCounts = mapLegendSummary.counts;

  // GeoJSON uses [lng, lat]; Leaflet fitBounds/latLngBounds expects [lat, lng].
  // getLotRings and feat.coordinates already store Leaflet [lat, lng] pairs converted at load time.
  const collectVisibleBounds = useCallback((targetLots, targetKmls = [], ignoreHidden = false) => {
    const bounds = L.latLngBounds([]);
    targetLots.forEach((lot, idx) => {
      if (!ignoreHidden && hiddenLotSetRef.current.has(lot.id)) return;
      const cached = lotLayersRef.current.get(lot.id);
      if (cached?.bounds && cached.bounds.isValid()) {
        bounds.extend(cached.bounds);
        return;
      }
      const rings = getLotRings(lot, idx);
      rings.forEach((ring) => {
        if (Array.isArray(ring) && ring.length > 0) bounds.extend(ring);
      });
    });
    targetKmls.forEach((feat) => {
      if (!ignoreHidden && hiddenKmlSetRef.current.has(feat.id)) return;
      if (Array.isArray(feat.coordinates) && feat.coordinates.length > 0) {
        bounds.extend(feat.coordinates);
      }
    });
    return bounds.isValid() ? bounds : null;
  }, []);

  const fitMapToBounds = useCallback((bounds, { animate = true, padding = 40, maxZoom = 17 } = {}) => {
    const map = mapInstanceRef.current;
    if (!map || !bounds || !bounds.isValid()) return;
    const leftPad = (leftInsetRef.current || 0) + padding;
    map.fitBounds(bounds, {
      paddingTopLeft: [leftPad, padding],
      paddingBottomRight: [padding, padding],
      maxZoom,
      animate,
      duration: animate ? 0.45 : 0,
    });
  }, []);

  const handleZoomToAllFields = useCallback(() => {
    setActivePopupLotId(null);
    setActiveKmlFeature(null);
    clearMultiSelection();
    const bounds = collectVisibleBounds(visibleFilteredLots, visibleFilteredKmls, false);
    if (bounds) {
      fitMapToBounds(bounds, { animate: true, padding: 40, maxZoom: 17 });
    }
  }, [clearMultiSelection, collectVisibleBounds, fitMapToBounds, visibleFilteredLots, visibleFilteredKmls]);

  const pulseLotIds = useCallback((lotIds) => {
    clearTimeout(pulseTimerRef.current);
    if (!lotIds || lotIds.length === 0) {
      pulsedLotIdsRef.current = null;
      restyleLotsRef.current?.();
      return;
    }
    pulsedLotIdsRef.current = new Set(lotIds);
    restyleLotsRef.current?.();
    pulseTimerRef.current = setTimeout(() => {
      pulsedLotIdsRef.current = null;
      restyleLotsRef.current?.();
    }, 850);
  }, []);

  const handleTreeLotHover = useCallback((lotId) => {
    treeHoveredLotIdsRef.current = lotId != null ? new Set([lotId]) : null;
    restyleLotsRef.current?.();
  }, []);

  const handleTreeFolderHover = useCallback((groupLots) => {
    if (!Array.isArray(groupLots) || groupLots.length === 0) {
      treeHoveredLotIdsRef.current = null;
    } else {
      treeHoveredLotIdsRef.current = new Set(groupLots.map((l) => l.id));
    }
    restyleLotsRef.current?.();
  }, []);

  const handlePlanterFolderFocus = useCallback(
    (groupLots) => {
      if (!Array.isArray(groupLots) || groupLots.length === 0) return;
      const visibleGroupLots = groupLots.filter((l) => !hiddenLotSetRef.current.has(l.id));
      const targetLots = visibleGroupLots.length > 0 ? visibleGroupLots : groupLots;
      const bounds = collectVisibleBounds(targetLots, [], visibleGroupLots.length === 0);
      if (bounds) {
        fitMapToBounds(bounds, { animate: true, padding: 48, maxZoom: 17 });
      }
      pulseLotIds(targetLots.map((l) => l.id));
    },
    [collectVisibleBounds, fitMapToBounds, pulseLotIds]
  );

  // Auto-fit once on initial session load when plotted fields first become available.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (hasFittedRef.current) return;
    if (!map || !isActive || boundaryStatus || mapMode !== 'view') return;
    if (!hasPlottedFields) return;

    hasFittedRef.current = true;
    prevSidebarFilterRef.current = sidebarFilterQuery;
    if (locateLotRequest) return;
    const bounds = collectVisibleBounds(
      visibleFilteredLotsRef.current,
      visibleFilteredKmlsRef.current,
      false
    );
    if (bounds) {
      fitMapToBounds(bounds, { animate: false, padding: 40, maxZoom: 17 });
    }
  }, [
    isActive,
    boundaryStatus,
    mapMode,
    hasPlottedFields,
    locateLotRequest,
    sidebarFilterQuery,
    collectVisibleBounds,
    fitMapToBounds,
  ]);

  // Refit ONLY when the user actively changes the sidebar search/filter query.
  useEffect(() => {
    if (!hasFittedRef.current) return;
    if (prevSidebarFilterRef.current === sidebarFilterQuery) return;
    prevSidebarFilterRef.current = sidebarFilterQuery;

    const map = mapInstanceRef.current;
    if (!map || !isActive || boundaryStatus || mapMode !== 'view') return;
    const bounds = collectVisibleBounds(
      visibleFilteredLotsRef.current,
      visibleFilteredKmlsRef.current,
      false
    );
    if (bounds) {
      fitMapToBounds(bounds, { animate: true, padding: 40, maxZoom: 17 });
    }
  }, [
    sidebarFilterQuery,
    isActive,
    boundaryStatus,
    mapMode,
    collectVisibleBounds,
    fitMapToBounds,
  ]);

  // After Register Lot succeeds: stay at the current center/zoom. Only pan if
  // the new lot is outside the viewport, or zoom in if it is too small to see.
  // Never zoom out.
  const handledRegisterNonceRef = useRef(0);
  useEffect(() => {
    const nonce = newlyRegisteredLot?.nonce;
    const targetId = newlyRegisteredLot?.lotId;
    if (!nonce || !targetId || handledRegisterNonceRef.current === nonce) return;
    if (!isActive || boundaryStatus) {
      handledRegisterNonceRef.current = nonce;
      return;
    }

    const map = mapInstanceRef.current;
    if (!map) return;

    const cached = lotLayersRef.current.get(targetId);
    const targetLot =
      cached?.lot || lotsRef.current.find((lot) => String(lot.id) === String(targetId));
    if (!targetLot) return;

    const polyBounds = cached?.bounds || getRingsBounds(getLotRings(targetLot, 0));
    handledRegisterNonceRef.current = nonce;
    if (!polyBounds || !polyBounds.isValid()) return;

    const currentZoom = map.getZoom();
    const isOutsideView = !map.getBounds().intersects(polyBounds);
    const nwPt = map.latLngToContainerPoint(polyBounds.getNorthWest());
    const sePt = map.latLngToContainerPoint(polyBounds.getSouthEast());
    const isTooSmallToSee =
      Math.abs(sePt.x - nwPt.x) < 16 && Math.abs(sePt.y - nwPt.y) < 16;

    if (isTooSmallToSee) {
      const fitZoom = map.getBoundsZoom(polyBounds, false, L.point(80, 80));
      const targetZoom = Math.min(18, Math.max(currentZoom, Math.min(fitZoom, 17)));
      if (targetZoom > currentZoom) {
        map.flyTo(polyBounds.getCenter(), targetZoom, { animate: true, duration: 0.4 });
      } else if (isOutsideView) {
        map.panTo(polyBounds.getCenter(), { animate: true, duration: 0.4 });
      }
    } else if (isOutsideView) {
      map.panTo(polyBounds.getCenter(), { animate: true, duration: 0.4 });
    }
  }, [newlyRegisteredLot, isActive, boundaryStatus]);

  const toggleFolder = useCallback((folderKey, currentlyExpanded) => {
    setOpenFolders((prev) => ({ ...prev, [folderKey]: !currentlyExpanded }));
  }, []);

  const handleToggleAllPlanterFolders = useCallback(
    (expand) => {
      setOpenFolders((prev) => {
        const next = { ...prev };
        Object.keys(groupedPlanterFolders).forEach((name) => {
          next[`lot:${name}`] = expand;
        });
        return next;
      });
    },
    [groupedPlanterFolders]
  );

  // O(1) popup pixel tracking using pre-cached bounds in lotLayersRef + integer-pixel snapping
  const updatePopupPixelPosition = useCallback(
    (targetLot, options = {}) => {
      const { commit = true } = options;
      const map = mapInstanceRef.current;
      const viewport = mapViewportRef.current;
      if (!map || !viewport || !targetLot) return;

      const cached = lotLayersRef.current.get(targetLot.id);
      const bounds = cached?.bounds || getRingsBounds(getLotRings(targetLot, 0));
      if (!bounds || !bounds.isValid()) return;

      const center = bounds.getCenter();
      const rawCenterPt = map.latLngToContainerPoint(center);
      const screenCenterPt = containerPtToViewportPt(rawCenterPt);

      const containerWidth = viewport.clientWidth || 900;
      // Popup must stay above the bottom sheet (bottomInset is 0 on desktop)
      const containerHeight = (viewport.clientHeight || 660) - (bottomInsetRef.current || 0);
      const cardWidth = popupCardRef.current?.offsetWidth || 352;
      const cardHeight = popupCardRef.current?.offsetHeight || 275;

      const minLeft = (leftInsetRef.current || 0) + 14;
      const clampedLeft = Math.max(
        minLeft,
        Math.min(
          containerWidth - cardWidth - 14,
          Math.round(screenCenterPt.x - cardWidth / 2)
        )
      );

      let desiredTop = Math.round(screenCenterPt.y - cardHeight - 42);
      if (desiredTop < 14) {
        if (screenCenterPt.y + 42 + cardHeight <= containerHeight - 14) {
          desiredTop = Math.round(screenCenterPt.y + 42);
        } else {
          desiredTop = 14;
        }
      }

      const clampedTop = Math.max(
        14,
        Math.min(containerHeight - cardHeight - 14, desiredTop)
      );

      const card = popupCardRef.current;
      if (card) {
        card.style.left = clampedLeft + 'px';
        card.style.top = clampedTop + 'px';
      }
      if (commit) {
        setPopupPos((prev) =>
          prev.x === clampedLeft && prev.y === clampedTop
            ? prev
            : { x: clampedLeft, y: clampedTop }
        );
      }
    },
    [containerPtToViewportPt]
  );

  // Keep the map, compass, and upright labels in sync during the shortest-path rotation.
  const animateBearingTo = useCallback(
    (targetDeg) => {
      cancelBearingAnimation();
      const startDeg = bearingRef.current || 0;
      const normTarget = snapBearingToNorth(targetDeg);
      // Shortest angular distance in [-180, 180] so crossing 0°/360° NEVER spins the long way around
      const delta = ((((normTarget - startDeg) % 360) + 540) % 360) - 180;

      if (Math.abs(delta) < 0.2) {
        applyLiveRotationDom(normTarget, { expandForGesture: false });
        finishRotation();
        return;
      }

      const duration = 170;
      const startTime = performance.now();
      setIsRotatingMap(true);

      const step = (now) => {
        const t = Math.min(1, (now - startTime) / duration);
        const ease = 1 - Math.pow(1 - t, 3);
        applyLiveRotationDom(t === 1 ? normTarget : startDeg + delta * ease);
        if (t === 1) {
          rotAnimFrameRef.current = 0;
          finishRotation();
        }

        if (activePopupLotIdRef.current) {
          const lotObj = lots.find((l) => l.id === activePopupLotIdRef.current);
          if (lotObj) updatePopupPixelPosition(lotObj, { commit: t >= 1 });
        }

        if (t < 1) {
          rotAnimFrameRef.current = requestAnimationFrame(step);
        }
      };

      rotAnimFrameRef.current = requestAnimationFrame(step);
    },
    [applyLiveRotationDom, cancelBearingAnimation, finishRotation, lots, updatePopupPixelPosition]
  );

  const focusPolygonWithPopupOffset = useCallback(
    (targetLot) => {
      const map = mapInstanceRef.current;
      if (!map || !targetLot) return;

      if (hiddenLotSetRef.current.has(targetLot.id)) {
        setHiddenLotIds((prev) => prev.filter((id) => id !== targetLot.id));
      }

      const cached = lotLayersRef.current.get(targetLot.id);
      const polyBounds = cached?.bounds || getRingsBounds(getLotRings(targetLot, 0));
      if (!polyBounds || !polyBounds.isValid()) return;

      const center = polyBounds.getCenter();
      const targetZoom = Math.max(map.getZoom(), 17);
      clearMultiSelection();
      setActiveKmlFeature(null);
      setActivePopupLotId(targetLot.id);
      lastClickedLotIdRef.current = targetLot.id;
      if (isPhone) {
        // Apply the existing selection zoom after the mobile sheet can be measured.
        mobileLotZoomRef.current = { id: targetLot.id, zoom: targetZoom, bounds: polyBounds };
        setMobileLotFocusRequest((request) => request + 1);
        return;
      }
      const targetPoint = map.project(center, targetZoom);
      const rad = (-(bearingRef.current || 0) * Math.PI) / 180;
      const screenDx = -Math.round((leftInsetRef.current || 0) / 2);
      const screenDy = -85;
      const offsetX = screenDx * Math.cos(rad) - screenDy * Math.sin(rad);
      const offsetY = screenDx * Math.sin(rad) + screenDy * Math.cos(rad);
      const offsetPoint = L.point(targetPoint.x + offsetX, targetPoint.y + offsetY);
      const offsetLatLng = map.unproject(offsetPoint, targetZoom);

      map.flyTo(offsetLatLng, targetZoom, { animate: true, duration: 0.42 });

      setTimeout(() => {
        updatePopupPixelPosition(targetLot);
      }, 100);
    },
    [updatePopupPixelPosition, clearMultiSelection, isPhone]
  );

  const handledLocateNonceRef = useRef(0);
  useEffect(() => {
    const nonce = locateLotRequest?.nonce;
    const targetId = locateLotRequest?.lotId;
    if (!isActive || !nonce || !targetId || handledLocateNonceRef.current === nonce) return;
    if (!mapInstanceRef.current || !lots.length) return;
    const target = lots.find((l) => l.id === targetId);
    if (!target) return;
    handledLocateNonceRef.current = nonce;
    focusPolygonWithPopupOffset(target);
  }, [isActive, locateLotRequest, lots, focusPolygonWithPopupOffset]);

  const handlePlanterTreeLotClick = useCallback(
    (lot, event, visibleLotsList = []) => {
      if (isMergeModeRef.current) {
        if (onSelectLotRef.current) onSelectLotRef.current(lot);
        return;
      }

      if (reportSelectionModeRef.current) {
        toggleLotInMultiSelection(lot);
        return;
      }

      const isShift = Boolean(event?.shiftKey);
      const isCtrl = Boolean(event?.ctrlKey || event?.metaKey);

      if (isShift && lastClickedLotIdRef.current && visibleLotsList.length > 0) {
        const startIdx = visibleLotsList.findIndex(
          (l) => l.id === lastClickedLotIdRef.current
        );
        const endIdx = visibleLotsList.findIndex((l) => l.id === lot.id);
        if (startIdx !== -1 && endIdx !== -1) {
          const [from, to] =
            startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          const rangeIds = visibleLotsList.slice(from, to + 1).map((l) => l.id);
          setMultiSelectedLotIds((prev) =>
            Array.from(new Set([...(isCtrl ? prev : []), ...rangeIds]))
          );
          setActivePopupLotId(null);
          setActiveKmlFeature(null);
          return;
        }
      }

      if (isCtrl || isShift) {
        toggleLotInMultiSelection(lot);
        return;
      }

      if (isPhone) mobileLotOpenerRef.current = event?.currentTarget.querySelector('button');
      focusPolygonWithPopupOffset(lot);
      pulseLotIds([lot.id]);
    },
    [focusPolygonWithPopupOffset, isPhone, pulseLotIds, toggleLotInMultiSelection]
  );

  const focusKmlFeature = useCallback(
    (feat) => {
      const map = mapInstanceRef.current;
      if (!map || !feat) return;

      if (hiddenKmlSetRef.current.has(feat.id)) {
        setHiddenKmlIds((prev) => prev.filter((id) => id !== feat.id));
      }

      clearMultiSelection();
      setActivePopupLotId(null);
      setActiveKmlFeature(feat);
      lastClickedKmlIdRef.current = feat.id;

      if (Array.isArray(feat.coordinates) && feat.coordinates.length >= 3) {
        flyToVisiblePoints(feat.coordinates, {
          padding: 70,
          maxZoom: 18,
          duration: 0.45,
        });
      }
    },
    [clearMultiSelection, flyToVisiblePoints]
  );

  const handleKmlTreeFocus = useCallback(
    (feat, event, shownFolderFeats = []) => {
      if (isMergeModeRef.current) return;
      if (reportSelectionModeRef.current) {
        if (feat.type === 'polygon') toggleKmlInMultiSelection(feat);
        return;
      }

      const isShift = Boolean(event?.shiftKey);
      const isCtrl = Boolean(event?.ctrlKey || event?.metaKey);

      if (isShift && lastClickedKmlIdRef.current && shownFolderFeats.length > 0) {
        const startIdx = shownFolderFeats.findIndex(
          (f) => f.id === lastClickedKmlIdRef.current
        );
        const endIdx = shownFolderFeats.findIndex((f) => f.id === feat.id);
        if (startIdx !== -1 && endIdx !== -1) {
          const [from, to] =
            startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          const rangeIds = shownFolderFeats.slice(from, to + 1).map((f) => f.id);
          setMultiSelectedKmlIds((prev) =>
            Array.from(new Set([...(isCtrl ? prev : []), ...rangeIds]))
          );
          setActivePopupLotId(null);
          setActiveKmlFeature(null);

          const map = mapInstanceRef.current;
          const rangeFeats = shownFolderFeats.slice(from, to + 1);
          const b = getFeaturesBounds(rangeFeats);
          if (map && b) {
            map.flyToBounds(b, { padding: [160, 160], maxZoom: 17, duration: 0.45 });
          }
          return;
        }
      }

      if (isCtrl || isShift) {
        toggleKmlInMultiSelection(feat);
        return;
      }

      focusKmlFeature(feat);
    },
    [focusKmlFeature, toggleKmlInMultiSelection]
  );

  const handleFitMultiSelection = useCallback(() => {
    if (!multiSelectionSummary) return;

    const pts = [];
    multiSelectionSummary.selectedLots.forEach((lot, idx) => {
      const rings = getLotRings(lot, idx);
      rings.forEach((ring) => {
        if (Array.isArray(ring)) pts.push(...ring);
      });
    });
    multiSelectionSummary.selectedKmls.forEach((feat) => {
      if (Array.isArray(feat.coordinates)) {
        pts.push(...feat.coordinates);
      }
    });

    if (pts.length > 0) {
      flyToVisiblePoints(pts, { padding: 64, maxZoom: 18, duration: 0.45 });
    }
  }, [multiSelectionSummary, flyToVisiblePoints]);

  const handleClearKml = useCallback(() => {
    setImportedFeatures([]);
    setActiveKmlFeature(null);
    setMultiSelectedKmlIds([]);
    setHiddenKmlIds([]);
  }, []);

  // ---- Screen-space parcel labels -----------------------------------------------
  const refreshLabels = useCallback(() => {
    const sel = selectionRef.current;
    const priorityLotIds = new Set();
    if (activePopupLotIdRef.current != null) priorityLotIds.add(activePopupLotIdRef.current);
    if (hoveredLotIdRef.current != null) priorityLotIds.add(hoveredLotIdRef.current);
    if (sel?.mergeSet) sel.mergeSet.forEach((id) => priorityLotIds.add(id));
    if (sel?.multiLotSet) sel.multiLotSet.forEach((id) => priorityLotIds.add(id));

    const { lots: lotItems, kml: kmlItems } = labelItemsRef.current;
    getLabelReconciler().reconcile({
      lotItems,
      kmlItems,
      hiddenLots: hiddenLotSetRef.current,
      hiddenKmls: hiddenKmlSetRef.current,
      priorityLotIds,
      onComplete: import.meta.env.DEV
        ? (elapsedMs, count) => recordLabelBuild(elapsedMs, count)
        : undefined,
    });
  }, [getLabelReconciler]);

  const scheduleLabelRefresh = useCallback(() => {
    clearTimeout(labelTimerRef.current);
    labelTimerRef.current = setTimeout(refreshLabels, LABEL_REFRESH_DEBOUNCE_MS);
  }, [refreshLabels]);

  // ---- Map creation + Viewport Sizing -------------------------------------------
  useEffect(() => {
    const labelLayer = screenLabelsRef.current;
    if (!mapContainerRef.current || !mapViewportRef.current || !labelLayer || mapInstanceRef.current)
      return;

    const map = L.map(mapContainerRef.current, {
      center: [10.8185, 123.0145],
      zoom: 15,
      minZoom: 10,
      maxZoom: 22,
      zoomControl: false,
      attributionControl: false,
      doubleClickZoom: false,
      boxZoom: false,
      fadeAnimation: false,
      wheelPxPerZoomLevel: 150,
      wheelDebounceTime: 60,
      trackResize: false, // The viewport ResizeObserver manages the map size.
      preferCanvas: true,
      renderer: L.canvas({ padding: 0.1, tolerance: 4 }),
    });

    // 2D rotation-aware mouseEventToContainerPoint so clicking polygons works at ANY angle
    const origMouseToContainer = map.mouseEventToContainerPoint.bind(map);
    map.mouseEventToContainerPoint = function (e) {
      const deg = bearingRef.current || 0;
      if (deg === 0) {
        return origMouseToContainer(e);
      }
      const container = this._container;
      const rect = container.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const rad = (-deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const ux = dx * cos - dy * sin + container.clientWidth / 2;
      const uy = dx * sin + dy * cos + container.clientHeight / 2;
      return new L.Point(ux, uy);
    };

    if (map.dragging && map.dragging._draggable) {
      patchDraggableForRotation(map.dragging._draggable, bearingRef);
    }

    // Below ZOOM_MARKER_THRESHOLD show markers only (polygons + halos removed from map so
    // canvas does not paint them); at/above threshold show halos beneath polygons and hide markers.
    const initialZoom = map.getZoom();
    isHighZoomRef.current = initialZoom >= ZOOM_DETAIL_THRESHOLD;
    haloGroupRef.current = L.featureGroup();
    polygonsGroupRef.current = L.featureGroup();
    centroidMarkersGroupRef.current = L.featureGroup();
    lowZoomActiveGroupRef.current = L.featureGroup().addTo(map);
    if (initialZoom < ZOOM_MARKER_THRESHOLD) {
      centroidMarkersGroupRef.current.addTo(map);
    } else {
      haloGroupRef.current.addTo(map);
      polygonsGroupRef.current.addTo(map);
    }
    kmlGroupRef.current = L.featureGroup().addTo(map);
    searchPinGroupRef.current = L.featureGroup().addTo(map);
    editLayerGroupRef.current = L.featureGroup().addTo(map);
    mapInstanceRef.current = map;
    if (mapViewGetterRef) {
      mapViewGetterRef.current = () => {
        const center = map.getCenter();
        return {
          center: [Number(center.lat.toFixed(6)), Number(center.lng.toFixed(6))],
          zoom: map.getZoom(),
        };
      };
    }

    const animateLabelsZoom = ({ center, zoom }) => {
      clearTimeout(labelTimerRef.current);
      labelReconcilerRef.current?.cancelBatch();
      labelZoomTargetRef.current = { center, zoom };
      labelLayer.classList.add('cane-labels-zooming');
      syncLabelPositions();
    };

    const handleMoveStart = () => {
      clearTimeout(labelTimerRef.current);
      labelReconcilerRef.current?.cancelBatch();
    };

    // Track the open search popup during Leaflet's CSS zoom transition.
    const startZoomTrackLoop = () => {
      clearTimeout(labelTimerRef.current);
      labelReconcilerRef.current?.cancelBatch();
      if (!searchPopupRef.current && !searchChipRef.current) return;
      if (zoomTrackRafRef.current) cancelAnimationFrame(zoomTrackRafRef.current);
      const tick = () => {
        syncSearchPopupPosition();
        zoomTrackRafRef.current = requestAnimationFrame(tick);
      };
      zoomTrackRafRef.current = requestAnimationFrame(tick);
    };

    const stopZoomTrackLoop = () => {
      labelZoomTargetRef.current = null;
      labelLayer.classList.remove('cane-labels-zooming');
      syncLabelPositions();
      if (zoomTrackRafRef.current) {
        cancelAnimationFrame(zoomTrackRafRef.current);
        zoomTrackRafRef.current = 0;
      }
      syncSearchPopupPosition();
      scheduleLabelRefresh();
      if (import.meta.env.DEV) markMapGestureEnd(map, tileLayerRef.current);
    };

    const handleMoveEnd = () => {
      scheduleLabelRefresh();
      if (import.meta.env.DEV) markMapGestureEnd(map, tileLayerRef.current);
    };

    const stopPerfObserver = import.meta.env.DEV ? initMapPerfObserver() : () => {};

    map.on('move zoom viewreset', syncSearchPopupPosition);
    map.on('move viewreset', syncLabelPositions);
    map.on('movestart', handleMoveStart);
    map.on('zoomstart', startZoomTrackLoop);
    map.on('zoomanim', animateLabelsZoom);
    map.on('zoomend', stopZoomTrackLoop);
    map.on('moveend', handleMoveEnd);

    // Cover all angles during rotation, then keep only the bounds needed at the settled heading.
    const syncCanvasSize = () => {
      const vp = mapViewportRef.current;
      const mc = mapContainerRef.current;
      if (!vp || !mc) return;
      const vw = vp.clientWidth;
      const vh = vp.clientHeight;
      if (vw === 0 || vh === 0) return;

      const diag = rotationCanvasExpandedRef.current
        ? Math.ceil(Math.hypot(vw, vh)) + 48
        : 0;
      const radians = (bearingRef.current * Math.PI) / 180;
      const cos = Math.abs(Math.cos(radians));
      const sin = Math.abs(Math.sin(radians));
      const padding = bearingRef.current ? 8 : 0;
      const width = diag || Math.ceil(vw * cos + vh * sin) + padding;
      const height = diag || Math.ceil(vw * sin + vh * cos) + padding;
      const left = Math.round((vw - width) / 2);
      const top = Math.round((vh - height) / 2);
      if (
        mc.style.width === `${width}px` && mc.style.height === `${height}px` &&
        mc.style.left === `${left}px` && mc.style.top === `${top}px`
      ) return;

      mc.style.width = `${width}px`;
      mc.style.height = `${height}px`;
      mc.style.left = `${left}px`;
      mc.style.top = `${top}px`;

      setCanvasBox((prev) =>
        prev?.width === width && prev.height === height &&
        prev.left === left && prev.top === top
          ? prev
          : { width, height, left, top }
      );

      // Keep the same geographic center when expanding or shrinking the canvas.
      map.invalidateSize({ pan: true, animate: false });
      syncLabelPositions();
      syncSearchPopupPosition();
      scheduleLabelRefresh();
    };

    syncCanvasSizeRef.current = syncCanvasSize;
    syncCanvasSize();

    let resizeTimer = 0;
    const resizeObserver = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(syncCanvasSize, 90);
    });
    resizeObserver.observe(mapViewportRef.current);

    return () => {
      stopPerfObserver();
      labelReconcilerRef.current?.cancelBatch();
      if (rotAnimFrameRef.current) cancelAnimationFrame(rotAnimFrameRef.current);
      if (zoomTrackRafRef.current) cancelAnimationFrame(zoomTrackRafRef.current);
      clearTimeout(labelTimerRef.current);
      clearTimeout(pulseTimerRef.current);
      clearTimeout(resizeTimer);
      syncCanvasSizeRef.current = null;
      resizeObserver.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      if (mapViewGetterRef) mapViewGetterRef.current = null;
      lotLayersRef.current = new Map();
      haloLayersRef.current = new Map();
      centroidMarkersRef.current = new Map();
      centroidCacheRef.current.clear();
      kmlLayersRef.current = new Map();
      labelZoomTargetRef.current = null;
      labelLayer.classList.remove('cane-labels-zooming');
      labelLayer.replaceChildren();
      activeLabelsRef.current.clear();
    };
  }, [scheduleLabelRefresh, syncLabelPositions, syncSearchPopupPosition]);

  // ---- Right-Click + Drag (or Alt + Left-Drag) 2D Map Rotation -------------------
  const handleViewportMouseDown = useCallback(
    (e) => {
      const isRightClick = e.button === 2;
      const isAltLeftClick = e.button === 0 && e.altKey;
      if (!isRightClick && !isAltLeftClick) return;

      const startX = e.clientX;
      const startY = e.clientY;
      let startBearing = bearingRef.current;
      let draggingRotation = false;
      let nextBearing = startBearing;
      let raf = 0;

      const onMouseMove = (moveEvt) => {
        const dx = moveEvt.clientX - startX;
        const dy = moveEvt.clientY - startY;

        if (!draggingRotation && Math.hypot(dx, dy) > 4) {
          cancelBearingAnimation();
          startBearing = bearingRef.current;
          draggingRotation = true;
          suppressContextMenuRef.current = true;
          setIsRotatingMap(true);
        }

        if (!draggingRotation) return;

        nextBearing = (((startBearing + dx * 0.45) % 360) + 360) % 360;

        if (!raf) {
          raf = requestAnimationFrame(() => {
            raf = 0;
            applyLiveRotationDom(nextBearing);
            if (activePopupLotIdRef.current) {
              const lotObj = lots.find((l) => l.id === activePopupLotIdRef.current);
              if (lotObj) updatePopupPixelPosition(lotObj, { commit: false });
            }
          });
        }
      };

      const onMouseUp = () => {
        if (raf) cancelAnimationFrame(raf);
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);

        if (draggingRotation) {
          finishRotation(nextBearing);
          scheduleLabelRefresh();
          if (activePopupLotIdRef.current) {
            const lotObj = lots.find((l) => l.id === activePopupLotIdRef.current);
            if (lotObj) updatePopupPixelPosition(lotObj, { commit: true });
          }
          setTimeout(() => {
            suppressContextMenuRef.current = false;
          }, 80);
        }
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [applyLiveRotationDom, cancelBearingAnimation, finishRotation, lots, updatePopupPixelPosition, scheduleLabelRefresh]
  );

  // ---- Manual Compass Needle Drag & Click-to-Reset -------------------------------
  const handleCompassPointerDown = useCallback(
    (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const { pointerId } = e;
      e.currentTarget.setPointerCapture(pointerId);

      const startX = e.clientX;
      const startY = e.clientY;
      let startBearing = bearingRef.current;
      let draggedCompass = false;
      let nextBearing = startBearing;
      let raf = 0;

      const btnRect = compassBtnRef.current?.getBoundingClientRect();
      const centerX = btnRect ? btnRect.left + btnRect.width / 2 : startX;
      const centerY = btnRect ? btnRect.top + btnRect.height / 2 : startY;
      const startAngle =
        (Math.atan2(startY - centerY, startX - centerX) * 180) / Math.PI;

      const onMove = (moveEvt) => {
        if (moveEvt.pointerId !== pointerId) return;
        const dx = moveEvt.clientX - startX;
        const dy = moveEvt.clientY - startY;
        if (!draggedCompass && Math.hypot(dx, dy) > 3) {
          cancelBearingAnimation();
          startBearing = bearingRef.current;
          draggedCompass = true;
          setIsRotatingMap(true);
        }
        if (!draggedCompass) return;

        const distFromCenter = Math.hypot(
          moveEvt.clientX - centerX,
          moveEvt.clientY - centerY
        );
        if (distFromCenter > 14) {
          const curAngle =
            (Math.atan2(moveEvt.clientY - centerY, moveEvt.clientX - centerX) *
              180) /
            Math.PI;
          nextBearing =
            (((startBearing + (curAngle - startAngle)) % 360) + 360) % 360;
        } else {
          nextBearing = (((startBearing + dx * 0.8) % 360) + 360) % 360;
        }

        if (!raf) {
          raf = requestAnimationFrame(() => {
            raf = 0;
            applyLiveRotationDom(nextBearing);
          });
        }
      };

      const onEnd = (endEvt) => {
        if (endEvt.pointerId !== pointerId) return;
        if (raf) cancelAnimationFrame(raf);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);

        if (!draggedCompass && endEvt.type === 'pointerup') {
          animateBearingTo(0);
        } else if (draggedCompass) {
          finishRotation(nextBearing);
        }
        scheduleLabelRefresh();
        if (activePopupLotIdRef.current) {
          const lotObj = lots.find((l) => l.id === activePopupLotIdRef.current);
          if (lotObj) updatePopupPixelPosition(lotObj, { commit: true });
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    },
    [
      applyLiveRotationDom,
      animateBearingTo,
      cancelBearingAnimation,
      finishRotation,
      lots,
      updatePopupPixelPosition,
      scheduleLabelRefresh,
    ]
  );

  const rotateByStep = useCallback(
    (deltaDeg) => {
      const next = (((bearingRef.current || 0) + deltaDeg) % 360 + 360) % 360;
      animateBearingTo(next);
      setTimeout(() => {
        scheduleLabelRefresh();
      }, 180);
    },
    [animateBearingTo, scheduleLabelRefresh]
  );

  useEffect(() => {
    if (!isActive) return;
    const map = mapInstanceRef.current;
    if (!map) return;
    const timer = setTimeout(() => {
      map.invalidateSize({ pan: false });
      syncSearchPopupPosition();
      scheduleLabelRefresh();
    }, 50);
    return () => clearTimeout(timer);
  }, [isActive, scheduleLabelRefresh, syncSearchPopupPosition]);

  const showLotPopup = Boolean(activePopupLot && !isSplittingPlot && !multiSelectionSummary && mapMode === 'view' && !isMergeMode);
  const showMobileLot = isPhone && showLotPopup;
  const mobileLotExpanded = showMobileLot && expandedMobileLotId === activePopupLotId;
  const mobileLotId = showMobileLot ? activePopupLotId : null;

  React.useLayoutEffect(() => {
    if (!isActive) return;
    if (!showMobileLot) {
      const opener = mobileLotOpenerRef.current;
      mobileLotOpenerRef.current = null;
      if (!isPhone || !opener) return;
      const frame = requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const target = opener !== document.body && opener.getClientRects().length ? opener : sheetHandleRef.current;
        target?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(frame);
    }
    const sheet = mobileLotSheetRef.current;
    mobileLotOpenerRef.current ??= document.activeElement;
    sheet?.focus({ preventScroll: true });
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open], [aria-modal="true"]')) return;
      event.preventDefault();
      setActivePopupLotId(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [showMobileLot, isActive, isPhone]);

  React.useLayoutEffect(() => {
    setExpandedMobileLotId(null);
    if (!mobileLotId) mobileLotZoomRef.current = null;
  }, [mobileLotId]);

  useEffect(() => {
    if (!mobileLotId || !isActive) return;
    const frame = requestAnimationFrame(() => {
      const map = mapInstanceRef.current;
      const viewport = mapViewportRef.current?.getBoundingClientRect();
      const sheet = mobileLotSheetRef.current?.getBoundingClientRect();
      const requested = mobileLotZoomRef.current?.id === mobileLotId ? mobileLotZoomRef.current : null;
      const bounds = lotLayersRef.current.get(mobileLotId)?.bounds ?? requested?.bounds;
      if (!map || !viewport || !sheet || !bounds?.isValid()) return;
      const toolbarBottom = Math.max(
        viewport.top,
        toolbarActionsRef.current?.getBoundingClientRect().bottom ?? 0,
        toolbarChipsRef.current?.getBoundingClientRect().bottom ?? 0
      );
      const visibleTop = Math.min(toolbarBottom, sheet.top);
      const screenOffset = (viewport.top + viewport.bottom - visibleTop - sheet.top) / 2;
      const zoom = requested?.zoom ?? map.getZoom();
      mobileLotZoomRef.current = null;
      const bearing = (bearingRef.current * Math.PI) / 180;
      const target = map.project(bounds.getCenter(), zoom).add(
        L.point(screenOffset * Math.sin(bearing), screenOffset * Math.cos(bearing))
      );
      map.setView(map.unproject(target, zoom), zoom, { animate: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [isActive, mobileLotId, mobileLotFocusRequest]);

  useEffect(() => {
    if (!isPhone && activePopupLot && mapMode === 'view') {
      updatePopupPixelPosition(activePopupLot);
    }
  }, [activePopupLot, isPhone, mapMode, updatePopupPixelPosition]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (isPhone || !map || !activePopupLot || mapMode !== 'view') return;

    let raf = 0;
    const syncLive = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        updatePopupPixelPosition(activePopupLot, { commit: false });
      });
    };
    const syncFinal = () => updatePopupPixelPosition(activePopupLot);

    map.on('move', syncLive);
    map.on('zoom', syncLive);
    map.on('moveend', syncFinal);
    map.on('zoomend', syncFinal);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      map.off('move', syncLive);
      map.off('zoom', syncLive);
      map.off('moveend', syncFinal);
      map.off('zoomend', syncFinal);
    };
  }, [activePopupLot, isPhone, mapMode, updatePopupPixelPosition]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const config = BASEMAPS[basemapKey] || BASEMAPS.googleSat;

    // Keep the previous basemap on screen until the new one has painted, so the
    // map never shows the empty container background during a switch.
    const prevBackdrop = backdropTileLayerRef.current;
    const prevTile = tileLayerRef.current;
    const prevOverlay = labelOverlayRef.current;

    let nextBackdrop = null;
    if (ENABLE_LOW_RES_BACKDROP) {
      nextBackdrop = L.tileLayer(config.url, {
        subdomains: config.subdomains || 'abc',
        tileSize: 1024,
        zoomOffset: -2,
        detectRetina: false,
        maxNativeZoom: config.maxNativeZoom,
        maxZoom: config.maxZoom,
        updateWhenIdle: L.Browser.mobile,
        updateWhenZooming: false,
        keepBuffer: 4,
        zIndex: 1,
        className: 'cane-backdrop-tile-layer',
      }).addTo(map);
    }

    const nextTile = L.tileLayer(config.url, {
      attribution: config.attribution,
      subdomains: config.subdomains || 'abc',
      detectRetina: false,
      maxNativeZoom: config.maxNativeZoom,
      maxZoom: config.maxZoom,
      // Load the approaching desktop tiles during a drag; touch still waits for the gesture to end.
      updateWhenIdle: L.Browser.mobile,
      updateWhenZooming: false,
      keepBuffer: 8,
      zIndex: 2,
    }).addTo(map);

    let nextOverlay = null;
    if (config.overlayUrl) {
      nextOverlay = L.tileLayer(config.overlayUrl, {
        maxNativeZoom: config.maxNativeZoom || 19,
        maxZoom: config.maxZoom || 22,
        pane: 'overlayPane',
        updateWhenIdle: true,
        updateWhenZooming: false,
        keepBuffer: 4,
      }).addTo(map);
    }

    backdropTileLayerRef.current = nextBackdrop;
    tileLayerRef.current = nextTile;
    labelOverlayRef.current = nextOverlay;

    let handoffDone = false;
    let fallbackTimer = 0;
    const finishHandoff = () => {
      if (handoffDone) return;
      handoffDone = true;
      clearTimeout(fallbackTimer);
      if (prevBackdrop && map.hasLayer(prevBackdrop)) map.removeLayer(prevBackdrop);
      if (prevTile && map.hasLayer(prevTile)) map.removeLayer(prevTile);
      if (prevOverlay && map.hasLayer(prevOverlay)) map.removeLayer(prevOverlay);
    };
    nextTile.once('load', finishHandoff);
    fallbackTimer = setTimeout(finishHandoff, 1500);

    // If the basemap changes again (or the map unmounts) mid-handoff, drop the stale layers now.
    return () => {
      finishHandoff();
    };
  }, [basemapKey]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const handleMapClick = (e) => {
      if (mapMode === 'view') {
        if (reportSelectionModeRef.current) return;
        setActivePopupLotId(null);
        setActiveKmlFeature(null);
        clearMultiSelection();
      } else if (mapMode === 'draw' || mapMode === 'edit' || mapMode === 'cut') {
        const pt = [
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6)),
        ];
        setDraftCoords((prev) => [...prev, pt]);
      }
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [mapMode, clearMultiSelection]);

  // ---- Registered planter lots ---------------------------------------------------
  const syncLowZoomActivePolygons = useCallback(() => {
    const map = mapInstanceRef.current;
    const activeGroup = lowZoomActiveGroupRef.current;
    if (!map || !activeGroup) return;

    activeGroup.clearLayers();
    if (map.getZoom() >= ZOOM_MARKER_THRESHOLD) return;

    const sel = {
      ...selectionRef.current,
      isHighZoom: isHighZoomRef.current,
      treeHoveredSet: treeHoveredLotIdsRef.current,
      pulsedSet: pulsedLotIdsRef.current,
    };

    const activeIds = new Set();
    if (sel.popupId != null) activeIds.add(sel.popupId);
    if (sel.editingLotId != null) activeIds.add(sel.editingLotId);
    if (sel.cuttingLotId != null) activeIds.add(sel.cuttingLotId);
    if (sel.multiLotSet) sel.multiLotSet.forEach((id) => activeIds.add(id));
    if (sel.isMergeMode && sel.mergeSet) sel.mergeSet.forEach((id) => activeIds.add(id));
    if (activeIds.size === 0) return;

    const holesMap = getSavedHolesMap();
    const hiddenSet = hiddenLotSetRef.current;
    const haloColor = haloColorRef.current;
    const smoothFactor = lowZoomSmoothFactor(map.getZoom());

    activeIds.forEach((lotId) => {
      if (hiddenSet.has(lotId)) return;
      const entry = lotLayersRef.current.get(lotId);
      if (!entry) return;
      const { lot, rings } = entry;
      const lotHoles = lot.holes ?? holesMap[String(lotId)] ?? [];
      const latLngs = ringsToLatLngsWithHoles(rings, lotHoles);
      const { style, highlighted } = getLotStyle(lot, sel);
      const hStyle = getHaloStyle(haloColor, highlighted, sel.isHighZoom);

      L.polygon(latLngs, {
        ...hStyle,
        interactive: false,
        smoothFactor,
        renderer: map.options.renderer,
      }).addTo(activeGroup);

      L.polygon(latLngs, {
        ...style,
        interactive: false,
        smoothFactor,
        renderer: map.options.renderer,
      }).addTo(activeGroup);
    });
  }, []);
  syncLowZoomActivePolygonsRef.current = syncLowZoomActivePolygons;

  const restyleLots = useCallback(() => {
    const sel = {
      ...selectionRef.current,
      isHighZoom: isHighZoomRef.current,
      treeHoveredSet: treeHoveredLotIdsRef.current,
      pulsedSet: pulsedLotIdsRef.current,
    };
    const haloColor = haloColorRef.current;
    const polyGroup = polygonsGroupRef.current;
    const haloMap = haloLayersRef.current;
    const markerGroup = centroidMarkersGroupRef.current;
    const markerMap = centroidMarkersRef.current;

    lotLayersRef.current.forEach((entry, id) => {
      const { style, highlighted } = getLotStyle(entry.lot, sel);
      const key = styleKey(style);
      if (key !== entry.key) {
        entry.layer.setStyle(style);
        entry.key = key;
        if (highlighted && polyGroup?.hasLayer(entry.layer)) {
          entry.layer.bringToFront();
        }
      }

      const haloEntry = haloMap.get(id);
      if (haloEntry) {
        const hStyle = getHaloStyle(haloColor, highlighted, sel.isHighZoom);
        const hKey = haloStyleKey(hStyle);
        if (hKey !== haloEntry.key) {
          haloEntry.layer.setStyle(hStyle);
          haloEntry.key = hKey;
        }
      }

      const markerEntry = markerMap.get(id);
      if (markerEntry) {
        const mStyle = getCentroidMarkerStyle(style, highlighted);
        const mKey = centroidMarkerStyleKey(mStyle);
        if (mKey !== markerEntry.key) {
          markerEntry.marker.setStyle(mStyle);
          markerEntry.key = mKey;
          if (highlighted && markerGroup?.hasLayer(markerEntry.marker)) {
            markerEntry.marker.bringToFront();
          }
        }
      }
    });

    syncLowZoomActivePolygonsRef.current?.();
  }, []);
  restyleLotsRef.current = restyleLots;

  const flashSvgRef = useRef({ map: null, renderer: null });
  useEffect(() => {
    if (!subscribeRemoteFlash) return undefined;
    const activeFlashes = new Set();

    const clearOne = (entry) => {
      if (entry.timer) clearTimeout(entry.timer);
      try {
        if (entry.layer && entry.map?.hasLayer?.(entry.layer)) {
          entry.layer.remove();
        }
      } catch {
        // Ignore teardown races if the map was already removed.
      }
      activeFlashes.delete(entry);
    };

    const unsubscribe = subscribeRemoteFlash((lotIds) => {
      if (
        typeof window === 'undefined' ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ) {
        return;
      }
      const map = mapInstanceRef.current;
      if (!map) return;

      let svgRenderer =
        flashSvgRef.current.map === map ? flashSvgRef.current.renderer : null;
      if (!svgRenderer) {
        svgRenderer = L.svg({ padding: 0.1 });
        flashSvgRef.current = { map, renderer: svgRenderer };
      }

      const showPolygons = map.getZoom() >= ZOOM_MARKER_THRESHOLD;

      for (const rawId of lotIds) {
        const layerEntry = lotLayersRef.current.get(rawId);
        const markerEntry = centroidMarkersRef.current.get(rawId);
        const lot = layerEntry?.lot || markerEntry?.lot;
        if (!lot) continue;

        const statusFill = getStatusColors(lot).map.fill;
        let flashLayer = null;

        if (showPolygons && layerEntry?.layer) {
          const latLngs = layerEntry.layer.getLatLngs?.();
          if (latLngs && latLngs.length > 0) {
            flashLayer = L.polygon(latLngs, {
              renderer: svgRenderer,
              color: statusFill,
              fillColor: statusFill,
              weight: 3,
              opacity: 1,
              fillOpacity: 0.45,
              interactive: false,
              className: 'cr-map-remote-flash',
            });
          }
        } else if (markerEntry?.marker) {
          const latLng = markerEntry.marker.getLatLng?.();
          if (latLng) {
            flashLayer = L.circleMarker(latLng, {
              renderer: svgRenderer,
              radius: 13,
              color: statusFill,
              fillColor: statusFill,
              weight: 2.5,
              opacity: 1,
              fillOpacity: 0.45,
              interactive: false,
              className: 'cr-map-remote-flash',
            });
          }
        }

        if (!flashLayer) continue;
        flashLayer.addTo(map);
        const flashEntry = { map, layer: flashLayer, timer: null };
        flashEntry.timer = setTimeout(() => clearOne(flashEntry), 1250);
        activeFlashes.add(flashEntry);
      }
    });

    return () => {
      unsubscribe();
      for (const entry of Array.from(activeFlashes)) {
        clearOne(entry);
      }
      flashSvgRef.current = { map: null, renderer: null };
    };
  }, [subscribeRemoteFlash]);

  const mapModeRef = useRef(mapMode);
  mapModeRef.current = mapMode;
  const focusPolygonWithPopupOffsetRef = useRef(focusPolygonWithPopupOffset);
  focusPolygonWithPopupOffsetRef.current = focusPolygonWithPopupOffset;
  const toggleLotInMultiSelectionRef = useRef(toggleLotInMultiSelection);
  toggleLotInMultiSelectionRef.current = toggleLotInMultiSelection;
  const containerPtToViewportPtRef = useRef(containerPtToViewportPt);
  containerPtToViewportPtRef.current = containerPtToViewportPt;
  const scheduleLabelRefreshRef = useRef(scheduleLabelRefresh);
  scheduleLabelRefreshRef.current = scheduleLabelRefresh;
  const isEditingMapMode = mapMode === 'edit';

  useEffect(() => {
    const polyStart = import.meta.env.DEV ? performance.now() : 0;
    const map = mapInstanceRef.current;
    const group = polygonsGroupRef.current;
    if (!map || !group) return;

    const layerMap = lotLayersRef.current;
    const holesMap = getSavedHolesMap();
    const hiddenSet = hiddenLotSetRef.current;
    const currentZoom = map.getZoom();
    const isHighZoom = currentZoom >= ZOOM_DETAIL_THRESHOLD;
    isHighZoomRef.current = isHighZoom;
    const currentSel = {
      ...selectionRef.current,
      isHighZoom,
      treeHoveredSet: treeHoveredLotIdsRef.current,
      pulsedSet: pulsedLotIdsRef.current,
    };

    const handlePolygonMouseOver = (lot) => {
      if (mapModeRef.current !== 'view') return;
      hoveredLotIdRef.current = lot.id;
    };
    const handlePolygonMouseOut = (lotId) => {
      if (hoveredLotIdRef.current === lotId) hoveredLotIdRef.current = null;
    };
    const handlePolygonClick = (lot, e) => {
      if (mapModeRef.current !== 'view') return;
      L.DomEvent.stopPropagation(e);
      if (isMergeModeRef.current) {
        if (onSelectLotRef.current) onSelectLotRef.current(lot);
        return;
      }
      const orig = e.originalEvent;
      if (reportSelectionModeRef.current || (orig && (orig.ctrlKey || orig.metaKey || orig.shiftKey))) {
        toggleLotInMultiSelectionRef.current(lot);
        return;
      }
      focusPolygonWithPopupOffsetRef.current(lot);
    };

    reconcileLotPolygons({
      lots,
      group,
      layerMap,
      isEditingMapMode,
      editingLotId,
      holesMap,
      hiddenLotSet: hiddenSet,
      selection: currentSel,
      getLotRings,
      getRingsBounds,
      ringsToLatLngsWithHoles,
      getLotStyle,
      styleKey,
      zoom: currentZoom,
      onPolygonMouseOver: handlePolygonMouseOver,
      onPolygonMouseOut: handlePolygonMouseOut,
      onPolygonClick: handlePolygonClick,
    });

    // Diff-reconcile non-interactive halo outlines (rendered beneath polygons) and
    // low-zoom (<13) centroid circle markers on the shared canvas renderer.
    const haloGroup = haloGroupRef.current;
    const haloMap = haloLayersRef.current;
    const markerGroup = centroidMarkersGroupRef.current;
    const markerMap = centroidMarkersRef.current;
    const haloColor = haloColorRef.current;
    const smoothFactor = lowZoomSmoothFactor(currentZoom);

    if (haloGroup && markerGroup) {
      layerMap.forEach((entry, lotId) => {
        const { lot, rings, geomKey } = entry;
        const lotHoles = lot.holes ?? holesMap[String(lotId)] ?? [];
        const isHidden = hiddenSet.has(lotId);
        const { style, highlighted } = getLotStyle(lot, currentSel);

        // 1. Halo outline layer (interactive: false, drawn beneath polygon)
        const hStyle = getHaloStyle(haloColor, highlighted, isHighZoom);
        const hKey = haloStyleKey(hStyle);
        const existingHalo = haloMap.get(lotId);
        if (existingHalo) {
          if (existingHalo.geomKey !== geomKey) {
            existingHalo.layer.setLatLngs(ringsToLatLngsWithHoles(rings, lotHoles));
            existingHalo.geomKey = geomKey;
          }
          if (existingHalo.key !== hKey) {
            existingHalo.layer.setStyle(hStyle);
            existingHalo.key = hKey;
          }
          const inHaloGroup = haloGroup.hasLayer(existingHalo.layer);
          if (isHidden && inHaloGroup) haloGroup.removeLayer(existingHalo.layer);
          else if (!isHidden && !inHaloGroup) existingHalo.layer.addTo(haloGroup);
        } else {
          const haloPoly = L.polygon(ringsToLatLngsWithHoles(rings, lotHoles), {
            ...hStyle,
            interactive: false,
            smoothFactor,
            renderer: map.options.renderer,
          });
          if (!isHidden) haloPoly.addTo(haloGroup);
          haloMap.set(lotId, { layer: haloPoly, geomKey, key: hKey });
        }

        // 2. Low-zoom centroid circle marker (Leaflet [lat, lng], cached without mutating lot)
        const centroid = getCachedLotCentroid(lot, rings, geomKey, centroidCacheRef.current);
        if (centroid) {
          const mStyle = getCentroidMarkerStyle(style, highlighted);
          const mKey = centroidMarkerStyleKey(mStyle);
          const existingMarker = markerMap.get(lotId);
          if (existingMarker) {
            existingMarker.lot = lot;
            if (existingMarker.geomKey !== geomKey) {
              existingMarker.marker.setLatLng(centroid);
              existingMarker.geomKey = geomKey;
            }
            if (existingMarker.key !== mKey) {
              existingMarker.marker.setStyle(mStyle);
              existingMarker.key = mKey;
            }
            const inMarkerGroup = markerGroup.hasLayer(existingMarker.marker);
            if (isHidden && inMarkerGroup) markerGroup.removeLayer(existingMarker.marker);
            else if (!isHidden && !inMarkerGroup) existingMarker.marker.addTo(markerGroup);
          } else {
            const marker = L.circleMarker(centroid, {
              ...mStyle,
              renderer: map.options.renderer,
            });
            marker.on('mouseover', (event) => {
              const current = layerMap.get(lotId)?.lot;
              if (current) handlePolygonMouseOver(current, event);
            });
            marker.on('mouseout', () => {
              handlePolygonMouseOut(lotId);
            });
            marker.on('click', (event) => {
              const current = layerMap.get(lotId)?.lot;
              if (current) handlePolygonClick(current, event);
            });
            if (!isHidden) marker.addTo(markerGroup);
            markerMap.set(lotId, { marker, lot, geomKey, key: mKey });
          }
        }
      });

      haloMap.forEach((entry, id) => {
        if (!layerMap.has(id)) {
          if (haloGroup.hasLayer(entry.layer)) haloGroup.removeLayer(entry.layer);
          haloMap.delete(id);
        }
      });
      markerMap.forEach((entry, id) => {
        if (!layerMap.has(id)) {
          if (markerGroup.hasLayer(entry.marker)) markerGroup.removeLayer(entry.marker);
          markerMap.delete(id);
        }
      });
    }

    const labeledLots = [];
    layerMap.forEach((entry) => labeledLots.push(entry.lot));
    labelItemsRef.current.lots = buildLotLabelModels(
      labeledLots,
      (lot) => layerMap.get(lot.id)?.rings,
      lotLabelCacheRef.current
    );
    if (import.meta.env.DEV) {
      recordPolygonBuild(performance.now() - polyStart, group.getLayers().length);
    }
    syncLowZoomActivePolygonsRef.current?.();
    scheduleLabelRefreshRef.current();
  }, [lots, isEditingMapMode, editingLotId, holesTick]);

  // Switch between low-zoom markers and full polygons/halos only when crossing
  // ZOOM_MARKER_THRESHOLD, scale stroke/halo via setStyle across ZOOM_DETAIL_THRESHOLD,
  // and re-simplify outlines only when crossing a smoothFactor zoom bucket.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return undefined;
    let lastBelowThreshold = null;
    let lastHighZoom = map.getZoom() >= ZOOM_DETAIL_THRESHOLD;
    let lastFactor = lowZoomSmoothFactor(map.getZoom());

    const syncZoomLayers = () => {
      const zoom = map.getZoom();
      const belowThreshold = zoom < ZOOM_MARKER_THRESHOLD;
      if (belowThreshold !== lastBelowThreshold) {
        lastBelowThreshold = belowThreshold;
        const markerGroup = centroidMarkersGroupRef.current;
        const polyGroup = polygonsGroupRef.current;
        const haloGroup = haloGroupRef.current;

        if (belowThreshold) {
          if (polyGroup && map.hasLayer(polyGroup)) map.removeLayer(polyGroup);
          if (haloGroup && map.hasLayer(haloGroup)) map.removeLayer(haloGroup);
          if (markerGroup && !map.hasLayer(markerGroup)) markerGroup.addTo(map);
        } else {
          if (markerGroup && map.hasLayer(markerGroup)) map.removeLayer(markerGroup);
          if (haloGroup && !map.hasLayer(haloGroup)) haloGroup.addTo(map);
          if (polyGroup && !map.hasLayer(polyGroup)) polyGroup.addTo(map);
        }
        syncLowZoomActivePolygonsRef.current?.();
      }

      const highZoom = zoom >= ZOOM_DETAIL_THRESHOLD;
      if (highZoom !== lastHighZoom) {
        lastHighZoom = highZoom;
        isHighZoomRef.current = highZoom;
        restyleLotsRef.current?.();
      }

      const factor = lowZoomSmoothFactor(zoom);
      if (factor !== lastFactor) {
        lastFactor = factor;
        lotLayersRef.current.forEach((entry) => {
          entry.layer.options.smoothFactor = factor;
          if (!belowThreshold) entry.layer.redraw();
        });
        haloLayersRef.current.forEach((entry) => {
          entry.layer.options.smoothFactor = factor;
          if (!belowThreshold) entry.layer.redraw();
        });
      }
    };
    syncZoomLayers();
    map.on('zoomend', syncZoomLayers);
    return () => map.off('zoomend', syncZoomLayers);
  }, []);

  // Update theme- and basemap-driven halo colors via setStyle (no layer rebuild).
  useEffect(() => {
    const syncHaloTheme = () => {
      const nextColor = resolveMapHaloColor(basemapKey);
      if (nextColor !== haloColorRef.current) {
        haloColorRef.current = nextColor;
        restyleLots();
      }
    };
    syncHaloTheme();
    if (typeof MutationObserver === 'undefined' || !document.documentElement) return undefined;
    const observer = new MutationObserver(syncHaloTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [basemapKey, restyleLots]);

  useEffect(() => {
    restyleLots();
    scheduleLabelRefresh();
  }, [activePopupLotId, mergeSet, multiLotSet, isMergeMode, mapMode, editingLotId, cuttingLotId, isSplittingPlot, restyleLots, scheduleLabelRefresh]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !canUseTodayMapping || !highlightedLots?.length) return;

    const paneName = 'todays-mapping-highlight';
    const pane = map.getPane(paneName) ?? map.createPane(paneName);
    pane.style.zIndex = '425';
    pane.style.pointerEvents = 'none';
    const group = L.layerGroup().addTo(map);

    for (const lot of highlightedLots) {
      L.polygon(ringsToLatLngsWithHoles(getLotRings(lot, 0), lot.holes ?? []), {
        pane: paneName, interactive: false, color: '#7dd3fc', weight: 4,
        fillColor: '#0284c7', fillOpacity: 0.24, dashArray: '8 5',
      }).addTo(group);
    }

    return () => group.remove();
  }, [canUseTodayMapping, highlightedLots]);

  useEffect(() => {
    const group = polygonsGroupRef.current;
    const haloGroup = haloGroupRef.current;
    const markerGroup = centroidMarkersGroupRef.current;
    if (!group) return;
    lotLayersRef.current.forEach((entry, id) => {
      const shouldHide = hiddenLotSet.has(id);
      const isOnMap = group.hasLayer(entry.layer);
      if (shouldHide && isOnMap) {
        group.removeLayer(entry.layer);
      } else if (!shouldHide && !isOnMap) {
        entry.layer.addTo(group);
      }

      const haloEntry = haloLayersRef.current.get(id);
      if (haloGroup && haloEntry) {
        const isHaloOn = haloGroup.hasLayer(haloEntry.layer);
        if (shouldHide && isHaloOn) haloGroup.removeLayer(haloEntry.layer);
        else if (!shouldHide && !isHaloOn) haloEntry.layer.addTo(haloGroup);
      }

      const markerEntry = centroidMarkersRef.current.get(id);
      if (markerGroup && markerEntry) {
        const isMarkerOn = markerGroup.hasLayer(markerEntry.marker);
        if (shouldHide && isMarkerOn) markerGroup.removeLayer(markerEntry.marker);
        else if (!shouldHide && !isMarkerOn) markerEntry.marker.addTo(markerGroup);
      }
    });
    syncLowZoomActivePolygonsRef.current?.();
    scheduleLabelRefresh();
  }, [hiddenLotSet, scheduleLabelRefresh]);

  // ---- Imported KML / GeoJSON features -------------------------------------------
  const restyleKmlLayers = useCallback(() => {
    const activeId = activeKmlIdRef.current;
    const mSet = multiKmlSetRef.current;
    kmlLayersRef.current.forEach((entry, id) => {
      const isMulti = mSet.has(id);
      const isActive = activeId === id;
      const nextStyle = getKmlStyle(isActive, isMulti);
      const nextKey = styleKey(nextStyle);
      if (entry.key !== nextKey) {
        entry.layer.setStyle(nextStyle);
        entry.key = nextKey;
        if ((isActive || isMulti) && kmlGroupRef.current?.hasLayer(entry.layer)) {
          entry.layer.bringToFront();
        }
      }
    });
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const kmlGroup = kmlGroupRef.current;
    if (!map || !kmlGroup) return;

    kmlGroup.clearLayers();
    const layerMap = new Map();
    const labelItems = [];
    kmlLayersRef.current = layerMap;
    labelItemsRef.current.kml = labelItems;

    const feats = importedFeatures.filter(
      (f) => Array.isArray(f.coordinates) && f.coordinates.length >= 3
    );
    if (feats.length === 0) {
      setRenderProgress(null);
      scheduleLabelRefresh();
      return;
    }

    let cancelled = false;
    let timer = 0;
    let i = 0;

    const drawBatch = () => {
      if (cancelled) return;
      const end = Math.min(i + KML_DRAW_CHUNK, feats.length);
      for (; i < end; i++) {
        const feat = feats[i];
        const isMulti = multiKmlSetRef.current.has(feat.id);
        const isActive = activeKmlIdRef.current === feat.id;
        const initStyle = getKmlStyle(isActive, isMulti);
        const poly = L.polygon(feat.coordinates, initStyle);

        poly.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          if (isMergeModeRef.current) return;
          const orig = e.originalEvent;
          if (reportSelectionModeRef.current) {
            if (feat.type === 'polygon') toggleKmlInMultiSelection(feat);
            return;
          }
          if (orig && (orig.ctrlKey || orig.metaKey || orig.shiftKey)) {
            toggleKmlInMultiSelection(feat);
            return;
          }
          clearMultiSelection();
          setActivePopupLotId(null);
          setActiveKmlFeature(feat);
          lastClickedKmlIdRef.current = feat.id;
        });

        if (!hiddenKmlSetRef.current.has(feat.id)) {
          poly.addTo(kmlGroup);
        }
        layerMap.set(feat.id, { layer: poly, key: styleKey(initStyle) });
        labelItems.push(buildKmlLabelModel(feat));
      }

      if (i < feats.length) {
        setRenderProgress({ done: i, total: feats.length });
        timer = setTimeout(drawBatch, 0);
      } else {
        setRenderProgress(null);
        scheduleLabelRefresh();
      }
    };

    drawBatch();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [importedFeatures, toggleKmlInMultiSelection, clearMultiSelection, scheduleLabelRefresh]);

  useEffect(() => {
    restyleKmlLayers();
  }, [activeKmlFeature, multiKmlSet, restyleKmlLayers]);

  useEffect(() => {
    const kmlGroup = kmlGroupRef.current;
    if (!kmlGroup) return;
    kmlLayersRef.current.forEach((entry, id) => {
      const shouldHide = hiddenKmlSet.has(id);
      const isOnMap = kmlGroup.hasLayer(entry.layer);
      if (shouldHide && isOnMap) {
        kmlGroup.removeLayer(entry.layer);
      } else if (!shouldHide && !isOnMap) {
        entry.layer.addTo(kmlGroup);
      }
    });
    scheduleLabelRefresh();
  }, [hiddenKmlSet, scheduleLabelRefresh]);

  React.useLayoutEffect(() => {
    const map = mapInstanceRef.current;
    const pinGroup = searchPinGroupRef.current;
    if (!map || !pinGroup) return;

    pinGroup.clearLayers();
    searchAnchorRef.current = null;
    if (!searchedPin) {
      setIsSearchPopupOpen(false);
      return;
    }

    const pinLabel = searchedPin.planterName
      ? `${searchedPin.planterName} (${searchedPin.coordDisplay})`
      : `Searched coordinates ${searchedPin.coordDisplay}`;

    const pinHtml =
      '<div class="cane-search-pin-waves" aria-hidden="true">' +
      '<span class="cane-search-pin-wave cane-search-pin-wave-1"></span>' +
      '<span class="cane-search-pin-wave cane-search-pin-wave-2"></span>' +
      '<span class="cane-search-pin-wave cane-search-pin-wave-3"></span>' +
      '</div>' +
      '<div class="cane-search-pin-upright">' +
      '<div class="cane-search-pin-hit">' +
      '<svg class="cane-search-pin-svg" viewBox="0 0 27 34" width="27" height="34" aria-hidden="true" focusable="false">' +
      '<path d="M13.5 1.5C6.87 1.5 1.5 6.87 1.5 13.5c0 8.65 10.1 18 11.6 19.3a.6.6 0 0 0 .8 0C15.4 31.5 25.5 22.15 25.5 13.5 25.5 6.87 20.13 1.5 13.5 1.5Z" fill="var(--cr-search-pin-red)" stroke="var(--harvest-on-primary)" stroke-width="2" stroke-linejoin="round" />' +
      '<circle cx="13.5" cy="12.9" r="4.1" fill="var(--harvest-on-primary)" />' +
      '</svg>' +
      '</div>' +
      '</div>';

    // Leaflet L.marker expects [lat, lng] (GeoJSON uses [lng, lat]).
    // iconSize/iconAnchor [0, 0] locks the DOM origin onto the exact searched coordinate so
    // counter-rotation around transform-origin: 0 0 keeps the tip stationary at every bearing.
    const marker = L.marker([searchedPin.lat, searchedPin.lng], {
      icon: L.divIcon({
        className:
          'cane-search-pin' + (isMapToolActive ? ' cane-search-pin-passive' : ''),
        html: pinHtml,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      }),
      interactive: !isMapToolActive,
      keyboard: !isMapToolActive,
      zIndexOffset: isMapToolActive ? -200 : -100,
      alt: pinLabel,
    }).addTo(pinGroup);

    const markerEl = marker.getElement();
    const handlePinKeyDown = (event) => {
      if (isMapToolActive) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        setActivePopupLotId(null);
        setActiveKmlFeature(null);
        setIsSearchPopupOpen((open) => !open);
      }
    };

    if (markerEl) {
      if (isMapToolActive) {
        markerEl.removeAttribute('role');
        markerEl.removeAttribute('aria-label');
        markerEl.removeAttribute('aria-expanded');
      } else {
        markerEl.setAttribute('role', 'button');
        markerEl.setAttribute('aria-label', `${pinLabel}. Press Enter for details.`);
        markerEl.addEventListener('keydown', handlePinKeyDown);
      }
    }

    if (!isMapToolActive) {
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        setActivePopupLotId(null);
        setActiveKmlFeature(null);
        setIsSearchPopupOpen((open) => !open);
      });
    }

    searchAnchorRef.current = marker;
    const closeSearchPopup = () => setIsSearchPopupOpen(false);
    map.on('preclick', closeSearchPopup);
    syncSearchPopupPosition();

    return () => {
      map.off('preclick', closeSearchPopup);
      if (markerEl) {
        markerEl.removeEventListener('keydown', handlePinKeyDown);
      }
      pinGroup.removeLayer(marker);
      searchAnchorRef.current = null;
    };
  }, [searchedPin, isMapToolActive, syncSearchPopupPosition]);

  // ---- Draw / reshape editor (with rotation-aware vertex dragging) ---------------
  useEffect(() => {
    const map = mapInstanceRef.current;
    const editGroup = editLayerGroupRef.current;
    if (!map || !editGroup) return;

    editGroup.clearLayers();
    if (mapMode === 'view' || draftCoords.length === 0) return;

    const live = draftCoords.map((c) => [c[0], c[1]]);
    let shape = null;

    if (live.length >= 3) {
      shape = L.polygon(live, {
        color: '#34d399',
        weight: 3,
        dashArray: '6, 4',
        fillColor: '#10b981',
        fillOpacity: 0.35,
      }).addTo(editGroup);
    } else if (live.length === 2) {
      shape = L.polyline(live, {
        color: '#34d399',
        weight: 3,
        dashArray: '6, 4',
      }).addTo(editGroup);
    }

    const showMidpoints = live.length >= 3 && live.length <= MAX_MIDPOINT_HANDLES;

    live.forEach((pt, idx) => {
      const vertexIcon = L.divIcon({
        className: 'cane-vertex-handle',
        html:
          '<div title="Drag corner • Right-click to delete" style="' +
          'width:14px;height:14px;border-radius:9999px;background:#ffffff;' +
          'border:3px solid #059669;box-shadow:0 1px 4px rgba(0,0,0,0.6);cursor:grab;"></div>',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      });

      const marker = L.marker(pt, { icon: vertexIcon, draggable: true });

      marker.on('add', () => {
        if (marker.dragging && marker.dragging._draggable) {
          patchDraggableForRotation(marker.dragging._draggable, bearingRef);
        }
      });

      marker.on('drag', (e) => {
        const pos = e.target.getLatLng();
        live[idx] = [Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6))];
        if (shape) shape.setLatLngs(live);
      });

      marker.on('dragend', () => {
        setDraftCoords(live.map((c) => [c[0], c[1]]));
      });

      marker.on('contextmenu', (e) => {
        L.DomEvent.stopPropagation(e);
        setDraftCoords((prev) => {
          if (prev.length <= 3 && mapMode === 'edit') return prev;
          return prev.filter((_, i) => i !== idx);
        });
      });

      marker.addTo(editGroup);

      if (showMidpoints) {
        const nextPt = draftCoords[(idx + 1) % draftCoords.length];
        const midPt = [
          Number(((pt[0] + nextPt[0]) / 2).toFixed(6)),
          Number(((pt[1] + nextPt[1]) / 2).toFixed(6)),
        ];

        const midIcon = L.divIcon({
          className: 'cane-midpoint-handle',
          html:
            '<div title="Click or drag to insert a new corner" style="' +
            'width:12px;height:12px;border-radius:9999px;background:rgba(16,185,129,0.9);' +
            'border:2px solid #ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.5);cursor:pointer;"></div>',
          iconSize: [12, 12],
          iconAnchor: [6, 6],
        });

        const midMarker = L.marker(midPt, { icon: midIcon, draggable: true });

        midMarker.on('add', () => {
          if (midMarker.dragging && midMarker.dragging._draggable) {
            patchDraggableForRotation(midMarker.dragging._draggable, bearingRef);
          }
        });

        midMarker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          setDraftCoords((prev) => {
            const copy = [...prev];
            copy.splice(idx + 1, 0, midPt);
            return copy;
          });
        });

        midMarker.on('dragend', (e) => {
          const pos = e.target.getLatLng();
          const newPt = [
            Number(pos.lat.toFixed(6)),
            Number(pos.lng.toFixed(6)),
          ];
          setDraftCoords((prev) => {
            const copy = [...prev];
            copy.splice(idx + 1, 0, newPt);
            return copy;
          });
        });

        midMarker.addTo(editGroup);
      }
    });
  }, [mapMode, draftCoords]);

  const handleCoordinateSearch = (e) => {
    e.preventDefault();
    setCoordError('');
    const q = coordQuery.trim();
    if (!q) return;

    const map = mapInstanceRef.current;

    const parsedCoord = parseCoordinateInput(q);
    if (parsedCoord) {
      // pointInRing and Leaflet flyTo expect [lat, lng] (GeoJSON uses [lng, lat]).
      const containingLot =
        lots.find((l, i) =>
          getLotRings(l, i).some((ring) =>
            pointInRing([parsedCoord.lat, parsedCoord.lng], ring)
          )
        ) || null;

      setActivePopupLotId(null);
      setActiveKmlFeature(null);
      setIsSearchPopupOpen(false);
      setCopiedSearchPin(false);
      setSearchedPin({
        ...parsedCoord,
        coordDisplay: q,
        planterName: null,
        isCoordSearch: true,
        containingLot,
        pinNonce: Date.now(),
      });

      if (map) {
        map.flyTo([parsedCoord.lat, parsedCoord.lng], 18, {
          animate: true,
          duration: 0.6,
        });
      }
      return;
    }

    const matchedLot = lots.find(
      (l) =>
        l.id.toLowerCase().includes(q.toLowerCase()) ||
        l.planter.toLowerCase().includes(q.toLowerCase()) ||
        l.hacienda.toLowerCase().includes(q.toLowerCase()) ||
        String(l.coordText || '').toLowerCase().includes(q.toLowerCase())
    );
    if (matchedLot) {
      const lat = Number(matchedLot.latitude);
      const lng = Number(matchedLot.longitude);
      setIsSearchPopupOpen(false);
      setCopiedSearchPin(false);
      setSearchedPin({
        lat,
        lng,
        coordDisplay: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        planterName: matchedLot.planter || matchedLot.id,
        isCoordSearch: false,
        containingLot: matchedLot,
        pinNonce: Date.now(),
      });
      focusPolygonWithPopupOffset(matchedLot);
      return;
    }

    const matchedKml = importedFeatures.find((f) =>
      f.name.toLowerCase().includes(q.toLowerCase())
    );
    if (matchedKml) {
      const lat = Number(matchedKml.latitude);
      const lng = Number(matchedKml.longitude);
      setIsSearchPopupOpen(false);
      setCopiedSearchPin(false);
      setSearchedPin({
        lat,
        lng,
        coordDisplay: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        planterName: matchedKml.name || null,
        isCoordSearch: false,
        containingLot: null,
        pinNonce: Date.now(),
      });
      focusKmlFeature(matchedKml);
      return;
    }

    setCoordError(
      'Could not find that coordinate or lot. Enter Lat, Lng like "10.82082, 123.01053" or a Planter/Lot ID.'
    );
  };

  const handleKmlOrGeoJsonUpload = (e) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      validateMapImportFile(file);
    } catch (error) {
      input.value = '';
      alert(error.message);
      return;
    }

    setImportStatus({ phase: 'reading', name: file.name });

    const reader = new FileReader();
    reader.onerror = () => {
      setImportStatus(null);
      input.value = '';
      alert('Could not read that file.');
    };
    reader.onload = (event) => {
      setImportStatus({ phase: 'parsing', name: file.name });

      setTimeout(() => {
        try {
          const text = String(event.target.result || '');
          const isKml =
            file.name.toLowerCase().endsWith('.kml') ||
            text.trim().startsWith('<?xml') ||
            text.includes('<kml');

          const parsedFeatures = isKml
            ? parseKmlDocument(text, file.name)
            : parseGeoJsonDocument(text, file.name);

          if (parsedFeatures.length === 0) {
            alert('No valid Polygon or Point coordinates were found in that file.');
            return;
          }

          setImportedFeatures((prev) => [...parsedFeatures, ...prev]);
          setIsSidePanelOpen(true);
          setActiveKmlFeature(parsedFeatures[0]);

          const map = mapInstanceRef.current;
          const bounds = getFeaturesBounds(parsedFeatures);
          if (map && bounds) {
            map.flyToBounds(bounds, { padding: [150, 150], duration: 0.65 });
          }
        } catch (err) {
          alert(
            'Could not parse file (' +
              err.message +
              '). Please upload a valid Google Earth .kml or .geojson file.'
          );
        } finally {
          setImportStatus(null);
          input.value = '';
        }
      }, 30);
    };
    reader.readAsText(file);
  };

  const handleStartEditLot = (targetLot) => {
    if (!targetLot) return;
    if (isMultiRingLot(targetLot)) return;
    if (isMergeMode && onToggleMergeMode) onToggleMergeMode();

    const idx = lots.findIndex((l) => l.id === targetLot.id);
    const coords = getLotCoordinates(targetLot, idx >= 0 ? idx : 0);
    setEditingLotId(targetLot.id);
    setActivePopupLotId(null);
    clearMultiSelection();
    setDraftCoords(coords.map((c) => [...c]));
    setMapMode('edit');

    const map = mapInstanceRef.current;
    if (map && coords.length >= 3) {
      map.flyToBounds(L.latLngBounds(coords), {
        padding: [160, 160],
        maxZoom: 18,
        duration: 0.45,
      });
    }
  };

  const handleStartDrawNew = () => {
    if (isSplittingPlot) return;
    if (isMergeMode && onToggleMergeMode) onToggleMergeMode();
    window.dispatchEvent(new CustomEvent('caneready:map-mode-start', { detail: { mode: 'draw' } }));
    setActivePopupLotId(null);
    setActiveKmlFeature(null);
    clearMultiSelection();
    setEditingLotId(null);
    setDraftCoords([]);
    setMapMode('draw');
  };

  
  const handleStartDrawCut = (targetLot) => {
    if (!targetLot) return;
    if (isMergeMode && onToggleMergeMode) onToggleMergeMode();
    window.dispatchEvent(new CustomEvent('caneready:map-mode-start', { detail: { mode: 'draw' } }));
    setCuttingLotId(targetLot.id);
    setEditingLotId(null);
    setActivePopupLotId(null);
    clearMultiSelection();
    setDraftCoords([]);
    setMapMode('cut');

    const map = mapInstanceRef.current;
    const rings = getLotRings(targetLot, 0);
    const bounds = getRingsBounds(rings);
    if (map && bounds && bounds.isValid()) {
      map.flyToBounds(bounds, { padding: [120, 120], maxZoom: 18, duration: 0.4 });
    }
  };

  const handleSaveDrawnCut = () => {
    if (!cuttingLot || draftCoords.length < 3 || !onSaveDispatch) return;
    const cutHa = Math.max(0.01, Number(draftAreaHa.toFixed(2)));
    const existingEntries = Array.isArray(cuttingLot.harvestEntries)
      ? [...cuttingLot.harvestEntries]
      : [];

    // If the most recent cut entry has no drawn polygon yet, attach this drawn shape to it
    // Otherwise create a new partial harvest cut entry with these exact coordinates
    let nextEntries;
    const lastIdx = existingEntries.length - 1;
    if (lastIdx >= 0 && !existingEntries[lastIdx].coordinates) {
      nextEntries = existingEntries.map((item, idx) =>
        idx === lastIdx
          ? { ...item, coordinates: draftCoords, areaHa: item.areaHa || cutHa }
          : item
      );
    } else {
      nextEntries = [
        ...existingEntries,
        {
          id: 'cut-' + Date.now(),
          date: new Date().toISOString().slice(0, 10),
          areaHa: cutHa,
          tonsNetCane: null,
          lkgTc: null,
          notes: 'Drawn harvested area on map',
          coordinates: draftCoords,
        },
      ];
    }

    onSaveDispatch(cuttingLot.id, {
      scheduledDate: cuttingLot.plannedHarvestDate || null,
      precision: cuttingLot.harvestPrecision || 'exact',
      week: cuttingLot.harvestWeek || null,
      notes: cuttingLot.harvestNotes || '',
      contactNumber: cuttingLot.contactNumber,
      association: cuttingLot.association,
      barangay: cuttingLot.barangay,
      city: cuttingLot.city,
      harvestEntries: nextEntries,
    });

    const target = cuttingLot;
    setMapMode('view');
    setCuttingLotId(null);
    setDraftCoords([]);
    setTimeout(() => focusPolygonWithPopupOffset(target), 80);
  };

  const handleCancelDigitize = () => {
    setCuttingLotId(null);
    setMapMode('view');
    setEditingLotId(null);
    setDraftCoords([]);
  };

  useEffect(() => {
    const onOtherMode = (event) => {
      const nextMode = event.detail?.mode;
      if (nextMode && nextMode !== 'draw' && mapMode !== 'view') {
        handleCancelDigitize();
      }
    };
    window.addEventListener('caneready:map-mode-start', onOtherMode);
    return () => window.removeEventListener('caneready:map-mode-start', onOtherMode);
  }, [mapMode]);

  const handleMergeButtonClick = () => {
    if (isSplittingPlot) return;
    if (mapMode !== 'view') handleCancelDigitize();
    window.dispatchEvent(new CustomEvent('caneready:map-mode-start', { detail: { mode: 'merge' } }));
    if (onToggleMergeMode) onToggleMergeMode();
  };

  const handleSaveEditedBoundary = () => {
    if (!editingLot || draftCoords.length < 3) return;
    const finalArea = autoUpdateArea ? draftAreaHa : editingLot.areaHa;
    const centroid = computeCentroidLatLng({ coordinates: draftCoords });
    onUpdateLotBoundary(
      editingLot.id,
      draftCoords,
      finalArea,
      centroid.latitude,
      centroid.longitude
    );
    setMapMode('view');
    setEditingLotId(null);
    setDraftCoords([]);
  };

  const handleCreateNewLotFromDrawn = () => {
    if (draftCoords.length < 3) return;
    const centroid = computeCentroidLatLng({ coordinates: draftCoords });
    onCreateLotFromPolygon(
      draftCoords,
      draftAreaHa,
      centroid.latitude,
      centroid.longitude
    );
    setMapMode('view');
    setEditingLotId(null);
    setDraftCoords([]);
  };

  const handleFitAllBounds = () => {
    setActivePopupLotId(null);
    setActiveKmlFeature(null);
    clearMultiSelection();

    const collectPoints = (ignoreHidden = false) => {
      const pts = [];
      lots.forEach((lot, idx) => {
        if (!ignoreHidden && hiddenLotSetRef.current.has(lot.id)) return;
        const rings = getLotRings(lot, idx);
        rings.forEach((ring) => {
          if (Array.isArray(ring)) pts.push(...ring);
        });
      });
      importedFeatures.forEach((feat) => {
        if (!ignoreHidden && hiddenKmlSetRef.current.has(feat.id)) return;
        if (Array.isArray(feat.coordinates)) {
          pts.push(...feat.coordinates);
        }
      });
      return pts;
    };

    let allPts = collectPoints(false);
    if (allPts.length === 0) {
      allPts = collectPoints(true);
    }

    if (allPts.length > 0) {
      flyToVisiblePoints(allPts, { padding: 52, maxZoom: 18, duration: 0.55 });
    }
  };

  const closeTodayMapping = () => {
    setIsTodayMappingOpen(false);
    setTodaySheetDragH(null);
    todayMappingButtonRef.current?.focus({ preventScroll: true });
  };

  const handleChangeMappingDay = (nextDay) => {
    if (!isValidHarvestDay(nextDay) || nextDay > mappingDay) return;
    setSelectedMappingDay(nextDay);
  };

  const highlightTodayMapping = (lotId, mappedLots) => {
    if (!mappedLots.length) return;
    setMappingHighlight({ day: selectedMappingDay, lotId });
    if (isPhone) {
      setTodaySheetSnap('half');
      setTodaySheetDragH(null);
      bottomInsetRef.current = todaySheetHalfH;
      flyToVisiblePoints(mappedLots.flatMap((lot) => getLotRings(lot, 0).flat()), {
        padding: 40, maxZoom: 18, rightInset: 0,
      });
      return;
    }
    const panelWidth = todayMappingPanelRef.current?.offsetWidth ?? 0;
    const availableWidth = (mapViewportRef.current?.clientWidth ?? 0) - (leftInsetRef.current || 0) - panelWidth;
    const keepPanelOpen = isDesktop && availableWidth >= 270;
    if (!keepPanelOpen) closeTodayMapping();
    flyToVisiblePoints(mappedLots.flatMap((lot) => getLotRings(lot, 0).flat()), {
      padding: 40, maxZoom: 18, rightInset: keepPanelOpen ? panelWidth + 12 : 0,
    });
  };
  const activePopupIsMerged = isMultiRingLot(activePopupLot);

  // After tapping a lot/KML row on a phone, drop the sheet back to its handle so the map and popup are visible.
  // Multi-select (Ctrl/Shift) and merge mode keep it open. Report selection only
  // collapses the sheet when it covers the toolbar.
  const closePanelAfterPick = (e) => {
    if (isDesktop || isMergeMode) return;
    if (isPickingReportPlots && (!isPhone || workH - sheetHeight >= 176)) return;
    if (e && (e.shiftKey || e.ctrlKey || e.metaKey)) return;
    setSheetSnap('peek');
    setSheetDragH(null);
    if (isPhone && e?.detail === 0) sheetHandleRef.current?.focus({ preventScroll: true });
  };

  // Drag handling for the bottom sheet handle
  const sheetSnapPoints = [
    ['peek', sheetPeekH],
    ['half', sheetHalfH],
    ['full', sheetFullH],
  ];
  const startSheetDrag = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    sheetDragRef.current = {
      startY: e.clientY,
      startH: sheetHeight,
      lastY: e.clientY,
      lastT: e.timeStamp,
      v: 0,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* pointer capture is a nicety, not a requirement */
    }
  };
  const moveSheetDrag = (e) => {
    const d = sheetDragRef.current;
    if (!d) return;
    const dy = d.startY - e.clientY;
    if (!d.moved && Math.abs(dy) < 5) return;
    d.moved = true;
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.v = (d.lastY - e.clientY) / dt; // px per ms, positive = moving up
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    setSheetDragH(Math.max(sheetPeekH, Math.min(sheetFullH, d.startH + dy)));
  };
  const finishSheetDrag = (e, cancelled) => {
    const d = sheetDragRef.current;
    sheetDragRef.current = null;
    if (!d) return;
    if (!d.moved) {
      // a plain tap on the handle toggles between handle-only and half
      setSheetDragH(null);
      if (!cancelled) setSheetSnap((cur) => (cur === 'peek' ? 'half' : 'peek'));
      return;
    }
    const endY = cancelled ? d.lastY : e.clientY;
    const dropH = Math.max(sheetPeekH, Math.min(sheetFullH, d.startH + (d.startY - endY)));
    const projected = dropH + d.v * 160; // a quick flick carries the sheet a little further
    let best = sheetSnapPoints[0];
    for (const p of sheetSnapPoints) {
      if (Math.abs(p[1] - projected) < Math.abs(best[1] - projected)) best = p;
    }
    setSheetSnap(best[0]);
    setSheetDragH(null);
  };

  // Contents of the polygon list (search + KML/lot trees). Shown in the desktop side panel or the phone bottom sheet.
  const panelBody = (
            <div className="flex flex-col h-full w-full overflow-hidden">
              <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2 bg-slate-50/70 dark:bg-slate-800/50">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200 truncate">
                    Field Polygons & KML Tree
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {totalHiddenCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setHiddenLotIds([]);
                          setHiddenKmlIds([]);
                        }}
                        title="Show all hidden plotted areas"
                        className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition-colors cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Show {totalHiddenCount}</span>
                      </button>
                    )}
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                      {(lots.length + importedFeatures.length).toLocaleString()} items
                    </span>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={panelSearch}
                    onChange={(e) => setPanelSearch(e.target.value)}
                    placeholder="Filter planters, lots, or KML folders..."
                    className="cane-map-search w-full pl-8 pr-7 py-2 lg:py-1.5 text-base lg:text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  {panelSearch && (
                    <button
                      type="button"
                      onClick={() => setPanelSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="cane-map-tree-list flex-1 overflow-y-auto py-2 divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                <KmlTreeSection
                  isPhone={isPhone}
                  groups={groupedKmlFolders}
                  totalCount={importedFeatures.length}
                  activeId={activeKmlFeature ? activeKmlFeature.id : null}
                  multiKmlSet={multiKmlSet}
                  hiddenKmlSet={hiddenKmlSet}
                  openFolders={openFolders}
                  onToggleFolder={toggleFolder}
                  onFocus={(feat, e, list) => {
                    handleKmlTreeFocus(feat, e, list);
                    closePanelAfterPick(e);
                  }}
                  onQuickRegisterSingleKml={(feat) =>
                    executeQuickRegisterKml([feat], true, null)
                  }
                  onQuickRegisterKmlFolder={handleQuickRegisterKmlFolder}
                  onToggleHideKml={handleToggleHideKml}
                  onToggleHideKmlFolder={handleToggleHideKmlFolder}
                  onClear={handleClearKml}
                  notPersisted={kmlNotPersisted}
                />

                <PlanterTreeSection
                  isPhone={isPhone}
                  groups={groupedPlanterFolders}
                  totalLotsCount={lots.length}
                  isMergeMode={isMergeMode}
                  mergeSet={mergeSet}
                  multiLotSet={multiLotSet}
                  hiddenLotSet={hiddenLotSet}
                  activePopupLotId={activePopupLotId}
                  openFolders={openFolders}
                  onToggleFolder={toggleFolder}
                  onToggleAllFolders={handleToggleAllPlanterFolders}
                  onFolderFocus={handlePlanterFolderFocus}
                  onLotClick={(lot, e, list) => {
                    handlePlanterTreeLotClick(lot, e, list);
                    if (!isPhone || mapMode !== 'view' || isMergeMode || isSplittingPlot || isPickingReportPlots) {
                      closePanelAfterPick(e);
                    }
                  }}
                  onLotHover={handleTreeLotHover}
                  onFolderHover={handleTreeFolderHover}
                  onToggleHideLot={handleToggleHideLot}
                  onToggleHideLotFolder={handleToggleHideLotFolder}
                  getPhotosForLot={drivePhotos?.getPhotosForLot}
                  isLoading={isLoadingLots}
                  loadError={loadError}
                  onRetry={onRetryLoad}
                  hasSearchFilter={Boolean(panelSearch.trim())}
                />
              </div>
            </div>
  );

  const basemapOptions = (
    <>
      <button
        type="button"
        onClick={() => setBasemapKey('googleHybrid')}
        aria-pressed={basemapKey === 'googleHybrid'}
        className={
          'h-8 sm:h-7 px-2.5 rounded-md border font-semibold transition-colors cursor-pointer whitespace-nowrap ' +
          (basemapKey === 'googleHybrid'
            ? 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 shadow-2xs'
            : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200')
        }
      >
        Google Earth
      </button>
      <button
        type="button"
        onClick={() => setBasemapKey('esriWorld')}
        aria-pressed={basemapKey === 'esriWorld'}
        className={
          'h-8 sm:h-7 px-2.5 rounded-md border font-semibold transition-colors cursor-pointer whitespace-nowrap ' +
          (basemapKey === 'esriWorld'
            ? 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 shadow-2xs'
            : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200')
        }
      >
        Esri
      </button>
      <button
        type="button"
        onClick={() => setBasemapKey('googleSat')}
        aria-pressed={basemapKey === 'googleSat'}
        className={
          'h-8 sm:h-7 px-2.5 rounded-md border font-semibold transition-colors cursor-pointer whitespace-nowrap ' +
          (basemapKey === 'googleSat'
            ? 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 shadow-2xs'
            : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200')
        }
      >
        Clean Sat
      </button>
    </>
  );

  const drawButton = !isReadOnly && (
    <IconButton
      icon={Pencil}
      variant="primary"
      isToggle
      active={mapMode === 'draw'}
      disabled={isSplittingPlot}
      disabledReason="Finish splitting plot first"
      label={mapMode === 'draw' ? 'Cancel drawing' : 'Draw new polygon'}
      onClick={mapMode === 'draw' ? handleCancelDigitize : handleStartDrawNew}
      className="cane-map-draw"
    />
  );

  const fieldPolygonSheet = !isDesktop && (
    <div
      {...overlayEvents}
      role={isPhone ? 'dialog' : undefined}
      aria-label={isPhone ? 'Field polygons' : undefined}
      hidden={showMobileLot || showPhoneTodayMapping || (isPhone && mapMode !== 'view')}
      style={{
        height: sheetHeight + 'px',
        transition: isPhone ? undefined
          : sheetDragH != null ? 'none' : 'height 240ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      className={'cane-map-sheet flex flex-col rounded-t-3xl border-t overflow-hidden ' +
        (isPhone ? 'relative w-full shrink-0 border-[var(--harvest-divider)] bg-[var(--harvest-surface)] shadow-[var(--cane-map-shadow)]'
          : 'absolute inset-x-0 bottom-0 z-[430] bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-[0_-8px_30px_rgba(0,0,0,0.25)]')}
    >
      <div
        ref={sheetHandleRef}
        role="button"
        tabIndex={0}
        aria-label={showSheetBody ? 'Collapse the polygon list or drag to resize' : 'Open the polygon list'}
        aria-expanded={isPhone ? showSheetBody : undefined}
        onPointerDown={startSheetDrag}
        onPointerMove={moveSheetDrag}
        onPointerUp={(e) => finishSheetDrag(e, false)}
        onPointerCancel={(e) => finishSheetDrag(e, true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSheetSnap((cur) => (cur === 'peek' ? 'half' : 'peek'));
          } else if (isPhone && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
            e.preventDefault();
            const current = sheetSnapPoints.findIndex(([name]) => name === sheetSnap);
            const next = { ArrowUp: current + 1, ArrowDown: current - 1, Home: 0, End: 2 }[e.key];
            setSheetSnap(sheetSnapPoints[Math.max(0, Math.min(sheetSnapPoints.length - 1, next))][0]);
          }
        }}
        className="cane-map-sheet-handle relative min-h-11 shrink-0 touch-none select-none cursor-grab active:cursor-grabbing focus:outline-none"
      >
        <div className="flex justify-center pt-2.5 pb-2">
          <span className="block w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600" />
        </div>
        {showSheetBody && (
          <span className="absolute right-[max(1rem,env(safe-area-inset-right,0px))] top-1/2 -translate-y-1/2 inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
            Collapse <ChevronDown className="w-4 h-4" />
          </span>
        )}
        {!showSheetBody && (
          <div className="px-4 pb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-sm font-extrabold text-slate-800 dark:text-slate-100 truncate">
                Field polygons
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 tabular-nums">
                {(lots.length + importedFeatures.length).toLocaleString()} items
              </span>
              <ChevronDown className="w-4 h-4 text-slate-400 rotate-180" />
            </div>
          </div>
        )}
      </div>
      {showSheetBody && (
        <div className="relative flex-1 min-h-0">
          <div className="absolute inset-0">{panelBody}</div>
        </div>
      )}
    </div>
  );

  const compassButton = (
    <button
      ref={compassBtnRef}
      type="button"
      onPointerDown={handleCompassPointerDown}
      onClick={isPhone ? (event) => {
        if (event.detail !== 0) return;
        animateBearingTo(0);
        scheduleLabelRefresh();
      } : undefined}
      title="Compass: Drag to rotate manually • Click to reset North (0°) • Right-click + drag on map"
      aria-label={isPhone ? 'Compass, reset north' : undefined}
      className={isPhone
        ? 'cane-map-compass harvest-table-control grid size-12 shrink-0 place-items-center !rounded-full touch-none shadow-[var(--cane-map-shadow)]'
        : 'cane-map-compass w-11 h-11 lg:w-7 lg:h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center touch-none cursor-grab active:cursor-grabbing transition-colors'}
    >
      <svg
        ref={compassNeedleRef}
        style={isPhone ? { transform: 'rotate(' + bearingRef.current + 'deg)' } : undefined}
        viewBox="0 0 24 24"
        className="w-5 h-5"
      >
        <polygon points="12,2 15.2,12 8.8,12" fill={isPhone ? 'var(--harvest-orange)' : '#ea4335'} />
        <polygon points="12,2 15.2,12 12,12" fill={isPhone ? 'var(--harvest-orange)' : '#c5221f'} />
        <polygon points="12,22 15.2,12 8.8,12" fill={isPhone ? 'var(--harvest-muted)' : '#e2e8f0'} />
        <polygon points="12,22 15.2,12 12,12" fill={isPhone ? 'var(--harvest-muted)' : '#94a3b8'} />
        <circle cx="12" cy="12" r="1.2" fill={isPhone ? 'var(--harvest-surface)' : '#475569'} />
      </svg>
    </button>
  );

  const statusLegend = (
    <div
      {...overlayEvents}
      className="pointer-events-auto w-max max-w-[min(15rem,calc(100vw_-_2rem))] rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-xl"
    >
      {isLegendOpen && !boundaryStatus && (
        <div
          id="cane-map-status-legend"
          className="border-b border-[var(--cr-border)] px-3 py-2"
        >
          {lots.length === 0 ? (
            <p className="text-[11px] text-[var(--harvest-muted)]">
              No planter lots available.
            </p>
          ) : (
            <>
              <ul className="space-y-1">
                {STATUS_LEGEND_ITEMS.map((item) => {
                  const count = legendStatusCounts[item.key] || 0;
                  return (
                    <li
                      key={item.key}
                      className={
                        'flex items-center justify-between gap-3 text-[11px] ' +
                        (count === 0 ? 'opacity-50' : '')
                      }
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: item.map.fill, borderColor: item.map.stroke }}
                          className="h-2.5 w-2.5 shrink-0 rounded-full border shadow-2xs"
                        />
                        <span className="truncate font-medium">{item.label}</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--harvest-muted)] shrink-0 tabular-nums">
                        {count}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {mapLegendSummary.unplottedCount > 0 && (
                <p className="mt-1.5 border-t border-[var(--cr-border)] pt-1.5 text-[10px] text-[var(--harvest-muted)]">
                  {mapLegendSummary.unplottedCount}{' '}
                  {mapLegendSummary.unplottedCount === 1 ? 'lot' : 'lots'} not plotted (no boundary)
                </p>
              )}
            </>
          )}
        </div>
      )}

      <button
        type="button"
        disabled={Boolean(boundaryStatus)}
        aria-expanded={isLegendOpen && !boundaryStatus}
        aria-controls="cane-map-status-legend"
        onClick={() => setIsLegendOpen((open) => !open)}
        className="flex w-full min-h-[44px] sm:min-h-[36px] items-center justify-between gap-2.5 rounded-xl px-3 py-1.5 text-xs sm:text-[11px] font-bold tracking-tight text-[var(--harvest-ink)] transition-colors hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
      >
        <span className="flex items-center gap-1.5 truncate">
          <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-teal)]" aria-hidden="true" />
          <span>{boundaryStatus ? 'Loading legend…' : 'Status Legend'}</span>
        </span>
        {isLegendOpen && !boundaryStatus ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-muted)]" aria-hidden="true" />
        ) : (
          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--harvest-muted)]" aria-hidden="true" />
        )}
      </button>
    </div>
  );
  const MobileBottomStack = isPhone ? 'div' : React.Fragment;
  const mobileStackProps = isPhone ? { ...overlayEvents, className: 'cane-map-mobile-stack tablet:hidden' } : {};
  const openLotDetails = () => {
    const target = activePopupLot;
    setActivePopupLotId(null);
    onSelectLot(target);
  };
  const reshapeBlockedReason = 'Reshape is not available for merged lots (several polygons)';
  const reshapeLotButton = (
    <button type="button" disabled={activePopupIsMerged}
      title={activePopupIsMerged ? reshapeBlockedReason : undefined}
      aria-describedby={isPhone && activePopupIsMerged ? 'mobile-map-reshape-reason' : undefined}
      onClick={() => handleStartEditLot(activePopupLot)}
      className={isPhone ? 'harvest-table-control flex w-full items-center justify-center gap-2 font-semibold' : POPUP_BTN_OUTLINE}>
      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Reshape Area</span>
    </button>
  );
  const SearchIcon = isPhone ? Search : Compass;
  const activeMapTool = isSplittingPlot ? 'Split Plot'
    : isMergeMode ? 'Merge fields'
    : isPickingReportPlots ? 'Select report plots'
    : { draw: 'Draw new lot', edit: 'Reshape Area', cut: 'Draw cut area' }[mapMode];
  const MapToolsOverflow = isPhone ? 'dialog' : React.Fragment;
  const mapToolsProps = isPhone ? {
    ref: mapToolsRef,
    id: 'mobile-map-tools',
    'aria-labelledby': 'mobile-map-tools-title',
    className: 'cane-table-filter-sheet cane-map-tools-sheet m-0 overflow-hidden rounded-xl border',
    onKeyDown: (event) => {
      if (event.key === 'Escape') event.stopPropagation();
    },
    onClick: (event) => {
      if (event.target === event.currentTarget || event.target.closest('[data-map-overflow-action]:enabled')) {
        event.currentTarget.close();
      }
    },
    onClose: () => {
      setMapToolsOpen(false);
      if (moreMapToolsRef.current?.getClientRects().length) moreMapToolsRef.current.focus({ preventScroll: true });
    },
  } : {};
  const continueToReportButton = (
    <button
      type="button"
      onClick={handleReportAction}
      disabled={reportPlotCount === 0}
      className={POPUP_BTN_PRIMARY}
    >
      Continue to report
      <ChevronRight className="h-4 w-4" aria-hidden="true" />
    </button>
  );

  const activePhoneSheetH = showPhoneTodayMapping ? todaySheetHeight : sheetHeight;
  const activePhoneSheetDragging = showPhoneTodayMapping ? todaySheetDragH != null : sheetDragH != null;
  const activePhoneSheetExpanded = showPhoneTodayMapping ? true : showSheetBody;

  return (
    <div
      className="cane-map-view flex-1 w-full h-full flex flex-col bg-white dark:bg-slate-900 overflow-hidden"
      style={isPhone ? { '--cane-sheet-height': showMobileLot ? '152px' : `${activePhoneSheetH}px`, '--cane-sheet-duration': activePhoneSheetDragging ? '0ms' : '200ms' } : undefined}
      data-sheet-crowded={isPhone && !showMobileLot && activePhoneSheetExpanded && workH - activePhoneSheetH < 176 ? 'true' : undefined}
      data-dock-covered={isPhone && !showMobileLot && (
        (canUseTodayMapping && isTodayMappingOpen) ||
        (showSheetBody && workH > 0 && workH - activePhoneSheetH < 280)
      ) ? 'true' : undefined}
      data-has-map-tool={isPhone && activeMapTool ? 'true' : undefined}
      data-lot-selected={showMobileLot ? (mobileLotExpanded ? 'expanded' : 'collapsed') : undefined}
      data-map-mode={isPhone && mapMode !== 'view' ? mapMode : undefined}
    >
      <style>{
        '.cane-screen-label { position: absolute; left: 0; top: 0; display: flex; align-items: center; justify-content: center; width: 0; height: 0; overflow: visible; white-space: nowrap; text-align: center; line-height: 1.15; pointer-events: none; opacity: 1; transition: opacity 120ms ease-out; }' +
        '.cane-screen-label.cane-screen-label-enter { opacity: 0; }' +
        '.cane-labels-zooming .cane-screen-label { transition: transform 250ms cubic-bezier(0, 0, 0.25, 1), opacity 120ms ease-out; }' +
        '@media (prefers-reduced-motion: reduce) { .cane-screen-label, .cane-labels-zooming .cane-screen-label { transition: none !important; } }' +
        '.cane-map-label-pill { flex-shrink: 0; max-width: 160px; overflow: hidden; contain: layout paint; padding: 2px 6px; border-radius: 6px; background: rgba(15, 23, 42, 0.78); border: 1px solid rgba(255, 255, 255, 0.2); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.36); }' +
        '.cane-map-label-pill-kml { background: rgba(12, 74, 110, 0.82); border-color: rgba(56, 189, 248, 0.38); }' +
        '.cane-map-label-title { font-weight: 800; font-size: 11px; color: #ffffff; letter-spacing: 0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
        '.cane-backdrop-tile-layer .leaflet-tile { transition: none !important; }' +
        '.leaflet-container { background-color: #1f2a1c !important; cursor: ' +
        (isRotatingMap ? 'grabbing' : mapMode === 'view' ? 'grab' : 'crosshair') +
        ' !important; }'
      }</style>

      {/* GIS toolbar */}
      <div
        {...overlayEvents}
        role="toolbar"
        aria-label="Map tools"
        className="cane-map-toolbar min-h-[52px] px-3 py-1.5 bg-white dark:bg-slate-900 border-b border-[var(--cr-border)] flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 text-xs shrink-0 select-none"
      >
        {/* Left: Integrated Coordinate / Planter Search Bar */}
        <form
          onSubmit={handleCoordinateSearch}
          className="cane-map-search-form relative w-full shrink-0 sm:w-[320px] md:w-auto md:flex-1 md:min-w-[190px] md:max-w-[260px] lg:max-w-[280px] xl:w-[370px] xl:max-w-[370px] xl:flex-none"
        >
          <div className="relative flex items-center h-10 rounded-[10px] border border-[var(--cr-border)] bg-[var(--harvest-surface)] focus-within:border-[var(--harvest-teal)] focus-within:ring-2 focus-within:ring-emerald-500/25 transition-colors">
            <SearchIcon className="w-4 h-4 text-slate-400 dark:text-slate-400 ml-3 shrink-0 pointer-events-none" aria-hidden="true" />
            <input
              type="text"
              aria-label="Search by coordinates or planter"
              value={coordQuery}
              onChange={(e) => {
                setCoordQuery(e.target.value);
                if (coordError) setCoordError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setCoordQuery('');
                  clearSearchPin();
                }
              }}
              placeholder={isPhone ? 'Lat, Long or planter…' : 'Search Lat, Long (10.8208, 123.0105) or Planter...'}
              className="cane-map-search w-full h-full min-w-0 pl-2.5 pr-2 text-base lg:text-xs bg-transparent text-slate-900 dark:text-white font-mono placeholder:font-sans placeholder:text-slate-400 focus:outline-none"
            />
            {coordQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setCoordQuery('');
                  clearSearchPin();
                }}
                title="Clear search"
                className="p-2 sm:p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <Tooltip label="Search coordinates or planter">
              <button
                type="submit"
                aria-label="Search coordinates or planter"
                className="inline-flex items-center justify-center w-8 h-8 mr-1 rounded-[8px] bg-[var(--harvest-primary-solid)] hover:bg-[var(--harvest-primary-hover)] text-white shrink-0 transition-colors cursor-pointer"
              >
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </Tooltip>
          </div>
          {coordError && (
            <div className="absolute inset-x-0 top-full z-20 mt-1.5 flex items-start gap-2 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs text-rose-800 shadow-lg dark:border-rose-900 dark:bg-slate-900 dark:text-rose-200">
              <p role="alert" className="flex-1">{coordError}</p>
              <button type="button" onClick={() => setCoordError('')} aria-label="Dismiss search error" className="shrink-0 rounded p-0.5 hover:bg-rose-50 dark:hover:bg-slate-800">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </form>

        {isPhone && (
          <details className="cane-map-layers tablet:hidden">
            <summary className="list-none [&::-webkit-details-marker]:hidden" aria-label="Basemap layers" title="Basemap layers">
              <Layers className="w-5 h-5" aria-hidden="true" />
            </summary>
            <div className="cane-map-layers-options">
              <div className="contents" onClick={(e) => { e.currentTarget.closest('details').open = false; }}>
                {basemapOptions}
              </div>
            </div>
          </details>
        )}

        {/* Right: [today's mapping, camera] [layers, fit] [merge, split, unmerge, cut hole, reset, delete] [import, export KML] [draw] */}
        <div
          ref={toolbarActionsRef}
          className="cane-map-toolbar-actions flex flex-wrap md:flex-nowrap items-center justify-between sm:justify-end gap-2 w-full sm:w-auto max-w-full shrink-0 sm:ml-auto"
        >
          {/* Group 1: [today's mapping, camera] */}
          <ButtonGroup ariaLabel="Mapping and reports">
            <IconButton
              buttonRef={todayMappingButtonRef}
              icon={CalendarDays}
              label="Today’s mapping"
              disabled={!canUseTodayMapping}
              disabledReason="Finish or cancel the active map tool first"
              active={Boolean(canUseTodayMapping && (isTodayMappingOpen || highlightedLots?.length))}
              onClick={() => {
                setIsTodayMappingOpen((open) => {
                  const next = !open;
                  if (next && isPhone) {
                    setActivePopupLotId(null);
                    setTodaySheetSnap('half');
                    setTodaySheetDragH(null);
                  }
                  return next;
                });
              }}
              aria-expanded={Boolean(canUseTodayMapping && isTodayMappingOpen)}
              aria-controls={canUseTodayMapping && isTodayMappingOpen ? 'todays-mapping' : undefined}
            />
            {canExportMapReport && (
              <IconButton
                buttonRef={reportButtonRef}
                icon={Camera}
                label={reportActionLabel}
                disabled={!canUseReportTool}
                active={Boolean(reportPlotCount || isPickingReportPlots)}
                aria-disabled={isPickingReportPlots && reportPlotCount === 0 ? true : undefined}
                aria-describedby={isPickingReportPlots ? 'map-report-selection-help' : undefined}
                onClick={handleReportAction}
              />
            )}
            {onOpenDrivePhotos && (
              <IconButton
                icon={Images}
                label={
                  drivePhotos?.totalPhotos > 0
                    ? `Field Photos (${drivePhotos.totalPhotos})`
                    : 'Field Photos'
                }
                onClick={() => onOpenDrivePhotos(activePopupLot || null)}
              />
            )}
          </ButtonGroup>

          {/* Group 2: [layers, fit] */}
          <ButtonGroup ariaLabel="Basemaps and view">
            {!isPhone && (
              <div ref={layersPopoverRef} className="relative inline-flex">
                <IconButton
                  buttonRef={layersButtonRef}
                  icon={Layers}
                  label="Basemap layers"
                  active={isLayersPopoverOpen}
                  aria-haspopup="menu"
                  aria-expanded={isLayersPopoverOpen}
                  onClick={() => setIsLayersPopoverOpen((prev) => !prev)}
                />
                {isLayersPopoverOpen && (
                  <div
                    role="menu"
                    aria-label="Basemap layers"
                    className="harvest-table-menu harvest-table-control absolute right-0 top-full z-[1300] mt-2 w-44 p-1.5 text-xs font-semibold"
                  >
                    {[
                      { key: 'googleHybrid', label: 'Google Earth' },
                      { key: 'esriWorld', label: 'Esri' },
                      { key: 'googleSat', label: 'Clean Sat' },
                    ].map((bm) => {
                      const active = basemapKey === bm.key;
                      return (
                        <button
                          key={bm.key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => {
                            setBasemapKey(bm.key);
                            setIsLayersPopoverOpen(false);
                            layersButtonRef.current?.focus();
                          }}
                          className={
                            'harvest-table-focus-inset flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ' +
                            (active ? 'harvest-table-selected font-bold' : 'harvest-table-hover font-medium')
                          }
                        >
                          <span>{bm.label}</span>
                          {active && <Check className="w-4 h-4 harvest-table-accent shrink-0" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <IconButton
              icon={Maximize2}
              label="Fit all polygons in view"
              onClick={handleFitAllBounds}
            />
          </ButtonGroup>

          {isPhone && !isReadOnly && (
            <IconButton
              buttonRef={moreMapToolsRef}
              icon={MoreHorizontal}
              label="More map tools"
              active={mapToolsOpen}
              aria-haspopup="dialog"
              aria-expanded={mapToolsOpen}
              aria-controls="mobile-map-tools"
              className="cane-map-more-tools"
              onClick={(event) => {
                const trigger = event.currentTarget.getBoundingClientRect();
                const menu = mapToolsRef.current;
                menu.style.setProperty('--cane-map-tools-top', `${trigger.bottom + 8}px`);
                menu.style.setProperty('--cane-map-tools-right', `${window.innerWidth - trigger.right}px`);
                menu.showModal();
                setMapToolsOpen(true);
              }}
            >
              <span className="cane-map-tool-indicator absolute right-2 top-2 size-2 rounded-full bg-[var(--harvest-primary-solid)]" aria-hidden="true" />
            </IconButton>
          )}

          <MapToolsOverflow {...mapToolsProps}>
            {isPhone && !isReadOnly && (
              <header className="shrink-0">
                <div className="flex items-center justify-between gap-3 px-1 pb-1">
                  <h2 id="mobile-map-tools-title" className="whitespace-nowrap text-base font-bold">Map tools</h2>
                  <button
                    type="button"
                    aria-label="Close map tools"
                    onClick={() => mapToolsRef.current.close()}
                    className="harvest-table-control grid size-10 shrink-0 place-items-center rounded-lg"
                  >
                    <X className="size-5" aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="button"
                  data-map-overflow-action
                  disabled={mapMode === 'view' || !draftCoords.length}
                  onClick={undoDraftVertex}
                  className="harvest-table-control flex min-h-12 items-center font-semibold"
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                  <span>Undo last vertex</span>
                </button>
              </header>
            )}

            {/* Group 3: [merge, split, unmerge, cut hole, reset, delete] */}
            {!isReadOnly &&
              (isPhone ? (
                <div className="inline-flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    data-map-overflow-action
                    disabled={isSplittingPlot}
                    onClick={handleMergeButtonClick}
                    aria-pressed={isMergeMode}
                    aria-label={isMergeMode ? 'Exit Merge Mode' : 'Merge Fields'}
                    className={
                      'harvest-table-control flex min-h-12 items-center font-semibold ' +
                      (isMergeMode ? 'harvest-table-selected' : '')
                    }
                  >
                    <Merge className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{isMergeMode ? 'Exit merge mode' : 'Merge fields'}</span>
                  </button>
                  <div id="gis-toolbar-slot" className="inline-flex items-center shrink-0" />
                </div>
              ) : (
                <ButtonGroup ariaLabel="Parcel editing tools">
                  <IconButton
                    icon={Merge}
                    label={isMergeMode ? 'Exit Merge Mode' : 'Merge Fields (Combine road-sliced polygons)'}
                    isToggle
                    active={isMergeMode}
                    disabled={isSplittingPlot}
                    disabledReason="Finish splitting plot first"
                    onClick={handleMergeButtonClick}
                  />
                  <div id="gis-toolbar-slot" className="inline-flex items-center shrink-0" />
                </ButtonGroup>
              ))}

            {/* Group 4: [import, export KML] */}
            {!isReadOnly && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  data-map-import
                  accept=".kml,.geojson,.json,.xml"
                  onChange={handleKmlOrGeoJsonUpload}
                  className="hidden"
                />
                {isPhone ? (
                  <div className="inline-flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      data-map-overflow-action
                      onClick={() => fileInputRef.current?.click()}
                      disabled={Boolean(importStatus)}
                      aria-label="Import KML / GeoJSON"
                      className="harvest-table-control flex min-h-12 items-center font-semibold"
                    >
                      <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Import KML or GeoJSON</span>
                    </button>
                    <button
                      type="button"
                      data-map-overflow-action
                      onClick={handleExportKml}
                      disabled={isMergeMode || mapMode !== 'view' || Boolean(importStatus) || (!lots.length && !importedFeatures.length)}
                      aria-label={kmlExportLabel}
                      className="harvest-table-control flex min-h-12 items-center font-semibold"
                    >
                      <FileDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Export KML</span>
                    </button>
                  </div>
                ) : (
                  <ButtonGroup ariaLabel="Import and export">
                    <IconButton
                      icon={Upload}
                      label="Import KML / GeoJSON file"
                      disabled={Boolean(importStatus)}
                      disabledReason="Import in progress"
                      onClick={() => fileInputRef.current?.click()}
                    />
                    <IconButton
                      icon={FileDown}
                      label={kmlExportLabel}
                      disabled={isMergeMode || mapMode !== 'view' || Boolean(importStatus) || (!lots.length && !importedFeatures.length)}
                      disabledReason="No lots or KML features available to export"
                      onClick={handleExportKml}
                    />
                  </ButtonGroup>
                )}
              </>
            )}

            {/* Group 5: [draw] */}
            {!isReadOnly && !isPhone && drawButton}
          </MapToolsOverflow>
        </div>
        {isPhone && (
          <div ref={toolbarChipsRef} className="cane-map-toolbar-chips flex flex-wrap items-center gap-2">
            <span role="status" className="cane-map-active-tool harvest-table-control rounded-full px-3 py-1 text-xs font-semibold">
              <span>{activeMapTool}</span><span className="cane-map-active-cut">Cut Hole</span>
            </span>
          </div>
        )}
      </div>

      {/* UNIFIED FLOATING BOTTOM DIGITIZER BAR FOR DRAW / RESHAPE / CUT */}
      {!isReadOnly && mapMode !== 'view' && (
        <MapActionBar
          mode={mapMode === 'cut' ? 'cutHole' : 'draw'}
          title={
            mapMode === 'edit'
              ? 'Reshaping ' + (editingLot ? editingLot.id : 'Polygon')
              : mapMode === 'cut'
              ? 'Drawing Cut Area'
              : 'Drawing New Lot'
          }
          status={
            <CountChip
              count={draftCoords.length}
              label="pts"
              detail={`${draftAreaHa} ha`}
              ready={draftCoords.length >= 3}
            />
          }
          hint={
            draftCoords.length === 0
              ? 'Click or tap the map to add corners'
              : draftCoords.length < 3
              ? `Add ${3 - draftCoords.length} more point${3 - draftCoords.length === 1 ? '' : 's'}`
              : 'Ready to save boundary'
          }
          extraControls={
            mapMode === 'edit' ? (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300/80 bg-slate-100/70 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={autoUpdateArea}
                  onChange={(e) => setAutoUpdateArea(e.target.checked)}
                  className="rounded border-slate-400 accent-[#047857]"
                />
                <span>Sync Area</span>
              </label>
            ) : undefined
          }
          onUndo={undoDraftVertex}
          secondaryActions={[
            {
              key: 'undo',
              icon: Undo2,
              label: 'Undo last point',
              shortcut: 'Ctrl+Z',
              onClick: undoDraftVertex,
              disabled: draftCoords.length === 0,
              disabledReason: 'No points to undo',
            },
            {
              key: 'clear',
              icon: Eraser,
              label: 'Clear points',
              destructive: true,
              onClick: () => setDraftCoords([]),
              disabled: draftCoords.length === 0,
              disabledReason: 'No points to clear',
            },
          ]}
          primaryAction={
            mapMode === 'edit' && editingLot
              ? {
                  label: `Save ${editingLot.id}`,
                  onClick: handleSaveEditedBoundary,
                  disabled: draftCoords.length < 3,
                  disabledReason: 'Add at least 3 points',
                }
              : mapMode === 'cut' && cuttingLot
              ? {
                  label: `Save Cut (${draftAreaHa} ha)`,
                  onClick: handleSaveDrawnCut,
                  disabled: draftCoords.length < 3,
                  disabledReason: 'Add at least 3 points',
                }
              : {
                  label: 'Register Lot',
                  onClick: handleCreateNewLotFromDrawn,
                  disabled: draftCoords.length < 3,
                  disabledReason: 'Add at least 3 points',
                }
          }
          onCancel={handleCancelDigitize}
          overlayProps={overlayEvents}
        />
      )}

      {/* FULL-SCREEN SPLIT WORKSPACE */}
      <div
        ref={splitWrapperRef}
        className={
          'relative isolate z-0 flex-1 min-h-0 w-full flex overflow-hidden ' +
          (isResizing ? 'select-none cursor-col-resize' : '')
        }
      >
        <div ref={sheetSpaceRef} aria-hidden="true" className="cane-map-sheet-space absolute inset-0 invisible pointer-events-none" />
        {/* LEFT SIDE PANEL (desktop only; phones and tablets use the bottom sheet below) */}
        {isDesktop && (
        <div
          style={{
            width: isSidePanelOpen ? `${shownPanelWidth}px` : '0px',
            transition: isResizing ? 'none' : 'width 200ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className={
            'relative z-[420] h-full bg-white dark:bg-slate-900 flex flex-col shrink-0 select-none ' +
            (isSidePanelOpen
              ? 'border-r border-slate-200 dark:border-slate-800 shadow-2xl lg:shadow-none'
              : 'border-r-0')
          }
        >
          {isSidePanelOpen && panelBody}

          {/* DRAGGABLE VERTICAL RESIZE SPLITTER BAR */}
          {isSidePanelOpen && (
            <div
              onMouseDown={startResizingPanel}
              onTouchStart={startResizingPanel}
              onDoubleClick={() => setPanelWidth(330)}
              title="Drag left or right to resize panel • Double-click to reset width"
              className={
                'absolute top-0 -right-1.5 bottom-0 w-3 z-[455] cursor-col-resize group hidden lg:flex items-center justify-center transition-colors ' +
                (isResizing ? 'bg-emerald-500/30' : 'hover:bg-emerald-500/20')
              }
            >
              <div
                className={
                  'w-[2px] h-full transition-colors ' +
                  (isResizing
                    ? 'bg-emerald-600'
                    : 'bg-transparent group-hover:bg-emerald-500')
                }
              />
            </div>
          )}

          {/* PROTRUDING COLLAPSE / EXPAND HANDLE TAB */}
          <button
            type="button"
            onClick={() => setIsSidePanelOpen((prev) => !prev)}
            title={isSidePanelOpen ? 'Collapse side panel' : 'Open side panel'}
            className="absolute top-1/2 -right-7 -translate-y-1/2 z-[460] w-7 h-16 bg-white dark:bg-slate-900 border border-l-0 border-slate-300 dark:border-slate-700 rounded-r-xl shadow-md flex items-center justify-center gap-0.5 text-slate-600 dark:text-slate-300 hover:text-emerald-700 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <GripVertical
              onMouseDown={(e) => {
                if (isSidePanelOpen) startResizingPanel(e);
              }}
              className="hidden lg:block w-3 h-4 text-slate-400 cursor-col-resize"
            />
            {isSidePanelOpen ? (
              <ChevronLeft className="w-4 h-4 lg:-ml-1" />
            ) : (
              <ChevronRight className="w-4 h-4 lg:-ml-1" />
            )}
          </button>
        </div>
        )}

        {!isPhone && fieldPolygonSheet}

        {/* Right Side: Interactive Rotatable Satellite Map Viewport */}
        <div
          ref={mapViewportRef}
          onMouseDown={(e) => {
            if (!isPhone || mapContainerRef.current?.contains(e.target)) handleViewportMouseDown(e);
          }}
          onContextMenu={(e) => {
            if (suppressContextMenuRef.current || mapMode === 'view') {
              e.preventDefault();
            }
          }}
          className="absolute inset-0 z-0 w-full h-full bg-[#0f172a] overflow-hidden select-none"
        >
          {/* Viewport-sized at north-up, expanded for full coverage while rotated. */}
          <div
            ref={mapContainerRef}
            style={{
              position: 'absolute',
              width: canvasBox ? `${canvasBox.width}px` : '100%',
              height: canvasBox ? `${canvasBox.height}px` : '100%',
              left: `${canvasBox?.left ?? 0}px`,
              top: `${canvasBox?.top ?? 0}px`,
              transformOrigin: '50% 50%',
              willChange: isRotatingMap ? 'transform' : undefined,
            }}
            className="z-0"
          />

          <div ref={screenLabelsRef} className="pointer-events-none absolute inset-0 z-10" />
          {canUseTodayMapping && isTodayMappingOpen && !isPhone && <TodaysMappingPanel panelRef={todayMappingPanelRef}
            day={selectedMappingDay} todayDay={mappingDay} onChangeDay={handleChangeMappingDay}
            summary={todaysMapping} highlight={highlightedLots?.length ? todayHighlight : null}
            onHighlight={highlightTodayMapping} onClear={() => setMappingHighlight(null)} onClose={closeTodayMapping}
            isLoading={isLoadingLots} loadError={loadError} onRetry={onRetryLoad} />}
          {searchedPin &&
            !isSearchPopupOpen &&
            !isMapToolActive &&
            !activePopupLotId &&
            !activeKmlFeature &&
            !showMobileLot && (
              <button
                {...overlayEvents}
                ref={searchChipRef}
                type="button"
                style={{ visibility: 'hidden' }}
                onClick={() => setIsSearchPopupOpen(true)}
                aria-label={`Open details for ${searchedPin.planterName ? `${searchedPin.planterName}, ` : ''}${searchedPin.coordDisplay}`}
                className="cane-search-label-pill absolute z-[415] flex max-w-[min(20rem,calc(100%-1.5rem))] -translate-x-1/2 -translate-y-full items-center gap-1 rounded-md px-2 py-1 text-left text-[10.5px] font-semibold leading-tight transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)] data-[below=true]:translate-y-0 cursor-pointer"
              >
                <span className="relative flex min-w-0 items-center gap-1.5">
                  {searchedPin.planterName && (
                    <span className="max-w-[10.5rem] truncate font-semibold">
                      {searchedPin.planterName}
                    </span>
                  )}
                  {searchedPin.planterName && (
                    <span aria-hidden="true" className="opacity-55">
                      ·
                    </span>
                  )}
                  <span className="shrink-0 font-mono font-semibold">
                    {searchedPin.coordDisplay}
                  </span>
                </span>
              </button>
            )}

          {searchedPin && isSearchPopupOpen && !isMapToolActive && !showMobileLot && (
            <div
              {...overlayEvents}
              ref={searchPopupRef}
              role="dialog"
              aria-label="Search pin details"
              style={{ visibility: 'hidden' }}
              className="group absolute z-[420] w-max max-w-[min(21rem,calc(100%-1rem))] -translate-x-1/2 -translate-y-full rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-3 py-2.5 text-xs text-[var(--harvest-ink)] shadow-xl data-[below=true]:translate-y-0"
            >
              <span
                aria-hidden="true"
                style={{ left: 'var(--search-tip-x, 50%)' }}
                className="pointer-events-none absolute -bottom-1.5 h-3 w-3 -translate-x-1/2 rotate-45 border-b border-r border-[var(--cr-border)] bg-[var(--harvest-surface)] group-data-[below=true]:-top-1.5 group-data-[below=true]:rotate-[225deg]"
              />
              <div className="relative flex items-center gap-2.5">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-bold text-[var(--harvest-ink)]">
                    {searchedPin.planterName || 'Searched coordinates'}
                  </p>
                  <p className="mt-0.5 break-all font-mono font-semibold text-[var(--harvest-teal)]">
                    {searchedPin.coordDisplay}
                  </p>
                  {copiedSearchPin && (
                    <p role="status" className="mt-0.5 text-[10.5px] font-semibold text-[var(--harvest-teal)]">
                      Copied
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Tooltip label={copiedSearchPin ? 'Copied' : 'Copy coordinates'}>
                    <button
                      type="button"
                      aria-label={copiedSearchPin ? 'Coordinates copied' : 'Copy coordinates'}
                      onClick={handleCopySearchCoords}
                      className="inline-flex min-h-9 min-w-9 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-lg border border-transparent text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)] transition-colors cursor-pointer"
                    >
                      {copiedSearchPin ? (
                        <Check className="h-4 w-4 text-[var(--harvest-teal)]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </Tooltip>
                  <Tooltip label="Clear pin">
                    <button
                      type="button"
                      aria-label="Clear pin"
                      onClick={clearSearchPin}
                      className="inline-flex min-h-9 min-w-9 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-lg border border-transparent text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)] transition-colors cursor-pointer"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </Tooltip>
                </div>
              </div>
            </div>
          )}

          {boundaryStatus && (
            <div className="pointer-events-none absolute inset-0 z-[470] flex items-center justify-center p-4">
              {boundaryStatus}
            </div>
          )}

          {/* Live Heading HUD Pill (Appears when rotated) */}
          <div
            {...overlayEvents}
            ref={headingBadgeRef}
            style={{ display: 'none', left: (isSidePanelOpen && isDesktop ? shownPanelWidth + 14 : 14) + 'px' }}
            className="cane-map-heading absolute top-3 z-[450] px-2.5 py-1 rounded-full bg-slate-900 text-white border border-slate-700 text-[11px] font-mono font-bold items-center gap-2 shadow-lg transition-[left] duration-200"
          >
            <span>Heading: <span ref={headingValueRef}>0°</span></span>
            <button
              type="button"
              onClick={() => {
                animateBearingTo(0);
                setTimeout(scheduleLabelRefresh, 180);
              }}
              className="text-emerald-400 hover:underline font-sans text-[10px] cursor-pointer"
            >
              Reset North
            </button>
          </div>

          {/* Tablet and desktop bottom-right dock: Status Legend above zoom/compass controls */}
          {!isPhone && (
            <div
              style={
                isDesktop
                  ? undefined
                  : {
                      bottom: `max(${sheetHeight + 16}px, calc(1rem + env(safe-area-inset-bottom, 0px)))`,
                      transition:
                        sheetDragH != null ? 'none' : 'bottom 240ms cubic-bezier(0.16, 1, 0.3, 1)',
                    }
              }
              className="pointer-events-none absolute bottom-[calc(1rem_+_env(safe-area-inset-bottom,0px))] right-[calc(1rem_+_env(safe-area-inset-right,0px))] z-[445] flex flex-col items-end gap-2 select-none"
            >
              {statusLegend}
              <div
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="cane-map-nav pointer-events-auto flex items-center bg-[var(--harvest-surface)] border border-[var(--cr-border)] rounded-xl shadow-xl p-1 gap-0.5"
              >
                {/* Rotate Left (-15°) */}
            <button
              type="button"
              onClick={() => rotateByStep(-15)}
              title="Rotate Counter-Clockwise (-15°) • Or Right-Click + Drag on map"
              className="w-11 h-11 lg:w-7 lg:h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            {compassButton}

            {/* Rotate Right (+15°) */}
            <button
              type="button"
              onClick={() => rotateByStep(15)}
              title="Rotate Clockwise (+15°) • Or Right-Click + Drag on map"
              className="w-11 h-11 lg:w-7 lg:h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>

            <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />

            {/* Zoom to all fields */}
            <button
              type="button"
              onClick={handleZoomToAllFields}
              disabled={Boolean(boundaryStatus) || visiblePolygonCount === 0}
              aria-label="Zoom to all fields"
              title="Zoom to all fields"
              className="w-11 h-11 lg:w-7 lg:h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            {/* Zoom Out (−) */}
            <button
              type="button"
              onClick={() => mapInstanceRef.current?.zoomOut()}
              aria-label="Zoom Out"
              title="Zoom Out"
              className="w-11 h-11 lg:w-7 lg:h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-bold text-sm transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600"
            >
              −
            </button>

            {/* Zoom In (+) */}
            <button
              type="button"
              onClick={() => mapInstanceRef.current?.zoomIn()}
              aria-label="Zoom In"
              title="Zoom In"
              className="w-11 h-11 lg:w-7 lg:h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-bold text-sm transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600"
            >
              +
            </button>
              </div>
            </div>
          )}

          {(importStatus || renderProgress) && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[460] px-3 py-1.5 rounded-full bg-slate-900 text-white text-[11px] font-semibold shadow-lg pointer-events-none">
              {importStatus
                ? (importStatus.phase === 'reading' ? 'Reading ' : 'Parsing ') +
                  importStatus.name +
                  '...'
                : 'Drawing polygons ' +
                  renderProgress.done.toLocaleString() +
                  ' / ' +
                  renderProgress.total.toLocaleString() +
                  '...'}
            </div>
          )}

          {isPickingReportPlots && (
            <div className={'pointer-events-none absolute inset-x-3 z-[465] flex justify-center ' + (isPhone ? 'top-32' : 'top-3')}>
              <div {...overlayEvents} className="pointer-events-auto w-72 max-w-full rounded-xl border border-emerald-200 bg-white p-2.5 text-slate-900 shadow-lg dark:border-emerald-800 dark:bg-slate-900 dark:text-slate-100">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="min-w-0 pl-1">
                    <p role="status" className="text-xs font-bold tabular-nums">{reportPlotLabel} selected</p>
                    <p id="map-report-selection-help" className="text-xs text-slate-600 dark:text-slate-300">
                      Select plots on the map or in the list.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      cancelReportSelection();
                      focusReportButton();
                    }}
                    title="Cancel report selection (Esc)"
                    aria-label="Cancel report selection"
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                {continueToReportButton}
              </div>
            </div>
          )}

          {/* GOOGLE EARTH-STYLE CTRL/SHIFT MULTI-SELECTION SUMMARY CARD */}
          {multiSelectionSummary && mapMode === 'view' && !isMergeMode && !isPickingReportPlots && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-4 right-4 z-[455] w-[355px] max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-y-auto overscroll-contain max-h-[calc(100%-2rem)] select-none"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <Layers className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold leading-tight text-slate-900 dark:text-white">
                      {multiSelectionSummary.totalCount} selected{' '}
                      {multiSelectionSummary.totalCount === 1 ? 'feature' : 'features'}
                    </div>
                    {describeSelectionMix(multiSelectionSummary) && (
                      <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {describeSelectionMix(multiSelectionSummary)}
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearMultiSelection}
                  title="Clear selection (Esc)"
                  aria-label="Clear selection"
                  className={POPUP_ICON_BTN}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-3.5 p-4 text-xs">
                <button
                  type="button"
                  onClick={() => setIsMultiBreakdownOpen((prev) => !prev)}
                  aria-expanded={isMultiBreakdownOpen}
                  className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
                >
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Selected parcel area
                    </div>
                    <div className="mt-0.5 text-2xl font-black leading-tight tabular-nums text-slate-900 dark:text-white">
                      {multiSelectionSummary.parcelAreaHa.toFixed(2)}
                      <span className="ml-1 text-sm font-bold text-slate-500 dark:text-slate-400">ha</span>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {isMultiBreakdownOpen ? 'Hide' : 'Breakdown'}
                    <ChevronDown
                      className={'h-4 w-4 transition-transform ' + (isMultiBreakdownOpen ? 'rotate-180' : '')}
                      aria-hidden="true"
                    />
                  </span>
                </button>

                {isMultiBreakdownOpen && (
                  <div className="max-h-44 space-y-1 overflow-y-auto">
                    {multiSelectionSummary.items.map((item) => (
                      <div
                        key={item.key}
                        className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs dark:bg-slate-800/70"
                      >
                        <div
                          className={
                            'min-w-0 flex-1 ' + (item.isHidden ? 'opacity-45 line-through' : '')
                          }
                        >
                          <div className="font-bold text-slate-800 dark:text-slate-200 truncate uppercase">
                            {item.title}
                          </div>
                          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {item.subtitle}
                          </div>
                        </div>
                        <span className="font-mono font-bold text-slate-700 dark:text-slate-300 shrink-0 tabular-nums">
                          {item.areaHa.toFixed(2)} ha
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (item.kind === 'lot') {
                              setHiddenLotIds((prev) =>
                                prev.includes(item.id)
                                  ? prev.filter((id) => id !== item.id)
                                  : [...prev, item.id]
                              );
                            } else {
                              setHiddenKmlIds((prev) =>
                                prev.includes(item.id)
                                  ? prev.filter((id) => id !== item.id)
                                  : [...prev, item.id]
                              );
                            }
                          }}
                          title={item.isHidden ? 'Show on map' : 'Hide on map'}
                          aria-label={item.isHidden ? 'Show on map' : 'Hide on map'}
                          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-200 hover:text-sky-600 dark:text-slate-400 dark:hover:bg-slate-700"
                        >
                          {item.isHidden ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (item.kind === 'lot') {
                              setMultiSelectedLotIds((prev) =>
                                prev.filter((id) => id !== item.id)
                              );
                            } else {
                              setMultiSelectedKmlIds((prev) =>
                                prev.filter((id) => id !== item.id)
                              );
                            }
                          }}
                          title="Remove from selection"
                          aria-label="Remove from selection"
                          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-slate-700"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {multiSelectionSummary.selectedKmls.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={quickPlanterName}
                        onChange={(e) => setQuickPlanterName(e.target.value)}
                        placeholder="Planter Name..."
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKmlDefaultsForm((prev) => !prev)}
                        title="Edit default Hacienda, Brgy, City & Association"
                        className={
                          'p-1.5 rounded-lg border transition-colors cursor-pointer ' +
                          (showKmlDefaultsForm
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700')
                        }
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {showKmlDefaultsForm && (
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 grid grid-cols-2 gap-1.5 text-[11px]">
                        <input
                          type="text"
                          value={kmlDefaults.hacienda}
                          onChange={(e) =>
                            setKmlDefaults((p) => ({ ...p, hacienda: e.target.value }))
                          }
                          placeholder="Hacienda"
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                        <input
                          type="text"
                          value={kmlDefaults.barangay}
                          onChange={(e) =>
                            setKmlDefaults((p) => ({ ...p, barangay: e.target.value }))
                          }
                          placeholder="Barangay"
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                        <input
                          type="text"
                          value={kmlDefaults.city}
                          onChange={(e) =>
                            setKmlDefaults((p) => ({ ...p, city: e.target.value }))
                          }
                          placeholder="City"
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        />
                        <select
                          value={kmlDefaults.association}
                          onChange={(e) =>
                            setKmlDefaults((p) => ({ ...p, association: e.target.value }))
                          }
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                        >
                          {(Array.isArray(PLANTER_ASSOCIATIONS)
                            ? PLANTER_ASSOCIATIONS
                            : ['APSSI', 'APP-NEG', 'AHSSI', 'Private']
                          ).map((a) => (
                            <option key={a} value={a}>
                              {a}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          executeQuickRegisterKml(
                            multiSelectionSummary.selectedKmls,
                            true,
                            quickPlanterName
                          )
                        }
                        className="col-span-2 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>
                          {multiSelectionSummary.selectedKmls.length > 1
                            ? `Merge & Register as 1 Lot (${multiSelectionSummary.totalAreaHa.toFixed(2)} ha)`
                            : `Quick Register Lot (${multiSelectionSummary.totalAreaHa.toFixed(2)} ha)`}
                        </span>
                      </button>

                      {multiSelectionSummary.selectedKmls.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            executeQuickRegisterKml(
                              multiSelectionSummary.selectedKmls,
                              false,
                              null
                            )
                          }
                          className="col-span-2 py-1.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-[11px] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>
                            Register as {multiSelectionSummary.selectedKmls.length} Separate Lots
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="space-y-2 pt-0.5">
                  {canUseReportTool && reportPlotCount > 0 && continueToReportButton}
                  {multiSelectionSummary.selectedLots.length === 1 && multiSelectionSummary.selectedKmls.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = multiSelectionSummary.selectedLots[0];
                        clearMultiSelection();
                        onSelectLot(target);
                      }}
                      className={canUseReportTool && reportPlotCount > 0 ? POPUP_BTN_OUTLINE : POPUP_BTN_PRIMARY}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={handleFitMultiSelection} className={POPUP_BTN_NEUTRAL}>
                      <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Fit Selection</span>
                    </button>
                    <button type="button" onClick={handleToggleHideMultiSelected} className={POPUP_BTN_NEUTRAL}>
                      {multiSelectionSummary.allSelectedHidden ? (
                        <>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Show Selected</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Hide Selected</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SINGLE KML PLOT INSPECTOR CARD */}
          {activeKmlFeature && !multiSelectionSummary && mapMode === 'view' && !isMergeMode && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-4 right-4 z-[450] w-[355px] max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-sky-300 dark:border-sky-700 overflow-y-auto overscroll-contain max-h-[calc(100%-2rem)] select-none"
            >
              <div className="h-1.5 w-full bg-sky-500" />
              <div className="p-4 space-y-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                      KML Folder: {activeKmlFeature.folder}
                    </span>
                    <h4 className="text-base font-extrabold text-slate-900 dark:text-white mt-1.5 truncate">
                      {activeKmlFeature.name}
                    </h4>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleHideKml(activeKmlFeature)}
                      title="Hide this KML plot on map"
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <EyeOff className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveKmlFeature(null)}
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-[10px] text-slate-500">This Slice Area</div>
                    <div className="text-base font-black text-slate-900 dark:text-white tabular-nums">
                      {activeKmlFeature.areaHa} ha
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <div className="text-[10px] text-slate-500">Centroid Lat/Lng</div>
                    <div className="font-mono font-bold text-[11px] text-slate-900 dark:text-white mt-1">
                      {activeKmlFeature.latitude.toFixed(4)}°N,{' '}
                      {activeKmlFeature.longitude.toFixed(4)}°E
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold">
                    <span>
                      Location:{' '}
                      <strong className="text-slate-700 dark:text-slate-200">
                        {kmlDefaults.hacienda}, {kmlDefaults.city}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowKmlDefaultsForm((prev) => !prev)}
                      className="text-sky-600 dark:text-sky-400 hover:underline font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      <span>{showKmlDefaultsForm ? 'Hide Defaults' : 'Edit Defaults'}</span>
                    </button>
                  </div>

                  {showKmlDefaultsForm && (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 grid grid-cols-2 gap-1.5 text-[11px]">
                      <input
                        type="text"
                        value={quickPlanterName}
                        onChange={(e) => setQuickPlanterName(e.target.value)}
                        placeholder="Planter Name"
                        className="col-span-2 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                      />
                      <input
                        type="text"
                        value={kmlDefaults.hacienda}
                        onChange={(e) =>
                          setKmlDefaults((p) => ({ ...p, hacienda: e.target.value }))
                        }
                        placeholder="Hacienda"
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                      />
                      <input
                        type="text"
                        value={kmlDefaults.barangay}
                        onChange={(e) =>
                          setKmlDefaults((p) => ({ ...p, barangay: e.target.value }))
                        }
                        placeholder="Barangay"
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                      />
                      <input
                        type="text"
                        value={kmlDefaults.city}
                        onChange={(e) =>
                          setKmlDefaults((p) => ({ ...p, city: e.target.value }))
                        }
                        placeholder="City"
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                      />
                      <select
                        value={kmlDefaults.association}
                        onChange={(e) =>
                          setKmlDefaults((p) => ({ ...p, association: e.target.value }))
                        }
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                      >
                        {(Array.isArray(PLANTER_ASSOCIATIONS)
                          ? PLANTER_ASSOCIATIONS
                          : ['APSSI', 'APP-NEG', 'AHSSI', 'Private']
                        ).map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {samePlanterKmlGroup.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        executeQuickRegisterKml(
                          samePlanterKmlGroup,
                          true,
                          quickPlanterName
                        )
                      }
                      className="w-full py-2 px-3 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>
                        Merge & Register All {samePlanterKmlGroup.length} Slices (
                        {samePlanterKmlTotalHa} ha)
                      </span>
                    </button>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        executeQuickRegisterKml(
                          [activeKmlFeature],
                          true,
                          quickPlanterName
                        )
                      }
                      className="flex-1 py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {samePlanterKmlGroup.length > 1
                          ? `Register Only This Slice (${activeKmlFeature.areaHa} ha)`
                          : `Quick Register Lot (${activeKmlFeature.areaHa} ha)`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onCreateLotFromPolygon(
                          activeKmlFeature.coordinates,
                          activeKmlFeature.areaHa,
                          activeKmlFeature.latitude,
                          activeKmlFeature.longitude
                        );
                      }}
                      title="Open full registration form modal"
                      className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                    >
                      Form…
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* FLOATING LOT POPUP CONTAINER ABOVE PLOTTED AREA */}
          <MobileBottomStack {...mobileStackProps}>
          {isPhone && !showMobileLot && mapMode === 'view' && (
            <div className="cane-map-mobile-controls flex flex-col items-end gap-2">
              {statusLegend}
              {drawButton}
              {compassButton}
            </div>
          )}
          {isPhone && fieldPolygonSheet}
          {showPhoneTodayMapping && (
            <TodaysMappingPanel
              panelRef={todayMappingPanelRef}
              day={selectedMappingDay}
              todayDay={mappingDay}
              onChangeDay={handleChangeMappingDay}
              summary={todaysMapping}
              highlight={highlightedLots?.length ? todayHighlight : null}
              onHighlight={highlightTodayMapping}
              onClear={() => setMappingHighlight(null)}
              onClose={closeTodayMapping}
              isLoading={isLoadingLots}
              loadError={loadError}
              onRetry={onRetryLoad}
              isMobileSheet
              hidden={showMobileLot}
              sheetSnap={todaySheetSnap}
              sheetHeight={todaySheetHeight}
              sheetHalfH={todaySheetHalfH}
              sheetFullH={sheetFullH}
              onSheetSnapChange={setTodaySheetSnap}
              onSheetDragChange={setTodaySheetDragH}
            />
          )}
          {showLotPopup && (
            <div
              ref={isPhone ? mobileLotSheetRef : popupCardRef}
              key={isPhone ? 'mobile-lot' : activePopupLot.id}
              role={isPhone ? 'dialog' : undefined}
              aria-label={isPhone ? `Lot details for ${activePopupLot.planter}` : undefined}
              tabIndex={isPhone ? -1 : undefined}
              style={isPhone ? undefined : {
                left: Math.round(popupPos.x) + 'px',
                top: Math.round(popupPos.y) + 'px',
              }}
              onClick={(e) => e.stopPropagation()}
              className={isPhone
                ? 'cane-map-mobile-lot flex w-full min-h-0 flex-col overflow-hidden rounded-t-2xl border-t border-[var(--harvest-divider)] bg-[var(--harvest-surface)] text-[var(--harvest-ink)] shadow-[var(--cane-map-shadow)]'
                : 'absolute z-[450] w-[340px] sm:w-[360px] max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 overflow-y-auto overscroll-contain max-h-[calc(100%-1.75rem)] select-none'}
            >
              {isPhone ? (
                <div className="shrink-0 touch-pan-x"
                  onPointerDown={(event) => {
                    if (event.button !== 0 || event.target.closest('button')) return;
                    mobileLotDragStart.current = event.clientY;
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }}
                  onPointerCancel={() => { mobileLotDragStart.current = null; }}
                  onPointerUp={(event) => {
                    const start = mobileLotDragStart.current;
                    mobileLotDragStart.current = null;
                    if (start === null) return;
                    if (event.clientY < start - 36) setExpandedMobileLotId(activePopupLotId);
                    if (event.clientY > start + 36) setExpandedMobileLotId(null);
                  }}>
                  <span className="mx-auto mt-1 block h-[3px] w-8 rounded-full bg-[var(--harvest-muted)]" aria-hidden="true" />
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1">
                      <LotHeaderBadges lot={activePopupLot} />
                    </div>
                    <div className="flex shrink-0 items-center">
                      <button type="button" aria-expanded={mobileLotExpanded} aria-controls="mobile-map-lot-details"
                        aria-label={mobileLotExpanded ? 'Collapse lot details' : 'Expand lot details'}
                        onClick={() => setExpandedMobileLotId(mobileLotExpanded ? null : activePopupLotId)}
                        className="grid size-12 place-items-center rounded-lg">
                        <ChevronDown aria-hidden="true" className={mobileLotExpanded ? 'size-5' : 'size-5 rotate-180'} />
                      </button>
                      <button type="button" aria-label="Close lot details" onClick={() => setActivePopupLotId(null)}
                        className="grid size-12 place-items-center rounded-lg">
                        <X aria-hidden="true" className="size-5" />
                      </button>
                    </div>
                  </div>
                  <h4 className="truncate text-base font-bold leading-5">{activePopupLot.planter}</h4>
                  <p className="truncate text-xs leading-4 text-[var(--harvest-muted)]">
                    {[activePopupLot.association, activePopupLot.hacienda].filter(Boolean).join(' · ')}
                  </p>
                </div>
              ) : <div
                className={
                  'h-1.5 w-full ' + getStatusColors(activePopupLot).bar
                }
              />}

              <div id={isPhone ? 'mobile-map-lot-details' : undefined}
                hidden={isPhone && !mobileLotExpanded}
                className={isPhone ? 'min-h-0 space-y-2 overflow-y-auto overscroll-contain pt-2' : 'space-y-3.5 p-4'}>
                {/* Header: identity */}
                {!isPhone && <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <LotHeaderBadges lot={activePopupLot} />
                      {activePopupIsMerged && (
                        <span className="inline-flex items-center rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-xs font-bold text-violet-800 dark:border-violet-800 dark:bg-violet-950/70 dark:text-violet-300">
                          {activePopupLot.multiCoordinates.length} slices
                        </span>
                      )}
                    </div>

                    <h4
                      title={activePopupLot.planter}
                      className="line-clamp-2 text-lg font-extrabold leading-tight text-slate-900 dark:text-white"
                    >
                      {activePopupLot.planter}
                    </h4>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      {activePopupLot.association && (
                        <span className="font-semibold text-slate-600 dark:text-slate-300">
                          {activePopupLot.association}
                        </span>
                      )}
                      {activePopupLot.contactNumber && (
                        <a
                          href={'tel:' + String(activePopupLot.contactNumber).replace(/[^\d+]/g, '')}
                          className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600 dark:text-emerald-400"
                        >
                          <Phone className="h-3 w-3" aria-hidden="true" />
                          {activePopupLot.contactNumber}
                        </a>
                      )}
                    </div>

                    <p className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span
                        title={[activePopupLot.hacienda, activePopupLot.barangay, activePopupLot.city]
                          .filter(Boolean)
                          .join(', ')}
                        className="truncate"
                      >
                        {[activePopupLot.hacienda, activePopupLot.barangay, activePopupLot.city]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </p>
                  </div>

                  <div className="-mr-1 -mt-1 flex shrink-0 items-center">
                    <button
                      type="button"
                      onClick={() => handleToggleHideLot(activePopupLot)}
                      title="Hide this plotted area on map"
                      aria-label="Hide this plotted area on map"
                      className={POPUP_ICON_BTN}
                    >
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActivePopupLotId(null)}
                      aria-label="Close"
                      className={POPUP_ICON_BTN}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>}
                {isPhone && <>
                  {activePopupLot.contactNumber && (
                    <a href={'tel:' + String(activePopupLot.contactNumber).replace(/[^\d+]/g, '')}
                      className="harvest-table-control flex min-h-12 items-center gap-2 px-3 text-sm font-semibold">
                      <Phone className="size-4" aria-hidden="true" />{activePopupLot.contactNumber}
                    </a>
                  )}
                  <p className="flex items-start gap-2 break-words text-sm text-[var(--harvest-muted)]">
                    <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0">{[activePopupLot.hacienda, activePopupLot.barangay, activePopupLot.city].filter(Boolean).join(', ')}</span>
                  </p>
                  {activePopupIsMerged && <span className="harvest-table-control inline-flex rounded-full px-2 py-1 text-xs font-semibold">{activePopupLot.multiCoordinates.length} slices</span>}
                </>}

                {/* Key facts: area + harvest progress */}
                {(() => {
                  const plan = getHarvestPlanSummary(activePopupLot);
                  if (plan.phase === 'ongoing') {
                    return (
                      <HarvestOngoingCard lot={activePopupLot} summary={plan}>
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="text-slate-600 dark:text-slate-300">Field area</span>
                          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{Number(activePopupLot.areaHa).toFixed(2)} ha</span>
                        </div>
                      </HarvestOngoingCard>
                    );
                  }
                  const progressPct = Math.max(0, Math.min(100, Number(activePopupLot.harvestProgress) || 0));
                  const remainingHa = Number(activePopupLot.remainingAreaHa) || 0;
                  const progressCaption =
                    activePopupLot.harvestTracker?.state === 'completed' && progressPct < 100
                      ? 'Marked complete'
                      : progressPct >= 100
                      ? 'Fully cut'
                      : progressPct > 0
                        ? `${remainingHa.toFixed(2)} ha left`
                        : 'Not started';
                  return (
                    <>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Field area
                        </div>
                        <div className="mt-0.5 text-xl font-black tabular-nums leading-tight text-slate-900 dark:text-white">
                          {Number(activePopupLot.areaHa).toFixed(2)}
                          <span className="ml-1 text-xs font-bold text-slate-500 dark:text-slate-400">ha</span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Harvested
                        </div>
                        <div className="mt-0.5 text-xl font-black tabular-nums leading-tight text-slate-900 dark:text-white">
                          {progressPct}
                          <span className="ml-0.5 text-xs font-bold text-slate-500 dark:text-slate-400">%</span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label="Harvest progress"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={progressPct}
                          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
                        >
                          <div
                            style={{ width: progressPct + '%' }}
                            className={'h-full rounded-full ' + getStatusColors(activePopupLot).bar}
                          />
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {progressCaption}
                        </div>
                      </div>
                    </div>
                    <div className={'rounded-xl border px-3 py-2.5 ' + getStatusColors(activePopupLot).badge}>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide opacity-80">
                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{plan.label}</span>
                      </div>
                      <div className="mt-1 text-base font-extrabold leading-snug">{plan.value}</div>
                      {(plan.note || plan.unplanned) && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-medium opacity-90">
                          {plan.unplanned && (
                            <span className="inline-flex items-center rounded-full border border-slate-300 bg-white/80 px-1.5 py-px text-[10px] font-bold text-slate-700 dark:border-slate-600 dark:bg-slate-900/70 dark:text-slate-200">
                              Unplanned
                            </span>
                          )}
                          <span>{plan.note}</span>
                        </div>
                      )}
                    </div>
                    </>
                  );
                })()}

                <PopupCoordinates latitude={activePopupLot.latitude} longitude={activePopupLot.longitude} />

                {!isReadOnly && activePopupLot.rowVersion && !activePopupLot.pendingSync && onUseSavedLot && (
                  <button type="button" onClick={() => onUseSavedLot(activePopupLot)}
                    className={isPhone ? 'harvest-table-control w-full font-semibold' : POPUP_BTN_OUTLINE}>
                    Use saved lot
                  </button>
                )}

                {(() => {
                  const lotPhotos = drivePhotos?.getPhotosForLot
                    ? drivePhotos.getPhotosForLot(activePopupLot)
                    : null;
                  if (!lotPhotos || lotPhotos.totalPhotos === 0 || !onOpenDrivePhotos) {
                    return null;
                  }
                  return (
                    <button
                      type="button"
                      onClick={() => onOpenDrivePhotos(activePopupLot)}
                      className={
                        isPhone
                          ? 'harvest-table-control flex w-full items-center justify-center gap-2 font-semibold'
                          : POPUP_BTN_OUTLINE
                      }
                    >
                      <Images className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Field Photos ({lotPhotos.totalPhotos})</span>
                    </button>
                  );
                })()}

                {isPhone ? (
                  <>
                    {!isReadOnly && reshapeLotButton}
                    {!isReadOnly && activePopupIsMerged && (
                      <p id="mobile-map-reshape-reason" className="text-xs text-[var(--harvest-muted)]">{reshapeBlockedReason}</p>
                    )}
                    <button type="button" onClick={() => handleToggleHideLot(activePopupLot)}
                      className="harvest-table-control flex w-full items-center justify-center gap-2 font-semibold">
                      <EyeOff className="size-4" aria-hidden="true" />Hide this plotted area on map
                    </button>
                  </>
                ) : isReadOnly ? (
                  <button
                    type="button"
                    onClick={openLotDetails}
                    className={POPUP_BTN_PRIMARY}
                  >
                    <span>View Lot Details</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {reshapeLotButton}
                    <button
                      type="button"
                      onClick={openLotDetails}
                      className={POPUP_BTN_PRIMARY}
                    >
                      <span>Edit / Schedule</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
              {isPhone && (
                <button type="button" onClick={openLotDetails}
                  className="harvest-table-primary harvest-table-control mt-1 flex w-full shrink-0 items-center justify-center gap-2 font-semibold">
                  {isReadOnly ? 'View Lot Details' : 'Edit / Schedule'}
                  <ExternalLink className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          </MobileBottomStack>
        </div>
      </div>
      {isActive && canExportMapReport && mapReport && (
        <ParcelMapReportDialog
          report={mapReport}
          imagery={BASEMAPS.esriWorld}
          drivePhotos={drivePhotos}
          onClose={() => {
            setMapReport(null);
            focusReportButton(reportOpenerRef.current);
            reportOpenerRef.current = null;
          }}
        />
      )}
    </div>
  );
})

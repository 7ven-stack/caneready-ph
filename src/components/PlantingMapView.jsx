import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { booleanValid, kinks, polygon } from '@turf/turf';
import {
  Check,
  CircleMinus,
  Copy,
  Eraser,
  Magnet,
  Pencil,
  RefreshCw,
  Undo2,
  X,
} from 'lucide-react';
import {
  computePlantingFieldAreaHa,
  findMatchingPlantingFields,
  getFieldLegendBand,
  getPlantingLegendConfig,
  groupPlantingFieldsForSidebar,
  matchesPlantingFieldQuery,
} from '../utils/plantingCalculations.js';
import { pointInRing } from '../utils/caneCalculations.js';
import {
  computeCutGeometry,
  snapPointToLotBoundary,
} from '../utils/cutHoleEngine.js';
import { hasFieldCuts } from '../services/plantingService.js';
import {
  exportPlantingFieldsToKml,
  parsePlantingImportFile,
} from '../utils/plantingKml.js';
import { lowZoomSmoothFactor, reconcileLotPolygons } from '../utils/mapPolygons.js';
import { getTodaysMapping } from '../utils/todaysMapping.js';
import { useDelayedSkeleton } from './Skeleton.jsx';
import { IconButton, Tooltip } from './IconButton.jsx';
import MapActionBar, { CountChip } from './MapActionBar.jsx';
import SplitPlotTool from './SplitPlotTool.jsx';
import TodaysMappingPanel from './TodaysMappingPanel.jsx';
import ParcelMapReportDialog from './ParcelMapReportDialog.jsx';
import PlantingMapToolbar from './PlantingMapToolbar.jsx';
import PlantingKmlTreeSection from './PlantingKmlTreeSection.jsx';
import PlantingFieldInfoCard from './PlantingFieldInfoCard.jsx';
import {
  PlantingDesktopSidebar,
  PlantingMobileSheet,
  PlantingTreePanelBody,
} from './PlantingMapSidebar.jsx';
import PlantingMapDock, {
  PlantingCompassButton,
  PlantingHeadingHud,
  PlantingStatusLegend,
} from './PlantingMapDock.jsx';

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
    name: 'Esri',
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

const DEFAULT_CENTER = [10.8185, 123.0145];
const DEFAULT_ZOOM = 12;
const ZOOM_MARKER_THRESHOLD = 13;
const ZOOM_LABEL_THRESHOLD = 16;
const ZOOM_DETAIL_THRESHOLD = 17;

function escapeLabelHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getManilaIsoDay() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function resolveMapHaloColor(basemapKey) {
  const isLightBasemap = BASEMAPS[basemapKey]?.tone === 'light';
  const token = isLightBasemap ? '--cr-map-halo-on-light' : '--cr-map-halo-on-dark';
  if (typeof window !== 'undefined' && document.documentElement) {
    const val = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    if (val) return val;
  }
  return isLightBasemap ? 'rgba(15, 23, 42, 0.72)' : 'rgba(248, 250, 252, 0.88)';
}

function getFieldRings(field) {
  // Planting fields store Leaflet [lat, lng] rings in coordinates / multiCoordinates
  // (parsed from svg_points / multi_coordinates; GeoJSON [lng, lat] is converted at import/export boundaries).
  if (Array.isArray(field?.multiCoordinates) && field.multiCoordinates.length > 0) {
    return field.multiCoordinates;
  }
  if (Array.isArray(field?.coordinates) && field.coordinates.length >= 3) {
    return [field.coordinates];
  }
  return [];
}

function getRingsBounds(rings) {
  const bounds = L.latLngBounds([]);
  for (const ring of rings || []) {
    if (Array.isArray(ring) && ring.length > 0) {
      bounds.extend(ring);
    }
  }
  return bounds.isValid() ? bounds : null;
}

function ringHasPoint(ring, lat, lng) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i];
    const [yj, xj] = ring[j];
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function ringsToLatLngs(rings) {
  if (!Array.isArray(rings) || rings.length === 0) return [];
  return rings.length === 1 ? rings[0] : rings.map((ring) => [ring]);
}

function ringsToLatLngsWithHoles(rings, holes) {
  const validHoles = Array.isArray(holes)
    ? holes.filter((h) => Array.isArray(h) && h.length >= 3)
    : [];
  if (validHoles.length === 0) return ringsToLatLngs(rings);
  if (rings.length === 1) {
    return [
      rings[0],
      ...validHoles.filter((hole) =>
        hole.some(([lat, lng]) => ringHasPoint(rings[0], Number(lat), Number(lng)))
      ),
    ];
  }
  return rings.map((ring) => [
    ring,
    ...validHoles.filter((hole) =>
      hole.some(([lat, lng]) => ringHasPoint(ring, Number(lat), Number(lng)))
    ),
  ]);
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
    let lat = Number(dmsMatch[1]) + Number(dmsMatch[2]) / 60 + Number(dmsMatch[3]) / 3600;
    if (dmsMatch[4].toUpperCase() === 'S') lat = -lat;
    let lng = Number(dmsMatch[5]) + Number(dmsMatch[6]) / 60 + Number(dmsMatch[7]) / 3600;
    if (dmsMatch[8].toUpperCase() === 'W') lng = -lng;
    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  }

  const stripped = text.replace(/^\(\s*|\s*\)$/g, '').trim();
  const pairMatch = stripped.match(
    /^([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([NSns])?\s*(?:[,;/]|\s+)\s*([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([EWew])?$/
  );
  if (pairMatch) {
    let first = parseFloat(pairMatch[1]);
    let second = parseFloat(pairMatch[3]);
    if (pairMatch[2] && pairMatch[2].toUpperCase() === 'S') first = -Math.abs(first);
    if (pairMatch[4] && pairMatch[4].toUpperCase() === 'W') second = -Math.abs(second);
    if (Number.isFinite(first) && Number.isFinite(second)) {
      if (!pairMatch[2] && !pairMatch[4] && Math.abs(first) > 90 && Math.abs(second) <= 90) {
        return { lat: Number(second.toFixed(6)), lng: Number(first.toFixed(6)) };
      }
      if (Math.abs(first) <= 90 && Math.abs(second) <= 180) {
        return { lat: Number(first.toFixed(6)), lng: Number(second.toFixed(6)) };
      }
    }
  }
  return null;
}

function styleKey(style) {
  return `${style.color}|${style.fillColor}|${style.weight}|${style.opacity}|${style.fillOpacity}`;
}

// 2D rotation-only drag patch so Leaflet panning tracks screen direction when rotated.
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

function snapBearingToNorth(deg) {
  const norm = ((deg % 360) + 360) % 360;
  return norm <= 3 || norm >= 357 ? 0 : norm;
}

function PlantingFieldsError({ error, onRetry }) {
  return (
    <div role="alert" className="px-4 py-4 text-center space-y-2">
      <p className="text-sm font-semibold">Couldn’t load planting fields</p>
      <p className="text-xs text-[var(--harvest-muted)]">{error}</p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-[var(--harvest-primary-solid)] px-3 text-xs font-semibold text-[var(--harvest-on-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
      >
        <RefreshCw className="h-3 w-3" aria-hidden="true" />
        Retry
      </button>
    </div>
  );
}

export default React.memo(function PlantingMapView({
  project,
  fields = [],
  darkMode = false,
  isReadOnly = false,
  isLoading = false,
  loadError = '',
  onRetry,
  onDraftChange,
  onStartRegisterField,
  onUpdateField,
  onDeleteField,
  onMergeFields,
  onUnmergeField,
  onSplitField,
  onApplyFieldCut,
  onResetFieldCut,
  onImportFields,
  onEditField,
  drivePhotos = null,
  onOpenDrivePhotos = null,
  locateFieldRequest = null,
  onConsumeLocateField = null,
  confirmAction,
  showToast,
  mapViewGetterRef,
}) {
  const [viewportW, setViewportW] = useState(() =>
    typeof window === 'undefined' ? 1280 : window.innerWidth
  );
  const isDesktop = viewportW >= 1024;
  const isPhone = viewportW < 768;
  const [isSidePanelOpen, setIsSidePanelOpen] = useState(
    () => (typeof window === 'undefined' ? true : window.innerWidth >= 1024)
  );
  const [panelWidth, setPanelWidth] = useState(330);
  const [isResizing, setIsResizing] = useState(false);
  const [workH, setWorkH] = useState(640);
  const [sheetSnap, setSheetSnap] = useState('peek');
  const [sheetDragH, setSheetDragH] = useState(null);
  const [basemapKey, setBasemapKey] = useState('googleSat');
  const [isLegendOpen, setIsLegendOpen] = useState(
    () => (typeof window === 'undefined' ? false : window.innerWidth >= 1024)
  );
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [openGroups, setOpenGroups] = useState({});
  const [mapZoom, setMapZoom] = useState(DEFAULT_ZOOM);
  const [labelViewportTick, setLabelViewportTick] = useState(0);
  const searchCycleRef = useRef({ query: '', index: 0 });
  const [selectedFieldId, setSelectedFieldId] = useState(null);
  const [hiddenFieldIds, setHiddenFieldIds] = useState([]);
  const [isRotatingMap, setIsRotatingMap] = useState(false);
  const [canvasBox, setCanvasBox] = useState(null);

  const [legendMode, setLegendMode] = useState(() =>
    project?.settings?.legendMode === 'expectedHarvest' ? 'expectedHarvest' : 'age'
  );

  const shownPanelWidth = isDesktop
    ? Math.max(240, Math.min(panelWidth, Math.max(240, viewportW - 360)))
    : 0;

  // Search + red teardrop pin state
  const [coordQuery, setCoordQuery] = useState('');
  const [coordError, setCoordError] = useState('');
  const [searchedPin, setSearchedPin] = useState(null);
  const [isSearchPopupOpen, setIsSearchPopupOpen] = useState(false);
  const [copiedSearchPin, setCopiedSearchPin] = useState(false);
  const [isToolbarSearchFocused, setIsToolbarSearchFocused] = useState(false);

  // Admin GIS modes ('view' | 'draw' | 'reshape' | 'cut') + Merge / Split / KML
  const [mapMode, setMapMode] = useState('view');
  const [draftCoords, setDraftCoords] = useState([]);
  const [draftError, setDraftError] = useState('');
  const [reshapeTargetId, setReshapeTargetId] = useState(null);
  const [reshapeHistory, setReshapeHistory] = useState([]);
  const [cutTargetId, setCutTargetId] = useState(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [isMergeMode, setIsMergeMode] = useState(false);
  const [mergeSelectedIds, setMergeSelectedIds] = useState([]);
  const [splitState, setSplitState] = useState(null);
  const [toolBusy, setToolBusy] = useState(false);
  const [importedKmlFeatures, setImportedKmlFeatures] = useState([]);
  const [activeKmlId, setActiveKmlId] = useState(null);
  const [hiddenKmlIds, setHiddenKmlIds] = useState([]);
  const [hoveredFieldId, setHoveredFieldId] = useState(null);
  const [treeHoveredIds, setTreeHoveredIds] = useState(null);
  const [pulsedFieldIds, setPulsedFieldIds] = useState(null);
  const pulseTimerRef = useRef(0);
  const [isTodayMappingOpen, setIsTodayMappingOpen] = useState(false);
  const [mappingHighlight, setMappingHighlight] = useState(null);
  const [isPickingReport, setIsPickingReport] = useState(false);
  const [reportSelectedIds, setReportSelectedIds] = useState([]);
  const [mapReport, setMapReport] = useState(null);

  const isDrawing = mapMode === 'draw';
  const isReshaping = mapMode === 'reshape';
  const isCuttingHole = mapMode === 'cut';
  const isSplitting = Boolean(splitState);
  const isMapToolActive = mapMode !== 'view' || isMergeMode || isSplitting || isPickingReport;

  const splitWrapperRef = useRef(null);
  const mapViewportRef = useRef(null);
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const backdropTileLayerRef = useRef(null);
  const tileLayerRef = useRef(null);
  const overlayLayerRef = useRef(null);
  const polygonsGroupRef = useRef(null);
  const haloGroupRef = useRef(null);
  const markersGroupRef = useRef(null);
  const drawGroupRef = useRef(null);
  const kmlGroupRef = useRef(null);
  const labelsGroupRef = useRef(null);
  const todayHighlightGroupRef = useRef(null);
  const searchPinGroupRef = useRef(null);
  const todayMappingPanelRef = useRef(null);
  const searchAnchorRef = useRef(null);
  const searchPopupRef = useRef(null);
  const searchChipRef = useRef(null);
  const copyTimerRef = useRef(null);
  const bearingRef = useRef(0);
  const compassNeedleRef = useRef(null);
  const headingBadgeRef = useRef(null);
  const headingValueRef = useRef(null);
  const rotAnimFrameRef = useRef(0);
  const rotationExpandedRef = useRef(false);
  const suppressContextMenuRef = useRef(false);
  const sheetDragRef = useRef(null);

  const fieldLayersRef = useRef(new Map());
  const haloLayersRef = useRef(new Map());
  const markerLayersRef = useRef(new Map());
  const clusterLayersRef = useRef([]);
  const flyToFieldRef = useRef(null);
  const sheetHeightRef = useRef(0);
  const fittedProjectIdRef = useRef(null);
  const handledLocateNonceRef = useRef(0);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const isDrawingRef = useRef(isDrawing);
  isDrawingRef.current = isDrawing;
  const mapModeRef = useRef(mapMode);
  mapModeRef.current = mapMode;
  const isMergeModeRef = useRef(isMergeMode);
  isMergeModeRef.current = isMergeMode;
  const isSplittingRef = useRef(isSplitting);
  isSplittingRef.current = isSplitting;
  const isPickingReportRef = useRef(isPickingReport);
  isPickingReportRef.current = isPickingReport;
  const cutTargetRef = useRef(null);
  const snapEnabledRef = useRef(snapEnabled);
  snapEnabledRef.current = snapEnabled;
  const draftCoordsRef = useRef(draftCoords);
  draftCoordsRef.current = draftCoords;
  const leftInsetRef = useRef(isSidePanelOpen && isDesktop ? shownPanelWidth : 0);
  leftInsetRef.current = isSidePanelOpen && isDesktop ? shownPanelWidth : 0;

  const showSidebarSkeleton = useDelayedSkeleton(isLoading && fields.length === 0);
  const draftAreaHa = useMemo(() => computePlantingFieldAreaHa(draftCoords), [draftCoords]);
  const hasDraft = draftCoords.length > 0;

  useEffect(() => {
    onDraftChange?.(hasDraft);
    return () => onDraftChange?.(false);
  }, [hasDraft, onDraftChange]);

  useEffect(() => {
    setDraftError('');
  }, [draftCoords]);

  useEffect(() => {
    if (!mapViewGetterRef) return undefined;
    mapViewGetterRef.current = () => {
      const map = mapInstanceRef.current;
      if (!map) return null;
      const { lat, lng } = map.getCenter().wrap();
      return { center: [lat, lng], zoom: map.getZoom() };
    };
    return () => { mapViewGetterRef.current = null; };
  }, [mapViewGetterRef]);

  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Reset transient draw/selection/hidden/GIS tool state on project switch
  useEffect(() => {
    setSelectedFieldId(null);
    setMapMode('view');
    setDraftCoords([]);
    setDraftError('');
    setReshapeTargetId(null);
    setReshapeHistory([]);
    setCutTargetId(null);
    setIsMergeMode(false);
    setMergeSelectedIds([]);
    setSplitState(null);
    setImportedKmlFeatures([]);
    setActiveKmlId(null);
    setHiddenKmlIds([]);
    setHoveredFieldId(null);
    setTreeHoveredIds(null);
    setPulsedFieldIds(null);
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    setIsTodayMappingOpen(false);
    setMappingHighlight(null);
    setIsPickingReport(false);
    setReportSelectedIds([]);
    setMapReport(null);
    setSidebarSearch('');
    setSearchedPin(null);
    setIsSearchPopupOpen(false);
    setHiddenFieldIds([]);
    setLegendMode(
      project?.settings?.legendMode === 'expectedHarvest' ? 'expectedHarvest' : 'age'
    );
  }, [project?.id, project?.settings?.legendMode]);

  // Measure split workspace height for tablet/phone bottom sheet snaps
  useEffect(() => {
    const el = splitWrapperRef.current;
    if (!el) return undefined;
    const update = () => {
      const h = el.clientHeight;
      if (h > 0) setWorkH(h);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hiddenFieldSet = useMemo(() => new Set(hiddenFieldIds.map(String)), [hiddenFieldIds]);
  const hiddenKmlSet = useMemo(() => new Set(hiddenKmlIds.map(String)), [hiddenKmlIds]);
  const mergeSet = useMemo(() => new Set(mergeSelectedIds.map(String)), [mergeSelectedIds]);
  const reportSelectedSet = useMemo(() => new Set(reportSelectedIds.map(String)), [reportSelectedIds]);

  const getPhotosForField = useCallback(
    (field) => {
      if (!drivePhotos?.getPhotosForLot || !field) return null;
      return drivePhotos.getPhotosForLot({
        id: field.id,
        planter: field.planterName || '',
        hacienda: field.hacienda || '',
        barangay: field.barangay || '',
        city: field.city || '',
      });
    },
    [drivePhotos]
  );

  const adaptFieldAsLot = useCallback(
    (field) => {
      const config = getPlantingLegendConfig(legendMode);
      const band = getFieldLegendBand(field, legendMode);
      const palette = band?.dark || band || { fill: '#14b8a6', stroke: '#ccfbf1' };
      const bandIndex = config.bands.findIndex((b) => b.key === band?.key);
      return {
        ...field,
        planter: field.planterName || field.variety || 'Unnamed field',
        status: band?.label || 'No planting date',
        reportLegendKey: band?.key || 'no-date',
        reportLegendLabel: band?.label || 'No planting date',
        reportLegendOrder: bandIndex >= 0 ? bandIndex : 99,
        reportStyle: {
          polygonFill: palette.fill,
          polygonStroke: palette.stroke,
        },
        harvestEntries: [],
        hasMappedBoundary: getFieldRings(field).length > 0,
      };
    },
    [legendMode]
  );

  const [mappingDay, setMappingDay] = useState(() => getManilaIsoDay());
  const adaptedFields = useMemo(() => fields.map(adaptFieldAsLot), [fields, adaptFieldAsLot]);
  const todaysMapping = useMemo(
    () => getTodaysMapping(adaptedFields, mappingDay),
    [adaptedFields, mappingDay]
  );

  const reportSelectedFields = useMemo(
    () => fields.filter((f) => reportSelectedSet.has(String(f.id))),
    [fields, reportSelectedSet]
  );

  const selectedField = useMemo(
    () => fields.find((f) => String(f.id) === String(selectedFieldId)) || null,
    [fields, selectedFieldId]
  );
  const reshapeTargetField = useMemo(
    () => fields.find((f) => String(f.id) === String(reshapeTargetId)) || null,
    [fields, reshapeTargetId]
  );
  const cutTargetField = useMemo(
    () => fields.find((f) => String(f.id) === String(cutTargetId)) || null,
    [fields, cutTargetId]
  );
  cutTargetRef.current = cutTargetField;

  const holesMap = useMemo(() => {
    const mapObj = {};
    for (const field of fields) {
      if (Array.isArray(field.holes) && field.holes.length > 0) {
        mapObj[String(field.id)] = field.holes;
      }
    }
    return mapObj;
  }, [fields]);

  const liveCutPreview = useMemo(() => {
    if (!isCuttingHole || !cutTargetField || draftCoords.length < 3) return null;
    return computeCutGeometry(cutTargetField, draftCoords, cutTargetField.holes || []);
  }, [isCuttingHole, cutTargetField, draftCoords]);

  const mergeSelectedFields = useMemo(
    () => fields.filter((f) => mergeSet.has(String(f.id))),
    [fields, mergeSet]
  );
  const mergeTotalHa = useMemo(
    () =>
      Number(
        mergeSelectedFields.reduce((sum, f) => sum + (Number(f.areaHa) || 0), 0).toFixed(2)
      ),
    [mergeSelectedFields]
  );

  const handleToggleHideField = useCallback((field) => {
    const id = String(field.id);
    setHiddenFieldIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleToggleHideFolder = useCallback((groupFields, shouldHide) => {
    const ids = groupFields.map((f) => String(f.id));
    setHiddenFieldIds((prev) => {
      const next = new Set(prev.map(String));
      if (shouldHide) ids.forEach((id) => next.add(id));
      else ids.forEach((id) => next.delete(id));
      return Array.from(next);
    });
  }, []);

  const handleShowAllHidden = useCallback(() => setHiddenFieldIds([]), []);

  // Sidebar grouping by hacienda (fallback "No hacienda")
  const filteredFields = useMemo(() => {
    if (!sidebarSearch.trim()) return fields;
    return fields.filter((field) => matchesPlantingFieldQuery(field, sidebarSearch));
  }, [fields, sidebarSearch]);

  const visibleFilteredFields = useMemo(
    () => filteredFields.filter((f) => !hiddenFieldSet.has(String(f.id))),
    [filteredFields, hiddenFieldSet]
  );

  const mapRenderedFields = useMemo(() => {
    if (!sidebarSearch.trim()) return fields;
    const editIds = new Set(
      [isReshaping ? reshapeTargetId : null, isCuttingHole ? cutTargetId : null]
        .filter((id) => id != null)
        .map(String)
    );
    if (editIds.size === 0) return filteredFields;
    const present = new Set(filteredFields.map((f) => String(f.id)));
    const extras = fields.filter(
      (f) => editIds.has(String(f.id)) && !present.has(String(f.id))
    );
    return extras.length > 0 ? [...filteredFields, ...extras] : filteredFields;
  }, [
    fields,
    filteredFields,
    sidebarSearch,
    isReshaping,
    reshapeTargetId,
    isCuttingHole,
    cutTargetId,
  ]);

  // Legend band counts and unplotted count for visible filtered fields (age or expected-harvest mode)
  const { legendBandCounts, unplottedVisibleCount } = useMemo(() => {
    const config = getPlantingLegendConfig(legendMode);
    const counts = Object.fromEntries(config.bands.map((b) => [b.key, 0]));
    let unplotted = 0;
    for (const field of visibleFilteredFields) {
      const band = getFieldLegendBand(field, legendMode);
      const key = band?.key || config.bands[0]?.key;
      if (key in counts) counts[key] += 1;
      if (getFieldRings(field).length === 0) unplotted += 1;
    }
    return { legendBandCounts: counts, unplottedVisibleCount: unplotted };
  }, [visibleFilteredFields, legendMode]);

  const groupedByHacienda = useMemo(
    () => groupPlantingFieldsForSidebar(filteredFields),
    [filteredFields]
  );

  const handleTreeHoverField = useCallback((fieldId) => {
    setTreeHoveredIds(fieldId != null ? new Set([String(fieldId)]) : null);
  }, []);

  const handleTreeHoverFolder = useCallback((groupFields) => {
    if (!Array.isArray(groupFields) || groupFields.length === 0) {
      setTreeHoveredIds(null);
      return;
    }
    setTreeHoveredIds(new Set(groupFields.map((f) => String(f.id))));
  }, []);

  const pulseFieldIds = useCallback((fieldIds) => {
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    if (!Array.isArray(fieldIds) || fieldIds.length === 0) {
      setPulsedFieldIds(null);
      return;
    }
    setPulsedFieldIds(new Set(fieldIds.map((id) => String(id))));
    pulseTimerRef.current = setTimeout(() => {
      setPulsedFieldIds(null);
    }, 850);
  }, []);

  useEffect(
    () => () => {
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    },
    []
  );

  const collectProjectBounds = useCallback((targetFields) => {
    const bounds = L.latLngBounds([]);
    for (const field of targetFields || []) {
      const cached = fieldLayersRef.current.get(field.id);
      if (cached?.bounds?.isValid()) {
        bounds.extend(cached.bounds);
        continue;
      }
      const rings = getFieldRings(field);
      for (const ring of rings) {
        if (ring.length > 0) bounds.extend(ring);
      }
      if (rings.length === 0 && Number.isFinite(field.latitude) && Number.isFinite(field.longitude)) {
        bounds.extend([field.latitude, field.longitude]);
      }
    }
    return bounds.isValid() ? bounds : null;
  }, []);

  const fitBoundsWithSidebar = useCallback(
    (bounds, { animate = true, maxZoom = 17 } = {}) => {
      const map = mapInstanceRef.current;
      if (!map || !bounds || !bounds.isValid()) return;
      const leftPad = (leftInsetRef.current || 0) + 40;
      const rightPad = !isPhone && selectedFieldId != null ? 320 : 40;
      const bottomPad = isPhone ? Math.max(40, Math.min(240, (sheetHeightRef.current || 0) + 24)) : 40;
      map.fitBounds(bounds, {
        paddingTopLeft: [leftPad, 40],
        paddingBottomRight: [rightPad, bottomPad],
        maxZoom,
        animate,
        duration: animate ? 0.45 : 0,
      });
    },
    [isPhone, selectedFieldId]
  );

  const handleZoomToAllFields = useCallback(() => {
    const targetFields =
      visibleFilteredFields.length > 0
        ? visibleFilteredFields
        : filteredFields.length > 0
          ? filteredFields
          : fieldsRef.current;
    const bounds = collectProjectBounds(targetFields);
    if (bounds) {
      fitBoundsWithSidebar(bounds, { animate: true, maxZoom: 17 });
      return;
    }
    const startView = project?.settings?.startView;
    if (
      mapInstanceRef.current &&
      Array.isArray(startView?.center) &&
      startView.center.length === 2
    ) {
      mapInstanceRef.current.setView(startView.center, startView.zoom || DEFAULT_ZOOM, {
        animate: true,
      });
    }
  }, [
    collectProjectBounds,
    fitBoundsWithSidebar,
    visibleFilteredFields,
    filteredFields,
    project?.settings?.startView,
  ]);

  const handleFocusFolder = useCallback(
    (groupFields) => {
      const visible = (groupFields || []).filter((f) => !hiddenFieldSet.has(String(f.id)));
      const bounds = collectProjectBounds(visible.length > 0 ? visible : groupFields);
      if (bounds) {
        fitBoundsWithSidebar(bounds, { animate: true, maxZoom: 17 });
      }
    },
    [collectProjectBounds, fitBoundsWithSidebar, hiddenFieldSet]
  );

  // Keep search label chip and open card clamped in viewport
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

    const place = (el, gapAbove, gapBelow) => {
      if (!el) return;
      let pos = null;
      if (pin) {
        const x = pin.left - vpRect.left;
        const tipY = pin.top - vpRect.top;
        const pinTopY = tipY - 34;
        if (x >= minLeft - 16 && x <= vpRect.width + 16 && tipY >= -16 && tipY <= vpRect.height + 16) {
          const halfW = el.offsetWidth / 2;
          const clampedMin = minLeft + halfW;
          const clampedMax = Math.max(clampedMin, maxRight - halfW);
          const left = Math.max(clampedMin, Math.min(clampedMax, x));
          const below = pinTopY - gapAbove - el.offsetHeight < minTop;
          const rawTop = below ? tipY + gapBelow : pinTopY - gapAbove;
          const top = below
            ? Math.min(rawTop, Math.max(minTop, maxBottom - el.offsetHeight))
            : Math.max(minTop + el.offsetHeight, rawTop);
          const tip = Math.max(12, Math.min(el.offsetWidth - 12, x - left + halfW));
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

    place(popup, 8, 12);
    place(chip, 6, 10);
  }, []);

  // Initialize Leaflet map once with shared canvas renderer
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return undefined;

    const startView = project?.settings?.startView;
    const initialCenter =
      Array.isArray(startView?.center) && startView.center.length === 2
        ? startView.center
        : DEFAULT_CENTER;
    const initialZoom = Number.isFinite(startView?.zoom) ? startView.zoom : DEFAULT_ZOOM;

    const guardCanvasRenderer = (renderer) => {
      if (!renderer || renderer.__caneSafeGuard) return renderer;
      renderer.__caneSafeGuard = true;
      const origClear = renderer._clear;
      const origRedraw = renderer._redraw;
      const origRequestRedraw = renderer._requestRedraw;
      const origOnRemove = renderer.onRemove;

      if (typeof origClear === 'function') {
        renderer._clear = function (...args) {
          if (!this._ctx || !this._map) {
            if (this._redrawRequest) {
              L.Util.cancelAnimFrame(this._redrawRequest);
              this._redrawRequest = null;
            }
            return;
          }
          return origClear.apply(this, args);
        };
      }
      if (typeof origRedraw === 'function') {
        renderer._redraw = function (...args) {
          if (!this._ctx || !this._map) {
            if (this._redrawRequest) {
              L.Util.cancelAnimFrame(this._redrawRequest);
              this._redrawRequest = null;
            }
            return;
          }
          return origRedraw.apply(this, args);
        };
      }
      if (typeof origRequestRedraw === 'function') {
        renderer._requestRedraw = function (...args) {
          if (!this._ctx || !this._map) return;
          return origRequestRedraw.apply(this, args);
        };
      }
      if (typeof origOnRemove === 'function') {
        renderer.onRemove = function (...args) {
          if (this._redrawRequest) {
            L.Util.cancelAnimFrame(this._redrawRequest);
            this._redrawRequest = null;
          }
          const res = origOnRemove.apply(this, args);
          if (this._redrawRequest) {
            L.Util.cancelAnimFrame(this._redrawRequest);
            this._redrawRequest = null;
          }
          return res;
        };
      }
      return renderer;
    };

    const canvasRenderer = guardCanvasRenderer(L.canvas({ padding: 0.5, tolerance: 4 }));
    const map = L.map(container, {
      center: initialCenter,
      zoom: initialZoom,
      minZoom: 10,
      maxZoom: 22,
      zoomControl: false,
      attributionControl: false,
      doubleClickZoom: false,
      boxZoom: false,
      fadeAnimation: false,
      wheelPxPerZoomLevel: 150,
      wheelDebounceTime: 60,
      trackResize: false, // The ResizeObserver manages the map size.
      preferCanvas: true,
      renderer: canvasRenderer,
    });
    if (typeof map._createRenderer === 'function') {
      const origCreateRenderer = map._createRenderer;
      map._createRenderer = function (...args) {
        return guardCanvasRenderer(origCreateRenderer.apply(this, args));
      };
    }

    patchDraggableForRotation(map.dragging._draggable, bearingRef);

    haloGroupRef.current = L.featureGroup();
    polygonsGroupRef.current = L.featureGroup();
    markersGroupRef.current = L.featureGroup();
    labelsGroupRef.current = L.featureGroup();
    if (initialZoom < ZOOM_MARKER_THRESHOLD) {
      markersGroupRef.current.addTo(map);
    } else {
      haloGroupRef.current.addTo(map);
      polygonsGroupRef.current.addTo(map);
      if (initialZoom >= ZOOM_LABEL_THRESHOLD) {
        labelsGroupRef.current.addTo(map);
      }
    }
    todayHighlightGroupRef.current = L.featureGroup().addTo(map);
    drawGroupRef.current = L.featureGroup().addTo(map);
    kmlGroupRef.current = L.featureGroup().addTo(map);
    searchPinGroupRef.current = L.featureGroup().addTo(map);
    mapInstanceRef.current = map;

    let zoomTrackFrame = 0;
    const stopZoomTracking = () => {
      cancelAnimationFrame(zoomTrackFrame);
      zoomTrackFrame = 0;
    };
    const startZoomTracking = () => {
      if (!searchPopupRef.current && !searchChipRef.current) return;
      stopZoomTracking();
      const tick = () => {
        syncSearchPopupPosition();
        zoomTrackFrame = requestAnimationFrame(tick);
      };
      zoomTrackFrame = requestAnimationFrame(tick);
    };

    const handleZoomChange = () => {
      stopZoomTracking();
      const z = map.getZoom();
      setMapZoom(z);
      const showPolys = z >= ZOOM_MARKER_THRESHOLD;
      const showLabels = z >= ZOOM_LABEL_THRESHOLD;
      if (showPolys) {
        if (map.hasLayer(markersGroupRef.current)) map.removeLayer(markersGroupRef.current);
        if (!map.hasLayer(haloGroupRef.current)) haloGroupRef.current.addTo(map);
        if (!map.hasLayer(polygonsGroupRef.current)) polygonsGroupRef.current.addTo(map);
      } else {
        if (map.hasLayer(haloGroupRef.current)) map.removeLayer(haloGroupRef.current);
        if (map.hasLayer(polygonsGroupRef.current)) map.removeLayer(polygonsGroupRef.current);
        if (!map.hasLayer(markersGroupRef.current)) markersGroupRef.current.addTo(map);
      }
      if (showLabels) {
        if (!map.hasLayer(labelsGroupRef.current)) labelsGroupRef.current.addTo(map);
      } else if (map.hasLayer(labelsGroupRef.current)) {
        map.removeLayer(labelsGroupRef.current);
      }
      const smoothFactor = lowZoomSmoothFactor(z);
      fieldLayersRef.current.forEach((entry) => {
        if (entry.layer.options.smoothFactor !== smoothFactor) {
          entry.layer.options.smoothFactor = smoothFactor;
          entry.layer.redraw?.();
        }
      });
      syncSearchPopupPosition();
    };

    const handleMapClick = (event) => {
      const mode = mapModeRef.current;
      if (mode !== 'draw' && mode !== 'cut') return;
      // Leaflet click provides [lat, lng]; store directly in Leaflet [lat, lng] ring format.
      const point = event.latlng.wrap();
      let lat = Number(point.lat.toFixed(6));
      let lng = Number(point.lng.toFixed(6));
      if (mode === 'cut' && snapEnabledRef.current && cutTargetRef.current) {
        const outerRings = getFieldRings(cutTargetRef.current);
        const snapped = snapPointToLotBoundary([lat, lng], outerRings, map);
        if (snapped?.snapped && Array.isArray(snapped.point)) {
          lat = Number(snapped.point[0].toFixed(6));
          lng = Number(snapped.point[1].toFixed(6));
        }
      }
      setDraftCoords((prev) =>
        prev.some(([y, x]) => y === lat && x === lng) ? prev : [...prev, [lat, lng]]
      );
    };

    const handleMoveEndForLabels = () => {
      if (map.getZoom() >= ZOOM_LABEL_THRESHOLD) {
        setLabelViewportTick((v) => v + 1);
      }
    };

    map.on('zoomstart', startZoomTracking);
    map.on('zoomend', handleZoomChange);
    map.on('moveend', handleMoveEndForLabels);
    map.on('move zoom viewreset', syncSearchPopupPosition);
    map.on('click', handleMapClick);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ pan: true, animate: false });
      syncSearchPopupPosition();
    });
    resizeObserver.observe(container);

    return () => {
      mapInstanceRef.current = null;
      resizeObserver.disconnect();
      stopZoomTracking();
      map.off('zoomstart', startZoomTracking);
      map.off('zoomend', handleZoomChange);
      map.off('moveend', handleMoveEndForLabels);
      map.off('move zoom viewreset', syncSearchPopupPosition);
      map.off('click', handleMapClick);

      const cancelAllCanvasRedraws = () => {
        const renderers = [
          canvasRenderer,
          map._renderer,
          ...(map._paneRenderers ? Object.values(map._paneRenderers) : []),
        ];
        for (const r of renderers) {
          if (r?._redrawRequest) {
            L.Util.cancelAnimFrame(r._redrawRequest);
            r._redrawRequest = null;
          }
        }
      };

      const groupRefs = [
        haloGroupRef,
        polygonsGroupRef,
        markersGroupRef,
        labelsGroupRef,
        todayHighlightGroupRef,
        drawGroupRef,
        kmlGroupRef,
        searchPinGroupRef,
      ];
      for (const ref of groupRefs) {
        try {
          ref.current?.clearLayers?.();
        } catch {}
        ref.current = null;
      }

      cancelAllCanvasRedraws();
      map.stop();
      // Settle any active zoom before Leaflet removes its panes.
      map._onZoomTransitionEnd?.();
      cancelAllCanvasRedraws();
      map.remove();
      cancelAllCanvasRedraws();
      backdropTileLayerRef.current = null;
      tileLayerRef.current = null;
      overlayLayerRef.current = null;
      fieldLayersRef.current = new Map();
      haloLayersRef.current = new Map();
      markerLayersRef.current = new Map();
    };
  }, [syncSearchPopupPosition]);

  // Basemap layer sync
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const config = BASEMAPS[basemapKey] || BASEMAPS.googleSat;
    const previousLayers = [backdropTileLayerRef.current, tileLayerRef.current, overlayLayerRef.current];

    const nextBackdrop = L.tileLayer(config.url, {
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

    const nextTile = L.tileLayer(config.url, {
      attribution: config.attribution,
      subdomains: config.subdomains || 'abc',
      detectRetina: false,
      maxNativeZoom: config.maxNativeZoom,
      maxZoom: config.maxZoom,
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
    overlayLayerRef.current = nextOverlay;

    // Keep the outgoing imagery visible until the new tiles load, as in Harvest.
    const finishHandoff = () => {
      clearTimeout(fallbackTimer);
      nextTile.off('load', finishHandoff);
      previousLayers.forEach((layer) => {
        if (layer && map.hasLayer(layer)) map.removeLayer(layer);
      });
    };
    nextTile.once('load', finishHandoff);
    const fallbackTimer = setTimeout(finishHandoff, 1500);
    return finishHandoff;
  }, [basemapKey]);

  // Reconcile planting field polygons, halos, and low-zoom markers using shared canvas renderer
  useEffect(() => {
    const map = mapInstanceRef.current;
    const polyGroup = polygonsGroupRef.current;
    const haloGroup = haloGroupRef.current;
    const markerGroup = markersGroupRef.current;
    if (!map || !polyGroup || !haloGroup || !markerGroup) return;

    const haloColor = resolveMapHaloColor(basemapKey);
    const currentZoom = map.getZoom();
    const isHighZoom = currentZoom >= ZOOM_DETAIL_THRESHOLD;
    const themeKey = darkMode ? 'dark' : 'light';

    const getFieldStyle = (field, sel) => {
      const band = getFieldLegendBand(field, legendMode);
      const palette = band?.[themeKey] || band || { fill: '#14b8a6', stroke: '#0f766e' };
      const fieldId = String(field.id);
      const isMergeSel = Boolean(sel.isMergeMode && sel.mergeSet?.has(fieldId));
      const isReportSel = Boolean(sel.isPickingReport && sel.reportSelectedSet?.has(fieldId));
      const isHovered =
        String(sel.hoveredId) === fieldId || Boolean(sel.treeHoveredSet?.has(fieldId));
      const isPulsed = Boolean(sel.pulsedSet?.has(fieldId));
      const selected = sel.isMergeMode
        ? isMergeSel
        : sel.isPickingReport
          ? isReportSel
          : String(sel.selectedId) === fieldId;
      return {
        selected,
        style: {
          color: isMergeSel
            ? '#f5f3ff'
            : isReportSel
              ? '#e0f2fe'
              : isPulsed
                ? '#ffffff'
                : selected || isHovered
                  ? '#f8fafc'
                  : palette.stroke,
          fillColor: isMergeSel ? '#7c3aed' : isReportSel ? '#0284c7' : palette.fill,
          weight: isPulsed ? 4 : selected ? 3 : isHovered ? 2.5 : isHighZoom ? 2 : 1.5,
          opacity: isPulsed ? 1 : 0.95,
          fillOpacity:
            isMergeSel || isReportSel
              ? 0.65
              : isPulsed
                ? 0.72
                : selected
                  ? 0.62
                  : isHovered
                    ? 0.56
                    : 0.44,
        },
      };
    };

    const handleFieldLayerClick = (field) => {
      if (isSplittingRef.current) return;
      if (mapModeRef.current !== 'view') return;
      if (isMergeModeRef.current) {
        const id = String(field.id);
        setMergeSelectedIds((prev) =>
          prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
        return;
      }
      if (isPickingReportRef.current) {
        const id = String(field.id);
        setReportSelectedIds((prev) =>
          prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
        return;
      }
      if (map.getZoom() < ZOOM_MARKER_THRESHOLD && flyToFieldRef.current) {
        flyToFieldRef.current(field);
        return;
      }
      setSelectedFieldId(field.id);
    };

    reconcileLotPolygons({
      lots: mapRenderedFields,
      group: polyGroup,
      layerMap: fieldLayersRef.current,
      isEditingMapMode: isReshaping || isCuttingHole,
      editingLotId: isReshaping ? reshapeTargetId : isCuttingHole ? cutTargetId : null,
      holesMap,
      hiddenLotSet: hiddenFieldSet,
      selection: {
        selectedId: selectedFieldId,
        hoveredId: hoveredFieldId,
        treeHoveredSet: treeHoveredIds,
        pulsedSet: pulsedFieldIds,
        isMergeMode,
        mergeSet,
        isPickingReport,
        reportSelectedSet,
      },
      getLotRings: getFieldRings,
      getRingsBounds,
      ringsToLatLngsWithHoles,
      getLotStyle: getFieldStyle,
      styleKey,
      onPolygonMouseOver: (field) => setHoveredFieldId(field.id),
      onPolygonMouseOut: () => setHoveredFieldId(null),
      onPolygonClick: handleFieldLayerClick,
      zoom: currentZoom,
    });

    // Sync thin halos (geometry- and style-keyed to avoid 184x setLatLngs on hover)
    const activeHaloIds = new Set();
    const lowZoomCandidates = [];
    for (const field of mapRenderedFields) {
      if (hiddenFieldSet.has(String(field.id))) continue;
      if (
        (isReshaping && String(field.id) === String(reshapeTargetId)) ||
        (isCuttingHole && String(field.id) === String(cutTargetId))
      ) {
        continue;
      }
      const rings = getFieldRings(field);
      if (rings.length === 0) continue;
      activeHaloIds.add(field.id);

      const fieldId = String(field.id);
      const isMergeSel = Boolean(isMergeMode && mergeSet.has(fieldId));
      const isReportSel = Boolean(isPickingReport && reportSelectedSet?.has(fieldId));
      const isSel = isMergeMode
        ? isMergeSel
        : isPickingReport
          ? isReportSel
          : String(selectedFieldId) === fieldId;
      const isHover =
        String(hoveredFieldId) === fieldId || Boolean(treeHoveredIds?.has(fieldId));
      const isPulsed = Boolean(pulsedFieldIds?.has(fieldId));
      const fieldHoles = holesMap[fieldId] || [];

      const hStyle = {
        color: haloColor,
        weight: isPulsed ? 6.5 : isSel ? 5 : isHover ? 4.5 : isHighZoom ? 3.5 : 2.5,
        opacity: isPulsed ? 1 : isSel ? 0.95 : isHover ? 0.9 : 0.72,
        fill: false,
        interactive: false,
      };
      const geomKey = `${rings.length}|${rings.map((r) => r.length).join(',')}|${fieldHoles.length}|${Number(field.areaHa || 0).toFixed(2)}`;
      const hStyleKey = `${hStyle.color}|${hStyle.weight}|${hStyle.opacity}`;
      const existingHalo = haloLayersRef.current.get(field.id);
      if (existingHalo) {
        if (existingHalo.geomKey !== geomKey) {
          existingHalo.layer.setLatLngs(ringsToLatLngsWithHoles(rings, fieldHoles));
          existingHalo.geomKey = geomKey;
        }
        if (existingHalo.styleKey !== hStyleKey) {
          existingHalo.layer.setStyle(hStyle);
          existingHalo.styleKey = hStyleKey;
        }
      } else {
        const haloPoly = L.polygon(ringsToLatLngsWithHoles(rings, fieldHoles), {
          ...hStyle,
          renderer: map.options.renderer,
        }).addTo(haloGroup);
        haloLayersRef.current.set(field.id, {
          layer: haloPoly,
          geomKey,
          styleKey: hStyleKey,
        });
      }

      if (
        currentZoom < ZOOM_MARKER_THRESHOLD &&
        Number.isFinite(field.latitude) &&
        Number.isFinite(field.longitude)
      ) {
        lowZoomCandidates.push(field);
      }
    }

    for (const [id, entry] of haloLayersRef.current.entries()) {
      if (!activeHaloIds.has(id)) {
        haloGroup.removeLayer(entry.layer);
        haloLayersRef.current.delete(id);
      }
    }

    // Clear prior low-zoom cluster badges
    for (const clusterMarker of clusterLayersRef.current) {
      markerGroup.removeLayer(clusterMarker);
    }
    clusterLayersRef.current = [];

    // Built-in screen-space clustering at low zoom (zoom < ZOOM_MARKER_THRESHOLD)
    const activeSingleMarkerIds = new Set();
    if (currentZoom < ZOOM_MARKER_THRESHOLD && lowZoomCandidates.length > 0) {
      const CLUSTER_RADIUS_PX = 44;
      const radiusSq = CLUSTER_RADIUS_PX * CLUSTER_RADIUS_PX;
      const clusters = [];
      for (const field of lowZoomCandidates) {
        const pt = map.latLngToLayerPoint([field.latitude, field.longitude]);
        let matched = null;
        for (const cluster of clusters) {
          const dx = pt.x - cluster.px;
          const dy = pt.y - cluster.py;
          if (dx * dx + dy * dy <= radiusSq) {
            matched = cluster;
            break;
          }
        }
        if (matched) {
          const n = matched.fields.length;
          matched.px = (matched.px * n + pt.x) / (n + 1);
          matched.py = (matched.py * n + pt.y) / (n + 1);
          matched.latSum += field.latitude;
          matched.lngSum += field.longitude;
          matched.haSum += Number(field.areaHa) || 0;
          matched.fields.push(field);
        } else {
          clusters.push({
            px: pt.x,
            py: pt.y,
            latSum: field.latitude,
            lngSum: field.longitude,
            haSum: Number(field.areaHa) || 0,
            fields: [field],
          });
        }
      }

      for (const cluster of clusters) {
        if (cluster.fields.length >= 2) {
          const count = cluster.fields.length;
          const avgLat = cluster.latSum / count;
          const avgLng = cluster.lngSum / count;
          const size = count >= 50 ? 22 : count >= 15 ? 19 : 16;
          const clusterTitle = `${count} fields · ${cluster.haSum.toFixed(2)} ha — click to zoom in`;
          const clusterMarker = L.marker([avgLat, avgLng], {
            title: clusterTitle,
            icon: L.divIcon({
              className: 'cane-planting-cluster-host',
              iconSize: [size, size],
              iconAnchor: [size / 2, size / 2],
              html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:#0f766e;border:2px solid #ccfbf1;box-shadow:0 2px 6px rgba(15,23,42,0.45);cursor:pointer;"></div>`,
            }),
          });
          const memberFields = cluster.fields;
          clusterMarker.on('click', () => {
            const bounds = collectProjectBounds(memberFields);
            if (bounds && bounds.isValid()) {
              const sw = bounds.getSouthWest();
              const ne = bounds.getNorthEast();
              if (Math.abs(ne.lat - sw.lat) < 0.0002 && Math.abs(ne.lng - sw.lng) < 0.0002) {
                map.flyTo([avgLat, avgLng], Math.max(ZOOM_MARKER_THRESHOLD + 1, currentZoom + 2), {
                  animate: true,
                  duration: 0.4,
                });
              } else {
                fitBoundsWithSidebar(bounds, {
                  animate: true,
                  maxZoom: Math.max(ZOOM_MARKER_THRESHOLD + 2, currentZoom + 3),
                });
              }
            } else {
              map.flyTo([avgLat, avgLng], Math.max(ZOOM_MARKER_THRESHOLD + 1, currentZoom + 2), {
                animate: true,
                duration: 0.4,
              });
            }
          });
          clusterMarker.addTo(markerGroup);
          clusterLayersRef.current.push(clusterMarker);
        } else {
          const field = cluster.fields[0];
          const fieldId = String(field.id);
          activeSingleMarkerIds.add(field.id);
          const band = getFieldLegendBand(field, legendMode);
          const palette = band?.[themeKey] || band || { fill: '#14b8a6', stroke: '#0f766e' };
          const isMergeSel = Boolean(isMergeMode && mergeSet.has(fieldId));
          const isReportSel = Boolean(isPickingReport && reportSelectedSet?.has(fieldId));
          const isSel = isMergeMode
            ? isMergeSel
            : isPickingReport
              ? isReportSel
              : String(selectedFieldId) === fieldId;
          const isHover =
            String(hoveredFieldId) === fieldId || Boolean(treeHoveredIds?.has(fieldId));
          const mStyle = {
            radius: isSel ? 8 : isHover ? 7.5 : 6,
            color: haloColor,
            fillColor: isMergeSel ? '#7c3aed' : isReportSel ? '#0284c7' : palette.fill,
            weight: isSel ? 2.5 : isHover ? 2 : 1.5,
            opacity: 0.95,
            fillOpacity: 0.92,
          };
          const mStyleKey = `${mStyle.radius}|${mStyle.color}|${mStyle.fillColor}|${mStyle.weight}`;
          const existingMarker = markerLayersRef.current.get(field.id);
          if (existingMarker) {
            existingMarker.field = field;
            if (
              existingMarker.lat !== field.latitude ||
              existingMarker.lng !== field.longitude
            ) {
              existingMarker.marker.setLatLng([field.latitude, field.longitude]);
              existingMarker.lat = field.latitude;
              existingMarker.lng = field.longitude;
            }
            if (existingMarker.styleKey !== mStyleKey) {
              existingMarker.marker.setStyle(mStyle);
              existingMarker.styleKey = mStyleKey;
            }
          } else {
            const entry = {
              field,
              lat: field.latitude,
              lng: field.longitude,
              styleKey: mStyleKey,
              marker: null,
            };
            const marker = L.circleMarker([field.latitude, field.longitude], {
              ...mStyle,
              renderer: map.options.renderer,
            });
            marker.on('click', () => handleFieldLayerClick(entry.field));
            marker.on('mouseover', () => setHoveredFieldId(entry.field.id));
            marker.on('mouseout', () => setHoveredFieldId(null));
            marker.addTo(markerGroup);
            entry.marker = marker;
            markerLayersRef.current.set(field.id, entry);
          }
        }
      }
    }

    for (const [id, entry] of markerLayersRef.current.entries()) {
      if (!activeSingleMarkerIds.has(id)) {
        markerGroup.removeLayer(entry.marker);
        markerLayersRef.current.delete(id);
      }
    }
  }, [
    mapRenderedFields,
    mapZoom,
    selectedFieldId,
    hoveredFieldId,
    treeHoveredIds,
    pulsedFieldIds,
    darkMode,
    basemapKey,
    hiddenFieldSet,
    legendMode,
    holesMap,
    isMergeMode,
    mergeSet,
    isPickingReport,
    reportSelectedSet,
    isReshaping,
    reshapeTargetId,
    isCuttingHole,
    cutTargetId,
    collectProjectBounds,
    fitBoundsWithSidebar,
  ]);

  // Viewport-culled, collision-suppressed labels at high zoom (zoom >= ZOOM_LABEL_THRESHOLD).
  useEffect(() => {
    const map = mapInstanceRef.current;
    const labelGroup = labelsGroupRef.current;
    if (!map || !labelGroup) return;
    labelGroup.clearLayers();
    if (map.getZoom() < ZOOM_LABEL_THRESHOLD) return;
    const paddedBounds = map.getBounds()?.pad(0.15);
    const placedBoxes = [];
    const LABEL_HALF_W = 72;
    const LABEL_HALF_H = 18;
    for (const field of mapRenderedFields) {
      if (hiddenFieldSet.has(String(field.id))) continue;
      if (
        (isReshaping && String(field.id) === String(reshapeTargetId)) ||
        (isCuttingHole && String(field.id) === String(cutTargetId))
      ) {
        continue;
      }
      if (!Number.isFinite(field.latitude) || !Number.isFinite(field.longitude)) continue;
      if (paddedBounds && !paddedBounds.contains([field.latitude, field.longitude])) continue;
      const pt = map.latLngToContainerPoint([field.latitude, field.longitude]);
      const isSelected = String(selectedFieldId) === String(field.id);
      if (!isSelected) {
        let collides = false;
        for (const box of placedBoxes) {
          if (
            Math.abs(pt.x - box.x) < LABEL_HALF_W * 2 &&
            Math.abs(pt.y - box.y) < LABEL_HALF_H * 2
          ) {
            collides = true;
            break;
          }
        }
        if (collides) continue;
      }
      placedBoxes.push({ x: pt.x, y: pt.y });
      const title = escapeLabelHtml(String(field.planterName || 'Unnamed planter'));
      const sub = escapeLabelHtml(
        `${Number(field.areaHa || 0).toFixed(2)} ha${field.ageMonths != null ? ` · ${field.ageMonths} mo` : ''}`
      );
      L.marker([field.latitude, field.longitude], {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: 'cane-planting-label-host',
          iconSize: [0, 0],
          iconAnchor: [0, 0],
          html:
            '<div class="cane-map-label-pill" style="position:absolute;left:0;top:0;width:max-content;max-width:170px;transform:translate(-50%,-50%) rotate(calc(-1 * var(--map-bearing, 0deg)));padding:3px 7px;border-radius:6px;background:rgba(15,23,42,0.82);border:1px solid rgba(255,255,255,0.22);box-shadow:0 1px 4px rgba(0,0,0,0.38);text-align:center;pointer-events:none;overflow:hidden;">' +
            `<div class="cane-map-label-title" style="font-weight:700;font-size:11px;line-height:1.2;color:#ffffff;letter-spacing:0.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${title}</div>` +
            `<div class="cane-map-label-sub" style="font-weight:600;font-size:10px;line-height:1.2;color:rgba(226,232,240,0.92);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;">${sub}</div>` +
            '</div>',
        }),
      }).addTo(labelGroup);
    }
  }, [
    mapRenderedFields,
    mapZoom,
    labelViewportTick,
    selectedFieldId,
    hiddenFieldSet,
    isReshaping,
    reshapeTargetId,
    isCuttingHole,
    cutTargetId,
  ]);

  // Render Today's Mapping highlight polygons
  useEffect(() => {
    const group = todayHighlightGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (!mappingHighlight?.lots?.length) return;
    for (const item of mappingHighlight.lots) {
      const rings = getFieldRings(item);
      if (rings.length === 0) continue;
      L.polygon(ringsToLatLngsWithHoles(rings, item.holes || []), {
        color: '#38bdf8',
        fillColor: '#0ea5e9',
        weight: 3.5,
        fillOpacity: 0.32,
        interactive: false,
      }).addTo(group);
    }
  }, [mappingHighlight]);

  // Fit-to-bounds ONLY on first load of a project or switching projects (NEVER on field add/edit/delete/realtime).
  const projectId = project?.id || null;
  const hasFieldsInProject = fields.length > 0;

  useEffect(() => {
    setMapMode('view');
    setDraftCoords([]);
    setSelectedFieldId(null);
    setSidebarSearch('');
  }, [projectId]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !projectId) return;
    if (fittedProjectIdRef.current === projectId) return;
    if (isLoading && !hasFieldsInProject) return;
    if (loadError && !hasFieldsInProject) return;

    fittedProjectIdRef.current = projectId;
    if (hasFieldsInProject) {
      const bounds = collectProjectBounds(fieldsRef.current);
      if (bounds) {
        fitBoundsWithSidebar(bounds, { animate: false, maxZoom: 17 });
      }
      return;
    }

    const startView = project?.settings?.startView;
    if (Array.isArray(startView?.center) && startView.center.length === 2) {
      map.setView(startView.center, startView.zoom || DEFAULT_ZOOM, { animate: false });
    }
  }, [projectId, isLoading, loadError, hasFieldsInProject, project?.settings?.startView, collectProjectBounds, fitBoundsWithSidebar]);

  const handleCancelMapMode = useCallback(() => {
    setMapMode('view');
    setDraftCoords([]);
    setDraftError('');
    setReshapeTargetId(null);
    setReshapeHistory([]);
    setCutTargetId(null);
    setIsMergeMode(false);
    setMergeSelectedIds([]);
    setIsPickingReport(false);
    setReportSelectedIds([]);
    setSplitState(null);
  }, []);

  const openPlantingReport = useCallback(
    (targetFields = []) => {
      const parcels = (targetFields || [])
        .map((field) => {
          const rings = getFieldRings(field);
          if (rings.length === 0) return null;
          const fieldHoles = holesMap[String(field.id)] || [];
          const polygons = rings.map((outer) => [
            outer,
            ...fieldHoles.filter((hole) =>
              hole.some(([lat, lng]) => ringHasPoint(outer, Number(lat), Number(lng)))
            ),
          ]);
          return {
            lot: adaptFieldAsLot(field),
            polygons,
          };
        })
        .filter(Boolean);
      if (parcels.length > 0) {
        setMapReport({ parcels });
      }
    },
    [holesMap, adaptFieldAsLot]
  );

  const handleReportAction = useCallback(() => {
    if (isPickingReport) {
      if (reportSelectedFields.length > 0) {
        openPlantingReport(reportSelectedFields);
        setIsPickingReport(false);
        setReportSelectedIds([]);
      }
      return;
    }
    if (selectedField) {
      openPlantingReport([selectedField]);
      return;
    }
    handleCancelMapMode();
    setIsTodayMappingOpen(false);
    setIsPickingReport(true);
    setReportSelectedIds([]);
  }, [isPickingReport, reportSelectedFields, selectedField, openPlantingReport, handleCancelMapMode]);

  const highlightTodayMapping = useCallback(
    (lotId, mappedLots) => {
      setMappingHighlight({ day: mappingDay, lotId, lots: mappedLots || [] });
      const bounds = collectProjectBounds(mappedLots || []);
      if (bounds) fitBoundsWithSidebar(bounds, { animate: true, maxZoom: 17 });
      if (isPhone) setIsTodayMappingOpen(false);
    },
    [mappingDay, collectProjectBounds, fitBoundsWithSidebar, isPhone]
  );

  const handleFinishDraw = useCallback(() => {
    const pts = draftCoordsRef.current;
    if (!Array.isArray(pts) || pts.length < 3) return;
    const areaHa = computePlantingFieldAreaHa(pts);
    // Turf polygons are closed rings in [lng, lat] order.
    const ring = pts.map(([lat, lng]) => [lng, lat]);
    const boundary = polygon([[...ring, ring[0]]]);
    if (!(areaHa > 0) || !booleanValid(boundary) || kinks(boundary).features.length > 0) {
      setDraftError('Draw a field with a measurable area and edges that don’t cross. Use Undo to correct the boundary.');
      return;
    }
    setMapMode('view');
    setDraftCoords([]);
    onStartRegisterField?.({
      coordinates: pts,
      areaHa,
    });
  }, [onStartRegisterField]);

  const handleCancelDraw = handleCancelMapMode;

  const handleUndoDraftVertex = useCallback(() => {
    if (mapModeRef.current === 'reshape') {
      setReshapeHistory((hist) => {
        if (hist.length === 0) return hist;
        const previous = hist[hist.length - 1];
        setDraftCoords(previous);
        return hist.slice(0, -1);
      });
      setDraftError('');
      return;
    }
    setDraftCoords((prev) => prev.slice(0, -1));
    setDraftError('');
  }, []);

  const handleClearDraft = useCallback(() => {
    setDraftCoords([]);
    setDraftError('');
  }, []);

  const handleToggleDraw = useCallback(() => {
    if (isDrawing) {
      handleCancelMapMode();
    } else {
      handleCancelMapMode();
      setMapMode('draw');
    }
  }, [isDrawing, handleCancelMapMode]);

  const handleToggleMergeMode = useCallback(() => {
    if (isMergeMode) {
      setIsMergeMode(false);
      setMergeSelectedIds([]);
      return;
    }
    handleCancelMapMode();
    setIsMergeMode(true);
    setMergeSelectedIds(selectedFieldId ? [String(selectedFieldId)] : []);
  }, [isMergeMode, handleCancelMapMode, selectedFieldId]);

  const handleConfirmMerge = useCallback(async () => {
    if (toolBusy || mergeSelectedFields.length < 2 || !onMergeFields) return;
    const confirmed = confirmAction
      ? await confirmAction({
          title: `Merge ${mergeSelectedFields.length} planting fields?`,
          message: `Combines ${mergeSelectedFields.length} selected polygons (${mergeTotalHa.toFixed(2)} ha) into one multi-part planting field under "${mergeSelectedFields[0]?.planterName || 'Unnamed field'}".`,
          confirmLabel: 'Merge fields',
        })
      : true;
    if (!confirmed) return;
    setToolBusy(true);
    try {
      const res = await onMergeFields(mergeSelectedFields);
      if (res?.ok) {
        setIsMergeMode(false);
        setMergeSelectedIds([]);
        if (res.mergedField?.id) setSelectedFieldId(res.mergedField.id);
      } else if (res?.error) {
        setDraftError(res.error);
      }
    } finally {
      setToolBusy(false);
    }
  }, [toolBusy, mergeSelectedFields, mergeTotalHa, onMergeFields, confirmAction]);

  const handleUnmergeSelected = useCallback(async () => {
    if (toolBusy || !selectedField || !onUnmergeField) return;
    const count = Array.isArray(selectedField.multiCoordinates)
      ? selectedField.multiCoordinates.length
      : 0;
    if (count < 2) return;
    const confirmed = confirmAction
      ? await confirmAction({
          title: 'Unmerge planting field?',
          message: `Splits "${selectedField.planterName || 'this field'}" into ${count} separate planting fields.`,
          confirmLabel: 'Unmerge',
        })
      : true;
    if (!confirmed) return;
    setToolBusy(true);
    try {
      await onUnmergeField(selectedField);
    } finally {
      setToolBusy(false);
    }
  }, [toolBusy, selectedField, onUnmergeField, confirmAction]);

  const handleStartReshape = useCallback(() => {
    if (isReshaping) {
      handleCancelMapMode();
      return;
    }
    if (!selectedField) return;
    const rings = getFieldRings(selectedField);
    if (rings.length !== 1) return;
    handleCancelMapMode();
    setReshapeTargetId(selectedField.id);
    setReshapeHistory([]);
    setDraftCoords(rings[0].map(([lat, lng]) => [Number(lat), Number(lng)]));
    setMapMode('reshape');
  }, [isReshaping, selectedField, handleCancelMapMode]);

  const handleSaveReshape = useCallback(async () => {
    const pts = draftCoordsRef.current;
    if (toolBusy || !reshapeTargetField || pts.length < 3 || !onUpdateField) return;
    const areaHa = computePlantingFieldAreaHa(pts);
    // Validate self-intersection in GeoJSON [lng, lat] closed ring format.
    const ring = pts.map(([lat, lng]) => [lng, lat]);
    let validShape = areaHa > 0;
    if (validShape) {
      try {
        const poly = polygon([[...ring, ring[0]]]);
        validShape = booleanValid(poly) && kinks(poly).features.length === 0;
      } catch {
        validShape = false;
      }
    }
    if (!validShape) {
      setDraftError('Reshaped boundary has crossing edges or zero area. Drag corners or Undo.');
      return;
    }
    setToolBusy(true);
    try {
      const res = await onUpdateField(reshapeTargetField.id, {
        coordinates: pts,
        multiCoordinates: null,
        areaHa,
      });
      if (res?.ok) {
        handleCancelMapMode();
      } else if (res?.error) {
        setDraftError(res.error);
      }
    } finally {
      setToolBusy(false);
    }
  }, [toolBusy, reshapeTargetField, onUpdateField, handleCancelMapMode]);

  const handleStartCutHole = useCallback(() => {
    if (isCuttingHole) {
      handleCancelMapMode();
      return;
    }
    if (!selectedField) return;
    handleCancelMapMode();
    setCutTargetId(selectedField.id);
    setDraftCoords([]);
    setMapMode('cut');
  }, [isCuttingHole, selectedField, handleCancelMapMode]);

  const handleSaveCutHole = useCallback(async () => {
    if (toolBusy || !cutTargetField || !onApplyFieldCut) return;
    const result = computeCutGeometry(cutTargetField, draftCoordsRef.current, cutTargetField.holes || []);
    if (!result?.ok) {
      setDraftError(result?.error || 'Draw a valid cut area inside the selected planting field.');
      return;
    }
    setToolBusy(true);
    try {
      const res = await onApplyFieldCut(cutTargetField, result);
      if (res?.ok) {
        handleCancelMapMode();
      } else if (res?.error) {
        setDraftError(res.error);
      }
    } finally {
      setToolBusy(false);
    }
  }, [toolBusy, cutTargetField, onApplyFieldCut, handleCancelMapMode]);

  const handleResetCut = useCallback(async () => {
    if (toolBusy || !selectedField || !hasFieldCuts(selectedField) || !onResetFieldCut) return;
    const confirmed = confirmAction
      ? await confirmAction({
          title: 'Reset holes and cuts?',
          message: `Restores the original un-cut boundary for "${selectedField.planterName || 'this field'}".`,
          confirmLabel: 'Reset cut',
        })
      : true;
    if (!confirmed) return;
    setToolBusy(true);
    try {
      await onResetFieldCut(selectedField);
    } finally {
      setToolBusy(false);
    }
  }, [toolBusy, selectedField, onResetFieldCut, confirmAction]);

  const handleStartSplit = useCallback(() => {
    if (toolBusy || !selectedField) return;
    const rings = getFieldRings(selectedField);
    if (rings.length !== 1) return;
    handleCancelMapMode();
    const fieldHoles = holesMap[String(selectedField.id)] || [];
    setSplitState({ field: selectedField, rings: [rings[0], ...fieldHoles] });
  }, [toolBusy, selectedField, holesMap, handleCancelMapMode]);

  const handleDeleteSelectedField = useCallback(async () => {
    if (toolBusy || !selectedField || !onDeleteField) return;
    const label = selectedField.planterName || selectedField.variety || 'this planting field';
    const confirmed = confirmAction
      ? await confirmAction({
          title: `Delete "${label}"?`,
          message: 'This permanently deletes the planting field polygon and record. This cannot be undone.',
          confirmLabel: 'Delete field',
          variant: 'danger',
        })
      : true;
    if (!confirmed) return;
    setToolBusy(true);
    try {
      const res = await onDeleteField(selectedField);
      if (res?.ok) {
        setSelectedFieldId(null);
      }
    } finally {
      setToolBusy(false);
    }
  }, [toolBusy, selectedField, onDeleteField, confirmAction]);

  const handleImportKmlFile = useCallback(
    async (file) => {
      if (!file) return;
      setToolBusy(true);
      try {
        const parsed = await parsePlantingImportFile(file);
        setImportedKmlFeatures((prev) => [...prev, ...parsed]);
        setActiveKmlId(parsed[0]?.id || null);
        if (isDesktop) setIsSidePanelOpen(true);
        else setSheetSnap('half');
        const bounds = collectProjectBounds(parsed);
        if (bounds) fitBoundsWithSidebar(bounds, { animate: true, maxZoom: 17 });
        showToast?.(
          'success',
          'KML / GeoJSON Imported',
          `Loaded ${parsed.length} plot${parsed.length === 1 ? '' : 's'}. Use + in the sidebar to register into this project.`
        );
      } catch (err) {
        showToast?.('error', 'Import Failed', err?.message || 'Could not parse map file.');
      } finally {
        setToolBusy(false);
      }
    },
    [isDesktop, collectProjectBounds, fitBoundsWithSidebar, showToast]
  );

  const handleExportKml = useCallback(() => {
    try {
      const count = exportPlantingFieldsToKml({
        fields,
        importedFeatures: importedKmlFeatures,
        projectName: project?.name || 'planting-project',
      });
      showToast?.('success', 'KML Exported', `Downloaded ${count} planting feature${count === 1 ? '' : 's'}.`);
    } catch (err) {
      showToast?.('error', 'Export Failed', err?.message || 'Could not export KML.');
    }
  }, [fields, importedKmlFeatures, project?.name, showToast]);

  const handleRegisterSingleKml = useCallback(
    async (feat) => {
      if (toolBusy || !feat || !onImportFields) return;
      const todayIso = new Date().toISOString().slice(0, 10);
      setToolBusy(true);
      try {
        const res = await onImportFields([
          {
            planterName: feat.name,
            hacienda: feat.folder && feat.folder !== 'Imported KML' ? feat.folder : '',
            barangay: feat.barangay || '',
            city: feat.city || '',
            variety: feat.variety || '',
            plantingDate: feat.plantingDate || todayIso,
            notes: feat.notes || `Imported from ${feat.folder || 'KML'}`,
            coordinates: feat.coordinates,
            multiCoordinates: feat.multiCoordinates || null,
            areaHa: feat.areaHa,
          },
        ]);
        if (res?.ok) {
          setImportedKmlFeatures((prev) => prev.filter((item) => item.id !== feat.id));
          if (res.fields?.[0]?.id) setSelectedFieldId(res.fields[0].id);
        }
      } finally {
        setToolBusy(false);
      }
    },
    [toolBusy, onImportFields]
  );

  const handleRegisterKmlFolder = useCallback(
    async (folderName, feats) => {
      if (toolBusy || !Array.isArray(feats) || feats.length === 0 || !onImportFields) return;
      const confirmed = confirmAction
        ? await confirmAction({
            title: `Register ${feats.length} imported plot${feats.length === 1 ? '' : 's'}?`,
            message: `Saves all plots in "${folderName}" as planting fields in "${project?.name || 'this project'}" (planting date defaults to today if missing).`,
            confirmLabel: `Register ${feats.length}`,
          })
        : true;
      if (!confirmed) return;
      const todayIso = new Date().toISOString().slice(0, 10);
      setToolBusy(true);
      try {
        const payload = feats.map((feat) => ({
          planterName: feat.name,
          hacienda: folderName && folderName !== 'Imported KML' ? folderName : '',
          barangay: feat.barangay || '',
          city: feat.city || '',
          variety: feat.variety || '',
          plantingDate: feat.plantingDate || todayIso,
          notes: feat.notes || `Imported from ${folderName}`,
          coordinates: feat.coordinates,
          multiCoordinates: feat.multiCoordinates || null,
          areaHa: feat.areaHa,
        }));
        const res = await onImportFields(payload);
        if (res?.ok) {
          const removeIds = new Set(feats.map((f) => f.id));
          setImportedKmlFeatures((prev) => prev.filter((item) => !removeIds.has(item.id)));
        }
      } finally {
        setToolBusy(false);
      }
    },
    [toolBusy, onImportFields, confirmAction, project?.name]
  );

  const handleToggleHideKml = useCallback((feat) => {
    const id = String(feat.id);
    setHiddenKmlIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleToggleHideKmlFolder = useCallback((feats, shouldHide) => {
    const ids = feats.map((f) => String(f.id));
    setHiddenKmlIds((prev) => {
      const next = new Set(prev.map(String));
      if (shouldHide) ids.forEach((id) => next.add(id));
      else ids.forEach((id) => next.delete(id));
      return Array.from(next);
    });
  }, []);

  const handleSelectKmlFeature = useCallback(
    (feat) => {
      setActiveKmlId(feat.id);
      const bounds = collectProjectBounds([feat]);
      if (bounds) fitBoundsWithSidebar(bounds, { animate: true, maxZoom: 17 });
      if (!isDesktop) setSheetSnap('peek');
    },
    [collectProjectBounds, fitBoundsWithSidebar, isDesktop]
  );

  // Render live Draw / Cut Hole / Reshape preview layer
  useEffect(() => {
    const map = mapInstanceRef.current;
    const drawGroup = drawGroupRef.current;
    if (!map || !drawGroup) return;

    drawGroup.clearLayers();
    const container = map.getContainer();
    if (container) {
      container.style.cursor =
        mapMode === 'draw' || mapMode === 'cut' ? 'crosshair' : '';
    }

    if (mapMode === 'view' || mapMode === 'cut' || draftCoords.length === 0) return;

    if (mapMode === 'reshape') {
      if (draftCoords.length >= 3) {
        L.polygon(draftCoords, {
          color: '#f59e0b',
          fillColor: '#fbbf24',
          weight: 2.5,
          dashArray: '6 4',
          fillOpacity: 0.34,
          interactive: false,
        }).addTo(drawGroup);
      }

      // Draggable corner vertices (right-click removes corner when >3 points)
      draftCoords.forEach((pt, idx) => {
        const icon = L.divIcon({
          className: '',
          iconSize: [14, 14],
          iconAnchor: [7, 7],
          html: '<div title="Drag corner • Right-click to delete" style="width:14px;height:14px;border-radius:9999px;background:#ffffff;border:2.5px solid #d97706;box-shadow:0 1px 4px rgba(0,0,0,0.45);cursor:grab;"></div>',
        });
        const marker = L.marker(pt, { icon, draggable: true }).addTo(drawGroup);
        if (marker.dragging?._draggable) {
          patchDraggableForRotation(marker.dragging._draggable, bearingRef);
        }
        marker.on('dragend', () => {
          const pos = marker.getLatLng().wrap();
          const nextPt = [Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6))];
          setDraftCoords((prev) => {
            setReshapeHistory((h) => [...h.slice(-24), prev]);
            return prev.map((c, i) => (i === idx ? nextPt : c));
          });
        });
        marker.on('contextmenu', (e) => {
          L.DomEvent.stopPropagation(e);
          L.DomEvent.preventDefault(e);
          setDraftCoords((prev) => {
            if (prev.length <= 3) return prev;
            setReshapeHistory((h) => [...h.slice(-24), prev]);
            return prev.filter((_, i) => i !== idx);
          });
        });
      });

      // Midpoint insertion handles
      if (draftCoords.length >= 3) {
        draftCoords.forEach((pt, idx) => {
          const next = draftCoords[(idx + 1) % draftCoords.length];
          const mid = [
            Number(((pt[0] + next[0]) / 2).toFixed(6)),
            Number(((pt[1] + next[1]) / 2).toFixed(6)),
          ];
          const midIcon = L.divIcon({
            className: '',
            iconSize: [10, 10],
            iconAnchor: [5, 5],
            html: '<div title="Click to insert a new corner" style="width:10px;height:10px;border-radius:9999px;background:#fef3c7;border:1.5px solid #d97706;opacity:0.9;cursor:pointer;"></div>',
          });
          const midMarker = L.marker(mid, { icon: midIcon }).addTo(drawGroup);
          midMarker.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            setDraftCoords((prev) => {
              setReshapeHistory((h) => [...h.slice(-24), prev]);
              return [...prev.slice(0, idx + 1), mid, ...prev.slice(idx + 1)];
            });
          });
        });
      }
      return;
    }

    const strokeColor = '#0d9488';
    const fillColor = '#14b8a6';
    const firstFill = '#0f766e';

    if (draftCoords.length >= 3) {
      L.polygon(draftCoords, {
        color: strokeColor,
        fillColor,
        weight: 2.5,
        dashArray: '6 4',
        fillOpacity: 0.3,
        interactive: false,
      }).addTo(drawGroup);
    } else if (draftCoords.length === 2) {
      L.polyline(draftCoords, {
        color: strokeColor,
        weight: 2.5,
        dashArray: '6 4',
        interactive: false,
      }).addTo(drawGroup);
    }

    draftCoords.forEach((pt, idx) => {
      const isFirst = idx === 0;
      const marker = L.circleMarker(pt, {
        radius: isFirst && draftCoords.length >= 3 ? 7 : 5,
        color: '#f8fafc',
        fillColor: isFirst ? firstFill : fillColor,
        weight: 2,
        fillOpacity: 1,
      }).addTo(drawGroup);

      if (isFirst && draftCoords.length >= 3) {
        marker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          handleFinishDraw();
        });
      }
    });
  }, [mapMode, draftCoords, handleFinishDraw]);

  // Cut Hole target outline (dashed yellow over white)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !isCuttingHole || !cutTargetField) return undefined;

    const outerRings = getFieldRings(cutTargetField);
    if (outerRings.length === 0) return undefined;

    const group = L.layerGroup().addTo(map);
    for (const ring of outerRings) {
      L.polygon(ring, {
        color: '#ffffff',
        weight: 6,
        fill: false,
        opacity: 0.9,
        interactive: false,
      }).addTo(group);
      L.polygon(ring, {
        color: '#facc15',
        weight: 3,
        dashArray: '8, 6',
        fill: false,
        interactive: false,
      }).addTo(group);
    }

    return () => {
      if (mapInstanceRef.current === map) {
        try {
          map.removeLayer(group);
        } catch {}
      }
    };
  }, [isCuttingHole, cutTargetField]);

  // Cut Hole cut-zone polygon, live remaining preview, draggable/midpoint handles, and snap indicator
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !isCuttingHole || !cutTargetField) return undefined;

    const outerRings = getFieldRings(cutTargetField);
    if (outerRings.length === 0) return undefined;

    const group = L.layerGroup().addTo(map);

    if (liveCutPreview?.ok) {
      const remainingOuterRings =
        liveCutPreview.previewOuterRings?.length > 0
          ? liveCutPreview.previewOuterRings
          : liveCutPreview.multiCoordinates ||
            (liveCutPreview.coordinates ? [liveCutPreview.coordinates] : []);
      if (remainingOuterRings.length > 0) {
        L.polygon(
          ringsToLatLngsWithHoles(remainingOuterRings, liveCutPreview.holes || []),
          {
            color: '#10b981',
            weight: 3.5,
            fillColor: '#10b981',
            fillOpacity: 0.18,
            interactive: false,
          }
        ).addTo(group);
      }
    }

    let shapeLayer = null;
    if (draftCoords.length >= 3) {
      shapeLayer = L.polygon(draftCoords, {
        color: '#f43f5e',
        weight: 2.5,
        dashArray: '6, 4',
        fillColor: '#f43f5e',
        fillOpacity: 0.3,
        interactive: false,
      }).addTo(group);
    } else if (draftCoords.length === 2) {
      shapeLayer = L.polyline(draftCoords, {
        color: '#f43f5e',
        weight: 2.5,
        dashArray: '6, 4',
        interactive: false,
      }).addTo(group);
    }

    const rubber = L.polyline([], {
      color: '#f43f5e',
      weight: 2,
      dashArray: '3, 6',
      interactive: false,
    }).addTo(group);

    const snapIndicator = L.circleMarker([0, 0], {
      radius: 7,
      color: '#10b981',
      weight: 3,
      fillColor: '#ffffff',
      fillOpacity: 0,
      opacity: 0,
      interactive: false,
    }).addTo(group);

    const resolveSnap = (rawPos) => {
      if (!snapEnabledRef.current) {
        return {
          point: [Number(rawPos.lat.toFixed(6)), Number(rawPos.lng.toFixed(6))],
          snapped: false,
        };
      }
      const res = snapPointToLotBoundary(rawPos, outerRings, map);
      if (res?.snapped && Array.isArray(res.point)) {
        return {
          point: [Number(res.point[0].toFixed(6)), Number(res.point[1].toFixed(6))],
          snapped: true,
        };
      }
      return {
        point: [Number(rawPos.lat.toFixed(6)), Number(rawPos.lng.toFixed(6))],
        snapped: false,
      };
    };

    const syncSnapRing = (snapRes) => {
      if (snapRes.snapped) {
        snapIndicator.setLatLng(snapRes.point);
        snapIndicator.setStyle({ opacity: 1, fillOpacity: 0.95 });
      } else {
        snapIndicator.setStyle({ opacity: 0, fillOpacity: 0 });
      }
    };

    const livePts = draftCoords.map((pt) => [pt[0], pt[1]]);

    livePts.forEach((pt, idx) => {
      const isFirst = idx === 0 && livePts.length >= 3;
      const sizePx = isFirst ? 16 : 13;
      const halfPx = isFirst ? 8 : 6.5;
      const bgCol = isFirst ? '#10b981' : '#ffffff';
      const borderCol = isFirst ? '#ffffff' : '#e11d48';
      const tipText = isFirst
        ? 'Click first corner to finish & apply • Drag to adjust • Right-click to delete'
        : 'Drag corner to adjust • Right-click to delete';

      const vertexIcon = L.divIcon({
        className: 'cane-hole-vertex-handle',
        html:
          '<div title="' +
          tipText +
          '" style="width:' +
          sizePx +
          'px;height:' +
          sizePx +
          'px;border-radius:9999px;background:' +
          bgCol +
          ';border:3px solid ' +
          borderCol +
          ';box-shadow:0 1px 5px rgba(0,0,0,0.65);cursor:pointer;"></div>',
        iconSize: [sizePx, sizePx],
        iconAnchor: [halfPx, halfPx],
      });

      const marker = L.marker(pt, { icon: vertexIcon, draggable: true }).addTo(group);
      if (marker.dragging?._draggable) {
        patchDraggableForRotation(marker.dragging._draggable, bearingRef);
      }

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        if (isFirst) void handleSaveCutHole();
      });

      marker.on('drag', (e) => {
        const snapRes = resolveSnap(e.target.getLatLng().wrap());
        syncSnapRing(snapRes);
        livePts[idx] = snapRes.point;
        if (shapeLayer) shapeLayer.setLatLngs(livePts);
      });

      marker.on('dragend', (e) => {
        const snapRes = resolveSnap(e.target.getLatLng().wrap());
        snapIndicator.setStyle({ opacity: 0, fillOpacity: 0 });
        livePts[idx] = snapRes.point;
        setDraftCoords(livePts.map((c) => [c[0], c[1]]));
      });

      marker.on('contextmenu', (e) => {
        L.DomEvent.stopPropagation(e);
        L.DomEvent.preventDefault(e);
        setDraftCoords((prev) => prev.filter((_, i) => i !== idx));
      });

      if (livePts.length >= 2 && (idx < livePts.length - 1 || livePts.length >= 3)) {
        const nextPt = livePts[(idx + 1) % livePts.length];
        const midPt = [
          Number(((pt[0] + nextPt[0]) / 2).toFixed(6)),
          Number(((pt[1] + nextPt[1]) / 2).toFixed(6)),
        ];

        const midIcon = L.divIcon({
          className: 'cane-hole-midpoint-handle',
          html:
            '<div title="Drag or click to insert a new corner" style="' +
            'width:10px;height:10px;border-radius:9999px;background:rgba(244,63,94,0.92);' +
            'border:2px solid #ffffff;box-shadow:0 1px 3px rgba(0,0,0,0.5);cursor:pointer;"></div>',
          iconSize: [10, 10],
          iconAnchor: [5, 5],
        });

        const midMarker = L.marker(midPt, { icon: midIcon, draggable: true }).addTo(group);
        if (midMarker.dragging?._draggable) {
          patchDraggableForRotation(midMarker.dragging._draggable, bearingRef);
        }

        midMarker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          setDraftCoords((prev) => {
            const copy = [...prev];
            copy.splice(idx + 1, 0, midPt);
            return copy;
          });
        });

        midMarker.on('drag', (e) => {
          const snapRes = resolveSnap(e.target.getLatLng().wrap());
          syncSnapRing(snapRes);
        });

        midMarker.on('dragend', (e) => {
          const snapRes = resolveSnap(e.target.getLatLng().wrap());
          snapIndicator.setStyle({ opacity: 0, fillOpacity: 0 });
          setDraftCoords((prev) => {
            const copy = [...prev];
            copy.splice(idx + 1, 0, snapRes.point);
            return copy;
          });
        });
      }
    });

    const hideIndicator = () => {
      snapIndicator.setStyle({ opacity: 0, fillOpacity: 0 });
      rubber.setLatLngs([]);
    };

    const last = livePts[livePts.length - 1];
    const first = livePts[0];

    const onMove = (ev) => {
      const snapRes = resolveSnap(ev.latlng.wrap());
      syncSnapRing(snapRes);
      if (!last) return;
      const nextLine = [last, snapRes.point];
      if (livePts.length >= 2) nextLine.push(first);
      rubber.setLatLngs(nextLine);
    };

    map.on('mousemove', onMove);
    map.on('mouseout', hideIndicator);

    return () => {
      map.off('mousemove', onMove);
      map.off('mouseout', hideIndicator);
      if (mapInstanceRef.current === map) {
        try {
          map.removeLayer(group);
        } catch {}
      }
    };
  }, [isCuttingHole, cutTargetField, draftCoords, liveCutPreview, snapEnabled, handleSaveCutHole]);

  // Render imported KML / GeoJSON preview layer
  useEffect(() => {
    const group = kmlGroupRef.current;
    if (!group) return;
    group.clearLayers();
    for (const feat of importedKmlFeatures) {
      if (hiddenKmlSet.has(String(feat.id))) continue;
      const rings = getFieldRings(feat);
      if (rings.length === 0) continue;
      const isActive = String(activeKmlId) === String(feat.id);
      const poly = L.polygon(ringsToLatLngs(rings), {
        color: isActive ? '#38bdf8' : '#0284c7',
        fillColor: '#0ea5e9',
        weight: isActive ? 3 : 2,
        dashArray: '5 4',
        fillOpacity: isActive ? 0.36 : 0.2,
      }).addTo(group);
      poly.on('click', () => setActiveKmlId(feat.id));
    }
  }, [importedKmlFeatures, activeKmlId, hiddenKmlSet]);

  // Search pin rendering (reuses exact red teardrop pin CSS from index.css)
  const clearSearchPin = useCallback(() => {
    setSearchedPin(null);
    setIsSearchPopupOpen(false);
    setCopiedSearchPin(false);
    setCoordError('');
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const pinGroup = searchPinGroupRef.current;
    if (!map || !pinGroup) return undefined;

    pinGroup.clearLayers();
    searchAnchorRef.current = null;
    if (!searchedPin) {
      setIsSearchPopupOpen(false);
      return undefined;
    }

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
    const marker = L.marker([searchedPin.lat, searchedPin.lng], {
      icon: L.divIcon({
        className: 'cane-search-pin' + (isMapToolActive ? ' cane-search-pin-passive' : ''),
        html: pinHtml,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      }),
      interactive: !isMapToolActive,
      keyboard: !isMapToolActive,
      zIndexOffset: isMapToolActive ? -200 : -100,
      alt: searchedPin.label || searchedPin.coordDisplay,
    }).addTo(pinGroup);

    if (!isMapToolActive) {
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        setIsSearchPopupOpen((open) => !open);
      });
    }

    searchAnchorRef.current = marker;
    const closeCard = () => setIsSearchPopupOpen(false);
    map.on('preclick', closeCard);
    syncSearchPopupPosition();

    return () => {
      map.off('preclick', closeCard);
      if (mapInstanceRef.current === map) {
        try {
          pinGroup.removeLayer(marker);
        } catch {}
      }
      searchAnchorRef.current = null;
    };
  }, [searchedPin, isMapToolActive, syncSearchPopupPosition]);

  React.useLayoutEffect(syncSearchPopupPosition, [
    searchedPin,
    isSearchPopupOpen,
    isSidePanelOpen,
    isMapToolActive,
    syncSearchPopupPosition,
  ]);

  useEffect(() => {
    const onEscape = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
      if (isMapToolActive) {
        event.preventDefault();
        handleCancelMapMode();
      } else if (searchedPin) {
        event.preventDefault();
        clearSearchPin();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [isMapToolActive, searchedPin, handleCancelMapMode, clearSearchPin]);

  // Focus a field with viewport offset for the open sidebar / info card, and optional pulse
  const flyToFieldWithoutZoomingOut = useCallback(
    (field, { pulse = false } = {}) => {
      const map = mapInstanceRef.current;
      if (!map || !field) return;

      if (hiddenFieldSet.has(String(field.id))) {
        setHiddenFieldIds((prev) => prev.filter((id) => String(id) !== String(field.id)));
      }
      setSelectedFieldId(field.id);

      const cached = fieldLayersRef.current.get(field.id);
      const bounds = cached?.bounds || getRingsBounds(getFieldRings(field));
      const currentZoom = map.getZoom();
      const viewportW = map.getSize()?.x || 0;
      const leftInset = isSidePanelOpen && isDesktop ? shownPanelWidth : 0;
      const rightInset = !isPhone && viewportW > 640 ? 316 : 0;
      const desiredZoom = Math.min(18, Math.max(currentZoom, pulse ? 17 : 16));
      let targetZoom = desiredZoom;
      if (bounds && bounds.isValid()) {
        const padX = leftInset + rightInset + 64;
        const padY = isPhone ? 220 : 120;
        const boundsZoom = map.getBoundsZoom(bounds, false, L.point(padX, padY));
        if (Number.isFinite(boundsZoom)) {
          targetZoom = Math.max(12, Math.min(desiredZoom, boundsZoom));
        }
      }

      let center = null;
      if (bounds && bounds.isValid()) {
        center = bounds.getCenter();
      } else if (Number.isFinite(field.latitude) && Number.isFinite(field.longitude)) {
        center = L.latLng(field.latitude, field.longitude);
      }

      if (center) {
        const screenDx = isPhone ? 0 : Math.round((rightInset - leftInset) / 2);
        const screenDy = isPhone ? 85 : -20;
        const rad = (-(bearingRef.current || 0) * Math.PI) / 180;
        const offsetX = screenDx * Math.cos(rad) - screenDy * Math.sin(rad);
        const offsetY = screenDx * Math.sin(rad) + screenDy * Math.cos(rad);
        const targetPt = map.project(center, targetZoom);
        const offsetLatLng = map.unproject(
          L.point(targetPt.x + offsetX, targetPt.y + offsetY),
          targetZoom
        );
        map.flyTo(offsetLatLng, targetZoom, { animate: true, duration: 0.45 });
      }

      if (pulse) {
        pulseFieldIds([field.id]);
      }
    },
    [hiddenFieldSet, isSidePanelOpen, isDesktop, shownPanelWidth, isPhone, pulseFieldIds]
  );
  flyToFieldRef.current = flyToFieldWithoutZoomingOut;

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    setCoordError('');
    const q = coordQuery.trim();
    if (!q) return;
    const map = mapInstanceRef.current;

    const parsed = parseCoordinateInput(q);
    if (parsed) {
      // pointInRing and Leaflet flyTo expect [lat, lng] (GeoJSON uses [lng, lat]).
      const pt = [parsed.lat, parsed.lng];
      const containingField =
        fields.find((f) => {
          const rings = getFieldRings(f);
          if (!rings.some((ring) => pointInRing(pt, ring))) return false;
          const fieldHoles = holesMap[String(f.id)] || [];
          return !fieldHoles.some((hole) => pointInRing(pt, hole));
        }) || null;

      setSelectedFieldId(null);
      setCopiedSearchPin(false);
      setIsSearchPopupOpen(Boolean(containingField));
      setSearchedPin({
        lat: parsed.lat,
        lng: parsed.lng,
        coordDisplay: q,
        label: null,
        isCoordSearch: true,
        containingField,
      });
      map?.flyTo(pt, 18, {
        animate: true,
        duration: 0.6,
      });
      return;
    }

    const matches = findMatchingPlantingFields(fields, q);
    if (matches.length > 0) {
      const normQ = q.toLowerCase();
      let nextIdx = 0;
      if (searchCycleRef.current.query === normQ) {
        nextIdx = (searchCycleRef.current.index + 1) % matches.length;
      }
      searchCycleRef.current = { query: normQ, index: nextIdx };
      const matched = matches[nextIdx];
      const rings = getFieldRings(matched);
      const bounds = getRingsBounds(rings);
      const center = bounds?.isValid() ? bounds.getCenter() : null;
      const lat = Number.isFinite(matched.latitude) ? matched.latitude : center?.lat;
      const lng = Number.isFinite(matched.longitude) ? matched.longitude : center?.lng;

      setIsSearchPopupOpen(false);
      setCopiedSearchPin(false);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        setSearchedPin({
          lat,
          lng,
          coordDisplay: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          label:
            (matched.planterName || matched.variety || 'Planting field') +
            (matches.length > 1 ? ` (${nextIdx + 1}/${matches.length})` : ''),
          isCoordSearch: false,
          containingField: matched,
        });
      }
      flyToFieldWithoutZoomingOut(matched, { pulse: true });
      return;
    }

    setCoordError('No matching coordinate or planting field found.');
  };

  // External locate request (e.g., from Planting Table row action) — consume once per nonce
  useEffect(() => {
    const nonce = locateFieldRequest?.nonce;
    const targetId = locateFieldRequest?.fieldId;
    if (!nonce || !targetId || handledLocateNonceRef.current === nonce) return;
    if (!mapInstanceRef.current || !fields.length) return;
    const match = fields.find((f) => String(f.id) === String(targetId));
    if (!match) return;
    handledLocateNonceRef.current = nonce;
    flyToFieldWithoutZoomingOut(match);
    onConsumeLocateField?.(nonce);
  }, [locateFieldRequest, fields, flyToFieldWithoutZoomingOut, onConsumeLocateField]);

  const handleCopyPin = async () => {
    const text = searchedPin?.coordDisplay || '';
    if (!text) return;
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedSearchPin(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedSearchPin(false), 1600);
    } catch {
      // Ignore clipboard failures.
    }
  };

  const handleClearSearch = useCallback(() => {
    setCoordQuery('');
    clearSearchPin();
  }, [clearSearchPin]);

  // ---- Rotation helpers (Compass drag, ±15° steps, right-click + drag) ----
  const syncCanvasSize = useCallback(() => {
    const vp = mapViewportRef.current;
    if (!vp) return;
    const isRotated = rotationExpandedRef.current || Math.abs(bearingRef.current || 0) > 0.01;
    if (!isRotated) {
      setCanvasBox((prev) => (prev === null ? prev : null));
      return;
    }
    const w = vp.clientWidth;
    const h = vp.clientHeight;
    if (w <= 0 || h <= 0) return;
    const diag = Math.ceil(Math.hypot(w, h)) + 40;
    const next = {
      width: diag,
      height: diag,
      left: Math.round((w - diag) / 2),
      top: Math.round((h - diag) / 2),
    };
    setCanvasBox((prev) =>
      prev &&
      prev.width === next.width &&
      prev.height === next.height &&
      prev.left === next.left &&
      prev.top === next.top
        ? prev
        : next
    );
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const id = requestAnimationFrame(() => map.invalidateSize({ animate: false }));
    return () => cancelAnimationFrame(id);
  }, [canvasBox]);

  const applyBearingDom = useCallback(
    (nextBearing, { expandForGesture = true } = {}) => {
      const norm = ((nextBearing % 360) + 360) % 360;
      if (expandForGesture && norm !== 0 && !rotationExpandedRef.current) {
        rotationExpandedRef.current = true;
        syncCanvasSize();
      }
      bearingRef.current = norm;
      if (mapContainerRef.current) {
        mapContainerRef.current.style.transform = norm ? `rotate(${norm}deg)` : 'none';
        mapContainerRef.current.style.setProperty('--map-bearing', `${norm}deg`);
      }
      if (compassNeedleRef.current) {
        compassNeedleRef.current.style.transform = `rotate(${norm}deg)`;
      }
      const heading = Math.round(norm) % 360;
      const badge = headingBadgeRef.current;
      const val = headingValueRef.current;
      const display = heading === 0 ? 'none' : 'flex';
      if (badge && badge.style.display !== display) badge.style.display = display;
      if (val && val.textContent !== `${heading}°`) val.textContent = `${heading}°`;
      syncSearchPopupPosition();
    },
    [syncCanvasSize, syncSearchPopupPosition]
  );

  const finishRotation = useCallback(
    (nextBearing = bearingRef.current) => {
      const heading = snapBearingToNorth(nextBearing);
      if (heading !== bearingRef.current) {
        applyBearingDom(heading, { expandForGesture: false });
      }
      rotationExpandedRef.current = false;
      setIsRotatingMap(false);
      syncCanvasSize();
    },
    [applyBearingDom, syncCanvasSize]
  );

  const animateBearingTo = useCallback(
    (targetDeg) => {
      if (rotAnimFrameRef.current) {
        cancelAnimationFrame(rotAnimFrameRef.current);
        rotAnimFrameRef.current = 0;
      }
      const startDeg = bearingRef.current || 0;
      const normTarget = ((targetDeg % 360) + 360) % 360;
      let delta = normTarget - startDeg;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      if (Math.abs(delta) < 0.2) {
        finishRotation(normTarget);
        return;
      }
      setIsRotatingMap(true);
      const startTime = performance.now();
      const duration = 200;
      const step = (now) => {
        const t = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        applyBearingDom(startDeg + delta * eased, { expandForGesture: true });
        if (t < 1) {
          rotAnimFrameRef.current = requestAnimationFrame(step);
        } else {
          rotAnimFrameRef.current = 0;
          finishRotation(normTarget);
        }
      };
      rotAnimFrameRef.current = requestAnimationFrame(step);
    },
    [applyBearingDom, finishRotation]
  );

  useEffect(
    () => () => {
      if (rotAnimFrameRef.current) cancelAnimationFrame(rotAnimFrameRef.current);
    },
    []
  );

  const rotateByStep = useCallback(
    (deltaDeg) => {
      const next = (((bearingRef.current || 0) + deltaDeg) % 360 + 360) % 360;
      animateBearingTo(next);
    },
    [animateBearingTo]
  );

  const startCompassDrag = useCallback(
    (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const btn = event.currentTarget;
      const rect = btn.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const startAngle = Math.atan2(event.clientY - cy, event.clientX - cx);
      const startBearing = bearingRef.current || 0;
      let moved = false;

      const onMove = (e) => {
        const dx = e.clientX - event.clientX;
        const dy = e.clientY - event.clientY;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        if (!moved) {
          moved = true;
          setIsRotatingMap(true);
        }
        const angle = Math.atan2(e.clientY - cy, e.clientX - cx);
        const degDelta = ((angle - startAngle) * 180) / Math.PI;
        applyBearingDom(startBearing + degDelta, { expandForGesture: true });
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (!moved) {
          animateBearingTo(0);
        } else {
          finishRotation();
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [animateBearingTo, applyBearingDom, finishRotation]
  );

  const handleViewportMouseDown = useCallback(
    (event) => {
      if (event.button !== 2 || mapModeRef.current !== 'view') return;
      const vp = mapViewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const startAngle = Math.atan2(event.clientY - cy, event.clientX - cx);
      const startBearing = bearingRef.current || 0;
      let moved = false;

      const onMove = (e) => {
        if (!moved && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 4) return;
        if (!moved) {
          moved = true;
          suppressContextMenuRef.current = true;
          setIsRotatingMap(true);
        }
        const angle = Math.atan2(e.clientY - cy, e.clientX - cx);
        const degDelta = ((angle - startAngle) * 180) / Math.PI;
        applyBearingDom(startBearing + degDelta, { expandForGesture: true });
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (moved) {
          finishRotation();
          setTimeout(() => {
            suppressContextMenuRef.current = false;
          }, 50);
        }
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [applyBearingDom, finishRotation]
  );

  // ---- Desktop sidebar resize & mobile/tablet bottom sheet drag ----
  const startResizingPanel = useCallback(
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      const startX = 'touches' in event ? event.touches[0].clientX : event.clientX;
      const startW = shownPanelWidth || panelWidth;
      setIsResizing(true);

      const onMove = (e) => {
        const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
        const maxW = Math.max(240, Math.min(520, window.innerWidth - 360));
        setPanelWidth(Math.max(240, Math.min(maxW, Math.round(startW + (clientX - startX)))));
      };

      const onEnd = () => {
        setIsResizing(false);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onEnd);
        window.removeEventListener('touchmove', onMove);
        window.removeEventListener('touchend', onEnd);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onEnd);
      window.addEventListener('touchmove', onMove, { passive: true });
      window.addEventListener('touchend', onEnd);
    },
    [panelWidth, shownPanelWidth]
  );

  const sheetSnapPoints = useMemo(() => {
    const peek = 64;
    const full =
      workH > 0
        ? Math.max(peek, Math.min(workH - 56, Math.round(workH * (isPhone ? 0.85 : 0.86))))
        : 320;
    const half = Math.min(
      full,
      Math.max(peek + (isPhone ? 24 : 48), Math.round(workH * 0.48))
    );
    return [
      ['peek', peek],
      ['half', half],
      ['full', full],
    ];
  }, [workH, isPhone]);

  const snapHeight =
    (sheetSnapPoints.find(([name]) => name === sheetSnap) || sheetSnapPoints[0])[1];
  const sheetHeight = Math.min(sheetDragH ?? snapHeight, sheetSnapPoints[2][1]);
  sheetHeightRef.current = sheetHeight;
  const showSheetBody = sheetHeight > 92;

  const startSheetDrag = useCallback(
    (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      sheetDragRef.current = {
        startY: event.clientY,
        startH: sheetHeight,
        moved: false,
      };
    },
    [sheetHeight]
  );

  const moveSheetDrag = useCallback(
    (event) => {
      const drag = sheetDragRef.current;
      if (!drag) return;
      const dy = drag.startY - event.clientY;
      if (!drag.moved && Math.abs(dy) < 5) return;
      drag.moved = true;
      const minH = sheetSnapPoints[0][1];
      const maxH = sheetSnapPoints[sheetSnapPoints.length - 1][1];
      setSheetDragH(Math.max(minH, Math.min(maxH, Math.round(drag.startH + dy))));
    },
    [sheetSnapPoints]
  );

  const finishSheetDrag = useCallback(
    (event, cancelled = false) => {
      const drag = sheetDragRef.current;
      sheetDragRef.current = null;
      if (!drag) return;
      if (cancelled) {
        setSheetDragH(null);
        return;
      }
      if (!drag.moved) {
        setSheetDragH(null);
        setSheetSnap((cur) => (cur === 'peek' ? 'half' : 'peek'));
        return;
      }
      const dy = drag.startY - event.clientY;
      const targetH = drag.startH + dy;
      let best = sheetSnapPoints[0];
      let bestDist = Infinity;
      for (const pt of sheetSnapPoints) {
        const d = Math.abs(pt[1] - targetH);
        if (d < bestDist) {
          bestDist = d;
          best = pt;
        }
      }
      setSheetSnap(best[0]);
      setSheetDragH(null);
    },
    [sheetSnapPoints]
  );

  const allExpanded = useMemo(
    () =>
      groupedByHacienda.length > 0 &&
      groupedByHacienda.every((group) => {
        const key = group.key || group.name;
        if (openGroups[key] === false) return false;
        if (Array.isArray(group.subgroups) && group.subgroups.length > 0) {
          return group.subgroups.every((sub) => openGroups[sub.key || `${key}|${sub.name}`] !== false);
        }
        return true;
      }),
    [groupedByHacienda, openGroups]
  );

  const handleToggleAllGroups = useCallback(
    (expand) => {
      const next = {};
      for (const group of groupedByHacienda) {
        const key = group.key || group.name;
        next[key] = expand;
        if (Array.isArray(group.subgroups)) {
          for (const sub of group.subgroups) {
            next[sub.key || `${key}|${sub.name}`] = expand;
          }
        }
      }
      setOpenGroups(next);
    },
    [groupedByHacienda]
  );

  const handleToggleGroup = useCallback((groupKey, currentlyExpanded) => {
    setOpenGroups((prev) => ({ ...prev, [groupKey]: !currentlyExpanded }));
  }, []);

  // Auto-expand collapsed parent folders when a field is selected from the map or search
  useEffect(() => {
    if (selectedFieldId == null) return;
    const targetId = String(selectedFieldId);
    for (const group of groupedByHacienda) {
      const groupKey = group.key || group.name;
      if (Array.isArray(group.subgroups) && group.subgroups.length > 0) {
        for (const sub of group.subgroups) {
          if (sub.fields.some((f) => String(f.id) === targetId)) {
            const subKey = sub.key || `${groupKey}|${sub.name}`;
            setOpenGroups((prev) => {
              if (prev[groupKey] !== false && prev[subKey] !== false) return prev;
              return { ...prev, [groupKey]: true, [subKey]: true };
            });
            return;
          }
        }
      } else if (group.fields.some((f) => String(f.id) === targetId)) {
        setOpenGroups((prev) => {
          if (prev[groupKey] !== false) return prev;
          return { ...prev, [groupKey]: true };
        });
        return;
      }
    }
  }, [selectedFieldId, groupedByHacienda]);

  const handleSelectSidebarField = useCallback(
    (field) => {
      if (isMergeMode) {
        const id = String(field.id);
        setMergeSelectedIds((prev) =>
          prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
        return;
      }
      if (isPickingReport) {
        const id = String(field.id);
        setReportSelectedIds((prev) =>
          prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
        return;
      }
      flyToFieldWithoutZoomingOut(field);
      if (!isDesktop) setSheetSnap('peek');
    },
    [isMergeMode, isPickingReport, flyToFieldWithoutZoomingOut, isDesktop]
  );

  const overlayEvents = useMemo(
    () => ({
      onClick: (e) => e.stopPropagation(),
      onMouseDown: (e) => e.stopPropagation(),
      onDoubleClick: (e) => e.stopPropagation(),
    }),
    []
  );

  const kmlSection = importedKmlFeatures.length > 0 ? (
    <PlantingKmlTreeSection
      features={importedKmlFeatures}
      activeFeatureId={activeKmlId}
      hiddenKmlSet={hiddenKmlSet}
      isReadOnly={isReadOnly}
      isBusy={toolBusy}
      onSelectFeature={handleSelectKmlFeature}
      onClearAll={() => {
        setImportedKmlFeatures([]);
        setActiveKmlId(null);
        setHiddenKmlIds([]);
      }}
      onRegisterSingle={handleRegisterSingleKml}
      onRegisterFolder={handleRegisterKmlFolder}
      onToggleHideFeature={handleToggleHideKml}
      onToggleHideFolder={handleToggleHideKmlFolder}
    />
  ) : null;

  const panelBody = (
    <PlantingTreePanelBody
      fieldsCount={fields.length + importedKmlFeatures.length}
      filteredCount={filteredFields.length}
      groupedByHacienda={groupedByHacienda}
      openGroups={openGroups}
      onToggleGroup={handleToggleGroup}
      allExpanded={allExpanded}
      onToggleAllGroups={handleToggleAllGroups}
      sidebarSearch={sidebarSearch}
      onSidebarSearchChange={setSidebarSearch}
      selectedFieldId={selectedFieldId}
      hoveredFieldId={hoveredFieldId}
      isMergeMode={isMergeMode}
      mergeSet={mergeSet}
      isPickingReport={isPickingReport}
      reportSelectedSet={reportSelectedSet}
      hiddenFieldSet={hiddenFieldSet}
      hiddenCount={hiddenFieldIds.length}
      onShowAllHidden={handleShowAllHidden}
      onToggleHideField={handleToggleHideField}
      onToggleHideFolder={handleToggleHideFolder}
      onSelectField={handleSelectSidebarField}
      onFocusFolder={handleFocusFolder}
      onHoverField={handleTreeHoverField}
      onHoverFolder={handleTreeHoverFolder}
      darkMode={darkMode}
      legendMode={legendMode}
      isLoading={isLoading}
      showSidebarSkeleton={showSidebarSkeleton}
      loadError={loadError}
      onRetry={onRetry}
      getPhotosForField={getPhotosForField}
      kmlSection={kmlSection}
    />
  );

  const fieldPolygonSheet = !isDesktop && (
    <PlantingMobileSheet
      isPhone={isPhone}
      sheetHeight={sheetHeight}
      sheetDragH={sheetDragH}
      sheetSnap={sheetSnap}
      sheetSnapPoints={sheetSnapPoints}
      showSheetBody={showSheetBody}
      fieldsCount={fields.length}
      onSetSnap={setSheetSnap}
      onStartDrag={startSheetDrag}
      onMoveDrag={moveSheetDrag}
      onFinishDrag={finishSheetDrag}
      overlayEvents={overlayEvents}
    >
      {panelBody}
    </PlantingMobileSheet>
  );

  const compassButton = (
    <PlantingCompassButton
      isPhone={isPhone}
      bearing={bearingRef.current}
      compassNeedleRef={compassNeedleRef}
      onStartCompassDrag={startCompassDrag}
      onResetNorth={() => animateBearingTo(0)}
    />
  );

  const statusLegend = (
    <PlantingStatusLegend
      isOpen={isLegendOpen}
      onToggle={() => setIsLegendOpen((prev) => !prev)}
      isLoading={isLoading && fields.length === 0}
      visibleCount={visibleFilteredFields.length}
      unplottedCount={unplottedVisibleCount}
      bandCounts={legendBandCounts}
      legendMode={legendMode}
      onChangeLegendMode={setLegendMode}
      darkMode={darkMode}
      overlayEvents={overlayEvents}
    />
  );

  const mobileDrawButton = !isReadOnly && (
    <IconButton
      icon={Pencil}
      variant="primary"
      isToggle
      active={isDrawing}
      disabled={!isDrawing && (isLoading || Boolean(loadError))}
      disabledReason="Wait for planting fields to finish loading"
      label={isDrawing ? 'Cancel drawing' : 'Draw new planting field'}
      onClick={handleToggleDraw}
      className="cane-map-draw"
    />
  );

  const MobileBottomStack = isPhone ? 'div' : React.Fragment;
  const mobileStackProps = isPhone
    ? { ...overlayEvents, className: 'cane-map-mobile-stack md:hidden' }
    : {};

  const selectedRings = useMemo(() => (selectedField ? getFieldRings(selectedField) : []), [selectedField]);
  const isSelectedSingleRing = selectedRings.length === 1;
  const isSelectedMerged = selectedRings.length > 1;
  const canSplitSelected = Boolean(selectedField && isSelectedSingleRing && !isMergeMode && mapMode === 'view');
  const canUnmergeSelected = Boolean(selectedField && isSelectedMerged && !isMergeMode && mapMode === 'view');
  const canCutHoleSelected = Boolean(
    isCuttingHole || (selectedField && selectedRings.length > 0 && !isMergeMode && mapMode === 'view')
  );
  const canResetCutSelected = Boolean(
    selectedField && hasFieldCuts(selectedField) && !isMergeMode && mapMode === 'view'
  );
  const canDeleteSelected = Boolean(selectedField && !isMergeMode && mapMode === 'view');
  const canUseTodayMapping = !isMapToolActive;
  const canUseReport = !isReadOnly && !isMergeMode && !isSplitting && mapMode === 'view';
  const showInfoCard = Boolean(selectedField && !isMapToolActive && !isPickingReport);
  const showMobileCard = isPhone && showInfoCard;
  const activeToolLabel = isSplitting
    ? 'Split Plot'
    : isMergeMode
      ? 'Merge fields'
      : isPickingReport
        ? 'Select report plots'
        : { draw: 'Draw planting field', reshape: 'Reshape Area', cut: 'Cut Hole' }[mapMode] || '';

  return (
    <div
      className="cane-map-view flex-1 min-h-0 w-full h-full flex flex-col overflow-hidden bg-[var(--harvest-canvas)] text-[var(--harvest-ink)]"
      style={
        isPhone
          ? {
              '--cane-sheet-height': showMobileCard ? '152px' : `${sheetHeight}px`,
              '--cane-sheet-duration': sheetDragH != null ? '0ms' : '200ms',
            }
          : undefined
      }
      data-sheet-crowded={
        isPhone && !showMobileCard && !isToolbarSearchFocused && showSheetBody && workH - sheetHeight < 176
          ? 'true'
          : undefined
      }
      data-dock-covered={
        isPhone && !showMobileCard && workH > 0 && workH - sheetHeight < 280 ? 'true' : undefined
      }
      data-has-map-tool={isPhone && activeToolLabel ? 'true' : undefined}
    >
      <PlantingMapToolbar
        isPhone={isPhone}
        isReadOnly={isReadOnly}
        coordQuery={coordQuery}
        onCoordQueryChange={setCoordQuery}
        coordError={coordError}
        onClearCoordError={() => setCoordError('')}
        onSearchSubmit={handleSearchSubmit}
        onClearSearch={handleClearSearch}
        onSearchFocusChange={setIsToolbarSearchFocused}
        basemapKey={basemapKey}
        onChangeBasemap={setBasemapKey}
        canFitAll={visibleFilteredFields.length > 0}
        onFitAll={handleZoomToAllFields}
        isDrawing={isDrawing}
        canDraw={!isLoading && !loadError}
        onToggleDraw={handleToggleDraw}
        canUndoVertex={
          (isDrawing && draftCoords.length > 0) ||
          (isCuttingHole && draftCoords.length > 0) ||
          (isReshaping && reshapeHistory.length > 0)
        }
        onUndoVertex={handleUndoDraftVertex}
        canUseTodayMapping={canUseTodayMapping}
        isTodayMappingActive={Boolean(
          canUseTodayMapping && (isTodayMappingOpen || mappingHighlight?.lots?.length)
        )}
        onToggleTodayMapping={() => setIsTodayMappingOpen((open) => !open)}
        canUseReport={canUseReport}
        isPickingReport={isPickingReport}
        reportLabel={
          isPickingReport
            ? reportSelectedFields.length > 0
              ? `Create map report for ${reportSelectedFields.length} plot${reportSelectedFields.length === 1 ? '' : 's'}`
              : 'Select at least one plot for a map report'
            : selectedField
              ? 'Create plotted area report for selected field'
              : 'Select plots for a plotted area report'
        }
        onReportAction={handleReportAction}
        photosTotal={drivePhotos?.totalPhotos || 0}
        onOpenDrivePhotos={
          onOpenDrivePhotos ? () => onOpenDrivePhotos(selectedField || null) : null
        }
        activeToolLabel={activeToolLabel}
        isToolBusy={toolBusy}
        isMergeMode={isMergeMode}
        onToggleMergeMode={handleToggleMergeMode}
        canSplit={canSplitSelected}
        isSplitting={isSplitting}
        onStartSplit={handleStartSplit}
        canUnmerge={canUnmergeSelected}
        onUnmerge={handleUnmergeSelected}
        isReshaping={isReshaping}
        canCutHole={canCutHoleSelected}
        isCuttingHole={isCuttingHole}
        onStartCutHole={handleStartCutHole}
        canResetCut={canResetCutSelected}
        onResetCut={handleResetCut}
        canDelete={canDeleteSelected}
        deleteLabel={
          selectedField
            ? `Delete ${selectedField.planterName || 'planting field'}`
            : 'Delete field'
        }
        onDeleteField={handleDeleteSelectedField}
        canImportKml={!toolBusy && !isLoading && !isMapToolActive}
        onImportKmlFile={handleImportKmlFile}
        canExportKml={
          !isMergeMode &&
          mapMode === 'view' &&
          !isSplitting &&
          (fields.length > 0 || importedKmlFeatures.length > 0)
        }
        onExportKml={handleExportKml}
        overlayEvents={overlayEvents}
      />

      {!isReadOnly && mapMode !== 'view' && (
        <MapActionBar
          mode={isCuttingHole ? 'cutHole' : 'draw'}
          icon={isCuttingHole ? CircleMinus : undefined}
          title={
            isReshaping
              ? `Reshaping ${reshapeTargetField?.planterName || 'Planting Field'}`
              : isCuttingHole
                ? `Cut Hole in ${cutTargetField?.planterName || 'Planting Field'}`
                : 'Drawing Planting Field'
          }
          status={
            <CountChip
              count={draftCoords.length}
              label="pts"
              detail={
                isCuttingHole
                  ? draftCoords.length >= 3 && liveCutPreview?.ok
                    ? `-${(Number.isFinite(Number(liveCutPreview.holeAreaHa)) ? Number(liveCutPreview.holeAreaHa) : 0).toFixed(2)} ha`
                    : ''
                  : `${(Number.isFinite(Number(draftAreaHa)) ? Number(draftAreaHa) : 0).toFixed(2)} ha`
              }
              ready={
                isCuttingHole
                  ? draftCoords.length >= 3 && Boolean(liveCutPreview?.ok)
                  : draftCoords.length >= 3
              }
            />
          }
          hint={
            isReshaping
              ? 'Drag corners to move • Click midpoints to add • Right-click corner to remove'
              : isCuttingHole
                ? draftCoords.length === 0
                  ? 'Click or tap to add a corner'
                  : draftCoords.length < 3
                    ? `Add ${3 - draftCoords.length} more point${3 - draftCoords.length === 1 ? '' : 's'}`
                    : liveCutPreview?.ok
                      ? `${(Number.isFinite(Number(liveCutPreview.nextAreaHa)) ? Number(liveCutPreview.nextAreaHa) : 0).toFixed(2)} ha remaining`
                      : undefined
                : draftCoords.length === 0
                  ? 'Click or tap the map to add corners'
                  : draftCoords.length < 3
                    ? `Add ${3 - draftCoords.length} more point${3 - draftCoords.length === 1 ? '' : 's'}`
                    : 'Ready to register planting field'
          }
          onUndo={handleUndoDraftVertex}
          secondaryActions={
            isReshaping
              ? [
                  {
                    key: 'undo',
                    icon: Undo2,
                    label: 'Undo reshape step',
                    shortcut: 'Ctrl+Z',
                    onClick: handleUndoDraftVertex,
                    disabled: reshapeHistory.length === 0,
                    disabledReason: 'No reshape changes to undo',
                  },
                ]
              : [
                  ...(isCuttingHole
                    ? [
                        {
                          key: 'snap',
                          icon: Magnet,
                          label: `Snap to edges: ${snapEnabled ? 'On' : 'Off'}`,
                          isToggle: true,
                          active: snapEnabled,
                          onClick: () => setSnapEnabled((s) => !s),
                        },
                      ]
                    : []),
                  {
                    key: 'undo',
                    icon: Undo2,
                    label: 'Undo last point',
                    shortcut: 'Ctrl+Z',
                    onClick: handleUndoDraftVertex,
                    disabled: draftCoords.length === 0,
                    disabledReason: 'No points to undo',
                  },
                  {
                    key: 'clear',
                    icon: Eraser,
                    label: 'Clear points',
                    destructive: true,
                    onClick: handleClearDraft,
                    disabled: draftCoords.length === 0,
                    disabledReason: 'No points to clear',
                  },
                ]
          }
          primaryAction={
            isReshaping
              ? {
                  label: 'Save Reshape',
                  onClick: handleSaveReshape,
                  disabled: draftCoords.length < 3 || toolBusy,
                  disabledReason: 'Boundary needs at least 3 corners',
                  loading: toolBusy,
                }
              : isCuttingHole
                ? {
                    label:
                      draftCoords.length >= 3 && liveCutPreview?.ok
                        ? `Apply (-${(Number.isFinite(Number(liveCutPreview.holeAreaHa)) ? Number(liveCutPreview.holeAreaHa) : 0).toFixed(2)} ha)`
                        : 'Apply Cut',
                    loadingLabel: 'Saving…',
                    onClick: handleSaveCutHole,
                    disabled: draftCoords.length < 3 || !liveCutPreview?.ok || toolBusy,
                    disabledReason:
                      draftCoords.length < 3
                        ? 'Add at least 3 points'
                        : liveCutPreview?.error || 'Adjust corners so the cut is valid',
                    loading: toolBusy,
                  }
                : {
                    label: 'Register Field',
                    onClick: handleFinishDraw,
                    disabled: draftCoords.length < 3 || isLoading || Boolean(loadError),
                    disabledReason:
                      isLoading || Boolean(loadError)
                        ? 'Wait for planting fields to finish loading'
                        : 'Add at least 3 points',
                  }
          }
          onCancel={handleCancelMapMode}
          error={
            draftError ||
            (isCuttingHole && draftCoords.length >= 3 && liveCutPreview && !liveCutPreview.ok
              ? liveCutPreview.error || 'Adjust corners so the cut intersects the parcel'
              : '')
          }
          onDismissError={() => setDraftError('')}
          busy={toolBusy}
          overlayProps={overlayEvents}
        />
      )}

      {!isReadOnly && isMergeMode && (
        <MapActionBar
          mode="merge"
          title="Merge Planting Fields"
          status={
            <CountChip
              count={mergeSelectedFields.length}
              label="selected"
              detail={`${mergeTotalHa.toFixed(2)} ha`}
              ready={mergeSelectedFields.length >= 2}
            />
          }
          hint={
            mergeSelectedFields.length < 2
              ? 'Click at least 2 planting fields on the map or sidebar to combine'
              : `Ready to combine into "${mergeSelectedFields[0]?.planterName || 'primary field'}"`
          }
          secondaryActions={[
            {
              key: 'clear',
              icon: Eraser,
              label: 'Clear selection',
              destructive: true,
              onClick: () => setMergeSelectedIds([]),
              disabled: mergeSelectedFields.length === 0,
              disabledReason: 'No fields selected',
            },
          ]}
          primaryAction={{
            label: `Merge ${mergeSelectedFields.length} Fields`,
            onClick: handleConfirmMerge,
            disabled: mergeSelectedFields.length < 2 || toolBusy,
            disabledReason: 'Select at least 2 planting fields',
            loading: toolBusy,
          }}
          onCancel={handleCancelMapMode}
          error={draftError}
          onDismissError={() => setDraftError('')}
          busy={toolBusy}
          overlayProps={overlayEvents}
        />
      )}

      {!isReadOnly && isPickingReport && (
        <MapActionBar
          mode="draw"
          title="Select Plots for Map Report"
          status={
            <CountChip
              count={reportSelectedFields.length}
              label="selected"
              ready={reportSelectedFields.length > 0}
            />
          }
          hint={
            reportSelectedFields.length === 0
              ? 'Click one or more planting fields on the map or sidebar'
              : 'Ready to preview and export plotted area report'
          }
          secondaryActions={[
            {
              key: 'clear',
              icon: Eraser,
              label: 'Clear selection',
              destructive: true,
              onClick: () => setReportSelectedIds([]),
              disabled: reportSelectedFields.length === 0,
              disabledReason: 'No fields selected',
            },
          ]}
          primaryAction={{
            label: `Continue to Report (${reportSelectedFields.length})`,
            onClick: handleReportAction,
            disabled: reportSelectedFields.length === 0,
            disabledReason: 'Select at least one planting field',
          }}
          onCancel={handleCancelMapMode}
          overlayProps={overlayEvents}
        />
      )}

      {!isReadOnly && splitState && mapInstanceRef.current && (
        <SplitPlotTool
          map={mapInstanceRef.current}
          lot={splitState.field}
          rings={splitState.rings}
          title={`Split ${splitState.field.planterName || 'planting field'}`}
          infoTooltip="The larger piece keeps the original field record and metadata."
          onCommitSplit={(field, polygons) => onSplitField?.(field, polygons)}
          onCancel={() => setSplitState(null)}
          onSaved={(newId) => {
            setSplitState(null);
            if (newId) setSelectedFieldId(newId);
          }}
          onError={(msg) => showToast?.('error', 'Split Failed', msg || 'Could not split planting field.')}
        />
      )}

      {/* Main split workspace: sidebar + map viewport */}
      <div
        ref={splitWrapperRef}
        className={
          'relative isolate z-0 flex-1 min-h-0 w-full flex overflow-hidden ' +
          (isResizing ? 'select-none cursor-col-resize' : '')
        }
      >
        {isDesktop && (
          <PlantingDesktopSidebar
            isOpen={isSidePanelOpen}
            width={shownPanelWidth}
            isResizing={isResizing}
            onStartResize={startResizingPanel}
            onResetWidth={() => setPanelWidth(330)}
            onToggleOpen={() => setIsSidePanelOpen((prev) => !prev)}
          >
            {panelBody}
          </PlantingDesktopSidebar>
        )}

        {!isPhone && fieldPolygonSheet}

        {/* Map canvas viewport (rotatable, matches Harvest layout) */}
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
            className="z-0 !bg-[#1f2a1c] [&_.cane-backdrop-tile-layer_.leaflet-tile]:!transition-none"
          />

          {!isSidePanelOpen && loadError && (
            <div className="absolute top-3 left-1/2 z-[410] w-max max-w-[calc(100%-3rem)] -translate-x-1/2 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] shadow-lg">
              <PlantingFieldsError error={loadError} onRetry={onRetry} />
            </div>
          )}

          {/* Search label chip */}
          {searchedPin && !isSearchPopupOpen && !isMapToolActive && (
            <button
              ref={searchChipRef}
              type="button"
              style={{ visibility: 'hidden' }}
              onClick={() => setIsSearchPopupOpen(true)}
              className="cane-search-label-pill absolute z-[415] flex max-w-[min(20rem,calc(100%-1.5rem))] -translate-x-1/2 -translate-y-full items-center gap-1 rounded-md px-2 py-1 text-left text-[10.5px] font-semibold leading-tight data-[below=true]:translate-y-0 cursor-pointer"
            >
              {(searchedPin.label || searchedPin.containingField) && (
                <>
                  <span className="max-w-[10rem] truncate">
                    {searchedPin.label ||
                      `Inside ${
                        searchedPin.containingField.planterName ||
                        searchedPin.containingField.variety ||
                        'field'
                      }`}
                  </span>
                  <span aria-hidden="true" className="opacity-55">·</span>
                </>
              )}
              <span className="shrink-0 font-mono">{searchedPin.coordDisplay}</span>
            </button>
          )}

          {/* Search pin info card */}
          {searchedPin && isSearchPopupOpen && !isMapToolActive && (
            <div
              ref={searchPopupRef}
              role="dialog"
              aria-label="Search pin details"
              style={{ visibility: 'hidden' }}
              className="group absolute z-[420] w-max max-w-[min(21rem,calc(100%-1rem))] -translate-x-1/2 -translate-y-full rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-3 py-2.5 text-xs text-[var(--harvest-ink)] shadow-xl data-[below=true]:translate-y-0"
            >
              <div className="flex items-center gap-2.5">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-bold">
                    {searchedPin.label || 'Searched coordinates'}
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
                      aria-label="Copy coordinates"
                      onClick={handleCopyPin}
                      className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] cursor-pointer"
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
                      className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg text-[var(--harvest-muted)] hover:bg-[var(--harvest-track)] hover:text-[var(--harvest-ink)] cursor-pointer"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </Tooltip>
                </div>
              </div>
              {searchedPin.containingField && (
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--cr-border)] pt-1.5">
                  <span className="min-w-0 truncate text-[11px] text-[var(--harvest-muted)]">
                    Inside:{' '}
                    <strong className="font-semibold text-[var(--harvest-ink)]">
                      {searchedPin.containingField.planterName ||
                        searchedPin.containingField.variety ||
                        'Planting field'}
                    </strong>
                    {Number(searchedPin.containingField.areaHa) > 0
                      ? ` (${Number(searchedPin.containingField.areaHa).toFixed(2)} ha)`
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSearchPopupOpen(false);
                      flyToFieldWithoutZoomingOut(searchedPin.containingField, { pulse: true });
                    }}
                    className="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold text-[var(--harvest-teal)] hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                  >
                    View field
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Today's Mapping Panel */}
          {canUseTodayMapping && isTodayMappingOpen && (
            <TodaysMappingPanel
              panelRef={todayMappingPanelRef}
              day={mappingDay}
              todayDay={getManilaIsoDay()}
              onChangeDay={setMappingDay}
              summary={todaysMapping}
              highlight={mappingHighlight?.lots?.length ? mappingHighlight : null}
              onHighlight={highlightTodayMapping}
              onClear={() => setMappingHighlight(null)}
              onClose={() => setIsTodayMappingOpen(false)}
              itemLabel="field"
              hideRawUuid
            />
          )}

          {/* Desktop / Tablet Field Info Card */}
          {!isPhone && showInfoCard && (
            <PlantingFieldInfoCard
              field={selectedField}
              isPhone={false}
              isReadOnly={isReadOnly}
              isHidden={hiddenFieldSet.has(String(selectedField.id))}
              legendMode={legendMode}
              fieldPhotos={getPhotosForField(selectedField)}
              onClose={() => setSelectedFieldId(null)}
              onZoomToField={() => flyToFieldWithoutZoomingOut(selectedField, { pulse: true })}
              onToggleHide={() => handleToggleHideField(selectedField)}
              onEdit={onEditField}
              onReshape={handleStartReshape}
              onDelete={handleDeleteSelectedField}
              onOpenPhotos={onOpenDrivePhotos}
              onOpenReport={openPlantingReport}
              overlayEvents={overlayEvents}
            />
          )}

          {/* Live Heading HUD Pill (appears when map is rotated) */}
          <PlantingHeadingHud
            headingBadgeRef={headingBadgeRef}
            headingValueRef={headingValueRef}
            leftOffsetPx={isSidePanelOpen && isDesktop ? shownPanelWidth + 14 : 14}
            onResetNorth={() => animateBearingTo(0)}
            overlayEvents={overlayEvents}
          />

          {/* Tablet & Desktop bottom-right dock: Status Legend above Rotate/Compass/Fit/Zoom controls */}
          {!isPhone && (
            <PlantingMapDock
              isDesktop={isDesktop}
              sheetHeight={sheetHeight}
              sheetDragH={sheetDragH}
              statusLegend={statusLegend}
              compassButton={compassButton}
              onRotateLeft={() => rotateByStep(-15)}
              onRotateRight={() => rotateByStep(15)}
              canFitAll={visibleFilteredFields.length > 0}
              onFitAll={handleZoomToAllFields}
              onZoomOut={() => mapInstanceRef.current?.zoomOut()}
              onZoomIn={() => mapInstanceRef.current?.zoomIn()}
              overlayEvents={overlayEvents}
            />
          )}

          {/* Phone bottom stack: floating controls above draggable Field Polygons sheet or Field Info Card */}
          <MobileBottomStack {...mobileStackProps}>
            {isPhone && !showMobileCard && (
              <div className="cane-map-mobile-controls flex flex-col items-end gap-2">
                {statusLegend}
                {compassButton}
              </div>
            )}
            {isPhone && !showMobileCard && fieldPolygonSheet}
            {showMobileCard && (
              <PlantingFieldInfoCard
                field={selectedField}
                isPhone
                isReadOnly={isReadOnly}
                isHidden={hiddenFieldSet.has(String(selectedField.id))}
                legendMode={legendMode}
                fieldPhotos={getPhotosForField(selectedField)}
                onClose={() => setSelectedFieldId(null)}
                onZoomToField={() => flyToFieldWithoutZoomingOut(selectedField, { pulse: true })}
                onToggleHide={() => handleToggleHideField(selectedField)}
                onEdit={onEditField}
                onReshape={handleStartReshape}
                onDelete={handleDeleteSelectedField}
                onOpenPhotos={onOpenDrivePhotos}
                onOpenReport={openPlantingReport}
                overlayEvents={overlayEvents}
              />
            )}
          </MobileBottomStack>
        </div>
      </div>

      {/* Plotted Area Map Report Dialog (reuses Harvest's shared dialog) */}
      {!isReadOnly && mapReport && (
        <ParcelMapReportDialog
          report={mapReport}
          imagery={BASEMAPS[basemapKey] || BASEMAPS.googleSat}
          drivePhotos={drivePhotos}
          onClose={() => setMapReport(null)}
        />
      )}
    </div>
  );
});

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { booleanValid, kinks, polygon } from '@turf/turf';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Folder,
  FolderOpen,
  Layers,
  Maximize2,
  Pencil,
  RefreshCw,
  Search,
  Sprout,
  Undo2,
  X,
} from 'lucide-react';
import {
  PLANTING_AGE_BANDS,
  computePlantingFieldAreaHa,
} from '../utils/plantingCalculations.js';
import { lowZoomSmoothFactor, reconcileLotPolygons } from '../utils/mapPolygons.js';
import Skeleton, { useDelayedSkeleton } from './Skeleton.jsx';
import { Tooltip } from './IconButton.jsx';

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

function ringsToLatLngs(rings) {
  if (!Array.isArray(rings) || rings.length === 0) return [];
  return rings.length === 1 ? rings[0] : rings.map((ring) => [ring]);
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

function styleKey(style) {
  return `${style.color}|${style.fillColor}|${style.weight}|${style.opacity}|${style.fillOpacity}`;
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
  mapViewGetterRef,
}) {
  const [viewportW, setViewportW] = useState(() =>
    typeof window === 'undefined' ? 1280 : window.innerWidth
  );
  const isDesktop = viewportW >= 1024;
  const [isSidePanelOpen, setIsSidePanelOpen] = useState(
    () => (typeof window === 'undefined' ? true : window.innerWidth >= 1024)
  );
  const [basemapKey, setBasemapKey] = useState('googleSat');
  const [isLegendOpen, setIsLegendOpen] = useState(false);
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [openGroups, setOpenGroups] = useState({});
  const [selectedFieldId, setSelectedFieldId] = useState(null);

  // Search + red teardrop pin state
  const [coordQuery, setCoordQuery] = useState('');
  const [coordError, setCoordError] = useState('');
  const [searchedPin, setSearchedPin] = useState(null);
  const [isSearchPopupOpen, setIsSearchPopupOpen] = useState(false);
  const [copiedSearchPin, setCopiedSearchPin] = useState(false);

  // Admin Draw state
  const [isDrawing, setIsDrawing] = useState(false);
  const [draftCoords, setDraftCoords] = useState([]);
  const [draftError, setDraftError] = useState('');

  const mapViewportRef = useRef(null);
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const tileLayerRef = useRef(null);
  const overlayLayerRef = useRef(null);
  const polygonsGroupRef = useRef(null);
  const haloGroupRef = useRef(null);
  const markersGroupRef = useRef(null);
  const drawGroupRef = useRef(null);
  const searchPinGroupRef = useRef(null);
  const searchAnchorRef = useRef(null);
  const searchPopupRef = useRef(null);
  const searchChipRef = useRef(null);
  const copyTimerRef = useRef(null);

  const fieldLayersRef = useRef(new Map());
  const haloLayersRef = useRef(new Map());
  const markerLayersRef = useRef(new Map());
  const fittedProjectIdRef = useRef(null);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const isDrawingRef = useRef(isDrawing);
  isDrawingRef.current = isDrawing;
  const draftCoordsRef = useRef(draftCoords);
  draftCoordsRef.current = draftCoords;
  const leftInsetRef = useRef(isSidePanelOpen && isDesktop ? 310 : 0);
  leftInsetRef.current = isSidePanelOpen && isDesktop ? 310 : 0;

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

  // Reset transient draw/selection state on project switch
  useEffect(() => {
    setSelectedFieldId(null);
    setIsDrawing(false);
    setDraftCoords([]);
    setSidebarSearch('');
    setSearchedPin(null);
    setIsSearchPopupOpen(false);
  }, [project?.id]);

  // Age-band counts for Planting Age legend
  const ageBandCounts = useMemo(() => {
    const counts = { '0-3': 0, '3-6': 0, '6-9': 0, '9+': 0 };
    for (const field of fields) {
      const key = field.ageBandKey || '0-3';
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [fields]);

  // Sidebar grouping by hacienda (fallback "No hacienda")
  const filteredFields = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return fields;
    return fields.filter((field) => {
      const hay = `${field.planterName || ''} ${field.hacienda || ''} ${field.variety || ''} ${field.barangay || ''} ${field.city || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [fields, sidebarSearch]);

  const groupedByHacienda = useMemo(() => {
    const map = new Map();
    for (const field of filteredFields) {
      const key = String(field.hacienda || '').trim() || 'No hacienda';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(field);
    }
    return Array.from(map.entries())
      .map(([haciendaName, groupFields]) => ({
        name: haciendaName,
        fields: groupFields,
        totalHa: Number(
          groupFields.reduce((sum, f) => sum + (Number(f.areaHa) || 0), 0).toFixed(2)
        ),
      }))
      .sort((a, b) => {
        if (a.name === 'No hacienda') return 1;
        if (b.name === 'No hacienda') return -1;
        return a.name.localeCompare(b.name);
      });
  }, [filteredFields]);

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

  const fitBoundsWithSidebar = useCallback((bounds, { animate = true, maxZoom = 17 } = {}) => {
    const map = mapInstanceRef.current;
    if (!map || !bounds || !bounds.isValid()) return;
    const leftPad = (leftInsetRef.current || 0) + 40;
    map.fitBounds(bounds, {
      paddingTopLeft: [leftPad, 40],
      paddingBottomRight: [40, 40],
      maxZoom,
      animate,
      duration: animate ? 0.45 : 0,
    });
  }, []);

  const handleZoomToAllFields = useCallback(() => {
    const bounds = collectProjectBounds(fieldsRef.current);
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
  }, [collectProjectBounds, fitBoundsWithSidebar, project?.settings?.startView]);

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

    const map = L.map(container, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: false,
      // Planting views remount when switching tabs or projects. Use SVG and
      // disable animated zoom so Leaflet has no pending redraw on teardown.
      zoomAnimation: false,
      attributionControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    haloGroupRef.current = L.featureGroup();
    polygonsGroupRef.current = L.featureGroup();
    markersGroupRef.current = L.featureGroup();
    if (initialZoom < ZOOM_MARKER_THRESHOLD) {
      markersGroupRef.current.addTo(map);
    } else {
      haloGroupRef.current.addTo(map);
      polygonsGroupRef.current.addTo(map);
    }
    drawGroupRef.current = L.featureGroup().addTo(map);
    searchPinGroupRef.current = L.featureGroup().addTo(map);
    mapInstanceRef.current = map;

    const handleZoomChange = () => {
      const z = map.getZoom();
      const showPolys = z >= ZOOM_MARKER_THRESHOLD;
      if (showPolys) {
        if (map.hasLayer(markersGroupRef.current)) map.removeLayer(markersGroupRef.current);
        if (!map.hasLayer(haloGroupRef.current)) haloGroupRef.current.addTo(map);
        if (!map.hasLayer(polygonsGroupRef.current)) polygonsGroupRef.current.addTo(map);
      } else {
        if (map.hasLayer(haloGroupRef.current)) map.removeLayer(haloGroupRef.current);
        if (map.hasLayer(polygonsGroupRef.current)) map.removeLayer(polygonsGroupRef.current);
        if (!map.hasLayer(markersGroupRef.current)) markersGroupRef.current.addTo(map);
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
      if (!isDrawingRef.current) return;
      // Leaflet click provides [lat, lng]; store directly in Leaflet [lat, lng] ring format.
      const point = event.latlng.wrap();
      const lat = Number(point.lat.toFixed(6));
      const lng = Number(point.lng.toFixed(6));
      setDraftCoords((prev) => prev.some(([y, x]) => y === lat && x === lng)
        ? prev
        : [...prev, [lat, lng]]);
    };

    map.on('zoomend', handleZoomChange);
    map.on('move zoom viewreset', syncSearchPopupPosition);
    map.on('click', handleMapClick);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      syncSearchPopupPosition();
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      map.off('zoomend', handleZoomChange);
      map.off('move zoom viewreset', syncSearchPopupPosition);
      map.off('click', handleMapClick);
      map.remove();
      mapInstanceRef.current = null;
      fieldLayersRef.current = new Map();
      haloLayersRef.current = new Map();
      markerLayersRef.current = new Map();
    };
  }, [syncSearchPopupPosition]);

  // Basemap layer sync
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }
    if (overlayLayerRef.current) {
      map.removeLayer(overlayLayerRef.current);
      overlayLayerRef.current = null;
    }

    const config = BASEMAPS[basemapKey] || BASEMAPS.googleSat;
    tileLayerRef.current = L.tileLayer(config.url, {
      subdomains: config.subdomains,
      attribution: config.attribution,
      maxNativeZoom: config.maxNativeZoom,
      maxZoom: config.maxZoom,
    }).addTo(map);

    if (config.overlayUrl) {
      overlayLayerRef.current = L.tileLayer(config.overlayUrl, {
        maxNativeZoom: config.maxNativeZoom,
        maxZoom: config.maxZoom,
      }).addTo(map);
    }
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
      const band = field.ageBand || PLANTING_AGE_BANDS[0];
      const palette = band[themeKey] || band;
      const selected = String(sel.selectedId) === String(field.id);
      return {
        selected,
        style: {
          color: selected ? '#f8fafc' : palette.stroke,
          fillColor: palette.fill,
          weight: selected ? 3 : isHighZoom ? 2 : 1.5,
          opacity: 0.95,
          fillOpacity: selected ? 0.62 : 0.44,
        },
      };
    };

    reconcileLotPolygons({
      lots: fields,
      group: polyGroup,
      layerMap: fieldLayersRef.current,
      isEditingMapMode: false,
      editingLotId: null,
      holesMap: {},
      hiddenLotSet: new Set(),
      selection: { selectedId: selectedFieldId },
      getLotRings: getFieldRings,
      getRingsBounds,
      ringsToLatLngsWithHoles: ringsToLatLngs,
      getLotStyle: getFieldStyle,
      styleKey,
      onPolygonMouseOver: () => {},
      onPolygonMouseOut: () => {},
      onPolygonClick: (field) => {
        if (isDrawingRef.current) return;
        setSelectedFieldId(field.id);
      },
      zoom: currentZoom,
    });

    // Sync thin halos and low-zoom centroid markers
    const activeIds = new Set();
    for (const field of fields) {
      const rings = getFieldRings(field);
      if (rings.length === 0) continue;
      activeIds.add(field.id);

      const band = field.ageBand || PLANTING_AGE_BANDS[0];
      const palette = band[themeKey] || band;
      const isSel = String(selectedFieldId) === String(field.id);

      const hStyle = {
        color: haloColor,
        weight: isSel ? 5 : isHighZoom ? 3.5 : 2.5,
        opacity: isSel ? 0.95 : 0.72,
        fill: false,
        interactive: false,
      };
      const existingHalo = haloLayersRef.current.get(field.id);
      if (existingHalo) {
        existingHalo.layer.setLatLngs(ringsToLatLngs(rings));
        existingHalo.layer.setStyle(hStyle);
      } else {
        const haloPoly = L.polygon(ringsToLatLngs(rings), {
          ...hStyle,
          renderer: map.options.renderer,
        }).addTo(haloGroup);
        haloLayersRef.current.set(field.id, { layer: haloPoly });
      }

      if (Number.isFinite(field.latitude) && Number.isFinite(field.longitude)) {
        const mStyle = {
          radius: isSel ? 8 : 6,
          color: haloColor,
          fillColor: palette.fill,
          weight: isSel ? 2.5 : 1.5,
          opacity: 0.95,
          fillOpacity: 0.9,
        };
        const existingMarker = markerLayersRef.current.get(field.id);
        if (existingMarker) {
          existingMarker.marker.setLatLng([field.latitude, field.longitude]);
          existingMarker.marker.setStyle(mStyle);
        } else {
          const marker = L.circleMarker([field.latitude, field.longitude], {
            ...mStyle,
            renderer: map.options.renderer,
          });
          marker.on('click', () => {
            if (isDrawingRef.current) return;
            setSelectedFieldId(field.id);
          });
          marker.addTo(markerGroup);
          markerLayersRef.current.set(field.id, { marker });
        }
      }
    }

    for (const [id, entry] of haloLayersRef.current.entries()) {
      if (!activeIds.has(id)) {
        haloGroup.removeLayer(entry.layer);
        haloLayersRef.current.delete(id);
      }
    }
    for (const [id, entry] of markerLayersRef.current.entries()) {
      if (!activeIds.has(id)) {
        markerGroup.removeLayer(entry.marker);
        markerLayersRef.current.delete(id);
      }
    }
  }, [fields, selectedFieldId, darkMode, basemapKey]);

  // Fit-to-bounds ONLY on first load of a project or switching projects (NEVER on field add/edit/delete/realtime).
  const projectId = project?.id || null;
  const hasFieldsInProject = fields.length > 0;

  useEffect(() => {
    setIsDrawing(false);
    setDraftCoords([]);
    setSelectedFieldId(null);
    setSidebarSearch('');
  }, [projectId]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !projectId) return;
    if (fittedProjectIdRef.current === projectId) return;
    if (isLoading && !hasFieldsInProject) return;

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
  }, [projectId, isLoading, hasFieldsInProject, project?.settings?.startView, collectProjectBounds, fitBoundsWithSidebar]);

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
    setIsDrawing(false);
    setDraftCoords([]);
    onStartRegisterField?.({
      coordinates: pts,
      areaHa,
    });
  }, [onStartRegisterField]);

  const handleCancelDraw = useCallback(() => {
    setIsDrawing(false);
    setDraftCoords([]);
  }, []);

  // Render live Draw preview (polygon + vertices)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const drawGroup = drawGroupRef.current;
    if (!map || !drawGroup) return;

    drawGroup.clearLayers();
    const container = map.getContainer();
    if (container) container.style.cursor = isDrawing ? 'crosshair' : '';

    if (!isDrawing || draftCoords.length === 0) return;

    if (draftCoords.length >= 3) {
      L.polygon(draftCoords, {
        color: '#0d9488',
        fillColor: '#14b8a6',
        weight: 2.5,
        dashArray: '6 4',
        fillOpacity: 0.3,
        interactive: false,
      }).addTo(drawGroup);
    } else if (draftCoords.length === 2) {
      L.polyline(draftCoords, {
        color: '#0d9488',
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
        fillColor: isFirst ? '#0f766e' : '#14b8a6',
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
  }, [isDrawing, draftCoords, handleFinishDraw]);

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
        className: 'cane-search-pin' + (isDrawing ? ' cane-search-pin-passive' : ''),
        html: pinHtml,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      }),
      interactive: !isDrawing,
      keyboard: !isDrawing,
      zIndexOffset: isDrawing ? -200 : -100,
      alt: searchedPin.label || searchedPin.coordDisplay,
    }).addTo(pinGroup);

    if (!isDrawing) {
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
      pinGroup.removeLayer(marker);
      searchAnchorRef.current = null;
    };
  }, [searchedPin, isDrawing, syncSearchPopupPosition]);

  React.useLayoutEffect(syncSearchPopupPosition, [
    searchedPin,
    isSearchPopupOpen,
    isSidePanelOpen,
    isDrawing,
    syncSearchPopupPosition,
  ]);

  useEffect(() => {
    const onEscape = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
      if (isDrawing) {
        event.preventDefault();
        handleCancelDraw();
      } else if (searchedPin) {
        event.preventDefault();
        clearSearchPin();
      }
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [isDrawing, searchedPin, handleCancelDraw, clearSearchPin]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    setCoordError('');
    const q = coordQuery.trim();
    if (!q) return;
    const map = mapInstanceRef.current;

    const parsed = parseCoordinateInput(q);
    if (parsed) {
      setIsSearchPopupOpen(false);
      setSearchedPin({
        lat: parsed.lat,
        lng: parsed.lng,
        coordDisplay: q,
        label: null,
      });
      map?.flyTo([parsed.lat, parsed.lng], Math.max(map.getZoom(), 17), {
        animate: true,
        duration: 0.55,
      });
      return;
    }

    const lower = q.toLowerCase();
    const matched = fields.find(
      (f) =>
        (f.planterName || '').toLowerCase().includes(lower) ||
        (f.hacienda || '').toLowerCase().includes(lower) ||
        (f.variety || '').toLowerCase().includes(lower)
    );
    if (matched && Number.isFinite(matched.latitude) && Number.isFinite(matched.longitude)) {
      setSelectedFieldId(matched.id);
      setIsSearchPopupOpen(false);
      setSearchedPin({
        lat: matched.latitude,
        lng: matched.longitude,
        coordDisplay: `${matched.latitude.toFixed(5)}, ${matched.longitude.toFixed(5)}`,
        label: matched.planterName || matched.hacienda || matched.variety || 'Planting field',
      });
      flyToFieldWithoutZoomingOut(matched);
      return;
    }

    setCoordError('No matching coordinate or planting field found.');
  };

  // Click sidebar row: fly to field WITHOUT zooming out
  const flyToFieldWithoutZoomingOut = useCallback((field) => {
    const map = mapInstanceRef.current;
    if (!map || !field) return;
    setSelectedFieldId(field.id);

    const cached = fieldLayersRef.current.get(field.id);
    const bounds = cached?.bounds || getRingsBounds(getFieldRings(field));
    const currentZoom = map.getZoom();

    if (bounds && bounds.isValid()) {
      const center = bounds.getCenter();
      const targetZoom = Math.max(currentZoom, 16);
      map.flyTo(center, Math.min(18, targetZoom), { animate: true, duration: 0.45 });
    } else if (Number.isFinite(field.latitude) && Number.isFinite(field.longitude)) {
      map.flyTo([field.latitude, field.longitude], Math.min(18, Math.max(currentZoom, 16)), {
        animate: true,
        duration: 0.45,
      });
    }
  }, []);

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

  const totalProjectHa = useMemo(
    () => Number(fields.reduce((sum, f) => sum + (Number(f.areaHa) || 0), 0).toFixed(2)),
    [fields]
  );

  return (
    <main className="flex-1 min-h-0 w-full flex flex-col overflow-hidden bg-[var(--harvest-canvas)] text-[var(--harvest-ink)]">
      {/* Planting Map Toolbar (Search + Draw + Zoom to all + Basemaps) */}
      <div className="min-h-[52px] px-3 py-1.5 border-b border-[var(--cr-border)] bg-[var(--harvest-surface)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 select-none">
        <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-[320px] lg:w-[360px] shrink-0">
          <div className="relative flex items-center h-9 rounded-[10px] border border-[var(--cr-border)] bg-[var(--harvest-canvas)] focus-within:border-[var(--harvest-focus)] focus-within:ring-2 focus-within:ring-emerald-500/20">
            <Search className="w-4 h-4 text-[var(--harvest-muted)] ml-2.5 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={coordQuery}
              onChange={(e) => {
                setCoordQuery(e.target.value);
                if (coordError) setCoordError('');
              }}
              placeholder="Search Lat, Lng or planter/variety…"
              aria-label="Search coordinates or planting field"
              className="w-full h-full min-w-0 px-2 text-xs bg-transparent text-[var(--harvest-ink)] placeholder:text-[var(--harvest-muted)] font-mono placeholder:font-sans focus:outline-none"
            />
            {coordQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setCoordQuery('');
                  clearSearchPin();
                }}
                className="p-1.5 text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="submit"
              aria-label="Search"
              className="inline-flex items-center justify-center w-7 h-7 mr-1 rounded-md bg-[var(--harvest-primary-solid)] hover:bg-[var(--harvest-primary-hover)] text-[var(--harvest-on-primary)] shrink-0 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          {coordError && (
            <p role="alert" className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {coordError}
            </p>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {!isReadOnly && (
            <button
              type="button"
              onClick={() => (isDrawing ? handleCancelDraw() : setIsDrawing(true))}
              disabled={!isDrawing && (isLoading || Boolean(loadError))}
              aria-pressed={isDrawing}
              className={
                'inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 font-semibold transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] ' +
                (isDrawing
                  ? 'border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200'
                  : 'border-transparent bg-[var(--harvest-primary-solid)] text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)]')
              }
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isDrawing ? 'Cancel draw' : 'Draw field'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleZoomToAllFields}
            title="Zoom to all planting fields"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-2.5 font-semibold text-[var(--harvest-ink)] hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Zoom all</span>
          </button>

          <div
            role="group"
            aria-label="Basemap"
            className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)] p-0.5"
          >
            {Object.entries(BASEMAPS).map(([key, cfg]) => (
              <button
                key={key}
                type="button"
                aria-pressed={basemapKey === key}
                onClick={() => setBasemapKey(key)}
                className={
                  'h-7 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ' +
                  (basemapKey === key
                    ? 'bg-[var(--harvest-surface)] text-[var(--harvest-teal)] shadow-2xs'
                    : 'text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)]')
                }
              >
                {cfg.name}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main split workspace: sidebar + map viewport */}
      <div className="relative flex-1 min-h-0 w-full flex overflow-hidden">
        {/* Sidebar: Planting fields grouped by hacienda */}
        <aside
          aria-label="Planting fields sidebar"
          className={
            'z-30 flex flex-col border-r border-[var(--cr-border)] bg-[var(--harvest-surface)] transition-all overflow-hidden shrink-0 ' +
            (isDesktop
              ? isSidePanelOpen
                ? 'w-[310px]'
                : 'w-0 border-r-0'
              : isSidePanelOpen
                ? 'absolute inset-y-0 left-0 w-[min(86vw,310px)] shadow-2xl'
                : 'hidden')
          }
        >
          <div className="p-3 border-b border-[var(--cr-border)] space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Sprout className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                <span className="truncate text-xs font-bold">{project?.name || 'Planting Project'}</span>
              </div>
              <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[var(--harvest-muted)]">
                {fields.length} · {totalProjectHa.toFixed(2)} ha
              </span>
            </div>

            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--harvest-muted)]" aria-hidden="true" />
              <input
                type="text"
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                placeholder="Filter by planter, hacienda, variety…"
                aria-label="Filter planting fields"
                className="w-full min-h-8 rounded-lg border border-[var(--cr-border)] bg-[var(--harvest-canvas)] pl-8 pr-7 text-xs text-[var(--harvest-ink)] placeholder:text-[var(--harvest-muted)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)]"
              />
              {sidebarSearch && (
                <button
                  type="button"
                  aria-label="Clear filter"
                  onClick={() => setSidebarSearch('')}
                  className="absolute right-1.5 p-1 text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] cursor-pointer"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto py-1.5 text-xs">
            {showSidebarSkeleton ? (
              <div role="status" aria-label="Loading planting fields" className="space-y-2 px-3 py-2">
                <span className="sr-only">Loading planting fields…</span>
                {[0, 1, 2, 3, 4].map((idx) => (
                  <div key={idx} className="flex items-center gap-2 py-1">
                    <Skeleton rounded="full" className="size-2.5 shrink-0" />
                    <Skeleton className="h-3 flex-1" />
                    <Skeleton className="h-4 w-12 shrink-0" rounded="full" />
                  </div>
                ))}
              </div>
            ) : loadError && fields.length === 0 ? (
              <PlantingFieldsError error={loadError} onRetry={onRetry} />
            ) : groupedByHacienda.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-[var(--harvest-muted)]">
                {fields.length === 0
                  ? 'No planting fields yet.'
                  : 'No planting fields match your filter.'}
              </p>
            ) : (
              groupedByHacienda.map((group) => {
                const expanded = openGroups[group.name] !== false;
                return (
                  <div key={group.name} className="mt-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenGroups((prev) => ({ ...prev, [group.name]: !expanded }))
                      }
                      aria-expanded={expanded}
                      className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--harvest-track)] font-bold text-left cursor-pointer"
                    >
                      {expanded ? (
                        <ChevronDown className="h-3.5 w-3.5 text-[var(--harvest-muted)] shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--harvest-muted)] shrink-0" aria-hidden="true" />
                      )}
                      {expanded ? (
                        <FolderOpen className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <Folder className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{group.name}</span>
                      <span className="shrink-0 text-[10.5px] font-medium tabular-nums text-[var(--harvest-muted)]">
                        {group.fields.length} · {group.totalHa.toFixed(1)} ha
                      </span>
                    </button>

                    {expanded && (
                      <div className="space-y-0.5">
                        {group.fields.map((field) => {
                          const isSel = String(selectedFieldId) === String(field.id);
                          const band = field.ageBand || PLANTING_AGE_BANDS[0];
                          const ageLabel =
                            field.ageMonths != null ? `${field.ageMonths} mo` : band.shortLabel;
                          return (
                            <button
                              key={field.id}
                              type="button"
                              onClick={() => {
                                flyToFieldWithoutZoomingOut(field);
                                if (!isDesktop) setIsSidePanelOpen(false);
                              }}
                              className={
                                'w-full pl-8 pr-3 py-1.5 flex items-center gap-2 text-left transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] ' +
                                (isSel
                                  ? 'bg-[var(--harvest-selected)] font-semibold'
                                  : 'hover:bg-[var(--harvest-track)]')
                              }
                            >
                              <span
                                aria-hidden="true"
                                className={`size-2.5 shrink-0 rounded-full ${band.dotClass}`}
                              />
                              <span className="min-w-0 flex-1 truncate">
                                {field.planterName || field.variety || 'Unnamed field'}
                              </span>
                              <span className="shrink-0 text-[10.5px] tabular-nums text-[var(--harvest-muted)]">
                                {Number(field.areaHa || 0).toFixed(2)} ha
                              </span>
                              <span
                                className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold leading-none tabular-nums ${band.badgeClass}`}
                              >
                                {ageLabel}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Sidebar toggle tab */}
        <button
          type="button"
          onClick={() => setIsSidePanelOpen((prev) => !prev)}
          aria-label={isSidePanelOpen ? 'Collapse planting sidebar' : 'Open planting sidebar'}
          style={{
            left: isDesktop && isSidePanelOpen ? '310px' : '0px',
          }}
          className="absolute top-3 z-30 inline-flex h-9 w-7 items-center justify-center rounded-r-lg border border-l-0 border-[var(--cr-border)] bg-[var(--harvest-surface)] text-[var(--harvest-muted)] shadow-md hover:text-[var(--harvest-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
        >
          {isSidePanelOpen ? (
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        {/* Map canvas viewport */}
        <div ref={mapViewportRef} className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
          <div ref={mapContainerRef} className="h-full w-full z-0" />

          {!isSidePanelOpen && loadError && (
            <div className="absolute top-3 left-1/2 z-[410] w-max max-w-[calc(100%-3rem)] -translate-x-1/2 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] shadow-lg">
              <PlantingFieldsError error={loadError} onRetry={onRetry} />
            </div>
          )}

          {/* Active Draw bar */}
          {isDrawing && !isReadOnly && (
            <div
              role="status"
              className="absolute top-3 left-1/2 -translate-x-1/2 z-[430] flex flex-wrap items-center gap-2 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)]/95 px-3 py-2 text-xs shadow-xl backdrop-blur-xs max-w-[calc(100%-1.5rem)]"
            >
              <span className="font-semibold text-[var(--harvest-ink)]">
                {draftCoords.length < 3
                  ? `Click map to place corners (${draftCoords.length}/3+)`
                  : `${draftCoords.length} corners · ${draftAreaHa.toFixed(2)} ha`}
              </span>
              <button
                type="button"
                disabled={draftCoords.length === 0}
                onClick={() => setDraftCoords((prev) => prev.slice(0, -1))}
                className="inline-flex min-h-8 items-center gap-1 rounded-md border border-[var(--cr-border)] bg-[var(--harvest-canvas)] px-2 font-semibold text-[var(--harvest-ink)] disabled:opacity-40 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Undo</span>
              </button>
              <button
                type="button"
                disabled={draftCoords.length < 3 || isLoading || Boolean(loadError)}
                onClick={handleFinishDraw}
                className="inline-flex min-h-8 items-center gap-1 rounded-md bg-[var(--harvest-primary-solid)] px-3 font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] disabled:opacity-40 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Finish polygon</span>
              </button>
              <button
                type="button"
                onClick={handleCancelDraw}
                className="inline-flex min-h-8 items-center rounded-md px-2 font-semibold text-[var(--harvest-muted)] hover:text-[var(--harvest-ink)] cursor-pointer"
              >
                Cancel
              </button>
              {draftError && <p role="alert" className="w-full text-rose-700 dark:text-rose-300">{draftError}</p>}
            </div>
          )}

          {/* Empty project overlay */}
          {!isLoading && !loadError && fields.length === 0 && !isDrawing && (
            <div className="pointer-events-none absolute inset-0 z-[400] flex items-center justify-center p-4">
              <div className="pointer-events-auto max-w-sm rounded-2xl border border-[var(--cr-border)] bg-[var(--harvest-surface)]/95 px-5 py-4 text-center shadow-xl backdrop-blur-xs space-y-2.5">
                <div className="mx-auto grid size-10 place-items-center rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300">
                  <Sprout className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="text-sm font-bold text-[var(--harvest-ink)]">
                  {isReadOnly ? 'No planting fields yet.' : 'No planting fields yet. Draw a field to start.'}
                </p>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setIsDrawing(true)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--harvest-primary-solid)] px-3.5 text-xs font-semibold text-[var(--harvest-on-primary)] hover:bg-[var(--harvest-primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Draw field</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Search label chip */}
          {searchedPin && !isSearchPopupOpen && !isDrawing && (
            <button
              ref={searchChipRef}
              type="button"
              style={{ visibility: 'hidden' }}
              onClick={() => setIsSearchPopupOpen(true)}
              className="cane-search-label-pill absolute z-[415] flex max-w-[min(20rem,calc(100%-1.5rem))] -translate-x-1/2 -translate-y-full items-center gap-1 rounded-md px-2 py-1 text-left text-[10.5px] font-semibold leading-tight data-[below=true]:translate-y-0 cursor-pointer"
            >
              {searchedPin.label && (
                <>
                  <span className="max-w-[10rem] truncate">{searchedPin.label}</span>
                  <span aria-hidden="true" className="opacity-55">·</span>
                </>
              )}
              <span className="shrink-0 font-mono">{searchedPin.coordDisplay}</span>
            </button>
          )}

          {/* Search pin info card */}
          {searchedPin && isSearchPopupOpen && !isDrawing && (
            <div
              ref={searchPopupRef}
              role="dialog"
              aria-label="Search pin details"
              style={{ visibility: 'hidden' }}
              className="group absolute z-[420] w-max max-w-[min(20rem,calc(100%-1rem))] -translate-x-1/2 -translate-y-full rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)] px-3 py-2.5 text-xs text-[var(--harvest-ink)] shadow-xl data-[below=true]:translate-y-0"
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
            </div>
          )}

          {/* Planting Age Legend (bottom-right, collapsed by default, matching Status Legend style) */}
          <div className="absolute bottom-24 right-3 z-[410] flex flex-col items-end gap-1.5">
            {isLegendOpen && (
              <div
                role="region"
                aria-label="Planting age legend"
                className="w-48 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)]/95 p-2.5 text-xs shadow-lg backdrop-blur-xs space-y-1.5"
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--harvest-muted)]">
                  Planting age
                </div>
                {PLANTING_AGE_BANDS.map((band) => (
                  <div key={band.key} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`size-2.5 shrink-0 rounded-full ${band.dotClass}`}
                      />
                      <span className="truncate font-medium text-[var(--harvest-ink)]">
                        {band.label}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-[var(--harvest-muted)]">
                      {ageBandCounts[band.key] || 0}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setIsLegendOpen((prev) => !prev)}
              aria-expanded={isLegendOpen}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)]/95 px-3 text-xs font-semibold text-[var(--harvest-ink)] shadow-md backdrop-blur-xs hover:bg-[var(--harvest-track)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--harvest-focus)] cursor-pointer"
            >
              <Layers className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              <span>Planting age</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--harvest-muted)] motion-safe:transition-transform ${isLegendOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </div>
    </main>
  );
});

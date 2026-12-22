import { getLotStorageScope } from './services/lotStorage.js';
import React, { lazy, Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Eraser, RotateCcw, X } from 'lucide-react';
import {
  evaluateLotMetrics,
  calculatePolygonAreaHa,
  computeCentroidLatLng,
  describeHarvestPlan,
  getHarvestDay,
  getKpiStatusBucket,
  getLotHarvestEntries,
} from './utils/caneCalculations';
import {
  fetchAllLots,
  createFarmLot,
  getFarmLotCreateMetadata,
  updateLotDetails,
  deleteFarmLot,
  updateLotBoundary,
  updateLotDispatch,
  mergeLotDispatch,
  loadCachedLots,
  saveCachedLots,
  getPendingOperations as readPendingOperations,
  savePendingOperations as writePendingOperations,
  enqueuePendingOperation as appendPendingOperation,
  replayPendingOperations,
  getSavedMultiPolygonsMap,
  saveMultiPolygonsForLot,
  getAbsorbedLotIds,
  markLotsAbsorbed,
  hasLotCuts,
  mergeFarmLotsWithCuts,
} from './services/lotService';
import Navbar from './components/Navbar';
import ErrorBoundary from './components/ErrorBoundary';
import { MapViewSkeleton } from './components/Skeleton.jsx';
import KpiStrip from './components/KpiStrip';
import FilterToolbar from './components/FilterToolbar';
import PlanterTableView from './components/PlanterTableView';
import PlanterAnalytics from './components/PlanterAnalytics';
import LotInspectorDrawer from './components/LotInspectorDrawer';
import { classifyPendingError } from './utils/pendingSync.js';
import { sendToTerminal } from './utils/terminalLogger.js';
import { SetHarvestDateModal, RegisterLotModal } from './components/Modals';
import MapActionBar, { CountChip } from './components/MapActionBar.jsx';
import DrivePhotosModal from './components/DrivePhotosModal.jsx';
import { useConfirm } from './components/ConfirmDialog.jsx';
import useDrivePhotos from './hooks/useDrivePhotos.js';
import { useLotsRealtime } from './hooks/useLotsRealtime.js';
import { usePlantingRealtime } from './hooks/usePlantingRealtime.js';
import { canAccessPlantingProjects } from './utils/plantingAccess.js';
import {
  HARVEST_PROJECT_ID,
  listProjects as listPlantingProjects,
  createProject as createPlantingProject,
  renameProject as renamePlantingProject,
  archiveProject as archivePlantingProject,
  listFields as listPlantingFields,
  createField as createPlantingField,
  updateField as updatePlantingField,
  deleteField as deletePlantingField,
  mergeFields as mergePlantingFields,
  unmergeField as unmergePlantingField,
  splitField as splitPlantingField,
  applyFieldCut as applyPlantingFieldCut,
  resetFieldCut as resetPlantingFieldCut,
  createFieldsBatch as createPlantingFieldsBatch,
  loadSavedActiveProjectId,
  saveActiveProjectId,
  loadCachedPlantingProjects,
  saveCachedPlantingProjects,
  loadCachedPlantingFields,
  saveCachedPlantingFields,
} from './services/plantingService.js';
import { evaluatePlantingField } from './utils/plantingCalculations.js';
import useMobileScroll from './utils/useMobileScroll.js';
const loadParcelMap = () => import('./components/ParcelMapView.jsx');
const loadPlantingMap = () => import('./components/PlantingMapView.jsx');
const loadPlantingPanel = () => import('./components/PlantingProjectPanel.jsx');
const loadNewMapProjectDialog = () => import('./components/NewMapProjectDialog.jsx');
const loadPlantingFieldRegisterDialog = () => import('./components/PlantingFieldRegisterDialog.jsx');
const loadGisTools = () => import('./components/GisAdvancedTools.jsx');
const ParcelMapView = lazy(loadParcelMap);
const PlantingMapView = lazy(loadPlantingMap);
const PlantingProjectPanel = lazy(loadPlantingPanel);
const NewMapProjectDialog = lazy(loadNewMapProjectDialog);
const PlantingFieldRegisterDialog = lazy(loadPlantingFieldRegisterDialog);
const GisAdvancedTools = lazy(loadGisTools);
const EMPTY_MAP_LOTS = [];

function MapLoadBoundary({ children, toolsOnly = false, onErrorChange }) {
  return (
    <ErrorBoundary
      onErrorChange={onErrorChange}
      fallback={({ error, componentStack, resetError }) => (
        <div
          role="alert"
          className={
            'flex max-w-lg flex-col items-center justify-center gap-3 border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 ' +
            (toolsOnly ? 'border-t' : 'm-auto rounded-xl border shadow-sm')
          }
        >
          <div className="flex flex-wrap items-center justify-center gap-3">
            <p className="font-semibold">
              {toolsOnly ? 'The advanced map tools couldn’t load.' : 'The map couldn’t load.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={resetError}
                className="min-h-10 rounded-md border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-10 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-emerald-50 hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500"
              >
                Reload app
              </button>
            </div>
          </div>
          {import.meta.env?.DEV && error && (
            <details className="w-full rounded-lg border border-slate-200 bg-slate-100 p-2.5 text-left text-xs dark:border-slate-700 dark:bg-slate-800">
              <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                Details
              </summary>
              <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-rose-700 dark:text-rose-300">
                {error?.message || String(error)}
                {componentStack ? `\n${componentStack}` : ''}
              </pre>
            </details>
          )}
        </div>
      )}
    >
      <Suspense fallback={toolsOnly ? null : <MapViewSkeleton />}>
        {children}
      </Suspense>
    </ErrorBoundary>
  );
}

export default function App({ session, user, isReadOnly = false }) {
  const [storageScope] = useState(getLotStorageScope);
  const getPendingOperations = useCallback(() => readPendingOperations(storageScope), [storageScope]);
  const savePendingOperations = (ops) => writePendingOperations(ops, storageScope);
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const stored = localStorage.getItem('caneready_theme');
      if (stored === 'dark' || stored === 'light') return stored === 'dark';
    } catch {}
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  });

  const [rawLots, setRawLots] = useState(() => loadCachedLots({ includeGeometry: false }).lots);
  const rawLotsRef = useRef(rawLots);
  rawLotsRef.current = rawLots;
  const drawerEditingLotIdRef = useRef(null);
  const handleDrawerEditingChange = useCallback((lotId) => {
    drawerEditingLotIdRef.current = lotId ? String(lotId) : null;
  }, []);
  const editingContextRef = useRef({
    scheduleModalLotId: null,
    isSplittingPlot: false,
    gisSelectedLotId: null,
    isMerging: false,
    mergeSelectedIds: [],
  });
  const getEditingLotIds = useCallback(() => {
    const ids = new Set();
    if (drawerEditingLotIdRef.current) ids.add(drawerEditingLotIdRef.current);
    const ctx = editingContextRef.current;
    if (ctx.scheduleModalLotId) ids.add(String(ctx.scheduleModalLotId));
    if (ctx.isSplittingPlot && ctx.gisSelectedLotId) ids.add(String(ctx.gisSelectedLotId));
    if (ctx.isMerging && Array.isArray(ctx.mergeSelectedIds)) {
      for (const id of ctx.mergeSelectedIds) {
        if (id) ids.add(String(id));
      }
    }
    return ids;
  }, []);
  const [harvestDay, setHarvestDay] = useState(() => getHarvestDay());
  const enqueuePendingOperation = (op) => appendPendingOperation({
    ...op,
    expectedVersion: rawLots.find((lot) => String(lot.id) === String(op.lotId))?.rowVersion,
  }, storageScope);
  const [hasGeometry, setHasGeometry] = useState(false);
  const geometryRequested = useRef(false);
  const geometryReady = useRef(false);
  const lotSync = useRef(null);
  const markLocalWriteRef = useRef(null);
  const canCacheLots = useRef(false);
  const [isLoading, setIsLoading] = useState(true);
  const [dataSource, setDataSource] = useState('Connecting...');
  const [isOnline, setIsOnline] = useState(false);
  const [pendingOps, setPendingOps] = useState(() => getPendingOperations());
  const [toast, setToast] = useState(null);
  const [isToastLeaving, setIsToastLeaving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [cityFilter, setCityFilter] = useState('ALL');
  const [associationFilter, setAssociationFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('harvestDate');
  const [harvestViewMode, setHarvestViewMode] = useState('table');
  const [plantingViewMode, setPlantingViewMode] = useState('map');
  const [density, setDensity] = useState('compact');
  const [pageSize, setPageSize] = useState(null);
  const [isMergeMode, setIsMergeMode] = useState(false);
  const [isSplittingPlot, setIsSplittingPlot] = useState(false);
  const [isCuttingHole, setIsCuttingHole] = useState(false);
  const [hasMapError, setHasMapError] = useState(false);
  const [mergeSelectedIds, setMergeSelectedIds] = useState([]);
  const [mergePrimaryId, setMergePrimaryId] = useState('');
  const [isMerging, setIsMerging] = useState(false);
  // Once the map tab has been opened it stays mounted (just hidden) so switching tabs
  // never rebuilds the map, reloads tiles, or re-parses a big KML layer.
  const [hasOpenedMap, setHasOpenedMap] = useState(false);

  const [selectedLotId, setSelectedLotId] = useState(null);
  const openLotRequest = useRef(0);
  const [mapFocusedLotId, setMapFocusedLotId] = useState(null);
  const [openDrawerInEditMode, setOpenDrawerInEditMode] = useState(false);
  const [drawerInitialTab, setDrawerInitialTab] = useState('overview');

  const [scheduleModalLotId, setScheduleModalLotId] = useState(null);
  const [isNewLotModalOpen, setIsNewLotModalOpen] = useState(false);
  const [savedRegistrationLot, setSavedRegistrationLot] = useState(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const exportAllowed = useRef(!isReadOnly);
  const [pendingPolygonCoords, setPendingPolygonCoords] = useState(null);
  const [pendingPolygonAreaHa, setPendingPolygonAreaHa] = useState(null);
  const [pendingPolygonLat, setPendingPolygonLat] = useState(null);
  const [pendingPolygonLng, setPendingPolygonLng] = useState(null);

  const showToast = useCallback((type, title, message) => {
    if (/Harvest Reminder|bell icon/i.test(String(title || '') + ' ' + String(message || ''))) {
      return;
    }
    setIsToastLeaving(false);
    setToast({ id: Date.now(), type, title, message });
  }, []);

  const notifyReadOnly = useCallback(() => {
    showToast(
      'warning',
      'Read-Only Account',
      'This account can view and export data, but cannot make edits.'
    );
  }, [showToast]);

  useEffect(() => {
    if (!toast) return;
    const fadeTimer = setTimeout(() => setIsToastLeaving(true), 3800);
    const removeTimer = setTimeout(() => {
      setToast(null);
      setIsToastLeaving(false);
    }, 4300);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(removeTimer);
    };
  }, [toast]);

  useEffect(() => {
    const rootEl = document.documentElement;
    rootEl.classList.toggle('dark', darkMode);
    rootEl.style.colorScheme = darkMode ? 'dark' : 'light';
    let meta = document.querySelector('meta[name="color-scheme"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'color-scheme';
      document.head.appendChild(meta);
    }
    try {
      const stored = localStorage.getItem('caneready_theme');
      meta.content = stored === 'dark' || stored === 'light' ? stored : 'light dark';
    } catch {
      meta.content = darkMode ? 'dark' : 'light';
    }
  }, [darkMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mql = window.matchMedia?.('(prefers-color-scheme: dark)');
    const handleMediaChange = (event) => {
      try {
        const stored = localStorage.getItem('caneready_theme');
        if (stored === 'dark' || stored === 'light') return;
      } catch {}
      setDarkMode(event.matches);
    };
    const handleStorage = (event) => {
      if (event.key !== 'caneready_theme') return;
      if (event.newValue === 'dark' || event.newValue === 'light') {
        setDarkMode(event.newValue === 'dark');
      } else {
        setDarkMode(Boolean(mql?.matches));
      }
    };
    mql?.addEventListener?.('change', handleMediaChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      mql?.removeEventListener?.('change', handleMediaChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Toggle with View Transitions API for a smooth GPU-composited cross-fade.
  // Falls back to instant switch on browsers without support.
  const toggleDarkMode = useCallback(() => {
    const applyTheme = () =>
      setDarkMode((prev) => {
        const next = !prev;
        const systemDark =
          typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
        try {
          if (next === systemDark) {
            localStorage.removeItem('caneready_theme');
          } else {
            localStorage.setItem('caneready_theme', next ? 'dark' : 'light');
          }
        } catch {}
        return next;
      });

    if (document.startViewTransition) {
      document.startViewTransition(applyTheme);
    } else {
      applyTheme();
    }
  }, []);

  const syncLots = useCallback(() => {
    if (storageScope !== getLotStorageScope()) return Promise.resolve({ hasGeometry: false });
    if (lotSync.current) return lotSync.current.promise;

    const includeGeometry = geometryRequested.current;
    setIsLoading(true);
    setDataSource('Syncing...');

    const promise = (async () => {
      const queuedBeforeReplay = !isReadOnly ? getPendingOperations() : [];
      if (!isReadOnly && queuedBeforeReplay.length > 0) {
        markLocalWriteRef.current?.(queuedBeforeReplay.map((op) => op.lotId));
        await replayPendingOperations(storageScope);
        setPendingOps(getPendingOperations());
      }

      if (storageScope !== getLotStorageScope()) return { hasGeometry: false };
      const result = await fetchAllLots({ includeGeometry });
      if (storageScope !== getLotStorageScope()) return { hasGeometry: false };
      geometryReady.current = result.hasGeometry;
      canCacheLots.current = result.canCache !== false;
      setHasGeometry(result.hasGeometry);
      setRawLots(result.lots);
      const remaining = getPendingOperations();
      setPendingOps(remaining);
      setDataSource(
        !isReadOnly && remaining.length > 0
          ? `${result.source} (${remaining.length} pending)`
          : result.source
      );
      setIsOnline(Boolean(result.online));
      return result;
    })().catch((error) => {
      setDataSource('Sync failed');
      setIsOnline(false);
      showToast('error', 'Could Not Sync Lots', error.message);
      return { hasGeometry: geometryReady.current };
    }).finally(() => {
      lotSync.current = null;
      setIsLoading(false);
    });

    lotSync.current = { includeGeometry, promise };
    return promise;
  }, [showToast, isReadOnly, storageScope, getPendingOperations]);

  const ensureLotGeometry = useCallback(async () => {
    geometryRequested.current = true;
    const active = lotSync.current;
    if (active) {
      const result = await active.promise;
      if (active.includeGeometry || result.hasGeometry) return result;
    }
    if (geometryReady.current) return { hasGeometry: true };
    return syncLots();
  }, [syncLots]);

  useEffect(() => {
    syncLots();
  }, [syncLots]);

  useEffect(() => {
    const refreshDay = () => setHarvestDay(getHarvestDay());
    const timer = window.setInterval(refreshDay, 30_000);
    document.addEventListener('visibilitychange', refreshDay);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshDay);
    };
  }, []);

  useEffect(() => {
    const handleBrowserOnline = () => {
      syncLots();
    };
    window.addEventListener('online', handleBrowserOnline);
    return () => window.removeEventListener('online', handleBrowserOnline);
  }, [syncLots]);

  const savedLotVersions = useMemo(() => JSON.stringify(rawLots.filter((lot) => lot.rowVersion).map((lot) => [lot.id, lot.rowVersion])), [rawLots]);
  const previousSavedVersions = useRef(savedLotVersions);
  useEffect(() => {
    if (isLoading || savedLotVersions === previousSavedVersions.current) return;
    const previous = new Map(JSON.parse(previousSavedVersions.current));
    previousSavedVersions.current = savedLotVersions;
    if (!JSON.parse(savedLotVersions).some(([id, version]) => previous.get(id) !== version)) return;
    if (isReadOnly || storageScope !== getLotStorageScope() || !getPendingOperations().some((op) =>
      !op.needsReview && (!op.lastError || classifyPendingError(op.lastError) === 'retry'))) return;
    let active = true;
    replayPendingOperations(storageScope).then((result) => {
      if (!active || storageScope !== getLotStorageScope()) return;
      setPendingOps(getPendingOperations());
      if (result.replayed > 0) void syncLots();
    }).catch((error) => sendToTerminal('ERROR', 'PendingSync', error.message));
    return () => { active = false; };
  }, [savedLotVersions, isLoading, isReadOnly, storageScope, getPendingOperations, syncLots]);

  useEffect(() => {
    if (storageScope !== getLotStorageScope() || isLoading || !canCacheLots.current) return;

    let saved = false;
    const saveSnapshot = () => {
      if (saved || storageScope !== getLotStorageScope()) return;
      saved = true;
      saveCachedLots(rawLots, { includeGeometry: hasGeometry });
    };
    const scheduleIdle = typeof window.requestIdleCallback === 'function';
    const job = scheduleIdle
      ? window.requestIdleCallback(saveSnapshot, { timeout: 1500 })
      : window.setTimeout(saveSnapshot, 250);
    window.addEventListener('pagehide', saveSnapshot);
    return () => {
      if (scheduleIdle) window.cancelIdleCallback(job);
      else window.clearTimeout(job);
      window.removeEventListener('pagehide', saveSnapshot);
    };
  }, [rawLots, hasGeometry, isLoading, storageScope]);

  useEffect(() => {
    if (/\d+\.\d/.test(searchQuery)) void ensureLotGeometry();
  }, [searchQuery, ensureLotGeometry]);

  useEffect(() => {
    exportAllowed.current = !isReadOnly;
    return () => { exportAllowed.current = false; };
  }, [isReadOnly]);

  const pendingLotIds = useMemo(
    () => new Set(pendingOps.map((op) => op.lotId)),
    [pendingOps]
  );

  const evaluateLots = useCallback((lots) => {
    const referenceDate = new Date(`${harvestDay}T12:00:00+08:00`);
    // Read localStorage once per recompute, not once per lot.
    const absorbedIds = getAbsorbedLotIds();
    const multiMap = getSavedMultiPolygonsMap();

    return lots
      .filter((lot) => !absorbedIds.has(String(lot.id)))
      .map((lot) => {
        const normalizedAssoc =
          String(lot.association || '').toLowerCase() === 'independent'
            ? 'Private'
            : lot.association || 'APSSI';

        const savedMulti =
          (Array.isArray(lot.multiCoordinates) && lot.multiCoordinates.length > 1
            ? lot.multiCoordinates
            : null) ||
          (Array.isArray(lot.label_pos?.multiCoordinates) &&
          lot.label_pos.multiCoordinates.length > 1
            ? lot.label_pos.multiCoordinates
            : null) ||
          (Array.isArray(lot.dispatch?.multiCoordinates) &&
          lot.dispatch.multiCoordinates.length > 1
            ? lot.dispatch.multiCoordinates
            : null) ||
          (!lot.cutGeometry && Array.isArray(multiMap[lot.id]) && multiMap[lot.id].length > 1
            ? multiMap[lot.id]
            : null);

        return {
          ...evaluateLotMetrics({ ...lot, association: normalizedAssoc }, referenceDate),
          association: normalizedAssoc,
          multiCoordinates: savedMulti,
          parcelCount: savedMulti ? savedMulti.length : 1,
          pendingSync: Boolean(lot.pendingSync || pendingLotIds.has(lot.id)),
        };
      });
  }, [pendingLotIds, harvestDay]);

  const evaluatedLots = useMemo(() => evaluateLots(rawLots), [evaluateLots, rawLots]);

  const cities = useMemo(
    () => Array.from(new Set(evaluatedLots.map((l) => l.city).filter(Boolean))),
    [evaluatedLots]
  );

  const associations = useMemo(
    () =>
      Array.from(new Set(evaluatedLots.map((l) => l.association).filter(Boolean))),
    [evaluatedLots]
  );

  const filterLots = useCallback((lots) => {
    const q = searchQuery.toLowerCase();
    return lots
      .filter((lot) => {
        const matchesStatus = statusFilter === 'ALL' || getKpiStatusBucket(lot) === statusFilter;
        const matchesCity = cityFilter === 'ALL' || lot.city === cityFilter;
        const matchesAssoc =
          associationFilter === 'ALL' || lot.association === associationFilter;
        const matchesQuery =
          !q ||
          lot.id.toLowerCase().includes(q) ||
          lot.planter.toLowerCase().includes(q) ||
          String(lot.contactNumber || '').toLowerCase().includes(q) ||
          String(lot.association || '').toLowerCase().includes(q) ||
          lot.hacienda.toLowerCase().includes(q) ||
          String(lot.barangay || '').toLowerCase().includes(q) ||
          String(lot.city || '').toLowerCase().includes(q) ||
          lot.coordText.toLowerCase().includes(q);

        return matchesStatus && matchesCity && matchesAssoc && matchesQuery;
      })
      .sort((a, b) => {
        if (sortBy === 'harvestDate') {
          const dA = a.plannedHarvestDate || '9999-12-31';
          const dB = b.plannedHarvestDate || '9999-12-31';
          if (dA !== dB) return dA.localeCompare(dB);
          return b.areaHa - a.areaHa;
        }
        if (sortBy === 'area') return b.areaHa - a.areaHa;
        if (sortBy === 'planter') return a.planter.localeCompare(b.planter);
        if (sortBy === 'city') return String(a.city).localeCompare(String(b.city));
        return 0;
      });
  }, [
    statusFilter,
    cityFilter,
    associationFilter,
    searchQuery,
    sortBy,
  ]);

  const filteredLots = useMemo(() => filterLots(evaluatedLots), [filterLots, evaluatedLots]);

  const selectedLot = useMemo(
    () => evaluatedLots.find((l) => l.id === selectedLotId) || null,
    [evaluatedLots, selectedLotId]
  );

  // Lot the GIS toolbar acts on: the one clicked on the map, else the one open in the drawer.
  const gisSelectedLot = useMemo(
    () =>
      (mapFocusedLotId && evaluatedLots.find((l) => l.id === mapFocusedLotId)) || selectedLot,
    [evaluatedLots, mapFocusedLotId, selectedLot]
  );

  const scheduleModalLot = useMemo(
    () => evaluatedLots.find((l) => l.id === scheduleModalLotId) || null,
    [evaluatedLots, scheduleModalLotId]
  );

  editingContextRef.current = {
    scheduleModalLotId,
    isSplittingPlot,
    gisSelectedLotId: gisSelectedLot?.id ?? null,
    isMerging,
    mergeSelectedIds,
  };

  const {
    status: liveStatus,
    retry: handleRetryLive,
    markLocalWrite,
    subscribeRemoteFlash,
  } = useLotsRealtime({
    enabled: Boolean(session?.user?.id),
    userId: session?.user?.id ?? null,
    storageScope,
    rawLotsRef,
    includeGeometryRef: geometryReady,
    getEditingLotIds,
    setRawLots,
    onRemoteApplied: () => setIsOnline(true),
    onRetrySync: syncLots,
  });
  markLocalWriteRef.current = markLocalWrite;

  // ---- Planting Projects data layer (isolated from harvest lots) ----------------
  const canUsePlantingProjects = canAccessPlantingProjects({ isReadOnly });
  const currentUserId = session?.user?.id ?? user?.id ?? null;
  const [plantingProjects, setPlantingProjects] = useState(() =>
    canUsePlantingProjects ? loadCachedPlantingProjects(currentUserId) : []
  );
  const [isLoadingPlantingProjects, setIsLoadingPlantingProjects] = useState(false);
  const [plantingProjectsError, setPlantingProjectsError] = useState('');
  const [activeProjectId, setActiveProjectIdState] = useState(() =>
    canUsePlantingProjects ? loadSavedActiveProjectId(currentUserId) : HARVEST_PROJECT_ID
  );
  const activeProjectIdRef = useRef(activeProjectId);
  activeProjectIdRef.current = activeProjectId;
  const [plantingFieldState, setPlantingFieldState] = useState(null);
  const currentFieldState = plantingFieldState?.projectId === activeProjectId ? plantingFieldState : null;
  const plantingFields = useMemo(() => currentFieldState?.fields ?? [], [currentFieldState?.fields]);
  const isLoadingPlantingFields = Boolean(activeProjectId && (currentFieldState?.isLoading ?? true));
  const plantingFieldsError = currentFieldState?.error || '';
  const setPlantingFields = useCallback((update) => {
    setPlantingFieldState((prev) => {
      if (!prev || prev.projectId !== activeProjectId) return prev;
      const fields = update(prev.fields);
      return fields === prev.fields ? prev : { ...prev, fields };
    });
  }, [activeProjectId]);
  const [showArchivedProjects, setShowArchivedProjects] = useState(false);
  const showArchivedProjectsRef = useRef(showArchivedProjects);
  showArchivedProjectsRef.current = showArchivedProjects;
  const [projectDialogState, setProjectDialogState] = useState(null);
  const mapViewGetterRef = useRef(null);
  const plantingMapViewGetterRef = useRef(null);
  const { confirm: confirmProjectAction, confirmDialog: projectConfirmDialog } = useConfirm();
  const plantingFieldsRef = useRef(plantingFields);
  plantingFieldsRef.current = plantingFields;
  const plantingFieldsLoadSeqRef = useRef(0);
  const plantingProjectsLoadSeqRef = useRef(0);
  const plantingDraftRef = useRef(false);
  const savingPlantingFieldRef = useRef(false);
  const handlePlantingDraftChange = useCallback((hasDraft) => {
    plantingDraftRef.current = hasDraft;
  }, []);
  const editingPlantingFieldIdRef = useRef(null);
  const getEditingPlantingFieldIds = useCallback(() => {
    const ids = new Set();
    if (editingPlantingFieldIdRef.current) ids.add(String(editingPlantingFieldIdRef.current));
    return ids;
  }, []);

  const setActiveProjectId = useCallback(
    (nextProjectId) => {
      const normalized = nextProjectId ? String(nextProjectId) : HARVEST_PROJECT_ID;
      activeProjectIdRef.current = normalized;
      setActiveProjectIdState(normalized);
      saveActiveProjectId(currentUserId, normalized);
    },
    [currentUserId]
  );

  const loadPlantingProjects = useCallback(
    async (includeArchived = false) => {
      if (!currentUserId || !canUsePlantingProjects) return;
      const seq = ++plantingProjectsLoadSeqRef.current;
      setIsLoadingPlantingProjects(true);
      setPlantingProjectsError('');
      const result = await listPlantingProjects({ includeArchived });
      if (seq !== plantingProjectsLoadSeqRef.current) return;
      if (!result.ok) {
        setPlantingProjectsError(result.error || 'Could not load planting projects.');
        setIsLoadingPlantingProjects(false);
        return;
      }
      setPlantingProjects(result.projects);
      const activeOnly = result.projects.filter((project) => !project.archivedAt);
      saveCachedPlantingProjects(currentUserId, activeOnly);
      setActiveProjectIdState((prev) => {
        if (!prev) return HARVEST_PROJECT_ID;
        const stillActive = activeOnly.some((project) => String(project.id) === String(prev));
        if (stillActive) return prev;
        saveActiveProjectId(currentUserId, HARVEST_PROJECT_ID);
        return HARVEST_PROJECT_ID;
      });
      setIsLoadingPlantingProjects(false);
    },
    [currentUserId, canUsePlantingProjects]
  );

  useEffect(() => {
    if (!canUsePlantingProjects) return;
    void loadPlantingProjects(showArchivedProjects);
  }, [canUsePlantingProjects, loadPlantingProjects, showArchivedProjects]);

  const reloadPlantingFields = useCallback(async () => {
    const seq = ++plantingFieldsLoadSeqRef.current;
    if (!currentUserId || !canUsePlantingProjects || !activeProjectId) {
      setPlantingFieldState(null);
      return;
    }
    const targetProjectId = activeProjectId;
    const cachedFields = loadCachedPlantingFields(currentUserId, targetProjectId);
    setPlantingFieldState((prev) => ({
      projectId: targetProjectId,
      fields: prev?.projectId === targetProjectId ? prev.fields : cachedFields,
      isLoading: true,
      error: '',
    }));
    const result = await listPlantingFields(targetProjectId);
    if (seq !== plantingFieldsLoadSeqRef.current) return;
    setPlantingFieldState((prev) => {
      if (prev?.projectId !== targetProjectId) return prev;
      return {
        ...prev,
        fields: result.ok ? result.fields : prev.fields,
        isLoading: false,
        error: result.ok ? '' : result.error || 'Could not load planting fields.',
      };
    });
  }, [currentUserId, canUsePlantingProjects, activeProjectId]);

  useEffect(() => {
    if (!canUsePlantingProjects) return;
    void reloadPlantingFields();
  }, [canUsePlantingProjects, reloadPlantingFields]);

  useEffect(() => {
    if (!currentUserId || !canUsePlantingProjects || !currentFieldState || isLoadingPlantingFields || plantingFieldsError) return;
    saveCachedPlantingFields(currentUserId, activeProjectId, plantingFields);
  }, [currentUserId, canUsePlantingProjects, activeProjectId, currentFieldState, isLoadingPlantingFields, plantingFields, plantingFieldsError]);

  const plantingRealtime = usePlantingRealtime({
    enabled: Boolean(currentUserId && canUsePlantingProjects && activeProjectId),
    userId: currentUserId,
    projectId: activeProjectId,
    fieldsRef: plantingFieldsRef,
    getEditingFieldIds: getEditingPlantingFieldIds,
    setFields: setPlantingFields,
    onRetrySync: reloadPlantingFields,
  });

  const activePlantingProject = useMemo(
    () =>
      activeProjectId
        ? plantingProjects.find(
            (project) => String(project.id) === String(activeProjectId) && !project.archivedAt
          ) || null
        : null,
    [activeProjectId, plantingProjects]
  );

  const evaluatedPlantingFields = useMemo(
    () => plantingFields.map((field) => evaluatePlantingField(field)),
    [plantingFields]
  );

  const isPlantingProjectActive = Boolean(canUsePlantingProjects && activeProjectId && activePlantingProject);
  const viewMode = isPlantingProjectActive ? plantingViewMode : harvestViewMode;
  const [pendingPlantingPolygon, setPendingPlantingPolygon] = useState(null);
  const [editingPlantingField, setEditingPlantingField] = useState(null);
  const [locatePlantingField, setLocatePlantingField] = useState(null);
  editingPlantingFieldIdRef.current = editingPlantingField?.id ?? null;
  const handleStartRegisterPlantingField = useCallback((boundary) => {
    setEditingPlantingField(null);
    setPendingPlantingPolygon({
      ...boundary,
      projectId: activeProjectId,
      fieldId: globalThis.crypto?.randomUUID?.(),
    });
  }, [activeProjectId]);
  const handleStartEditPlantingField = useCallback((field) => {
    if (!field) return;
    setPendingPlantingPolygon(null);
    setEditingPlantingField(field);
  }, []);
  const handleLocatePlantingField = useCallback((field) => {
    if (!field?.id) return;
    setPlantingViewMode('map');
    setLocatePlantingField({ fieldId: field.id, nonce: Date.now() });
  }, []);
  const handleConsumeLocatePlantingField = useCallback((nonce) => {
    setLocatePlantingField((prev) => (!prev || (nonce && prev.nonce !== nonce) ? prev : null));
  }, []);
  const activePlantingProjectsOnly = useMemo(
    () => plantingProjects.filter((project) => !project.archivedAt),
    [plantingProjects]
  );

  // Read-only suggestions for Register Planting Field dialog (never mutates harvest lots)
  const harvestPlanterSuggestions = useMemo(() => {
    const names = new Set();
    for (const lot of evaluatedLots) {
      const n = String(lot?.planter || '').trim();
      if (n) names.add(n);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [evaluatedLots]);

  const projectVarietySuggestions = useMemo(() => {
    const vars = new Set();
    for (const field of evaluatedPlantingFields) {
      const v = String(field?.variety || '').trim();
      if (v) vars.add(v);
    }
    return Array.from(vars).sort((a, b) => a.localeCompare(b));
  }, [evaluatedPlantingFields]);

  const confirmProjectSwitch = useCallback(
    async () => {
      if (savingPlantingFieldRef.current) return false;
      const hasUnsavedEdits = Boolean(
        drawerEditingLotIdRef.current ||
          scheduleModalLotId ||
          isSplittingPlot ||
          isCuttingHole ||
          isNewLotModalOpen ||
          isMergeMode
      );
      const hasPendingLots = !isReadOnly && pendingOps.length > 0;

      if (!activeProjectId && (hasUnsavedEdits || hasPendingLots)) {
        const reasons = [];
        if (hasUnsavedEdits) reasons.push('you have unsaved edits open');
        if (hasPendingLots) {
          reasons.push(
            `${pendingOps.length} pending lot ${pendingOps.length === 1 ? 'change is' : 'changes are'} waiting to sync`
          );
        }
        return confirmProjectAction({
          title: 'Switch map project?',
          description: `Before switching, note that ${reasons.join(' and ')}. Switching closes any open harvest edits.`,
          confirmLabel: 'Switch project',
          cancelLabel: 'Stay here',
        });
      }
      if (activeProjectId && (pendingPlantingPolygon || plantingDraftRef.current)) {
        return confirmProjectAction({
          title: 'Discard unsaved planting field?',
          description: 'Switching projects will discard the unsaved field boundary.',
          confirmLabel: 'Switch project',
          cancelLabel: 'Stay here',
        });
      }
      return true;
    },
    [
      activeProjectId,
      scheduleModalLotId,
      isSplittingPlot,
      isCuttingHole,
      isNewLotModalOpen,
      isMergeMode,
      isReadOnly,
      pendingOps.length,
      pendingPlantingPolygon,
      confirmProjectAction,
    ]
  );

  const switchProject = useCallback((nextProjectId) => {
    setSelectedLotId(null);
    setOpenDrawerInEditMode(false);
    setScheduleModalLotId(null);
    setIsNewLotModalOpen(false);
    setIsMergeMode(false);
    setMergeSelectedIds([]);
    setMergePrimaryId('');
    setPendingPlantingPolygon(null);
    setLocatePlantingField(null);
    setPlantingViewMode('map');
    setActiveProjectId(nextProjectId);
  }, [setActiveProjectId]);

  const handleSelectProject = useCallback(async (nextProjectId) => {
    const normalizedNext = nextProjectId ? String(nextProjectId) : HARVEST_PROJECT_ID;
    if (normalizedNext === activeProjectId) return;
    if (await confirmProjectSwitch()) switchProject(normalizedNext);
  }, [activeProjectId, confirmProjectSwitch, switchProject]);

  const handleOpenNewProject = useCallback(async () => {
    if (isReadOnly) {
      notifyReadOnly();
      return;
    }
    if (!(await confirmProjectSwitch())) return;
    const currentMapView = activeProjectId
      ? plantingMapViewGetterRef.current?.()
      : mapViewGetterRef.current?.();
    setProjectDialogState({ mode: 'create', currentMapView });
  }, [activeProjectId, isReadOnly, notifyReadOnly, confirmProjectSwitch]);

  const handleOpenRenameProject = useCallback(
    (project) => {
      if (isReadOnly || !project) return;
      setProjectDialogState({ mode: 'rename', project });
    },
    [isReadOnly]
  );

  const handleSubmitProjectDialog = useCallback(
    async ({ name, description, settings }) => {
      if (isReadOnly) return { ok: false, error: 'Read-only account.' };
      if (projectDialogState?.mode === 'rename' && projectDialogState.project) {
        const res = await renamePlantingProject(projectDialogState.project.id, {
          name,
          description,
        });
        if (res.ok && res.project) {
          setPlantingProjects((prev) => {
            const next = prev.map((p) =>
              String(p.id) === String(res.project.id) ? res.project : p
            );
            saveCachedPlantingProjects(
              currentUserId,
              next.filter((p) => !p.archivedAt)
            );
            return next;
          });
          void loadPlantingProjects(showArchivedProjectsRef.current);
          showToast('success', 'Project Renamed', `Updated project to "${res.project.name}".`);
        }
        return res;
      }

      const res = await createPlantingProject({ name, description, settings });
      if (res.ok && res.project) {
        setPlantingProjects((prev) => {
          const next = [res.project, ...prev];
          saveCachedPlantingProjects(
            currentUserId,
            next.filter((p) => !p.archivedAt)
          );
          return next;
        });
        switchProject(res.project.id);
        void loadPlantingProjects(showArchivedProjectsRef.current);
        showToast('success', 'Planting Project Created', `Switched to "${res.project.name}".`);
      }
      return res;
    },
    [isReadOnly, projectDialogState, currentUserId, loadPlantingProjects, showToast, switchProject]
  );

  const handleArchiveProject = useCallback(
    async (project) => {
      if (isReadOnly || !project || savingPlantingFieldRef.current) return;
      const discardsDraft = activeProjectId === String(project.id) &&
        (pendingPlantingPolygon || plantingDraftRef.current);
      const confirmed = await confirmProjectAction({
        title: `Archive "${project.name}"?`,
        description: 'Archived projects are hidden unless "Show archived" is turned on. Saved fields are preserved.' +
          (discardsDraft ? ' The unsaved field boundary will be discarded.' : ''),
        confirmLabel: 'Archive project',
        cancelLabel: 'Cancel',
        tone: 'danger',
      });
      if (!confirmed) return;

      const res = await archivePlantingProject(project.id);
      if (!res.ok) {
        showToast('error', 'Could Not Archive Project', res.error || 'Please try again.');
        return;
      }

      setPlantingProjects((prev) => {
        const next = showArchivedProjectsRef.current
          ? prev.map((p) => (String(p.id) === String(project.id) ? res.project : p))
          : prev.filter((p) => String(p.id) !== String(project.id));
        saveCachedPlantingProjects(
          currentUserId,
          next.filter((p) => !p.archivedAt)
        );
        return next;
      });

      if (activeProjectIdRef.current === String(project.id)) {
        switchProject(HARVEST_PROJECT_ID);
      }
      void loadPlantingProjects(showArchivedProjectsRef.current);
      showToast('success', 'Project Archived', `"${project.name}" has been archived.`);
    },
    [
      isReadOnly,
      confirmProjectAction,
      currentUserId,
      activeProjectId,
      pendingPlantingPolygon,
      loadPlantingProjects,
      showToast,
      switchProject,
    ]
  );

  const projectSwitcherProps = useMemo(
    () =>
      canUsePlantingProjects
        ? {
            projects: plantingProjects,
            activeProjectId: isPlantingProjectActive ? activeProjectId : HARVEST_PROJECT_ID,
            activeProject: activePlantingProject,
            isLoading: isLoadingPlantingProjects,
            loadError: plantingProjectsError,
            showArchived: showArchivedProjects,
            onToggleShowArchived: setShowArchivedProjects,
            onRetryLoad: () => void loadPlantingProjects(showArchivedProjects),
            onSelectProject: handleSelectProject,
            onOpenNewProject: handleOpenNewProject,
            onRenameProject: handleOpenRenameProject,
            onArchiveProject: handleArchiveProject,
          }
        : null,
    [
      canUsePlantingProjects,
      plantingProjects,
      isPlantingProjectActive,
      activeProjectId,
      activePlantingProject,
      isLoadingPlantingProjects,
      plantingProjectsError,
      showArchivedProjects,
      loadPlantingProjects,
      handleSelectProject,
      handleOpenNewProject,
      handleOpenRenameProject,
      handleArchiveProject,
    ]
  );

  const markPlantingLocalWrite = plantingRealtime.markLocalWrite;
  const handleCreatePlantingField = useCallback(
    async (fieldInput) => {
      if (isReadOnly) {
        notifyReadOnly();
        return { ok: false, error: 'Read-only account.' };
      }
      if (!activePlantingProject || pendingPlantingPolygon?.projectId !== activeProjectId ||
          activeProjectIdRef.current !== activeProjectId) {
        return { ok: false, error: 'No active planting project selected.' };
      }
      if (savingPlantingFieldRef.current) {
        return { ok: false, error: 'A planting field is already being saved.' };
      }
      savingPlantingFieldRef.current = true;
      try {
        const res = await createPlantingField(activeProjectId, {
          ...fieldInput,
          id: pendingPlantingPolygon.fieldId,
        });
        if (res.ok && res.field) {
          markPlantingLocalWrite(res.field.id, res.field.updatedAt);
          if (activeProjectIdRef.current === activeProjectId) {
            setPlantingFields((prev) => [
              res.field,
              ...prev.filter((f) => String(f.id) !== String(res.field.id)),
            ]);
            setPendingPlantingPolygon(null);
          }
          showToast('success', 'Planting Field Registered', `Saved to "${activePlantingProject.name}".`);
        }
        return res;
      } finally {
        savingPlantingFieldRef.current = false;
      }
    },
    [isReadOnly, activeProjectId, activePlantingProject, pendingPlantingPolygon, markPlantingLocalWrite,
      notifyReadOnly, setPlantingFields, showToast]
  );

  const handleUpdatePlantingField = useCallback(
    async (fieldId, updates) => {
      if (isReadOnly) {
        notifyReadOnly();
        return { ok: false, error: 'Read-only account.' };
      }
      const res = await updatePlantingField(fieldId, updates);
      if (res.ok && res.field) {
        markPlantingLocalWrite(res.field.id, res.field.updatedAt);
        setPlantingFields((prev) =>
          prev.map((f) => (String(f.id) === String(res.field.id) ? res.field : f))
        );
        showToast('success', 'Planting Field Updated', 'Saved updated boundary to Supabase.');
      } else if (res.error) {
        showToast('error', 'Update Failed', res.error);
      }
      return res;
    },
    [isReadOnly, notifyReadOnly, markPlantingLocalWrite, setPlantingFields, showToast]
  );

  const handleDeletePlantingField = useCallback(
    async (field) => {
      if (isReadOnly) {
        notifyReadOnly();
        return { ok: false, error: 'Read-only account.' };
      }
      const res = await deletePlantingField(field.id);
      if (res.ok) {
        markPlantingLocalWrite(field.id);
        setPlantingFields((prev) => prev.filter((f) => String(f.id) !== String(field.id)));
        showToast('success', 'Planting Field Deleted', `Removed "${field.planterName || 'planting field'}".`);
      } else if (res.error) {
        showToast('error', 'Delete Failed', res.error);
      }
      return res;
    },
    [isReadOnly, notifyReadOnly, markPlantingLocalWrite, setPlantingFields, showToast]
  );

  const handleDeletePlantingFieldWithConfirm = useCallback(
    async (field) => {
      if (!field) return;
      if (isReadOnly) {
        notifyReadOnly();
        return;
      }
      const label = field.planterName || field.variety || 'this planting field';
      const confirmed = await confirmProjectAction({
        title: `Delete "${label}"?`,
        message: 'This permanently deletes the planting field polygon and record. This cannot be undone.',
        confirmLabel: 'Delete field',
        variant: 'danger',
      });
      if (confirmed) {
        await handleDeletePlantingField(field);
      }
    },
    [isReadOnly, notifyReadOnly, confirmProjectAction, handleDeletePlantingField]
  );

  const handleMergePlantingFields = useCallback(
    async (fieldsToMerge) => {
      if (isReadOnly) {
        notifyReadOnly();
        return { ok: false, error: 'Read-only account.' };
      }
      const res = await mergePlantingFields(activeProjectId, fieldsToMerge);
      if (res.ok && res.mergedField) {
        markPlantingLocalWrite(res.mergedField.id, res.mergedField.updatedAt);
        const removed = new Set((res.deletedIds || []).map(String));
        removed.forEach((id) => markPlantingLocalWrite(id));
        setPlantingFields((prev) =>
          prev
            .filter((f) => !removed.has(String(f.id)))
            .map((f) => (String(f.id) === String(res.mergedField.id) ? res.mergedField : f))
        );
        showToast('success', 'Fields Merged', `Combined ${fieldsToMerge.length} planting fields.`);
      } else if (res.error) {
        showToast('error', 'Merge Failed', res.error);
      }
      return res;
    },
    [isReadOnly, activeProjectId, notifyReadOnly, markPlantingLocalWrite, setPlantingFields, showToast]
  );

  const handleUnmergePlantingField = useCallback(
    async (field) => {
      if (isReadOnly) {
        notifyReadOnly();
        return { ok: false, error: 'Read-only account.' };
      }
      const res = await unmergePlantingField(activeProjectId, field);
      if (res.ok && res.primaryField) {
        markPlantingLocalWrite(res.primaryField.id, res.primaryField.updatedAt);
        (res.createdFields || []).forEach((f) => markPlantingLocalWrite(f.id, f.updatedAt));
        setPlantingFields((prev) => [
          ...(res.createdFields || []),
          ...prev.map((f) => (String(f.id) === String(res.primaryField.id) ? res.primaryField : f)),
        ]);
        showToast(
          'success',
          'Field Unmerged',
          `Separated into ${1 + (res.createdFields?.length || 0)} planting fields.`
        );
      } else if (res.error) {
        showToast('error', 'Unmerge Failed', res.error);
      }
      return res;
    },
    [isReadOnly, activeProjectId, notifyReadOnly, markPlantingLocalWrite, setPlantingFields, showToast]
  );

  const handleSplitPlantingField = useCallback(
    async (field, geoJsonPolygons) => {
      if (isReadOnly) {
        notifyReadOnly();
        return { ok: false, error: 'Read-only account.' };
      }
      const res = await splitPlantingField(activeProjectId, field, geoJsonPolygons);
      if (res.ok && res.updatedField && res.createdField) {
        markPlantingLocalWrite(res.updatedField.id, res.updatedField.updatedAt);
        markPlantingLocalWrite(res.createdField.id, res.createdField.updatedAt);
        setPlantingFields((prev) => [
          res.createdField,
          ...prev.map((f) => (String(f.id) === String(res.updatedField.id) ? res.updatedField : f)),
        ]);
        showToast('success', 'Plot Split', 'Saved both halves as planting fields.');
      } else if (res.error) {
        showToast('error', 'Split Failed', res.error);
      }
      return res;
    },
    [isReadOnly, activeProjectId, notifyReadOnly, markPlantingLocalWrite, setPlantingFields, showToast]
  );

  const handleApplyPlantingFieldCut = useCallback(
    async (field, cutResult) => {
      if (isReadOnly) {
        notifyReadOnly();
        return { ok: false, error: 'Read-only account.' };
      }
      const res = await applyPlantingFieldCut(field, cutResult);
      if (res.ok && res.field) {
        markPlantingLocalWrite(res.field.id, res.field.updatedAt);
        setPlantingFields((prev) =>
          prev.map((f) => (String(f.id) === String(res.field.id) ? res.field : f))
        );
        showToast(
          'success',
          'Hole Cut Saved',
          `Remaining area: ${Number(res.field.areaHa || 0).toFixed(2)} ha.`
        );
      } else if (res.error) {
        showToast('error', 'Cut Hole Failed', res.error);
      }
      return res;
    },
    [isReadOnly, notifyReadOnly, markPlantingLocalWrite, setPlantingFields, showToast]
  );

  const handleResetPlantingFieldCut = useCallback(
    async (field) => {
      if (isReadOnly) {
        notifyReadOnly();
        return { ok: false, error: 'Read-only account.' };
      }
      const res = await resetPlantingFieldCut(field);
      if (res.ok && res.field) {
        markPlantingLocalWrite(res.field.id, res.field.updatedAt);
        setPlantingFields((prev) =>
          prev.map((f) => (String(f.id) === String(res.field.id) ? res.field : f))
        );
        showToast('success', 'Cut Reset', 'Restored original field boundary.');
      } else if (res.error) {
        showToast('error', 'Reset Cut Failed', res.error);
      }
      return res;
    },
    [isReadOnly, notifyReadOnly, markPlantingLocalWrite, setPlantingFields, showToast]
  );

  const handleImportPlantingFields = useCallback(
    async (items) => {
      if (isReadOnly) {
        notifyReadOnly();
        return { ok: false, fields: [], error: 'Read-only account.' };
      }
      const res = await createPlantingFieldsBatch(activeProjectId, items);
      if (res.ok && res.fields?.length > 0) {
        res.fields.forEach((f) => markPlantingLocalWrite(f.id, f.updatedAt));
        setPlantingFields((prev) => [...res.fields, ...prev]);
        showToast(
          'success',
          'Planting Fields Registered',
          `Saved ${res.fields.length} imported field${res.fields.length === 1 ? '' : 's'}.`
        );
      } else if (res.error) {
        showToast('error', 'Import Save Failed', res.error);
      }
      return res;
    },
    [isReadOnly, activeProjectId, notifyReadOnly, markPlantingLocalWrite, setPlantingFields, showToast]
  );

  const handleExportPlantingCsv = useCallback(() => {
    if (isReadOnly) {
      notifyReadOnly();
      return;
    }
    if (!evaluatedPlantingFields.length) {
      showToast('warning', 'Nothing to Export', 'Add at least one planting field first.');
      return;
    }
    const escapeCsv = (val) => {
      const s = String(val ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = [
      'Planter',
      'Hacienda',
      'Barangay',
      'City',
      'Area (ha)',
      'Variety',
      'Planting Date',
      'Age (months)',
      'Expected Harvest',
      'Latitude',
      'Longitude',
      'Notes',
    ];
    const rows = evaluatedPlantingFields.map((f) =>
      [
        f.planterName || '',
        f.hacienda || '',
        f.barangay || '',
        f.city || '',
        Number(f.areaHa || 0).toFixed(2),
        f.variety || '',
        f.plantingDate || '',
        f.ageMonths ?? '',
        f.expectedHarvestDate || '',
        Number.isFinite(f.latitude) ? f.latitude.toFixed(6) : '',
        Number.isFinite(f.longitude) ? f.longitude.toFixed(6) : '',
        f.notes || '',
      ]
        .map(escapeCsv)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const slug =
      String(activePlantingProject?.name || 'planting-project')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'planting-project';
    const dateStamp = new Date().toISOString().slice(0, 10);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug}-planting-fields-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(
      'success',
      'Planting CSV Exported',
      `Exported ${evaluatedPlantingFields.length} planting field${evaluatedPlantingFields.length === 1 ? '' : 's'}.`
    );
  }, [isReadOnly, notifyReadOnly, evaluatedPlantingFields, activePlantingProject?.name, showToast]);

  const plantingDue30Count = useMemo(
    () =>
      evaluatedPlantingFields.filter(
        (f) => f.daysToExpectedHarvest != null && f.daysToExpectedHarvest <= 30
      ).length,
    [evaluatedPlantingFields]
  );

  const handleQuickScheduleCut = useCallback(
    (lot) => {
      if (!lot) return;
      if (isReadOnly) {
        notifyReadOnly();
        return;
      }
      setScheduleModalLotId(lot.id);
    },
    [isReadOnly, notifyReadOnly]
  );

  const handleAddLot = async (newLot) => {
    if (isReadOnly) {
      notifyReadOnly();
      return { ok: false, error: 'Read-only account' };
    }

    const { millingDestination } = getFarmLotCreateMetadata(newLot);
    if (millingDestination === null) return { ok: false, error: 'Enter a milling destination of 60 characters or fewer.' };
    const lotToSave = { ...newLot, millingDestination };
    const tempId = newLot.id;
    if (Array.isArray(newLot.multiCoordinates) && newLot.multiCoordinates.length > 1) {
      saveMultiPolygonsForLot(tempId, newLot.multiCoordinates);
    }
    setRawLots((prev) => [{ ...lotToSave, pendingSync: true }, ...prev]);
    markLocalWrite(tempId);

    const res = await createFarmLot(lotToSave);
    if (storageScope !== getLotStorageScope()) return res;
    const finalId = res.id || tempId;

    if (
      finalId !== tempId &&
      Array.isArray(newLot.multiCoordinates) &&
      newLot.multiCoordinates.length > 1
    ) {
      saveMultiPolygonsForLot(tempId, null);
      saveMultiPolygonsForLot(finalId, newLot.multiCoordinates);
    }

    if (!res.ok) {
      if (res.code === '23505') {
        setRawLots((prev) => prev.filter((l) => l.id !== tempId || !l.pendingSync));
        showToast('error', 'Registration could not be saved', res.error);
        return res;
      }

      const lotToQueue = { ...lotToSave, id: finalId };
      setRawLots((prev) =>
        prev.map((l) =>
          l.id === tempId ? { ...lotToQueue, pendingSync: true } : l
        )
      );
      const nextQueue = enqueuePendingOperation({
        type: 'CREATE_LOT',
        lotId: finalId,
        payload: lotToQueue,
        lastError: res.error,
      });
      setPendingOps(nextQueue);
      setDataSource(`Offline (${nextQueue.length} pending)`);
      showToast(
        'warning',
        `Saved "${finalId}" as Pending`,
        `${res.error}. Queued locally and will sync when online.`
      );
      setNewlyRegisteredLot({ lotId: finalId, nonce: ++registerNoticeNonceRef.current });
      return { ...res, id: finalId };
    }

    markLocalWrite(finalId, res.data?.row_version);
    setRawLots((prev) =>
      prev.map((l) =>
        l.id === tempId ? { ...l, id: finalId, createdAt: res.data?.created_at ?? res.data?.createdAt ?? new Date().toISOString(),
          hasMappedBoundary: Boolean(l.coordinates?.length >= 3 || l.multiCoordinates?.length > 1),
          rowVersion: res.data?.row_version ?? null, storedBoundary: res.data?.svg_points ?? null, pendingSync: false } : l
      )
    );
    setPendingPolygonCoords(null);
    setPendingPolygonAreaHa(null);
    setPendingPolygonLat(null);
    setPendingPolygonLng(null);
    setNewlyRegisteredLot({ lotId: finalId, nonce: ++registerNoticeNonceRef.current });
    showToast('success', 'Planter Lot Registered', `${finalId} saved to ${res.source}.`);
    return { ...res, id: finalId };
  };

  const handleBatchAddLots = async (newLots = []) => {
    if (isReadOnly) {
      notifyReadOnly();
      return;
    }
    if (!Array.isArray(newLots) || newLots.length === 0) return;

    for (const lot of newLots) {
      if (Array.isArray(lot.multiCoordinates) && lot.multiCoordinates.length > 1) {
        saveMultiPolygonsForLot(lot.id, lot.multiCoordinates);
      }
    }

    setRawLots((prev) => [
      ...newLots.map((l) => ({ ...l, pendingSync: true })),
      ...prev,
    ]);

    let savedCount = 0;
    let queuedCount = 0;

    for (const lot of newLots) {
      const tempId = lot.id;
      if (storageScope !== getLotStorageScope()) break;
      markLocalWrite(tempId);
      const res = await createFarmLot(lot);
      if (storageScope !== getLotStorageScope()) break;
      const finalId = res.id || tempId;

      if (
        finalId !== tempId &&
        Array.isArray(lot.multiCoordinates) &&
        lot.multiCoordinates.length > 1
      ) {
        saveMultiPolygonsForLot(tempId, null);
        saveMultiPolygonsForLot(finalId, lot.multiCoordinates);
      }

      if (res.ok) {
        savedCount++;
        markLocalWrite(finalId, res.data?.row_version);
        setRawLots((prev) =>
          prev.map((l) =>
            l.id === tempId ? { ...l, id: finalId, createdAt: res.data?.created_at ?? res.data?.createdAt ?? new Date().toISOString(),
              hasMappedBoundary: Boolean(l.coordinates?.length >= 3 || l.multiCoordinates?.length > 1),
              rowVersion: res.data?.row_version ?? null, storedBoundary: res.data?.svg_points ?? null, pendingSync: false } : l
          )
        );
      } else {
        queuedCount++;
        const lotToQueue = { ...lot, id: finalId };
        setRawLots((prev) =>
          prev.map((l) =>
            l.id === tempId ? { ...lotToQueue, pendingSync: true } : l
          )
        );
        enqueuePendingOperation({
          type: 'CREATE_LOT',
          lotId: finalId,
          payload: lotToQueue,
          lastError: res.error,
        });
      }
    }

    const remaining = getPendingOperations();
    setPendingOps(remaining);

    if (queuedCount > 0) {
      setDataSource(`Offline (${remaining.length} pending)`);
      showToast(
        'warning',
        `Registered ${newLots.length} Lot(s) (Pending Sync)`,
        `Saved locally and queued ${queuedCount} lot(s) for database sync.`
      );
    } else {
      showToast(
        'success',
        'KML Lots Registered',
        `Added ${savedCount} planter lot(s) directly from KML.`
      );
    }
  };

  const handleUpdateLotDetails = async (lotId, incomingFields) => {
    if (isReadOnly) {
      notifyReadOnly();
      return { ok: false, error: 'Read-only account' };
    }

    const currentLot = rawLots.find((lot) => lot.id === lotId);
    const updatedFields = {
      ...(currentLot?.harvestOngoing ? { harvestOngoing: currentLot.harvestOngoing } : {}),
      ...(currentLot?.millingDestination ? { millingDestination: currentLot.millingDestination } : {}),
      ...incomingFields,
      projectType: currentLot?.projectType || 'harvest',
    };

    setRawLots((prev) =>
      prev.map((lot) =>
        lot.id === lotId
          ? { ...lot, ...updatedFields, pendingSync: true }
          : lot
      )
    );

    const detailsWrite = currentLot?.dispatch?.harvestActivity?.length
      ? { ...updatedFields, harvestActivity: currentLot.dispatch.harvestActivity } : updatedFields;
    markLocalWrite(lotId);
    const res = await updateLotDetails(lotId, detailsWrite);
    if (!res.ok) {
      const nextQueue = enqueuePendingOperation({
        type: 'UPDATE_DETAILS',
        lotId,
        payload: detailsWrite,
        lastError: res.error,
      });
      setPendingOps(nextQueue);
      showToast(
        'warning',
        `Edit Queued as Pending (${lotId})`,
        `${res.error}. Marked pending and survives reload.`
      );
      return res;
    }

    markLocalWrite(lotId, res.data?.row_version);
    setRawLots((prev) =>
      prev.map((lot) =>
        lot.id === lotId
          ? { ...lot, hasMappedBoundary: lot.hasMappedBoundary || Boolean(res.data?.svg_points),
              storedBoundary: res.data?.svg_points ?? lot.storedBoundary, rowVersion: res.data?.row_version ?? lot.rowVersion, pendingSync: false }
          : lot
      )
    );
    showToast('success', 'Planter Info Updated', `${lotId} synced to ${res.source}.`);
    return res;
  };

  const handleDeleteLot = async (lotId) => {
    if (isReadOnly) {
      notifyReadOnly();
      return { ok: false, error: 'Read-only account' };
    }

    setRawLots((prev) => prev.filter((lot) => lot.id !== lotId));
    setSelectedLotId(null);
    markLocalWrite(lotId);

    const res = await deleteFarmLot(lotId);
    if (!res.ok) {
      // Keep the delete in the queue so it is retried and the lot does not
      // silently reappear on the next sync.
      const nextQueue = enqueuePendingOperation({
        type: 'DELETE_LOT',
        lotId,
        payload: null,
        lastError: res.error,
      });
      setPendingOps(nextQueue);
      setDataSource(`Offline (${nextQueue.length} pending)`);
      showToast(
        'warning',
        `Delete Queued as Pending (${lotId})`,
        `${res.error}. Will retry on the next sync.`
      );
      return res;
    }

    const remaining = getPendingOperations();
    setPendingOps(remaining);
    if (remaining.length === 0) {
      setDataSource('Supabase Cloud DB');
    }
    showToast('success', 'Lot Deleted', `${lotId} removed from ${res.source}.`);
    return res;
  };

  // ---------------------------------------------------------------------
  // Merge mode handlers (App scope: used directly in the JSX below)
  // ---------------------------------------------------------------------
  const handleToggleMergeMode = () => {
    if (isReadOnly) {
      notifyReadOnly();
      return;
    }
    setMergeSelectedIds([]);
    setMergePrimaryId('');
    if (!isMergeMode) {
      setSelectedLotId(null);
      window.dispatchEvent(new CustomEvent('caneready:map-mode-start', { detail: { mode: 'merge' } }));
    }
    setIsMergeMode(!isMergeMode);
  };

  useEffect(() => {
    const onOtherMode = (event) => {
      const nextMode = event.detail?.mode;
      if (nextMode && nextMode !== 'merge' && isMergeMode) {
        setIsMergeMode(false);
        setMergeSelectedIds([]);
        setMergePrimaryId('');
      }
    };
    window.addEventListener('caneready:map-mode-start', onOtherMode);
    return () => window.removeEventListener('caneready:map-mode-start', onOtherMode);
  }, [isMergeMode]);

  const isMobileScroll = useMobileScroll();
  const tableScrollerRef = useRef(null);
  const analyticsScrollerRef = useRef(null);
  const stickyToolbarRef = useRef(null);
  const scrollPositionsRef = useRef({ table: 0, analytics: 0 });
  const lastTableScrollTopRef = useRef(0);

  const drivePhotos = useDrivePhotos(evaluatedLots);
  const drivePhotosModalRef = useRef(null);
  const [locateMapLot, setLocateMapLot] = useState(null);
  const [newlyRegisteredLot, setNewlyRegisteredLot] = useState(null);
  const registerNoticeNonceRef = useRef(0);

  const handleOpenDrivePhotos = useCallback((senderOrLot = null) => {
    const senderKey =
      typeof senderOrLot === 'string'
        ? senderOrLot
        : senderOrLot?.planter || senderOrLot?.planterName || '';
    drivePhotosModalRef.current?.open(senderKey);
  }, []);

  const handleViewModeChange = useCallback((mode) => {
    if (isPlantingProjectActive) {
      if (mode === plantingViewMode || pendingPlantingPolygon || savingPlantingFieldRef.current) return;
      if (!plantingDraftRef.current) {
        setPlantingViewMode(mode);
        return;
      }
      void confirmProjectAction({
        title: 'Discard unsaved planting field?',
        description: 'Leaving the map will discard the unsaved field boundary.',
        confirmLabel: 'Leave map',
        cancelLabel: 'Keep drawing',
      }).then((proceed) => {
        if (proceed) setPlantingViewMode(mode);
      });
      return;
    }
    if (isMobileScroll && mode === viewMode) {
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const behavior = reducedMotion ? 'auto' : 'smooth';
      if (mode === 'table') {
        scrollPositionsRef.current.table = 0;
        lastTableScrollTopRef.current = 0;
        if (stickyToolbarRef.current) {
          stickyToolbarRef.current.dataset.toolbarHidden = 'false';
          stickyToolbarRef.current.dataset.toolbarScrolled = 'false';
        }
        tableScrollerRef.current?.scrollTo({ top: 0, behavior });
      } else if (mode === 'analytics') {
        scrollPositionsRef.current.analytics = 0;
        analyticsScrollerRef.current?.scrollTo({ top: 0, behavior });
      }
      return;
    }

    if (isMobileScroll) {
      if (viewMode === 'table' && tableScrollerRef.current) {
        scrollPositionsRef.current.table = tableScrollerRef.current.scrollTop;
      } else if (viewMode === 'analytics' && analyticsScrollerRef.current) {
        scrollPositionsRef.current.analytics = analyticsScrollerRef.current.scrollTop;
      }
    }

    // Merge mode only makes sense on the map.
    if (mode !== 'map') {
      setIsMergeMode(false);
      setMergeSelectedIds([]);
      setMergePrimaryId('');
    }
    if (mode === 'map') {
      setHasOpenedMap(true);
      // Fetch the map code and parcel boundaries in parallel on first use.
      void loadParcelMap().catch(() => {});
      if (!isReadOnly) void loadGisTools().catch(() => {});
      void ensureLotGeometry();
    }
    setHarvestViewMode(mode);
  }, [confirmProjectAction, ensureLotGeometry, isMobileScroll, isPlantingProjectActive, isReadOnly, pendingPlantingPolygon, plantingViewMode, viewMode]);

  const handleLocateLotFromPhotos = useCallback(
    (lot) => {
      if (!lot) return;
      handleViewModeChange('map');
      setLocateMapLot({ lotId: lot.id, nonce: Date.now() });
    },
    [handleViewModeChange]
  );

  useEffect(() => {
    if (!isMobileScroll) {
      if (stickyToolbarRef.current) {
        delete stickyToolbarRef.current.dataset.toolbarHidden;
        delete stickyToolbarRef.current.dataset.toolbarScrolled;
      }
      return undefined;
    }

    const scroller =
      viewMode === 'table'
        ? tableScrollerRef.current
        : viewMode === 'analytics'
        ? analyticsScrollerRef.current
        : null;
    if (!scroller) return undefined;

    const savedTop = scrollPositionsRef.current[viewMode] || 0;
    const restoreRaf = requestAnimationFrame(() => {
      scroller.scrollTop = savedTop;
      if (viewMode === 'table') {
        lastTableScrollTopRef.current = savedTop;
        if (stickyToolbarRef.current) {
          stickyToolbarRef.current.dataset.toolbarScrolled = savedTop > 8 ? 'true' : 'false';
          if (savedTop <= 8) {
            stickyToolbarRef.current.dataset.toolbarHidden = 'false';
          }
        }
      }
    });

    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const currentTop = Math.max(0, scroller.scrollTop);
        scrollPositionsRef.current[viewMode] = currentTop;

        if (viewMode !== 'table') return;
        const toolbarEl = stickyToolbarRef.current;
        if (!toolbarEl) return;

        toolbarEl.dataset.toolbarScrolled = currentTop > 8 ? 'true' : 'false';

        const isKeyboardUp =
          typeof window !== 'undefined' &&
          window.visualViewport &&
          window.visualViewport.height < window.innerHeight * 0.82;
        const hasFocusInside = toolbarEl.contains(document.activeElement);
        const isFilterDialogOpen = Boolean(
          document.querySelector('dialog.cane-table-filter-sheet[open]')
        );

        if (currentTop <= 8 || isKeyboardUp || hasFocusInside || isFilterDialogOpen) {
          toolbarEl.dataset.toolbarHidden = 'false';
          lastTableScrollTopRef.current = currentTop;
          return;
        }

        const delta = currentTop - lastTableScrollTopRef.current;
        if (delta > 12) {
          toolbarEl.dataset.toolbarHidden = 'true';
          lastTableScrollTopRef.current = currentTop;
        } else if (delta < -6) {
          toolbarEl.dataset.toolbarHidden = 'false';
          lastTableScrollTopRef.current = currentTop;
        }
      });
    };

    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(restoreRaf);
      if (rafId) cancelAnimationFrame(rafId);
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [isMobileScroll, viewMode]);

  useEffect(() => {
    scrollPositionsRef.current.table = 0;
    lastTableScrollTopRef.current = 0;
    if (!isMobileScroll) return;
    if (stickyToolbarRef.current) {
      stickyToolbarRef.current.dataset.toolbarHidden = 'false';
      stickyToolbarRef.current.dataset.toolbarScrolled = 'false';
    }
    if (tableScrollerRef.current) {
      tableScrollerRef.current.scrollTop = 0;
    }
  }, [searchQuery, cityFilter, associationFilter, statusFilter, sortBy, isMobileScroll]);

  const openLotDetails = useCallback(async (lot, edit = false) => {
    const request = ++openLotRequest.current;
    const result = await ensureLotGeometry();
    if (request !== openLotRequest.current) return;
    if (!result.hasGeometry) {
      showToast('warning', 'Parcel Details Unavailable', 'Connect to the database to load the parcel boundaries.');
      return;
    }
    setOpenDrawerInEditMode(edit && !isReadOnly);
    setDrawerInitialTab('overview');
    setSelectedLotId(lot.id);
  }, [ensureLotGeometry, showToast, isReadOnly]);

  const openLotDetailsForEdit = useCallback((lot) => openLotDetails(lot, true), [openLotDetails]);

  const handleSelectLotOrMerge = useCallback((lot) => {
    if (!lot) {
      setSelectedLotId(null);
      return;
    }

    if (isMergeMode && !isReadOnly) {
      const next = mergeSelectedIds.includes(lot.id)
        ? mergeSelectedIds.filter((id) => id !== lot.id)
        : [...mergeSelectedIds, lot.id];
      setMergeSelectedIds(next);
      if (next.length === 0) {
        setMergePrimaryId('');
      } else if (!next.includes(mergePrimaryId)) {
        setMergePrimaryId(next[0]);
      }
      return;
    }

    void openLotDetails(lot);
  }, [isMergeMode, isReadOnly, mergeSelectedIds, mergePrimaryId, openLotDetails]);

  const gisSelectLot = useCallback(
    (lot) => setSelectedLotId(lot && typeof lot === 'object' ? lot.id : lot),
    []
  );

  // Returns true when the merge went through (so the caller can leave merge mode),
  // false when it was blocked or cancelled.
  const handleMergeLots = async (lotIds = [], preferredPrimaryId = null) => {
    if (isReadOnly) {
      notifyReadOnly();
      return false;
    }
    if (!Array.isArray(lotIds) || lotIds.length < 2) return false;
    const geometry = await ensureLotGeometry();
    if (!geometry.hasGeometry) {
      showToast('warning', 'Could Not Merge Parcels', 'Connect to the database to load the parcel boundaries.');
      return false;
    }
    const currentLots = geometry.lots ? evaluateLots(geometry.lots) : evaluatedLots;
    const selectedLots = currentLots.filter((l) => lotIds.includes(l.id));
    if (selectedLots.length < 2) return false;
    const norm = (v) => String(v || '').trim().toLowerCase();

    // Largest parcel is the default primary lot when none was chosen
    const sortedByArea = [...selectedLots].sort(
      (a, b) => (Number(b.areaHa) || 0) - (Number(a.areaHa) || 0)
    );
    const primaryLot =
      selectedLots.find((l) => l.id === preferredPrimaryId) || sortedByArea[0];

    // --- Validation: only slices of the same planter may be merged -------------
    if (new Set(selectedLots.map((l) => norm(l.planter))).size > 1) {
      showToast(
        'error',
        'Cannot Merge Different Planters',
        'All selected slices must belong to the same planter.'
      );
      return false;
    }

    const differences = [];
    if (new Set(selectedLots.map((l) => norm(l.hacienda))).size > 1) {
      differences.push('hacienda');
    }
    if (
      new Set(
        selectedLots.map(
          (l) => `${l.plannedHarvestDate || ''}|${l.harvestPrecision || 'exact'}`
        )
      ).size > 1
    ) {
      differences.push('planned harvest date');
    }
    if (differences.length > 0) {
      const proceed = window.confirm(
        `The selected lots have different ${differences.join(' and ')}.\n\n` +
          `The merged lot keeps the details of ${primaryLot.id} and the others are discarded. Continue?`
      );
      if (!proceed) return false;
    }

    if (selectedLots.some(hasLotCuts)) {
      markLocalWrite(selectedLots.map((l) => l.id));
      const result = await mergeFarmLotsWithCuts(selectedLots, primaryLot);
      if (!result.ok) {
        showToast('error', 'Could Not Merge Parcels', result.error);
        return false;
      }
      const { mergedLot, absorbedIds } = result;
      markLocalWrite(mergedLot.id, mergedLot.rowVersion);
      markLocalWrite(absorbedIds);
      setRawLots((previous) => previous
        .filter((lot) => !absorbedIds.includes(lot.id))
        .map((lot) => lot.id === mergedLot.id ? mergedLot : lot));
      showToast('success', 'Planter Fields Merged',
        `Combined ${selectedLots.length} parcels into ${mergedLot.id} (${mergedLot.areaHa} ha), preserving the cuts.`);
      return true;
    }

    // --- Collect every slice ring (road gaps between slices are preserved) ------
    const rings = [];
    for (const lotItem of selectedLots) {
      if (
        Array.isArray(lotItem.multiCoordinates) &&
        lotItem.multiCoordinates.length > 1
      ) {
        for (const ring of lotItem.multiCoordinates) {
          if (Array.isArray(ring) && ring.length >= 3) rings.push(ring);
        }
      } else if (
        Array.isArray(lotItem.coordinates) &&
        lotItem.coordinates.length >= 3
      ) {
        rings.push(lotItem.coordinates);
      }
    }

    if (rings.length === 0) {
      showToast('error', 'Cannot Merge', 'None of the selected lots has a drawn boundary.');
      return false;
    }

    // Largest ring first: it becomes `coordinates` and is where the single map label
    // sits (Leaflet centers a multi-polygon label on its first ring).
    const allRings = rings
      .map((ring) => ({ ring, area: calculatePolygonAreaHa(ring) }))
      .sort((a, b) => b.area - a.area)
      .map((item) => item.ring);

    const anchorCentroid = computeCentroidLatLng({ coordinates: allRings[0] });

    const totalAreaHa = Number(
      selectedLots
        .reduce((sum, l) => sum + (Number(l.areaHa) || 0), 0)
        .toFixed(2)
    );

    const mergedFields = {
      areaHa: totalAreaHa,
      coordinates: allRings[0],
      latitude: anchorCentroid.latitude,
      longitude: anchorCentroid.longitude,
      multiCoordinates: allRings.length > 1 ? allRings : null,
      parcelCount: allRings.length,
    };

    // Full payload for the database write (multiCoordinates -> multi_coordinates column)
    const payload = { ...primaryLot, ...mergedFields };

    const absorbedIds = selectedLots
      .map((l) => l.id)
      .filter((id) => id !== primaryLot.id);

    // Queued ops that target absorbed lots are meaningless now: drop them first, so
    // the new ops queued below are not removed with them.
    savePendingOperations(
      getPendingOperations().filter((op) => !absorbedIds.includes(String(op.lotId)))
    );

    // Local state first so the map updates immediately
    markLotsAbsorbed(absorbedIds);
    saveMultiPolygonsForLot(primaryLot.id, allRings);
    for (const oldId of absorbedIds) {
      saveMultiPolygonsForLot(oldId, null);
    }

    setRawLots((prev) =>
      prev
        .filter((l) => !absorbedIds.includes(l.id))
        .map((l) =>
          l.id === primaryLot.id ? { ...l, ...mergedFields, pendingSync: true } : l
        )
    );

    // --- Persist. Never delete the slices unless the merged lot was saved. -------
    let queuedCount = 0;
    let firstError = null;

    markLocalWrite([primaryLot.id, ...absorbedIds]);
    const upd = await updateLotDetails(primaryLot.id, payload);
    if (storageScope !== getLotStorageScope()) return false;
    if (upd.ok) {
      markLocalWrite(primaryLot.id, upd.data?.row_version);
      setRawLots((prev) =>
        prev.map((lot) => lot.id === primaryLot.id
          ? {
              ...lot,
              storedBoundary: upd.data?.svg_points ?? lot.storedBoundary,
              storedMultiCoordinates: upd.data?.multi_coordinates ?? lot.storedMultiCoordinates,
              rowVersion: upd.data?.row_version ?? lot.rowVersion,
              pendingSync: false,
            }
          : lot
        )
      );
      for (const oldId of absorbedIds) {
        if (storageScope !== getLotStorageScope()) return false;
        const del = await deleteFarmLot(oldId);
        if (!del.ok) {
          enqueuePendingOperation({
            type: 'DELETE_LOT',
            lotId: oldId,
            payload: null,
            dependsOn: primaryLot.id,
            lastError: del.error,
          });
          queuedCount++;
          firstError = firstError || del.error;
        }
      }
    } else {
      firstError = upd.error;
      enqueuePendingOperation({
        type: 'UPDATE_DETAILS',
        lotId: primaryLot.id,
        payload,
        lastError: upd.error,
      });
      queuedCount++;
      for (const oldId of absorbedIds) {
        enqueuePendingOperation({
          type: 'DELETE_LOT',
          lotId: oldId,
          payload: null,
          dependsOn: primaryLot.id,
          lastError: upd.error,
        });
        queuedCount++;
      }
    }

    const remaining = getPendingOperations();
    setPendingOps(remaining);

    if (queuedCount > 0) {
      setDataSource(`Offline (${remaining.length} pending)`);
      showToast(
        'warning',
        'Merge Saved Locally, Sync Pending',
        `${firstError || 'Database write failed'}. ${queuedCount} change(s) queued and will retry on the next sync.`
      );
    } else {
      showToast(
        'success',
        'Planter Fields Merged',
        `Combined ${selectedLots.length} slices into ${primaryLot.id} (${totalAreaHa} ha total).`
      );
    }

    return true;
  };

  const handleUpdateLotBoundary = async (
    lotId,
    newCoords,
    newAreaHa,
    newLat,
    newLng
  ) => {
    if (isReadOnly) {
      notifyReadOnly();
      return { ok: false, error: 'Read-only account' };
    }

    const existingLot = evaluatedLots.find((l) => l.id === lotId)
      || rawLots.find((l) => l.id === lotId)
      || null;
    if (existingLot && hasLotCuts(existingLot)) {
      const error = 'Reset the parcel cuts before reshaping its boundary.';
      showToast('warning', 'Restore Parcel Cuts First', error);
      return { ok: false, error };
    }

    // Reshaping a merged lot would overwrite one slice and corrupt the total area.
    if (
      existingLot &&
      Array.isArray(existingLot.multiCoordinates) &&
      existingLot.multiCoordinates.length > 1
    ) {
      showToast(
        'warning',
        'Merged Lot Cannot Be Reshaped',
        `${lotId} is made of ${existingLot.multiCoordinates.length} slices. Reshape is only available for single-polygon lots.`
      );
      return { ok: false, error: 'Merged lots cannot be reshaped.' };
    }

    setRawLots((prev) =>
      prev.map((lot) =>
        lot.id === lotId
          ? {
              ...lot,
              coordinates: newCoords,
              areaHa: newAreaHa ?? lot.areaHa,
              latitude: newLat ?? lot.latitude,
              longitude: newLng ?? lot.longitude,
              pendingSync: true,
            }
          : lot
      )
    );

    markLocalWrite(lotId);
    const res = await updateLotBoundary(
      lotId,
      newCoords,
      newAreaHa,
      newLat,
      newLng,
      existingLot
    );
    if (!res.ok) {
      const nextQueue = enqueuePendingOperation({
        type: 'UPDATE_BOUNDARY',
        lotId,
        payload: {
          coordinates: newCoords,
          areaHa: newAreaHa,
          latitude: newLat,
          longitude: newLng,
          existingLot: {
            millingDestination: existingLot?.millingDestination,
            projectType: existingLot?.projectType,
          },
        },
        lastError: res.error,
      });
      setPendingOps(nextQueue);
      showToast(
        'warning',
        `Polygon Edit Pending (${lotId})`,
        `${res.error}. Saved locally and queued.`
      );
      return res;
    }

    markLocalWrite(lotId, res.data?.row_version);
    setRawLots((prev) =>
      prev.map((lot) =>
        lot.id === lotId
          ? { ...lot, hasMappedBoundary: true, storedBoundary: res.data?.svg_points ?? lot.storedBoundary,
              rowVersion: res.data?.row_version ?? lot.rowVersion, pendingSync: false }
          : lot
      )
    );
    showToast('success', 'Field Boundary & Lat/Lng Saved', `${lotId} synced to ${res.source}.`);
    return res;
  };

  const handleCreateLotFromPolygon = (
    drawnCoords,
    calculatedAreaHa,
    centroidLat,
    centroidLng
  ) => {
    if (isReadOnly) {
      notifyReadOnly();
      return;
    }
    setPendingPolygonCoords(drawnCoords);
    setPendingPolygonAreaHa(calculatedAreaHa);
    setPendingPolygonLat(centroidLat);
    setPendingPolygonLng(centroidLng);
    setIsNewLotModalOpen(true);
  };

  const handleUseSavedLot = (lot) => {
    if (isReadOnly || !lot?.rowVersion || lot.pendingSync) return;
    openLotRequest.current += 1;
    setSelectedLotId(null);
    setSavedRegistrationLot(lot);
    setIsNewLotModalOpen(true);
  };

  const handleSaveSavedLot = async (lotId, updates) => {
    const existing = rawLots.find((lot) => lot.id === lotId);
    if (!existing) return { ok: false, error: 'The saved lot is no longer available.' };
    return handleUpdateLotDetails(lotId, { ...existing, ...updates, coordinates: existing.coordinates });
  };

  const handleSaveDispatch = async (lotId, incomingDispatch, harvestLogMessage, deliveries, options = {}) => {
    const { suppressToast = false } = options;
    if (isReadOnly) {
      if (!suppressToast) notifyReadOnly();
      return { ok: false, error: 'Read-only account' };
    }

    // Dispatch writes replace the JSON column, so merge patches over existing dispatch data.
    const currentLot = rawLotsRef.current.find((lot) => lot.id === lotId);
    if (!currentLot) return { ok: false, error: 'This parcel is no longer available.' };
    let importedCount = 0;
    let pendingParcelWrite;
    if (deliveries) {
      pendingParcelWrite = getPendingOperations().find((operation) => operation.lotId === lotId);
      if (currentLot.pendingSync && !pendingParcelWrite) {
        return { ok: false, error: 'This parcel is saving another change. Try again when it finishes.' };
      }
      const existingEntries = getLotHarvestEntries(currentLot);
      const existingIds = new Set(existingEntries.map(({ id }) => id));
      const today = getHarvestDay();
      const newEntries = deliveries.filter((entry) => {
        if (existingIds.has(entry.id) || entry.date > today) return false;
        existingIds.add(entry.id);
        return true;
      });
      importedCount = newEntries.length;
      if (!importedCount) return { ok: true, importedCount };
      const harvestEntries = [...existingEntries, ...newEntries];
      if (harvestEntries.length > 1000) {
        return { ok: false, error: 'This parcel’s harvest log can hold up to 1,000 entries.' };
      }
      incomingDispatch = { harvestEntries };
      harvestLogMessage = `Imported ${importedCount} mill ${importedCount === 1 ? 'delivery' : 'deliveries'}.`;
    }
    const dispatchPatch =
      incomingDispatch && typeof incomingDispatch === 'object' && !Array.isArray(incomingDispatch)
        ? incomingDispatch
        : {};
    const dispatchData = mergeLotDispatch(currentLot, dispatchPatch);

    // Check the parcel version before applying an import locally so a stale scan cannot replace newer entries.
    let importResult;
    if (deliveries) {
      markLocalWrite(lotId);
      importResult = pendingParcelWrite
        ? { ok: false, error: 'This parcel has changes waiting to sync' }
        : await updateLotDispatch(lotId, dispatchData, {
            expectedVersion: currentLot.rowVersion,
            patch: dispatchPatch,
          });
      if (importResult.code === 'LOT_CONFLICT') {
        await syncLots();
        return { ok: false, error: 'This parcel changed while saving. Review the deliveries and try again.' };
      }
    }

    setRawLots((prev) =>
      prev.map((lot) =>
        lot.id === lotId
          ? {
              ...lot,
              plannedHarvestDate: dispatchData.scheduledDate,
              harvestPrecision: dispatchData.precision,
              harvestWeek: dispatchData.week,
              harvestNotes: dispatchData.notes,
              harvestEntries: dispatchData.harvestEntries,
              harvestOngoing: dispatchData.harvestOngoing ?? null,
              ...(dispatchData.multiCoordinates !== undefined
                ? { multiCoordinates: dispatchData.multiCoordinates ?? lot.multiCoordinates }
                : {}),
              dispatch: dispatchData,
              pendingSync: true,
            }
          : lot
      )
    );

    markLocalWrite(lotId);
    const res = importResult ?? await updateLotDispatch(lotId, dispatchData, { patch: dispatchPatch });
    if (!res.ok) {
      const isRetryable = classifyPendingError(res.error) === 'retry';
      const nextQueue = enqueuePendingOperation({
        type: 'UPDATE_DISPATCH',
        lotId,
        payload: { dispatch: dispatchData, patch: dispatchPatch },
        expectedVersion: currentLot.rowVersion,
        lastError: res.error,
      });
      setPendingOps(nextQueue);
      if (!suppressToast) {
        showToast(
          isRetryable ? 'warning' : 'error',
          isRetryable
            ? `${harvestLogMessage ? 'Harvest Log' : 'Harvest Date'} Pending (${lotId})`
            : `${harvestLogMessage ? 'Harvest Log' : 'Harvest Date'} Save Failed (${lotId})`,
          isRetryable
            ? `${res.error}. Queued for automatic retry.`
            : `${res.error}. Saved locally for review.`
        );
      }
      return deliveries
        ? { ...res, importedCount, queued: isRetryable }
        : { ...res, queued: isRetryable };
    }

    markLocalWrite(lotId, res.data?.row_version);
    setRawLots((prev) =>
      prev.map((lot) => {
        if (lot.id !== lotId) return lot;
        const syncedDispatch = res.data?.dispatch
          ? mergeLotDispatch({ ...lot, dispatch: res.data.dispatch }, {})
          : dispatchData;
        return {
          ...lot,
          plannedHarvestDate: syncedDispatch.scheduledDate,
          harvestPrecision: syncedDispatch.precision,
          harvestWeek: syncedDispatch.week,
          harvestNotes: syncedDispatch.notes,
          harvestEntries: syncedDispatch.harvestEntries,
          harvestOngoing: syncedDispatch.harvestOngoing ?? null,
          ...(syncedDispatch.multiCoordinates ? { multiCoordinates: syncedDispatch.multiCoordinates } : {}),
          rowVersion: res.data?.row_version ?? lot.rowVersion,
          dispatch: syncedDispatch,
          pendingSync: false,
        };
      })
    );
    if (!suppressToast) {
      showToast(
        'success',
        harvestLogMessage ? 'Harvest Log Updated' : 'Planned Harvest Date Saved',
        harvestLogMessage ?? (dispatchData?.scheduledDate
          ? `${lotId} planned for ${describeHarvestPlan(dispatchData)}.`
          : `${lotId} harvest date cleared.`)
      );
    }
    return deliveries ? { ...res, importedCount } : res;
  };

  const handleBulkScheduleHarvest = async (
    lotIds,
    { scheduledDate, notes, precision = 'exact', week = null }
  ) => {
    if (isReadOnly) {
      notifyReadOnly();
      return { ok: false, succeededCount: 0, failedCount: Array.isArray(lotIds) ? lotIds.length : 0, failedIds: lotIds || [] };
    }
    const uniqueIds = Array.isArray(lotIds) ? [...new Set(lotIds.filter(Boolean))] : [];
    if (uniqueIds.length === 0) {
      return { ok: true, succeededCount: 0, failedCount: 0, failedIds: [] };
    }
    const trimmedNotes = typeof notes === 'string' ? notes.trim() : '';
    const schedulePatch = {
      scheduledDate: scheduledDate || null,
      precision: precision === 'week' ? 'week' : 'exact',
      week: precision === 'week' ? week : null,
      ...(trimmedNotes ? { notes: trimmedNotes } : {}),
    };

    let succeededCount = 0;
    let queuedCount = 0;
    let firstError = '';
    const failedIds = [];

    for (const id of uniqueIds) {
      const res = await handleSaveDispatch(id, schedulePatch, null, null, { suppressToast: true });
      if (res?.ok) {
        succeededCount += 1;
      } else {
        failedIds.push(id);
        if (res?.queued) queuedCount += 1;
        if (!firstError && res?.error) firstError = res.error;
      }
    }

    const failedCount = failedIds.length;
    const planLabel = scheduledDate
      ? describeHarvestPlan({ scheduledDate, precision, week })
      : 'cleared date';

    if (succeededCount > 0 && failedCount === 0) {
      showToast(
        'success',
        'Bulk Harvest Date Applied',
        `Set planned harvest (${planLabel}) for ${succeededCount} ${succeededCount === 1 ? 'lot' : 'lots'}.`
      );
    } else if (succeededCount > 0) {
      const detail = queuedCount === failedCount
        ? 'queued offline for retry'
        : firstError || 'check pending review';
      showToast(
        'warning',
        'Bulk Harvest Date Partially Saved',
        `Saved ${succeededCount} of ${uniqueIds.length} lots (${planLabel}); ${failedCount} failed (${detail}).`
      );
    } else {
      const allQueued = queuedCount === failedCount && failedCount > 0;
      showToast(
        allQueued ? 'warning' : 'error',
        allQueued ? 'Bulk Harvest Date Pending Sync' : 'Bulk Harvest Date Failed',
        allQueued
          ? `0 of ${uniqueIds.length} lots saved online; ${failedCount} failed to reach server and queued for retry.`
          : `0 of ${uniqueIds.length} lots saved; ${failedCount} failed${firstError ? ` (${firstError})` : ''}.`
      );
    }

    return { ok: failedCount === 0, succeededCount, failedCount, failedIds };
  };

  const handleExport = async (format) => {
    if (isReadOnly || isExporting) return;

    if (!['csv', 'xlsx', 'pdf'].includes(format)) {
      setIsExportModalOpen(true);
      return;
    }

    const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' }).format();
    const baseName = `HPCO_Harvest_Profile_${date}`;
    setIsExporting(true);
    try {
      const [geometry, { exportReportCsv, exportReportXlsx, exportReportPdf }] = await Promise.all([
        ensureLotGeometry(),
        import('./utils/reportExporter.js'),
      ]);
      if (!exportAllowed.current) return;
      if (!geometry.hasGeometry) throw new Error('Connect to the database to load the parcel coordinates.');
      const lots = geometry.lots ? filterLots(evaluateLots(geometry.lots)) : filteredLots;
      const exporters = { csv: exportReportCsv, xlsx: exportReportXlsx, pdf: exportReportPdf };
      exporters[format](lots, baseName);
      setIsExportModalOpen(false);
      showToast('success', `${format.toUpperCase()} Exported`, `${baseName}.${format} (${lots.length} lots).`);
    } catch (error) {
      showToast('error', 'Export Failed', error.message);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className={
        'flex flex-col text-slate-900 dark:text-slate-100 transition-colors ' +
        (viewMode === 'table' || viewMode === 'analytics' ? 'bg-[var(--harvest-canvas)] ' : 'bg-slate-50 dark:bg-slate-950 ') +
        'cane-app-shell h-[100dvh] overflow-hidden' +
        (viewMode === 'map' ? ' cane-app-map' : ' cane-app-workspace')
      }
    >
      <Navbar
        isReadOnly={isReadOnly}
        user={user}
        onOpenNewLotModal={() => {
          if (isReadOnly) {
            notifyReadOnly();
            return;
          }
          setPendingPolygonCoords(null);
          setPendingPolygonAreaHa(null);
          setPendingPolygonLat(null);
          setPendingPolygonLng(null);
          setIsNewLotModalOpen(true);
          void ensureLotGeometry();
        }}
        dataSource={dataSource}
        isOnline={isOnline && (isReadOnly || pendingOps.length === 0)}
        onRefresh={isPlantingProjectActive ? reloadPlantingFields : syncLots}
        liveStatus={isPlantingProjectActive ? plantingRealtime.status : liveStatus}
        onRetryLive={isPlantingProjectActive ? plantingRealtime.retry : handleRetryLive}
        onExport={handleExport}
        onExportPlanting={handleExportPlantingCsv}
        plantingDue30Count={plantingDue30Count}
        darkMode={darkMode}
        onToggleDarkMode={toggleDarkMode}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        lots={evaluatedLots}
        isLoading={isLoading}
        hasLoadError={dataSource === 'Sync failed'}
        onQuickScheduleCut={handleQuickScheduleCut}
        onSelectLot={openLotDetails}
        onReviewUnscheduled={() => {
          setStatusFilter('No Date Set');
          handleViewModeChange('table');
        }}
        projectSwitcher={projectSwitcherProps}
      />

      {toast && (
        <div
          className={
            'fixed bottom-5 left-1/2 -translate-x-1/2 z-[1400] max-w-sm w-[calc(100vw-1.5rem)] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 p-4 flex items-start gap-3 transition-all duration-500 transform ' +
            (isToastLeaving
              ? 'opacity-0 -translate-y-2 scale-95 pointer-events-none'
              : 'opacity-100 translate-y-0 scale-100')
          }
        >
          {toast.type === 'error' || toast.type === 'warning' ? (
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0 text-xs">
            <h4 className="font-bold text-slate-900 dark:text-white">
              {toast.title}
            </h4>
            <p className="text-slate-600 dark:text-slate-300 mt-0.5 break-words">
              {toast.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-600 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* FULL-SCREEN MAP MODE vs. DASHBOARD TABLE MODE */}
      {isPlantingProjectActive && viewMode === 'map' && (
        <main className="cane-map-screen flex-1 min-h-0 w-full flex flex-col overflow-hidden">
          <MapLoadBoundary key={activeProjectId}>
            <PlantingMapView
              project={activePlantingProject}
              fields={evaluatedPlantingFields}
              darkMode={darkMode}
              isReadOnly={isReadOnly}
              isLoading={isLoadingPlantingFields}
              loadError={plantingFieldsError}
              onRetry={reloadPlantingFields}
              onDraftChange={handlePlantingDraftChange}
              onStartRegisterField={handleStartRegisterPlantingField}
              onUpdateField={handleUpdatePlantingField}
              onDeleteField={handleDeletePlantingField}
              onMergeFields={handleMergePlantingFields}
              onUnmergeField={handleUnmergePlantingField}
              onSplitField={handleSplitPlantingField}
              onApplyFieldCut={handleApplyPlantingFieldCut}
              onResetFieldCut={handleResetPlantingFieldCut}
              onImportFields={handleImportPlantingFields}
              onEditField={handleStartEditPlantingField}
              drivePhotos={drivePhotos}
              onOpenDrivePhotos={handleOpenDrivePhotos}
              locateFieldRequest={locatePlantingField}
              onConsumeLocateField={handleConsumeLocatePlantingField}
              confirmAction={confirmProjectAction}
              showToast={showToast}
              mapViewGetterRef={plantingMapViewGetterRef}
            />
          </MapLoadBoundary>
        </main>
      )}

      {isPlantingProjectActive && viewMode !== 'map' && (
        <Suspense fallback={null}>
          <PlantingProjectPanel
            project={activePlantingProject}
            fields={evaluatedPlantingFields}
            viewMode={viewMode}
            isReadOnly={isReadOnly}
            user={user}
            isLoading={isLoadingPlantingFields}
            loadError={plantingFieldsError}
            onRetry={reloadPlantingFields}
            onOpenMap={() => handleViewModeChange('map')}
            onLocateField={handleLocatePlantingField}
            onEditField={handleStartEditPlantingField}
            onDeleteField={handleDeletePlantingFieldWithConfirm}
            drivePhotos={drivePhotos}
            onOpenDrivePhotos={handleOpenDrivePhotos}
          />
        </Suspense>
      )}

      {hasOpenedMap && (
        <main
          className={
            'cane-map-screen flex-1 min-h-0 w-full flex-col overflow-hidden ' +
            (!isPlantingProjectActive && viewMode === 'map' ? 'flex' : 'hidden')
          }
        >
          {!isPlantingProjectActive && viewMode === 'map' && !hasMapError && hasGeometry && isMergeMode && !isReadOnly && (() => {
            const selectedLotsList = evaluatedLots.filter((l) =>
              mergeSelectedIds.includes(l.id)
            );
            const combinedAreaHa = selectedLotsList
              .reduce((s, l) => s + (Number(l.areaHa) || 0), 0)
              .toFixed(2);

            const firstLot = selectedLotsList[0] || null;
            const hasPlanterConflict =
              new Set(
                selectedLotsList.map((l) =>
                  String(l.planter || '').trim().toLowerCase()
                )
              ).size > 1;

            const samePlanterLots = firstLot
              ? evaluatedLots.filter(
                  (l) =>
                    l.planter.toLowerCase() === firstLot.planter.toLowerCase() &&
                    l.hacienda.toLowerCase() === firstLot.hacienda.toLowerCase() &&
                    l.plannedHarvestDate === firstLot.plannedHarvestDate &&
                    (l.harvestPrecision || 'exact') === (firstLot.harvestPrecision || 'exact')
                )
              : [];

            const canAutoSelectAll =
              firstLot &&
              !hasPlanterConflict &&
              samePlanterLots.length > mergeSelectedIds.length;

            return (
              <MapActionBar
                mode="merge"
                title="Merge Fields"
                status={
                  <CountChip
                    count={mergeSelectedIds.length}
                    label="selected"
                    detail={mergeSelectedIds.length > 0 ? `${combinedAreaHa} ha` : ''}
                    ready={mergeSelectedIds.length >= 2 && !hasPlanterConflict}
                  />
                }
                hint={
                  mergeSelectedIds.length === 0
                    ? 'Click 2 or more slices of the same planter to merge'
                    : mergeSelectedIds.length === 1
                    ? `Select 1 more slice for ${firstLot?.planter || 'this planter'}`
                    : !hasPlanterConflict
                    ? `Ready to merge into ${mergePrimaryId || mergeSelectedIds[0]}`
                    : undefined
                }
                error={
                  mergeSelectedIds.length >= 2 && hasPlanterConflict
                    ? 'Slices must belong to the same planter'
                    : ''
                }
                busy={isMerging}
                extraControls={
                  <>
                    {mergeSelectedIds.length >= 2 && !hasPlanterConflict && (
                      <label className="inline-flex min-w-0 max-w-[14rem] items-center gap-1.5 text-xs">
                        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Keep ID
                        </span>
                        <select
                          aria-label="Primary lot ID to keep after merging"
                          value={mergePrimaryId || mergeSelectedIds[0]}
                          onChange={(e) => setMergePrimaryId(e.target.value)}
                          className="h-8 min-w-0 flex-1 cursor-pointer truncate rounded-lg border border-slate-300 bg-slate-100/80 px-2 text-xs font-semibold text-slate-900 focus:border-[#047857] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        >
                          {selectedLotsList.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.id} — {l.planter} ({Number(l.areaHa).toFixed(2)} ha)
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {canAutoSelectAll && (
                      <button
                        type="button"
                        onClick={() => {
                          const allIds = samePlanterLots.map((l) => l.id);
                          setMergeSelectedIds(allIds);
                          if (!mergePrimaryId) setMergePrimaryId(allIds[0]);
                        }}
                        title={`Select all ${samePlanterLots.length} matching slices for ${firstLot.planter}`}
                        className="h-7 shrink-0 cursor-pointer rounded-md border border-violet-500/40 bg-violet-500/15 px-2 text-[11px] font-bold text-violet-900 transition-colors hover:bg-violet-500/25 dark:text-violet-200"
                      >
                        +All {samePlanterLots.length} slices
                      </button>
                    )}
                  </>
                }
                secondaryActions={[
                  {
                    key: 'clear',
                    icon: Eraser,
                    label: 'Clear selection',
                    destructive: true,
                    disabled: mergeSelectedIds.length === 0 || isMerging,
                    disabledReason: 'No slices selected',
                    onClick: () => {
                      setMergeSelectedIds([]);
                      setMergePrimaryId('');
                    },
                  },
                ]}
                primaryAction={{
                  label: 'Merge',
                  loadingLabel: 'Merging…',
                  loading: isMerging,
                  disabled: mergeSelectedIds.length < 2 || hasPlanterConflict || isMerging,
                  disabledReason:
                    mergeSelectedIds.length < 2
                      ? 'Select at least 2 slices'
                      : hasPlanterConflict
                      ? 'Slices must belong to the same planter'
                      : '',
                  onClick: async () => {
                    setIsMerging(true);
                    try {
                      const merged = await handleMergeLots(
                        mergeSelectedIds,
                        mergePrimaryId || mergeSelectedIds[0]
                      );
                      if (merged) {
                        setIsMergeMode(false);
                        setMergeSelectedIds([]);
                        setMergePrimaryId('');
                      }
                    } finally {
                      setIsMerging(false);
                    }
                  },
                }}
                onCancel={handleToggleMergeMode}
              />
            );
          })()}

          <MapLoadBoundary onErrorChange={setHasMapError}>
            <ParcelMapView
              isActive={!isPlantingProjectActive && viewMode === 'map'}
              lots={hasGeometry ? evaluatedLots : EMPTY_MAP_LOTS}
              mappingDay={harvestDay}
              isReadOnly={isReadOnly || !hasGeometry}
              canExportMapReport={hasGeometry && !isReadOnly}
              isMergeMode={hasGeometry && !isReadOnly && isMergeMode}
              isSplittingPlot={isSplittingPlot}
              isCuttingHole={isCuttingHole}
              boundaryStatus={!hasGeometry && !isLoading && (
                <div className="max-w-sm rounded-xl border border-[var(--cr-border)] bg-[var(--harvest-surface)]/95 px-4 py-3 text-center text-sm text-[var(--harvest-ink)] shadow-lg" role="alert">
                  <p>Parcel boundaries are unavailable.</p>
                  <button type="button" onClick={() => void ensureLotGeometry()} className="pointer-events-auto mt-2 min-h-11 rounded-md bg-emerald-700 px-3 py-2 text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500">
                    Retry map load
                  </button>
                </div>
              )}
              mergeSelectedIds={mergeSelectedIds}
              onToggleMergeMode={handleToggleMergeMode}
              onSelectLot={handleSelectLotOrMerge}
              onPopupLotChange={setMapFocusedLotId}
              onUpdateLotBoundary={handleUpdateLotBoundary}
              onCreateLotFromPolygon={handleCreateLotFromPolygon}
              onUseSavedLot={handleUseSavedLot}
              onSaveDispatch={handleSaveDispatch}
              onQuickAddLot={handleAddLot}
              onBatchAddLots={handleBatchAddLots}
              drivePhotos={drivePhotos}
              onOpenDrivePhotos={handleOpenDrivePhotos}
              locateLotRequest={locateMapLot}
              newlyRegisteredLot={newlyRegisteredLot}
              subscribeRemoteFlash={subscribeRemoteFlash}
              mapViewGetterRef={mapViewGetterRef}
              isLoadingLots={isLoading && !hasGeometry}
              loadError={dataSource === 'Sync failed' && !hasGeometry}
              onRetryLoad={ensureLotGeometry}
            />
          </MapLoadBoundary>
        </main>
      )}

      {!isPlantingProjectActive && viewMode === 'table' && (
        <main
          ref={tableScrollerRef}
          className="harvest-table-theme cane-table-list flex-1 min-h-0 max-w-[1560px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 flex flex-col gap-3.5 overflow-y-auto tablet:overflow-hidden phone:gap-2 phone:px-2 phone:pt-2"
        >
          <div className="shrink-0 cane-mobile-kpi-wrap">
            <KpiStrip
              lots={evaluatedLots}
              statusFilter={statusFilter}
              onSelectStatus={setStatusFilter}
              isLoading={isLoading}
            />
          </div>

          <div
            ref={stickyToolbarRef}
            className="cane-mobile-sticky-toolbar shrink-0 max-md:sticky max-md:top-0 max-md:z-20"
          >
            <FilterToolbar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              cityFilter={cityFilter}
              onCityChange={setCityFilter}
              cities={cities}
              associationFilter={associationFilter}
              onAssociationChange={setAssociationFilter}
              associations={associations}
              sortBy={sortBy}
              onSortChange={setSortBy}
              viewMode={viewMode}
              onViewModeChange={handleViewModeChange}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              allLots={evaluatedLots}
              filteredCount={filteredLots.length}
              density={density}
              onDensityChange={setDensity}
            />
          </div>

          <PlanterTableView
            isReadOnly={isReadOnly}
            isLoading={isLoading && evaluatedLots.length === 0}
            loadError={dataSource === 'Sync failed' && evaluatedLots.length === 0}
            onRetry={syncLots}
            totalLotsCount={evaluatedLots.length}
            onResetFilters={() => {
              setSearchQuery('');
              setCityFilter('ALL');
              setAssociationFilter('ALL');
              setStatusFilter('ALL');
              setSortBy('harvestDate');
            }}
            onMergeLots={handleMergeLots}
            pageSize={pageSize}
            onPageSizeChange={setPageSize}
            lots={filteredLots}
            density={density}
            onSelectLot={openLotDetails}
            onEditLot={openLotDetailsForEdit}
            onQuickScheduleCut={handleQuickScheduleCut}
            onBulkScheduleHarvest={handleBulkScheduleHarvest}
            subscribeRemoteFlash={subscribeRemoteFlash}
          />
        </main>
      )}

      {!isPlantingProjectActive && viewMode === 'analytics' && (
        <PlanterAnalytics
          lots={filteredLots}
          user={user}
          cities={cities}
          associations={associations}
          city={cityFilter === 'ALL' ? '' : cityFilter}
          association={associationFilter === 'ALL' ? '' : associationFilter}
          onCityChange={(value) => setCityFilter(value || 'ALL')}
          onAssociationChange={(value) => setAssociationFilter(value || 'ALL')}
          hasTableSearchOrStatus={Boolean(searchQuery || statusFilter !== 'ALL')}
          isLoading={isLoading}
          loadError={dataSource === 'Sync failed'}
          chartLoadError={dataSource === 'Sync failed'}
          onRetry={syncLots}
          onSelectLot={openLotDetails}
          scrollContainerRef={analyticsScrollerRef}
          preserveMobileScroll={isMobileScroll}
          liveStatus={liveStatus}
          onRetryLive={handleRetryLive}
        />
      )}

      <LotInspectorDrawer
        lot={isPlantingProjectActive ? null : selectedLot}
        mobileTableSheet={viewMode === 'table'}
        isReadOnly={isReadOnly}
        initialEditMode={!isReadOnly && openDrawerInEditMode}
        initialTab={drawerInitialTab}
        onClose={() => {
          openLotRequest.current++;
          setSelectedLotId(null);
          setOpenDrawerInEditMode(false);
          setDrawerInitialTab('overview');
        }}
        onUpdateLotDetails={handleUpdateLotDetails}
        onDeleteLot={handleDeleteLot}
        onSaveDispatch={handleSaveDispatch}
        onUseSavedLot={handleUseSavedLot}
        lotPhotos={selectedLot ? drivePhotos.getPhotosForLot(selectedLot) : null}
        onOpenFieldPhotos={handleOpenDrivePhotos}
        onEditingChange={handleDrawerEditingChange}
      />

      <DrivePhotosModal
        ref={drivePhotosModalRef}
        drivePhotos={drivePhotos}
        onLocateLot={handleLocateLotFromPhotos}
      />

      <SetHarvestDateModal
        isOpen={!isReadOnly && Boolean(scheduleModalLot)}
        lot={scheduleModalLot}
        onClose={() => setScheduleModalLotId(null)}
        onSaveDispatch={handleSaveDispatch}
      />

      
      {!isPlantingProjectActive && !isReadOnly && viewMode === 'map' && !hasMapError && hasGeometry && (
        <MapLoadBoundary toolsOnly>
          <GisAdvancedTools
            lots={evaluatedLots}
            selectedLot={gisSelectedLot}
            isMergeMode={isMergeMode}
            onSplitModeChange={setIsSplittingPlot}
            onCutHoleModeChange={setIsCuttingHole}
            onLotsUpdated={syncLots}
            onSelectLot={gisSelectLot}
          />
        </MapLoadBoundary>
      )}
      {canUsePlantingProjects && !isReadOnly && Boolean(projectDialogState) && (
        <Suspense fallback={null}>
          <NewMapProjectDialog
            isOpen
            mode={projectDialogState?.mode || 'create'}
            initialProject={projectDialogState?.project || null}
            existingActiveProjects={activePlantingProjectsOnly}
            currentMapView={projectDialogState?.currentMapView || null}
            isReadOnly={isReadOnly}
            onClose={() => setProjectDialogState(null)}
            onSubmit={handleSubmitProjectDialog}
          />
        </Suspense>
      )}

      {canUsePlantingProjects &&
        !isReadOnly &&
        isPlantingProjectActive &&
        (pendingPlantingPolygon?.projectId === activeProjectId || Boolean(editingPlantingField)) && (
          <Suspense fallback={null}>
            <PlantingFieldRegisterDialog
              isOpen
              isReadOnly={isReadOnly}
              projectName={activePlantingProject?.name || ''}
              initialField={editingPlantingField}
              drawnCoordinates={pendingPlantingPolygon?.coordinates || null}
              drawnAreaHa={pendingPlantingPolygon?.areaHa ?? null}
              planterSuggestions={harvestPlanterSuggestions}
              varietySuggestions={projectVarietySuggestions}
              onCancel={() => {
                setPendingPlantingPolygon(null);
                setEditingPlantingField(null);
              }}
              onSave={async (payload) => {
                if (editingPlantingField?.id) {
                  const res = await handleUpdatePlantingField(editingPlantingField.id, payload);
                  if (res?.ok) setEditingPlantingField(null);
                  return res;
                }
                return handleCreatePlantingField(payload);
              }}
            />
          </Suspense>
        )}

      {projectConfirmDialog}

      {!isPlantingProjectActive && !isReadOnly && isNewLotModalOpen && <RegisterLotModal
        isOpen
        onClose={() => {
          setIsNewLotModalOpen(false);
          setSavedRegistrationLot(null);
          setPendingPolygonCoords(null);
          setPendingPolygonAreaHa(null);
          setPendingPolygonLat(null);
          setPendingPolygonLng(null);
        }}
        onAddLot={handleAddLot}
        onSaveSavedLot={handleSaveSavedLot}
        initialSavedLot={savedRegistrationLot}
        existingLots={evaluatedLots}
        initialCoordinates={pendingPolygonCoords}
        initialAreaHa={pendingPolygonAreaHa}
        hasLotGeometry={hasGeometry}
        initialLatitude={pendingPolygonLat}
        initialLongitude={pendingPolygonLng}
      />}

      {!isReadOnly && isExportModalOpen && (
        <div
          onClick={() => setIsExportModalOpen(false)}
          className={'fixed inset-0 z-[1500] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4' +
            (viewMode === 'table' ? ' harvest-table-theme' : '')}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={'w-full max-w-md overflow-hidden select-none ' + (viewMode === 'table'
              ? 'harvest-table-card' : 'bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800')}
          >
            {viewMode !== 'table' && <div className="h-1.5 w-full bg-emerald-600" />}
            <div className="p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className={'text-base font-extrabold ' + (viewMode === 'table' ? 'harvest-table-ink' : 'text-slate-900 dark:text-white')}>
                    Select Export Format
                  </h3>
                  <p className={'text-xs mt-0.5 ' + (viewMode === 'table' ? 'harvest-table-muted' : 'text-slate-500 dark:text-slate-400')}>
                    Exporting <strong>{filteredLots.length}</strong> planter lots (
                    <strong>
                      {filteredLots
                        .reduce((s, l) => s + (Number(l.areaHa) || 0), 0)
                        .toFixed(2)}{' '}
                      ha
                    </strong>
                    ) • Sorted by planter and hacienda
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsExportModalOpen(false)}
                  className={viewMode === 'table'
                    ? 'harvest-table-control grid size-11 shrink-0 place-items-center'
                    : 'p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer'}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => handleExport('xlsx')}
                  disabled={isExporting}
                  className={viewMode === 'table' ? 'harvest-table-control w-full p-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer group' : 'w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500 dark:hover:border-emerald-500 bg-slate-50/70 dark:bg-slate-800/60 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 flex items-center justify-between gap-3 text-left transition-all cursor-pointer group'}
                >
                  <div className="flex items-center gap-3">
                    <span className={viewMode === 'table' ? 'size-10 rounded-[var(--harvest-control-radius)] harvest-table-selected font-bold text-xs grid place-items-center shrink-0' : 'w-10 h-10 rounded-xl bg-emerald-600 text-white font-mono font-black text-xs flex items-center justify-center shrink-0 shadow-xs'}>
                      XLSX
                    </span>
                    <div>
                      <div className={viewMode === 'table' ? 'font-semibold' : 'font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400'}>
                        Excel Workbook (.xlsx)
                      </div>
                      <div className={viewMode === 'table' ? 'harvest-table-muted text-[11px]' : 'text-[11px] text-slate-500 dark:text-slate-400'}>
                        Filterable table with a frozen header and totals
                      </div>
                    </div>
                  </div>
                  <span className={viewMode === 'table' ? 'harvest-table-accent text-[11px] font-semibold shrink-0' : 'px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] shrink-0'}>
                    {isExporting ? 'Preparing…' : 'Download'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleExport('pdf')}
                  disabled={isExporting}
                  className={viewMode === 'table' ? 'harvest-table-control w-full p-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer group' : 'w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-rose-500 dark:hover:border-rose-500 bg-slate-50/70 dark:bg-slate-800/60 hover:bg-rose-50/40 dark:hover:bg-rose-950/30 flex items-center justify-between gap-3 text-left transition-all cursor-pointer group'}
                >
                  <div className="flex items-center gap-3">
                    <span className={viewMode === 'table' ? 'size-10 rounded-[var(--harvest-control-radius)] harvest-table-selected font-bold text-xs grid place-items-center shrink-0' : 'w-10 h-10 rounded-xl bg-rose-600 text-white font-mono font-black text-xs flex items-center justify-center shrink-0 shadow-xs'}>
                      PDF
                    </span>
                    <div>
                      <div className={viewMode === 'table' ? 'font-semibold' : 'font-extrabold text-slate-900 dark:text-white group-hover:text-rose-600 dark:group-hover:text-rose-400'}>
                        PDF Report (.pdf)
                      </div>
                      <div className={viewMode === 'table' ? 'harvest-table-muted text-[11px]' : 'text-[11px] text-slate-500 dark:text-slate-400'}>
                        Landscape A4 with repeating headers and wrapped text
                      </div>
                    </div>
                  </div>
                  <span className={viewMode === 'table' ? 'harvest-table-accent text-[11px] font-semibold shrink-0' : 'px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold text-[11px] shrink-0'}>
                    {isExporting ? 'Preparing…' : 'Download'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  disabled={isExporting}
                  className={viewMode === 'table' ? 'harvest-table-control w-full p-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer group' : 'w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-sky-500 dark:hover:border-sky-500 bg-slate-50/70 dark:bg-slate-800/60 hover:bg-sky-50/40 dark:hover:bg-sky-950/30 flex items-center justify-between gap-3 text-left transition-all cursor-pointer group'}
                >
                  <div className="flex items-center gap-3">
                    <span className={viewMode === 'table' ? 'size-10 rounded-[var(--harvest-control-radius)] harvest-table-selected font-bold text-xs grid place-items-center shrink-0' : 'w-10 h-10 rounded-xl bg-sky-600 text-white font-mono font-black text-xs flex items-center justify-center shrink-0 shadow-xs'}>
                      CSV
                    </span>
                    <div>
                      <div className={viewMode === 'table' ? 'font-semibold' : 'font-extrabold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400'}>
                        CSV Spreadsheet (.csv)
                      </div>
                      <div className={viewMode === 'table' ? 'harvest-table-muted text-[11px]' : 'text-[11px] text-slate-500 dark:text-slate-400'}>
                        Universal comma-separated text file for Excel &amp; GIS
                      </div>
                    </div>
                  </div>
                  <span className={viewMode === 'table' ? 'harvest-table-accent text-[11px] font-semibold shrink-0' : 'px-2.5 py-1 rounded-lg bg-sky-600 text-white font-bold text-[11px] shrink-0'}>
                    {isExporting ? 'Preparing…' : 'Download'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

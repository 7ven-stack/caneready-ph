const IS_DEV = Boolean(import.meta.env.DEV);

const state = {
  labelBuildMs: 0,
  polygonBuildMs: 0,
  labelsOnScreen: 0,
  polygonsOnScreen: 0,
  longTasksCount: 0,
  longTasksMaxMs: 0,
  tileFillMs: 0,
  zoom: null,
  observer: null,
  observerRefs: 0,
  pendingPrintTimer: 0,
  tileWaitStart: 0,
  activeTileLayer: null,
  activeTileLoadHandler: null,
};

function roundMs(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function detachTileWait() {
  if (state.activeTileLayer && state.activeTileLoadHandler) {
    state.activeTileLayer.off('load', state.activeTileLoadHandler);
  }
  state.activeTileLayer = null;
  state.activeTileLoadHandler = null;
}

function printPerfTable() {
  if (!IS_DEV) return;
  clearTimeout(state.pendingPrintTimer);
  state.pendingPrintTimer = 0;

  const row = {
    zoom: state.zoom ?? '-',
    labelBuildMs: roundMs(state.labelBuildMs),
    polygonBuildMs: roundMs(state.polygonBuildMs),
    labelsOnScreen: state.labelsOnScreen,
    polygonsOnScreen: state.polygonsOnScreen,
    longTasksOver50ms: state.longTasksCount,
    longTaskMaxMs: roundMs(state.longTasksMaxMs),
    tileFillMs: roundMs(state.tileFillMs),
  };

  if (typeof window !== 'undefined') {
    window.__canereadyMapPerf = row;
  }
  console.table([row]);
}

export function initMapPerfObserver() {
  if (!IS_DEV || typeof window === 'undefined') {
    return () => {};
  }

  state.observerRefs += 1;
  if (!state.observer && typeof PerformanceObserver !== 'undefined') {
    try {
      const supported = PerformanceObserver.supportedEntryTypes;
      if (!Array.isArray(supported) || supported.includes('longtask')) {
        const obs = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          for (let i = 0; i < entries.length; i += 1) {
            const dur = Number(entries[i].duration) || 0;
            if (dur > 50) {
              state.longTasksCount += 1;
              if (dur > state.longTasksMaxMs) state.longTasksMaxMs = dur;
            }
          }
        });
        obs.observe({ type: 'longtask', buffered: false });
        state.observer = obs;
      }
    } catch {
      // Ignore browsers that reject longtask PerformanceObserver
    }
  }

  return () => {
    state.observerRefs = Math.max(0, state.observerRefs - 1);
    if (state.observerRefs === 0 && state.observer) {
      try {
        state.observer.disconnect();
      } catch {
        // Ignore disconnect error
      }
      state.observer = null;
    }
    clearTimeout(state.pendingPrintTimer);
    state.pendingPrintTimer = 0;
    detachTileWait();
  };
}

export function recordLabelBuild(durationMs, labelsOnScreen) {
  if (!IS_DEV) return;
  state.labelBuildMs = Number(durationMs) || 0;
  state.labelsOnScreen = Number(labelsOnScreen) || 0;
}

export function recordPolygonBuild(durationMs, polygonsOnScreen) {
  if (!IS_DEV) return;
  state.polygonBuildMs = Number(durationMs) || 0;
  state.polygonsOnScreen = Number(polygonsOnScreen) || 0;
}

export function markMapGestureEnd(map, tileLayer) {
  if (!IS_DEV) return;

  state.zoom = map && typeof map.getZoom === 'function' ? map.getZoom() : null;
  clearTimeout(state.pendingPrintTimer);
  detachTileWait();

  const now = performance.now();
  state.tileWaitStart = now;
  state.tileFillMs = 0;

  const tilesLoading = Boolean(tileLayer && tileLayer._loading);
  if (tilesLoading) {
    const onLoad = () => {
      state.tileFillMs = performance.now() - state.tileWaitStart;
      detachTileWait();
      clearTimeout(state.pendingPrintTimer);
      state.pendingPrintTimer = setTimeout(printPerfTable, 60);
    };
    state.activeTileLayer = tileLayer;
    state.activeTileLoadHandler = onLoad;
    tileLayer.once('load', onLoad);
    state.pendingPrintTimer = setTimeout(() => {
      state.tileFillMs = performance.now() - state.tileWaitStart;
      detachTileWait();
      printPerfTable();
    }, 1500);
  } else {
    // Wait briefly so the 120ms-debounced label refresh is included in this single table.
    state.pendingPrintTimer = setTimeout(printPerfTable, 180);
  }
}


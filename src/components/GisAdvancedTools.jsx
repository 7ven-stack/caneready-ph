// GIS_TOOLS_V3
// Unmerge / Cut Hole / Delete Lot.
//  - Click any plotted area on the map: Delete Lot (and Unmerge / Cut Hole where they apply) turn on for it.
//  - The buttons render inside the map's top bar (#gis-toolbar-slot in ParcelMapView).
//    If that slot does not exist, they fall back to a floating bar at the bottom of the screen.
//  - Cut Hole: closes the lot popup, zooms to the lot, outlines the allowed area, and only accepts
//    corners inside the lot. The map then draws the lot with a REAL see-through hole.

import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import { Scissors, Ungroup, Trash2, RotateCcw, Check, X, Eraser } from 'lucide-react';
import {
  unmergeFarmLot,
  cutHoleInFarmLot,
  clearHolesInFarmLot,
  batchDeleteFarmLots,
  computeRingAreaHa,
  getSavedMultiPolygonsMap,
  getSavedHolesMap,
} from '../services/lotService';

// Capture any Leaflet Map instance automatically
if (typeof window !== 'undefined' && L && L.Map && !L.Map.__canereadyHooked) {
  L.Map.__canereadyHooked = true;
  L.Map.addInitHook(function () {
    window.__canereadyMap = this;
  });
}

const SLOT_ID = 'gis-toolbar-slot';
const REFRESH_EVENT = 'caneready:lots-layer-refresh';
const CLOSE_POPUP_EVENT = 'caneready:popup-close';

function findSlot() {
  return typeof document !== 'undefined' ? document.getElementById(SLOT_ID) : null;
}

function fireEvent(name) {
  try {
    window.dispatchEvent(new CustomEvent(name));
  } catch {}
}

// ---- tiny geometry helpers (rings are [[lat, lng], ...]) -------------------------------
function ringContains(ring, lat, lng) {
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

function lotOuterRings(lot, multiMap) {
  const multi =
    Array.isArray(lot.multiCoordinates) && lot.multiCoordinates.length > 1
      ? lot.multiCoordinates
      : multiMap[String(lot.id)];
  if (Array.isArray(multi) && multi.length > 1) {
    return multi.filter((r) => Array.isArray(r) && r.length >= 3);
  }
  return Array.isArray(lot.coordinates) && lot.coordinates.length >= 3 ? [lot.coordinates] : [];
}

function lotHoleRings(lot, holesMap) {
  const h = Array.isArray(lot.holes) && lot.holes.length > 0 ? lot.holes : holesMap[String(lot.id)];
  return Array.isArray(h) ? h.filter((r) => Array.isArray(r) && r.length >= 3) : [];
}

// ---- styles ---------------------------------------------------------------------------
const btnBase =
  'h-8 sm:h-7 px-2 rounded-md font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap';
const btnIdle =
  'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700/80';
const btnOff = 'text-slate-400 dark:text-slate-500 opacity-60';

export default function GisAdvancedTools({
  lots = [],
  selectedLot = null,
  onLotsUpdated,
  onSelectLot,
}) {
  const [isCuttingHole, setIsCuttingHole] = useState(false);
  const [holeTargetLot, setHoleTargetLot] = useState(null);
  const [holePoints, setHolePoints] = useState([]);
  const [busyText, setBusyText] = useState('');
  const [toast, setToast] = useState(null);
  const [holesVersion, setHolesVersion] = useState(0);
  const [slot, setSlot] = useState(findSlot);

  const lotsRef = useRef(lots);
  lotsRef.current = lots;
  const holeTargetRef = useRef(null);
  holeTargetRef.current = holeTargetLot;
  const applyHoleRef = useRef(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4200);
  };

  // Find the top-bar slot (and keep looking, in case the map view mounts later)
  useLayoutEffect(() => {
    const check = () =>
      setSlot((prev) => {
        const el = findSlot();
        return prev === el ? prev : el;
      });
    check();
    const t = setInterval(check, 400);
    return () => clearInterval(t);
  }, []);

  const savedMultiMap = useMemo(() => getSavedMultiPolygonsMap(), [lots, holesVersion]);
  const savedHolesMap = useMemo(() => getSavedHolesMap(), [lots, holesVersion]);

  // The lot every tool acts on: the plotted area you clicked on the map
  const activeLot = useMemo(() => {
    if (!selectedLot) return null;
    return lots.find((l) => String(l.id) === String(selectedLot.id)) || selectedLot;
  }, [lots, selectedLot]);

  const isActiveLotMerged = useMemo(() => {
    if (!activeLot) return false;
    const rings = activeLot.multiCoordinates || savedMultiMap[String(activeLot.id)];
    return Array.isArray(rings) && rings.length > 1;
  }, [activeLot, savedMultiMap]);

  const activeLotHoles = useMemo(
    () => (activeLot ? lotHoleRings(activeLot, savedHolesMap) : []),
    [activeLot, savedHolesMap]
  );

  // ---- Map overlay: thin dashed outline around saved holes ----------------------------
  // (The hole itself is drawn see-through by ParcelMapView, so no dark fill here.)
  useEffect(() => {
    const map = window.__canereadyMap;
    if (!map || !map.addLayer) return;

    const group = L.layerGroup().addTo(map);
    for (const lot of lots) {
      for (const holeRing of lotHoleRings(lot, savedHolesMap)) {
        L.polygon(holeRing, {
          color: '#f43f5e',
          weight: 2,
          dashArray: '5, 5',
          fill: false,
          interactive: false,
        }).addTo(group);
      }
    }
    return () => {
      try {
        map.removeLayer(group);
      } catch {}
    };
  }, [lots, savedHolesMap]);

  // ---- While cutting: outline the lot (the only place you may click) --------------------
  useEffect(() => {
    const map = window.__canereadyMap;
    if (!map || !isCuttingHole || !holeTargetLot) return;

    const group = L.layerGroup().addTo(map);
    const fresh =
      lotsRef.current.find((l) => String(l.id) === String(holeTargetLot.id)) || holeTargetLot;
    for (const ring of lotOuterRings(fresh, getSavedMultiPolygonsMap())) {
      // white halo + yellow dashed line so it is visible on any imagery
      L.polygon(ring, { color: '#ffffff', weight: 6, fill: false, opacity: 0.9, interactive: false }).addTo(group);
      L.polygon(ring, {
        color: '#facc15',
        weight: 3,
        dashArray: '8, 6',
        fill: false,
        interactive: false,
      }).addTo(group);
    }
    return () => {
      try {
        map.removeLayer(group);
      } catch {}
    };
  }, [isCuttingHole, holeTargetLot]);

  // ---- Live preview while drawing a hole ---------------------------------------------------
  useEffect(() => {
    const map = window.__canereadyMap;
    if (!map || !isCuttingHole) return;

    const group = L.layerGroup().addTo(map);

    if (holePoints.length >= 3) {
      L.polygon(holePoints, {
        color: '#f43f5e',
        weight: 2.5,
        dashArray: '6, 4',
        fillColor: '#f43f5e',
        fillOpacity: 0.28,
        interactive: false,
      }).addTo(group);
    } else if (holePoints.length === 2) {
      L.polyline(holePoints, {
        color: '#f43f5e',
        weight: 2.5,
        dashArray: '6, 4',
        interactive: false,
      }).addTo(group);
    }

    holePoints.forEach((pt, idx) => {
      L.circleMarker(pt, {
        radius: idx === 0 ? 6 : 4.5,
        color: '#ffffff',
        weight: 2,
        fillColor: '#e11d48',
        fillOpacity: 1,
        interactive: false,
      }).addTo(group);
    });

    // Rubber-band line from the last point to the mouse cursor
    const rubber = L.polyline([], {
      color: '#f43f5e',
      weight: 2,
      dashArray: '2, 6',
      interactive: false,
    }).addTo(group);
    const last = holePoints[holePoints.length - 1];
    const first = holePoints[0];
    const onMove = (ev) => {
      if (!last) return;
      const pts = [last, [ev.latlng.lat, ev.latlng.lng]];
      if (holePoints.length >= 2) pts.push(first);
      rubber.setLatLngs(pts);
    };
    map.on('mousemove', onMove);

    return () => {
      map.off('mousemove', onMove);
      try {
        map.removeLayer(group);
      } catch {}
    };
  }, [isCuttingHole, holePoints]);

  // ---- Map clicks while cutting: add a corner (only inside the lot) -----------------------
  useEffect(() => {
    const map = window.__canereadyMap;
    if (!map || !map.getContainer) return;
    const container = map.getContainer();
    if (!container) return;

    container.style.cursor = isCuttingHole ? 'crosshair' : '';

    // Double-click zoom would add duplicate points while drawing
    let dblWasEnabled = false;
    if (isCuttingHole && map.doubleClickZoom) {
      dblWasEnabled = map.doubleClickZoom.enabled();
      map.doubleClickZoom.disable();
    }

    const handleCaptureClick = (e) => {
      if (!isCuttingHole) return;
      if (
        e.target.closest('button') ||
        e.target.closest('.leaflet-control') ||
        e.target.closest('.leaflet-popup') ||
        e.target.closest('[data-gis-toolbar]')
      ) {
        return;
      }

      // While cutting, clicks only place corners (never open popups / select other lots)
      e.stopPropagation();
      e.preventDefault();

      const latlng = map.mouseEventToLatLng(e);
      if (!latlng || !Number.isFinite(latlng.lat) || !Number.isFinite(latlng.lng)) return;

      const target = holeTargetRef.current;
      if (target) {
        const fresh =
          lotsRef.current.find((l) => String(l.id) === String(target.id)) || target;
        const rings = lotOuterRings(fresh, getSavedMultiPolygonsMap());
        if (rings.length > 0 && !rings.some((r) => ringContains(r, latlng.lat, latlng.lng))) {
          setToast({ msg: 'Click inside the yellow outline (the parcel).', type: 'warn' });
          setTimeout(() => setToast((prev) => (prev?.type === 'warn' ? null : prev)), 2200);
          return;
        }
      }

      const pt = [Number(latlng.lat.toFixed(6)), Number(latlng.lng.toFixed(6))];
      setHolePoints((prev) => {
        const last = prev[prev.length - 1];
        if (last && Math.abs(last[0] - pt[0]) < 2e-6 && Math.abs(last[1] - pt[1]) < 2e-6) {
          return prev; // ignore accidental double-click on the same spot
        }
        return [...prev, pt];
      });
    };

    container.addEventListener('click', handleCaptureClick, true);
    return () => {
      container.style.cursor = '';
      if (dblWasEnabled && map.doubleClickZoom) map.doubleClickZoom.enable();
      container.removeEventListener('click', handleCaptureClick, true);
    };
  }, [isCuttingHole]);

  // ---- Keyboard shortcuts while cutting: Enter = apply, Esc = cancel, Backspace/Ctrl+Z = undo
  useEffect(() => {
    if (!isCuttingHole) return;
    const onKey = (e) => {
      const tag = String(e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'Escape') {
        setIsCuttingHole(false);
        setHolePoints([]);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (applyHoleRef.current) applyHoleRef.current();
      } else if (e.key === 'Backspace' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        setHolePoints((p) => p.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isCuttingHole]);

  const draftHoleAreaHa = useMemo(() => computeRingAreaHa(holePoints), [holePoints]);

  // ---- Handlers ---------------------------------------------------------------------------
  const handleStartCutHole = () => {
    if (!activeLot) {
      showToast('Click a plotted area on the map first, then press Cut Hole.', 'warn');
      return;
    }

    setHoleTargetLot(activeLot);
    setHolePoints([]);
    setIsCuttingHole(true);

    // Get the lot info popup out of the way
    fireEvent(CLOSE_POPUP_EVENT);

    // Zoom so the whole lot fits on screen (leave room for the control panel at the bottom)
    const map = window.__canereadyMap;
    const rings = lotOuterRings(activeLot, getSavedMultiPolygonsMap());
    if (map && map.fitBounds && rings.length > 0) {
      const bounds = L.latLngBounds(rings.flat().map(([lat, lng]) => [Number(lat), Number(lng)]));
      if (bounds.isValid()) {
        map.fitBounds(bounds, {
          paddingTopLeft: [60, 60],
          paddingBottomRight: [60, 150],
          maxZoom: 19,
          animate: true,
        });
      }
    }
  };

  const handleCancelCut = () => {
    setIsCuttingHole(false);
    setHolePoints([]);
  };

  const handleApplyHole = async () => {
    if (!holeTargetLot || holePoints.length < 3) {
      showToast('Click at least 3 corners inside the lot to cut a hole.', 'warn');
      return;
    }
    const target =
      lotsRef.current.find((l) => String(l.id) === String(holeTargetLot.id)) || holeTargetLot;

    const outerRings = lotOuterRings(target, getSavedMultiPolygonsMap());
    if (outerRings.length > 0) {
      const outside = holePoints.filter(
        ([lat, lng]) => !outerRings.some((r) => ringContains(r, lat, lng))
      ).length;
      if (outside > 0) {
        showToast(
          `${outside} point(s) are outside ${target.id}. Keep the whole hole inside the parcel.`,
          'warn'
        );
        return;
      }
    }
    if (draftHoleAreaHa >= (Number(target.areaHa) || 0) && Number(target.areaHa) > 0) {
      showToast('The hole is as big as the whole lot. Draw a smaller area.', 'warn');
      return;
    }

    setBusyText('Cutting hole...');
    try {
      const res = await cutHoleInFarmLot(target, holePoints);
      if (res.ok) {
        showToast(`Hole cut in ${target.id}: -${res.holeAreaHa} ha (new area ${res.nextAreaHa} ha)`);
        setIsCuttingHole(false);
        setHolePoints([]);
        setHolesVersion((v) => v + 1);
        fireEvent(REFRESH_EVENT);
        if (onLotsUpdated) await onLotsUpdated();
      } else {
        showToast(res.error || 'Failed to save hole', 'error');
      }
    } finally {
      setBusyText('');
    }
  };
  applyHoleRef.current = handleApplyHole;

  const handleClearHoles = async () => {
    if (!activeLot) return;
    if (!window.confirm(`Remove all holes from ${activeLot.id} and restore its full hectarage?`)) {
      return;
    }
    setBusyText('Restoring area...');
    try {
      const res = await clearHolesInFarmLot(activeLot);
      if (res.ok) {
        showToast(`Holes removed from ${activeLot.id} (restored to ${res.nextAreaHa} ha)`);
        setHolesVersion((v) => v + 1);
        fireEvent(REFRESH_EVENT);
        if (onLotsUpdated) await onLotsUpdated();
      } else {
        showToast(res.error || 'Could not remove holes', 'error');
      }
    } finally {
      setBusyText('');
    }
  };

  const handleUnmerge = async () => {
    if (!activeLot || !isActiveLotMerged) {
      showToast('Click a merged (multi-slice) lot on the map to unmerge it.', 'warn');
      return;
    }
    const target = activeLot;
    const rings = target.multiCoordinates || savedMultiMap[String(target.id)] || [];
    if (
      !window.confirm(`Unmerge ${target.id} (${target.planter}) into ${rings.length} separate lots?`)
    ) {
      return;
    }

    setBusyText('Unmerging lot...');
    try {
      const res = await unmergeFarmLot(target, lots);
      if (res.ok) {
        showToast(`Unmerged ${target.id} into ${1 + res.createdLots.length} separate lots!`);
        fireEvent(CLOSE_POPUP_EVENT);
        fireEvent(REFRESH_EVENT);
        if (onLotsUpdated) await onLotsUpdated();
      } else {
        showToast(res.error || 'Could not unmerge lot', 'error');
      }
    } finally {
      setBusyText('');
    }
  };

  const handleDeleteLot = async () => {
    if (!activeLot) {
      showToast('Click a plotted area on the map first, then press Delete Lot.', 'warn');
      return;
    }
    const id = String(activeLot.id);
    const who = activeLot.planter ? ` (${activeLot.planter})` : '';
    if (!window.confirm(`Permanently delete lot ${id}${who}? This cannot be undone.`)) return;

    setBusyText('Deleting lot...');
    try {
      await batchDeleteFarmLots([id]);
      showToast(`Deleted ${id}.`);
      fireEvent(CLOSE_POPUP_EVENT);
      if (onSelectLot) onSelectLot(null);
      fireEvent(REFRESH_EVENT);
      if (onLotsUpdated) await onLotsUpdated();
    } finally {
      setBusyText('');
    }
  };

  // Imperative triggers so other buttons can also invoke these directly
  useEffect(() => {
    window.__canereadyGisActions = {
      startCutHole: handleStartCutHole,
      unmerge: handleUnmerge,
      deleteLot: handleDeleteLot,
      batchDelete: handleDeleteLot,
      clearHoles: handleClearHoles,
    };
  });

  const locked = !!busyText || isCuttingHole;

  // ---- The button dock (rendered into the top bar) ---------------------------------------
  const dock = (
    <div
      data-gis-toolbar="true"
      className="inline-flex items-center h-9 sm:h-8 rounded-lg border border-slate-200 dark:border-slate-700/90 p-0.5 bg-slate-100/90 dark:bg-slate-800/90 gap-0.5 text-[11px]"
    >
      <button
        type="button"
        onClick={handleUnmerge}
        disabled={locked || !isActiveLotMerged}
        aria-label="Unmerge"
        title={
          isActiveLotMerged
            ? `Split ${activeLot?.id} back into separate lots`
            : 'Click a merged lot on the map to unmerge it'
        }
        className={`${btnBase} ${
          isActiveLotMerged
            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40 hover:bg-amber-500/25'
            : btnOff
        }`}
      >
        <Ungroup className="w-3.5 h-3.5" />
        <span className="hidden xl:inline">Unmerge</span>
      </button>

      <button
        type="button"
        onClick={handleStartCutHole}
        disabled={locked || !activeLot}
        aria-label="Cut Hole"
        title={
          activeLot
            ? `Draw a hole inside ${activeLot.id}`
            : 'Click a plotted area on the map first to cut a hole'
        }
        className={`${btnBase} ${
          activeLot
            ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/40 hover:bg-indigo-500/25'
            : btnOff
        }`}
      >
        <Scissors className="w-3.5 h-3.5" />
        <span className="hidden xl:inline">Cut Hole</span>
      </button>

      {activeLotHoles.length > 0 && (
        <button
          type="button"
          onClick={handleClearHoles}
          disabled={locked}
          aria-label="Reset Holes"
          title="Remove the holes and restore the full parcel area"
          className={`${btnBase} font-semibold ${btnIdle} hover:text-rose-600`}
        >
          <Eraser className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Reset Holes ({activeLotHoles.length})</span>
          <span className="xl:hidden">{activeLotHoles.length}</span>
        </button>
      )}

      <button
        type="button"
        onClick={handleDeleteLot}
        disabled={locked || !activeLot}
        aria-label="Delete Lot"
        title={activeLot ? `Delete ${activeLot.id}` : 'Click a plotted area on the map first to delete it'}
        className={`${btnBase} ${
          activeLot ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-2xs' : btnOff
        }`}
      >
        <Trash2 className="w-3.5 h-3.5" />
        <span className="hidden xl:inline">Delete Lot</span>
      </button>
    </div>
  );

  return (
    <>
      {slot ? createPortal(dock, slot) : null}

      {/* Floating layer: toast + the cut-hole control panel (and the dock if there is no top-bar slot) */}
      <div
        data-gis-toolbar="true"
        className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[1100] flex flex-col items-center gap-2 pointer-events-none"
      >
        {toast && (
          <div
            className={`pointer-events-auto px-4 py-2 rounded-xl text-xs font-bold shadow-lg border backdrop-blur-md transition-all ${
              toast.type === 'error'
                ? 'bg-rose-950/90 text-rose-200 border-rose-700'
                : toast.type === 'warn'
                ? 'bg-amber-950/90 text-amber-200 border-amber-700'
                : 'bg-emerald-950/90 text-emerald-200 border-emerald-700'
            }`}
          >
            {toast.msg}
          </div>
        )}

        {isCuttingHole ? (
          <div className="pointer-events-auto flex flex-col items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-slate-900/95 text-white border border-rose-500/60 shadow-2xl backdrop-blur-md text-xs">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-rose-400">
                <Scissors className="w-4 h-4" />
                Cut Hole in {holeTargetLot?.id}
              </span>
              <span className="text-slate-300">
                {holePoints.length === 0
                  ? 'Click corners inside the yellow outline'
                  : holePoints.length < 3
                  ? `Add ${3 - holePoints.length} more corner(s)`
                  : `Hole: -${draftHoleAreaHa} ha. Add more corners, or press Apply`}
              </span>

              <button
                type="button"
                onClick={() => setHolePoints((p) => p.slice(0, -1))}
                disabled={holePoints.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Undo
              </button>

              <button
                type="button"
                onClick={handleApplyHole}
                disabled={holePoints.length < 3 || !!busyText}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 font-bold text-white"
              >
                <Check className="w-3.5 h-3.5" />
                {busyText || `Apply Hole (-${draftHoleAreaHa} ha)`}
              </button>

              <button
                type="button"
                onClick={handleCancelCut}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-slate-300 font-semibold"
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
            </div>
            <span className="text-[10px] text-slate-400">
              Enter = apply &nbsp;•&nbsp; Esc = cancel &nbsp;•&nbsp; Backspace = undo last point
            </span>
          </div>
        ) : (
          !slot && (
            <div className="pointer-events-auto rounded-2xl shadow-xl backdrop-blur-md">
              {dock}
            </div>
          )
        )}
      </div>
    </>
  );
}

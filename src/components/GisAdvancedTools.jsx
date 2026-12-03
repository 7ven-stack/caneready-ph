import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import SplitPlotTool from './SplitPlotTool.jsx';
import { IconButton } from './IconButton.jsx';
import MapActionBar, { CountChip } from './MapActionBar.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import { Scissors, Unlink, CircleMinus, Trash2, RotateCcw, Undo2, Eraser, Check, X, Magnet } from 'lucide-react';
import {
  unmergeFarmLot,
  cutHoleInFarmLot,
  clearHolesInFarmLot,
  batchDeleteFarmLots,
  fixBorderSliversInFarmLot,
  hasLotCuts,
  getSavedMultiPolygonsMap,
  getSavedHolesMap,
} from '../services/lotService';
import {
  getLotOuterRings,
  snapPointToLotBoundary,
  computeCutGeometry,
  canSnapExistingHolesToEdge,
  distanceMeters,
} from '../utils/cutHoleEngine';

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

function lotHoleRings(lot, holesMap) {
  const h =
    Array.isArray(lot?.holes)
      ? lot.holes
      : holesMap[String(lot?.id)];
  return Array.isArray(h) ? h.filter((r) => Array.isArray(r) && r.length >= 3) : [];
}

const btnBase =
  'h-8 sm:h-7 px-2.5 rounded-md border font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap select-none';
const btnIdle =
  'border-transparent text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700/80';
const btnOff = 'border-transparent text-slate-400 dark:text-slate-500 opacity-55';

export default function GisAdvancedTools({
  lots = [],
  selectedLot = null,
  onLotsUpdated,
  onSelectLot,
  isMergeMode = false,
  onSplitModeChange,
  onCutHoleModeChange,
}) {
  const [isCuttingHole, setIsCuttingHole] = useState(false);
  const [holeTargetLot, setHoleTargetLot] = useState(null);
  const [holePoints, setHolePoints] = useState([]);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [busyText, setBusyText] = useState('');
  const [toast, setToast] = useState(null);
  const [holesVersion, setHolesVersion] = useState(0);
  const [slot, setSlot] = useState(findSlot);
  const [split, setSplit] = useState(null);
  const { confirm, confirmDialog } = useConfirm();

  useEffect(() => {
    const onOtherMode = (event) => {
      const nextMode = event.detail?.mode;
      if (nextMode && nextMode !== 'split') setSplit(null);
      if (nextMode && nextMode !== 'cutHole') {
        setIsCuttingHole(false);
        setHolePoints([]);
        setHoleTargetLot(null);
      }
    };
    window.addEventListener('caneready:map-mode-start', onOtherMode);
    return () => window.removeEventListener('caneready:map-mode-start', onOtherMode);
  }, []);

  useEffect(() => {
    onSplitModeChange?.(Boolean(split));
    return () => onSplitModeChange?.(false);
  }, [split, onSplitModeChange]);

  useEffect(() => {
    onCutHoleModeChange?.(Boolean(isCuttingHole));
    return () => onCutHoleModeChange?.(false);
  }, [isCuttingHole, onCutHoleModeChange]);

  const lotsRef = useRef(lots);
  lotsRef.current = lots;
  const holeTargetRef = useRef(null);
  holeTargetRef.current = holeTargetLot;
  const snapEnabledRef = useRef(snapEnabled);
  snapEnabledRef.current = snapEnabled;
  const applyHoleRef = useRef(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4200);
  };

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

  const canFixSliverOnActiveLot = useMemo(() => {
    if (!activeLot || activeLotHoles.length === 0) return false;
    return canSnapExistingHolesToEdge(activeLot, activeLotHoles, savedMultiMap);
  }, [activeLot, activeLotHoles, savedMultiMap]);

  const liveCutPreview = useMemo(() => {
    if (!isCuttingHole || !holeTargetLot || holePoints.length < 3) return null;
    const fresh =
      lots.find((l) => String(l.id) === String(holeTargetLot.id)) || holeTargetLot;
    const existingHoles = lotHoleRings(fresh, savedHolesMap);
    return computeCutGeometry(fresh, holePoints, existingHoles, savedMultiMap);
  }, [isCuttingHole, holeTargetLot, holePoints, lots, savedHolesMap, savedMultiMap]);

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

  useEffect(() => {
    const map = window.__canereadyMap;
    if (!map || !isCuttingHole || !holeTargetLot) return;

    const group = L.layerGroup().addTo(map);
    const fresh =
      lotsRef.current.find((l) => String(l.id) === String(holeTargetLot.id)) || holeTargetLot;
    for (const ring of getLotOuterRings(fresh, getSavedMultiPolygonsMap())) {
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
      try {
        map.removeLayer(group);
      } catch {}
    };
  }, [isCuttingHole, holeTargetLot]);

  useEffect(() => {
    const map = window.__canereadyMap;
    if (!map || !isCuttingHole) return;

    const group = L.layerGroup().addTo(map);
    const freshTarget =
      holeTargetLot &&
      (lotsRef.current.find((l) => String(l.id) === String(holeTargetLot.id)) || holeTargetLot);
    const outerRings = freshTarget
      ? getLotOuterRings(freshTarget, getSavedMultiPolygonsMap())
      : [];

    let shapeLayer = null;
    if (holePoints.length >= 3) {
      shapeLayer = L.polygon(holePoints, {
        color: '#f43f5e',
        weight: 2.5,
        dashArray: '6, 4',
        fillColor: '#f43f5e',
        fillOpacity: 0.3,
        interactive: false,
      }).addTo(group);
    } else if (holePoints.length === 2) {
      shapeLayer = L.polyline(holePoints, {
        color: '#f43f5e',
        weight: 2.5,
        dashArray: '6, 4',
        interactive: false,
      }).addTo(group);
    }

    if (liveCutPreview?.ok && liveCutPreview.previewOuterRings.length > 0) {
      L.polygon(liveCutPreview.previewOuterRings.map((ring) => [ring]), {
        color: '#10b981',
        weight: 3.5,
        fillColor: '#10b981',
        fillOpacity: 0.18,
        interactive: false,
      }).addTo(group);
    }

    const livePts = holePoints.map((pt) => [pt[0], pt[1]]);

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

      const marker = L.marker(pt, { icon: vertexIcon, draggable: true });

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        if (isFirst && applyHoleRef.current) {
          applyHoleRef.current();
        }
      });

      marker.on('drag', (e) => {
        const rawPos = e.target.getLatLng();
        const snapRes = snapEnabledRef.current
          ? snapPointToLotBoundary(rawPos, outerRings, map)
          : { point: [Number(rawPos.lat.toFixed(6)), Number(rawPos.lng.toFixed(6))] };
        livePts[idx] = snapRes.point;
        if (shapeLayer) shapeLayer.setLatLngs(livePts);
      });

      marker.on('dragend', (e) => {
        const rawPos = e.target.getLatLng();
        const snapRes = snapEnabledRef.current
          ? snapPointToLotBoundary(rawPos, outerRings, map)
          : { point: [Number(rawPos.lat.toFixed(6)), Number(rawPos.lng.toFixed(6))] };
        livePts[idx] = snapRes.point;
        setHolePoints(livePts.map((c) => [c[0], c[1]]));
      });

      marker.on('contextmenu', (e) => {
        L.DomEvent.stopPropagation(e);
        setHolePoints((prev) => prev.filter((_, i) => i !== idx));
      });

      marker.addTo(group);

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

        const midMarker = L.marker(midPt, { icon: midIcon, draggable: true });

        midMarker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          setHolePoints((prev) => {
            const copy = [...prev];
            copy.splice(idx + 1, 0, midPt);
            return copy;
          });
        });

        midMarker.on('dragend', (e) => {
          const rawPos = e.target.getLatLng();
          const snapRes = snapEnabledRef.current
            ? snapPointToLotBoundary(rawPos, outerRings, map)
            : { point: [Number(rawPos.lat.toFixed(6)), Number(rawPos.lng.toFixed(6))] };
          setHolePoints((prev) => {
            const copy = [...prev];
            copy.splice(idx + 1, 0, snapRes.point);
            return copy;
          });
        });

        midMarker.addTo(group);
      }
    });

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

    const last = holePoints[holePoints.length - 1];
    const first = holePoints[0];

    const onMove = (ev) => {
      const snapRes = snapEnabledRef.current
        ? snapPointToLotBoundary(ev.latlng, outerRings, map)
        : {
            point: [Number(ev.latlng.lat.toFixed(6)), Number(ev.latlng.lng.toFixed(6))],
            snapped: false,
          };

      if (snapRes.snapped) {
        snapIndicator.setLatLng(snapRes.point);
        snapIndicator.setStyle({ opacity: 1, fillOpacity: 0.95 });
      } else {
        snapIndicator.setStyle({ opacity: 0, fillOpacity: 0 });
      }

      if (!last) return;
      const pts = [last, snapRes.point];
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
  }, [isCuttingHole, holePoints, holeTargetLot, liveCutPreview]);

  useEffect(() => {
    const map = window.__canereadyMap;
    if (!map || !map.getContainer) return;
    const container = map.getContainer();
    if (!container) return;

    container.style.cursor = isCuttingHole ? 'crosshair' : '';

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
        e.target.closest('.cane-hole-vertex-handle') ||
        e.target.closest('.cane-hole-midpoint-handle') ||
        e.target.closest('[data-gis-toolbar]')
      ) {
        return;
      }

      e.stopPropagation();
      e.preventDefault();

      // This capture listener runs before Leaflet can discard clicks after a drag.
      if (map.dragging?.moved() || map.boxZoom?.moved()) return;

      const latlng = map.mouseEventToLatLng(e);
      if (!latlng || !Number.isFinite(latlng.lat) || !Number.isFinite(latlng.lng)) return;

      const target = holeTargetRef.current;
      const fresh =
        target &&
        (lotsRef.current.find((l) => String(l.id) === String(target.id)) || target);
      const outerRings = fresh
        ? getLotOuterRings(fresh, getSavedMultiPolygonsMap())
        : [];

      const snapRes = snapEnabledRef.current
        ? snapPointToLotBoundary(latlng, outerRings, map)
        : {
            point: [Number(latlng.lat.toFixed(6)), Number(latlng.lng.toFixed(6))],
            snapped: false,
          };

      const pt = snapRes.point;

      setHolePoints((prev) => {
        if (prev.length >= 3 && distanceMeters(prev[0], pt) < 1.8) {
          setTimeout(() => {
            if (applyHoleRef.current) applyHoleRef.current();
          }, 0);
          return prev;
        }
        const last = prev[prev.length - 1];
        if (last && distanceMeters(last, pt) < 0.35) {
          return prev;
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
      } else if (
        e.key === 'Backspace' ||
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        setHolePoints((p) => p.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isCuttingHole]);

  const handleStartCutHole = () => {
    if (!activeLot) {
      showToast('Click a plotted area on the map first, then press Cut Hole.', 'warn');
      return;
    }

    setSplit(null);
    window.dispatchEvent(new CustomEvent('caneready:map-mode-start', { detail: { mode: 'cutHole' } }));
    setHoleTargetLot(activeLot);
    setHolePoints([]);
    setIsCuttingHole(true);
    fireEvent(CLOSE_POPUP_EVENT);

    const map = window.__canereadyMap;
    const rings = getLotOuterRings(activeLot, getSavedMultiPolygonsMap());
    if (map && map.fitBounds && rings.length > 0) {
      const bounds = L.latLngBounds(
        rings.flat().map(([lat, lng]) => [Number(lat), Number(lng)])
      );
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
      showToast('Click at least 3 corners to cut a hole or edge notch.', 'warn');
      return;
    }
    const target =
      lotsRef.current.find((l) => String(l.id) === String(holeTargetLot.id)) || holeTargetLot;

    setBusyText('Applying cut...');
    try {
      const res = await cutHoleInFarmLot(target, holePoints);
      if (res.ok) {
        const label = res.mode === 'edge-clip' ? 'Edge cut applied' : 'Hole cut';
        showToast(
          label +
            ' on ' +
            target.id +
            ': -' +
            res.holeAreaHa +
            ' ha (new area ' +
            res.nextAreaHa +
            ' ha)'
        );
        setIsCuttingHole(false);
        setHolePoints([]);
        setHolesVersion((v) => v + 1);
        fireEvent(REFRESH_EVENT);
        if (onLotsUpdated) await onLotsUpdated();
      } else {
        showToast(res.error || 'Failed to apply cut', 'warn');
      }
    } finally {
      setBusyText('');
    }
  };
  applyHoleRef.current = handleApplyHole;

  const handleFixExistingSliver = async () => {
    if (!activeLot) return;

    setBusyText('Snapping cut to border...');
    try {
      const fixed = await fixBorderSliversInFarmLot(activeLot);
      if (!fixed.ok) {
        showToast(fixed.error || 'Could not snap the cut to the border.', 'warn');
        return;
      }
      showToast(
        'Removed border sliver on ' +
          activeLot.id +
          ' (clean area: ' +
          fixed.nextAreaHa +
          ' ha)'
      );
      setHolesVersion((v) => v + 1);
      fireEvent(REFRESH_EVENT);
      if (onLotsUpdated) await onLotsUpdated();
    } finally {
      setBusyText('');
    }
  };

  const handleClearHoles = async () => {
    if (!activeLot) return;
    if (
      !window.confirm(
        'Restore ' + activeLot.id + ' to its full uncut boundary and hectarage?'
      )
    ) {
      return;
    }
    setBusyText('Restoring area...');
    try {
      const res = await clearHolesInFarmLot(activeLot);
      if (res.ok) {
        showToast(
          'Restored ' + activeLot.id + ' to full boundary (' + res.nextAreaHa + ' ha)'
        );
        setHolesVersion((v) => v + 1);
        fireEvent(REFRESH_EVENT);
        if (onLotsUpdated) await onLotsUpdated();
      } else {
        showToast(res.error || 'Could not restore boundary', 'error');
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
    if (!window.confirm(`Unmerge ${target.id} (${target.planter}) into separate parcels?`)) {
      return;
    }

    setBusyText('Unmerging lot...');
    try {
      const res = await unmergeFarmLot(target, lots);
      if (res.ok) {
        showToast(
          'Unmerged ' +
            target.id +
            ' into ' +
            (1 + res.createdLots.length) +
            ' separate lots!'
        );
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
    const targetLot = activeLot;
    const id = String(targetLot.id);
    await confirm({
      title: `Delete lot ${id}?`,
      details: {
        id,
        planter: targetLot.planter || 'Unassigned',
      },
      message: 'This permanently deletes this lot boundary and its saved record. This cannot be undone.',
      confirmLabel: 'Delete lot',
      busyLabel: 'Deleting…',
      onConfirm: async () => {
        setBusyText('Deleting lot...');
        try {
          await batchDeleteFarmLots([targetLot]);
          showToast('Deleted ' + id + '.');
          fireEvent(CLOSE_POPUP_EVENT);
          if (onSelectLot) onSelectLot(null);
          fireEvent(REFRESH_EVENT);
          if (onLotsUpdated) await onLotsUpdated();
        } finally {
          setBusyText('');
        }
      },
    });
  };

  useEffect(() => {
    window.__canereadyGisActions = {
      startCutHole: handleStartCutHole,
      unmerge: handleUnmerge,
      deleteLot: handleDeleteLot,
      batchDelete: handleDeleteLot,
      clearHoles: handleClearHoles,
      fixExistingSliver: handleFixExistingSliver,
    };
  });

  const locked = !!busyText || isCuttingHole || Boolean(split);
  const canResetCut = activeLot && hasLotCuts(activeLot);
  const canSplit = Boolean(activeLot?.rowVersion && activeLot.storedBoundary && !activeLot.pendingSync &&
    !isActiveLotMerged && !isMergeMode);

  function startSplit() {
    if (!canSplit || locked) return;
    const map = window.__canereadyMap;
    const outer = getLotOuterRings(activeLot, savedMultiMap);
    if (!map || outer.length !== 1 || outer[0].length < 3) {
      showToast('Select a single saved boundary before splitting.', 'error');
      return;
    }
    setIsCuttingHole(false);
    setHolePoints([]);
    setHoleTargetLot(null);
    window.dispatchEvent(new CustomEvent('caneready:map-mode-start', { detail: { mode: 'split' } }));
    setSplit({ map, lot: activeLot, rings: [outer[0], ...lotHoleRings(activeLot, savedHolesMap)] });
  }

  const isMobileSheet = Boolean(slot?.closest('.cane-map-tools-sheet'));

  const dock = isMobileSheet ? (
    <div
      data-gis-toolbar="true"
      onClick={(event) => {
        if (event.target.closest('button:enabled')) slot?.closest('.cane-map-tools-sheet')?.close();
      }}
      className="inline-flex items-center gap-0.5 text-[11px]"
    >
      <button
        type="button"
        onClick={startSplit}
        disabled={locked || !canSplit}
        aria-label="Split Plot"
        title={canSplit ? 'Draw a line to divide this lot' : 'Select a saved, unmerged lot to split'}
        className={btnBase + ' ' + (canSplit ? btnIdle : btnOff)}
      >
        <Scissors className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Split Plot</span>
      </button>
      <button
        type="button"
        onClick={handleUnmerge}
        disabled={locked || !isActiveLotMerged}
        aria-label="Unmerge"
        title={
          isActiveLotMerged
            ? 'Split ' + (activeLot?.id || '') + ' back into separate lots'
            : 'Click a merged lot on the map to unmerge it'
        }
        className={
          btnBase +
          ' ' +
          (isActiveLotMerged
            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/25'
            : btnOff)
        }
      >
        <Unlink className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Unmerge</span>
      </button>
      <button
        type="button"
        onClick={handleStartCutHole}
        disabled={locked || !activeLot}
        aria-label="Cut Hole"
        aria-pressed={isCuttingHole}
        title={
          activeLot
            ? 'Cut an interior hole or edge notch on ' + activeLot.id
            : 'Click a plotted area on the map first to cut a hole'
        }
        className={
          btnBase +
          ' ' +
          (isCuttingHole
            ? 'bg-emerald-700 text-white border-emerald-700 shadow-2xs'
            : activeLot
            ? btnIdle
            : btnOff)
        }
      >
        <CircleMinus className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Cut Hole</span>
      </button>
      <button
        type="button"
        onClick={handleClearHoles}
        disabled={locked || !canResetCut}
        aria-label="Reset Cut"
        title={
          canResetCut
            ? 'Remove holes / edge cuts and restore full parcel boundary'
            : 'No holes or cuts on this lot to reset'
        }
        className={btnBase + ' ' + (canResetCut ? btnIdle : btnOff)}
      >
        <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Reset</span>
      </button>
      <button
        type="button"
        onClick={handleDeleteLot}
        disabled={locked || !activeLot}
        aria-label="Delete Lot"
        title={
          activeLot
            ? 'Delete ' + activeLot.id
            : 'Click a plotted area on the map first to delete it'
        }
        className={
          btnBase +
          ' ' +
          (activeLot
            ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-600 shadow-2xs'
            : btnOff)
        }
      >
        <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Delete</span>
      </button>
    </div>
  ) : (
    <div
      data-gis-toolbar="true"
      className="inline-flex items-center gap-0.5"
    >
      <IconButton
        icon={Scissors}
        label="Split Plot"
        onClick={startSplit}
        disabled={locked || !canSplit}
        disabledReason="Select a saved, unmerged lot to split"
      />
      <IconButton
        icon={Unlink}
        label="Unmerge"
        onClick={handleUnmerge}
        disabled={locked || !isActiveLotMerged}
        disabledReason="Click a merged lot on the map to unmerge it"
      />
      <IconButton
        icon={CircleMinus}
        label="Cut Hole"
        isToggle
        active={isCuttingHole}
        onClick={handleStartCutHole}
        disabled={locked || !activeLot}
        disabledReason="Click a plotted area on the map first to cut a hole"
      />
      <IconButton
        icon={RotateCcw}
        label="Reset Cut"
        onClick={handleClearHoles}
        disabled={locked || !canResetCut}
        disabledReason="No holes or cuts on this lot to reset"
      />
      <IconButton
        icon={Trash2}
        label={activeLot ? `Delete ${activeLot.id}` : 'Delete Lot'}
        variant="danger"
        onClick={handleDeleteLot}
        disabled={locked || !activeLot}
        disabledReason="Click a plotted area on the map first to delete it"
      />
    </div>
  );

    const previewHa = liveCutPreview?.ok ? liveCutPreview.holeAreaHa : 0;
  const modeBadge =
    liveCutPreview?.ok && liveCutPreview.mode === 'edge-clip'
      ? 'Edge Cut (Zero Border Sliver)'
      : liveCutPreview?.ok
      ? 'Interior Hole'
      : null;

  return (
    <>
      {slot ? createPortal(dock, slot) : null}
      {split && (
        <SplitPlotTool {...split} onCancel={() => setSplit(null)} onError={(message) => showToast(message, 'error')}
          onSaved={async (newId) => {
            setSplit(null);
            showToast(`Plot split. New lot: ${newId}.`);
            const refreshed = await onLotsUpdated?.();
            if (refreshed?.online && !refreshed.lots?.some((lot) => lot.id === newId)) await onLotsUpdated?.();
          }} />
      )}

      <div
        data-gis-toolbar="true"
        className="cane-gis-overlay fixed bottom-5 left-1/2 -translate-x-1/2 z-[1100] flex flex-col items-center gap-2 pointer-events-none"
      >
        {canFixSliverOnActiveLot && !isCuttingHole && !split && (
          <button
            type="button"
            onClick={handleFixExistingSliver}
            disabled={locked}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xl border border-emerald-400/50 cursor-pointer"
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>Fix Border Sliver on {activeLot?.id}</span>
          </button>
        )}

        {toast && (
          <div
            className={
              'pointer-events-auto px-4 py-2 rounded-xl text-xs font-bold shadow-lg border backdrop-blur-md transition-all ' +
              (toast.type === 'error'
                ? 'bg-rose-950/90 text-rose-200 border-rose-700'
                : toast.type === 'warn'
                ? 'bg-amber-950/90 text-amber-200 border-amber-700'
                : 'bg-emerald-950/90 text-emerald-200 border-emerald-700')
            }
          >
            {toast.msg}
          </div>
        )}

        {isCuttingHole ? (
          <MapActionBar
            mode="cutHole"
            icon={CircleMinus}
            title={'Cut Hole in ' + (holeTargetLot?.id || '')}
            status={
              <CountChip
                count={holePoints.length}
                label="pts"
                detail={holePoints.length >= 3 && liveCutPreview?.ok ? `-${previewHa} ha` : ''}
                ready={holePoints.length >= 3 && Boolean(liveCutPreview?.ok)}
              />
            }
            hint={
              holePoints.length === 0
                ? 'Click or tap to add a corner'
                : holePoints.length < 3
                ? `Add ${3 - holePoints.length} more point${3 - holePoints.length === 1 ? '' : 's'}`
                : liveCutPreview?.ok
                ? `${liveCutPreview.nextAreaHa} ha remaining`
                : undefined
            }
            error={
              holePoints.length >= 3 && liveCutPreview && !liveCutPreview.ok
                ? liveCutPreview.error || 'Adjust corners so the cut intersects the parcel'
                : ''
            }
            busy={Boolean(busyText)}
            onUndo={() => setHolePoints((p) => p.slice(0, -1))}
            secondaryActions={[
              {
                key: 'snap',
                icon: Magnet,
                label: `Snap to edges: ${snapEnabled ? 'On' : 'Off'}`,
                isToggle: true,
                active: snapEnabled,
                onClick: () => setSnapEnabled((s) => !s),
              },
              {
                key: 'undo',
                icon: Undo2,
                label: 'Undo last point',
                shortcut: 'Ctrl+Z',
                disabled: holePoints.length === 0,
                disabledReason: 'No points to undo',
                onClick: () => setHolePoints((p) => p.slice(0, -1)),
              },
              {
                key: 'clear',
                icon: Eraser,
                label: 'Clear points',
                destructive: true,
                disabled: holePoints.length === 0,
                disabledReason: 'No points to clear',
                onClick: () => setHolePoints([]),
              },
            ]}
            primaryAction={{
              label: holePoints.length >= 3 && liveCutPreview?.ok ? `Apply (-${previewHa} ha)` : 'Apply Cut',
              loadingLabel: busyText || 'Saving…',
              loading: Boolean(busyText),
              disabled: holePoints.length < 3 || !liveCutPreview?.ok || Boolean(busyText),
              disabledReason:
                holePoints.length < 3
                  ? 'Add at least 3 points'
                  : liveCutPreview?.error || 'Adjust corners so the cut is valid',
              onClick: handleApplyHole,
            }}
            onCancel={handleCancelCut}
          />
         ) : (
          !slot && Boolean(window.__canereadyMap?.getContainer?.()?.isConnected) && (
            <div className="pointer-events-auto rounded-2xl shadow-xl backdrop-blur-md">
              {dock}
            </div>
          )
        )}
      </div>
      {confirmDialog}
    </>
  );
}

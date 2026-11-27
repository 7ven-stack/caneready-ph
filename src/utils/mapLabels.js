import L from 'leaflet';
import { computeCentroidLatLng } from './caneCalculations.js';

// ---- Level-of-detail & performance constants -----------------------------------
export const LABELS_MIN_ZOOM = 13;
export const LABELS_LARGE_ONLY_ZOOM = 15;
export const LABELS_LARGE_TOP_N = 35;
export const LABELS_DETAIL_MIN_ZOOM = 16;
export const LABELS_KML_MIN_ZOOM = 16;

export const MAX_LABELS_DESKTOP = 150;
export const MAX_LABELS_MOBILE = 60;

export const LABEL_VIEWPORT_PAD_RATIO = 0.2;
export const LABEL_REFRESH_DEBOUNCE_MS = 120;
export const LABEL_CHUNK_SIZE = 30;

const GRID_CELL_W = 140;
const GRID_CELL_H = 32;
const DEFAULT_BOX_W = 110;
const DEFAULT_BOX_H = 24;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(value, maxLen) {
  const str = String(value ?? '').trim();
  if (str.length <= maxLen) return str;
  return str.slice(0, Math.max(1, maxLen - 1)) + '…';
}

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Reuse the app's existing mobile viewport/pointer checks (`useMobileScroll.js` / `ParcelMapView.jsx`).
 */
export function isMobileLabelViewport() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return (
    window.matchMedia('(pointer: coarse) and (max-width: 767px)').matches ||
    window.matchMedia('(width < 768px)').matches
  );
}

function estimateLabelBox(title, { isMobile }) {
  const charW = isMobile ? 5.8 : 6.5;
  const maxW = isMobile ? 108 : 164;
  const minW = isMobile ? 44 : 52;
  // Pill horizontal padding (12px) + collision clearance margin (6px)
  const w = Math.round(Math.max(minW, Math.min(maxW, title.length * charW + 18)));
  // Single-line planter name pill + vertical collision clearance
  const h = isMobile ? 22 : 25;
  return { w, h };
}

function buildGeometryVersion(rings, lot) {
  const firstRing = Array.isArray(rings) && rings.length > 0 ? rings[0] : null;
  const len = Array.isArray(firstRing) ? firstRing.length : 0;
  let geomSig = `${Array.isArray(rings) ? rings.length : 0}:${len}`;
  if (len > 0) {
    const p0 = firstRing[0];
    const pm = firstRing[len >> 1];
    const pl = firstRing[len - 1];
    geomSig += `:${p0?.[0]},${p0?.[1]}:${pm?.[0]},${pm?.[1]}:${pl?.[0]},${pl?.[1]}`;
  }
  return `${geomSig}|${lot.planter || ''}|${lot.updatedAt || ''}`;
}

function buildLotHtml(fullName) {
  const safeName = escapeHtml(fullName);
  return (
    '<div class="cane-map-label-pill" title="' +
    safeName +
    '"><div class="cane-map-label-title">' +
    safeName +
    '</div></div>'
  );
}

/**
 * Compute and cache lot label models by lot id + geometry/metadata version.
 * Rings are Leaflet `[lat, lng]` coordinate arrays; anchor uses `computeCentroidLatLng`
 * from `caneCalculations.js` (expects `[lat, lng]` rings and returns `{ latitude, longitude }`).
 */
export function buildLotLabelModels(lots, getRingsForLot, cacheMap) {
  const models = [];
  const seenIds = new Set();

  for (let i = 0; i < lots.length; i += 1) {
    const lot = lots[i];
    if (!lot) continue;
    const idKey = String(lot.id);
    seenIds.add(idKey);

    const rings = getRingsForLot(lot, i);
    if (!Array.isArray(rings) || rings.length === 0) continue;

    const versionKey = buildGeometryVersion(rings, lot);
    const cached = cacheMap.get(idKey);
    if (cached && cached.versionKey === versionKey) {
      // Refresh lot object reference without recomputing anchor/HTML/boxes
      cached.model.ref = lot;
      models.push(cached.model);
      continue;
    }

    // Leaflet rings are [lat, lng]; computeCentroidLatLng accepts [lat, lng] directly.
    const centroid = computeCentroidLatLng(rings[0]);
    const lat = Number.isFinite(centroid.latitude) ? centroid.latitude : Number(lot.latitude) || 10.8185;
    const lng = Number.isFinite(centroid.longitude) ? centroid.longitude : Number(lot.longitude) || 123.0145;

    const rawPlanter = String(lot.planter || '').trim();
    const fullName = rawPlanter || String(lot.id || '');
    const areaHa = Number(lot.areaHa) || 0;
    const html = buildLotHtml(fullName);

    const model = {
      id: `lot:${idKey}`,
      lotId: lot.id,
      kind: 'lot',
      ref: lot,
      planterKey: rawPlanter.toLowerCase(),
      lat,
      lng,
      latLng: L.latLng(lat, lng),
      areaHa,
      title: fullName,
      html,
      boxDesktop: estimateLabelBox(fullName, { isMobile: false }),
      boxMobile: estimateLabelBox(fullName, { isMobile: true }),
    };

    cacheMap.set(idKey, { versionKey, model });
    models.push(model);
  }

  // Prune stale lot entries no longer present
  if (cacheMap.size > seenIds.size) {
    cacheMap.forEach((_, key) => {
      if (!seenIds.has(key)) cacheMap.delete(key);
    });
  }

  return models;
}

export function buildKmlLabelModel(feat) {
  const fullName = String(feat.name || feat.id || '').trim();
  const safeName = escapeHtml(fullName);
  const lat = Number(feat.latitude);
  const lng = Number(feat.longitude);
  const html =
    '<div class="cane-map-label-pill cane-map-label-pill-kml" title="' +
    safeName +
    '"><div class="cane-map-label-title" style="color:#e0f2fe;">' +
    safeName +
    '</div></div>';

  return {
    id: `kml:${feat.id}`,
    lotId: feat.id,
    kind: 'kml',
    ref: feat,
    planterKey: '',
    lat,
    lng,
    latLng: L.latLng(lat, lng),
    areaHa: Number(feat.areaHa) || 0,
    title: fullName,
    html,
    boxDesktop: estimateLabelBox(fullName, { isMobile: false }),
    boxMobile: estimateLabelBox(fullName, { isMobile: true }),
  };
}

function getBoxSize(model, isMobile) {
  return isMobile ? model.boxMobile : model.boxDesktop;
}

function getGridKey(cx, cy) {
  return (cx << 16) ^ cy;
}

function hasGridCollision(grid, box) {
  const minCx = Math.floor(box.x1 / GRID_CELL_W);
  const maxCx = Math.floor(box.x2 / GRID_CELL_W);
  const minCy = Math.floor(box.y1 / GRID_CELL_H);
  const maxCy = Math.floor(box.y2 / GRID_CELL_H);

  for (let cx = minCx; cx <= maxCx; cx += 1) {
    for (let cy = minCy; cy <= maxCy; cy += 1) {
      const cell = grid.get(getGridKey(cx, cy));
      if (!cell) continue;
      for (let i = 0; i < cell.length; i += 1) {
        const ob = cell[i];
        if (box.x1 < ob.x2 && box.x2 > ob.x1 && box.y1 < ob.y2 && box.y2 > ob.y1) {
          return true;
        }
      }
    }
  }
  return false;
}

function insertGridBox(grid, box) {
  const minCx = Math.floor(box.x1 / GRID_CELL_W);
  const maxCx = Math.floor(box.x2 / GRID_CELL_W);
  const minCy = Math.floor(box.y1 / GRID_CELL_H);
  const maxCy = Math.floor(box.y2 / GRID_CELL_H);

  for (let cx = minCx; cx <= maxCx; cx += 1) {
    for (let cy = minCy; cy <= maxCy; cy += 1) {
      const key = getGridKey(cx, cy);
      let cell = grid.get(key);
      if (!cell) {
        cell = [];
        grid.set(key, cell);
      }
      cell.push(box);
    }
  }
}

/**
 * Select non-overlapping labels inside the padded viewport using LOD thresholds,
 * priority ordering (selected/hovered first, then larger area), spatial grid hash
 * collision detection, and same-planter duplicate anti-stacking.
 */
export function selectVisibleLabels({
  map,
  zoom,
  projection,
  lotItems,
  kmlItems,
  hiddenLots,
  hiddenKmls,
  priorityLotIds,
  isMobile,
}) {
  if (zoom < LABELS_MIN_ZOOM) {
    return { accepted: [], acceptedIds: new Set() };
  }

  const { vw, vh, project } = projection;
  const padX = Math.max(80, vw * LABEL_VIEWPORT_PAD_RATIO);
  const padY = Math.max(80, vh * LABEL_VIEWPORT_PAD_RATIO);
  const maxLabels = isMobile ? MAX_LABELS_MOBILE : MAX_LABELS_DESKTOP;
  const largeOnlyMode = zoom < LABELS_LARGE_ONLY_ZOOM;
  const samePlanterRadius = zoom < 15 ? 180 : 120;
  const samePlanterRadiusSq = samePlanterRadius * samePlanterRadius;

  const candidates = [];
  for (let i = 0; i < lotItems.length; i += 1) {
    const it = lotItems[i];
    if (hiddenLots.has(it.lotId)) continue;
    const rawPt = map.latLngToContainerPoint(it.latLng);
    const pt = project(rawPt);
    if (pt.x >= -padX && pt.x <= vw + padX && pt.y >= -padY && pt.y <= vh + padY) {
      const isPriority = Boolean(priorityLotIds && priorityLotIds.has(it.lotId));
      candidates.push({ it, pt, isPriority });
    }
  }

  if (zoom >= LABELS_KML_MIN_ZOOM && kmlItems.length > 0) {
    for (let i = 0; i < kmlItems.length; i += 1) {
      const it = kmlItems[i];
      if (hiddenKmls.has(it.lotId)) continue;
      const rawPt = map.latLngToContainerPoint(it.latLng);
      const pt = project(rawPt);
      if (pt.x >= -padX && pt.x <= vw + padX && pt.y >= -padY && pt.y <= vh + padY) {
        candidates.push({ it, pt, isPriority: false });
      }
    }
  }

  // Priority order: selected/hovered first -> lots before KML -> largest area first
  candidates.sort((a, b) => {
    if (a.isPriority !== b.isPriority) return a.isPriority ? -1 : 1;
    if (a.it.kind !== b.it.kind) return a.it.kind === 'lot' ? -1 : 1;
    return b.it.areaHa - a.it.areaHa;
  });

  const grid = new Map();
  const placedByPlanter = new Map();
  const accepted = [];
  const acceptedIds = new Set();
  let nonPriorityLotCount = 0;

  for (let i = 0; i < candidates.length && accepted.length < maxLabels; i += 1) {
    const { it, pt, isPriority } = candidates[i];

    // Between LABELS_MIN_ZOOM and LABELS_LARGE_ONLY_ZOOM, keep only top N lots by area (+ priority)
    if (largeOnlyMode && it.kind === 'lot' && !isPriority && nonPriorityLotCount >= LABELS_LARGE_TOP_N) {
      continue;
    }

    const size = getBoxSize(it, isMobile);
    const box = {
      x1: pt.x - size.w / 2,
      y1: pt.y - size.h / 2,
      x2: pt.x + size.w / 2,
      y2: pt.y + size.h / 2,
    };

    // Prevent same-planter duplicate labels from stacking nearby (selected/hovered still wins)
    if (!isPriority && it.planterKey) {
      const prevPts = placedByPlanter.get(it.planterKey);
      if (prevPts) {
        let tooClose = false;
        for (let k = 0; k < prevPts.length; k += 1) {
          const dx = pt.x - prevPts[k].x;
          const dy = pt.y - prevPts[k].y;
          if (dx * dx + dy * dy < samePlanterRadiusSq) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
      }
    }

    if (!isPriority && hasGridCollision(grid, box)) {
      continue;
    }

    insertGridBox(grid, box);
    if (it.planterKey) {
      let pts = placedByPlanter.get(it.planterKey);
      if (!pts) {
        pts = [];
        placedByPlanter.set(it.planterKey, pts);
      }
      pts.push(pt);
    }

    accepted.push({ it, boxW: size.w, boxH: size.h });
    acceptedIds.add(it.id);
    if (it.kind === 'lot' && !isPriority) {
      nonPriorityLotCount += 1;
    }
  }

  return { accepted, acceptedIds };
}

/**
 * Manages DOM element reuse, viewport-projected positioning, chunked mounting (~30/frame),
 * fade-in animation, and in-flight batch cancellation during zoom/pan.
 */
export function createLabelReconciler({
  getMap,
  getLabelLayer,
  getProjection,
  activeLabelsRef,
  getZoomTarget,
}) {
  let batchRafId = 0;
  let batchToken = 0;

  function cancelBatch() {
    batchToken += 1;
    if (batchRafId) {
      cancelAnimationFrame(batchRafId);
      batchRafId = 0;
    }
  }

  function positionSingleLabel(entry, map, projection, origin, zoom, keepInsideViewport) {
    if (entry.zoom !== zoom) {
      entry.worldPoint = map.project(entry.latLng, zoom).round();
      entry.zoom = zoom;
    }
    const point = projection.project(entry.worldPoint.subtract(origin));
    const visible =
      !keepInsideViewport ||
      (point.x >= 0 && point.x <= projection.vw && point.y >= 0 && point.y <= projection.vh);
    const insetX = (entry.boxW || DEFAULT_BOX_W) / 2;
    const insetY = (entry.boxH || DEFAULT_BOX_H) / 2;
    const x = keepInsideViewport ? Math.max(insetX, Math.min(projection.vw - insetX, point.x)) : point.x;
    const y = keepInsideViewport ? Math.max(insetY, Math.min(projection.vh - insetY, point.y)) : point.y;
    const transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    if (entry.element.hidden !== !visible) entry.element.hidden = !visible;
    if (entry.element.style.transform !== transform) entry.element.style.transform = transform;
  }

  function syncPositions() {
    const map = getMap();
    const labels = activeLabelsRef.current;
    if (!map || !labels.size) return;

    const projection = getProjection();
    if (!projection) return;

    const target = getZoomTarget();
    const zoom = target?.zoom ?? map.getZoom();
    const origin = target
      ? map.project(target.center, zoom).subtract(map.getSize().divideBy(2)).round()
      : map.getPixelOrigin().subtract(map.layerPointToContainerPoint([0, 0]));
    const keepInsideViewport = isMobileLabelViewport();

    labels.forEach((entry) => {
      positionSingleLabel(entry, map, projection, origin, zoom, keepInsideViewport);
    });
  }

  function reconcile({
    lotItems,
    kmlItems,
    hiddenLots,
    hiddenKmls,
    priorityLotIds,
    onComplete,
  }) {
    cancelBatch();
    const startMs = typeof performance !== 'undefined' ? performance.now() : 0;

    const map = getMap();
    const labelLayer = getLabelLayer();
    if (!map || !labelLayer || getZoomTarget()) return;

    const zoom = map.getZoom();
    labelLayer.classList.remove('cane-labels-compact');

    const projection = getProjection();
    if (!projection) return;

    const isMobile = isMobileLabelViewport();
    const { accepted, acceptedIds } = selectVisibleLabels({
      map,
      zoom,
      projection,
      lotItems,
      kmlItems,
      hiddenLots,
      hiddenKmls,
      priorityLotIds,
      isMobile,
    });

    const activeLabels = activeLabelsRef.current;

    // 1. Diff remove: remove only labels no longer accepted
    activeLabels.forEach(({ element }, key) => {
      if (!acceptedIds.has(key)) {
        element.remove();
        activeLabels.delete(key);
      }
    });

    // 2. Diff update existing & collect genuinely new labels to create
    const toCreate = [];
    for (let i = 0; i < accepted.length; i += 1) {
      const { it, boxW, boxH } = accepted[i];
      const existing = activeLabels.get(it.id);
      if (existing) {
        existing.boxW = boxW;
        existing.boxH = boxH;
        existing.element.classList.remove('cane-screen-label-enter');
        if (existing.item !== it) {
          const htmlChanged = existing.html !== it.html;
          const coordsChanged = existing.item?.lat !== it.lat || existing.item?.lng !== it.lng;
          existing.item = it;
          if (coordsChanged) {
            existing.latLng = it.latLng;
            existing.zoom = null;
          }
          if (htmlChanged) {
            existing.html = it.html;
            existing.element.innerHTML = it.html;
          }
        }
      } else {
        toCreate.push({ it, boxW, boxH });
      }
    }

    syncPositions();

    if (toCreate.length === 0) {
      if (onComplete) {
        onComplete(
          (typeof performance !== 'undefined' ? performance.now() : 0) - startMs,
          activeLabels.size
        );
      }
      return;
    }

    // 3. Chunked creation (~30 per animation frame) with 120ms opacity fade-in
    const myToken = batchToken;
    const reducedMotion = prefersReducedMotion();
    let offset = 0;

    const mountChunk = () => {
      batchRafId = 0;
      if (myToken !== batchToken || getZoomTarget()) return;

      const curMap = getMap();
      const curLayer = getLabelLayer();
      const curProj = getProjection();
      if (!curMap || !curLayer || !curProj) return;

      const curZoom = curMap.getZoom();
      const curOrigin = curMap.getPixelOrigin().subtract(curMap.layerPointToContainerPoint([0, 0]));
      const keepInside = isMobileLabelViewport();
      const end = Math.min(offset + LABEL_CHUNK_SIZE, toCreate.length);
      const fragment = document.createDocumentFragment();
      const enteredElements = [];

      for (; offset < end; offset += 1) {
        const { it, boxW, boxH } = toCreate[offset];
        if (activeLabels.has(it.id)) continue;

        const element = document.createElement('div');
        element.className = reducedMotion
          ? 'cane-screen-label'
          : 'cane-screen-label cane-screen-label-enter';
        element.innerHTML = it.html;

        const entry = {
          element,
          item: it,
          html: it.html,
          latLng: it.latLng,
          worldPoint: null,
          zoom: null,
          boxW,
          boxH,
        };
        positionSingleLabel(entry, curMap, curProj, curOrigin, curZoom, keepInside);
        activeLabels.set(it.id, entry);
        fragment.appendChild(element);
        if (!reducedMotion) enteredElements.push(element);
      }

      curLayer.appendChild(fragment);

      if (enteredElements.length > 0) {
        requestAnimationFrame(() => {
          for (let i = 0; i < enteredElements.length; i += 1) {
            enteredElements[i].classList.remove('cane-screen-label-enter');
          }
        });
      }

      if (offset < toCreate.length) {
        batchRafId = requestAnimationFrame(mountChunk);
      } else if (onComplete) {
        onComplete(
          (typeof performance !== 'undefined' ? performance.now() : 0) - startMs,
          activeLabels.size
        );
      }
    };

    mountChunk();
  }

  return {
    cancelBatch,
    syncPositions,
    reconcile,
  };
}


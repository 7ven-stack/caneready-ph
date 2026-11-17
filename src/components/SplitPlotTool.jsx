import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { lineString } from '@turf/turf';
import { parcelRingsToGeoJSON, splitPolygon } from '../utils/splitPolygonEngine.js';
import { splitFarmLot } from '../services/lotService.js';

const colors = ['#047857', '#2563eb'];
const action = 'inline-flex min-h-9 items-center rounded-md px-3 text-xs font-semibold focus-visible:outline-emerald-600 disabled:opacity-50';
const boundarySnapPixels = 12;

function snapToPlotEdge(map, latLng, outerRing) {
  const point = map.project(latLng);
  let closest = null;
  let distance = boundarySnapPixels;
  for (let index = 0; index < outerRing.length; index++) {
    const startLatLng = L.latLng(outerRing[index]);
    const endLatLng = L.latLng(outerRing[(index + 1) % outerRing.length]);
    const start = map.project(startLatLng);
    const end = map.project(endLatLng);
    const candidate = L.LineUtil.closestPointOnSegment(point, start, end);
    const gap = point.distanceTo(candidate);
    if (gap > distance) continue;
    distance = gap;
    const fraction = start.distanceTo(candidate) / (start.distanceTo(end) || 1);
    closest = L.latLng(
      startLatLng.lat + fraction * (endLatLng.lat - startLatLng.lat),
      startLatLng.lng + fraction * (endLatLng.lng - startLatLng.lng),
    );
  }
  return closest ?? latLng;
}

const toPosition = ({ lng, lat }) => [lng, lat];

export default function SplitPlotTool({ map, lot, rings, onCancel, onSaved, onError }) {
  const [points, setPoints] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const cutCoordinates = useMemo(() => points.map(({ raw, snapped }, index) =>
    index === 0 || index === points.length - 1 ? snapped : raw), [points]);
  const preview = useMemo(() => {
    if (cutCoordinates.length < 2) return null;
    try {
      return splitPolygon(parcelRingsToGeoJSON(rings), lineString(cutCoordinates));
    } catch {
      return { ok: false, error: 'The saved lot has an invalid boundary.' };
    }
  }, [cutCoordinates, rings]);
  const ready = preview?.ok === true;

  useEffect(() => {
    const container = map.getContainer();
    const previousCursor = container.style.cursor;
    container.style.cursor = 'crosshair';
    const capturePoint = (event) => {
      if (event.target.closest?.('button, .leaflet-control, .leaflet-popup')) return;
      event.stopPropagation();
      event.preventDefault();
      if (saving || ready || map.dragging?.moved() || map.boxZoom?.moved()) return;
      const latLng = map.mouseEventToLatLng(event);
      if (!Number.isFinite(latLng.lat) || !Number.isFinite(latLng.lng)) return;
      const raw = toPosition(latLng);
      const snapped = toPosition(snapToPlotEdge(map, latLng, rings[0]));
      setError('');
      setPoints((current) => current.at(-1)?.raw.every((value, index) => value === raw[index])
        ? current : [...current, { raw, snapped }]);
    };
    const keyboard = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!saving) onCancel();
    };
    container.addEventListener('click', capturePoint, true);
    window.addEventListener('keydown', keyboard, true);
    return () => {
      container.style.cursor = previousCursor;
      container.removeEventListener('click', capturePoint, true);
      window.removeEventListener('keydown', keyboard, true);
    };
  }, [map, saving, onCancel, ready, rings]);

  useEffect(() => {
    const pane = map.getPane('split-preview') ?? map.createPane('split-preview');
    pane.style.zIndex = '610';
    pane.style.pointerEvents = 'none';
    const view = L.layerGroup().addTo(map);
    if (preview?.ok) {
      preview.polygons.forEach((piece, index) => L.geoJSON(piece, {
        pane: 'split-preview', interactive: false,
        style: { color: colors[index], fillColor: colors[index], fillOpacity: 0.55, weight: 3 },
      }).addTo(view));
    }
    const positions = cutCoordinates.map(([lng, lat]) => [lat, lng]);
    if (positions.length > 1) L.polyline(positions, {
      pane: 'split-preview', color: '#fff', dashArray: '7 5', weight: 3, interactive: false,
    }).addTo(view);
    positions.forEach((position) => L.circleMarker(position, {
      pane: 'split-preview', radius: 3.5, color: '#fff', fillColor: '#334155', fillOpacity: 1, interactive: false,
    }).addTo(view));
    return () => { view.remove(); };
  }, [map, cutCoordinates, preview]);

  async function save() {
    if (saving || !preview?.ok) return;
    setSaving(true);
    setError('');
    let result;
    try {
      result = await splitFarmLot(lot, preview.polygons);
    } catch {
      result = { ok: false, error: 'Could not reach the database to save the split.' };
    }
    if (result.ok) {
      onSaved(result.newId);
    } else {
      setSaving(false);
      setError(result.error);
      onError(result.error);
    }
  }

  return (
    <section data-gis-toolbar="true" aria-label="Split plot" className="cane-map-tool-banner fixed left-1/2 top-[58px] z-[1100] w-96 max-w-[calc(100%_-_1.5rem)] -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-3 text-slate-900 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      <h3 className="text-sm font-bold">Split plot {lot.id}</h3>
      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
        {ready ? 'Review both areas, then confirm the split.' : 'Click one edge, then draw across the plot to the opposite edge. Nearby clicks snap to the edge.'}
      </p>
      {preview?.ok && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold" role="status">
          {preview.areasHa.map((hectares, index) => <span key={index} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: colors[index] }} />
            {index === 0 ? 'A · Original lot' : 'B · New lot'} · {hectares.toFixed(2)} ha
          </span>)}
        </div>
      )}
      {preview?.needsEnd && !error ? (
        <p role="status" className="mt-2 text-xs text-slate-600 dark:text-slate-300">{preview.error}</p>
      ) : (error || (preview && !preview.ok)) && (
        <p role="alert" className="mt-2 text-xs text-rose-700 dark:text-rose-300">{error || preview.error}</p>
      )}
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
        The larger piece keeps the original lot ID and its harvest logs.
      </p>
      <div className="mt-2 flex flex-wrap justify-end gap-2">
        <button type="button" disabled={!points.length || saving} onClick={() => { setError(''); setPoints((current) => current.slice(0, -1)); }} className={action + ' border border-slate-300 dark:border-slate-700'}>Undo point</button>
        <button type="button" disabled={!points.length || saving} onClick={() => { setError(''); setPoints([]); }} className={action + ' border border-slate-300 dark:border-slate-700'}>Start over</button>
        <button type="button" disabled={saving} onClick={onCancel} className={action + ' border border-slate-300 dark:border-slate-700'}>Cancel</button>
        <button type="button" disabled={!preview?.ok || saving} onClick={() => void save()} className={action + ' bg-emerald-700 text-white enabled:hover:bg-emerald-800'}>{saving ? 'Saving…' : 'Confirm & save'}</button>
      </div>
    </section>
  );
}

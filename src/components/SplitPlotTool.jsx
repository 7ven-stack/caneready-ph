import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { lineString } from '@turf/turf';
import { Eraser, Undo2 } from 'lucide-react';
import { parcelRingsToGeoJSON, splitPolygon } from '../utils/splitPolygonEngine.js';
import { splitFarmLot } from '../services/lotService.js';
import MapActionBar, { SplitStepIndicator } from './MapActionBar.jsx';

const colors = ['#047857', '#2563eb'];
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

export default function SplitPlotTool({
  map,
  lot,
  rings,
  onCancel,
  onSaved,
  onError,
  onCommitSplit = null,
  title = null,
  infoTooltip = null,
}) {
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
      result = onCommitSplit
        ? await onCommitSplit(lot, preview.polygons)
        : await splitFarmLot(lot, preview.polygons);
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

  const currentStep = points.length === 0 ? 1 : points.length === 1 ? 2 : 3;
  const inlineError = !preview?.needsEnd && (error || (preview && !preview.ok ? preview.error : '')) ? (error || preview.error) : '';

  return (
    <MapActionBar
      mode="split"
      title={title || `Split plot ${lot.id}`}
      status={
        <SplitStepIndicator
          currentStep={currentStep}
          ready={ready}
          areasHa={preview?.ok ? preview.areasHa : []}
          colors={colors}
        />
      }
      hint={preview?.needsEnd && !error ? preview.error : undefined}
      infoTooltip={infoTooltip || 'The larger piece keeps the original lot ID and its harvest logs.'}
      error={inlineError}
      busy={saving}
      onUndo={() => {
        if (points.length && !saving) {
          setError('');
          setPoints((current) => current.slice(0, -1));
        }
      }}
      secondaryActions={[
        {
          key: 'undo',
          icon: Undo2,
          label: 'Undo point',
          shortcut: 'Ctrl+Z',
          disabled: !points.length || saving,
          disabledReason: 'No points to undo',
          onClick: () => {
            setError('');
            setPoints((current) => current.slice(0, -1));
          },
        },
        {
          key: 'clear',
          icon: Eraser,
          label: 'Start over',
          destructive: true,
          disabled: !points.length || saving,
          disabledReason: 'No points to clear',
          onClick: () => {
            setError('');
            setPoints([]);
          },
        },
      ]}
      primaryAction={{
        label: 'Confirm & save',
        loadingLabel: 'Saving…',
        loading: saving,
        disabled: !preview?.ok || saving,
        disabledReason:
          points.length === 0
            ? 'Click an edge of the plot to start'
            : preview?.error || 'Draw across the plot to the opposite edge',
        onClick: () => void save(),
      }}
      onCancel={onCancel}
    />
  );
}

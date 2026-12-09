import L from 'leaflet';
import { getCanonicalStatusBucket, getLotHarvestEntries, getStatusStyles, hasLoggedHarvestOverrun, summarizeKnownHarvestArea } from './caneCalculations.js';
import { getStatusColors } from './statusColors.js';

const WIDTH = 1600;
const HEIGHT = 1132;
const TILE_SIZE = 256;
const CENTER_Y = 610;
const TITLE_WIDTH = 658;
const HEADER_WIDTH = WIDTH - 48;
const IMAGERY_CREDIT = 'Esri, Vantor, Earthstar Geographics, and the GIS User Community';
const MAX_VIEW_ZOOM = 19;
export const REPORT_SIZE = { width: WIDTH, height: HEIGHT };
export const MAP_REPORT_SCALE = { min: 0.5, max: 2 };
export const MAP_REPORT_ZOOM = { min: 25, fit: 100, max: 200 };
export const DEFAULT_PLOT_APPEARANCE = { outlineColor: null, outlineWidth: 0.5, fillColor: null, fillOpacity: 0.62 };

function darkenStatusHex(color, factor = 0.58) {
  const match = typeof color === 'string' && color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return 'rgba(255, 255, 255, 0.6)';
  const raw = match[1].length === 3 ? match[1].split('').map((c) => c + c).join('') : match[1];
  const toHex = (channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0');
  const r = parseInt(raw.slice(0, 2), 16) * factor;
  const g = parseInt(raw.slice(2, 4), 16) * factor;
  const b = parseInt(raw.slice(4, 6), 16) * factor;
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function isSatelliteContrastOutline(outlineColor) {
  if (typeof outlineColor !== 'string') return false;
  const normalized = outlineColor.trim().toLowerCase();
  return normalized === 'satellite-contrast' ||
    normalized === '#f8fafc' ||
    normalized === '#ffffff' ||
    normalized === '#fff' ||
    normalized === 'rgba(255, 255, 255, 0.6)' ||
    normalized === 'rgba(255,255,255,0.6)';
}

export function reportPolygonStyle(zoom, exportScale = 1, options = {}) {
  const { fitZoom, statusFill, fillColor, outlineColor, outlineWidth, fillOpacity, bboxWidth, bboxHeight } = options;
  const rawZoom = Number.isFinite(zoom) ? zoom : 15.5;
  // Do not let outline weight grow when Map zoom exceeds 100% (zoom > fitZoom).
  const effectiveZoom = Number.isFinite(fitZoom) ? Math.min(rawZoom, fitZoom) : rawZoom;
  const zoomFactor = effectiveZoom <= 13 ? 0.85 : effectiveZoom >= 18 ? 1 : 0.85 + ((effectiveZoom - 13) / 5) * 0.15;
  const userWidth = Number.isFinite(outlineWidth) && outlineWidth > 0
    ? Math.min(3, Math.max(0.25, outlineWidth))
    : DEFAULT_PLOT_APPEARANCE.outlineWidth;
  // Final stroke width in OUTPUT pixels: userWidth * 0.5 (thinner when zoomed out), divided by exportScale for ctx.lineWidth.
  let outputWeight = userWidth * 0.5 * (Number.isFinite(outlineWidth) ? 1 : zoomFactor);
  const satelliteContrast = isSatelliteContrastOutline(outlineColor);
  if (satelliteContrast) {
    outputWeight = Math.min(outputWeight, 0.75);
  }
  if (Number.isFinite(bboxWidth) && Number.isFinite(bboxHeight)) {
    const minDim = Math.min(bboxWidth, bboxHeight);
    const maxDim = Math.max(bboxWidth, bboxHeight);
    if (minDim < 6 || maxDim < 10) {
      outputWeight = 0;
    } else if (minDim < 11) {
      outputWeight = Math.min(outputWeight, 0.25);
    }
  }
  const safeScale = Number.isFinite(exportScale) && exportScale > 0 ? exportScale : 1;
  const resolvedFill = fillColor ?? statusFill ?? '#fb7185';
  const resolvedOpacity = Number.isFinite(fillOpacity)
    ? Math.min(0.95, Math.max(0.1, fillOpacity))
    : DEFAULT_PLOT_APPEARANCE.fillOpacity;
  const resolvedColor = satelliteContrast
    ? 'rgba(255, 255, 255, 0.6)'
    : (outlineColor ?? darkenStatusHex(resolvedFill));
  return {
    weight: outputWeight / safeScale,
    outputWeight: Math.round(outputWeight * 1000) / 1000,
    baseWeight: userWidth,
    satelliteContrast,
    color: resolvedColor,
    fillColor: resolvedFill,
    fillOpacity: resolvedOpacity,
  };
}

export function cleanReportSubtitle(value) {
  return String(value ?? '')
    .split(/(?:\s*[/·•|]+\s*)+/)
    .map((part) => part.trim().replace(/^[,;-]+|[,;-]+$/g, '').trim())
    .filter(Boolean)
    .join(' · ');
}

function getSatelliteStatusStyle(statusOrBucket) {
  const bucket = getCanonicalStatusBucket(statusOrBucket);
  const base = getStatusStyles(bucket);
  const unified = getStatusColors(bucket);
  return {
    ...base,
    polygonFill: unified.map.fill,
    polygonStroke: unified.map.stroke,
  };
}

export const MAP_REPORT_RESOLUTIONS = [1, 1.5, 2, 2.5].map((scale) => ({
  width: WIDTH * scale,
  height: HEIGHT * scale,
}));

export function getUniqueReportParcels(parcels) {
  return [...new Map(parcels.map((parcel) => [String(parcel.lot.id), parcel])).values()];
}

export function getMapReportTitle(parcels) {
  if (parcels.length === 1) {
    return [parcels[0].lot.planter || 'Unnamed planter', parcels[0].lot.hacienda].filter(Boolean);
  }
  const planters = new Map();
  for (const { lot } of parcels) {
    const name = lot.planter?.trim();
    const key = name?.normalize('NFC').replace(/[.,;\s]+$/g, '').replace(/\s+/g, ' ').toLowerCase();
    if (key && !planters.has(key)) planters.set(key, name);
  }
  const locations = [...new Set(parcels.map(({ lot }) => lot.hacienda).filter(Boolean))];
  return [
    [...planters.values()].join(', ') || 'Unnamed planters',
    [`${parcels.length} plots`, locations.length === 1 ? locations[0] : `${locations.length} locations`].join(' · '),
  ];
}

export function getReportTextDefaults(parcels, appearance = DEFAULT_PLOT_APPEARANCE) {
  const [title] = getMapReportTitle(parcels);
  const locations = [...new Set(parcels.map(({ lot }) => cleanReportSubtitle(lot.hacienda)).filter(Boolean))];
  const { totalHa, cutHa, percent } = summarizeKnownHarvestArea(parcels.map(({ lot }) => lot));

  return {
    kicker: 'PLOTTED AREA REPORT',
    title,
    subtitle: cleanReportSubtitle(locations.join(' · ')),
    stats: [
      { label: 'Total mapped area', value: `${totalHa.toFixed(2)} ha`, visible: true },
      { label: 'Total harvested area', value: `${cutHa.toFixed(2)} ha`, visible: true },
      { label: '% of area harvested', value: totalHa > 0 ? `${percent.toFixed(1)}%` : '—', visible: true },
    ],
    legendTitle: 'Map legend',
    legendUnscheduled: 'Unscheduled',
    legendSubtitle: appearance.fillColor && appearance.outlineColor ? 'Custom plot colors'
      : appearance.fillColor ? 'Outline shows harvest status'
      : appearance.outlineColor ? 'Fill shows harvest status'
      : '',
    showLegend: true,
  };
}

function loadImage(src, signal, errorMessage, remote = false) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const image = new Image();
    if (remote) image.crossOrigin = 'anonymous';
    const finish = (error) => {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      image.onload = null;
      image.onerror = null;
      if (error) {
        image.removeAttribute('src');
        reject(error);
      } else resolve(image);
    };
    const cancel = () => finish(signal.reason);
    const timeout = setTimeout(() => finish(new Error(errorMessage)), 12000);
    signal.addEventListener('abort', cancel, { once: true });
    image.onload = () => finish();
    image.onerror = () => finish(new Error(errorMessage));
    image.src = src;
  });
}

function fitParcel(polygons, imagery, outputScale, headerOffset, mapZoom) {
  const crs = L.CRS.EPSG3857;
  const allPoints = polygons.flatMap(([outer]) => outer);
  const bounds = L.bounds(allPoints.map((point) => crs.latLngToPoint(L.latLng(point), 0)));
  const size = bounds.getSize();
  if (!Number.isFinite(size.x) || !Number.isFinite(size.y) || size.x <= 0 || size.y <= 0) {
    throw new Error('This lot needs a valid plotted boundary before it can be exported.');
  }
  // Auto-fit so plots fill ~65% (60-70%) of the available map frame with balanced padding.
  const centerY = CENTER_Y + headerOffset / 2;
  const fitCenter = bounds.getCenter();
  const minTileZoom = imagery.minNativeZoom ?? 0;
  // Keep the full frame inside the imagery's projected latitude range.
  const minViewZoom = Math.max(minTileZoom, Math.log2(Math.max(
    WIDTH / TILE_SIZE, centerY / fitCenter.y, (HEIGHT - centerY) / (TILE_SIZE - fitCenter.y),
  )));
  const fitZoom = Math.max(minViewZoom, Math.min(MAX_VIEW_ZOOM,
    Math.log2(Math.min(1040 / size.x, (640 - headerOffset) / size.y))));
  const { min, fit, max } = MAP_REPORT_ZOOM;
  const minZoom = Math.max(min, Math.min(fit, Math.ceil(fit * 2 ** (minViewZoom - fitZoom))));
  const percent = Math.max(minZoom, Math.min(max, Number.isFinite(mapZoom) ? mapZoom : fit));
  const zoomFactor = percent / fit;
  const zoom = fitZoom + Math.log2(zoomFactor);
  const tileZoom = Math.min(imagery.maxNativeZoom, Math.max(minTileZoom, Math.floor(zoom + Math.log2(outputScale))));
  const scale = 2 ** (zoom - tileZoom);
  const center = fitCenter.multiplyBy(2 ** tileZoom);
  const origin = center.subtract(L.point(WIDTH / 2, centerY).divideBy(scale));
  const project = (point) => crs.latLngToPoint(L.latLng(point), tileZoom).subtract(origin).multiplyBy(scale);
  const avgLat = allPoints.reduce((sum, pt) => sum + (Number(Array.isArray(pt) ? pt[0] : pt?.lat) || 10.8), 0) / Math.max(1, allPoints.length);
  const metersPerPixel = (40075016.686 * Math.cos((avgLat * Math.PI) / 180)) / (256 * (2 ** zoom));
  return { origin, tileZoom, scale, project, centerY, halfSize: size.multiplyBy(2 ** zoom / 2), metersPerPixel,
    zoom, fitZoom, zoomFactor, zoomRange: { min: minZoom, max } };
}

async function drawImagery(ctx, view, imagery, signal, outputScale) {
  const { origin, tileZoom, scale } = view;
  const end = origin.add(L.point(WIDTH, HEIGHT).divideBy(scale));
  const tiles = [];
  const tileCount = 2 ** tileZoom;
  const coverageCanvas = document.createElement('canvas');
  coverageCanvas.width = coverageCanvas.height = 32;
  const coverage = coverageCanvas.getContext('2d', { willReadFrequently: true });
  const loadedTiles = new Map();
  const loadTile = (x, y, z) => {
    const url = L.Util.template(imagery.url, { x, y, z });
    if (!loadedTiles.has(url)) {
      const loading = loadImage(url, signal, 'Satellite imagery could not be loaded. Check your connection and try again.', true)
        .then((image) => isPlaceholderTile(image, coverage) ? null : image);
      loadedTiles.set(url, loading);
    }
    return loadedTiles.get(url);
  };
  for (let y = Math.max(0, Math.floor(origin.y / TILE_SIZE)); y < Math.min(tileCount, Math.ceil(end.y / TILE_SIZE)); y += 1) {
    for (let x = Math.floor(origin.x / TILE_SIZE); x < Math.ceil(end.x / TILE_SIZE); x += 1) {
      tiles.push({ x, y });
    }
  }
  // Snap shared tile edges to output pixels to avoid seams at fractional scales.
  const outputPixel = (coordinate) => Math.round(coordinate * scale * outputScale) / outputScale;
  for (let start = 0; start < tiles.length; start += 8) {
    await Promise.all(tiles.slice(start, start + 8).map(async ({ x, y }) => {
      const left = outputPixel(x * TILE_SIZE - origin.x);
      const top = outputPixel(y * TILE_SIZE - origin.y);
      const right = outputPixel((x + 1) * TILE_SIZE - origin.x);
      const bottom = outputPixel((y + 1) * TILE_SIZE - origin.y);
      const wrappedX = ((x % tileCount) + tileCount) % tileCount;
      // Use a nearby parent only for a tile with no coverage to preserve surrounding detail.
      const minZoom = Math.max(imagery.minNativeZoom ?? 0, tileZoom - 2);
      for (let z = tileZoom; z >= minZoom; z -= 1) {
        const factor = 2 ** (tileZoom - z);
        const image = await loadTile(Math.floor(wrappedX / factor), Math.floor(y / factor), z);
        if (!image) continue;
        const cropWidth = image.naturalWidth / factor;
        const cropHeight = image.naturalHeight / factor;
        ctx.drawImage(image, (wrappedX % factor) * cropWidth, (y % factor) * cropHeight, cropWidth, cropHeight,
          left, top, right - left, bottom - top);
        return;
      }
      throw new Error('Satellite imagery is unavailable for part of this map. Try a different map zoom.');
    }));
  }
  ctx.fillStyle = 'rgba(15, 23, 42, .15)';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

// Same buckets and colors as the live map (getStatusStyles), listed in a fixed order.
const STATUS_LEGEND = [
  ['Harvest Ongoing', 'Harvest ongoing'],
  ['Harvest Due', 'Due for harvest'],
  ['Partially Harvested', 'Partially harvested'],
  ['Upcoming', 'Upcoming harvest'],
  ['Planned Later', 'Scheduled later'],
  ['No Date Set', 'Unscheduled'],
  ['Fully Harvested', 'Fully harvested'],
];

// One legend entry per harvest status that actually appears in this report.
function buildStatusLegend(parcels) {
  const counts = new Map();
  for (const { lot } of parcels) {
    const bucket = getCanonicalStatusBucket(lot.status);
    counts.set(bucket, (counts.get(bucket) || 0) + 1);
  }
  return STATUS_LEGEND.filter(([bucket]) => counts.has(bucket)).map(([bucket, label]) => ({
    bucket,
    label,
    count: counts.get(bucket),
    style: getSatelliteStatusStyle(bucket),
  }));
}

function polygonPath(rings, project) {
  const path = new Path2D();
  for (const ring of rings) {
    ring.forEach((point, index) => {
      const { x, y } = project(point);
      if (index === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    path.closePath();
  }
  return path;
}

function drawHatch(ctx, path, parcelPath) {
  ctx.save();
  ctx.clip(parcelPath, 'evenodd');
  ctx.clip(path);
  ctx.fillStyle = 'rgba(245, 158, 11, .35)';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let x = -HEIGHT; x < WIDTH; x += 16) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x + HEIGHT, HEIGHT);
  }
  ctx.stroke();
  ctx.restore();
}

function drawTransformed(ctx, box, transform, draw) {
  if (!transform || !box) {
    draw();
    return;
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  ctx.save();
  if (transform.dx || transform.dy) {
    ctx.translate(transform.dx || 0, transform.dy || 0);
  }
  ctx.translate(x, y);
  ctx.rotate(transform.angle || 0);
  ctx.scale(transform.scale ?? 1, transform.scale ?? 1);
  ctx.translate(-x, -y);
  draw();
  ctx.restore();
}

function drawPlots(ctx, plots, view, canvasScale = 1, mapScale = 1) {
  for (const { path, style, cutPaths, appearance, box, transform } of plots) drawTransformed(ctx, box, transform, () => {
    const plotScale = transform?.scale ?? 1;
    const exportScale = canvasScale * plotScale;
    const onScreenScale = mapScale * plotScale;
    const polyStyle = reportPolygonStyle(view?.zoom, exportScale, {
      fitZoom: view?.fitZoom,
      statusFill: style.polygonFill,
      fillColor: appearance.fillColor,
      outlineColor: appearance.outlineColor,
      outlineWidth: appearance.outlineWidth,
      fillOpacity: appearance.fillOpacity,
      bboxWidth: box.width * onScreenScale,
      bboxHeight: box.height * onScreenScale,
    });
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.globalAlpha = polyStyle.fillOpacity;
    ctx.fillStyle = polyStyle.fillColor;
    ctx.fill(path, 'evenodd');
    ctx.globalAlpha = 1;
    for (const cut of cutPaths) drawHatch(ctx, cut, path);
    if (polyStyle.weight > 0) {
      ctx.strokeStyle = polyStyle.color;
      ctx.lineWidth = polyStyle.weight;
      ctx.stroke(path);
    }
    ctx.restore();
  });
}

function panel(ctx, x, y, width, height, color) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 12);
  ctx.fillStyle = color;
  ctx.fill();
}

function write(ctx, value, x, y, { size = 24, bold = false, color = '#fff', width = WIDTH } = {}) {
  ctx.font = `${bold ? 700 : 400} ${size}px Arial, sans-serif`;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y, width);
}

function fitBannerLine(ctx, value, width) {
  if (ctx.measureText(value).width <= width) return value;
  const characters = Array.from(value);
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${characters.slice(0, middle).join('').trimEnd()}…`).width <= width) low = middle;
    else high = middle - 1;
  }
  return `${characters.slice(0, low).join('').trimEnd()}…`;
}

function metricLines(ctx, value, width, size, bold = false) {
  ctx.font = `${bold ? 700 : 400} ${size}px Arial, sans-serif`;
  const words = value.trim().split(/\s+/);
  let firstLine = words[0];
  let nextWord = 1;
  while (nextWord < words.length) {
    const candidate = `${firstLine} ${words[nextWord]}`;
    if (ctx.measureText(candidate).width > width) break;
    firstLine = candidate;
    nextWord += 1;
  }
  const lines = [fitBannerLine(ctx, firstLine, width)];
  if (nextWord < words.length) lines.push(fitBannerLine(ctx, words.slice(nextWord).join(' '), width));
  return lines;
}

function layoutReportTitle(ctx, [title, subtitle], titleWidth = TITLE_WIDTH) {
  const words = title.split(/\s+/);
  for (let size = 37; size > 0; size -= 1) {
    const lines = [];
    let line = '';
    ctx.font = `700 ${size}px Arial, sans-serif`;
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(candidate).width > titleWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    lines.push(line);
    const lineHeight = Math.ceil(size * 1.15);
    const headerOffset = (lines.length - 1) * lineHeight;
    if (headerOffset <= 135 || size === 1) {
      return { lines: lines.map((line) => fitBannerLine(ctx, line, titleWidth)), size, lineHeight, headerOffset, subtitle };
    }
  }
}

export function getReportPhotoFrames(headerOffset) {
  const frameWidth = 380;
  const frameHeight = 360;
  const right = WIDTH - frameWidth - 26;
  const bottom = HEIGHT - frameHeight - 76;
  const top = 172 + headerOffset;
  return [[26, top], [right, top], [26, bottom], [right, bottom]]
    .map(([x, y]) => ({ x, y, width: frameWidth, height: frameHeight }));
}

function layoutPhoto(photo, { slot, center }, headerOffset) {
  const { x: frameX, y: frameY, width: frameWidth, height: frameHeight } = getReportPhotoFrames(headerOffset)[slot];
  const ratio = Math.min(frameWidth / photo.naturalWidth, frameHeight / photo.naturalHeight);
  const width = photo.naturalWidth * ratio;
  const height = photo.naturalHeight * ratio;
  const box = {
    x: frameX + (frameWidth - width) / 2,
    y: frameY + (slot >= 2 ? frameHeight - height : 0),
    width,
    height,
  };
  return center ? moveBox(box, center, 152 + headerOffset) : box;
}

function moveBox(box, center, minY) {
  return {
    ...box,
    x: Math.max(4, Math.min(WIDTH - box.width - 4, center.x - box.width / 2)),
    y: Math.max(minY, Math.min(HEIGHT - box.height - 4, center.y - box.height / 2)),
  };
}

function transformPoint(point, box, transform, inverse = false) {
  if (!transform) return point;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const angle = inverse ? -transform.angle : transform.angle;
  const scale = inverse ? 1 / transform.scale : transform.scale;
  const dx = (point.x - x) * scale;
  const dy = (point.y - y) * scale;
  return { x: x + dx * Math.cos(angle) - dy * Math.sin(angle), y: y + dx * Math.sin(angle) + dy * Math.cos(angle) };
}

function scaleMapReportPoint(point, scale, centerY = HEIGHT / 2) {
  if (scale === 1) return point;
  const y = centerY / HEIGHT;
  return { x: 0.5 + (point.x - 0.5) * scale, y: y + (point.y - y) * scale };
}

function anchorArrow(arrow, photo, transform) {
  const { x, y } = transformPoint({ x: arrow.end.x * WIDTH, y: arrow.end.y * HEIGHT }, photo, transform, true);
  const right = photo.x + photo.width;
  const bottom = photo.y + photo.height;
  const nearestX = Math.max(photo.x, Math.min(right, x));
  const nearestY = Math.max(photo.y, Math.min(bottom, y));
  const edges = [[photo.x, nearestY], [right, nearestY], [nearestX, photo.y], [nearestX, bottom]];
  const [startX, startY] = edges.reduce((best, point) =>
    Math.hypot(point[0] - x, point[1] - y) < Math.hypot(best[0] - x, best[1] - y) ? point : best);
  const start = transformPoint({ x: startX, y: startY }, photo, transform);
  return { ...arrow, start: { x: start.x / WIDTH, y: start.y / HEIGHT } };
}

// Where an arrow sits until the user moves it: from the photo's inner edge toward
// the parcel, stopping just outside it. Points are fractions (0-1) of the report,
// so a custom position stays correct at every export resolution.
function defaultArrow({ x, y, width, height }, index, { halfSize, centerY }) {
  const startX = index % 2 ? x : x + width;
  const startY = y + height / 2;
  const dx = startX - WIDTH / 2;
  const dy = startY - centerY;
  const edge = Math.min((halfSize.x + 16) / Math.abs(dx), (halfSize.y + 16) / Math.abs(dy));
  const endX = WIDTH / 2 + dx * edge;
  const endY = centerY + dy * edge;
  return {
    start: { x: startX / WIDTH, y: startY / HEIGHT },
    end: { x: endX / WIDTH, y: endY / HEIGHT },
  };
}

function drawArrow(ctx, { start, end }) {
  const startX = start.x * WIDTH;
  const startY = start.y * HEIGHT;
  const endX = end.x * WIDTH;
  const endY = end.y * HEIGHT;
  const angle = Math.atan2(endY - startY, endX - startX);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(endX, endY);
  ctx.setLineDash([16, 10]);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(15, 23, 42, .6)';
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(endX - 20 * Math.cos(angle - 0.55), endY - 20 * Math.sin(angle - 0.55));
  ctx.lineTo(endX, endY);
  ctx.lineTo(endX - 20 * Math.cos(angle + 0.55), endY - 20 * Math.sin(angle + 0.55));
  ctx.stroke();
  ctx.restore();
}

function drawPhoto(ctx, photo, { x, y, width, height }) {
  panel(ctx, x - 4, y - 4, width + 8, height + 8, '#fff');
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 8);
  ctx.clip();
  ctx.drawImage(photo, x, y, width, height);
  ctx.restore();
}

function getReportNotes(exceedsParcelArea, entries, cuts) {
  const missingCuts = entries.some((entry) => entry.areaHa !== null && !entry.coordinates);
  const notes = [];
  if (exceedsParcelArea) notes.push({ text: 'Logged harvest exceeds parcel area.', color: '#9a3412' });
  if (missingCuts) {
    notes.push({
      text: cuts.length ? 'Some logged cuts have no saved boundary.' : 'Harvest logged. No cut boundary is shown.',
      color: '#475569',
    });
  }

  return notes;
}

function getLegendContent(legend, cuts, parcelCount, notes) {
  // Legend: one row per harvest status shown on the map (+ mapped cuts), two columns when crowded.
  const items = [
    ...legend.map(({ bucket, label, count, style }) => ({
      kind: 'status',
      style,
      field: bucket === 'No Date Set' ? 'legendUnscheduled' : null,
      text: label,
      suffix: parcelCount > 1 ? ` · ${count} ${count === 1 ? 'plot' : 'plots'}` : '',
    })),
    ...(cuts.length ? [{ kind: 'cut', text: 'Mapped harvest cut' }] : []),
  ];
  const columns = items.length > 3 ? 2 : 1;
  const perColumn = Math.ceil(items.length / columns);
  return { items, columns, perColumn, width: columns === 2 ? 440 : 260, height: 48 + (perColumn + notes.length) * 28 };
}

function layoutReportLabels(ctx, text, legend, legendCenter, exceedsParcelArea, headerSize, legendSize, harvestRatio = 0, showCustomLegendNote = false) {
  const visibleStats = text.stats.map((stat, index) => ({ ...stat, index }))
    .filter(({ visible, label, value }) => visible && (label.trim() || value.trim()));
  const width = Math.min(HEADER_WIDTH, Math.max(620, headerSize?.width ?? HEADER_WIDTH));
  const sideTitleWidth = Math.round(TITLE_WIDTH * width / HEADER_WIDTH);
  const metricGap = 14;
  const gapWidth = Math.max(0, visibleStats.length - 1) * metricGap;
  const sideMetricWidth = (width - sideTitleWidth - 92 - gapWidth) / Math.max(1, visibleStats.length);
  const stackMetrics = visibleStats.length > 0 && sideMetricWidth < 172;
  const titleWidth = !visibleStats.length || stackMetrics ? width - 52 : sideTitleWidth;
  const metricWidth = stackMetrics ? (width - 52 - gapWidth) / visibleStats.length : sideMetricWidth;
  const metricTextWidth = metricWidth - 36;
  const metricText = visibleStats.map(({ label, value, index }) => ({
    index,
    label: metricLines(ctx, label, metricTextWidth, 17),
    value: metricLines(ctx, value, metricTextWidth, 28, true),
  }));
  const metricHeight = Math.max(82, ...metricText.map(({ label, value }) => 82 + (label.length - 1) * 20 + (value.length - 1) * 32));
  const cleanedSubtitle = cleanReportSubtitle(text.subtitle);
  const { lines, size, lineHeight, headerOffset: titleOffset } = layoutReportTitle(ctx, [text.title, cleanedSubtitle], titleWidth);
  const titleHeight = 122 + titleOffset;
  const statsBlockHeight = visibleStats.length ? metricHeight + 16 : 0;
  const contentHeight = stackMetrics ? titleHeight + statsBlockHeight + 8 : Math.max(titleHeight, statsBlockHeight + 32);
  const height = Math.max(contentHeight, Math.min(320, headerSize?.height ?? 0));
  const headerOffset = height - 124;
  const headerBox = { x: 24, y: 24, width, height };
  const labels = [];
  const hitAreas = new Map();
  function add(field, value, x, y, style, fit = false) {
    ctx.font = `${style.bold ? 700 : 400} ${style.size}px Arial, sans-serif`;
    const displayed = fit ? fitBannerLine(ctx, value, style.width) : value;
    labels.push({ field, value: displayed, x, y, style });
    const measuredWidth = Math.min(style.width, Math.max(48, ctx.measureText(displayed).width + 6));
    const top = y - style.size;
    const first = hitAreas.get(field);
    hitAreas.set(field, { field, x, y: first?.y ?? top, width: Math.max(first?.width ?? 0, measuredWidth), height: y + 4 - (first?.y ?? top) });
  }
  const titleY = (height - contentHeight) / 2 + (stackMetrics ? 0 : (contentHeight - titleHeight) / 2);
  add('kicker', String(text.kicker || 'PLOTTED AREA REPORT').toUpperCase(), 50, 52 + titleY, { size: 14, bold: true, color: '#047857', width: titleWidth }, true);
  lines.forEach((line, index) => add('title', line, 50, 92 + titleY + index * lineHeight, { size: Math.min(size, 34), bold: true, color: '#0f172a', width: titleWidth }));
  if (cleanedSubtitle) {
    add('subtitle', cleanedSubtitle, 50, 121 + titleOffset + titleY, { size: 18, bold: false, color: '#64748b', width: titleWidth }, true);
  }

  const metricsTopY = headerBox.y + (stackMetrics ? titleY + titleHeight - 4 : (height - statsBlockHeight) / 2);
  const metrics = metricText.map(({ label, value, index }, position) => {
    const x = headerBox.x + (stackMetrics ? 26 : titleWidth + 58) + position * (metricWidth + metricGap);
    const y = metricsTopY;
    const warning = index === 2 && exceedsParcelArea;
    label.forEach((line, row) => add(`stats.${index}.label`, line, x + 18, y + 28 + row * 20,
      { size: 16, color: '#475569', width: metricTextWidth }));
    const valueY = y + 64 + (label.length - 1) * 20;
    value.forEach((line, row) => add(`stats.${index}.value`, line, x + 18, valueY + row * 32,
      { size: 28, bold: true, color: warning ? '#9a3412' : '#064e3b', width: metricTextWidth }));
    return { x, y, width: metricWidth, height: metricHeight, color: warning ? '#fff7ed' : '#f0f7f4' };
  });

  const progressBar = metrics.length > 0 ? {
    x: metrics[0].x,
    y: metricsTopY + metricHeight + 8,
    width: metrics[metrics.length - 1].x + metrics[metrics.length - 1].width - metrics[0].x,
    height: 6,
    ratio: Math.min(1, Math.max(0, Number.isFinite(harvestRatio) ? harvestRatio : 0)),
    warning: exceedsParcelArea,
  } : null;

  let legendBox = null;
  const rawLegendSub = String(text.legendSubtitle ?? '').trim();
  const displayLegendSub = rawLegendSub &&
    rawLegendSub !== 'Plot color shows harvest status' &&
    (showCustomLegendNote || (rawLegendSub !== 'Custom plot colors' && rawLegendSub !== 'Includes custom plot colors'))
    ? rawLegendSub
    : '';
  const defaultLegendWidth = legend.columns === 2 ? 440 : (displayLegendSub ? 320 : 250);
  const legendMinimum = { width: legend.columns === 2 ? 380 : 220, height: legend.height };
  if (text.showLegend) {
    const legendWidth = Math.max(legendMinimum.width, Math.min(WIDTH - 8, legendSize?.width ?? defaultLegendWidth));
    const legendHeight = Math.max(legendMinimum.height, Math.min(HEIGHT - 156 - headerOffset, legendSize?.height ?? legend.height));
    // Default position sits in the top-left corner below the header so it doesn't cover the centered plots.
    const box = { x: 24, y: headerBox.y + headerBox.height + 16, width: legendWidth, height: legendHeight };
    legendBox = legendCenter ? moveBox(box, legendCenter, 152 + headerOffset) : box;
    const subtitleOffset = displayLegendSub ? Math.round(legendBox.width * 0.44) : legendBox.width - 36;
    add('legendTitle', text.legendTitle, legendBox.x + 18, legendBox.y + 27, { size: 18, bold: true, color: '#064e3b', width: subtitleOffset - 12 });
    if (displayLegendSub) {
      add('legendSubtitle', displayLegendSub, legendBox.x + 18 + subtitleOffset, legendBox.y + 27, { size: 13, color: '#64748b', width: legendBox.width - subtitleOffset - 32 }, true);
    }
    const columnWidth = (legendBox.width - 36) / legend.columns;
    legend.items.forEach((item, index) => {
      if (!item.field) return;
      const x = legendBox.x + 48 + Math.floor(index / legend.perColumn) * columnWidth;
      const y = legendBox.y + 56 + (index % legend.perColumn) * 28;
      const label = text[item.field]?.trim() || item.text;
      add(item.field, label + item.suffix, x, y, { size: 16, color: '#0f172a', width: columnWidth - 36 });
    });
  }
  return { headerBox, headerOffset, metrics, progressBar, labels, textAreas: [...hitAreas.values()], legendBox, legendMinimum };
}

function chooseNiceScaleBar(metersPerPixel) {
  const mpp = Number.isFinite(metersPerPixel) && metersPerPixel > 0 ? metersPerPixel : 2.2;
  const magnitude = 10 ** Math.floor(Math.log10(90 * mpp));
  const candidates = [0.5, 1, 2, 2.5, 5, 10].map((step) => step * magnitude);
  const chosen = candidates.find((distance) => distance / mpp >= 56 && distance / mpp <= 135) ??
    candidates.reduce((best, distance) => Math.abs(distance / mpp - 90) < Math.abs(best / mpp - 90) ? distance : best);
  const barPx = Math.round(chosen / mpp);
  const label = chosen >= 1000 ? `${chosen / 1000} km` : `${chosen} m`;
  return { barPx, label };
}

function drawScaleAndNorth(ctx, metersPerPixel) {
  const { barPx, label } = chooseNiceScaleBar(metersPerPixel);
  ctx.save();
  // 1. North arrow circular badge at bottom-right
  const northR = 15;
  const northCx = WIDTH - 24 - northR;
  const northCy = HEIGHT - 28;
  ctx.beginPath();
  ctx.arc(northCx, northCy, northR, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.7)';
  ctx.stroke();

  // North needle (top emerald triangle + bottom slate triangle)
  ctx.beginPath();
  ctx.moveTo(northCx, northCy - 9);
  ctx.lineTo(northCx + 4.5, northCy + 5);
  ctx.lineTo(northCx, northCy + 2);
  ctx.closePath();
  ctx.fillStyle = '#047857';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(northCx, northCy - 9);
  ctx.lineTo(northCx - 4.5, northCy + 5);
  ctx.lineTo(northCx, northCy + 2);
  ctx.closePath();
  ctx.fillStyle = '#64748b';
  ctx.fill();

  // 2. Scale bar pill to the left of the North arrow
  ctx.font = '700 12px Arial, sans-serif';
  const textWidth = ctx.measureText(label).width;
  const pillWidth = barPx + textWidth + 28;
  const pillHeight = 24;
  const pillX = northCx - northR - 8 - pillWidth;
  const pillY = HEIGHT - 40;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillWidth, pillHeight, 8);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.7)';
  ctx.stroke();

  const barX = pillX + 10;
  const barY = pillY + 15;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(barX, barY - 4);
  ctx.lineTo(barX, barY);
  ctx.lineTo(barX + barPx, barY);
  ctx.lineTo(barX + barPx, barY - 4);
  ctx.stroke();

  write(ctx, label, barX + barPx + 8, pillY + 16, { size: 12, bold: true, color: '#0f172a' });
  ctx.restore();
}

function drawReportLabels(ctx, layout, legend, notes) {
  const { headerBox, metrics, progressBar, labels, legendBox } = layout;
  const { x, y, width, height } = headerBox;
  panel(ctx, x, y, width, height, '#ffffff');
  panel(ctx, x, y, 8, height, '#047857');
  metrics.forEach(({ x: mx, y: my, width: mw, height: mh, color }) => panel(ctx, mx, my, mw, mh, color));
  if (progressBar) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(progressBar.x, progressBar.y, progressBar.width, progressBar.height, 3);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    if (progressBar.ratio > 0) {
      const fillW = Math.max(8, Math.round(progressBar.width * progressBar.ratio));
      ctx.beginPath();
      ctx.roundRect(progressBar.x, progressBar.y, fillW, progressBar.height, 3);
      ctx.fillStyle = progressBar.warning ? '#ea580c' : '#047857';
      ctx.fill();
    }
    ctx.restore();
  }
  if (legendBox) drawReportLegend(ctx, legendBox, legend, notes, layout.appearance);
  labels.forEach(({ field, value, x: lx, y: ly, style }) => {
    const transform = layout.transforms[`text:${field}`];
    drawTransformed(ctx, layout.textAreas.find((area) => area.field === field), transform,
      () => write(ctx, value, lx, ly, style));
  });

  // Smaller, cleaner imagery attribution pill at bottom-left
  const creditLabel = 'Imagery';
  ctx.font = '700 12px Arial, sans-serif';
  const labelWidth = ctx.measureText(creditLabel).width;
  ctx.font = '400 12px Arial, sans-serif';
  const creditWidth = ctx.measureText(IMAGERY_CREDIT).width;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(24, HEIGHT - 40, labelWidth + creditWidth + 28, 24, 8);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.stroke();
  ctx.restore();
  write(ctx, creditLabel, 34, HEIGHT - 24, { size: 12, bold: true, color: '#064e3b' });
  write(ctx, IMAGERY_CREDIT, 42 + labelWidth, HEIGHT - 24, { size: 12, color: '#475569' });

  drawScaleAndNorth(ctx, layout.metersPerPixel);
}

function drawReportLegend(ctx, box, { items, columns, perColumn }, notes, appearance) {
  const left = box.x + 18;
  const columnWidth = (box.width - 36) / columns;
  panel(ctx, box.x, box.y, box.width, box.height, '#ffffff');
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.width, box.height, 12);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.stroke();
  ctx.restore();
  items.forEach((item, index) => {
    const x = left + Math.floor(index / perColumn) * columnWidth;
    const baseline = box.y + 56 + (index % perColumn) * 28;
    if (item.kind === 'cut') {
      const swatch = new Path2D();
      swatch.rect(x, baseline - 13, 20, 14);
      drawHatch(ctx, swatch, swatch);
    } else {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, baseline - 13, 20, 14, 4);
      ctx.globalAlpha = appearance.fillColor || appearance.fillOpacity !== DEFAULT_PLOT_APPEARANCE.fillOpacity ? appearance.fillOpacity : 0.85;
      ctx.fillStyle = appearance.fillColor ?? item.style.polygonFill;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.75;
      ctx.strokeStyle = appearance.outlineColor ?? item.style.polygonStroke;
      ctx.stroke();
      ctx.restore();
    }
    if (!item.field) write(ctx, item.text + (item.suffix ?? ''), x + 30, baseline, { size: 16, color: '#0f172a', width: columnWidth - 36 });
  });
  notes.forEach(({ text, color }, index) => {
    write(ctx, text, left, box.y + 56 + (perColumn + index) * 28, { size: 15, color, width: box.width - 36 });
  });
}

async function setPngDpi(png, dpi) {
  // PNG stores print density as pixels per metre in a pHYs chunk before IDAT.
  const pixelsPerMetre = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const data = new DataView(chunk.buffer);
  data.setUint32(0, 9);
  data.setUint32(4, 0x70485973); // pHYs
  data.setUint32(8, pixelsPerMetre);
  data.setUint32(12, pixelsPerMetre);
  data.setUint8(16, 1);
  let crc = 0xffffffff;
  for (const byte of chunk.subarray(4, 17)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  data.setUint32(17, crc ^ 0xffffffff);

  const pngData = new DataView(await png.arrayBuffer());
  for (let offset = 8; offset + 12 <= png.size;) {
    const length = pngData.getUint32(offset);
    const type = pngData.getUint32(offset + 4);
    const next = offset + length + 12;
    if (type === 0x70485973 || type === 0x49444154) { // pHYs or IDAT
      const end = type === 0x70485973 ? next : offset;
      return new Blob([png.slice(0, offset), chunk, png.slice(end)], { type: 'image/png' });
    }
    offset = next;
  }
  throw new Error('Could not set the PNG print DPI.');
}

// Esri's "no data" tile is neutral gray with a text pattern; real imagery has color.
function isPlaceholderTile(image, context) {
  const size = context.canvas.width;
  context.clearRect(0, 0, size, size);
  context.drawImage(image, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  let neutral = 0;
  for (let i = 0; i < data.length; i += 4) {
    const spread = Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
    if (spread < 12) neutral += 1;
  }
  return neutral / (size * size) > 0.97;
}

// Loads imagery for one map view and returns a renderer for edits to the layout.
// Call dispose() when the report is no longer needed.
export async function prepareParcelMapReport({ lot, polygons, parcels, photos, imagery, signal, width = WIDTH, dpi = 96,
  mapZoom = MAP_REPORT_ZOOM.fit }) {
  const selected = getUniqueReportParcels(parcels ?? [{ lot, polygons }]);
  if (!selected.length) throw new Error('Select at least one plotted area.');
  const allPolygons = selected.flatMap((parcel) => parcel.polygons);
  const outputScale = width / WIDTH;
  const makeCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = HEIGHT * outputScale;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot create a map image.');
    return { canvas, context };
  };
  // Keep the satellite imagery separate so styling changes never reload tiles.
  const { canvas: base, context: ctx } = makeCanvas();
  ctx.scale(outputScale, outputScale);
  ctx.imageSmoothingQuality = 'high';

  const defaults = getReportTextDefaults(selected);
  const title = layoutReportTitle(ctx, [defaults.title, defaults.subtitle]);
  const view = fitParcel(allPolygons, imagery, outputScale, title.headerOffset, mapZoom);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const photoUrls = photos.map((file) => URL.createObjectURL(file));
  const dispose = () => photoUrls.forEach((url) => URL.revokeObjectURL(url));
  try {
    const [, images] = await Promise.all([
      drawImagery(ctx, view, imagery, signal, outputScale),
      Promise.all(photoUrls.map((url, index) => loadImage(url, signal, `Photo ${index + 1} could not be opened. Try a JPG or PNG file.`))),
    ]);
    const plots = selected.map((parcel) => {
      const style = getSatelliteStatusStyle(parcel.lot.status);
      const path = polygonPath(parcel.polygons.flat(), view.project);
      const bounds = parcel.polygons.flat(2).reduce(([left, top, right, bottom], point) => {
        const { x, y } = view.project(point);
        return [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
      }, [Infinity, Infinity, -Infinity, -Infinity]);
      const [x, y, right, bottom] = bounds;
      const harvestEntries = getLotHarvestEntries(parcel.lot);
      const parcelCuts = harvestEntries.filter((entry) => entry.coordinates);
      const cutPaths = parcelCuts.map((entry) => polygonPath([entry.coordinates], view.project));
      return { id: String(parcel.lot.id), parcel, path, style, cutPaths, harvestEntries, parcelCuts,
        box: { x, y, width: right - x, height: bottom - y } };
    });

    const layouts = images.map((image, index) => layoutPhoto(image, { slot: index }, title.headerOffset));
    const defaultArrows = layouts.map((layout, index) => defaultArrow(layout, index, view));
    // Saved arrow tips live in the fit view, so old drafts and new edits share the same coordinates.
    const toFitMapPoint = (point, mapScale) =>
      scaleMapReportPoint(scaleMapReportPoint(point, 1 / mapScale), 1 / view.zoomFactor, view.centerY);
    const getLayout = ({ text, placements = [], legendCenter, legendSize, arrows, headerSize, mapScale = 1,
      appearance = DEFAULT_PLOT_APPEARANCE, plotIds, plotStyles = {}, plotOrder = [], transforms = {} } = {}) => {
      const mapBox = { x: WIDTH * (1 - mapScale) / 2, y: HEIGHT * (1 - mapScale) / 2,
        width: WIDTH * mapScale, height: HEIGHT * mapScale };
      const layers = plots.filter(({ id }) => !plotIds || plotIds.includes(id))
        .sort((a, b) => plotOrder.indexOf(a.id) - plotOrder.indexOf(b.id));
      const currentParcels = layers.map(({ parcel }) => parcel);
      const cuts = layers.flatMap(({ parcelCuts }) => parcelCuts);
      const entries = layers.flatMap(({ harvestEntries }) => harvestEntries);
      const { percent } = summarizeKnownHarvestArea(currentParcels.map(({ lot }) => lot));
      const exceedsParcelArea = layers.some(({ parcel, harvestEntries }) => hasLoggedHarvestOverrun(parcel.lot, harvestEntries));
      const showCustomLegendNote = Boolean(
        appearance.fillColor ||
        appearance.outlineColor ||
        layers.some(({ id }) => plotStyles[id]?.fillColor || plotStyles[id]?.outlineColor)
      );
      const notes = getReportNotes(exceedsParcelArea, entries, cuts);
      const legendContent = getLegendContent(buildStatusLegend(currentParcels), cuts, layers.length, notes);
      const reportText = text ?? getReportTextDefaults(currentParcels, appearance);
      const labels = layoutReportLabels(ctx, reportText, legendContent, legendCenter, exceedsParcelArea, headerSize, legendSize,
        percent / 100, showCustomLegendNote);
      const photoBoxes = images.map((image, index) =>
        layoutPhoto(image, placements[index] ?? { slot: index }, labels.headerOffset));
      const callouts = defaultArrows.map((fallback, index) => {
        const stored = arrows?.[index];
        const target = stored ? scaleMapReportPoint(stored.end, view.zoomFactor, view.centerY) : fallback.end;
        const arrow = { ...(stored ?? { ...fallback, attachToPhoto: true }), end: scaleMapReportPoint(target, mapScale) };
        return arrow.attachToPhoto ? anchorArrow(arrow, photoBoxes[index], transforms[`photo:${index}`]) : arrow;
      });
      return { ...labels, mapScale, mapBox, photoBoxes, arrows: callouts, appearance, transforms, legendContent, notes,
        metersPerPixel: (view.metersPerPixel ?? 2.2) / Math.max(0.25, mapScale),
        plotLayers: layers.map((plot) => ({ ...plot, appearance: { ...appearance, ...plotStyles[plot.id] },
          displayBox: { x: mapBox.x + plot.box.x * mapScale, y: mapBox.y + plot.box.y * mapScale,
            width: plot.box.width * mapScale, height: plot.box.height * mapScale },
          override: plotStyles[plot.id], transform: transforms[`plot:${plot.id}`] })) };
    };

    function hitPlot(layout, point) {
      const { mapBox, mapScale } = layout;
      const mapPoint = { x: (point.x - mapBox.x) / mapScale, y: (point.y - mapBox.y) / mapScale };
      if (mapPoint.x < 0 || mapPoint.x > WIDTH || mapPoint.y < 0 || mapPoint.y > HEIGHT) return;
      ctx.save();
      ctx.resetTransform();
      const plot = layout.plotLayers.findLast(({ path, box, transform }) => {
        const { x, y } = transformPoint(mapPoint, box, transform, true);
        return ctx.isPointInPath(path, x, y, 'evenodd');
      });
      ctx.restore();
      return plot?.id;
    }

    let mapWithPlots;
    let cachedStyleKey;
    // Preview and PNG composite the same artwork at the selected output resolution.
    const draw = (target, layout) => {
      if (target.width !== base.width) target.width = base.width;
      if (target.height !== base.height) target.height = base.height;
      const out = target.getContext('2d');
      if (!out) throw new Error('This browser cannot create a map image.');
      const pixelRatio = target.width / WIDTH;
      out.setTransform(pixelRatio, 0, 0, target.height / HEIGHT, 0, 0);
      out.imageSmoothingQuality = 'high';
      const { mapBox, mapScale } = layout;
      if (mapScale === 1) {
        const nextStyleKey = JSON.stringify([
          layout.appearance?.outlineColor ?? null,
          layout.appearance?.outlineWidth ?? null,
          layout.appearance?.fillColor ?? null,
          layout.appearance?.fillOpacity ?? null,
          layout.plotLayers.map((plot) => [
            plot.id,
            plot.appearance?.outlineColor ?? null,
            plot.appearance?.outlineWidth ?? null,
            plot.appearance?.fillColor ?? null,
            plot.appearance?.fillOpacity ?? null,
            plot.transform?.scale ?? 1,
            plot.transform?.angle ?? 0,
            plot.transform?.dx ?? 0,
            plot.transform?.dy ?? 0,
          ]),
        ]);
        if (cachedStyleKey !== nextStyleKey) {
          mapWithPlots ??= makeCanvas();
          const mapContext = mapWithPlots.context;
          mapContext.setTransform(outputScale, 0, 0, outputScale, 0, 0);
          mapContext.imageSmoothingQuality = 'high';
          mapContext.drawImage(base, 0, 0, WIDTH, HEIGHT);
          drawPlots(mapContext, layout.plotLayers, view, outputScale, 1);
          cachedStyleKey = nextStyleKey;
        }
      }
      if (mapScale < 1) {
        out.fillStyle = '#e2e8f0';
        out.fillRect(0, 0, WIDTH, HEIGHT);
      }
      out.save();
      out.translate(mapBox.x, mapBox.y);
      out.scale(mapScale, mapScale);
      out.beginPath();
      out.rect(0, 0, WIDTH, HEIGHT);
      out.clip();
      out.drawImage(mapScale === 1 ? mapWithPlots.canvas : base, 0, 0, WIDTH, HEIGHT);
      if (mapScale !== 1) drawPlots(out, layout.plotLayers, view, pixelRatio * mapScale, mapScale);
      out.restore();
      layout.arrows.forEach((arrow) => drawArrow(out, arrow));
      images.forEach((image, index) =>
        drawTransformed(out, layout.photoBoxes[index], layout.transforms[`photo:${index}`],
          () => drawPhoto(out, image, layout.photoBoxes[index])));
      drawReportLabels(out, layout, layout.legendContent, layout.notes);
    };

    const render = async (arrows, layout = getLayout({ arrows }), exportDpi = dpi) => {
      const { canvas } = makeCanvas();
      draw(canvas, layout);
      const png = await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not create the PNG.')), 'image/png');
      });
      return setPngDpi(png, exportDpi);
    };
    return { arrows: defaultArrows, zoom: view.zoom, fitZoom: view.fitZoom, zoomRange: view.zoomRange, toFitMapPoint, getLayout, hitPlot, draw, render, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

export async function createParcelMapReport(options) {
  const report = await prepareParcelMapReport(options);
  try {
    return await report.render(options.arrows);
  } finally {
    report.dispose();
  }
}

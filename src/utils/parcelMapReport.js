import L from 'leaflet';
import { getCanonicalStatusBucket, getStatusStyles, normalizeHarvestEntries, sumParcelAreaHa } from './caneCalculations.js';

const WIDTH = 1600;
const HEIGHT = 1132;
const TILE_SIZE = 256;
const CENTER_Y = 610;
const TITLE_WIDTH = 658;
const IMAGERY_CREDIT = 'Esri, Vantor, Earthstar Geographics, and the GIS User Community';

export const MAP_REPORT_RESOLUTIONS = [1, 1.5, 2, 2.5].map((scale) => ({
  width: WIDTH * scale,
  height: HEIGHT * scale,
}));

export function getMapReportTitle(parcels) {
  if (parcels.length === 1) {
    return [parcels[0].lot.planter || 'Unnamed planter', parcels[0].lot.hacienda].filter(Boolean);
  }
  const planters = [...new Set(parcels.map(({ lot }) => lot.planter?.trim()).filter(Boolean))];
  const locations = [...new Set(parcels.map(({ lot }) => lot.hacienda).filter(Boolean))];
  return [
    planters.join(', ') || 'Unnamed planters',
    [`${parcels.length} plots`, locations.length === 1 ? locations[0] : `${locations.length} locations`].join(' · '),
  ];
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

function fitParcel(polygons, maxZoom, outputScale, headerOffset) {
  const crs = L.CRS.EPSG3857;
  const bounds = L.bounds(polygons.flatMap(([outer]) => outer.map((point) => crs.latLngToPoint(L.latLng(point), 0))));
  const size = bounds.getSize();
  if (!Number.isFinite(size.x) || !Number.isFinite(size.y) || size.x <= 0 || size.y <= 0) {
    throw new Error('This lot needs a valid plotted boundary before it can be exported.');
  }
  const zoom = Math.min(maxZoom, Math.log2(Math.min(600 / size.x, (470 - headerOffset) / size.y)));
  const tileZoom = Math.min(maxZoom, Math.max(0, Math.floor(zoom + Math.log2(outputScale))));
  const scale = 2 ** (zoom - tileZoom);
  const center = bounds.getCenter().multiplyBy(2 ** tileZoom);
  const centerY = CENTER_Y + headerOffset / 2;
  const origin = center.subtract(L.point(WIDTH / 2, centerY).divideBy(scale));
  const project = (point) => crs.latLngToPoint(L.latLng(point), tileZoom).subtract(origin).multiplyBy(scale);
  return { origin, tileZoom, scale, project, centerY, headerOffset, halfSize: size.multiplyBy(2 ** zoom / 2) };
}

async function drawImagery(ctx, view, urlTemplate, signal, outputScale) {
  const { origin, tileZoom, scale } = view;
  const end = origin.add(L.point(WIDTH, HEIGHT).divideBy(scale));
  const tiles = [];
  const tileCount = 2 ** tileZoom;
  for (let y = Math.max(0, Math.floor(origin.y / TILE_SIZE)); y < Math.min(tileCount, Math.ceil(end.y / TILE_SIZE)); y += 1) {
    for (let x = Math.floor(origin.x / TILE_SIZE); x < Math.ceil(end.x / TILE_SIZE); x += 1) {
      const wrappedX = ((x % tileCount) + tileCount) % tileCount;
      tiles.push({ x, y, url: L.Util.template(urlTemplate, { x: wrappedX, y, z: tileZoom }) });
    }
  }
  // Snap shared tile edges to output pixels to avoid seams at fractional scales.
  const outputPixel = (coordinate) => Math.round(coordinate * scale * outputScale) / outputScale;
  for (let start = 0; start < tiles.length; start += 8) {
    await Promise.all(tiles.slice(start, start + 8).map(async ({ x, y, url }) => {
      const image = await loadImage(url, signal, 'Satellite imagery could not be loaded. Check your connection and try again.', true);
      const left = outputPixel(x * TILE_SIZE - origin.x);
      const top = outputPixel(y * TILE_SIZE - origin.y);
      const right = outputPixel((x + 1) * TILE_SIZE - origin.x);
      const bottom = outputPixel((y + 1) * TILE_SIZE - origin.y);
      ctx.drawImage(image, left, top, right - left, bottom - top);
    }));
  }
  ctx.fillStyle = 'rgba(15, 23, 42, .15)';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

// Same buckets and colors as the live map (getStatusStyles), listed in a fixed order.
const STATUS_LEGEND = [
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
    label,
    count: counts.get(bucket),
    style: getStatusStyles(bucket),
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

function layoutReportTitle(ctx, [title, subtitle]) {
  const words = title.split(/\s+/);
  for (let size = 37; size > 0; size -= 1) {
    const lines = [];
    let line = '';
    ctx.font = `700 ${size}px Arial, sans-serif`;
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(candidate).width > TITLE_WIDTH) {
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
      return { lines, size, lineHeight, headerOffset, subtitle };
    }
  }
}

function layoutPhoto(photo, index, headerOffset) {
  const frameWidth = 380;
  const frameHeight = 360;
  const right = WIDTH - frameWidth - 26;
  const bottom = HEIGHT - frameHeight - 76;
  const top = 172 + headerOffset;
  const positions = [[26, top], [right, top], [26, bottom], [right, bottom]];
  const [frameX, frameY] = positions[index];
  const ratio = Math.min(frameWidth / photo.naturalWidth, frameHeight / photo.naturalHeight);
  const width = photo.naturalWidth * ratio;
  const height = photo.naturalHeight * ratio;
  return {
    x: frameX + (frameWidth - width) / 2,
    y: frameY + (index >= 2 ? frameHeight - height : 0),
    width,
    height,
  };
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
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(endX, endY);
  ctx.lineTo(endX - 20 * Math.cos(angle - 0.55), endY - 20 * Math.sin(angle - 0.55));
  ctx.moveTo(endX, endY);
  ctx.lineTo(endX - 20 * Math.cos(angle + 0.55), endY - 20 * Math.sin(angle + 0.55));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(15, 23, 42, .6)';
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 5;
  ctx.stroke();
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

function drawReportLabels(ctx, title, parcelAreaHa, legend, entries, cuts, parcelCount) {
  const { lines, size, lineHeight, headerOffset, subtitle } = title;
  const logged = entries.reduce((total, entry) => total + (entry.areaHa ?? 0), 0);
  const exceedsParcelArea = parcelAreaHa > 0 && Math.round(logged * 100) > Math.round(parcelAreaHa * 100);
  const share = parcelAreaHa > 0 ? `${(100 * logged / parcelAreaHa).toFixed(1)}%` : '—';
  const missingCuts = entries.some((entry) => entry.areaHa !== null && !entry.coordinates);
  const notes = [];
  if (exceedsParcelArea) notes.push({ text: 'Logged harvest exceeds parcel area.', color: '#9a3412' });
  if (missingCuts) {
    notes.push({
      text: cuts.length ? 'Some logged cuts have no saved boundary.' : 'Harvest logged. No cut boundary is shown.',
      color: '#475569',
    });
  }

  panel(ctx, 24, 24, WIDTH - 48, 124 + headerOffset, '#ffffff');
  panel(ctx, 24, 24, 8, 124 + headerOffset, '#047857');
  write(ctx, 'PLOTTED AREA REPORT', 50, 56, { size: 17, bold: true, color: '#047857' });
  lines.forEach((line, index) => write(ctx, line, 50, 97 + index * lineHeight, { size, bold: true, color: '#0f172a', width: TITLE_WIDTH }));
  if (subtitle) write(ctx, subtitle, 50, 126 + headerOffset, { size: 22, color: '#475569', width: TITLE_WIDTH });

  const metrics = [
    ['Total mapped area', `${parcelAreaHa.toFixed(2)} ha`],
    ['Total harvested area', `${logged.toFixed(2)} ha`],
    ['% of area harvested', share],
  ];
  metrics.forEach(([label, value], index) => {
    const x = 740 + index * 272;
    const warning = index === 2 && exceedsParcelArea;
    const metricY = 42 + headerOffset / 2;
    panel(ctx, x, metricY, 258, 88, warning ? '#fff7ed' : '#f0f7f4');
    write(ctx, label, x + 18, metricY + 31, { size: 19, color: '#475569' });
    write(ctx, value, x + 18, metricY + 70, { size: 30, bold: true, color: warning ? '#9a3412' : '#064e3b', width: 222 });
  });

  // Legend: one row per harvest status shown on the map (+ mapped cuts), two columns when crowded.
  const items = [
    ...legend.map(({ label, count, style }) => ({
      kind: 'status',
      style,
      text: parcelCount > 1 ? `${label} · ${count} ${count === 1 ? 'plot' : 'plots'}` : label,
    })),
    ...(cuts.length ? [{ kind: 'cut', text: 'Mapped harvest cut' }] : []),
  ];
  const columns = items.length > 3 ? 2 : 1;
  const perColumn = Math.ceil(items.length / columns);
  const panelWidth = columns === 2 ? 600 : 500;
  const panelX = 800 - panelWidth / 2;
  const left = panelX + 24;
  const columnWidth = (panelWidth - 48) / columns;
  const legendHeight = 52 + (perColumn + notes.length) * 31;
  ctx.save();
  ctx.translate(0, headerOffset);
  panel(ctx, panelX, 172, panelWidth, legendHeight, '#ffffff');
  write(ctx, 'Map legend', left, 203, { size: 21, bold: true, color: '#064e3b' });
  write(ctx, 'Plot color shows harvest status', left + 125, 203, { size: 16, color: '#64748b', width: panelWidth - 173 });
  items.forEach((item, index) => {
    const x = left + Math.floor(index / perColumn) * columnWidth;
    const baseline = 235 + (index % perColumn) * 31;
    if (item.kind === 'cut') {
      const swatch = new Path2D();
      swatch.rect(x, baseline - 16, 27, 17);
      drawHatch(ctx, swatch, swatch);
    } else {
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = item.style.polygonFill;
      ctx.fillRect(x, baseline - 16, 27, 17);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2;
      ctx.strokeStyle = item.style.polygonStroke;
      ctx.strokeRect(x, baseline - 16, 27, 17);
    }
    write(ctx, item.text, x + 40, baseline, { size: 19, color: '#0f172a', width: columnWidth - 48 });
  });
  notes.forEach(({ text, color }, index) => {
    write(ctx, text, left, 235 + (perColumn + index) * 31, { size: 17, color, width: panelWidth - 48 });
  });
  ctx.restore();

  const creditLabel = 'Imagery';
  ctx.font = '700 16px Arial, sans-serif';
  const labelWidth = ctx.measureText(creditLabel).width;
  ctx.font = '400 16px Arial, sans-serif';
  const creditWidth = ctx.measureText(IMAGERY_CREDIT).width;
  panel(ctx, 24, HEIGHT - 55, labelWidth + creditWidth + 44, 35, '#ffffff');
  write(ctx, creditLabel, 40, HEIGHT - 32, { size: 16, bold: true, color: '#064e3b' });
  write(ctx, IMAGERY_CREDIT, 52 + labelWidth, HEIGHT - 32, { size: 16, color: '#334155' });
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

// Loads the imagery and photos once, then returns a render() that can redraw the
// report quickly with different arrow positions (no tiles are fetched again).
// Call dispose() when the report is no longer needed.
export async function prepareParcelMapReport({ lot, polygons, parcels, photos, imagery, signal, width = WIDTH, dpi = 96 }) {
  const selected = [...new Map((parcels ?? [{ lot, polygons }]).map((parcel) => [String(parcel.lot.id), parcel])).values()];
  if (!selected.length) throw new Error('Select at least one plotted area.');
  const allPolygons = selected.flatMap((parcel) => parcel.polygons);
  const parcelAreaHa = sumParcelAreaHa(selected.map(({ lot }) => lot));
  const outputScale = width / WIDTH;
  const makeCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = HEIGHT * outputScale;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot create a map image.');
    return { canvas, context };
  };
  // `base` holds the imagery and parcels; `output` is redrawn from it on every render.
  const { canvas: base, context: ctx } = makeCanvas();
  const { canvas, context: out } = makeCanvas();
  ctx.scale(outputScale, outputScale);
  ctx.imageSmoothingQuality = 'high';

  const title = layoutReportTitle(ctx, getMapReportTitle(selected));
  const view = fitParcel(allPolygons, imagery.maxNativeZoom, outputScale, title.headerOffset);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const photoUrls = photos.map((file) => URL.createObjectURL(file));
  const dispose = () => photoUrls.forEach((url) => URL.revokeObjectURL(url));
  try {
    const [, images] = await Promise.all([
      drawImagery(ctx, view, imagery.url, signal, outputScale),
      Promise.all(photoUrls.map((url, index) => loadImage(url, signal, `Photo ${index + 1} could not be opened. Try a JPG or PNG file.`))),
    ]);
    const legend = buildStatusLegend(selected);
    const entries = [];
    const cuts = [];
    selected.forEach((parcel) => {
      const style = getStatusStyles(parcel.lot.status);
      const parcelPath = polygonPath(parcel.polygons.flat(), view.project);
      const harvestEntries = normalizeHarvestEntries(parcel.lot.harvestEntries);
      const parcelCuts = harvestEntries.filter((entry) => entry.coordinates);
      entries.push(...harvestEntries);
      cuts.push(...parcelCuts);
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = style.polygonFill;
      ctx.fill(parcelPath, 'evenodd');
      ctx.globalAlpha = 1;
      for (const entry of parcelCuts) drawHatch(ctx, polygonPath([entry.coordinates], view.project), parcelPath);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 7;
      ctx.stroke(parcelPath);
      ctx.strokeStyle = style.polygonStroke;
      ctx.lineWidth = 4;
      ctx.stroke(parcelPath);
    });

    const layouts = images.map((image, index) => layoutPhoto(image, index, title.headerOffset));
    const defaultArrows = layouts.map((layout, index) => defaultArrow(layout, index, view));

    // `arrows` is an array of { start, end } points (fractions of the report);
    // any missing entry falls back to its default position.
    const render = async (arrows) => {
      out.setTransform(1, 0, 0, 1, 0, 0);
      out.drawImage(base, 0, 0);
      out.setTransform(outputScale, 0, 0, outputScale, 0, 0);
      out.imageSmoothingQuality = 'high';
      defaultArrows.forEach((fallback, index) => drawArrow(out, arrows?.[index] ?? fallback));
      images.forEach((image, index) => drawPhoto(out, image, layouts[index]));
      drawReportLabels(out, title, parcelAreaHa, legend, entries, cuts, selected.length);
      const png = await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not create the PNG.')), 'image/png');
      });
      return setPngDpi(png, dpi);
    };
    return { arrows: defaultArrows, render, dispose };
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
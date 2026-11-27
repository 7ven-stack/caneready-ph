const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_KEY_PREFIX = 'caneready_drive_photos_v2:';
const memoryCache = new Map();

export const DRIVE_PHOTO_SOURCES = {
  harvest: 'Harvest Schedule',
  rssi: 'RSSI Inspection',
};

const GEOTAGGED_CATEGORY = { key: 'geotagged', label: 'Geotagged Photos' };
const SCREENSHOT_CATEGORY = { key: 'screenshots', label: 'Google Earth Screenshots' };
const DEFAULT_CATEGORIES = {
  harvest: [GEOTAGGED_CATEGORY, SCREENSHOT_CATEGORY],
  rssi: [
    GEOTAGGED_CATEGORY,
    { key: 'fieldCondition', label: 'Field Condition Photos' },
    { key: 'fieldEntrance', label: 'Field Entrance / Landmark' },
    SCREENSHOT_CATEGORY,
  ],
};

export function getDrivePhotoCategories(source = 'harvest') {
  return DEFAULT_CATEGORIES[source];
}

function normalizeDrivePhotosUrl(value) {
  return String(value ?? '').trim().replace(/^['"]+|['"]+$/g, '').trim();
}

export function getDrivePhotosApiUrl(source = 'harvest') {
  const sharedUrl = normalizeDrivePhotosUrl(import.meta.env.VITE_DRIVE_PHOTOS_API_URL);
  return source === 'rssi'
    ? normalizeDrivePhotosUrl(import.meta.env.VITE_RSSI_DRIVE_PHOTOS_API_URL) || sharedUrl
    : sharedUrl;
}

export function isDrivePhotosConfigured(source = 'harvest') {
  return Boolean(getDrivePhotosApiUrl(source));
}

export function getDirectDownloadUrl(photo) {
  return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(photo.id)}`;
}

const MIME_BY_EXTENSION = {
  avif: 'image/avif',
  bmp: 'image/bmp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  png: 'image/png',
  svg: 'image/svg+xml',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  webp: 'image/webp',
};

export function setPhotoDragData(dataTransfer, photo) {
  const filename = String(photo.name || 'Drive photo')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .trim()
    .replace(/[. ]+$/, '') || 'Drive photo';
  const safeFilename = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(filename)
    ? `_${filename}`
    : filename;
  const extension = safeFilename.split('.').pop().toLowerCase();
  const mimeType = Object.hasOwn(MIME_BY_EXTENSION, extension)
    ? MIME_BY_EXTENSION[extension]
    : 'image/jpeg';
  const fullUrl = getDefaultPhotoUrls(encodeURIComponent(photo.id)).lh3FullUrl;
  const htmlAlt = safeFilename.replaceAll('&', '&amp;');
  dataTransfer.setData('DownloadURL', `${mimeType}:${safeFilename}:${getDirectDownloadUrl(photo)}`);
  dataTransfer.setData('text/uri-list', fullUrl);
  dataTransfer.setData('text/html', `<img src="${fullUrl}" alt="${htmlAlt}" />`);
  dataTransfer.effectAllowed = 'copy';
}

export async function fetchPhotoBlobForClipboard(photo, source = 'harvest') {
  const endpoint = getDrivePhotosApiUrl(source);
  if (!endpoint) throw new Error('The Drive Photos endpoint is unavailable.');

  const url = new URL(endpoint, globalThis.location?.href);
  url.searchParams.set('action', 'image');
  url.searchParams.set('id', photo.id);
  const response = await fetch(url.href, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Drive returned HTTP ${response.status}.`);
  const image = await response.json();
  if (image?.error) throw new Error(String(image.error));
  if (image?.id !== photo.id || !image.base64 || !/^image\//i.test(image.mimeType)) {
    throw new Error('The Drive endpoint did not return image bytes. Check the Apps Script deployment.');
  }

  const bytes = Uint8Array.from(atob(image.base64), (character) => character.charCodeAt(0));
  const canvas = document.createElement('canvas');
  const bitmap = await createImageBitmap(new Blob([bytes], { type: image.mimeType }));
  try {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not prepare the image for copying.');
    context.drawImage(bitmap, 0, 0);
    return await new Promise((resolve, reject) => {
      canvas.toBlob((png) => {
        if (png) resolve(png);
        else reject(new Error('This image could not be converted to PNG.'));
      }, 'image/png');
    });
  } finally {
    bitmap.close();
  }
}

export async function copyPhotoToClipboard(photo, source = 'harvest') {
  if (typeof ClipboardItem !== 'function' || !globalThis.navigator?.clipboard?.write) {
    throw new Error('Image copying needs a browser with clipboard access.');
  }
  // Start the write during the click, while the image is being fetched.
  let imageError;
  const pngBlob = fetchPhotoBlobForClipboard(photo, source).catch((err) => {
    imageError = err;
    throw err;
  });
  void pngBlob.catch(() => {});
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
  } catch (err) {
    throw imageError || err;
  }
}

/**
 * Normalizes planter / sender names for tolerant matching:
 * case-insensitive, collapses whitespace, ignores punctuation (e.g. `JR.` / `SR.`).
 */
export function normalizeSenderName(name) {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[.,'"`\-()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractInspectorFromFilename(filename) {
  const raw = String(filename || '').trim();
  if (!raw) return null;
  const base = raw.replace(/\.[^.]+$/, '').trim();
  const tagged = base.match(/(?:^|[\s_-])inspector[-_\s]+(.+)$/i);
  if (tagged?.[1]) {
    let parsed = tagged[1].replace(/\s+/g, ' ').trim();
    const dupIdx = parsed.indexOf(' - ');
    if (dupIdx > -1) {
      const head = parsed.slice(0, dupIdx).trim();
      const tail = parsed.slice(dupIdx + 3).trim();
      if (tail && !/^\d+$/.test(tail)) {
        // Prefer properly capitalized trailing ` - <Name>` if it matches or replaces lowercase tag
        parsed = normalizeSenderName(head) === normalizeSenderName(tail) ? tail : head;
      } else {
        parsed = head;
      }
    }
    if (parsed) return parsed;
  }
  const sepIdx = base.lastIndexOf(' - ');
  if (sepIdx > -1) {
    const candidate = base.slice(sepIdx + 3).replace(/\s+/g, ' ').trim();
    if (candidate && !/^\d+$/.test(candidate)) return candidate;
  }
  return null;
}

function getDefaultPhotoUrls(id) {
  return {
    thumbnailUrl: `https://drive.google.com/thumbnail?id=${id}&sz=w800`,
    fullUrl: `https://drive.google.com/thumbnail?id=${id}&sz=w2000`,
    lh3ThumbnailUrl: `https://lh3.googleusercontent.com/d/${id}=w800`,
    lh3FullUrl: `https://lh3.googleusercontent.com/d/${id}=w2000`,
    driveUrl: `https://drive.google.com/file/d/${id}/view`,
  };
}

function normalizePhotoItem(raw, category) {
  const id = String(raw?.id || '').trim();
  if (!id) return null;
  const name = String(raw?.name || 'Untitled image').trim();
  const inspectorName = raw?.inspectorName
    ? String(raw.inspectorName).trim()
    : extractInspectorFromFilename(name);
  const inspectorEmail = raw?.inspectorEmail
    ? String(raw.inspectorEmail).trim()
    : null;
  const uploadedAt = raw?.uploadedAt ? String(raw.uploadedAt) : '';
  const parsedMs = uploadedAt ? Date.parse(uploadedAt) : NaN;
  const uploadedMs = Number.isFinite(parsedMs) ? parsedMs : 0;
  const urls = getDefaultPhotoUrls(id);
  for (const key of Object.keys(urls)) {
    if (raw[key]) urls[key] = String(raw[key]);
  }

  return {
    id,
    name,
    ...urls,
    uploadedAt,
    uploadedMs,
    inspectorName: inspectorName || null,
    inspectorEmail: inspectorEmail || null,
    category,
  };
}

/**
 * Returns an ordered list of candidate image URLs for a Google Drive file ID.
 * Note: render with `referrerPolicy="no-referrer"` and without `crossOrigin`.
 */
export function getPhotoCandidateUrls(photo, size = 'thumb') {
  const id = String(photo?.id || '').trim();
  if (!id) return [];

  if (size === 'full') {
    return [
      `https://lh3.googleusercontent.com/d/${id}=w2000`,
      `https://drive.google.com/thumbnail?id=${id}&sz=w2000`,
      `https://drive.google.com/uc?export=view&id=${id}`,
    ];
  }

  return [
    `https://lh3.googleusercontent.com/d/${id}=w800`,
    `https://drive.google.com/thumbnail?id=${id}&sz=w800`,
    `https://drive.google.com/uc?export=view&id=${id}`,
  ];
}

function normalizePayload(data, source) {
  const definedCategories = new Map();
  if (Array.isArray(data?.categories)) {
    for (const category of data.categories) {
      if (typeof category?.key === 'string' && /^[a-z][a-zA-Z0-9]*$/.test(category.key) &&
          typeof category.label === 'string' && category.label.trim()) {
        definedCategories.set(category.key, { key: category.key, label: category.label.trim() });
      }
    }
  }
  const categories = definedCategories.size > 0
    ? [...definedCategories.values()]
    : getDrivePhotoCategories(source);
  const rawSenders = Array.isArray(data?.senders) ? data.senders : [];
  const senders = rawSenders
    .map((sender) => {
      const senderName = String(sender?.senderName || 'Unknown Sender').trim();
      const normalizedName = normalizeSenderName(
        sender?.normalizedName || senderName
      );
      const seenIds = new Set();
      const photosByCategory = Object.fromEntries(categories.map(({ key }) => {
        const legacyPhotos = key === 'geotagged' ? sender?.geotaggedPhotos
          : key === 'screenshots' ? sender?.googleEarthScreenshots : [];
        const rawPhotos = sender?.photosByCategory ? sender.photosByCategory[key] : legacyPhotos;
        const photos = [];
        for (const item of Array.isArray(rawPhotos) ? rawPhotos : []) {
          const photo = normalizePhotoItem(item, key);
          if (!photo || seenIds.has(photo.id)) continue;
          seenIds.add(photo.id);
          photos.push(photo);
        }
        return [key, photos];
      }));

      const inspectorMap = new Map();
      const upsertInspector = (rawName, rawEmail) => {
        const iName = rawName ? String(rawName).trim() : null;
        const iEmail = rawEmail ? String(rawEmail).trim() : null;
        if (!iName && !iEmail) return;
        const nameKey = iName ? normalizeSenderName(iName) : '';
        const emailKey = iEmail ? iEmail.toLowerCase() : '';
        const key = nameKey || emailKey;
        const existing = inspectorMap.get(key);
        if (!existing) {
          inspectorMap.set(key, { name: iName, email: iEmail });
        } else {
          if (iName && (!existing.name || existing.name === existing.name.toLowerCase())) {
            existing.name = iName;
          }
          if (iEmail && !existing.email) {
            existing.email = iEmail;
          }
        }
      };

      const rawInspectors = Array.isArray(sender?.inspectors) ? sender.inspectors : [];
      for (let k = 0; k < rawInspectors.length; k += 1) {
        upsertInspector(rawInspectors[k]?.name, rawInspectors[k]?.email);
      }
      const allPhotos = Object.values(photosByCategory).flat();
      let latestUploadedMs = 0;
      let latestUploadedAt = null;
      for (let k = 0; k < allPhotos.length; k += 1) {
        const p = allPhotos[k];
        upsertInspector(p.inspectorName, p.inspectorEmail);
        if (p.uploadedMs > latestUploadedMs) {
          latestUploadedMs = p.uploadedMs;
          latestUploadedAt = p.uploadedAt || null;
        }
      }

      return {
        senderName,
        normalizedName,
        totalPhotos: seenIds.size,
        latestUploadedAt,
        latestUploadedMs,
        inspectors: Array.from(inspectorMap.values()),
        photosByCategory,
        geotaggedPhotos: allPhotos
          .filter((photo) => photo.category !== 'screenshots')
          .sort((a, b) => b.uploadedMs - a.uploadedMs),
        googleEarthScreenshots: photosByCategory.screenshots || [],
      };
    })
    .filter((sender) => sender.totalPhotos > 0);

  const rawStats = data?.stats;
  const stats = rawStats
    ? {
        tabsScanned: Number(rawStats.tabsScanned) || 0,
        totalSheetRows: Number(rawStats.totalSheetRows) || 0,
        rowsWithPhotos: Number(rawStats.rowsWithPhotos) || 0,
        sheetPhotosFound: Number(rawStats.sheetPhotosFound) || 0,
        organizedOnlyPhotosFound: Number(rawStats.organizedOnlyPhotosFound) || 0,
        sourceFolderOnlyPhotosFound: Number(rawStats.sourceFolderOnlyPhotosFound) || 0,
        totalPhotosReturned: Number(rawStats.totalPhotosReturned) || 0,
        skippedUrls: Number(rawStats.skippedUrls) || 0,
        sheetError: rawStats.sheetError ? String(rawStats.sheetError) : null,
      }
    : null;

  return {
    categories,
    updatedAt: data?.updatedAt ? String(data.updatedAt) : null,
    stats,
    senders,
  };
}

function isFreshCacheEntry(entry, apiUrl) {
  return entry?.apiUrl === apiUrl && Date.now() - entry.savedAt < CACHE_TTL_MS;
}

async function readCachedPayload(source, apiUrl) {
  const inMemory = memoryCache.get(source);
  if (isFreshCacheEntry(inMemory, apiUrl)) return inMemory;
  try {
    const stored = window.sessionStorage.getItem(CACHE_KEY_PREFIX + source);
    if (!stored) return null;
    let serialized = stored;
    if (stored.startsWith('gzip:')) {
      const bytes = Uint8Array.from(atob(stored.slice(5)), (character) => character.charCodeAt(0));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      serialized = await new Response(stream).text();
    }
    const entry = JSON.parse(serialized);
    if (isFreshCacheEntry(entry, apiUrl) && entry.payload?.source === source) {
      return { ...entry, payload: { ...entry.payload, ...normalizePayload(entry.payload, source) } };
    }
  } catch {
    // Session storage and compression availability vary by browser.
  }
  return null;
}

function photoForSessionCache(photo) {
  const { id, name, uploadedAt, inspectorName, inspectorEmail } = photo;
  const compact = { id, name, uploadedAt, inspectorName, inspectorEmail };
  const defaultUrls = getDefaultPhotoUrls(id);
  for (const key of Object.keys(defaultUrls)) {
    if (photo[key] !== defaultUrls[key]) compact[key] = photo[key];
  }
  return compact;
}

async function persistCacheEntry(source, entry) {
  try {
    const senders = entry.payload.senders.map(({ senderName, normalizedName, inspectors, photosByCategory }) => ({
      senderName,
      normalizedName,
      inspectors,
      photosByCategory: Object.fromEntries(
        Object.entries(photosByCategory).map(([key, photos]) => [key, photos.map(photoForSessionCache)])
      ),
    }));
    let serialized = JSON.stringify({ ...entry, payload: { ...entry.payload, senders } });
    // The inspection form can exceed sessionStorage quota without compression.
    if (serialized.length > 500_000 && typeof CompressionStream === 'function') {
      const stream = new Blob([serialized]).stream().pipeThrough(new CompressionStream('gzip'));
      const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      const chunks = [];
      for (let offset = 0; offset < bytes.length; offset += 32_768) {
        chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32_768)));
      }
      serialized = 'gzip:' + btoa(chunks.join(''));
    }
    if (memoryCache.get(source) === entry) {
      window.sessionStorage.setItem(CACHE_KEY_PREFIX + source, serialized);
    }
  } catch {
    // Keep the in-memory entry when the session cache is unavailable or full.
  }
}

export function clearDrivePhotosCache(source) {
  for (const key of source ? [source] : Object.keys(DRIVE_PHOTO_SOURCES)) {
    memoryCache.delete(key);
    try {
      window.sessionStorage.removeItem(CACHE_KEY_PREFIX + key);
    } catch {
      // Storage can be unavailable.
    }
  }
}

/**
 * Fetches Drive photos grouped by sender from the configured Apps Script endpoint.
 */
export async function fetchDrivePhotos({ source = 'harvest', forceRefresh = false, signal } = {}) {
  const apiUrl = getDrivePhotosApiUrl(source);
  if (!apiUrl) {
    return { configured: false, source, updatedAt: null, senders: [] };
  }

  if (!forceRefresh) {
    const cached = await readCachedPayload(source, apiUrl);
    signal?.throwIfAborted();
    if (cached) {
      memoryCache.set(source, cached);
      return cached.payload;
    }
  }

  const requestUrl = new URL(apiUrl, globalThis.location?.href);
  requestUrl.searchParams.set('source', source);
  const response = await fetch(requestUrl.href, {
    method: 'GET',
    cache: 'no-store',
    signal,
  });

  if (!response.ok) {
    throw new Error(`Drive photos API returned HTTP ${response.status}`);
  }

  const json = await response.json();
  if (json?.error) {
    throw new Error(String(json.error));
  }
  if (json?.source !== source && (source !== 'harvest' || json?.source != null)) {
    throw new Error(`The Drive endpoint did not return ${DRIVE_PHOTO_SOURCES[source]}. Check the Apps Script deployment.`);
  }
  if (!Array.isArray(json?.senders)) {
    throw new Error('The Drive endpoint did not return a photo list.');
  }

  signal?.throwIfAborted();
  const payload = {
    configured: true,
    source,
    sourceLabel: json.sourceLabel || DRIVE_PHOTO_SOURCES[source],
    ...normalizePayload(json, source),
  };
  if (payload.stats?.tabsScanned > 0 && !payload.stats.sheetError) {
    const entry = { apiUrl, savedAt: Date.now(), payload };
    memoryCache.set(source, entry);
    void persistCacheEntry(source, entry);
  } else {
    clearDrivePhotosCache(source);
  }
  return payload;
}

/**
 * Matches Drive senders against registered planter lots by normalized name.
 */
export function matchDriveSendersToLots(senders = [], lots = []) {
  const lotsByNormName = new Map();

  for (let i = 0; i < lots.length; i += 1) {
    const lot = lots[i];
    if (!lot?.planter) continue;
    const key = normalizeSenderName(lot.planter);
    if (!key) continue;
    let bucket = lotsByNormName.get(key);
    if (!bucket) {
      bucket = [];
      lotsByNormName.set(key, bucket);
    }
    bucket.push(lot);
  }

  const matchedSenders = [];
  const unmatchedSenders = [];
  const senderByNormName = new Map();
  const senderByLotId = new Map();

  for (let i = 0; i < senders.length; i += 1) {
    const sender = senders[i];
    const key = normalizeSenderName(sender.normalizedName || sender.senderName);
    const matchedLots = key ? lotsByNormName.get(key) || [] : [];

    // Sort matched lots largest area first for reliable primary map focus
    const sortedLots = matchedLots.length > 1
      ? [...matchedLots].sort((a, b) => (Number(b.areaHa) || 0) - (Number(a.areaHa) || 0))
      : matchedLots;

    const record = {
      ...sender,
      normalizedName: key,
      isMatched: sortedLots.length > 0,
      matchedLots: sortedLots,
      primaryLot: sortedLots[0] || null,
    };

    if (key && !senderByNormName.has(key)) {
      senderByNormName.set(key, record);
    }

    if (record.isMatched) {
      matchedSenders.push(record);
      for (let j = 0; j < sortedLots.length; j += 1) {
        if (sortedLots[j]?.id != null) {
          senderByLotId.set(String(sortedLots[j].id), record);
        }
      }
    } else {
      unmatchedSenders.push(record);
    }
  }

  return {
    allSenders: [...matchedSenders, ...unmatchedSenders],
    matchedSenders,
    unmatchedSenders,
    senderByNormName,
    senderByLotId,
  };
}


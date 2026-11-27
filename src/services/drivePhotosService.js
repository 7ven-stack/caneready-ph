const CACHE_KEY = 'caneready_drive_photos_v1';
const CACHE_TTL_MS = 5 * 60 * 1000;

let memoryCache = null;

export function getDrivePhotosApiUrl() {
  return String(import.meta.env.VITE_DRIVE_PHOTOS_API_URL || '').trim();
}

export function isDrivePhotosConfigured() {
  return Boolean(getDrivePhotosApiUrl());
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
    const parsed = tagged[1].replace(/\s+/g, ' ').trim();
    if (parsed) return parsed;
  }
  const sepIdx = base.lastIndexOf(' - ');
  if (sepIdx > -1) {
    const candidate = base.slice(sepIdx + 3).replace(/\s+/g, ' ').trim();
    if (candidate && !/^\d+$/.test(candidate)) return candidate;
  }
  return null;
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

  return {
    id,
    name,
    thumbnailUrl: String(
      raw?.thumbnailUrl || `https://drive.google.com/thumbnail?id=${id}&sz=w800`
    ),
    fullUrl: String(
      raw?.fullUrl || `https://drive.google.com/thumbnail?id=${id}&sz=w2000`
    ),
    lh3ThumbnailUrl: String(
      raw?.lh3ThumbnailUrl || `https://lh3.googleusercontent.com/d/${id}=w800`
    ),
    lh3FullUrl: String(
      raw?.lh3FullUrl || `https://lh3.googleusercontent.com/d/${id}=w2000`
    ),
    driveUrl: String(
      raw?.driveUrl || `https://drive.google.com/file/d/${id}/view`
    ),
    uploadedAt: raw?.uploadedAt ? String(raw.uploadedAt) : '',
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

function normalizePayload(data) {
  const rawSenders = Array.isArray(data?.senders) ? data.senders : [];
  const senders = rawSenders
    .map((sender) => {
      const senderName = String(sender?.senderName || 'Unknown Sender').trim();
      const normalizedName = normalizeSenderName(
        sender?.normalizedName || senderName
      );
      const geotaggedPhotos = (
        Array.isArray(sender?.geotaggedPhotos) ? sender.geotaggedPhotos : []
      )
        .map((item) => normalizePhotoItem(item, 'geotagged'))
        .filter(Boolean);
      const googleEarthScreenshots = (
        Array.isArray(sender?.googleEarthScreenshots)
          ? sender.googleEarthScreenshots
          : []
      )
        .map((item) => normalizePhotoItem(item, 'screenshot'))
        .filter(Boolean);

      const inspectorMap = new Map();
      const rawInspectors = Array.isArray(sender?.inspectors) ? sender.inspectors : [];
      for (let k = 0; k < rawInspectors.length; k += 1) {
        const entry = rawInspectors[k];
        const iName = entry?.name ? String(entry.name).trim() : null;
        const iEmail = entry?.email ? String(entry.email).trim() : null;
        if (!iName && !iEmail) continue;
        const key = `${(iName || '').toLowerCase()}|${(iEmail || '').toLowerCase()}`;
        if (!inspectorMap.has(key)) inspectorMap.set(key, { name: iName, email: iEmail });
      }
      const allPhotos = [...geotaggedPhotos, ...googleEarthScreenshots];
      for (let k = 0; k < allPhotos.length; k += 1) {
        const p = allPhotos[k];
        if (!p.inspectorName && !p.inspectorEmail) continue;
        const key = `${(p.inspectorName || '').toLowerCase()}|${(p.inspectorEmail || '').toLowerCase()}`;
        if (!inspectorMap.has(key)) {
          inspectorMap.set(key, { name: p.inspectorName, email: p.inspectorEmail });
        }
      }

      return {
        senderName,
        normalizedName,
        totalPhotos: geotaggedPhotos.length + googleEarthScreenshots.length,
        inspectors: Array.from(inspectorMap.values()),
        geotaggedPhotos,
        googleEarthScreenshots,
      };
    })
    .filter((sender) => sender.totalPhotos > 0);

  return {
    updatedAt: data?.updatedAt ? String(data.updatedAt) : null,
    senders,
  };
}

function readCachedPayload() {
  const now = Date.now();
  if (memoryCache && now - memoryCache.savedAt < CACHE_TTL_MS) {
    return memoryCache.payload;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.savedAt !== 'number' || now - parsed.savedAt >= CACHE_TTL_MS) {
      return null;
    }
    const payload = normalizePayload(parsed.payload);
    memoryCache = { savedAt: parsed.savedAt, payload };
    return payload;
  } catch {
    return null;
  }
}

function writeCachedPayload(payload) {
  const entry = { savedAt: Date.now(), payload };
  memoryCache = entry;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore sessionStorage quota or private mode failures
  }
}

export function clearDrivePhotosCache() {
  memoryCache = null;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(CACHE_KEY);
  } catch {
    // Ignore storage failures
  }
}

/**
 * Fetches Drive photos grouped by sender from the configured Apps Script endpoint.
 */
export async function fetchDrivePhotos({ forceRefresh = false, signal } = {}) {
  const apiUrl = getDrivePhotosApiUrl();
  if (!apiUrl) {
    return { configured: false, updatedAt: null, senders: [] };
  }

  if (!forceRefresh) {
    const cached = readCachedPayload();
    if (cached) {
      return { configured: true, ...cached };
    }
  }

  const response = await fetch(apiUrl, {
    method: 'GET',
    cache: forceRefresh ? 'no-store' : 'default',
    signal,
  });

  if (!response.ok) {
    throw new Error(`Drive photos API returned HTTP ${response.status}`);
  }

  const json = await response.json();
  if (json?.error) {
    throw new Error(String(json.error));
  }

  const payload = normalizePayload(json);
  writeCachedPayload(payload);
  return { configured: true, ...payload };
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


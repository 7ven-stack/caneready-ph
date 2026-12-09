import { useEffect, useRef, useState } from 'react';
import { getLotStorageScope } from '../services/lotStorage.js';
import { DEFAULT_PLOT_APPEARANCE, MAP_REPORT_ZOOM } from '../utils/parcelMapReport.js';

const DRAFT_STYLE_VERSION = 2;

const EMPTY_DRAFT = {
  photos: [], excludedPlots: new Set(), dirtyTextFields: {}, photoPlacements: new Map(), drivePhotoFiles: new Map(),
  plotAppearance: null, legendCenter: null, legendSize: null, headerSize: null, width: 3200, dpi: 300,
  mapScale: 1, mapZoom: MAP_REPORT_ZOOM.fit, arrows: {}, transforms: {}, plotStyles: {}, plotOrder: [], comment: '', snapping: true,
  draftStyleVersion: DRAFT_STYLE_VERSION,
};

function migrateSavedDraft(value) {
  const next = { ...EMPTY_DRAFT, ...value };
  if (value?.draftStyleVersion !== DRAFT_STYLE_VERSION) {
    if (next.plotAppearance && (next.plotAppearance.outlineWidth == null || next.plotAppearance.outlineWidth >= 1)) {
      next.plotAppearance = { ...next.plotAppearance, outlineWidth: DEFAULT_PLOT_APPEARANCE.outlineWidth };
    }
    if (next.plotStyles && typeof next.plotStyles === 'object') {
      next.plotStyles = Object.fromEntries(
        Object.entries(next.plotStyles).map(([id, style]) => [
          id,
          style && style.outlineWidth >= 1
            ? { ...style, outlineWidth: DEFAULT_PLOT_APPEARANCE.outlineWidth }
            : style,
        ])
      );
    }
    next.draftStyleVersion = DRAFT_STYLE_VERSION;
  }
  return next;
}

function openDraftDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('caneready-map-report-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onblocked = () => reject(new Error('Draft storage is blocked.'));
    request.onerror = () => reject(request.error);
  });
}

async function draftStorage(key, value) {
  const database = await openDraftDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('drafts', value ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('drafts');
      const request = value ? store.put(value, key) : store.get(key);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export function useMapReportDraft(report) {
  const [key] = useState(() => {
    const scope = getLotStorageScope();
    return scope?.editable ? JSON.stringify([scope.key, (report.parcels ?? [report]).map(({ lot }) => String(lot.id))]) : null;
  });
  const [history, setHistory] = useState({ present: EMPTY_DRAFT, past: [], future: [], at: 0, group: null });
  const [status, setStatus] = useState(key ? 'Loading draft…' : 'Session draft');
  const [ready, setReady] = useState(!key);
  const writes = useRef(Promise.resolve());
  const revision = useRef(0);
  const draft = history.present;

  useEffect(() => {
    if (!key) return;
    let active = true;
    draftStorage(key).then((value) => {
      if (!active) return;
      if (value) {
        setHistory((current) => ({ ...current, present: migrateSavedDraft(value) }));
      }
      setStatus('Draft saved');
    }).catch(() => { if (active) setStatus('Session draft'); })
      .finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [key]);

  useEffect(() => {
    if (!key || !ready) return;
    let active = true;
    const version = ++revision.current;
    setStatus('Saving draft…');
    writes.current = writes.current.then(async () => {
      if (version !== revision.current) return;
      await draftStorage(key, draft);
      if (active) setStatus('Changes saved');
    })
      .catch(() => { if (active) setStatus('Draft could not be saved'); });
    return () => { active = false; };
  }, [key, ready, draft]);

  function update(patch, group = null) {
    if (!ready) return;
    const at = Date.now();
    setHistory((current) => {
      const changes = typeof patch === 'function' ? patch(current.present) : patch;
      if (Object.entries(changes).every(([field, value]) => current.present[field] === value)) return current;
      const sameGroup = group && group === current.group && at - current.at < 650;
      const present = { ...current.present, ...changes };
      if (present.photos !== current.present.photos && present.drivePhotoFiles.size) {
        present.drivePhotoFiles = new Map(
          [...present.drivePhotoFiles].filter(([, file]) => present.photos.includes(file))
        );
      }
      return {
        present, at, group, future: [],
        past: sameGroup ? current.past : [...current.past.slice(-39), current.present],
      };
    });
  }

  function travel(forward) {
    setHistory((current) => {
      const { past, future, present } = current;
      if (forward && future.length) return { past: [...past, present], present: future[0], future: future.slice(1) };
      if (!forward && past.length) return { past: past.slice(0, -1), present: past.at(-1), future: [present, ...future] };
      return current;
    });
  }

  return { draft, update, ready, status, travel, canUndo: history.past.length > 0, canRedo: history.future.length > 0 };
}

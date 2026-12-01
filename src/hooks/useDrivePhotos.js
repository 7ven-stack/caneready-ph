import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  fetchDrivePhotos,
  getCachedDrivePhotos,
  getDrivePhotoCategories,
  isDrivePhotosConfigured,
  matchDriveSendersToLots,
  normalizeSenderName,
  prefetchAllDrivePhotos,
  readCachedDrivePhotos,
} from '../services/drivePhotosService.js';

const EMPTY_SENDERS = [];

export function useDrivePhotos(lots = []) {
  const [activeSource, setActiveSource] = useState('harvest');
  const [sourceStates, setSourceStates] = useState(() => {
    const cached = getCachedDrivePhotos('harvest');
    return cached
      ? { harvest: { payload: cached.payload, isLoading: false, isRefreshing: false, error: '' } }
      : {};
  });
  const requestsRef = useRef(new Map());
  const configured = isDrivePhotosConfigured(activeSource);
  const activeState = sourceStates[activeSource];
  const rawSenders = activeState?.payload?.senders ?? EMPTY_SENDERS;

  const load = useCallback(async (source, forceRefresh = false) => {
    if (!isDrivePhotosConfigured(source)) return;

    const pending = requestsRef.current.get(source);
    if (pending && !forceRefresh) return;
    pending?.abort();
    const controller = new AbortController();
    requestsRef.current.set(source, controller);

    let hasCachedData = false;
    if (!forceRefresh) {
      const memCached = getCachedDrivePhotos(source);
      const cached = memCached || (await readCachedDrivePhotos(source));
      if (controller.signal.aborted) return;
      if (cached?.payload) {
        hasCachedData = true;
        setSourceStates((prev) => ({
          ...prev,
          [source]: {
            payload: cached.payload,
            isLoading: false,
            isRefreshing: false,
            error: '',
          },
        }));
        if (cached.isFresh) {
          if (requestsRef.current.get(source) === controller) {
            requestsRef.current.delete(source);
          }
          return;
        }
      }
    }

    setSourceStates((prev) => {
      const existing = prev[source];
      const hasExisting = hasCachedData || Boolean(existing?.payload);
      return {
        ...prev,
        [source]: {
          ...existing,
          isLoading: !hasExisting,
          isRefreshing: forceRefresh,
          error: hasExisting ? existing?.error || '' : '',
        },
      };
    });

    try {
      const payload = await fetchDrivePhotos({
        source,
        forceRefresh,
        revalidate: hasCachedData && !forceRefresh,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setSourceStates((prev) => ({
        ...prev,
        [source]: { payload, isLoading: false, isRefreshing: false, error: '' },
      }));
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return;
      setSourceStates((prev) => ({
        ...prev,
        [source]: {
          ...prev[source],
          isLoading: false,
          isRefreshing: false,
          error: err?.message || 'Could not load photos from Google Drive. Check Web App access and network.',
        },
      }));
    } finally {
      if (requestsRef.current.get(source) === controller) {
        requestsRef.current.delete(source);
      }
    }
  }, []);

  useEffect(() => {
    void load(activeSource);
  }, [activeSource, load]);

  useEffect(() => {
    if (lots.length > 0) {
      prefetchAllDrivePhotos();
    }
  }, [lots.length]);

  const abortPending = useCallback(() => {
    for (const controller of requestsRef.current.values()) controller.abort();
    requestsRef.current.clear();
    setSourceStates((prev) => {
      let changed = false;
      const next = {};
      for (const [key, state] of Object.entries(prev)) {
        if (state?.isLoading || state?.isRefreshing) {
          changed = true;
          next[key] = { ...state, isLoading: false, isRefreshing: false };
        } else {
          next[key] = state;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  useEffect(() => () => {
    for (const controller of requestsRef.current.values()) controller.abort();
    requestsRef.current.clear();
  }, []);

  const refresh = useCallback(() => load(activeSource, true), [activeSource, load]);

  const matched = useMemo(
    () => matchDriveSendersToLots(rawSenders, lots),
    [rawSenders, lots]
  );

  const totalPhotos = useMemo(
    () => matched.allSenders.reduce((sum, s) => sum + s.totalPhotos, 0),
    [matched.allSenders]
  );

  const getPhotosForLot = useCallback(
    (lot) => {
      if (!lot) return null;
      if (lot.id != null) {
        const byId = matched.senderByLotId.get(String(lot.id));
        if (byId) return byId;
      }
      if (lot.planter) {
        const byName = matched.senderByNormName.get(normalizeSenderName(lot.planter));
        if (byName) return byName;
      }
      return null;
    },
    [matched]
  );

  return {
    activeSource,
    setActiveSource,
    configured,
    isLoading: configured && (activeState?.isLoading ?? !activeState?.payload),
    isRefreshing: configured && Boolean(activeState?.isRefreshing),
    error: activeState?.error ?? '',
    updatedAt: activeState?.payload?.updatedAt ?? null,
    stats: activeState?.payload?.stats ?? null,
    categories: activeState?.payload?.categories ?? getDrivePhotoCategories(activeSource),
    allSenders: matched.allSenders,
    matchedSenders: matched.matchedSenders,
    unmatchedSenders: matched.unmatchedSenders,
    totalPhotos,
    getPhotosForLot,
    refresh,
    abortPending,
  };
}

export default useDrivePhotos;


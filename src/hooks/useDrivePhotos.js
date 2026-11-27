import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  fetchDrivePhotos,
  getDrivePhotoCategories,
  isDrivePhotosConfigured,
  matchDriveSendersToLots,
  normalizeSenderName,
} from '../services/drivePhotosService.js';

const EMPTY_SENDERS = [];

export function useDrivePhotos(lots = []) {
  const [activeSource, setActiveSource] = useState('harvest');
  const [sourceStates, setSourceStates] = useState({});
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

    setSourceStates((prev) => ({
      ...prev,
      [source]: { ...prev[source], isLoading: true, error: '' },
    }));
    try {
      const payload = await fetchDrivePhotos({
        source,
        forceRefresh,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setSourceStates((prev) => ({
        ...prev,
        [source]: { payload, isLoading: false, error: '' },
      }));
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return;
      setSourceStates((prev) => ({
        ...prev,
        [source]: {
          ...prev[source],
          isLoading: false,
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

  useEffect(() => () => {
    for (const controller of requestsRef.current.values()) controller.abort();
    requestsRef.current.clear();
  }, []);

  const refresh = useCallback(() => load(activeSource, true), [activeSource, load]);

  const matched = useMemo(
    () => matchDriveSendersToLots(rawSenders, lots),
    [rawSenders, lots]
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
    isLoading: configured && (activeState?.isLoading ?? true),
    error: activeState?.error ?? '',
    updatedAt: activeState?.payload?.updatedAt ?? null,
    stats: activeState?.payload?.stats ?? null,
    categories: activeState?.payload?.categories ?? getDrivePhotoCategories(activeSource),
    allSenders: matched.allSenders,
    matchedSenders: matched.matchedSenders,
    unmatchedSenders: matched.unmatchedSenders,
    totalPhotos: matched.allSenders.reduce((sum, s) => sum + s.totalPhotos, 0),
    getPhotosForLot,
    refresh,
  };
}

export default useDrivePhotos;


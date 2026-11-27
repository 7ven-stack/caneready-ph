import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  fetchDrivePhotos,
  isDrivePhotosConfigured,
  matchDriveSendersToLots,
  normalizeSenderName,
} from '../services/drivePhotosService.js';

export function useDrivePhotos(lots = []) {
  const configured = isDrivePhotosConfigured();
  const [rawSenders, setRawSenders] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [stats, setStats] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef(null);

  const load = useCallback(async ({ forceRefresh = false } = {}) => {
    if (!isDrivePhotosConfigured()) {
      setRawSenders([]);
      setUpdatedAt(null);
      setError('');
      setIsLoading(false);
      return;
    }

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setError('');
    try {
      const result = await fetchDrivePhotos({
        forceRefresh,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setRawSenders(result.senders);
      setUpdatedAt(result.updatedAt);
      setStats(result.stats || null);
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return;
      setError(
        err?.message ||
          'Could not load photos from Google Drive. Check Web App access and network.'
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load({ forceRefresh: false });
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [load]);

  const refresh = useCallback(() => load({ forceRefresh: true }), [load]);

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
    configured,
    isLoading,
    error,
    updatedAt,
    stats,
    allSenders: matched.allSenders,
    matchedSenders: matched.matchedSenders,
    unmatchedSenders: matched.unmatchedSenders,
    totalPhotos: matched.allSenders.reduce((sum, s) => sum + s.totalPhotos, 0),
    getPhotosForLot,
    refresh,
  };
}

export default useDrivePhotos;


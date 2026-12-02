import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { fromSqlRow, getPendingOperations } from '../services/lotService.js';

const BATCH_DEBOUNCE_MS = 300;
const LOCAL_ECHO_TTL_MS = 6000;
let nextChannelInstanceId = 0;

function readBrowserOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function applyRemoteLotBatch(
  prev,
  { batch, now, localWrites, pendingLotIds, editingLotIds, includeGeometry }
) {
  let next = null;
  const indexById = new Map();
  for (let i = 0; i < prev.length; i++) {
    indexById.set(String(prev[i].id), i);
  }

  const ensureClone = () => {
    if (!next) next = prev.slice();
    return next;
  };

  const flashedIds = [];
  let appliedAny = false;

  for (const [key, payload] of batch) {
    const eventType = payload?.eventType;
    const incomingRow =
      payload?.new && Object.keys(payload.new).length > 0 ? payload.new : null;
    const incomingVersion =
      incomingRow?.row_version != null ? String(incomingRow.row_version) : null;

    // Ignore echo of this user's own writes (compare id + timestamp/row_version).
    const localWrite = localWrites.get(key);
    if (localWrite && now - localWrite.at <= LOCAL_ECHO_TTL_MS) {
      if (
        !localWrite.rowVersion ||
        !incomingVersion ||
        localWrite.rowVersion === incomingVersion
      ) {
        continue;
      }
    }

    const existingIndex = indexById.get(key);
    const existingLot = existingIndex !== undefined ? (next || prev)[existingIndex] : null;

    // Never overwrite a lot that has local unsynced changes or is actively being edited.
    if (pendingLotIds.has(key) || existingLot?.pendingSync || editingLotIds.has(key)) {
      continue;
    }

    if (eventType === 'DELETE') {
      if (existingIndex === undefined) continue;
      const target = ensureClone();
      target.splice(existingIndex, 1);
      indexById.clear();
      for (let i = 0; i < target.length; i++) {
        indexById.set(String(target[i].id), i);
      }
      appliedAny = true;
      continue;
    }

    if ((eventType === 'INSERT' || eventType === 'UPDATE') && incomingRow?.id) {
      // Deterministic echo/duplicate guard when the row_version is already applied locally.
      if (
        existingLot &&
        incomingVersion &&
        existingLot.rowVersion &&
        String(existingLot.rowVersion) === incomingVersion
      ) {
        continue;
      }

      let mapped = {
        ...fromSqlRow(incomingRow, { includeGeometry }),
        pendingSync: false,
      };

      // Preserve already-loaded geometry if an incoming payload omitted polygon fields.
      if (includeGeometry && existingLot && !mapped.coordinates && existingLot.coordinates) {
        mapped = {
          ...mapped,
          coordinates: existingLot.coordinates,
          multiCoordinates: mapped.multiCoordinates ?? existingLot.multiCoordinates,
          hasMappedBoundary: existingLot.hasMappedBoundary,
          holes: mapped.holes ?? existingLot.holes,
          originalGeometry: mapped.originalGeometry ?? existingLot.originalGeometry,
          originalCoordinates: mapped.originalCoordinates ?? existingLot.originalCoordinates,
        };
      }

      const target = ensureClone();
      if (existingIndex !== undefined) {
        target[existingIndex] = mapped;
      } else {
        target.unshift(mapped);
        indexById.clear();
        for (let i = 0; i < target.length; i++) {
          indexById.set(String(target[i].id), i);
        }
      }
      appliedAny = true;
      flashedIds.push(mapped.id);
    }
  }

  return { next: next || prev, appliedAny, flashedIds };
}

/**
 * Subscribes to INSERT, UPDATE, and DELETE events on `public.farm_lots`
 * through the shared Supabase client. Batches rapid events, ignores this
 * user's own write echoes, never overwrites pending or actively edited lots,
 * and emits remote-changed lot IDs to flash listeners without causing extra
 * React re-renders.
 */
export function useLotsRealtime({
  enabled = false,
  userId = null,
  storageScope = null,
  rawLotsRef,
  includeGeometryRef,
  getEditingLotIds,
  setRawLots,
  onRemoteApplied,
  onRetrySync,
}) {
  const [status, setStatus] = useState(() =>
    !enabled || !readBrowserOnline() ? 'offline' : 'connecting'
  );
  const statusRef = useRef(status);
  statusRef.current = status;
  const [reconnectSeq, setReconnectSeq] = useState(0);

  const localWritesRef = useRef(new Map());
  const pendingEventsRef = useRef(new Map());
  const batchTimerRef = useRef(null);
  const flashListenersRef = useRef(new Set());

  const callbacksRef = useRef({
    rawLotsRef,
    includeGeometryRef,
    getEditingLotIds,
    setRawLots,
    onRemoteApplied,
    onRetrySync,
    storageScope,
  });
  callbacksRef.current = {
    rawLotsRef,
    includeGeometryRef,
    getEditingLotIds,
    setRawLots,
    onRemoteApplied,
    onRetrySync,
    storageScope,
  };

  const pruneLocalWrites = useCallback((now = Date.now()) => {
    const writes = localWritesRef.current;
    for (const [key, entry] of writes.entries()) {
      if (now - entry.at > LOCAL_ECHO_TTL_MS) {
        writes.delete(key);
      }
    }
  }, []);

  const markLocalWrite = useCallback(
    (lotIds, rowVersion = null) => {
      const ids = Array.isArray(lotIds) ? lotIds : [lotIds];
      const now = Date.now();
      pruneLocalWrites(now);
      for (const rawId of ids) {
        if (rawId === null || rawId === undefined || rawId === '') continue;
        const key = String(rawId);
        localWritesRef.current.set(key, {
          at: now,
          rowVersion: rowVersion != null ? String(rowVersion) : null,
        });
      }
    },
    [pruneLocalWrites]
  );

  const subscribeRemoteFlash = useCallback((listener) => {
    if (typeof listener !== 'function') return () => {};
    flashListenersRef.current.add(listener);
    return () => {
      flashListenersRef.current.delete(listener);
    };
  }, []);

  const emitRemoteFlash = useCallback((lotIds) => {
    if (!lotIds || lotIds.length === 0) return;
    const emit = () => {
      for (const listener of flashListenersRef.current) {
        try {
          listener(lotIds);
        } catch {
          // Listener errors must never break realtime state sync.
        }
      }
    };
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      // Wait one frame after React commits the updated lot state before flashing.
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(emit);
      });
    } else {
      emit();
    }
  }, []);

  const flushBatch = useCallback(() => {
    batchTimerRef.current = null;
    const queued = pendingEventsRef.current;
    if (queued.size === 0) return;
    const batch = Array.from(queued.entries());
    queued.clear();

    const now = Date.now();
    pruneLocalWrites(now);

    const {
      rawLotsRef: lotsRef,
      includeGeometryRef: geomRef,
      getEditingLotIds: readEditingIds,
      setRawLots: updateLots,
      onRemoteApplied: notifyApplied,
      storageScope: scope,
    } = callbacksRef.current;

    const pendingOps = getPendingOperations(scope);
    const pendingLotIds = new Set(
      pendingOps.map((op) => (op?.lotId != null ? String(op.lotId) : '')).filter(Boolean)
    );
    const editingLotIds = readEditingIds ? readEditingIds() : new Set();
    const includeGeometry = Boolean(geomRef?.current);

    const ctx = {
      batch,
      now,
      localWrites: localWritesRef.current,
      pendingLotIds,
      editingLotIds,
      includeGeometry,
    };

    const preview = applyRemoteLotBatch(lotsRef?.current || [], ctx);
    if (!preview.appliedAny) return;

    updateLots((prev) => applyRemoteLotBatch(prev, ctx).next);
    notifyApplied?.();
    if (preview.flashedIds.length > 0) {
      emitRemoteFlash(preview.flashedIds);
    }
  }, [emitRemoteFlash, pruneLocalWrites]);

  useEffect(() => {
    if (!enabled || !userId || !supabase) {
      setStatus('offline');
      return undefined;
    }

    let disposed = false;

    if (!readBrowserOnline()) {
      setStatus('offline');
    } else {
      setStatus('connecting');
    }

    const channelInstance = ++nextChannelInstanceId;
    const channelName = `farm-lots-live-${userId}-${reconnectSeq}-${channelInstance}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'farm_lots' },
        (payload) => {
          if (disposed) return;
          const lotId = payload?.new?.id ?? payload?.old?.id;
          if (lotId === null || lotId === undefined || lotId === '') return;
          pendingEventsRef.current.set(String(lotId), payload);
          if (batchTimerRef.current) {
            clearTimeout(batchTimerRef.current);
          }
          batchTimerRef.current = setTimeout(() => {
            if (!disposed) flushBatch();
          }, BATCH_DEBOUNCE_MS);
        }
      )
      .subscribe((channelStatus) => {
        if (disposed) return;
        if (channelStatus === 'SUBSCRIBED') {
          setStatus(readBrowserOnline() ? 'live' : 'offline');
        } else if (
          channelStatus === 'CHANNEL_ERROR' ||
          channelStatus === 'TIMED_OUT' ||
          channelStatus === 'CLOSED'
        ) {
          setStatus('offline');
        }
      });

    const handleOnline = () => {
      if (disposed) return;
      setStatus('connecting');
      setReconnectSeq((n) => n + 1);
    };

    const handleOffline = () => {
      if (disposed) return;
      setStatus('offline');
    };

    const {
      data: { subscription: authSubscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (disposed) return;
      if (
        event === 'SIGNED_OUT' ||
        !nextSession ||
        (nextSession.user?.id && nextSession.user.id !== userId)
      ) {
        disposed = true;
        if (batchTimerRef.current) {
          clearTimeout(batchTimerRef.current);
          batchTimerRef.current = null;
        }
        pendingEventsRef.current.clear();
        setStatus('offline');
        supabase.removeChannel(channel);
        return;
      }
      if (event === 'TOKEN_REFRESHED' && nextSession.access_token) {
        supabase.realtime?.setAuth?.(nextSession.access_token);
        if (statusRef.current === 'offline' && readBrowserOnline()) {
          setStatus('connecting');
          setReconnectSeq((n) => n + 1);
        }
      }
    });

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      disposed = true;
      if (batchTimerRef.current) {
        clearTimeout(batchTimerRef.current);
        batchTimerRef.current = null;
      }
      pendingEventsRef.current.clear();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      authSubscription?.unsubscribe();
      supabase.removeChannel(channel);
    };
  }, [enabled, userId, reconnectSeq, flushBatch]);

  const retry = useCallback(() => {
    if (!enabled || !userId) return;
    if (readBrowserOnline()) {
      setStatus('connecting');
      setReconnectSeq((n) => n + 1);
    } else {
      setStatus('offline');
    }
    callbacksRef.current.onRetrySync?.();
  }, [enabled, userId]);

  return {
    status,
    retry,
    markLocalWrite,
    subscribeRemoteFlash,
  };
}

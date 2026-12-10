import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../supabaseClient.js';
import { fromPlantingFieldRow } from '../services/plantingService.js';

const BATCH_DEBOUNCE_MS = 300;
const LOCAL_ECHO_TTL_MS = 6000;
let nextPlantingChannelInstanceId = 0;

function readBrowserOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function applyPlantingFieldBatch(
  prev,
  { batch, now, projectId, localWrites, editingFieldIds }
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

  let appliedAny = false;
  const changedIds = [];

  for (const [key, payload] of batch) {
    const eventType = payload?.eventType;
    const incomingRow =
      payload?.new && Object.keys(payload.new).length > 0 ? payload.new : null;
    const incomingUpdatedAt = incomingRow?.updated_at ? String(incomingRow.updated_at) : null;

    // Ignore echo of this user's own writes (compare field id + timestamp / updated_at).
    const localWrite = localWrites.get(key);
    if (localWrite && now - localWrite.at <= LOCAL_ECHO_TTL_MS) {
      if (
        !localWrite.updatedAt ||
        !incomingUpdatedAt ||
        localWrite.updatedAt === incomingUpdatedAt
      ) {
        continue;
      }
    }

    const existingIndex = indexById.get(key);
    const existingField = existingIndex !== undefined ? (next || prev)[existingIndex] : null;

    // Never overwrite a field the user is actively editing.
    if (editingFieldIds.has(key)) {
      continue;
    }

    if (eventType === 'DELETE') {
      // DELETE payloads only carry the primary key (no project_id filter in Realtime).
      // Apply by field id if present in this project; ignore ids from other projects.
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
      if (projectId && String(incomingRow.project_id) !== String(projectId)) {
        continue;
      }
      if (
        existingField &&
        incomingUpdatedAt &&
        existingField.updatedAt &&
        String(existingField.updatedAt) === incomingUpdatedAt
      ) {
        continue;
      }

      const mapped = fromPlantingFieldRow(incomingRow);
      if (!mapped) continue;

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
      changedIds.push(mapped.id);
    }
  }

  return { next: next || prev, appliedAny, changedIds };
}

/**
 * Subscribes to realtime changes on `public.planting_fields` for a single active
 * planting project. Filters INSERT/UPDATE by `project_id`, handles unfiltered
 * DELETE by matching field id in the active project (never refetching all fields),
 * batches rapid events (~300ms), ignores own-write echoes, and re-subscribes
 * cleanly whenever `projectId` changes.
 */
export function usePlantingRealtime({
  enabled = false,
  userId = null,
  projectId = null,
  fieldsRef,
  getEditingFieldIds,
  setFields,
  onRemoteApplied,
  onRetrySync,
}) {
  const active = Boolean(enabled && userId && projectId);
  const [status, setStatus] = useState(() =>
    !active || !readBrowserOnline() ? 'offline' : 'connecting'
  );
  const statusRef = useRef(status);
  statusRef.current = status;
  const [reconnectSeq, setReconnectSeq] = useState(0);

  const localWritesRef = useRef(new Map());
  const pendingEventsRef = useRef(new Map());
  const batchTimerRef = useRef(null);

  const callbacksRef = useRef({
    projectId,
    fieldsRef,
    getEditingFieldIds,
    setFields,
    onRemoteApplied,
    onRetrySync,
  });
  callbacksRef.current = {
    projectId,
    fieldsRef,
    getEditingFieldIds,
    setFields,
    onRemoteApplied,
    onRetrySync,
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
    (fieldIds, updatedAt = null) => {
      const ids = Array.isArray(fieldIds) ? fieldIds : [fieldIds];
      const now = Date.now();
      pruneLocalWrites(now);
      for (const rawId of ids) {
        if (rawId === null || rawId === undefined || rawId === '') continue;
        localWritesRef.current.set(String(rawId), {
          at: now,
          updatedAt: updatedAt != null ? String(updatedAt) : null,
        });
      }
    },
    [pruneLocalWrites]
  );

  const flushBatch = useCallback(() => {
    batchTimerRef.current = null;
    const queued = pendingEventsRef.current;
    if (queued.size === 0) return;
    const batch = Array.from(queued.entries());
    queued.clear();

    const now = Date.now();
    pruneLocalWrites(now);

    const {
      projectId: currentProjectId,
      fieldsRef: currentFieldsRef,
      getEditingFieldIds: readEditingIds,
      setFields: updateFields,
      onRemoteApplied: notifyApplied,
    } = callbacksRef.current;

    if (!currentProjectId) return;

    const editingFieldIds = readEditingIds ? readEditingIds() : new Set();
    const ctx = {
      batch,
      now,
      projectId: currentProjectId,
      localWrites: localWritesRef.current,
      editingFieldIds,
    };

    const preview = applyPlantingFieldBatch(currentFieldsRef?.current || [], ctx);
    if (!preview.appliedAny) return;

    updateFields((prev) => applyPlantingFieldBatch(prev, ctx).next);
    notifyApplied?.(preview.changedIds);
  }, [pruneLocalWrites]);

  useEffect(() => {
    if (!active || !supabase) {
      setStatus('offline');
      return undefined;
    }

    let disposed = false;
    pendingEventsRef.current.clear();

    if (!readBrowserOnline()) {
      setStatus('offline');
    } else {
      setStatus('connecting');
    }

    const enqueueEvent = (payload) => {
      if (disposed) return;
      const fieldId = payload?.new?.id ?? payload?.old?.id;
      if (fieldId === null || fieldId === undefined || fieldId === '') return;
      pendingEventsRef.current.set(String(fieldId), payload);
      if (batchTimerRef.current) {
        clearTimeout(batchTimerRef.current);
      }
      batchTimerRef.current = setTimeout(() => {
        if (!disposed) flushBatch();
      }, BATCH_DEBOUNCE_MS);
    };

    const channelInstance = ++nextPlantingChannelInstanceId;
    const channelName = `planting-fields-${projectId}-${reconnectSeq}-${channelInstance}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'planting_fields',
          filter: `project_id=eq.${projectId}`,
        },
        enqueueEvent
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'planting_fields',
          filter: `project_id=eq.${projectId}`,
        },
        enqueueEvent
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'planting_fields',
        },
        enqueueEvent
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
  }, [active, userId, projectId, reconnectSeq, flushBatch]);

  const retry = useCallback(() => {
    if (!active) return;
    if (readBrowserOnline()) {
      setStatus('connecting');
      setReconnectSeq((n) => n + 1);
    } else {
      setStatus('offline');
    }
    callbacksRef.current.onRetrySync?.();
  }, [active]);

  return {
    status,
    retry,
    markLocalWrite,
  };
}


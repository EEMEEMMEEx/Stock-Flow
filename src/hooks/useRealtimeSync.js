import { useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase.js';

/**
 * Normalize table entries (string table names or full postgres_changes config objects)
 * into a deterministic list of Supabase subscription descriptors.
 *
 * @param {Array<string | { table: string, event?: string, schema?: string, filter?: string }>} tables
 * @returns {Array<{ event: string, schema: string, table: string, filter?: string }>}
 */
export function normalizeRealtimeTables(tables = []) {
  if (!Array.isArray(tables)) return [];
  return tables
    .map((entry) => {
      if (typeof entry === 'string') {
        const table = entry.trim();
        if (!table) return null;
        return { event: '*', schema: 'public', table };
      }
      if (entry && typeof entry === 'object' && typeof entry.table === 'string' && entry.table.trim()) {
        const normalized = {
          event: entry.event || '*',
          schema: entry.schema || 'public',
          table: entry.table.trim(),
        };
        if (entry.filter) {
          normalized.filter = entry.filter;
        }
        return normalized;
      }
      return null;
    })
    .filter(Boolean);
}

/**
 * Pure controller powering `useRealtimeSync` — handles debouncing, visibility resume,
 * and guaranteed timer + channel + listener cleanup.
 */
export function createRealtimeSyncController({
  channelName,
  tables = [],
  onSync,
  enabled = true,
  debounceMs = 400,
  syncOnVisibility = true,
  visibilityThrottleMs = 5000,
  onStatusChange = null,
  client = supabase,
  doc = typeof document !== 'undefined' ? document : null,
  now = () => Date.now(),
}) {
  const normalizedTables = normalizeRealtimeTables(tables);
  if (!enabled || !channelName || normalizedTables.length === 0 || !client) {
    return { dispose: () => {} };
  }

  let debounceTimer = null;
  let lastVisibilitySyncAt = 0;
  let disposed = false;

  const invokeSync = (meta) => {
    if (disposed) return;
    if (typeof onSync === 'function') {
      onSync(meta);
    }
  };

  const triggerDebouncedSync = (payload) => {
    if (disposed) return;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (debounceMs <= 0) {
      invokeSync({ source: 'realtime', payload });
      return;
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      invokeSync({ source: 'realtime', payload });
    }, debounceMs);
  };

  let channel = client.channel(channelName);
  for (const config of normalizedTables) {
    channel = channel.on('postgres_changes', config, triggerDebouncedSync);
  }
  channel.subscribe((status) => {
    if (!disposed && typeof onStatusChange === 'function') {
      onStatusChange(status);
    }
  });

  const handleVisibilityChange = () => {
    if (disposed || !doc || doc.visibilityState !== 'visible') return;
    const currentMs = now();
    if (currentMs - lastVisibilitySyncAt < visibilityThrottleMs) return;
    lastVisibilitySyncAt = currentMs;
    invokeSync({ source: 'visibility' });
  };

  if (syncOnVisibility && doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('visibilitychange', handleVisibilityChange);
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (syncOnVisibility && doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof client.removeChannel === 'function') {
      client.removeChannel(channel);
    }
  };

  return { dispose, channel };
}

/**
 * Reusable debounced Supabase realtime subscription hook with visibility awareness
 * and guaranteed cleanup of timers, event listeners, and realtime channels.
 *
 * @param {string} channelName
 * @param {Array<string | { table: string, event?: string, schema?: string, filter?: string }>} tables
 * @param {(meta?: { source: string, payload?: unknown }) => void} callback
 * @param {{ enabled?: boolean, debounceMs?: number, syncOnVisibility?: boolean, visibilityThrottleMs?: number, onStatusChange?: (status: string) => void }} [options]
 */
export function useRealtimeSync(channelName, tables, callback, options = {}) {
  const {
    enabled = true,
    debounceMs = 400,
    syncOnVisibility = true,
    visibilityThrottleMs = 5000,
    onStatusChange = null,
  } = options;

  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  const statusCallbackRef = useRef(onStatusChange);
  statusCallbackRef.current = onStatusChange;

  const tablesKey = JSON.stringify(normalizeRealtimeTables(tables));

  useEffect(() => {
    const parsedTables = JSON.parse(tablesKey);
    const controller = createRealtimeSyncController({
      channelName,
      tables: parsedTables,
      enabled,
      debounceMs,
      syncOnVisibility,
      visibilityThrottleMs,
      onSync: (meta) => callbackRef.current?.(meta),
      onStatusChange: (status) => statusCallbackRef.current?.(status),
    });

    return () => {
      controller.dispose();
    };
  }, [channelName, tablesKey, enabled, debounceMs, syncOnVisibility, visibilityThrottleMs]);
}

export default useRealtimeSync;

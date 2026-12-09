import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { DEFAULT_MAINTENANCE_STATE, MaintenanceContext } from './MaintenanceContext';

const POLL_INTERVAL_MS = 60_000;

export function MaintenanceProvider({ children }) {
  const [maintenance, setMaintenance] = useState(DEFAULT_MAINTENANCE_STATE);
  const [loading, setLoading] = useState(true);

  const refreshMaintenance = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('get_maintenance_status');
      if (error) {
        // Fail open when migration is not applied yet or transient RPC error occurs
        return;
      }
      if (data && typeof data === 'object') {
        const next = {
          enabled: Boolean(data.enabled),
          message: typeof data.message === 'string' ? data.message : '',
          estimated_end: typeof data.estimated_end === 'string' ? data.estimated_end : '',
        };
        setMaintenance((prev) => (
          prev.enabled === next.enabled &&
          prev.message === next.message &&
          prev.estimated_end === next.estimated_end
            ? prev
            : next
        ));
      }
    } catch {
      // Fail open on network error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshMaintenance();

    const handleSettingsUpdated = () => {
      refreshMaintenance();
    };
    const handleFocus = () => {
      refreshMaintenance();
    };

    const handlePoll = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      refreshMaintenance();
    };

    window.addEventListener('stockflow:settings-updated', handleSettingsUpdated);
    window.addEventListener('focus', handleFocus);
    const intervalId = window.setInterval(handlePoll, POLL_INTERVAL_MS);

    return () => {
      window.removeEventListener('stockflow:settings-updated', handleSettingsUpdated);
      window.removeEventListener('focus', handleFocus);
      window.clearInterval(intervalId);
    };
  }, [refreshMaintenance]);

  const contextValue = useMemo(
    () => ({ maintenance, loading, refreshMaintenance }),
    [maintenance, loading, refreshMaintenance]
  );

  return (
    <MaintenanceContext.Provider value={contextValue}>
      {children}
    </MaintenanceContext.Provider>
  );
}

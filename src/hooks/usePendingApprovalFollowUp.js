import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  DEFAULT_PENDING_APPROVAL_OVERDUE_HOURS,
  PENDING_APPROVAL_OVERDUE_SETTING_KEY,
  canShowPendingApprovers,
  evaluatePendingApprovalOverdue,
  filterApproversForOrder,
  normalizeRpcApproverRows,
  resolvePendingApprovalThresholdHours,
  resolveResponsibleApprovers,
} from '@/lib/pendingApprovalOverdue';
import { isSchemaMismatchError } from '@/lib/rpcErrors';

const ENV_THRESHOLD_HOURS = import.meta.env?.VITE_PENDING_APPROVAL_OVERDUE_HOURS;
const CLOCK_TICK_MS = 60 * 1000;

export const usePendingApprovalFollowUp = ({
  kind = 'withdrawal',
  orders = [],
  authContext = null,
} = {}) => {
  const [thresholdHours, setThresholdHours] = useState(() =>
    resolvePendingApprovalThresholdHours({
      envValue: ENV_THRESHOLD_HOURS,
      fallbackHours: DEFAULT_PENDING_APPROVAL_OVERDUE_HOURS,
    })
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [approvers, setApprovers] = useState([]);
  const [loadingApprovers, setLoadingApprovers] = useState(false);

  const authUserId = authContext?.profile?.id || authContext?.user?.id || null;

  const hasPermittedPendingOrder = useMemo(() => {
    if (!authUserId || !Array.isArray(orders) || orders.length === 0) return false;
    return orders.some((order) =>
      canShowPendingApprovers({ order, kind, authContext })
    );
  }, [orders, kind, authContext, authUserId]);

  useEffect(() => {
    if (!hasPermittedPendingOrder) return undefined;

    setNowMs(Date.now());
    const intervalId = setInterval(() => {
      setNowMs(Date.now());
    }, CLOCK_TICK_MS);

    return () => clearInterval(intervalId);
  }, [hasPermittedPendingOrder]);

  useEffect(() => {
    let active = true;

    const loadThresholdSetting = async () => {
      if (!authUserId) return;
      try {
        const { data, error } = await supabase
          .from('system_settings')
          .select('value')
          .eq('key', PENDING_APPROVAL_OVERDUE_SETTING_KEY)
          .maybeSingle();

        if (!active || error) return;
        setThresholdHours(
          resolvePendingApprovalThresholdHours({
            settingValue: data?.value,
            envValue: ENV_THRESHOLD_HOURS,
            fallbackHours: DEFAULT_PENDING_APPROVAL_OVERDUE_HOURS,
          })
        );
      } catch {
        // Fall back to env/default constant silently when setting key is absent.
      }
    };

    loadThresholdSetting();
    window.addEventListener('stockflow:settings-updated', loadThresholdSetting);
    return () => {
      active = false;
      window.removeEventListener('stockflow:settings-updated', loadThresholdSetting);
    };
  }, [authUserId]);

  useEffect(() => {
    let active = true;

    if (!hasPermittedPendingOrder) {
      setApprovers([]);
      setLoadingApprovers(false);
      return undefined;
    }

    const loadApprovers = async () => {
      setLoadingApprovers(true);
      try {
        const { data: rpcRows, error: rpcError } = await supabase.rpc(
          'get_pending_approval_approvers',
          { p_kind: kind }
        );

        if (!active) return;

        if (!rpcError && Array.isArray(rpcRows)) {
          setApprovers(normalizeRpcApproverRows(rpcRows));
          return;
        }

        if (rpcError && !isSchemaMismatchError(rpcError)) {
          console.warn('[PendingApprovalFollowUp] Approver RPC warning:', rpcError.message);
        }

        const [profilesRes, rolesRes, permsRes, rolePermsRes] = await Promise.all([
          supabase
            .from('profiles')
            .select('id, full_name, role, role_id, status, phone')
            .eq('status', 'active'),
          supabase.from('roles').select('id, code, name'),
          supabase.from('permissions').select('id, code'),
          supabase.from('role_permissions').select('role_id, permission_id'),
        ]);

        if (!active) return;

        if (profilesRes.error) {
          console.warn('[PendingApprovalFollowUp] Approver profile query failed:', profilesRes.error.message);
          setApprovers([]);
          return;
        }

        const profiles = profilesRes.data || [];
        const roles = rolesRes.error ? [] : rolesRes.data || [];
        const permissions = permsRes.error ? [] : permsRes.data || [];
        const rolePermissions = rolePermsRes.error ? [] : rolePermsRes.data || [];

        const resolved = resolveResponsibleApprovers({
          kind,
          profiles,
          roles,
          permissions,
          rolePermissions,
        });
        setApprovers(resolved);
      } catch (err) {
        if (active) {
          console.warn('[PendingApprovalFollowUp] Failed to resolve approvers:', err);
          setApprovers([]);
        }
      } finally {
        if (active) setLoadingApprovers(false);
      }
    };

    loadApprovers();
    return () => {
      active = false;
    };
  }, [hasPermittedPendingOrder, kind, authUserId]);

  const getOrderFollowUp = useCallback(
    (order) => {
      if (!canShowPendingApprovers({ order, kind, authContext })) {
        return null;
      }

      const evaluation = evaluatePendingApprovalOverdue(order, {
        kind,
        thresholdHours,
        nowMs,
      });

      if (!evaluation.isPending) {
        return null;
      }

      return {
        evaluation,
        approvers: filterApproversForOrder(approvers, order, kind),
        loading: loadingApprovers,
      };
    },
    [kind, authContext, thresholdHours, nowMs, approvers, loadingApprovers]
  );

  return {
    thresholdHours,
    nowMs,
    approvers,
    loadingApprovers,
    getOrderFollowUp,
  };
};

export default usePendingApprovalFollowUp;

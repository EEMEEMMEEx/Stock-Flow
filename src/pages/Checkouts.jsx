import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import {
  RotateCcw, Plus, Clock, History, RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/i18n';
import { applyCheckoutOrdersScope, canAccessCheckoutRecord, filterCheckoutOrders } from '@/lib/orderHistoryAuth';
import { canRequesterCancelPendingOrder } from '@/lib/checkoutPendingCancel';
import { cleanRpcMessage, isSchemaMismatchError } from '@/lib/rpcErrors';
import { usePendingApprovalFollowUp } from '@/hooks/usePendingApprovalFollowUp';

import CheckoutPosTerminal from '@/components/checkouts/CheckoutPosTerminal';
import CheckoutActiveList from '@/components/checkouts/CheckoutActiveList';
import CheckoutPendingList from '@/components/checkouts/CheckoutPendingList';
import CheckoutReturnModal from '@/components/checkouts/CheckoutReturnModal';
import CheckoutReturnReviewModal from '@/components/checkouts/CheckoutReturnReviewModal';
import CheckoutDetailModal from '@/components/checkouts/CheckoutDetailModal';
import CheckoutExtendModal from '@/components/checkouts/CheckoutExtendModal';
import CheckoutHistoryList from '@/components/checkouts/CheckoutHistoryList';
import CheckoutApproveModal from '@/components/checkouts/CheckoutApproveModal';
import CheckoutRejectModal from '@/components/checkouts/CheckoutRejectModal';
import CheckoutCancelModal from '@/components/checkouts/CheckoutCancelModal';
import CheckoutPendingCancelModal from '@/components/checkouts/CheckoutPendingCancelModal';
import SuperRevertActionModal from '@/components/common/SuperRevertActionModal';

const CHECKOUT_TABS = ['pending', 'active', 'pos', 'history'];

const Checkouts = () => {
  const { user, profile, can, canAny, isAdmin, isSuperAdmin, canRevertAction, permissions } = useAuth();
  const { t } = useTranslation();

  const canCreate = can('checkouts.create');
  const canReturn = can('checkouts.return');
  const canExtend = can('checkouts.extend') || can('checkouts.update');
  const canApprove = can('checkouts.approve') || isAdmin || isSuperAdmin;
  const canReject = can('checkouts.reject') || canApprove;
  const canCancel = can('checkouts.cancel') || isSuperAdmin;

  // Navigation Tabs: 'pending' | 'active' | 'pos' | 'history'
  // The URL query string is the single source of truth for the active tab, so
  // notification deep-links (?tab=pending&id=...) cannot leave stale state behind.
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const idParam = searchParams.get('id');
  const activeTab = CHECKOUT_TABS.includes(tabParam) ? tabParam : 'active';
  const setActiveTab = useCallback((nextTab) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tab', nextTab);
      next.delete('id');
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);

  // Master Data
  const [projects, setProjects] = useState([]);
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [rawBalances, setRawBalances] = useState([]);
  const [orders, setOrders] = useState([]);

  const authContext = useMemo(
    () => ({ user, profile, isAdmin, isSuperAdmin, can, canAny, permissions }),
    [user, profile, isAdmin, isSuperAdmin, can, canAny, permissions]
  );
  const { getOrderFollowUp: getPendingFollowUp } = usePendingApprovalFollowUp({
    kind: 'checkout',
    orders,
    authContext,
  });

  // Modal states
  const [selectedOrderForReturn, setSelectedOrderForReturn] = useState(null);
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [selectedOrderForReturnReview, setSelectedOrderForReturnReview] = useState(null);
  const [isReturnReviewModalOpen, setIsReturnReviewModalOpen] = useState(false);
  const [selectedOrderForExtend, setSelectedOrderForExtend] = useState(null);
  const [isExtendModalOpen, setIsExtendModalOpen] = useState(false);
  const [selectedOrderForDetail, setSelectedOrderForDetail] = useState(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);

  // Approval & Rejection states
  const [selectedOrderForApprove, setSelectedOrderForApprove] = useState(null);
  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false);
  const [approving, setApproving] = useState(false);

  const [selectedOrderForReject, setSelectedOrderForReject] = useState(null);
  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [rejecting, setRejecting] = useState(false);

  // Cancellation states (SUPER Role)
  const [selectedOrderForCancel, setSelectedOrderForCancel] = useState(null);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  // Requester Pending Cancellation states
  const [selectedOrderForRequesterCancel, setSelectedOrderForRequesterCancel] = useState(null);
  const [isRequesterCancelModalOpen, setIsRequesterCancelModalOpen] = useState(false);
  const [requesterCancelling, setRequesterCancelling] = useState(false);

  // Revert states (SUPER Role)
  const [revertTarget, setRevertTarget] = useState(null);
  const [isRevertModalOpen, setIsRevertModalOpen] = useState(false);

  // Deep-link support: open the approval modal for ?tab=pending&id=<order> or detail modal for ?tab=history/active&id=<order>
  const handledNotificationIdRef = useRef(null);
  useEffect(() => {
    if (!idParam || loading) return;
    if (handledNotificationIdRef.current === idParam) return;

    const targetOrder = orders.find(o => o.id === idParam || o.order_number === idParam);
    if (!targetOrder) {
      handledNotificationIdRef.current = idParam;
      toast.error(t('common.unauthorized', 'Unauthorized access'));
      return;
    }

    if (activeTab === 'pending' && canApprove && targetOrder.status === 'pending') {
      handledNotificationIdRef.current = idParam;
      setSelectedOrderForApprove(targetOrder);
      setIsApproveModalOpen(true);
      return;
    }

    if (activeTab === 'history' || activeTab === 'active') {
      const authContext = { user, profile, isAdmin, isSuperAdmin, can, canAny, permissions };
      if (!canAccessCheckoutRecord(targetOrder, authContext)) {
        handledNotificationIdRef.current = idParam;
        toast.error(t('common.unauthorized', 'Unauthorized access'));
        return;
      }
      handledNotificationIdRef.current = idParam;
      setSelectedOrderForDetail(targetOrder);
      setIsDetailModalOpen(true);
    }
  }, [idParam, loading, orders, activeTab, canApprove, user, profile, isAdmin, isSuperAdmin, can, canAny, permissions, t]);

  // Fetch all checkout orders with line items
  const fetchCheckoutData = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError(null);

      let ordQuery = supabase
        .from('checkout_orders')
        .select(`
          *,
          projects (*),
          profiles:created_by (*),
          checkout_items (
            *,
            items (*)
          ),
          checkout_return_logs (*)
        `)
        .order('created_at', { ascending: false });

      // Apply RBAC scope: Admin/Supervisor/Approver sees all, regular staff sees only their own
      ordQuery = applyCheckoutOrdersScope(ordQuery, {
        user,
        profile,
        isAdmin,
        isSuperAdmin,
        can,
        canAny,
        permissions
      });

      // Parallelize queries for projects, items, categories, stock balance, and checkout orders
      const [projRes, itemRes, catRes, balRes, ordRes] = await Promise.all([
        supabase
          .from('projects')
          .select('id, name, project_code, location, description, status')
          .eq('status', 'active')
          .order('name'),
        supabase
          .from('items')
          .select('id, name, model, sku, item_type, parent_sku, unit, description, notes, image_url, category_id')
          .order('name'),
        supabase
          .from('categories')
          .select('id, name')
          .order('name'),
        supabase
          .from('stock_balance')
          .select('project_id, item_id, item_name, unit, project_name, balance'),
        ordQuery
      ]);

      if (projRes.error) throw projRes.error;
      setProjects(projRes.data || []);

      if (itemRes.error) throw itemRes.error;
      setItems(itemRes.data || []);

      if (!catRes.error) {
        setCategories(catRes.data || []);
      }

      if (balRes.error) throw balRes.error;
      setRawBalances(balRes.data || []);

      if (ordRes.error) {
        throw ordRes.error;
      } else {
        let loadedOrders = ordRes.data || [];

        // Enrich creator profiles if PostgREST embedding returned null or empty array
        const unmappedCreatorIds = [
          ...new Set(
            loadedOrders
              .filter(o => o.created_by && (!o.profiles || (Array.isArray(o.profiles) && o.profiles.length === 0)))
              .map(o => o.created_by)
          )
        ];

        if (unmappedCreatorIds.length > 0) {
          try {
            // NOTE: public.profiles has NO email column (emails live in auth.users only),
            // so `email` must never be part of this select list.
            const { data: profs, error: profErr } = await supabase
              .from('profiles')
              .select('id, full_name, role')
              .in('id', unmappedCreatorIds);

            if (profErr) {
              console.error(
                '[Checkouts] Creator profile enrichment failed:',
                `code=${profErr.code}`,
                `message=${profErr.message}`,
                `details=${profErr.details}`,
                `hint=${profErr.hint}`
              );
            }

            if (profs && profs.length > 0) {
              const profMap = new Map(profs.map(p => [p.id, p]));
              loadedOrders = loadedOrders.map(o => {
                if (o.created_by && profMap.has(o.created_by)) {
                  return {
                    ...o,
                    profiles: profMap.get(o.created_by)
                  };
                }
                return o;
              });
            }
          } catch (profErr) {
            console.warn('Enrich creator profiles notice:', profErr);
          }
        }

        // Enrich borrower profiles (digital signature of the borrower).
        // checkout_orders has no populated signature_url column, so the borrower
        // signature can only come from public.profiles via borrower_id.
        const unmappedBorrowerIds = [
          ...new Set(
            loadedOrders
              .filter(o => o.borrower_id && !o.borrower)
              .map(o => o.borrower_id)
          )
        ];

        if (unmappedBorrowerIds.length > 0) {
          try {
            const { data: borrowers, error: borrowerErr } = await supabase
              .from('profiles')
              .select('id, full_name, signature_url')
              .in('id', unmappedBorrowerIds);

            if (borrowerErr) {
              console.error(
                '[Checkouts] Borrower profile enrichment failed:',
                `code=${borrowerErr.code}`,
                `message=${borrowerErr.message}`,
                `details=${borrowerErr.details}`,
                `hint=${borrowerErr.hint}`
              );
            }

            if (borrowers && borrowers.length > 0) {
              const borrowerMap = new Map(borrowers.map(p => [p.id, p]));
              loadedOrders = loadedOrders.map(o => (
                o.borrower_id && borrowerMap.has(o.borrower_id)
                  ? { ...o, borrower: borrowerMap.get(o.borrower_id) }
                  : o
              ));
            }
          } catch (borrowerErr) {
            console.warn('Enrich borrower profiles notice:', borrowerErr);
          }
        }

        // Normalize order.profiles: if it's an array, extract the first object
        loadedOrders = loadedOrders.map(o => {
          if (Array.isArray(o.profiles)) {
            return {
              ...o,
              profiles: o.profiles[0] || null
            };
          }
          return o;
        });

        // Resolve the SUPER actor name for the "reverted by ..." badge. The
        // last_reverted_by column only exists after migration 83, so it is
        // read from the * payload and tolerated when absent.
        const reverterIds = [...new Set(loadedOrders.map(o => o.last_reverted_by).filter(Boolean))];
        if (reverterIds.length > 0) {
          const { data: reverterProfiles, error: reverterError } = await supabase
            .from('profiles')
            .select('id, full_name')
            .in('id', reverterIds);
          if (reverterError) {
            console.warn('[Checkouts] Reverter profile lookup failed:', reverterError.message);
          }
          const reverterById = new Map((reverterProfiles || []).map(p => [p.id, p]));
          loadedOrders = loadedOrders.map(o => (
            o.last_reverted_by && reverterById.has(o.last_reverted_by)
              ? { ...o, reverter: reverterById.get(o.last_reverted_by) }
              : o
          ));
        }

        const scopedOrders = filterCheckoutOrders(loadedOrders, {
          user,
          profile,
          isAdmin,
          isSuperAdmin,
          can,
          canAny,
          permissions
        });
        setOrders(scopedOrders);
      }
    } catch (err) {
      console.error('Error fetching checkout data:', err);
      setFetchError(err?.message || t('checkouts.toasts.loadFailed'));
      toast.error(t('checkouts.toasts.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t, user, profile, isAdmin, isSuperAdmin, can, canAny, permissions]);

  useEffect(() => {
    fetchCheckoutData();
  }, [fetchCheckoutData]);

  // Supabase Realtime Live Sync & Visibility Auto-Refresh
  useEffect(() => {
    const channel = supabase
      .channel('checkouts-live-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'checkout_orders' },
        () => fetchCheckoutData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'checkout_return_logs' },
        () => fetchCheckoutData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'checkout_extension_logs' },
        () => fetchCheckoutData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'stock_transactions' },
        () => fetchCheckoutData()
      )
      .subscribe();

  const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchCheckoutData();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchCheckoutData]);

  // Modal triggers
  const handleOpenReturnModal = (order) => {
    const isOrderBorrower = Boolean(user?.id) && (order?.borrower_id === user.id || order?.created_by === user.id);
    if (!canReturn && !isOrderBorrower) {
      toast.error(t('checkouts.toasts.noReturnPermission'));
      return;
    }
    setSelectedOrderForReturn(order);
    setIsReturnModalOpen(true);
  };

  const handleOpenReturnReviewModal = (order) => {
    if (!canApprove) return;
    setSelectedOrderForReturnReview(order);
    setIsReturnReviewModalOpen(true);
  };

  const handleOpenExtendModal = (order) => {
    setSelectedOrderForExtend(order);
    setIsExtendModalOpen(true);
  };

  const handleOpenDetailModal = (order) => {
    if (!order) return;
    const authContext = { user, profile, isAdmin, isSuperAdmin, can, canAny, permissions };
    if (!canAccessCheckoutRecord(order, authContext)) {
      toast.error(t('common.unauthorized', 'Unauthorized access'));
      return;
    }
    setSelectedOrderForDetail(order);
    setIsDetailModalOpen(true);
  };

  const handleOpenApproveModal = (order) => {
    setSelectedOrderForApprove(order);
    setIsApproveModalOpen(true);
  };

  const handleOpenRejectModal = (order) => {
    setSelectedOrderForReject(order);
    setIsRejectModalOpen(true);
  };

  const handleConfirmApprove = async (order, notes) => {
    try {
      setApproving(true);
      const { data, error } = await supabase.rpc('approve_checkout_order', {
        p_payload: {
          order_id: order.id,
          notes: notes || null
        }
      });

      if (error) throw error;

      toast.success(data?.message || t('checkouts.approveSuccess', 'อนุมัติและจ่ายพัสดุเรียบร้อยแล้ว'));
      setIsApproveModalOpen(false);
      setSelectedOrderForApprove(null);

      await fetchCheckoutData();
    } catch (err) {
      console.error('Approve checkout error:', err);
      toast.error(err.message || t('checkouts.approveFailed', 'เกิดข้อผิดพลาดในการอนุมัติคำขอ'));
    } finally {
      setApproving(false);
    }
  };

  const handleConfirmReject = async (order, rejectionReason) => {
    try {
      setRejecting(true);
      const { data, error } = await supabase.rpc('reject_checkout_order', {
        p_payload: {
          order_id: order.id,
          rejection_reason: rejectionReason
        }
      });

      if (error) throw error;

      toast.success(data?.message || t('checkouts.rejectSuccess', 'ปฏิเสธคำขอยืมเรียบร้อยแล้ว'));
      setIsRejectModalOpen(false);
      setSelectedOrderForReject(null);

      await fetchCheckoutData();
    } catch (err) {
      console.error('Reject checkout error:', err);
      toast.error(err.message || t('checkouts.rejectFailed', 'เกิดข้อผิดพลาดในการปฏิเสธคำขอ'));
    } finally {
      setRejecting(false);
    }
  };

  const handleOpenRevertModal = (order, kind, returnLog = null) => {
    if (!canRevertAction || !order || !kind) return;
    setRevertTarget({ order, kind, returnLog });
    setIsRevertModalOpen(true);
  };

  const handleOpenCancelModal = (order) => {
    setSelectedOrderForCancel(order);
    setIsCancelModalOpen(true);
  };

  const handleConfirmCancel = async (orderId, reason) => {
    if (!canCancel || cancelling) return;
    let toastId;
    try {
      setCancelling(true);
      toastId = toast.loading(t('checkouts.toasts.cancelling', 'กำลังยกเลิกรายการยืม-คืน...'));
      const { data, error } = await supabase.rpc('super_cancel_checkout_order', {
        p_order_id: orderId,
        p_reason: reason.trim() || null
      });
      if (error) throw error;

      toast.success(data?.message || t('checkouts.toasts.cancelled', 'ยกเลิกรายการยืม-คืนเรียบร้อยแล้ว'), { id: toastId });
      setIsCancelModalOpen(false);
      setSelectedOrderForCancel(null);
      await fetchCheckoutData();
    } catch (err) {
      console.error('Cancel checkout error:', err);
      const cleanErrMsg = err.message
        ? err.message.replace(/.*(?:EXCEPTION|Error|P0001):\s*/i, '')
        : 'Failed to cancel checkout order';
      if (toastId) {
        toast.error(cleanErrMsg, { id: toastId });
      } else {
        toast.error(cleanErrMsg);
      }
    } finally {
      setCancelling(false);
    }
  };

  const handleOpenRequesterCancelModal = (order) => {
    if (!canRequesterCancelPendingOrder(order, user?.id)) {
      toast.error(t('checkouts.toasts.pendingCancelUnauthorized', 'คุณไม่สามารถยกเลิกคำขอยืมนี้ได้'));
      return;
    }
    setSelectedOrderForRequesterCancel(order);
    setIsRequesterCancelModalOpen(true);
  };

  const handleConfirmRequesterCancel = async (order, reason) => {
    if (!order?.id || requesterCancelling || !canRequesterCancelPendingOrder(order, user?.id)) {
      return;
    }
    let toastId;
    try {
      setRequesterCancelling(true);
      toastId = toast.loading(t('checkouts.toasts.pendingCancelling', 'กำลังยกเลิกคำขอยืม...'));
      const { data, error } = await supabase.rpc('cancel_pending_checkout_order', {
        p_order_id: order.id,
        p_reason: reason?.trim() || null
      });
      if (error) throw error;

      toast.success(
        data?.message || t('checkouts.toasts.pendingCancelled', 'ยกเลิกคำขอยืมเรียบร้อยแล้ว'),
        { id: toastId }
      );
      setIsRequesterCancelModalOpen(false);
      setSelectedOrderForRequesterCancel(null);
      await fetchCheckoutData();
    } catch (err) {
      console.error('Requester cancel pending checkout error:', err);
      const cleanErrMsg = isSchemaMismatchError(err)
        ? t('checkouts.toasts.pendingCancelMigrationMissing', 'ยังไม่ได้ติดตั้ง migration 106 (cancel_pending_checkout_order) กรุณาแจ้งผู้ดูแลระบบ')
        : cleanRpcMessage(err) || t('checkouts.toasts.pendingCancelFailed', 'ไม่สามารถยกเลิกคำขอยืมได้');
      if (toastId) {
        toast.error(cleanErrMsg, { id: toastId });
      } else {
        toast.error(cleanErrMsg);
      }
    } finally {
      setRequesterCancelling(false);
    }
  };

  const pendingOrdersCount = useMemo(() => {
    return orders.filter(o => o.status === 'pending').length;
  }, [orders]);

  const activeOrdersCount = useMemo(() => {
    return orders.filter(o => {
      if (o.status === 'completed' || o.status === 'pending' || o.status === 'rejected' || o.status === 'cancelled' || o.actual_returned_date) return false;
      const items = o.checkout_items || [];
      if (items.length === 0) return true;
      const totalBorrowed = items.reduce((s, i) => s + Number(i.quantity_borrowed || 0), 0);
      const totalReturned = items.reduce((s, i) => s + Number(i.quantity_returned || 0) + Number(i.quantity_damaged || 0) + Number(i.quantity_lost || 0) + Number(i.quantity_consumed || 0), 0);
      return (totalBorrowed - totalReturned) > 0;
    }).length;
  }, [orders]);

  return (
    <div className="space-y-6">
      {/* Top Header with Quick Actions */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-primary/10 text-primary border border-primary/20 shadow-xs">
            <RotateCcw className="w-6 h-6" />
          </div>
          <div>
            <div className="space-y-0.5">
              <h1 className="text-2xl font-bold text-foreground tracking-tight flex items-center gap-2">
                <span>{t('checkouts.title')}</span>
              </h1>
              <p className="text-xs text-muted-foreground">
                {t('checkouts.subtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchCheckoutData}
            disabled={loading}
            className="rounded-lg h-11 sm:h-9 px-3 gap-1.5 border-input hover:bg-accent text-xs font-semibold cursor-pointer shadow-2xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? t('common.loading') : t('common.refresh')}</span>
          </Button>

          {activeTab !== 'pos' && canCreate && (
            <Button
              size="sm"
              onClick={() => setActiveTab('pos')}
              className="rounded-lg h-11 sm:h-9 px-4 bg-primary hover:bg-primary/90 text-primary-foreground text-xs gap-1.5 font-semibold cursor-pointer shadow-xs transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{t('checkouts.newCheckout')}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Navigation Tabs (Canonical Radix Tabs) */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="w-full sm:w-fit h-auto grid grid-cols-2 sm:inline-flex p-1 bg-muted/50 rounded-xl border border-border gap-1">
          <TabsTrigger
            value="pending"
            className="flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-[36px] rounded-lg text-xs font-semibold data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs"
          >
            <Clock className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            <span>{t('checkouts.pendingTab', 'รออนุมัติ')}</span>
            {pendingOrdersCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-mono font-bold">
                {pendingOrdersCount}
              </span>
            )}
          </TabsTrigger>

          <TabsTrigger
            value="active"
            className="flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-[36px] rounded-lg text-xs font-semibold data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('checkouts.activeTab')}</span>
            {activeOrdersCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-primary/15 text-primary text-[10px] font-mono font-bold">
                {activeOrdersCount}
              </span>
            )}
          </TabsTrigger>

          {canCreate && (
            <TabsTrigger
              value="pos"
              className="flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-[36px] rounded-lg text-xs font-semibold data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('checkouts.posTab')}</span>
            </TabsTrigger>
          )}

          <TabsTrigger
            value="history"
            className="flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 sm:py-1.5 min-h-[44px] sm:min-h-[36px] rounded-lg text-xs font-semibold data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs"
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('checkouts.historyTab')}</span>
          </TabsTrigger>
        </TabsList>

        {fetchError ? (
          <DataStateBanner
            state="error"
            title={t('checkouts.toasts.loadFailed')}
            description={fetchError}
            onRetry={fetchCheckoutData}
          />
        ) : (
          <>
            <TabsContent value="pending" className="mt-0">
              {loading && orders.length === 0 ? (
                <DataStateBanner state="loading" skeletonRows={5} />
              ) : (
                <CheckoutPendingList
                  orders={orders}
                  loading={loading}
                  canApprove={canApprove}
                  canReject={canReject}
                  currentUserId={user?.id || null}
                  getPendingFollowUp={getPendingFollowUp}
                  onOpenApproveModal={handleOpenApproveModal}
                  onOpenRejectModal={handleOpenRejectModal}
                  onOpenDetailModal={handleOpenDetailModal}
                  onOpenRequesterCancelModal={handleOpenRequesterCancelModal}
                />
              )}
            </TabsContent>

            <TabsContent value="active" className="mt-0">
              {loading && orders.length === 0 ? (
                <DataStateBanner state="loading" skeletonRows={5} />
              ) : (
                <CheckoutActiveList
                  orders={orders}
                  loading={loading}
                  canReturn={canReturn}
                  canExtend={canExtend}
                  canApprove={canApprove}
                  currentUserId={user?.id || null}
                  onOpenReturnModal={handleOpenReturnModal}
                  onOpenReturnReviewModal={handleOpenReturnReviewModal}
                  onOpenExtendModal={handleOpenExtendModal}
                  onOpenDetailModal={handleOpenDetailModal}
                  canRevertAction={canRevertAction}
                  onOpenRevertModal={handleOpenRevertModal}
                />
              )}
            </TabsContent>

            {canCreate && (
              <TabsContent value="pos" className="mt-0">
                <CheckoutPosTerminal
                  projects={projects}
                  items={items}
                  categories={categories}
                  rawBalances={rawBalances}
                  onCheckoutSuccess={(data) => {
                    fetchCheckoutData();
                    if (data?.status === 'pending') {
                      setActiveTab('pending');
                    } else {
                      setActiveTab('active');
                    }
                  }}
                />
              </TabsContent>
            )}

            <TabsContent value="history" className="mt-0">
              {loading && orders.length === 0 ? (
                <DataStateBanner state="loading" skeletonRows={5} />
              ) : (
                <CheckoutHistoryList
                  orders={orders}
                  loading={loading}
                  isSuperAdmin={isSuperAdmin}
                  canCancel={canCancel}
                  canRevertAction={canRevertAction}
                  onOpenDetailModal={handleOpenDetailModal}
                  onOpenCancelModal={handleOpenCancelModal}
                  onOpenRevertModal={handleOpenRevertModal}
                />
              )}
            </TabsContent>
          </>
        )}
      </Tabs>

      {/* Approve Modal */}
      <CheckoutApproveModal
        isOpen={isApproveModalOpen}
        onClose={() => {
          setIsApproveModalOpen(false);
          setSelectedOrderForApprove(null);
        }}
        order={selectedOrderForApprove}
        onConfirmApprove={handleConfirmApprove}
        loading={approving}
      />

      {/* Reject Modal */}
      <CheckoutRejectModal
        isOpen={isRejectModalOpen}
        onClose={() => {
          setIsRejectModalOpen(false);
          setSelectedOrderForReject(null);
        }}
        order={selectedOrderForReject}
        onConfirmReject={handleConfirmReject}
        loading={rejecting}
      />

      {/* Return Modal */}
      <CheckoutReturnModal
        isOpen={isReturnModalOpen}
        onClose={() => {
          setIsReturnModalOpen(false);
          setSelectedOrderForReturn(null);
        }}
        order={selectedOrderForReturn}
        projects={projects}
        onReturnSuccess={() => {
          fetchCheckoutData();
        }}
      />

      {/* Admin Return Photo Review Modal */}
      <CheckoutReturnReviewModal
        isOpen={isReturnReviewModalOpen}
        onClose={() => {
          setIsReturnReviewModalOpen(false);
          setSelectedOrderForReturnReview(null);
        }}
        order={selectedOrderForReturnReview}
        onConfirmSuccess={() => {
          fetchCheckoutData();
        }}
      />

      {/* Extend Return Due Date Modal */}
      <CheckoutExtendModal
        isOpen={isExtendModalOpen}
        onClose={() => {
          setIsExtendModalOpen(false);
          setSelectedOrderForExtend(null);
        }}
        order={selectedOrderForExtend}
        onExtendSuccess={() => {
          fetchCheckoutData();
        }}
      />

      {/* Detail & Print Modal */}
      <CheckoutDetailModal
        isOpen={isDetailModalOpen}
        onClose={() => {
          setIsDetailModalOpen(false);
          setSelectedOrderForDetail(null);
        }}
        order={selectedOrderForDetail}
        pendingFollowUp={selectedOrderForDetail ? getPendingFollowUp(selectedOrderForDetail) : null}
        canReturn={canReturn || (Boolean(user?.id) && (selectedOrderForDetail?.borrower_id === user?.id || selectedOrderForDetail?.created_by === user?.id))}
        canExtend={canExtend}
        canApprove={canApprove}
        isSuperAdmin={isSuperAdmin}
        canCancel={canCancel}
        canRevertAction={canRevertAction}
        onOpenReturnModal={handleOpenReturnModal}
        onOpenExtendModal={handleOpenExtendModal}
        onOpenCancelModal={handleOpenCancelModal}
        onOpenRevertModal={handleOpenRevertModal}
        onConfirmReturnSuccess={fetchCheckoutData}
      />

      {/* Cancel Modal (SUPER Role) */}
      <CheckoutCancelModal
        isOpen={isCancelModalOpen}
        onClose={() => {
          setIsCancelModalOpen(false);
          setSelectedOrderForCancel(null);
        }}
        order={selectedOrderForCancel}
        onConfirmCancel={handleConfirmCancel}
        isProcessing={cancelling}
      />

      {/* Requester Pending Cancel Modal */}
      <CheckoutPendingCancelModal
        isOpen={isRequesterCancelModalOpen}
        onClose={() => {
          if (requesterCancelling) return;
          setIsRequesterCancelModalOpen(false);
          setSelectedOrderForRequesterCancel(null);
        }}
        order={selectedOrderForRequesterCancel}
        onConfirmCancel={handleConfirmRequesterCancel}
        isProcessing={requesterCancelling}
      />

      {/* Revert Modal (SUPER Role) */}
      <SuperRevertActionModal
        isOpen={isRevertModalOpen}
        onClose={() => {
          setIsRevertModalOpen(false);
          setRevertTarget(null);
        }}
        kind={revertTarget?.kind}
        order={revertTarget?.order}
        returnLog={revertTarget?.returnLog}
        onSuccess={(_data, _reason) => {
          setIsDetailModalOpen(false);
          fetchCheckoutData();
        }}
      />
    </div>
  );
};

export default Checkouts;

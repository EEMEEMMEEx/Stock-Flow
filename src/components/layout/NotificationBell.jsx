import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell, BellRing, BellOff, Smartphone, CheckCheck, CircleAlert,
  ClipboardCheck, ClipboardList, ClipboardPlus, FileClock, PackageCheck,
  PackagePlus, RefreshCw, RotateCcw, AlertTriangle,
  Clock, ShieldCheck
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { resolveNotificationTarget } from '@/lib/notificationTargets';
import {
  getCurrentPushSubscription,
  getPushSupportStatus,
  subscribeUserToPush,
  unsubscribeUserFromPush
} from '@/lib/notificationClient';
import { useNotifications } from '@/hooks/useNotifications';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import NotificationItem from './NotificationItem';
import { cn } from '@/lib/utils';
import toast from 'react-hot-toast';
import { useTranslation } from '@/i18n';

const controlClassName = 'h-10 w-10 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 shrink-0 rounded-lg border border-input bg-background text-foreground shadow-xs transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 cursor-pointer';
const menuContentClassName = 'w-[min(26rem,calc(100vw-1.5rem))] p-2';

const formatRelativeTime = (timestamp, t) => {
  if (!timestamp) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000));
  if (seconds < 60) return t('notifications.time.justNow');
  if (seconds < 3600) {
    const mins = Math.floor(seconds / 60);
    return t('notifications.time.minutesAgo', { count: mins });
  }
  if (seconds < 86400) {
    const hours = Math.floor(seconds / 3600);
    return t('notifications.time.hoursAgo', { count: hours });
  }
  const days = Math.floor(seconds / 86400);
  return t('notifications.time.daysAgo', { count: days });
};

const notificationPresentation = (eventType, t) => {
  switch (eventType) {
    case 'withdrawal.submitted':
    case 'withdrawal_submitted':
      return { 
        icon: ClipboardPlus, 
        className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/20',
        badge: t('notifications.badges.newWithdrawal'),
        badgeClass: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
      };
    case 'withdrawal.approved':
    case 'withdrawal_approved':
      return { 
        icon: ClipboardCheck, 
        className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
        badge: t('notifications.badges.approved'),
        badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
      };
    case 'withdrawal.rejected':
    case 'withdrawal_rejected':
      return { 
        icon: CircleAlert, 
        className: 'bg-destructive/15 text-destructive border-destructive/20',
        badge: t('notifications.badges.rejected'),
        badgeClass: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
      };
    case 'withdrawal.completed':
    case 'withdrawal_completed':
      return { 
        icon: PackageCheck, 
        className: 'bg-primary/15 text-primary border-primary/20',
        badge: t('notifications.badges.completed'),
        badgeClass: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
      };
    case 'checkout.submitted':
    case 'checkout_submitted':
      return {
        icon: ClipboardList,
        className: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/20',
        badge: t('notifications.badges.newCheckout'),
        badgeClass: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'
      };
    case 'checkout.approved':
    case 'checkout_approved':
      return {
        icon: ClipboardCheck,
        className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
        badge: t('notifications.badges.approved'),
        badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
      };
    case 'checkout.rejected':
    case 'checkout_rejected':
      return {
        icon: CircleAlert,
        className: 'bg-destructive/15 text-destructive border-destructive/20',
        badge: t('notifications.badges.rejected'),
        badgeClass: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
      };
    case 'checkout.completed':
    case 'checkout_completed':
      return {
        icon: PackageCheck,
        className: 'bg-primary/15 text-primary border-primary/20',
        badge: t('notifications.badges.completed'),
        badgeClass: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
      };
    case 'checkout.overdue':
    case 'checkout_overdue':
      return { 
        icon: RotateCcw, 
        className: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/20',
        badge: t('notifications.badges.overdue'),
        badgeClass: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
      };
    case 'stock_in.pending_approval':
    case 'stock_in_pending_approval':
      return {
        icon: Clock,
        className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/20',
        badge: t('notifications.badges.stockInPendingApproval', 'รออนุมัติรับเข้า'),
        badgeClass: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
      };
    case 'stock_in.approved':
    case 'stock_in_approved':
      return {
        icon: ClipboardCheck,
        className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
        badge: t('notifications.badges.approved'),
        badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
      };
    case 'stock_in.rejected':
    case 'stock_in_rejected':
      return {
        icon: CircleAlert,
        className: 'bg-destructive/15 text-destructive border-destructive/20',
        badge: t('notifications.badges.rejected'),
        badgeClass: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
      };
    case 'stock.received':
    case 'stock_received':
      return {
        icon: PackagePlus,
        className: 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/20',
        badge: t('notifications.badges.stockReceived'),
        badgeClass: 'bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300'
      };
    case 'stock.low_stock':
    case 'low_stock_alert':
      return { 
        icon: AlertTriangle, 
        className: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/20',
        badge: t('notifications.badges.criticalStock'),
        badgeClass: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300'
      };
    case 'caim.claim_required':
      return {
        icon: AlertTriangle,
        className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/20',
        badge: t('notifications.badges.caimClaimRequired', 'รอส่งเคลม CAIM'),
        badgeClass: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
      };
    case 'caim.claim_closed':
      return {
        icon: PackageCheck,
        className: 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/20',
        badge: t('notifications.badges.caimClaimClosed', 'ผลเคลม CAIM'),
        badgeClass: 'bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300'
      };
    default:
      return { 
        icon: FileClock, 
        className: 'bg-muted text-muted-foreground border-border/20',
        badge: t('notifications.badges.alert'),
        badgeClass: 'bg-muted text-muted-foreground'
      };
  }
};

const NotificationBell = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, profile, can } = useAuth();
  const {
    notifications, unreadCount, loading, error, tableMissing, reload, markAsRead, markAllAsRead,
    approveQuickWithdrawal, deleteNotification
  } = useNotifications(user?.id);

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'unread' | 'action'
  const [approvingId, setApprovingId] = useState(null);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const [pushStatus, setPushStatus] = useState(() => getPushSupportStatus());
  const [isPushSubscribed, setIsPushSubscribed] = useState(false);
  const [pushAction, setPushAction] = useState(null); // 'enable' | 'disable' | 'test' | null

  const refreshPushState = useCallback(async () => {
    const status = getPushSupportStatus();
    setPushStatus(status);
    if (!status.supported) {
      setIsPushSubscribed(false);
      return;
    }
    const existing = await getCurrentPushSubscription();
    setIsPushSubscribed(Boolean(existing) && status.permission === 'granted');
  }, []);

  useEffect(() => {
    void refreshPushState();
  }, [refreshPushState]);

  useEffect(() => {
    if (isOpen) {
      void refreshPushState();
    }
  }, [isOpen, refreshPushState]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;

    const handleServiceWorkerMessage = (event) => {
      const payload = event?.data;
      if (!payload || payload.type !== 'STOCKFLOW_NOTIFICATION_CLICK') return;
      if (payload.notificationId) {
        void markAsRead(payload.notificationId);
      }
      if (payload.url) {
        setIsOpen(false);
        navigate(payload.url);
      }
    };

    navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleServiceWorkerMessage);
    };
  }, [markAsRead, navigate]);

  const canApproveWithdrawals = can('withdrawals.approve');
  const canApproveCheckouts = can('checkouts.approve');
  const unreadLabel = unreadCount > 99 ? '99+' : String(unreadCount);

  // Filter notifications based on active tab
  const filteredNotifications = useMemo(() => {
    if (activeTab === 'unread') {
      return notifications.filter(n => !n.read_at);
    }
    if (activeTab === 'action') {
      return notifications.filter(n => {
        const type = n.event_type || '';
        return (
          type.includes('submitted') ||
          type.includes('pending_approval') ||
          type.includes('overdue') ||
          type.includes('low_stock') ||
          type.includes('caim')
        );
      });
    }
    return notifications;
  }, [notifications, activeTab]);

  const pendingActionCount = useMemo(() => {
    return notifications.filter(n => {
      const type = n.event_type || '';
      return (
        !n.read_at &&
        (type.includes('submitted') ||
          type.includes('pending_approval') ||
          type.includes('overdue') ||
          type.includes('low_stock') ||
          type.includes('caim'))
      );
    }).length;
  }, [notifications]);

  useEffect(() => {
    if (!isOpen) return undefined;

    panelRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handlePointerDownOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDownOutside);
    };
  }, [isOpen]);

  const handleNotificationClick = async (notification) => {
    if (!notification.read_at) {
      await markAsRead(notification.id);
    }
    setIsOpen(false);

    // Deep-link to the tab that actually contains the referenced record.
    const targetUrl = resolveNotificationTarget(notification);
    if (targetUrl) navigate(targetUrl);
  };

  // Quick Action Handler: Instant Approve from Notification Popover
  const handleQuickApprove = async (e, notification) => {
    e.stopPropagation();
    const orderId = notification.reference_id;
    if (!orderId || approvingId) return;

    try {
      setApprovingId(notification.id);
      const toastId = toast.loading(t('notifications.approvingToast'));

      const result = await approveQuickWithdrawal(orderId, notification.id, profile?.full_name || 'Admin');

      if (!result.success) {
        toast.dismiss(toastId);
        const errorMsg = result.message || '';
        if (errorMsg.includes('SHORTAGE_DETECTED')) {
          toast.error(t('notifications.shortageToast'));
          setIsOpen(false);
          navigate(resolveNotificationTarget(notification) || '/withdrawals?tab=orders');
          return;
        }
        if (result.schemaMismatch) {
          toast.error(
            t('notifications.approveFailedSchema', 'Approval failed: the database schema is out of date (pending migration). Please contact an administrator.'),
            { duration: 8000 }
          );
          return;
        }
        toast.error(errorMsg || t('notifications.approveFailed'));
        return;
      }

      toast.success(result.message || t('notifications.approveSuccess'), { id: toastId });
    } catch (err) {
      console.error('Quick approve exception:', err);
      toast.error(t('notifications.approveFailed'));
    } finally {
      setApprovingId(null);
    }
  };

  const handleDelete = async (e, notificationId) => {
    e.stopPropagation();
    await deleteNotification(notificationId);
    toast.success(t('notifications.removedToast'));
  };

  const getAccessToken = async () => {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || null;
  };

  const handleEnablePush = async () => {
    if (pushAction) return;
    setPushAction('enable');
    try {
      const token = await getAccessToken();
      const result = await subscribeUserToPush(token);
      await refreshPushState();

      if (result.success) {
        toast.success(t('notifications.push.enableSuccess'));
      } else if (result.permission === 'denied') {
        toast.error(t('notifications.push.permissionDeniedToast'));
      } else if (result.reason === 'ios-install-required') {
        toast.error(t('notifications.push.iosInstallHint'));
      } else {
        toast.error(result.error || t('notifications.push.enableFailed'));
      }
    } catch (err) {
      console.error('Enable push error:', err);
      toast.error(err?.message || t('notifications.push.enableFailed'));
    } finally {
      setPushAction(null);
    }
  };

  const handleDisablePush = async () => {
    if (pushAction) return;
    setPushAction('disable');
    try {
      const token = await getAccessToken();
      await unsubscribeUserFromPush(token);
      await refreshPushState();
      toast.success(t('notifications.push.disableSuccess'));
    } catch (err) {
      console.error('Disable push error:', err);
      toast.error(err?.message || t('notifications.push.disableFailed'));
    } finally {
      setPushAction(null);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <Button
        ref={triggerRef}
        variant="ghost"
        size="icon"
        type="button"
        title={t('notifications.title')}
        aria-label={t('notifications.title')}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls="stockflow-notifications-panel"
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(controlClassName, 'relative cursor-pointer')}
      >
        <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            className="absolute -right-1 -top-1 inline-flex min-w-5 h-5 items-center justify-center rounded-full border-2 border-background bg-rose-500 px-1 text-[10px] font-bold leading-4 text-white shadow-xs"
            aria-hidden="true"
          >
            {unreadLabel}
          </span>
        )}
        {unreadCount > 0 && (
          <span className="sr-only">{t('notifications.srOnlyUnread', { count: unreadCount })}</span>
        )}
      </Button>

      {isOpen && (
        <div
          ref={panelRef}
          id="stockflow-notifications-panel"
          role="dialog"
          aria-modal="false"
          aria-label={t('notifications.title')}
          tabIndex={-1}
          className={cn(
            'fixed right-3 top-[calc(3.5rem+env(safe-area-inset-top)+0.5rem)] sm:absolute sm:right-0 sm:top-full sm:mt-2.5 z-50 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl outline-none focus-visible:ring-2 focus-visible:ring-ring animate-in fade-in-0 zoom-in-95 duration-150',
            menuContentClassName
          )}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-3 px-3 pt-2 pb-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold text-sm">
                <Bell className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-foreground leading-snug">
                  {t('notifications.title')}
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  {unreadCount > 0 
                    ? t('notifications.unreadCount', { count: unreadCount }) 
                    : t('notifications.allCaughtUp')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {isPushSubscribed && (
                <Button
                  variant="ghost"
                  size="icon"
                  type="button"
                  disabled={Boolean(pushAction)}
                  title={t('notifications.push.disableAriaLabel')}
                  aria-label={t('notifications.push.disableAriaLabel')}
                  onClick={() => void handleDisablePush()}
                  className="h-11 sm:h-8 w-8 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 hover:text-destructive cursor-pointer"
                >
                  {pushAction === 'disable' ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </Button>
              )}

              {unreadCount > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => void markAllAsRead()}
                  className="h-11 sm:h-8 rounded-lg px-2 text-xs text-primary hover:bg-primary/10 font-semibold flex items-center gap-1"
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('notifications.markAllAsRead')}</span>
                </Button>
              )}
            </div>
          </div>

          {/* Filter Tabs + Panel Content */}
          <Tabs value={activeTab} onValueChange={setActiveTab} className="my-1">
            <TabsList className="grid w-full grid-cols-3 gap-1 p-1 rounded-xl border-0 bg-black/5 dark:bg-white/5 text-xs font-semibold">
              <TabsTrigger
                value="all"
                className="min-h-0 py-1.5 px-2 text-xs font-semibold data-[state=active]:bg-background data-[state=active]:shadow-sm"
              >
                <span>{t('notifications.tabAll')}</span>
                <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded-full font-mono">
                  {notifications.length}
                </span>
              </TabsTrigger>

              <TabsTrigger
                value="unread"
                className="min-h-0 py-1.5 px-2 text-xs font-semibold data-[state=active]:bg-background data-[state=active]:shadow-sm"
              >
                <span>{t('notifications.tabUnread')}</span>
                {unreadCount > 0 && (
                  <span className="text-[10px] bg-rose-500 text-white px-1.5 py-0.5 rounded-full font-mono">
                    {unreadCount}
                  </span>
                )}
              </TabsTrigger>

              <TabsTrigger
                value="action"
                className="min-h-0 py-1.5 px-2 text-xs font-semibold data-[state=active]:bg-background data-[state=active]:shadow-sm"
              >
                <span>{t('notifications.tabAction')}</span>
                {pendingActionCount > 0 && (
                  <span className="text-[10px] bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded-full font-mono font-semibold">
                    {pendingActionCount}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>

            {/* Mobile / Web Push Setup Bar (hidden once subscribed on this device) */}
            {!isPushSubscribed && (pushStatus.isIosRequiresInstall || pushStatus.permission === 'denied' || pushStatus.supported) && (
              <div className="my-1.5 rounded-xl border border-border/60 bg-muted/40 dark:bg-white/5 px-2.5 py-2">
                {pushStatus.isIosRequiresInstall ? (
                  <div className="flex items-start gap-2">
                    <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-foreground">
                        {t('notifications.push.iosInstallTitle')}
                      </p>
                      <p className="text-[10px] leading-snug text-muted-foreground">
                        {t('notifications.push.iosInstallHint')}
                      </p>
                    </div>
                  </div>
                ) : !pushStatus.supported ? (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <BellOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="text-[11px]">{t('notifications.push.unsupported')}</span>
                  </div>
                ) : pushStatus.permission === 'denied' ? (
                  <div className="flex items-start gap-2">
                    <BellOff className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-foreground">
                        {t('notifications.push.deniedTitle')}
                      </p>
                      <p className="text-[10px] leading-snug text-muted-foreground">
                        {t('notifications.push.deniedHint')}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Smartphone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate text-[11px] text-muted-foreground">
                        {t('notifications.push.disabledOnDevice')}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={Boolean(pushAction)}
                      aria-label={t('notifications.push.enableAriaLabel')}
                      onClick={() => void handleEnablePush()}
                      className="h-11 sm:h-7 px-2.5 text-[11px] cursor-pointer"
                    >
                      {pushAction === 'enable' ? (
                        <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <BellRing className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>
                        {pushAction === 'enable'
                          ? t('notifications.push.enabling')
                          : t('notifications.push.enableButton')}
                      </span>
                    </Button>
                  </div>
                )}
              </div>
            )}

            <div role="separator" className="mx-1 my-1.5 h-px bg-border/70" />

            {/* Notifications Scrollable List */}
            <TabsContent value={activeTab} className="mt-0">
              <div className="max-h-[min(26rem,calc(100dvh-12rem))] overflow-y-auto overscroll-contain space-y-1.5 px-1 py-1 pr-1.5">
                {loading && (
                  <div className="py-10 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
                    <RefreshCw className="w-5 h-5 animate-spin text-primary" aria-hidden="true" />
                    <span>{t('notifications.loading')}</span>
                  </div>
                )}

                {!loading && error && (
                  <div className="py-8 text-center px-4 space-y-2">
                    <p className="text-xs text-destructive font-medium">{t('notifications.loadError')}</p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void reload()}
                      className="h-11 sm:h-8 text-xs"
                    >
                      <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> {t('notifications.tryAgain')}
                    </Button>
                  </div>
                )}

                {!loading && !error && tableMissing && (
                  <div className="py-8 text-center px-4 space-y-2">
                    <div className="mx-auto w-10 h-10 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                      <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <p className="text-xs font-medium text-foreground">{t('notifications.tableMissing')}</p>
                  </div>
                )}

                {!loading && !error && !tableMissing && filteredNotifications.length === 0 && (
                  <div className="py-10 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
                    <div className="w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                      <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="font-semibold text-foreground">{t('notifications.emptyTitle')}</div>
                    <p className="text-[11px] text-muted-foreground">{t('notifications.emptyDesc')}</p>
                  </div>
                )}

                {!loading && !error && filteredNotifications.map((notification) => (
                  <NotificationItem
                    key={notification.id}
                    notification={notification}
                    presentation={notificationPresentation(notification.event_type, t)}
                    relativeTime={formatRelativeTime(notification.created_at, t)}
                    canApproveWithdrawals={canApproveWithdrawals}
                    canApproveCheckouts={canApproveCheckouts}
                    isApproving={approvingId === notification.id}
                    onOpen={handleNotificationClick}
                    onDelete={handleDelete}
                    onQuickApprove={handleQuickApprove}
                    t={t}
                  />
                ))}
              </div>
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;

import { ArrowRight, Check, Clock, Package, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const NotificationItem = ({
  notification,
  presentation,
  relativeTime,
  canApproveWithdrawals,
  canApproveCheckouts,
  isApproving,
  onOpen,
  onDelete,
  onQuickApprove,
  t,
}) => {
  const Icon = presentation.icon;
  const isUnread = !notification.read_at;
  const isWithdrawalSubmitted =
    notification.event_type === 'withdrawal.submitted' ||
    notification.event_type === 'withdrawal_submitted';
  const isCheckoutSubmitted =
    notification.event_type === 'checkout.submitted' ||
    notification.event_type === 'checkout_submitted';
  const isOverdue = notification.event_type?.includes('overdue');
  const isWithdrawalApproved =
    notification.event_type?.startsWith('withdrawal') &&
    notification.event_type?.includes('approved');
  const isCheckoutApproved =
    notification.event_type?.startsWith('checkout') &&
    notification.event_type?.includes('approved');
  const isLowStock = notification.event_type?.includes('low_stock');

  const reference = [
    notification.metadata?.request_no,
    notification.metadata?.project_code || notification.metadata?.project_name,
  ]
    .filter(Boolean)
    .join(' · ');

  const hasQuickActions =
    (isWithdrawalSubmitted && canApproveWithdrawals) ||
    (isCheckoutSubmitted && canApproveCheckouts) ||
    isWithdrawalApproved ||
    isCheckoutApproved ||
    isOverdue ||
    isLowStock;

  return (
    <div
      className={cn(
        'group relative rounded-xl border p-3 transition-colors duration-200 text-left',
        isUnread
          ? 'bg-primary/5 dark:bg-primary/10 border-primary/30 shadow-xs'
          : 'bg-background/40 hover:bg-muted/50 border-border/50'
      )}
    >
      <div className="flex items-start gap-2.5">
        <div
          className={cn(
            'mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
            presentation.className
          )}
          aria-hidden="true"
        >
          <Icon className="h-4 w-4" />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-1">
            <span
              className={cn(
                'inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold',
                presentation.badgeClass
              )}
            >
              {presentation.badge}
            </span>

            <div className="flex items-center gap-1">
              <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                <Clock className="w-3 h-3" aria-hidden="true" />
                {relativeTime}
              </span>

              <button
                type="button"
                title={t('notifications.deleteNotification')}
                aria-label={t('notifications.deleteNotification')}
                onClick={(e) => onDelete(e, notification.id)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpen(notification)}
            className="block w-full text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer space-y-0.5"
          >
            <div className="font-semibold text-xs text-foreground line-clamp-1 hover:text-primary transition-colors">
              {notification.title}
            </div>

            {reference && (
              <div className="text-[11px] font-mono font-medium text-primary line-clamp-1">
                {reference}
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-muted-foreground line-clamp-2">
              {notification.message}
            </p>
          </button>

          {hasQuickActions && (
            <div className="pt-1.5 flex flex-wrap items-center gap-1.5 mt-1.5 border-t border-border/30">
              {isWithdrawalSubmitted && canApproveWithdrawals && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isApproving}
                    onClick={(e) => onQuickApprove(e, notification)}
                    className="h-11 sm:h-7 px-2.5 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-1 shadow-xs"
                  >
                    {isApproving ? (
                      <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Check className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>
                      {isApproving ? t('notifications.approving') : t('notifications.quickApprove')}
                    </span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onOpen(notification)}
                    className="h-11 sm:h-7 px-2 text-[11px] font-medium rounded-lg text-muted-foreground hover:text-foreground"
                  >
                    {t('notifications.viewRequisition')}
                  </Button>
                </>
              )}

              {isCheckoutSubmitted && canApproveCheckouts && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onOpen(notification)}
                  className="h-11 sm:h-7 px-2.5 text-[11px] font-semibold bg-sky-600 hover:bg-sky-700 text-white rounded-lg flex items-center gap-1 shadow-xs"
                >
                  <span>{t('notifications.goApprove')}</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </Button>
              )}

              {isWithdrawalApproved && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onOpen(notification)}
                  className="h-11 sm:h-7 px-2.5 text-[11px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg flex items-center gap-1 shadow-xs"
                >
                  <span>{t('notifications.viewVoucher')}</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </Button>
              )}

              {isCheckoutApproved && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onOpen(notification)}
                  className="h-11 sm:h-7 px-2.5 text-[11px] font-semibold bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg flex items-center gap-1 shadow-xs"
                >
                  <span>{t('notifications.viewCheckout')}</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </Button>
              )}

              {isOverdue && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onOpen(notification)}
                  className="h-11 sm:h-7 px-2.5 text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-lg flex items-center gap-1 shadow-xs"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>{t('notifications.processReturn')}</span>
                </Button>
              )}

              {isLowStock && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpen(notification)}
                  className="h-11 sm:h-7 px-2.5 text-[11px] font-medium flex items-center gap-1"
                >
                  <Package className="w-3 h-3 text-orange-500" aria-hidden="true" />
                  <span>{t('notifications.checkStock')}</span>
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default NotificationItem;

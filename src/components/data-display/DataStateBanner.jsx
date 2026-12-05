import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/i18n';
import { cn } from '@/lib/utils';

const DataStateBanner = ({
  state = 'empty', // 'loading' | 'error' | 'empty'
  icon: CustomIcon,
  title,
  description,
  onRetry,
  retryLabel,
  action,
  skeletonRows = 4,
  className = '',
}) => {
  const { t } = useTranslation();

  if (state === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={title || t('common.loading', 'Loading...')}
        className={cn(
          'rounded-xl border border-border bg-card p-5 space-y-3',
          className
        )}
      >
        {Array.from({ length: skeletonRows }).map((_, idx) => (
          <div key={idx} className="flex items-center gap-3">
            <Skeleton className="h-9 w-9 rounded-lg shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="h-7 w-20 rounded-md shrink-0 hidden sm:block" />
          </div>
        ))}
      </div>
    );
  }

  if (state === 'error') {
    const ErrorIcon = CustomIcon || AlertTriangle;
    return (
      <div
        role="alert"
        className={cn(
          'flex flex-col items-center justify-center rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center',
          className
        )}
      >
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <ErrorIcon className="h-6 w-6" aria-hidden="true" />
        </div>
        <h3 className="text-sm sm:text-base font-semibold leading-snug text-foreground">
          {title || t('common.error', 'Error')}
        </h3>
        {description && (
          <p className="mt-1 max-w-md text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {description}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{retryLabel || t('common.retry', 'Try Again')}</span>
            </Button>
          )}
          {action}
        </div>
      </div>
    );
  }

  const EmptyIcon = CustomIcon || Inbox;
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card/50 px-6 py-12 text-center',
        className
      )}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <EmptyIcon className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-sm sm:text-base font-semibold leading-snug text-foreground">
        {title || t('common.noData', 'No data available')}
      </h3>
      {description && (
        <p className="mt-1 max-w-md text-xs sm:text-sm text-muted-foreground leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
};

export default DataStateBanner;

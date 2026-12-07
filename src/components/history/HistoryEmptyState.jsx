import { Button } from '@/components/ui/button';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import { FileQuestion, RotateCcw } from 'lucide-react';
import { useTranslation } from '@/i18n';

export const HistoryLoadingSkeleton = () => {
  const { t } = useTranslation();
  return (
    <DataStateBanner
      state="loading"
      title={t('history.loadingHistory', 'Loading withdrawal history...')}
      skeletonRows={5}
    />
  );
};

export const HistoryErrorState = ({ error, onRetry }) => {
  const { t } = useTranslation();
  return (
    <DataStateBanner
      state="error"
      title={t('history.errorTitle', 'Failed to load withdrawal history')}
      description={error || t('notifications.failedToLoad', 'Unable to connect to database. Please check your internet connection and try again.')}
      onRetry={onRetry}
      retryLabel={t('common.retry', 'Try Again')}
    />
  );
};

const HistoryEmptyState = ({ onResetFilters }) => {
  const { t } = useTranslation();
  return (
    <DataStateBanner
      state="empty"
      icon={FileQuestion}
      title={t('history.noHistoryFound', 'No History Records Found')}
      description={t('history.noHistoryFoundDesc', 'No records match the selected project, status, requester, or date range. Try adjusting your search query or reset filters to view all records.')}
      action={
        onResetFilters ? (
          <Button
            type="button"
            onClick={onResetFilters}
            variant="outline"
            size="sm"
            className="rounded-xl text-xs font-semibold gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('history.resetFilters', 'Reset Filters')}</span>
          </Button>
        ) : null
      }
    />
  );
};

export default HistoryEmptyState;

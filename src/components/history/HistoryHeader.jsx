import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import PageHeader from '@/components/data-display/PageHeader';
import { History as HistoryIcon, RefreshCw } from 'lucide-react';
import { useTranslation } from '@/i18n';

const HistoryHeader = ({
  totalCount = 0,
  loading = false,
  onRefresh
}) => {
  const { t } = useTranslation();

  return (
    <PageHeader
      icon={HistoryIcon}
      title={t('history.title', 'Withdrawal History')}
      subtitle={t('history.subtitle', 'Processed withdrawal requests — Approved / Completed / Rejected')}
      className="bg-card border border-border p-4 sm:p-5 rounded-xl shadow-xs"
      actions={
        <>
          <Button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            variant="outline"
            size="sm"
            className="h-11 sm:h-9 px-3 rounded-xl border-border hover:bg-accent text-xs font-medium gap-1.5 transition-all cursor-pointer"
            aria-label={t('common.refresh', 'Refresh')}
            title={t('common.refresh', 'Refresh')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span className="hidden sm:inline">{t('common.refresh', 'Refresh')}</span>
          </Button>

          <Badge
            variant="outline"
            className="h-11 sm:h-9 px-3 rounded-xl bg-background border-border text-muted-foreground text-xs font-medium inline-flex items-center gap-1.5"
          >
            <span>{t('common.total', 'Total')}:</span>
            <span className="font-bold text-foreground tabular-nums">{totalCount.toLocaleString()}</span>
            <span>{totalCount === 1 ? t('history.record', 'record') : t('history.records', 'records')}</span>
          </Badge>
        </>
      }
    />
  );
};

export default HistoryHeader;

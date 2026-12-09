import { Button } from '@/components/ui/button';
import { FileQuestion, RotateCcw } from 'lucide-react';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import { useTranslation } from '@/i18n';

const ReportEmptyState = ({ onResetFilters }) => {
  const { t } = useTranslation();

  return (
    <DataStateBanner
      state="empty"
      icon={FileQuestion}
      title={t('reports.empty.title')}
      description={t('reports.empty.description')}
      action={
        onResetFilters ? (
          <Button
            type="button"
            onClick={onResetFilters}
            variant="outline"
            size="sm"
            className="rounded-xl text-xs font-semibold gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('reports.empty.resetFilters')}</span>
          </Button>
        ) : null
      }
    />
  );
};

export default ReportEmptyState;

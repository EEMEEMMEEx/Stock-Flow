import { Layers, Clock, FileEdit, CheckCircle2 } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { STOCK_IN_STATUSES } from '@/lib/stockInSubmission';

const STATUS_CARDS = [
  {
    key: 'all',
    labelKey: 'stockIn.workflow.allStatuses',
    icon: Layers,
    activeClass:
      'border-primary/60 bg-primary/5 ring-1 ring-primary/25 text-primary',
    iconBgClass: 'bg-primary/10 text-primary',
  },
  {
    key: STOCK_IN_STATUSES.PENDING_APPROVAL,
    labelKey: 'stockIn.workflow.status.pending_approval',
    icon: Clock,
    activeClass:
      'border-amber-500/60 bg-amber-500/5 ring-1 ring-amber-500/25 text-amber-700 dark:text-amber-400',
    iconBgClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  },
  {
    key: STOCK_IN_STATUSES.DRAFT,
    labelKey: 'stockIn.workflow.status.draft',
    icon: FileEdit,
    activeClass:
      'border-slate-500/60 bg-slate-500/5 ring-1 ring-slate-500/25 text-slate-700 dark:text-slate-300',
    iconBgClass: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
  },
  {
    key: STOCK_IN_STATUSES.COMPLETED,
    labelKey: 'stockIn.workflow.status.completed',
    icon: CheckCircle2,
    activeClass:
      'border-emerald-500/60 bg-emerald-500/5 ring-1 ring-emerald-500/25 text-emerald-700 dark:text-emerald-400',
    iconBgClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
];

export function StockInSummaryCards({
  statusFilter,
  totalCount = 0,
  loading = false,
  onSelectStatus,
}) {
  const { t } = useTranslation();

  return (
    <div
      className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      role="group"
      aria-label={t('stockIn.status')}
    >
      {STATUS_CARDS.map((card) => {
        const Icon = card.icon;
        const isActive = statusFilter === card.key;
        const label = t(card.labelKey);

        return (
          <button
            key={card.key}
            type="button"
            aria-pressed={isActive}
            onClick={() => onSelectStatus(card.key)}
            className={`group min-h-[44px] w-full text-left rounded-xl border p-3.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
              isActive
                ? card.activeClass
                : 'border-border bg-card hover:border-border/80 hover:bg-muted/40 text-foreground'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold truncate">{label}</span>
              <span
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${card.iconBgClass}`}
              >
                <Icon className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <span className="text-lg font-bold tabular-nums leading-none">
                {isActive ? (loading ? '—' : Number(totalCount || 0).toLocaleString()) : '—'}
              </span>
              {isActive && (
                <span className="text-[11px] text-muted-foreground font-medium truncate">
                  {t('stockIn.totalRecords')}
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

export default StockInSummaryCards;

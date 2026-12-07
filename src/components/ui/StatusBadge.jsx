import { Clock, CheckCircle2, CheckCheck, XCircle, AlertTriangle, Ban } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useTranslation } from '@/i18n';

export const StatusBadge = ({
  status,
  has_shortage = false,
  is_shortage_override = false,
  size = 'md',
  showLabel = false,
  className = '',
  title = null,
}) => {
  const { t } = useTranslation();
  const normalized = (status || '').toLowerCase().trim();
  const isShortage = has_shortage || is_shortage_override;

  let config = null;

  switch (normalized) {
    case 'pending':
      config = {
        icon: Clock,
        label: t('common.pending', 'Pending'),
        colorClass: 'text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/30',
        pulse: false,
      };
      break;

    case 'approved':
      if (isShortage) {
        config = {
          icon: AlertTriangle,
          label: t('withdrawals.approvedShortage', 'Approved (Shortage)'),
          colorClass: 'text-amber-700 dark:text-amber-300 bg-amber-500/15 border-amber-500/40',
          pulse: false,
        };
      } else {
        config = {
          icon: CheckCircle2,
          label: t('common.approved', 'Approved'),
          colorClass: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
          pulse: false,
        };
      }
      break;

    case 'completed':
      if (isShortage) {
        config = {
          icon: AlertTriangle,
          label: t('withdrawals.completedShortage', 'Completed (Shortage)'),
          colorClass: 'text-amber-700 dark:text-amber-300 bg-amber-500/15 border-amber-500/40',
          pulse: false,
        };
      } else {
        config = {
          icon: CheckCheck,
          label: t('common.completed', 'Completed'),
          colorClass: 'text-blue-700 dark:text-blue-300 bg-blue-500/10 border-blue-500/30',
          pulse: false,
        };
      }
      break;

    case 'rejected':
      config = {
        icon: XCircle,
        label: t('common.rejected', 'Rejected'),
        colorClass: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30',
        pulse: false,
      };
      break;

    case 'cancelled':
      config = {
        icon: Ban,
        label: t('common.cancelled', 'Cancelled'),
        colorClass: 'text-slate-600 dark:text-slate-300 bg-slate-500/10 border-slate-500/30',
        pulse: false,
      };
      break;

    default:
      if (!status) return null;
      config = {
        icon: Clock,
        label: status,
        colorClass: 'text-muted-foreground bg-muted border-border',
        pulse: false,
      };
  }

  const Icon = config.icon;
  const tooltipLabel = title || config.label;

  const sizeClasses = {
    sm: showLabel ? 'h-6 px-2 gap-1 text-[11px]' : 'w-6 h-6',
    md: showLabel ? 'h-7 px-2.5 gap-1.5 text-xs' : 'w-7 h-7',
    lg: showLabel ? 'h-8 px-3 gap-1.5 text-xs' : 'w-8 h-8',
  };

  const iconSizes = {
    sm: 'w-3.5 h-3.5',
    md: 'w-4 h-4',
    lg: 'w-4.5 h-4.5',
  };

  const badgeSize = sizeClasses[size] || sizeClasses.md;
  const iconSize = iconSizes[size] || iconSizes.md;

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={showLabel ? undefined : 0}
            className={`inline-flex items-center justify-center rounded-full border font-medium ${badgeSize} ${config.colorClass} ${
              config.pulse ? 'motion-safe:animate-pulse' : ''
            } shrink-0 select-none shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${className}`}
            aria-label={showLabel ? undefined : tooltipLabel}
          >
            <Icon className={`${iconSize} shrink-0`} aria-hidden="true" />
            {showLabel && <span className="truncate">{config.label}</span>}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          {tooltipLabel}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

export default StatusBadge;

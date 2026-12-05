import { cn } from '@/lib/utils';

const TONE_CLASSES = {
  primary: 'bg-primary/10 text-primary',
  success: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  warning: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  danger: 'bg-rose-500/10 text-rose-700 dark:text-rose-400',
  info: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  neutral: 'bg-muted text-muted-foreground',
};

const KpiSummaryGrid = ({ items = [], columnsClassName, className = '' }) => {
  if (!items.length) return null;

  const gridCols =
    columnsClassName ||
    (items.length <= 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : items.length === 3
        ? 'grid-cols-1 sm:grid-cols-3'
        : 'grid-cols-2 lg:grid-cols-4');

  return (
    <div className={cn('grid gap-3 sm:gap-4', gridCols, className)}>
      {items.map((item) => {
        const Icon = item.icon;
        const tone = TONE_CLASSES[item.tone || 'primary'] || TONE_CLASSES.primary;
        const isInteractive = typeof item.onClick === 'function';
        const Wrapper = isInteractive ? 'button' : 'div';

        return (
          <Wrapper
            key={item.id || item.label}
            type={isInteractive ? 'button' : undefined}
            onClick={item.onClick}
            aria-pressed={isInteractive ? Boolean(item.active) : undefined}
            className={cn(
              'flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-4 text-left shadow-xs transition-colors',
              isInteractive &&
                'cursor-pointer hover:border-primary/40 hover:bg-accent/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              item.active && 'border-primary bg-primary/5 ring-1 ring-primary/30'
            )}
          >
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-medium text-muted-foreground truncate">
                {item.label}
              </p>
              <p className="text-xl sm:text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {item.value}
              </p>
              {item.hint && (
                <p className="text-xs text-muted-foreground truncate">{item.hint}</p>
              )}
            </div>
            {Icon && (
              <div
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                  tone
                )}
                aria-hidden="true"
              >
                <Icon className="h-4.5 w-4.5" />
              </div>
            )}
          </Wrapper>
        );
      })}
    </div>
  );
};

export default KpiSummaryGrid;

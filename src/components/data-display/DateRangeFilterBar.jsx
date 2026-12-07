import { useId } from 'react';
import { Calendar, RotateCcw, Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/i18n';
import { cn } from '@/lib/utils';

export const DateRangeFilterBar = ({
  searchQuery = '',
  onSearchChange,
  searchPlaceholder,
  searchLabel,
  searchId,
  dateFrom = '',
  onDateFromChange,
  dateFromLabel,
  dateFromId,
  dateTo = '',
  onDateToChange,
  dateToLabel,
  dateToId,
  onReset,
  hasActiveFilters,
  resetLabel,
  showSearch = true,
  showDateRange = true,
  children,
  className = '',
}) => {
  const { t } = useTranslation();
  const generatedId = useId();
  const resolvedSearchId = searchId || `${generatedId}-search`;
  const resolvedDateFromId = dateFromId || `${generatedId}-date-from`;
  const resolvedDateToId = dateToId || `${generatedId}-date-to`;

  const effectiveSearchLabel = searchLabel || t('common.search', 'Search');
  const effectiveSearchPlaceholder = searchPlaceholder || `${t('common.search', 'Search')}...`;
  const effectiveDateFromLabel = dateFromLabel || t('reports.filters.startDate', 'Start Date');
  const effectiveDateToLabel = dateToLabel || t('reports.filters.endDate', 'End Date');
  const effectiveResetLabel = resetLabel || t('common.reset', 'Reset');

  const computedHasFilters =
    typeof hasActiveFilters === 'boolean'
      ? hasActiveFilters
      : Boolean((searchQuery && searchQuery.trim()) || dateFrom || dateTo);

  const canRenderSearch = showSearch && typeof onSearchChange === 'function';
  const canRenderDateRange =
    showDateRange && (typeof onDateFromChange === 'function' || typeof onDateToChange === 'function');

  return (
    <div className={cn('space-y-3', className)}>
      {(canRenderSearch || canRenderDateRange) && (
        <div className="flex flex-col lg:flex-row gap-3 lg:items-end">
          {canRenderSearch && (
            <div className="flex-1 min-w-0">
              <label htmlFor={resolvedSearchId} className="sr-only">
                {effectiveSearchLabel}
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id={resolvedSearchId}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={effectiveSearchPlaceholder}
                  aria-label={effectiveSearchLabel}
                  className="pl-9 pr-10 h-11 sm:h-9"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label={t('common.clearSearch', 'Clear search')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}

          {canRenderDateRange && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 shrink-0">
              {typeof onDateFromChange === 'function' && (
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={resolvedDateFromId}
                    className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1"
                  >
                    <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{effectiveDateFromLabel}</span>
                  </label>
                  <Input
                    id={resolvedDateFromId}
                    type="date"
                    value={dateFrom}
                    onChange={(e) => onDateFromChange(e.target.value)}
                    aria-label={effectiveDateFromLabel}
                    className="h-11 sm:h-9 w-full sm:w-40"
                  />
                </div>
              )}

              {typeof onDateToChange === 'function' && (
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={resolvedDateToId}
                    className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1"
                  >
                    <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{effectiveDateToLabel}</span>
                  </label>
                  <Input
                    id={resolvedDateToId}
                    type="date"
                    value={dateTo}
                    onChange={(e) => onDateToChange(e.target.value)}
                    aria-label={effectiveDateToLabel}
                    className="h-11 sm:h-9 w-full sm:w-40"
                  />
                </div>
              )}
            </div>
          )}

          {typeof onReset === 'function' && computedHasFilters && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onReset}
              className="shrink-0 gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{effectiveResetLabel}</span>
            </Button>
          )}
        </div>
      )}

      {children}
    </div>
  );
};

export default DateRangeFilterBar;

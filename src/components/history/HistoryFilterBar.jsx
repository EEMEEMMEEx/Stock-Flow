import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import DateRangeFilterBar from '@/components/data-display/DateRangeFilterBar';
import { Filter, Calendar, ChevronDown, ChevronUp } from 'lucide-react';
import { format, subDays, startOfMonth } from 'date-fns';
import { useTranslation } from '@/i18n';

const HistoryFilterBar = ({
  filters,
  onFilterChange,
  onResetFilters,
  projectsList = [],
  requestersList = [],
  canFilterRequester = true
}) => {
  const { t } = useTranslation();
  const [isExpanded, setIsExpanded] = useState(true);

  const emitChange = (name, value) => {
    onFilterChange({ target: { name, value } });
  };

  const handleApplyPreset = (presetKey) => {
    const today = new Date();
    const todayStr = format(today, 'yyyy-MM-dd');
    let startStr = '';

    if (presetKey === 'today') {
      startStr = todayStr;
    } else if (presetKey === '7days') {
      startStr = format(subDays(today, 7), 'yyyy-MM-dd');
    } else if (presetKey === '30days') {
      startStr = format(subDays(today, 30), 'yyyy-MM-dd');
    } else if (presetKey === 'month') {
      startStr = format(startOfMonth(today), 'yyyy-MM-dd');
    }

    emitChange('start_date', startStr);
    emitChange('end_date', todayStr);
  };

  const hasActiveFilters = Boolean(
    filters.project_id || filters.status || filters.requester_id || filters.start_date || filters.end_date || filters.search
  );

  return (
    <Card className="border border-border/60 shadow-xs">
      <CardContent className="p-4 sm:p-5">
        {/* Filter Bar Header */}
        <div className="flex items-center justify-between gap-2 mb-3 pb-3 border-b border-border/50">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
              <Filter className="w-4 h-4" aria-hidden="true" />
            </div>
            <span>{t('history.historyFilters', 'History Filters')}</span>
            {hasActiveFilters && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary text-primary-foreground">
                {t('common.active', 'Active')}
              </span>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setIsExpanded(!isExpanded)}
            aria-expanded={isExpanded}
            aria-controls="history-filters-panel"
            aria-label={isExpanded ? t('reports.filters.hideFilters', 'Hide filters') : t('reports.filters.showFilters', 'Show filters')}
            className="h-11 w-11 sm:h-8 sm:w-8 p-0 text-muted-foreground cursor-pointer"
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
          </Button>
        </div>

        {/* Filter Form Controls */}
        {isExpanded && (
          <div id="history-filters-panel">
            <DateRangeFilterBar
              searchQuery={filters.search}
              onSearchChange={(val) => emitChange('search', val)}
              searchId="history-filter-search"
              searchLabel={t('history.searchLabel', 'Search (Order # / Project / Item / Requester)')}
              searchPlaceholder={t('history.searchPlaceholder', 'Search order #, project, item name...')}
              dateFrom={filters.start_date}
              onDateFromChange={(val) => emitChange('start_date', val)}
              dateFromId="history-filter-start-date"
              dateFromLabel={t('history.startDate', 'Start Date')}
              dateTo={filters.end_date}
              onDateToChange={(val) => emitChange('end_date', val)}
              dateToId="history-filter-end-date"
              dateToLabel={t('history.endDate', 'End Date')}
              onReset={onResetFilters}
              hasActiveFilters={hasActiveFilters}
              resetLabel={t('history.clearFilters', 'Clear Filters')}
            >
              {/* Additional Select Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 items-end">
                {/* Project Filter */}
                <div className="space-y-1.5">
                  <Label htmlFor="history-filter-project" className="text-xs font-semibold text-foreground">
                    {t('history.project', 'Project')}
                  </Label>
                  <select
                    id="history-filter-project"
                    name="project_id"
                    value={filters.project_id}
                    onChange={onFilterChange}
                    className="flex h-11 sm:h-9 w-full rounded-xl border border-input bg-background px-3 py-1 text-base sm:text-xs shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <option value="">{t('history.allProjects', 'All Projects')}</option>
                    {projectsList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.project_code ? `[${p.project_code}] ` : ''}{p.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Status Filter */}
                <div className="space-y-1.5">
                  <Label htmlFor="history-filter-status" className="text-xs font-semibold text-foreground">
                    {t('common.status', 'Status')}
                  </Label>
                  <select
                    id="history-filter-status"
                    name="status"
                    value={filters.status}
                    onChange={onFilterChange}
                    className="flex h-11 sm:h-9 w-full rounded-xl border border-input bg-background px-3 py-1 text-base sm:text-xs shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <option value="">{t('history.allStatuses', 'All Statuses')}</option>
                    <option value="approved">{t('common.approved', 'Approved')}</option>
                    <option value="completed">{t('common.completed', 'Completed')}</option>
                    <option value="rejected">{t('common.rejected', 'Rejected')}</option>
                    <option value="shortage">{t('history.shortages', 'Shortages')}</option>
                  </select>
                </div>

                {/* Requester Filter */}
                {canFilterRequester && (
                  <div className="space-y-1.5">
                    <Label htmlFor="history-filter-requester" className="text-xs font-semibold text-foreground">
                      {t('history.requester', 'Requester')}
                    </Label>
                    <select
                      id="history-filter-requester"
                      name="requester_id"
                      value={filters.requester_id}
                      onChange={onFilterChange}
                      className="flex h-11 sm:h-9 w-full rounded-xl border border-input bg-background px-3 py-1 text-base sm:text-xs shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                    >
                      <option value="">{t('history.allRequesters', 'All Requesters')}</option>
                      {requestersList.map((req) => (
                        <option key={req.id} value={req.id}>
                          {req.full_name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Quick Date Presets */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/40 text-xs">
                <span className="text-muted-foreground font-medium flex items-center gap-1 mr-1">
                  <Calendar className="w-3.5 h-3.5 text-primary" aria-hidden="true" /> {t('history.quickRanges', 'Quick ranges:')}
                </span>
                {[
                  { key: 'today', label: t('history.today', 'Today') },
                  { key: '7days', label: t('history.last7Days', 'Last 7 days') },
                  { key: '30days', label: t('history.last30Days', 'Last 30 days') },
                  { key: 'month', label: t('history.thisMonth', 'This month') },
                ].map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => handleApplyPreset(preset.key)}
                    className="px-3 sm:px-2.5 py-2 sm:py-1 min-h-[44px] sm:min-h-0 rounded-lg bg-accent/60 hover:bg-accent text-foreground text-xs sm:text-[11px] font-medium transition-colors border border-border/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </DateRangeFilterBar>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default HistoryFilterBar;

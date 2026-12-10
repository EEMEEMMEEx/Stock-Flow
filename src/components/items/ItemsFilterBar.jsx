import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Search, Tag, List, LayoutGrid, ChevronDown, ChevronRight } from 'lucide-react';
import { ProjectLocationSelector } from '@/components/common/ProjectLocationSelector';

export function ItemsFilterBar({
  searchQuery,
  setSearchQuery,
  categoryFilter,
  setCategoryFilter,
  projectFilter,
  setProjectFilter,
  categories,
  projectsList,
  viewMode,
  setViewMode,
  totalRootGroups,
  totalFilteredRecords,
  expandAllGroups,
  collapseAllGroups,
  t,
}) {
  return (
    <Card className="p-4 rounded-xl bg-card border border-border shadow-xs space-y-3">
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            type="search"
            aria-label={t('items.filters.searchPlaceholder')}
            placeholder={t('items.filters.searchPlaceholder')}
            className="pl-9 pr-4 h-9 rounded-lg text-base sm:text-xs bg-background border-input shadow-xs"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 min-w-[150px] flex-1 sm:flex-initial">
            <Tag className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <select
              className="h-11 sm:h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-base sm:text-xs font-medium focus:ring-2 focus:ring-primary transition-colors cursor-pointer shadow-xs"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">{t('items.filters.allCategoriesCount', { count: categories.length })}</option>
              {categories.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div className="min-w-[260px] flex-1 sm:flex-initial">
            <ProjectLocationSelector
              projects={projectsList}
              value={projectFilter}
              onChange={(val) => setProjectFilter(val)}
              allowAll={true}
              allLabel={t('items.filters.allProjectsLocations')}
              mode="unified"
              size="sm"
              showSummaryCard={false}
            />
          </div>

          <div className="hidden md:flex items-center bg-muted/50 p-0.5 rounded-lg border border-border shrink-0">
            <Button
              type="button"
              variant={viewMode === 'table' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setViewMode('table')}
              className={`h-11 sm:h-8 px-3 sm:px-2.5 rounded-md text-xs gap-1 font-medium cursor-pointer ${viewMode === 'table' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <List className="w-3.5 h-3.5" /> {t('items.filters.table')}
            </Button>
            <Button
              type="button"
              variant={viewMode === 'grid' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setViewMode('grid')}
              className={`h-11 sm:h-8 px-3 sm:px-2.5 rounded-md text-xs gap-1 font-medium cursor-pointer ${viewMode === 'grid' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> {t('items.filters.grid')}
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground pt-2 border-t border-border/40">
        <div className="flex items-center gap-3">
          <span>
            {t('items.filters.filteredSummary', { groups: totalRootGroups, total: totalFilteredRecords })}
          </span>

          {viewMode === 'table' && (
            <div className="hidden md:flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg border border-border/60">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={expandAllGroups}
                className="h-11 sm:h-6 px-2 text-[11px] font-medium text-foreground hover:bg-background rounded shadow-xs cursor-pointer"
                title={t('items.filters.expandAll')}
              >
                <ChevronDown className="w-3 h-3 mr-1 text-indigo-600 dark:text-indigo-400" />
                <span>{t('items.filters.expandAll')}</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={collapseAllGroups}
                className="h-11 sm:h-6 px-2 text-[11px] font-medium text-foreground hover:bg-background rounded shadow-xs cursor-pointer"
                title={t('items.filters.collapseAll')}
              >
                <ChevronRight className="w-3 h-3 mr-1 text-indigo-600 dark:text-indigo-400" />
                <span>{t('items.filters.collapseAll')}</span>
              </Button>
            </div>
          )}
        </div>

        {(searchQuery || categoryFilter !== 'all' || projectFilter !== 'all') && (
          <button
            onClick={() => { setSearchQuery(''); setCategoryFilter('all'); setProjectFilter('all'); }}
            className="text-xs text-primary hover:underline font-semibold cursor-pointer"
          >
            {t('items.filters.clearAll')}
          </button>
        )}
      </div>
    </Card>
  );
}

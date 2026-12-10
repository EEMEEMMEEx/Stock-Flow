import { Card } from '@/components/ui/card';
import { Box, CheckCircle2, Building2, Tag } from 'lucide-react';

export function ItemsKpiBar({
  uniqueMasterItemsCount,
  parentKitsCount,
  childKitsCount,
  totalStockQuantity,
  activeLocationsWithStockCount,
  totalCategoriesCount,
  t,
}) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
      <Card className="p-4 rounded-xl bg-card border border-border shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground">{t('items.kpis.totalMasterItems')}</span>
          <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
            <Box className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-xl font-bold font-mono tabular-nums tracking-tight">{uniqueMasterItemsCount}</span>
          <span className="text-xs text-muted-foreground font-medium">{t('items.kpis.itemsUnit')}</span>
        </div>
        <div className="mt-1 text-[11px] text-muted-foreground font-mono">
          {parentKitsCount} {t('items.kpis.parents')} • {childKitsCount} {t('items.kpis.children')}
        </div>
      </Card>

      <Card className="p-4 rounded-xl bg-card border border-border shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground">{t('items.kpis.totalStockBalance')}</span>
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-xl font-bold font-mono tabular-nums tracking-tight text-emerald-600 dark:text-emerald-400">
            {totalStockQuantity.toLocaleString()}
          </span>
          <span className="text-xs text-muted-foreground font-medium">{t('items.kpis.units')}</span>
        </div>
      </Card>

      <Card className="p-4 rounded-xl bg-card border border-border shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground">{t('items.kpis.activeLocations')}</span>
          <div className="p-2 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <Building2 className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-xl font-bold font-mono tabular-nums tracking-tight">{activeLocationsWithStockCount}</span>
          <span className="text-xs text-muted-foreground font-medium">{t('items.kpis.locationsUnit')}</span>
        </div>
      </Card>

      <Card className="p-4 rounded-xl bg-card border border-border shadow-xs">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground">{t('items.kpis.categories')}</span>
          <div className="p-2 rounded-lg bg-slate-500/10 text-slate-700 dark:text-slate-400">
            <Tag className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-xl font-bold font-mono tabular-nums tracking-tight">{totalCategoriesCount}</span>
          <span className="text-xs text-muted-foreground font-medium">{t('items.kpis.categoriesUnit')}</span>
        </div>
      </Card>
    </div>
  );
}

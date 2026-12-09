import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Search, X, RotateCcw } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { getStockInWarehouseName, STOCK_IN_STATUSES } from '@/lib/stockInSubmission';

export function StockInFilterToolbar({
  searchInput,
  onSearchInputChange,
  onClearSearch,
  warehouseFilter,
  onWarehouseFilterChange,
  statusFilter,
  onStatusFilterChange,
  projects = [],
  onResetFilters,
  hasActiveFilters = false,
  totalCount = 0,
}) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 flex-wrap">
        <div className="relative flex-1 min-w-[220px] max-w-lg">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <Input
            type="text"
            aria-label={t('stockIn.searchPlaceholder', 'ค้นหา SKU, ชื่อพัสดุ, ผู้รับ, เลขที่ใบรับเข้า...')}
            placeholder={t('stockIn.searchPlaceholder', 'ค้นหา SKU, ชื่อพัสดุ, ผู้รับ, เลขที่ใบรับเข้า...')}
            value={searchInput}
            onChange={(e) => onSearchInputChange(e.target.value)}
            className="pl-8 pr-8 h-9 text-base sm:text-xs rounded-lg bg-background border-border shadow-2xs focus-visible:ring-1"
          />
          {searchInput && (
            <button
              type="button"
              onClick={onClearSearch}
              aria-label={t('stockIn.clearSearch', 'ล้างคำค้นหา')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer transition-colors"
              title={t('stockIn.clearSearch', 'ล้างคำค้นหา')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="w-full sm:w-52 shrink-0">
          <select
            id="warehouse-filter-select"
            aria-label={t('stockIn.destinationWarehouse', 'คลังสินค้าปลายทาง')}
            value={warehouseFilter}
            onChange={(e) => onWarehouseFilterChange(e.target.value)}
            className="w-full h-9 px-3 text-base sm:text-xs rounded-lg bg-background border border-border text-foreground shadow-2xs focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
          >
            <option value="all">{t('stockIn.allWarehouses', 'คลังทั้งหมด')}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_code ? `[${p.project_code}] ` : ''}
                {getStockInWarehouseName(p) || '-'}
              </option>
            ))}
          </select>
        </div>

        <div className="w-full sm:w-44 shrink-0">
          <select
            id="status-filter-select"
            aria-label={t('stockIn.status')}
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            className="w-full h-9 px-3 text-base sm:text-xs rounded-lg bg-background border border-border text-foreground shadow-2xs focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
          >
            <option value="all">{t('stockIn.workflow.allStatuses')}</option>
            <option value={STOCK_IN_STATUSES.PENDING_APPROVAL}>
              {t('stockIn.workflow.status.pending_approval')}
            </option>
            <option value={STOCK_IN_STATUSES.DRAFT}>{t('stockIn.workflow.status.draft')}</option>
            <option value={STOCK_IN_STATUSES.COMPLETED}>
              {t('stockIn.workflow.status.completed')}
            </option>
            <option value={STOCK_IN_STATUSES.REJECTED}>
              {t('stockIn.workflow.status.rejected')}
            </option>
          </select>
        </div>

        {(searchInput || warehouseFilter !== 'all' || statusFilter !== 'all') && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onResetFilters}
            className="h-11 sm:h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground rounded-lg gap-1.5 cursor-pointer shrink-0"
            title={t('common.reset', 'รีเซ็ต')}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t('common.reset', 'รีเซ็ต')}</span>
          </Button>
        )}
      </div>

      {hasActiveFilters && (
        <div className="text-xs text-muted-foreground shrink-0 flex items-center gap-1.5 font-medium">
          <span className="inline-block w-2 h-2 rounded-full bg-emerald-500"></span>
          <span>
            {t('stockIn.showingResults', {
              count: totalCount,
              defaultValue: `พบ ${totalCount} รายการ`,
            })}
          </span>
        </div>
      )}
    </div>
  );
}

export default StockInFilterToolbar;

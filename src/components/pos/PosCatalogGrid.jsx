import { useEffect, useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import DataPagination from '@/components/data-display/DataPagination';
import { Package, Plus, Search, Tag, X } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { cn } from '@/lib/utils';

const LOW_STOCK_THRESHOLD = 5;

const PosCatalogGrid = ({
  items = [],
  categories = [],
  cartQuantityById = {},
  onAddItem,
  disabled = false,
  searchQuery: controlledSearch,
  onSearchChange,
  searchPlaceholder,
  selectedCategory: controlledCategory,
  onCategoryChange,
  stockFilter: controlledStockFilter,
  onStockFilterChange,
  defaultPageSize = 12,
  pageSizeOptions = [12, 24, 48],
  emptyState = null,
  className = '',
}) => {
  const { t } = useTranslation();

  const [localSearch, setLocalSearch] = useState('');
  const [localCategory, setLocalCategory] = useState('all');
  const [localStockFilter, setLocalStockFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const searchQuery = controlledSearch !== undefined ? controlledSearch : localSearch;
  const setSearchQuery = onSearchChange || setLocalSearch;
  const selectedCategory = controlledCategory !== undefined ? controlledCategory : localCategory;
  const setSelectedCategory = onCategoryChange || setLocalCategory;
  const stockFilter = controlledStockFilter !== undefined ? controlledStockFilter : localStockFilter;
  const setStockFilter = onStockFilterChange || setLocalStockFilter;

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const stock = Number(item.availableStock ?? item.stock ?? 0);

      if (selectedCategory !== 'all' && String(item.category_id || '') !== String(selectedCategory)) {
        return false;
      }

      if (stockFilter === 'in_stock' && stock <= 0) return false;
      if (stockFilter === 'low_stock' && (stock <= 0 || stock > LOW_STOCK_THRESHOLD)) return false;

      if (!q) return true;
      return (
        (item.name && item.name.toLowerCase().includes(q)) ||
        (item.sku && item.sku.toLowerCase().includes(q)) ||
        (item.model && item.model.toLowerCase().includes(q))
      );
    });
  }, [items, searchQuery, selectedCategory, stockFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedCategory, stockFilter, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const hasFilters = Boolean(searchQuery.trim() || selectedCategory !== 'all' || stockFilter !== 'all');

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('all');
    setStockFilter('all');
    setCurrentPage(1);
  };

  return (
    <div className={cn('space-y-3', className)}>
      {/* Search, Category & Stock Filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search
            className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label={searchPlaceholder || t('common.search')}
            placeholder={searchPlaceholder || t('common.search')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            disabled={disabled}
            className="pl-8 pr-8 h-10 sm:h-9 text-base sm:text-xs rounded-lg"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t('common.clearSearch', 'Clear')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-muted-foreground hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {categories.length > 0 && (
          <div className="relative sm:w-44 shrink-0">
            <Tag
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
              aria-hidden="true"
            />
            <select
              aria-label={t('items.allCategories', 'All Categories')}
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              disabled={disabled}
              className="flex h-10 sm:h-9 w-full rounded-lg border border-input bg-background pl-8 pr-2.5 text-base sm:text-xs text-foreground shadow-2xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <option value="all">{t('items.allCategories', 'All Categories')}</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Stock Filter Pills & Match Counter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: t('common.all', 'All') },
            { id: 'in_stock', label: t('common.inStock', 'In Stock') },
            { id: 'low_stock', label: t('withdrawals.lowStockTab', 'Low Stock (≤ 5)') },
          ].map((opt) => {
            const active = stockFilter === opt.id;
            return (
              <Button
                key={opt.id}
                type="button"
                size="sm"
                variant={active ? 'default' : 'outline'}
                disabled={disabled}
                aria-pressed={active}
                onClick={() => setStockFilter(opt.id)}
                className="min-h-[44px] sm:min-h-7 sm:h-7 px-2.5 text-[11px] rounded-lg cursor-pointer"
              >
                {opt.label}
              </Button>
            );
          })}
          {hasFilters && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={handleResetFilters}
              className="min-h-[44px] sm:min-h-7 sm:h-7 px-2 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {t('common.reset', 'Reset')}
            </Button>
          )}
        </div>

        <span className="text-[11px] text-muted-foreground tabular-nums">
          {filteredItems.length} {filteredItems.length === 1 ? t('common.item') : t('common.items')}
        </span>
      </div>

      {/* Catalog Grid or Empty State */}
      {paginatedItems.length === 0 ? (
        emptyState || (
          <div className="py-12 text-center text-muted-foreground text-xs space-y-1 bg-muted/20 rounded-xl border border-dashed border-border/60">
            <Package className="w-8 h-8 mx-auto mb-2 opacity-40 stroke-1" aria-hidden="true" />
            <p className="font-semibold text-foreground">{t('checkouts.noItemsInWarehouse')}</p>
            <p className="text-[11px]">{t('checkouts.noItemsInWarehouseDesc')}</p>
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {paginatedItems.map((item) => {
            const stock = Number(item.availableStock ?? item.stock ?? 0);
            const cartQty = Number(cartQuantityById[item.id] || 0);
            const isAdded = cartQty > 0;
            const isLowStock = stock > 0 && stock <= LOW_STOCK_THRESHOLD;

            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled || stock <= 0}
                onClick={() => onAddItem?.(item)}
                className={cn(
                  'w-full text-left p-3 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between select-none min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed',
                  isAdded
                    ? 'bg-primary/10 border-primary/40 ring-1 ring-primary/30'
                    : 'bg-card hover:bg-accent/40 border-border/70 hover:border-primary/30'
                )}
              >
                <div className="space-y-1 min-w-0 w-full">
                  <p className="font-bold text-xs text-foreground line-clamp-2 leading-snug">
                    {item.name}
                  </p>
                  <div className="flex items-center gap-2 text-[10px] text-muted-foreground font-mono truncate">
                    {item.sku && <span>SKU: {item.sku}</span>}
                    {item.model && <span className="truncate">• {item.model}</span>}
                  </div>
                </div>

                <div className="mt-2 pt-2 border-t border-border/40 flex items-center justify-between gap-2 w-full">
                  <span
                    className={cn(
                      'text-[11px] font-semibold tabular-nums',
                      isLowStock
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-emerald-700 dark:text-emerald-400'
                    )}
                  >
                    {t('items.currentStock')}: {stock} {item.unit || t('common.piece')}
                  </span>
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 shrink-0',
                      isAdded
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    {isAdded ? `${t('withdrawals.itemCardAdded')} (${cartQty})` : t('common.add')}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {filteredItems.length > 0 && (
        <DataPagination
          currentPage={safePage}
          totalPages={totalPages}
          totalItems={filteredItems.length}
          pageSize={pageSize}
          pageSizeOptions={pageSizeOptions}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      )}
    </div>
  );
};

export default PosCatalogGrid;

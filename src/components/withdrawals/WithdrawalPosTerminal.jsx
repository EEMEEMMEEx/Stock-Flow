import { useState, useMemo, useEffect, useRef } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { 
  Search, ShoppingCart, Plus, Minus, Package, 
  ChevronLeft, ChevronRight, RotateCcw, Tag,
  LayoutGrid, List, X, Filter, ArrowRight
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from '@/i18n';
import WithdrawalItemCard from './WithdrawalItemCard';
import StockLocationBreakdownModal from './StockLocationBreakdownModal';
import WithdrawalCartPanel from './WithdrawalCartPanel';
import { ProjectLocationSelector } from '@/components/common/ProjectLocationSelector';

const WithdrawalPosTerminal = ({
  items = [],
  rawItems: _rawItems = [],
  rawBalances = [],
  categories = [],
  projects = [],
  selectedProjectId,
  onSelectProject,
  cart = [],
  lineSourceEnabled = false,
  onAddToCart,
  onChangeSourceWarehouse,
  onUpdateQuantity,
  onDirectQuantityChange,
  onQuantityBlur,
  onRemoveFromCart,
  onClearCart,
  onUpdateItemDetails,
  onSubmitOrder,
  isLoading = false,
  isSubmitting = false
}) => {
  const { t } = useTranslation();
  // Search & Filters
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [stockStatusFilter, setStockStatusFilter] = useState('all'); // 'all' | 'in_stock' | 'low_stock' | 'cross_warehouse' | 'out_of_stock'
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'table'

  // Mobile cart sheet state & lifted cart metadata (persists across mobile cart close/reopen)
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');

  const handleSubmitCartOrder = async (orderParams) => {
    const submitted = await onSubmitOrder?.(orderParams);
    if (submitted) {
      setPurpose('');
      setDeliveryAddress('');
      setIsMobileCartOpen(false);
    }
    return submitted;
  };

  // Cross-warehouse modal state
  const [breakdownModalItem, setBreakdownModalItem] = useState(null);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(24);
  const [pageInput, setPageInput] = useState('1');

  const searchInputRef = useRef(null);

  // Global keyboard shortcut: Press '/' to focus search
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === '/' && document.activeElement !== searchInputRef.current) {
        if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Filter items
  const filteredItems = useMemo(() => {
    return items.filter(item => {
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        (item.name && item.name.toLowerCase().includes(q)) ||
        (item.sku && item.sku.toLowerCase().includes(q)) ||
        (item.model && item.model.toLowerCase().includes(q));

      const matchCategory = selectedCategory === 'all' || item.category_id === selectedCategory;

      const availableStock = item.balance !== undefined ? item.balance : Infinity;
      const totalSys = item.totalSystemBalance !== undefined ? item.totalSystemBalance : availableStock;
      const isOutOfStock = availableStock <= 0;
      const hasStockInOtherWarehouse = isOutOfStock && totalSys > 0;
      const isLowStock = availableStock > 0 && availableStock <= 5;

      let matchStock = true;
      if (stockStatusFilter === 'in_stock') {
        matchStock = availableStock > 0;
      } else if (stockStatusFilter === 'low_stock') {
        matchStock = isLowStock;
      } else if (stockStatusFilter === 'cross_warehouse') {
        matchStock = hasStockInOtherWarehouse;
      } else if (stockStatusFilter === 'out_of_stock') {
        matchStock = isOutOfStock && totalSys <= 0;
      }

      return matchSearch && matchCategory && matchStock;
    });
  }, [items, search, selectedCategory, stockStatusFilter]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
    setPageInput('1');
  }, [search, selectedCategory, stockStatusFilter, rowsPerPage]);

  // Pagination Calculations
  const totalRecords = filteredItems.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / rowsPerPage));
  const startIndex = (currentPage - 1) * rowsPerPage;
  const endIndex = Math.min(startIndex + rowsPerPage, totalRecords);
  const paginatedItems = useMemo(() => {
    return filteredItems.slice(startIndex, endIndex);
  }, [filteredItems, startIndex, endIndex]);

  const handlePageInputChange = (e) => {
    const val = e.target.value;
    setPageInput(val);
    const num = parseInt(val, 10);
    if (!isNaN(num) && num >= 1 && num <= totalPages) {
      setCurrentPage(num);
    }
  };

  const handlePageInputBlur = () => {
    const num = parseInt(pageInput, 10);
    if (isNaN(num) || num < 1) {
      setCurrentPage(1);
      setPageInput('1');
    } else if (num > totalPages) {
      setCurrentPage(totalPages);
      setPageInput(String(totalPages));
    } else {
      setCurrentPage(num);
      setPageInput(String(num));
    }
  };

  const handleResetFilters = () => {
    setSearch('');
    setSelectedCategory('all');
    setStockStatusFilter('all');
  };


  const cartLinesForItem = (itemId) => cart.filter(line => line.id === itemId);
  const totalCartUnits = cart.reduce((sum, item) => sum + (item.quantity || 1), 0);
  const inStockCount = items.filter(i => (i.balance || 0) > 0).length;

  return (
    <div className="flex flex-col lg:flex-row items-start gap-6 pb-28 lg:pb-0 animate-in fade-in-50 duration-200">
      {/* Left: Product Catalog & Controls */}
      <div className="flex-1 min-w-0 space-y-4 w-full">
        {/* Context Header: Target Project Selector */}
        <div className="p-4 rounded-xl bg-card border border-border shadow-xs">
          <ProjectLocationSelector
            projects={projects}
            value={selectedProjectId}
            onChange={(id) => onSelectProject(id)}
            allowAll={true}
            allLabel={t('withdrawals.allLocationsLabel', '-- All Projects & Locations (System-wide Total) --')}
            label={t('withdrawals.targetProjectLocation', 'Target Project & Storage Location')}
            mode="unified"
            showSummaryCard={selectedProjectId !== 'all'}
          />
        </div>

        {/* Search, Filter Toolbar & Density Controls */}
        <div className="p-4 rounded-xl bg-card border border-border shadow-xs space-y-3">
          {/* Top Search Row */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                ref={searchInputRef}
                placeholder={t('withdrawals.searchItemsFocusHint', 'Search items... (Name, SKU, Model) Press / to focus')}
                className="pl-9 pr-8 h-9 rounded-lg bg-background border-border text-base sm:text-xs shadow-2xs"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-foreground p-1 rounded-full hover:bg-accent cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Density View Mode Selector */}
            <div className="flex items-center gap-1 bg-muted/60 dark:bg-muted/30 p-1 rounded-lg border border-border/50 shrink-0">
              <Button
                type="button"
                variant={viewMode === 'grid' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('grid')}
                className={`min-h-[44px] sm:min-h-7 sm:h-7 px-3 sm:px-2.5 rounded-md text-xs font-semibold gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-background text-foreground shadow-xs border border-border/60'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
                title={t('withdrawals.gridView', 'Grid View')}
              >
                <LayoutGrid className="w-4 h-4" aria-hidden="true" />
                <span>{t('withdrawals.gridView', 'Grid')}</span>
              </Button>
              <Button
                type="button"
                variant={viewMode === 'table' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('table')}
                className={`min-h-[44px] sm:min-h-7 sm:h-7 px-3 sm:px-2.5 rounded-md text-xs font-semibold gap-1.5 transition-all cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-background text-foreground shadow-xs border border-border/60'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
                title={t('withdrawals.tableView', 'Table View')}
              >
                <List className="w-4 h-4" aria-hidden="true" />
                <span>{t('withdrawals.tableView', 'Table')}</span>
              </Button>
            </div>
          </div>

          {/* Stock Availability Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
            <span className="text-[11px] font-bold text-muted-foreground shrink-0 mr-1 flex items-center gap-1">
              <Filter className="w-3 h-3" aria-hidden="true" /> {t('withdrawals.stockStatus', 'Stock Status:')}
            </span>

            <Button
              type="button"
              variant={stockStatusFilter === 'all' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setStockStatusFilter('all')}
              className={`min-h-[44px] sm:min-h-[28px] sm:h-7 px-3 sm:px-2.5 rounded-xl text-xs sm:text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                stockStatusFilter === 'all'
                  ? 'bg-slate-900 text-slate-50 dark:bg-slate-50 dark:text-slate-900'
                  : 'border-border/60 text-muted-foreground hover:bg-accent'
              }`}
            >
              {t('common.all', 'All')} ({items.length})
            </Button>

            <Button
              type="button"
              variant={stockStatusFilter === 'in_stock' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setStockStatusFilter('in_stock')}
              className={`min-h-[44px] sm:min-h-[28px] sm:h-7 px-3 sm:px-2.5 rounded-xl text-xs sm:text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                stockStatusFilter === 'in_stock'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10'
              }`}
            >
              {t('withdrawals.inStockTab', 'In Stock ({{count}})', { count: inStockCount })}
            </Button>

            <Button
              type="button"
              variant={stockStatusFilter === 'low_stock' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setStockStatusFilter('low_stock')}
              className={`min-h-[44px] sm:min-h-[28px] sm:h-7 px-3 sm:px-2.5 rounded-xl text-xs sm:text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                stockStatusFilter === 'low_stock'
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'border-amber-500/30 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10'
              }`}
            >
              {t('withdrawals.lowStockTab', 'Low Stock (≤ 5)')}
            </Button>

            <Button
              type="button"
              variant={stockStatusFilter === 'cross_warehouse' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setStockStatusFilter('cross_warehouse')}
              className={`min-h-[44px] sm:min-h-[28px] sm:h-7 px-3 sm:px-2.5 rounded-xl text-xs sm:text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                stockStatusFilter === 'cross_warehouse'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'border-blue-500/30 text-blue-700 dark:text-blue-300 hover:bg-blue-500/10'
              }`}
            >
              {t('withdrawals.otherLocationsTab', 'Other Locations')}
            </Button>

            <Button
              type="button"
              variant={stockStatusFilter === 'out_of_stock' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setStockStatusFilter('out_of_stock')}
              className={`min-h-[44px] sm:min-h-[28px] sm:h-7 px-3 sm:px-2.5 rounded-xl text-xs sm:text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                stockStatusFilter === 'out_of_stock'
                  ? 'bg-slate-600 text-white shadow-2xs'
                  : 'border-slate-300 text-slate-600 dark:text-slate-400 hover:bg-slate-100'
              }`}
            >
              {t('withdrawals.outOfStockTab', 'Out of Stock')}
            </Button>
          </div>

          {/* Category Filter Horizontal Scroll */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/30">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
              <span className="text-[11px] font-bold text-muted-foreground shrink-0 mr-1 flex items-center gap-1">
                <Tag className="w-3 h-3" aria-hidden="true" /> {t('common.category', 'Category')}:
              </span>
              <Button
                type="button"
                variant={selectedCategory === 'all' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setSelectedCategory('all')}
                className={`min-h-[44px] sm:min-h-[28px] sm:h-7 px-3 sm:px-2.5 rounded-xl text-xs sm:text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs'
                    : 'border-border/60 hover:bg-accent text-muted-foreground'
                }`}
              >
                {t('common.all', 'All')}
              </Button>
              {categories.map(cat => (
                <Button
                  key={cat.id}
                  type="button"
                  variant={selectedCategory === cat.id ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`min-h-[44px] sm:min-h-[28px] sm:h-7 px-3 sm:px-2.5 rounded-xl text-xs sm:text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                    selectedCategory === cat.id
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs'
                      : 'border-border/60 hover:bg-accent text-muted-foreground'
                  }`}
                >
                  {cat.name}
                </Button>
              ))}
            </div>

            {(search || selectedCategory !== 'all' || stockStatusFilter !== 'all') && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetFilters}
                className="min-h-[44px] sm:min-h-7 sm:h-7 px-2 text-[11px] font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl shrink-0 gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" /> {t('common.reset', 'Reset')}
              </Button>
            )}
          </div>
        </div>

        {/* Product Catalog Display (Grid or Dense Table) */}
        <div className="w-full">
          {isLoading ? (
            <div
              role="status"
              aria-live="polite"
              aria-label={t('common.loading', 'Loading...')}
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4"
            >
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="p-4 rounded-xl bg-card border border-border space-y-3">
                  <Skeleton className="aspect-square w-full rounded-lg" />
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="h-4 w-5/6" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              ))}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-muted-foreground bg-card rounded-xl border border-border space-y-2">
              <Package className="w-12 h-12 text-muted-foreground/30 stroke-1" />
              <p className="font-bold text-sm text-foreground">{t('withdrawals.noMatchingItems', 'No matching items found')}</p>
              <p className="text-xs text-muted-foreground max-w-sm text-center">
                {t('withdrawals.noMatchingItemsDesc', 'Try a different search term or click reset filters above.')}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetFilters}
                className="rounded-lg text-xs mt-2"
              >
                {t('withdrawals.resetAllFilters', 'Reset All Filters')}
              </Button>
            </div>
          ) : viewMode === 'table' ? (
            /* List/Table View */
            <Card className="overflow-hidden bg-card border border-border rounded-xl shadow-xs">
              <Table>
                <TableHeader className="bg-muted/50 text-xs">
                  <TableRow>
                    <TableHead className="w-12 text-center">#</TableHead>
                    <TableHead>{t('withdrawals.itemDetailsCol', 'Item / Details')}</TableHead>
                    <TableHead>{t('withdrawals.skuModelCol', 'SKU / Model')}</TableHead>
                    <TableHead className="text-center">{t('withdrawals.currentStockCol', 'Current Stock')}</TableHead>
                    <TableHead className="text-right">{t('withdrawals.addToRequestCol', 'Add to Request')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="text-xs">
                  {paginatedItems.map((item, idx) => {
                    const availableStock = item.balance !== undefined ? item.balance : Infinity;
                    const totalSys = item.totalSystemBalance !== undefined ? item.totalSystemBalance : availableStock;
                    const isOutOfStock = availableStock <= 0;
                    const hasStockInOtherWarehouse = isOutOfStock && totalSys > 0;
                    const isLowStock = availableStock > 0 && availableStock <= 5;
                    const completelyEmpty = isOutOfStock && totalSys <= 0;

                    const itemCartLines = cartLinesForItem(item.id);
                    const cartItem = itemCartLines[0];
                    const cartQuantityTotal = itemCartLines.reduce((sum, line) => sum + (line.quantity || 0), 0);
                    const isInCart = Boolean(cartItem);

                    return (
                      <TableRow
                        key={item.id}
                        className={`transition-colors ${
                          isInCart
                            ? 'bg-primary/5'
                            : completelyEmpty
                              ? 'opacity-50'
                              : 'hover:bg-accent/50'
                        }`}
                      >
                        <TableCell className="text-center font-mono text-[11px] text-muted-foreground">
                          {startIndex + idx + 1}
                        </TableCell>
                        <TableCell>
                          <div className="font-bold text-foreground flex items-center gap-2">
                            <span>{item.name}</span>
                            {isInCart && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-primary text-primary-foreground shadow-2xs">
                                {t('withdrawals.inCartBadge', '{{count}} in cart', { count: cartQuantityTotal })}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-muted-foreground">{t('common.unit', 'Unit')}: {item.unit || t('common.piece', 'ชิ้น')}</span>
                        </TableCell>
                        <TableCell className="font-mono text-[11px]">
                          <div>{item.sku || '-'}</div>
                          {item.model && (
                            <div className="text-[10px] text-muted-foreground font-mono">{item.model}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          <button
                            type="button"
                            onClick={() => {
                              if (hasStockInOtherWarehouse || totalSys > 0) {
                                setBreakdownModalItem(item);
                              }
                            }}
                            className={`px-2 py-0.5 rounded text-[11px] font-mono tabular-nums font-semibold inline-flex items-center gap-1 cursor-pointer transition-all ${
                              isLowStock
                                ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                                : availableStock > 0
                                  ? 'bg-muted/80 text-foreground border border-border/80'
                                  : hasStockInOtherWarehouse
                                    ? 'bg-muted/60 text-muted-foreground border border-border/60'
                                    : 'bg-muted/40 text-muted-foreground/60 border border-border/40'
                            }`}
                          >
                            {availableStock > 0
                              ? `${availableStock} ${item.unit || ''}`
                              : hasStockInOtherWarehouse
                                ? t('withdrawals.otherStockBadge', 'Other ({{count}})', { count: totalSys })
                                : t('common.outOfStock', 'Out of stock')}
                          </button>
                        </TableCell>
                        <TableCell className="text-right">
                          {isInCart ? (
                            <div className="inline-flex items-center border border-border rounded-lg overflow-hidden bg-background shadow-2xs">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={t('withdrawals.decreaseQty', 'Decrease quantity')}
                                className="min-h-[44px] min-w-[44px] sm:min-h-7 sm:min-w-7 sm:h-7 sm:w-7 rounded-none hover:bg-muted text-muted-foreground"
                                onClick={() => onUpdateQuantity(cartItem.cartKey || item.id, -1)}
                                disabled={cartItem.quantity <= 1}
                              >
                                <Minus className="w-3 h-3" aria-hidden="true" />
                              </Button>
                              <span className="font-mono text-xs font-bold text-foreground px-2">
                                {cartItem.quantity}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={t('withdrawals.increaseQty', 'Increase quantity')}
                                className="min-h-[44px] min-w-[44px] sm:min-h-7 sm:min-w-7 sm:h-7 sm:w-7 rounded-none hover:bg-muted text-muted-foreground"
                                onClick={() => onUpdateQuantity(cartItem.cartKey || item.id, 1)}
                                disabled={cartItem.quantity >= availableStock}
                              >
                                <Plus className="w-3 h-3" aria-hidden="true" />
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              disabled={completelyEmpty}
                              onClick={() => {
                                if (isOutOfStock && hasStockInOtherWarehouse) {
                                  setBreakdownModalItem(item);
                                } else {
                                  onAddToCart(item);
                                }
                              }}
                              className={`min-h-[44px] sm:min-h-8 sm:h-8 px-3 rounded-lg text-xs font-semibold gap-1 transition-all cursor-pointer ${
                                isOutOfStock && hasStockInOtherWarehouse
                                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                  : completelyEmpty
                                    ? 'bg-muted text-muted-foreground'
                                    : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                              }`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{isOutOfStock && hasStockInOtherWarehouse ? t('withdrawals.otherLocations', 'Other Locations') : t('withdrawals.addToRequestCol', 'Add to Request')}</span>
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Card>
          ) : (
            /* Grid View */
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 gap-3.5">
              {paginatedItems.map(item => {
                const itemCartLines = cartLinesForItem(item.id);
                return (
                  <WithdrawalItemCard
                    key={item.id}
                    item={item}
                    cartItem={itemCartLines[0]}
                    cartQuantityTotal={itemCartLines.reduce((sum, line) => sum + (line.quantity || 0), 0)}
                    onAddToCart={onAddToCart}
                    onUpdateQuantity={onUpdateQuantity}
                    onOpenLocationBreakdown={(it) => setBreakdownModalItem(it)}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* Compact Pagination Controls */}
        {filteredItems.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-muted/30 rounded-xl border border-border text-xs text-muted-foreground select-none">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={currentPage <= 1}
                onClick={() => {
                  const p = Math.max(1, currentPage - 1);
                  setCurrentPage(p);
                  setPageInput(String(p));
                }}
                className="min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 sm:h-8 sm:w-8 rounded-lg border-border text-foreground hover:bg-accent disabled:opacity-30 transition-all cursor-pointer shadow-2xs"
                aria-label={t('common.previous', 'Previous Page')}
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </Button>

              <div className="flex items-center gap-1.5 font-medium text-foreground">
                <span>{t('common.page', 'Page')}</span>
                <input
                  type="number"
                  aria-label={t('common.page', 'Page')}
                  min={1}
                  max={totalPages}
                  value={pageInput}
                  onChange={handlePageInputChange}
                  onBlur={handlePageInputBlur}
                  onKeyDown={(e) => { if (e.key === 'Enter') handlePageInputBlur(); }}
                  className="h-10 sm:h-8 w-14 sm:w-12 text-center font-mono text-base sm:text-xs font-bold rounded-lg border border-input bg-background focus:ring-2 focus:ring-indigo-500 focus:outline-none transition-all shadow-2xs"
                />
                <span>{t('common.of', 'of')}</span>
                <span className="font-mono font-bold text-foreground">{totalPages}</span>
              </div>

              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={currentPage >= totalPages}
                onClick={() => {
                  const p = Math.min(totalPages, currentPage + 1);
                  setCurrentPage(p);
                  setPageInput(String(p));
                }}
                className="min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 sm:h-8 sm:w-8 rounded-lg border-border text-foreground hover:bg-accent disabled:opacity-30 transition-all cursor-pointer shadow-2xs"
                aria-label={t('common.next', 'Next Page')}
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>

            <div className="flex items-center gap-3">
              <select
                aria-label={t('common.rowsPerPage', 'Rows per page')}
                value={rowsPerPage}
                onChange={(e) => setRowsPerPage(Number(e.target.value))}
                className="h-10 sm:h-8 rounded-lg border border-input bg-background px-2.5 text-base sm:text-xs font-bold text-foreground focus:ring-2 focus:ring-indigo-500 cursor-pointer shadow-2xs transition-all"
              >
                <option value={24}>{t('withdrawals.itemsPerPage', '{{count}} items/page', { count: 24 })}</option>
                <option value={48}>{t('withdrawals.itemsPerPage', '{{count}} items/page', { count: 48 })}</option>
                <option value={96}>{t('withdrawals.itemsPerPage', '{{count}} items/page', { count: 96 })}</option>
              </select>

              <span className="font-mono text-xs text-muted-foreground font-semibold">
                {t('withdrawals.totalItemsCount', 'Total {{count}} items', { count: totalRecords.toLocaleString() })}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Right: Desktop Sticky Order Summary Cart Panel */}
      <Card className="hidden lg:flex w-[380px] xl:w-[420px] rounded-xl bg-card border border-border shadow-md p-5 flex-col space-y-4 shrink-0 sticky top-4">
        <WithdrawalCartPanel
          cart={cart}
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={onSelectProject}
          lineSourceEnabled={lineSourceEnabled}
          onChangeSourceWarehouse={onChangeSourceWarehouse}
          onUpdateQuantity={onUpdateQuantity}
          onDirectQuantityChange={onDirectQuantityChange}
          onQuantityBlur={onQuantityBlur}
          onRemoveFromCart={onRemoveFromCart}
          onClearCart={onClearCart}
          onUpdateItemDetails={onUpdateItemDetails}
          purpose={purpose}
          onPurposeChange={setPurpose}
          deliveryAddress={deliveryAddress}
          onDeliveryAddressChange={setDeliveryAddress}
          onSubmitOrder={handleSubmitCartOrder}
          isSubmitting={isSubmitting}
        />
      </Card>

      {/* Mobile/Tablet Floating Bottom Cart Bar */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 p-3 sm:p-4 pb-[max(1rem,env(safe-area-inset-bottom))] z-40 bg-background/95 backdrop-blur-md border-t border-border shadow-2xl">
          <Button
            type="button"
            onClick={() => setIsMobileCartOpen(true)}
            className="w-full h-12 min-h-[48px] rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-xs flex items-center justify-between px-4 gap-2 border border-primary cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-white/20">
                <ShoppingCart className="w-5 h-5" />
              </div>
              <div className="text-left">
                <p className="text-xs font-extrabold uppercase tracking-wide">{t('withdrawals.cart', 'Requisition Cart')}</p>
                <p className="text-[11px] font-mono opacity-90">{cart.length} {cart.length === 1 ? t('common.item', 'item') : t('common.items', 'items')} ({totalCartUnits} {totalCartUnits === 1 ? t('common.unit', 'unit') : t('common.units', 'units')})</p>
              </div>
            </div>
            <span className="text-xs font-extrabold bg-white/20 px-3 py-1 rounded-lg inline-flex items-center gap-1.5">
              <span>{t('withdrawals.viewCartAndSubmit', 'View Cart & Submit').replace(/\s*[→←]\s*/g, '').trim()}</span>
              <ArrowRight className="h-3.5 w-3.5 inline shrink-0" aria-hidden="true" />
            </span>
          </Button>
        </div>
      )}

      {/* Mobile/Tablet Cart Dialog Sheet */}
      <Dialog
        open={isMobileCartOpen}
        onOpenChange={(open) => {
          if (!isSubmitting) setIsMobileCartOpen(open);
        }}
      >
        <DialogContent
          onEscapeKeyDown={(e) => {
            if (isSubmitting) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (isSubmitting) e.preventDefault();
          }}
          className="sm:max-w-[500px] max-h-[90vh] overflow-y-auto rounded-xl bg-card border border-border shadow-xl p-5"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{t('withdrawals.requisitionCart', 'Requisition Cart')}</DialogTitle>
            <DialogDescription>{t('withdrawals.viewCartAndSubmit', 'View Cart & Submit')}</DialogDescription>
          </DialogHeader>
          <WithdrawalCartPanel
            cart={cart}
            projects={projects}
            selectedProjectId={selectedProjectId}
            onSelectProject={onSelectProject}
            lineSourceEnabled={lineSourceEnabled}
            onChangeSourceWarehouse={onChangeSourceWarehouse}
            onUpdateQuantity={onUpdateQuantity}
            onDirectQuantityChange={onDirectQuantityChange}
            onQuantityBlur={onQuantityBlur}
            onRemoveFromCart={onRemoveFromCart}
            onClearCart={onClearCart}
            onUpdateItemDetails={onUpdateItemDetails}
            purpose={purpose}
            onPurposeChange={setPurpose}
            deliveryAddress={deliveryAddress}
            onDeliveryAddressChange={setDeliveryAddress}
            onSubmitOrder={handleSubmitCartOrder}
            isSubmitting={isSubmitting}
          />
        </DialogContent>
      </Dialog>

      {/* Cross-Warehouse Stock Inspector Modal */}
      <StockLocationBreakdownModal
        isOpen={Boolean(breakdownModalItem)}
        onClose={() => setBreakdownModalItem(null)}
        item={breakdownModalItem}
        rawBalances={rawBalances}
        projects={projects}
        selectedProjectId={selectedProjectId}
        onSelectProject={(projId) => {
          onSelectProject(projId);
          setBreakdownModalItem(null);
          toast.success(t('withdrawals.targetProjectChanged', 'Target project changed successfully'));
        }}
      />
    </div>
  );
};

export default WithdrawalPosTerminal;

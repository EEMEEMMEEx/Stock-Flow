import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  Building2, Edit3, Trash2, ImageIcon, ChevronLeft, ChevronRight,
  ArrowRightLeft, History, ChevronDown, ArrowUpDown, ArrowUp, ArrowDown,
  CornerDownRight, FolderTree, MapPin, Plane
} from 'lucide-react';
import { resolveStorageUrl, handleStorageImageError } from '@/lib/r2Storage';

export function ItemsTableView({
  paginatedItems,
  searchQuery,
  sortConfig,
  handleSort,
  toggleGroupCollapse,
  canTransferInventory,
  canUpdate,
  canDelete,
  allowItemDeletion,
  onOpenHistory,
  onOpenTransfer,
  onOpenEdit,
  onOpenDelete,
  t,
}) {
  const renderSortIcon = (key) => {
    if (sortConfig.key !== key) {
      return <ArrowUpDown className="w-3 h-3 text-muted-foreground/40 shrink-0" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-primary shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-primary shrink-0" />
    );
  };

  const renderSourceBadge = (source) => {
    const src = (source || '').trim().toLowerCase();
    if (src === 'local') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted/60 text-muted-foreground border border-border/60">
          <MapPin className="w-3 h-3 shrink-0" />
          <span className="hidden sm:inline">{t('items.table.local')}</span>
          <span className="sm:hidden">L</span>
        </span>
      );
    }
    if (src === 'import') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted/60 text-muted-foreground border border-border/60">
          <Plane className="w-3 h-3 shrink-0" />
          <span className="hidden sm:inline">{t('items.table.import')}</span>
          <span className="sm:hidden">I</span>
        </span>
      );
    }
    if (source && source.trim() !== '-' && source.trim() !== '') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted/60 text-muted-foreground border border-border/60">
          <span>{source}</span>
        </span>
      );
    }
    return <span className="text-muted-foreground/50">-</span>;
  };

  const renderVendorCell = (vendor) => {
    if (!vendor || vendor.trim() === '-' || vendor.trim() === '') {
      return <span className="text-muted-foreground/50">-</span>;
    }
    return (
      <span
        className="inline-block max-w-[180px] px-2 py-0.5 rounded bg-muted/60 font-mono text-[11px] text-foreground font-medium truncate line-clamp-1"
        title={vendor}
      >
        {vendor}
      </span>
    );
  };

  return (
    <Card className="hidden md:block overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader className="bg-muted/40 select-none">
            <TableRow className="text-xs hover:bg-transparent">
              <TableHead className="w-14 text-center">{t('items.table.image')}</TableHead>
              <TableHead
                className="min-w-[200px] cursor-pointer hover:text-foreground transition-colors"
                onClick={() => handleSort('name')}
                title={t('items.table.sortByItemName')}
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-bold">{t('items.table.itemName')}</span>
                  {renderSortIcon('name')}
                </div>
              </TableHead>
              <TableHead
                className="min-w-[120px] cursor-pointer hover:text-foreground transition-colors"
                onClick={() => handleSort('model')}
                title={t('items.table.sortByModel')}
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-bold">{t('items.table.model')}</span>
                  {renderSortIcon('model')}
                </div>
              </TableHead>
              <TableHead
                className="min-w-[120px] cursor-pointer hover:text-foreground transition-colors"
                onClick={() => handleSort('category_name')}
                title={t('items.table.sortByCategory')}
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-bold">{t('items.table.category')}</span>
                  {renderSortIcon('category_name')}
                </div>
              </TableHead>
              <TableHead
                className="w-[100px] text-left cursor-pointer hover:text-foreground transition-colors"
                onClick={() => handleSort('source')}
                title={t('items.table.sortBySource')}
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-bold">{t('items.table.source')}</span>
                  {renderSortIcon('source')}
                </div>
              </TableHead>
              <TableHead
                className="min-w-[140px] text-left hidden lg:table-cell cursor-pointer hover:text-foreground transition-colors"
                onClick={() => handleSort('vendor')}
                title={t('items.table.sortByVendor')}
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-bold">{t('items.table.vendor')}</span>
                  {renderSortIcon('vendor')}
                </div>
              </TableHead>
              <TableHead
                className="min-w-[180px] cursor-pointer hover:text-foreground transition-colors"
                onClick={() => handleSort('project_display')}
                title={t('items.table.sortByLocation')}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  <span>{t('items.table.location')}</span>
                  {renderSortIcon('project_display')}
                </div>
              </TableHead>
              <TableHead
                className="text-right w-[110px] cursor-pointer hover:text-foreground transition-colors"
                onClick={() => handleSort('balance')}
                title={t('items.table.sortByStock')}
              >
                <div className="flex items-center justify-end gap-1.5">
                  <span className="font-bold">{t('items.table.currentStock')}</span>
                  {renderSortIcon('balance')}
                </div>
              </TableHead>
              <TableHead className="w-[70px]">{t('items.table.unit')}</TableHead>
              <TableHead className="text-right w-[90px]">{t('items.table.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-xs">
            {paginatedItems.map((item) => {
              const isChild = item.isChildRow;

              return (
                <TableRow
                  key={`${item.recordKey}_${isChild ? 'child' : 'parent'}`}
                  className={`transition-colors ${
                    isChild ? 'bg-muted/40 dark:bg-muted/20 hover:bg-muted/60'
                      : item.hasChildren
                        ? 'hover:bg-muted/60 font-medium bg-card'
                        : 'hover:bg-muted/50 bg-card'
                  }`}
                >
                  <TableCell className="w-14">
                    {item.image_url ? (
                      <img
                        src={resolveStorageUrl(item.image_url)}
                        alt={item.name}
                        className={`object-cover rounded-lg border border-border shadow-xs ${
                          isChild ? 'w-8 h-8 ml-2' : 'w-10 h-10'
                        }`}
                        onError={(e) => handleStorageImageError(e, item.image_url)}
                      />
                    ) : (
                      <div className={`bg-muted/60 rounded-lg flex items-center justify-center border border-border/60 text-muted-foreground/60 ${
                        isChild ? 'w-8 h-8 ml-2' : 'w-10 h-10'
                      }`}>
                        <ImageIcon className={isChild ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
                      </div>
                    )}
                  </TableCell>

                  <TableCell className="font-semibold text-foreground">
                    {isChild ? (
                      <div className="flex items-start gap-2 pl-3">
                        <div className="flex items-center gap-1 mt-0.5 text-muted-foreground shrink-0 select-none">
                          <CornerDownRight className="w-3.5 h-3.5 text-muted-foreground/70" />
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-muted text-muted-foreground border border-border/60">
                            {t('items.table.child')}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-foreground line-clamp-2">{item.name}</span>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-muted-foreground font-mono">
                            <span>{t('items.table.parentLabel')}</span>
                            <span className="font-medium text-foreground/80 truncate max-w-[200px]" title={item.parentName}>
                              {item.parentName || item.parentSku}
                            </span>
                            {item.parentSku && item.parentSku !== '-' && (
                              <span className="text-muted-foreground/60 font-mono">({item.parentSku})</span>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        {item.hasChildren && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => toggleGroupCollapse(item.groupKey)}
                            className="h-11 w-11 sm:h-6 sm:w-6 p-0 rounded hover:bg-muted text-muted-foreground hover:text-foreground shrink-0 cursor-pointer shadow-none"
                            title={item.isCollapsed ? t('items.table.expandChildren') : t('items.table.collapseChildren')}
                            aria-label={item.isCollapsed ? t('items.table.expandChildren') : t('items.table.collapseChildren')}
                          >
                            {item.isCollapsed ? (
                              <ChevronRight className="w-4 h-4 text-foreground/70" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-foreground/70" />
                            )}
                          </Button>
                        )}

                        {item.hasChildren ? (
                          <button
                            type="button"
                            onClick={() => toggleGroupCollapse(item.groupKey)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-muted text-foreground border border-border/60 shrink-0 hover:bg-muted/80 transition-colors cursor-pointer"
                            title={t('items.table.clickToExpand')}
                          >
                            <FolderTree className="w-3 h-3 text-muted-foreground" />
                            <span>{t('items.table.parent', { count: item.childCount })}</span>
                          </button>
                        ) : item.isOrphanChild ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-muted text-muted-foreground border border-border/60 shrink-0">
                            {t('items.table.childSingle')}
                          </span>
                        ) : null}

                        <div className="min-w-0">
                          <span className="line-clamp-2 text-sm font-bold text-foreground">
                            {item.name}
                          </span>
                          {Array.isArray(item.serial_numbers) && item.serial_numbers.length > 0 && (() => {
                            const q = searchQuery.toLowerCase().trim();
                            const matchedSerials = q
                              ? item.serial_numbers.filter((sn) => sn.toLowerCase().includes(q))
                              : [];
                            return (
                              <div className="mt-1 flex flex-wrap items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onOpenHistory(item)}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-primary/10 text-primary hover:bg-primary/20 text-[10px] font-semibold font-mono transition-colors cursor-pointer"
                                >
                                  {t('items.dialogs.serialCountBadge', { count: item.serial_numbers.length })}
                                </button>
                                {matchedSerials.map((sn) => (
                                  <span
                                    key={`${item.recordKey}-match-${sn}`}
                                    className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[10px] font-mono break-all"
                                  >
                                    {sn}
                                  </span>
                                ))}
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    )}
                  </TableCell>

                  <TableCell className="font-medium text-muted-foreground">
                    {item.model && item.model.trim() !== '-' && item.model.trim() !== '' ? (
                      <span className="px-2 py-0.5 rounded bg-muted/60 font-mono text-[11px] text-foreground font-medium">
                        {item.model}
                      </span>
                    ) : (
                      <span className="text-muted-foreground/50">-</span>
                    )}
                  </TableCell>

                  <TableCell>
                    <span className="text-xs text-muted-foreground">
                      {item.category_name}
                    </span>
                  </TableCell>

                  <TableCell className="w-[100px] text-left">
                    {renderSourceBadge(item.source)}
                  </TableCell>

                  <TableCell className="min-w-[140px] text-left hidden lg:table-cell font-medium text-muted-foreground">
                    {renderVendorCell(item.vendor)}
                  </TableCell>

                  <TableCell>
                    {item.project_location ? (
                      <div className="flex items-center gap-1.5 text-xs text-foreground/90 font-medium">
                        <Building2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span className="truncate max-w-[200px]" title={item.project_location}>{item.project_location}</span>
                      </div>
                    ) : item.project_display !== '-' ? (
                      <span className="text-muted-foreground/50 italic text-[11px]">{t('items.table.noLocation')}</span>
                    ) : (
                      <span className="text-muted-foreground/50 italic text-[11px]">{t('items.table.noProject')}</span>
                    )}
                  </TableCell>

                  <TableCell className="text-right">
                    <span className={`font-mono tabular-nums text-xs font-semibold ${
                      item.balance > 0
                        ? 'text-foreground'
                        : 'text-rose-600 dark:text-rose-400 font-medium'
                    }`}>
                      {item.balance}
                    </span>
                  </TableCell>

                  <TableCell className="text-muted-foreground font-medium">
                    {item.unit && item.unit !== '-' ? item.unit : <span className="text-muted-foreground/50">-</span>}
                  </TableCell>

                  <TableCell className="text-right">
                    <div className="flex justify-end gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-11 w-11 sm:h-8 sm:w-8 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                        onClick={() => onOpenHistory(item)}
                        title={t('items.table.stockHistoryTitle')}
                        aria-label={t('items.table.stockHistoryTitle')}
                      >
                        <History className="w-3.5 h-3.5" />
                      </Button>
                      {canTransferInventory && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 sm:h-8 sm:w-8 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                          onClick={() => onOpenTransfer(item)}
                          aria-label={t('items.table.transferLocationTitle')}
                          disabled={!item.project_id || (parseInt(item.balance, 10) || 0) <= 0}
                          title={
                            !item.project_id || (parseInt(item.balance, 10) || 0) <= 0
                              ? t('items.table.cannotTransferNoStock')
                              : t('items.table.transferLocationTitle')
                          }
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                        </Button>
                      )}
                      {canUpdate && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 sm:h-8 sm:w-8 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                          onClick={() => onOpenEdit(item)}
                          aria-label={t('items.table.editMasterItem')}
                          title={t('items.table.editMasterItem')}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                      {canDelete && allowItemDeletion && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-11 w-11 sm:h-8 sm:w-8 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                          onClick={() => onOpenDelete(item.originalItem || item)}
                          aria-label={t('items.table.deleteItem')}
                          title={t('items.table.deleteItem')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}

export function ItemsPaginationBar({
  currentPage,
  totalPages,
  pageInput,
  rowsPerPage,
  totalRootGroups,
  totalFilteredRecords,
  setCurrentPage,
  setPageInput,
  setRowsPerPage,
  handlePageInputChange,
  handlePageInputBlur,
  t,
}) {
  if (totalRootGroups <= 0) return null;

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-card rounded-xl border border-border shadow-xs text-xs text-muted-foreground select-none">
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
          className="h-11 w-11 sm:h-8 sm:w-8 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 rounded-lg border-border text-foreground hover:bg-accent disabled:opacity-30 transition-colors cursor-pointer shadow-xs"
          aria-label={t('items.pagination.prevPage')}
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>

        <div className="flex items-center gap-1.5 font-medium text-foreground">
          <span>{t('items.pagination.page')}</span>
          <input
            type="number"
            min={1}
            max={totalPages}
            value={pageInput}
            onChange={handlePageInputChange}
            onBlur={handlePageInputBlur}
            onKeyDown={(e) => { if (e.key === 'Enter') handlePageInputBlur(); }}
            className="h-11 sm:h-8 w-12 text-center font-mono text-base sm:text-xs font-bold rounded-lg border border-input bg-background focus:ring-2 focus:ring-primary focus:outline-none transition-colors shadow-xs"
            aria-label={t('items.pagination.currentPaginationNumber')}
          />
          <span>{t('items.pagination.of')}</span>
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
          className="h-11 w-11 sm:h-8 sm:w-8 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 rounded-lg border-border text-foreground hover:bg-accent disabled:opacity-30 transition-colors cursor-pointer shadow-xs"
          aria-label={t('items.pagination.nextPage')}
        >
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>

      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <select
            value={rowsPerPage}
            onChange={(e) => setRowsPerPage(Number(e.target.value))}
            className="h-11 sm:h-8 rounded-lg border border-input bg-background px-2.5 text-base sm:text-xs font-medium text-foreground focus:ring-2 focus:ring-primary cursor-pointer shadow-xs transition-colors"
            aria-label={t('items.pagination.rowsPerPage')}
          >
            <option value={25}>{t('items.pagination.groupsPerPage', { count: 25 })}</option>
            <option value={50}>{t('items.pagination.groupsPerPage', { count: 50 })}</option>
            <option value={100}>{t('items.pagination.groupsPerPage', { count: 100 })}</option>
            <option value={200}>{t('items.pagination.groupsPerPage', { count: 200 })}</option>
          </select>
        </div>

        <span className="font-mono text-xs text-muted-foreground font-medium">
          {t('items.pagination.groupsAndItemsCount', { groups: totalRootGroups.toLocaleString(), items: totalFilteredRecords.toLocaleString() })}
        </span>
      </div>
    </div>
  );
}

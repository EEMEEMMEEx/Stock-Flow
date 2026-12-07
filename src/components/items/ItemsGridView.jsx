import {
  ArrowRightLeft,
  Building2,
  CornerDownRight,
  Edit3,
  FolderTree,
  History,
  ImageIcon,
  Tag,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { resolveStorageUrl, handleStorageImageError } from '@/lib/r2Storage';

export const ItemsGridView = ({
  items,
  variant = 'grid',
  searchQuery,
  canTransferInventory,
  canUpdate,
  canDelete,
  allowItemDeletion,
  onOpenHistory,
  onOpenTransfer,
  onOpenEdit,
  onOpenDelete,
  t,
}) => {
  const isMobileList = variant === 'mobile';
  const normalizedQuery = searchQuery.toLowerCase().trim();

  return (
    <div
      className={
        isMobileList
          ? 'block md:hidden space-y-3'
          : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4'
      }
    >
      {items.map((item) => {
        const isChild = item.isChildRow;
        const canTransferItem = Boolean(item.project_id) && (parseInt(item.balance, 10) || 0) > 0;
        const transferTitle = !canTransferItem
          ? t('items.table.cannotTransferNoStock')
          : t('items.table.transferLocationTitle');

        const matchedSerials =
          Array.isArray(item.serial_numbers) && normalizedQuery
            ? item.serial_numbers.filter((sn) => sn.toLowerCase().includes(normalizedQuery))
            : [];

        return (
          <Card
            key={item.recordKey}
            className={`${
              isMobileList
                ? 'p-3.5 rounded-xl bg-card border border-border shadow-xs flex flex-col justify-between space-y-3 relative overflow-hidden'
                : 'p-4 rounded-xl bg-card border border-border shadow-xs hover:border-primary/50 hover:shadow-xs transition-all flex flex-col justify-between space-y-3 relative overflow-hidden'
            } ${isChild ? 'bg-blue-500/5 dark:bg-blue-950/20' : ''}`}
          >
            <div className={isMobileList ? 'space-y-2' : undefined}>
              {/* Top Badges */}
              <div className={`flex items-center justify-between gap-2 ${isMobileList ? '' : 'mb-2'}`}>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted text-[10px] font-medium text-muted-foreground border">
                  <Tag className="w-2.5 h-2.5" aria-hidden="true" />
                  {item.category_name}
                </span>

                {isChild ? (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-blue-500/10 text-blue-600 border border-blue-500/20 flex items-center gap-1">
                    <CornerDownRight className="w-3 h-3" aria-hidden="true" />
                    {isMobileList
                      ? `${t('items.table.child')} (${item.parentSku || item.parentName})`
                      : `${t('items.table.child')} (${t('items.table.parentLabel')} ${item.parentSku || item.parentName})`}
                  </span>
                ) : item.hasChildren ? (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 flex items-center gap-1">
                    <FolderTree className="w-3 h-3" aria-hidden="true" />
                    {t('items.table.parentWithChildren', { count: item.childCount })}
                  </span>
                ) : null}
              </div>

              {/* Image & Main Info */}
              <div className="flex items-start gap-3">
                {item.image_url ? (
                  <img
                    src={resolveStorageUrl(item.image_url)}
                    alt={item.name}
                    onError={(e) => handleStorageImageError(e, item.image_url)}
                    className="w-12 h-12 object-cover rounded-lg border border-border shadow-xs shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 bg-muted/60 rounded-lg flex items-center justify-center border border-border/60 text-muted-foreground/60 shrink-0">
                    <ImageIcon className="w-5 h-5" aria-hidden="true" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <h4 className="font-bold text-sm text-foreground line-clamp-2 leading-tight">
                    {item.name}
                  </h4>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-muted-foreground font-mono">
                    {item.model && item.model !== '-' && (
                      <span>
                        {t('items.table.model')}: {item.model}
                      </span>
                    )}
                    {item.sku && item.sku !== '-' && <span>SKU: {item.sku}</span>}
                  </div>
                  {Array.isArray(item.serial_numbers) && item.serial_numbers.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenHistory(item)}
                        className="inline-flex items-center px-1.5 py-0.5 rounded bg-primary/10 text-primary hover:bg-primary/20 text-[10px] font-semibold font-mono transition-colors cursor-pointer"
                      >
                        {t('items.dialogs.serialCountBadge', { count: item.serial_numbers.length })}
                      </button>
                      {matchedSerials.map((sn) => (
                        <span
                          key={`${item.recordKey}-card-match-${sn}`}
                          className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[10px] font-mono break-all"
                        >
                          {sn}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Location & Stock Summary */}
              {isMobileList ? (
                <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-muted/40 border border-border/60 text-xs">
                  <div className="flex items-center gap-1.5 truncate">
                    <Building2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span className="truncate font-semibold text-foreground">
                      {item.project_location || t('items.table.noLocation')}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-xs font-bold font-mono shrink-0 ${
                      item.balance > 0
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : 'bg-muted text-muted-foreground border border-border'
                    }`}
                  >
                    {item.balance} {item.unit}
                  </span>
                </div>
              ) : (
                <div className="mt-3 p-2.5 rounded-lg bg-muted/40 border border-border/60 text-xs">
                  {item.project_location ? (
                    <div className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 truncate">
                      <Building2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      <span className="truncate">{item.project_location}</span>
                    </div>
                  ) : (
                    <div className="text-muted-foreground/50 italic text-[11px] flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 shrink-0 opacity-40" aria-hidden="true" />
                      <span>{t('items.table.noLocation')}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer Actions */}
            {isMobileList ? (
              <div className="pt-2 border-t border-border/40 flex items-center justify-end gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-11 min-w-[44px] px-2.5 rounded-lg text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40 gap-1 text-xs font-semibold cursor-pointer"
                  onClick={() => onOpenHistory(item)}
                  title={t('items.table.stockHistoryTitle')}
                  aria-label={t('items.table.stockHistoryTitle')}
                >
                  <History className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden xs:inline">{t('items.table.stockHistoryTitle')}</span>
                </Button>
                {canTransferInventory && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-11 min-w-[44px] px-2.5 rounded-lg text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 disabled:opacity-30 disabled:cursor-not-allowed gap-1 text-xs font-semibold cursor-pointer"
                    onClick={() => onOpenTransfer(item)}
                    disabled={!canTransferItem}
                    title={transferTitle}
                    aria-label={transferTitle}
                  >
                    <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
                    <span className="hidden xs:inline">{t('items.table.transferLocationTitle')}</span>
                  </Button>
                )}
                {canUpdate && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-11 min-w-[44px] px-2.5 rounded-lg text-blue-600 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950/40 gap-1 text-xs font-semibold cursor-pointer"
                    onClick={() => onOpenEdit(item)}
                    title={t('items.table.editMasterItem')}
                    aria-label={t('items.table.editMasterItem')}
                  >
                    <Edit3 className="w-4 h-4" aria-hidden="true" />
                    <span className="hidden xs:inline">{t('common.edit')}</span>
                  </Button>
                )}
                {canDelete && allowItemDeletion && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-11 min-w-[44px] px-2.5 rounded-lg text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 gap-1 text-xs font-semibold cursor-pointer"
                    onClick={() => onOpenDelete(item.originalItem || item)}
                    title={t('items.table.deleteItem')}
                    aria-label={t('items.table.deleteItem')}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    <span className="hidden xs:inline">{t('common.delete')}</span>
                  </Button>
                )}
              </div>
            ) : (
              <div className="pt-2 border-t border-border/40 flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-xs text-muted-foreground">{t('items.table.stock')}</span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-xs font-bold font-mono ${
                      item.balance > 0
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : 'bg-muted text-muted-foreground border border-border'
                    }`}
                  >
                    {item.balance} {item.unit}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 sm:h-7 sm:w-7 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 rounded-lg text-amber-600 hover:bg-amber-50 cursor-pointer"
                    onClick={() => onOpenHistory(item)}
                    title={t('items.table.stockHistoryTitle')}
                    aria-label={t('items.table.stockHistoryTitle')}
                  >
                    <History className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                  </Button>
                  {canTransferInventory && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 sm:h-7 sm:w-7 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 rounded-lg text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                      onClick={() => onOpenTransfer(item)}
                      disabled={!canTransferItem}
                      title={transferTitle}
                      aria-label={transferTitle}
                    >
                      <ArrowRightLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                    </Button>
                  )}
                  {canUpdate && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 sm:h-7 sm:w-7 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                      onClick={() => onOpenEdit(item)}
                      title={t('items.table.editMasterItem')}
                      aria-label={t('items.table.editMasterItem')}
                    >
                      <Edit3 className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                    </Button>
                  )}
                  {canDelete && allowItemDeletion && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11 sm:h-7 sm:w-7 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 rounded-lg text-red-500 hover:bg-red-50 cursor-pointer"
                      onClick={() => onOpenDelete(item.originalItem || item)}
                      title={t('items.table.deleteItem')}
                      aria-label={t('items.table.deleteItem')}
                    >
                      <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
};

export default ItemsGridView;

import React from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Package, Plus, Minus, Check, Building2 } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { resolveStorageUrl, handleStorageImageError } from '@/lib/r2Storage';

const WithdrawalItemCard = React.memo(({
  item,
  cartItem,
  cartQuantityTotal,
  onAddToCart,
  onUpdateQuantity,
  onOpenLocationBreakdown
}) => {
  const { t } = useTranslation();
  const availableStock = item.balance !== undefined ? item.balance : Infinity;
  const totalSys = item.totalSystemBalance !== undefined ? item.totalSystemBalance : availableStock;
  const isOutOfStock = availableStock <= 0;
  const hasStockInOtherWarehouse = isOutOfStock && totalSys > 0;
  const isLowStock = availableStock > 0 && availableStock <= 5;
  const completelyEmpty = isOutOfStock && totalSys <= 0;

  const isInCart = Boolean(cartItem);
  // The card operates on the item's first cart line, while the badge reports the
  // total requested across every source warehouse.
  const activeLine = cartItem;
  const cartQuantity = cartQuantityTotal ?? (activeLine?.quantity || 0);
  const activeQuantity = activeLine?.quantity || 0;
  const activeLineAvailable = activeLine?.balance !== undefined ? activeLine.balance : availableStock;
  const cartLineKey = activeLine?.cartKey || item.id;

  return (
    <Card
      className={`p-3.5 rounded-xl bg-card border shadow-xs transition-colors flex flex-col justify-between relative overflow-hidden group select-none ${
        isInCart
          ? 'ring-2 ring-primary border-primary/50 bg-primary/5 shadow-xs'
          : completelyEmpty
            ? 'opacity-40 bg-muted/20 border-border/40'
            : 'hover:border-border/80 border-border shadow-xs'
      }`}
    >
      {/* Top Left: In-Cart Ribbon Indicator */}
      {isInCart && (
        <div className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-primary text-primary-foreground shadow-xs flex items-center gap-1">
          <Check className="w-3 h-3 stroke-[2.5]" />
          <span>{cartQuantity} {t('withdrawals.inCart', 'in cart')}</span>
        </div>
      )}

      <div className="space-y-2.5">
        {/* Product Image & Stock Badge Overlay */}
        <div className="relative">
          <button
            type="button"
            disabled={completelyEmpty}
            onClick={() => {
              if (isOutOfStock && hasStockInOtherWarehouse) {
                onOpenLocationBreakdown(item);
              } else if (!completelyEmpty && !isOutOfStock) {
                onAddToCart(item);
              }
            }}
            aria-label={
              isOutOfStock && hasStockInOtherWarehouse
                ? `${item.name} — ${t('withdrawals.viewOtherLocations', 'View Other Locations')}`
                : `${item.name} — ${t('withdrawals.addToRequest', 'Add to Request')}`
            }
            className={`w-full text-left space-y-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
              completelyEmpty ? 'cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            <div className="aspect-square bg-muted/30 dark:bg-muted/10 rounded-lg flex items-center justify-center p-3 relative overflow-hidden border border-border group-hover:border-border/80 transition-colors">
              {item.image_url ? (
                <img
                  src={resolveStorageUrl(item.image_url)}
                  alt={item.name}
                  className="object-contain w-full h-full"
                  loading="lazy"
                  onError={(e) => handleStorageImageError(e, item.image_url)}
                />
              ) : (
                <Package className="w-10 h-10 text-muted-foreground/30 stroke-[1.5]" aria-hidden="true" />
              )}
            </div>

            {/* Item Information */}
            <div>
              <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-1">
                <span className="truncate max-w-[120px]">{item.sku && item.sku !== '-' ? item.sku : t('items.noSku', 'NO SKU')}</span>
                {item.model && item.model !== '-' && (
                  <span className="text-indigo-600 dark:text-indigo-400 font-semibold truncate max-w-[100px]">
                    {item.model}
                  </span>
                )}
              </div>
              <h3 className="font-bold text-xs line-clamp-2 leading-snug text-foreground group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                {item.name}
              </h3>
            </div>
          </button>

          {/* Stock Level Badge (sibling button to avoid nested interactive elements) */}
          {item.balance !== undefined && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (hasStockInOtherWarehouse || totalSys > 0) {
                  onOpenLocationBreakdown(item);
                }
              }}
              title={t('withdrawals.viewLocationBreakdown', 'Click to view location breakdown')}
              className={`absolute top-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium tabular-nums shadow-2xs transition-colors cursor-pointer ${
                isLowStock
                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/20'
                  : availableStock > 0
                    ? 'bg-background/90 text-foreground border border-border/80 hover:bg-background'
                    : hasStockInOtherWarehouse
                      ? 'bg-muted/80 text-muted-foreground border border-border/60 hover:bg-muted'
                      : 'bg-muted/60 text-muted-foreground/60 border border-border/40'
              }`}
            >
              {isLowStock
                ? t('common.lowStockCount', { count: availableStock, defaultValue: `Low (${availableStock})` })
                : availableStock > 0
                  ? t('withdrawals.stockCount', { count: availableStock, unit: item.unit || '', defaultValue: `Stock: ${availableStock} ${item.unit || ''}` })
                  : hasStockInOtherWarehouse
                    ? t('withdrawals.otherCount', { count: totalSys, defaultValue: `Other (${totalSys})` })
                    : t('common.outOfStock', 'Out of stock')}
            </button>
          )}
        </div>

        {/* Per-warehouse availability chips (multi-warehouse requisition) */}
        {item.warehouses?.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {item.warehouses.slice(0, 2).map((warehouse) => (
              <button
                key={warehouse.project_id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenLocationBreakdown(item);
                }}
                title={t('withdrawals.viewLocationBreakdown', 'Click to view location breakdown')}
                className="inline-flex items-center gap-1 max-w-full px-1.5 py-0.5 rounded-md bg-muted/60 border border-border/50 text-[10px] font-semibold text-muted-foreground hover:text-foreground hover:border-indigo-500/40 transition-colors cursor-pointer"
              >
                <Building2 className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate max-w-[84px]">{warehouse.warehouse_name || warehouse.project_name || t('common.location', 'Location')}</span>
                <span className="font-mono text-emerald-600 dark:text-emerald-400">{warehouse.balance}</span>
              </button>
            ))}
            {item.warehouses.length > 2 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenLocationBreakdown(item);
                }}
                className="px-1.5 py-0.5 rounded-md bg-indigo-500/10 border border-indigo-500/20 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 transition-colors cursor-pointer"
              >
                +{item.warehouses.length - 2}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Footer Controls & Stepper */}
      <div className="mt-3 pt-2.5 border-t border-border/40 space-y-2">
        <div className="flex items-center justify-between text-[11px] text-muted-foreground font-medium">
          <span>{t('common.unit', 'Unit')}: <strong className="text-foreground">{item.unit || t('common.defaultUnit', 'pcs')}</strong></span>
          {hasStockInOtherWarehouse && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenLocationBreakdown(item);
              }}
              className="text-[10px] text-blue-600 dark:text-blue-400 font-semibold flex items-center gap-0.5 hover:underline cursor-pointer"
            >
              <Building2 className="w-3 h-3" /> {t('withdrawals.otherLocations', 'Other Locations')}
            </button>
          )}
        </div>

        {/* Action Button or In-Card Stepper */}
        {isInCart ? (
          <div className="flex items-center justify-between bg-muted/60 dark:bg-muted/30 border border-border rounded-lg p-1 shadow-2xs">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`- ${item.name}`}
              onClick={() => onUpdateQuantity(cartLineKey, -1)}
              className="h-11 sm:h-9 w-9 min-h-[36px] min-w-[36px] sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0 rounded-md hover:bg-background text-foreground shrink-0 cursor-pointer flex items-center justify-center"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
            
            <span className="font-mono text-xs font-bold text-foreground px-2">
              {activeQuantity} {item.unit || t('common.defaultUnit', 'pcs')}
            </span>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`+ ${item.name}`}
              disabled={activeQuantity >= activeLineAvailable}
              onClick={() => onUpdateQuantity(cartLineKey, 1)}
              className="h-11 sm:h-9 w-9 min-h-[36px] min-w-[36px] sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0 rounded-md hover:bg-background text-foreground shrink-0 disabled:opacity-30 cursor-pointer flex items-center justify-center"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            disabled={completelyEmpty || (isOutOfStock && !hasStockInOtherWarehouse)}
            onClick={() => {
              if (isOutOfStock && hasStockInOtherWarehouse) {
                onOpenLocationBreakdown(item);
              } else {
                onAddToCart(item);
              }
            }}
            className={`w-full h-11 sm:h-9 sm:h-8 min-h-[36px] sm:min-h-0 rounded-lg text-xs font-semibold gap-1.5 transition-all shadow-2xs cursor-pointer ${
              isOutOfStock && hasStockInOtherWarehouse
                ? 'bg-blue-600 hover:bg-blue-700 text-white'
                : completelyEmpty
                  ? 'bg-muted text-muted-foreground cursor-not-allowed'
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white'
            }`}
          >
            {isOutOfStock && hasStockInOtherWarehouse ? (
              <>
                <Building2 className="w-3.5 h-3.5" />
                <span>{t('withdrawals.viewOtherLocations', 'View Other Locations')}</span>
              </>
            ) : completelyEmpty ? (
              <span>{t('common.outOfStock', 'Out of Stock')}</span>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span>{t('withdrawals.addToRequest', 'Add to Request')}</span>
              </>
            )}
          </Button>
        )}
      </div>
    </Card>
  );
});

WithdrawalItemCard.displayName = 'WithdrawalItemCard';

export default WithdrawalItemCard;

import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { History, Building2, RefreshCw, ArrowRight, PackageCheck, Search, X, FileText, Hash } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { formatDateTime, formatShortDate } from '@/lib/i18n-format';
import StatusBadge from '@/components/ui/StatusBadge';
import { extractItemSerials } from '@/lib/stockInSerials';

export const ItemStockHistoryDialog = ({
  open,
  onOpenChange,
  selectedItem,
  loading = false,
  logs = [],
  stockInEntries = [],
  initialSearch = '',
}) => {
  const { t, lang } = useTranslation();
  const [activeTab, setActiveTab] = useState('stock_in');
  const [serialSearch, setSerialSearch] = useState('');

  useEffect(() => {
    if (!open) return;
    setSerialSearch(initialSearch || '');
  }, [open, initialSearch, selectedItem?.id]);

  useEffect(() => {
    if (!open || loading) return;
    if (stockInEntries.length > 0 || (initialSearch && initialSearch.trim())) {
      setActiveTab('stock_in');
    } else if (logs.length > 0) {
      setActiveTab('adjustments');
    } else {
      setActiveTab('stock_in');
    }
  }, [open, loading, stockInEntries.length, logs.length, initialSearch]);

  const normalizedStockInEntries = useMemo(
    () =>
      (Array.isArray(stockInEntries) ? stockInEntries : []).map((entry) => ({
        ...entry,
        serialNumbers: extractItemSerials(entry),
        order: entry.order || entry.stock_in_orders || null,
      })),
    [stockInEntries]
  );

  const totalSerialCount = useMemo(
    () => normalizedStockInEntries.reduce((sum, entry) => sum + entry.serialNumbers.length, 0),
    [normalizedStockInEntries]
  );

  const searchLower = serialSearch.trim().toLowerCase();

  const filteredStockInEntries = useMemo(() => {
    if (!searchLower) return normalizedStockInEntries;
    return normalizedStockInEntries.filter((entry) => {
      const order = entry.order || {};
      const projectName = order.projects?.name || '';
      const projectCode = order.projects?.project_code || '';
      const projectLocation = order.projects?.location || '';
      return (
        entry.serialNumbers.some((sn) => sn.toLowerCase().includes(searchLower)) ||
        (order.po_number && order.po_number.toLowerCase().includes(searchLower)) ||
        (order.supplier && order.supplier.toLowerCase().includes(searchLower)) ||
        projectName.toLowerCase().includes(searchLower) ||
        projectCode.toLowerCase().includes(searchLower) ||
        projectLocation.toLowerCase().includes(searchLower) ||
        (entry.notes && entry.notes.toLowerCase().includes(searchLower))
      );
    });
  }, [normalizedStockInEntries, searchLower]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[700px] rounded-xl border-border bg-card shadow-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold flex items-center gap-2 text-foreground">
            <History className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            <span>{t('items.dialogs.historyTitle')}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {t('items.dialogs.historyItem', { name: selectedItem?.name, sku: selectedItem?.sku || '-' })}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2 border-b border-border/60 pb-2">
          <Button
            type="button"
            variant={activeTab === 'stock_in' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('stock_in')}
            className="h-11 sm:h-9 rounded-lg text-xs gap-1.5 cursor-pointer"
          >
            <PackageCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('items.dialogs.stockInHistoryTab')}</span>
            <span className="px-1.5 py-0.5 rounded-full bg-background/20 font-mono text-[10px]">
              {normalizedStockInEntries.length}
            </span>
          </Button>
          <Button
            type="button"
            variant={activeTab === 'adjustments' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('adjustments')}
            className="h-11 sm:h-9 rounded-lg text-xs gap-1.5 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('items.dialogs.adjustmentsTab')}</span>
            <span className="px-1.5 py-0.5 rounded-full bg-background/20 font-mono text-[10px]">
              {logs.length}
            </span>
          </Button>
          {totalSerialCount > 0 && (
            <span className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-md bg-primary/10 text-primary text-[11px] font-mono font-semibold">
              <Hash className="w-3 h-3" aria-hidden="true" />
              {t('items.dialogs.serialCountBadge', { count: totalSerialCount })}
            </span>
          )}
        </div>

        {activeTab === 'stock_in' && !loading && normalizedStockInEntries.length > 0 && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <Input
              type="text"
              value={serialSearch}
              onChange={(e) => setSerialSearch(e.target.value)}
              placeholder={t('items.dialogs.searchSerialPlaceholder')}
              aria-label={t('items.dialogs.searchSerialPlaceholder')}
              className="h-11 sm:h-9 pl-8 pr-8 text-base sm:text-xs rounded-lg"
            />
            {serialSearch && (
              <button
                type="button"
                onClick={() => setSerialSearch('')}
                aria-label={t('common.clearSearch')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        <div className="py-1 space-y-3 max-h-[420px] overflow-y-auto pr-1">
          {loading ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-amber-600" aria-hidden="true" />
              <span>{t('items.dialogs.loadingHistory')}</span>
            </div>
          ) : activeTab === 'stock_in' ? (
            normalizedStockInEntries.length === 0 ? (
              <div className="p-6 rounded-lg border border-dashed border-border/80 text-center text-xs text-muted-foreground">
                <PackageCheck className="w-6 h-6 mx-auto mb-1 opacity-40" aria-hidden="true" />
                <span>{t('items.dialogs.noStockInHistory')}</span>
              </div>
            ) : filteredStockInEntries.length === 0 ? (
              <div className="p-6 rounded-lg border border-dashed border-border/80 text-center text-xs text-muted-foreground">
                <Search className="w-6 h-6 mx-auto mb-1 opacity-40" aria-hidden="true" />
                <span>{t('items.dialogs.noSerialMatch')}</span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredStockInEntries.map((entry) => {
                  const order = entry.order || {};
                  const proj = order.projects;
                  const projName = proj?.project_code
                    ? `${proj.project_code} — ${proj.name}`
                    : (proj?.name || t('items.dialogs.warehouse'));
                  const dateDisplay = order.received_date
                    ? formatShortDate(order.received_date, { lang, fallback: String(order.received_date) })
                    : formatDateTime(order.created_at || entry.created_at, { lang });

                  return (
                    <div
                      key={entry.id}
                      className="p-3 rounded-lg bg-muted/40 border border-border/60 text-xs space-y-2 hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-foreground inline-flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                            <span>{projName}</span>
                          </span>
                          {proj?.location && (
                            <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                              ({proj.location})
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded-md font-mono text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                            +{entry.quantity} {selectedItem?.unit || 'ชิ้น'}
                          </span>
                          {order.status && <StatusBadge status={order.status} size="sm" />}
                        </div>
                        <span className="text-xs text-muted-foreground font-mono shrink-0">
                          {dateDisplay}
                        </span>
                      </div>

                      {(order.supplier || order.po_number) && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                          {order.supplier && <span>{order.supplier}</span>}
                          {order.po_number && (
                            <span className="inline-flex items-center gap-1 font-mono text-foreground/80">
                              <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />
                              PO: {order.po_number}
                            </span>
                          )}
                        </div>
                      )}

                      {entry.serialNumbers.length > 0 && (
                        <div className="pt-1 border-t border-border/40 space-y-1.5">
                          <div className="text-[11px] font-semibold text-foreground/80">
                            {t('items.dialogs.serialCountBadge', { count: entry.serialNumbers.length })}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {entry.serialNumbers.map((sn, snIdx) => {
                              const isMatch = Boolean(searchLower && sn.toLowerCase().includes(searchLower));
                              return (
                                <span
                                  key={`${entry.id}-sn-${snIdx}`}
                                  className={`inline-flex items-center px-2 py-0.5 rounded font-mono text-[11px] break-all border ${
                                    isMatch
                                      ? 'bg-amber-500/20 text-amber-900 dark:text-amber-200 border-amber-500/50 font-bold'
                                      : 'bg-background text-foreground border-border/70'
                                  }`}
                                >
                                  {sn}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : logs.length === 0 ? (
            <div className="p-6 rounded-lg border border-dashed border-border/80 text-center text-xs text-muted-foreground">
              <History className="w-6 h-6 mx-auto mb-1 opacity-40" aria-hidden="true" />
              <span>{t('items.dialogs.noHistory')}</span>
            </div>
          ) : (
            <div className="space-y-2">
              {logs.map((log) => {
                const projName = log.projects?.project_code
                  ? `${log.projects.project_code} — ${log.projects.name}`
                  : (log.projects?.name || 'Warehouse');
                return (
                  <div
                    key={log.id}
                    className="p-3 rounded-lg bg-muted/40 border border-border/60 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-muted/60 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-foreground flex items-center gap-1">
                          <Building2 className="w-3 h-3 text-primary" aria-hidden="true" />
                          {projName}
                        </span>
                        <span className="text-muted-foreground font-mono text-xs inline-flex items-center gap-1">
                          {log.previous_quantity}
                          <ArrowRight className="w-3 h-3 text-muted-foreground shrink-0" aria-hidden="true" />
                          <strong className="text-foreground font-bold">{log.new_quantity}</strong>
                        </span>
                        <span className={`px-1.5 py-0.5 rounded-md font-mono text-xs font-semibold ${
                          log.difference > 0
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                            : log.difference < 0
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                            : 'bg-muted text-muted-foreground'
                        }`}>
                          {log.difference > 0 ? `+${log.difference}` : log.difference} {selectedItem?.unit || 'ชิ้น'}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {t('items.dialogs.reason')} <span className="text-foreground font-medium">&quot;{log.reason}&quot;</span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {t('items.dialogs.by')} {log.profiles?.full_name || t('items.dialogs.staff')}
                      </div>
                    </div>

                    <div className="text-xs text-muted-foreground font-mono self-end sm:self-auto shrink-0">
                      {formatDateTime(log.created_at, { lang })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="border-t border-border/40 pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="rounded-lg text-xs cursor-pointer"
          >
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

import { useState } from 'react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Card } from '@/components/ui/card';
import { ArrowUpDown, ArrowUp, ArrowDown, Building2 } from 'lucide-react';
import ReportEmptyState from './ReportEmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/i18n';
import StatusBadge from '@/components/ui/StatusBadge';
import { extractItemSerials } from '@/lib/stockInSerials';

const MAX_VISIBLE_SERIALS = 5;

const ReportDataTable = ({
  activeTab,
  reportData = [],
  sortConfig = { key: '', direction: '' },
  onSort,
  onResetFilters,
  loading = false
}) => {
  const { t, i18n } = useTranslation();
  const [expandedSerialRows, setExpandedSerialRows] = useState({});

  const toggleSerialRow = (rowKey) => {
    setExpandedSerialRows((prev) => ({ ...prev, [rowKey]: !prev[rowKey] }));
  };

  const getAriaSort = (key) => {
    if (sortConfig.key !== key) return 'none';
    return sortConfig.direction === 'asc' ? 'ascending' : 'descending';
  };

  const renderSortIcon = (key) => {
    if (sortConfig.key !== key) {
      return <ArrowUpDown className="w-3 h-3 shrink-0 opacity-40 group-hover:opacity-100 transition-opacity" aria-hidden="true" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 shrink-0 text-primary" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 shrink-0 text-primary" aria-hidden="true" />
    );
  };

  if (loading) {
    return (
      <Card className="border border-border/60 overflow-hidden shadow-xs" role="status" aria-live="polite">
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <Skeleton className="h-6 w-48 rounded-lg" />
            <Skeleton className="h-6 w-24 rounded-lg" />
          </div>
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-xl" />
          ))}
        </div>
      </Card>
    );
  }

  if (reportData.length === 0) {
    return <ReportEmptyState onResetFilters={onResetFilters} />;
  }

  return (
    <Card className="border border-border/60 overflow-hidden shadow-xs">
      <div className="overflow-x-auto max-h-[600px] relative">
        <Table>
          <TableHeader className="bg-muted/80 backdrop-blur sticky top-0 z-10 whitespace-nowrap shadow-xs">
            {activeTab === 'stock_in' && (
              <TableRow className="hover:bg-transparent border-b border-border">
                <TableHead className="w-[130px]" aria-sort={getAriaSort('received_date')}>
                  <button
                    type="button"
                    onClick={() => onSort('received_date')}
                    className="flex items-center gap-1.5 font-bold text-xs text-foreground group"
                  >
                    <span>{t('reports.table.receivedDate')}</span>
                    {renderSortIcon('received_date')}
                  </button>
                </TableHead>

                <TableHead aria-sort={getAriaSort('projects.name')}>
                  <button
                    type="button"
                    onClick={() => onSort('projects.name')}
                    className="flex items-center gap-1.5 font-bold text-xs text-foreground group"
                  >
                    <span>{t('reports.table.project')}</span>
                    {renderSortIcon('projects.name')}
                  </button>
                </TableHead>

                <TableHead aria-sort={getAriaSort('items.name')}>
                  <button
                    type="button"
                    onClick={() => onSort('items.name')}
                    className="flex items-center gap-1.5 font-bold text-xs text-foreground group"
                  >
                    <span>{t('reports.table.itemModel')}</span>
                    {renderSortIcon('items.name')}
                  </button>
                </TableHead>

                <TableHead className="font-bold text-xs text-foreground min-w-[220px]">
                  {t('reports.table.serialNumbers')}
                </TableHead>

                <TableHead className="font-bold text-xs text-foreground">{t('reports.table.supplier')}</TableHead>
                <TableHead className="font-bold text-xs text-foreground">{t('reports.table.poNumber')}</TableHead>

                <TableHead className="text-right w-[140px]" aria-sort={getAriaSort('quantity')}>
                  <button
                    type="button"
                    onClick={() => onSort('quantity')}
                    className="flex items-center justify-end gap-1.5 font-bold text-xs text-foreground group w-full"
                  >
                    <span>{t('reports.table.stockInQty')}</span>
                    {renderSortIcon('quantity')}
                  </button>
                </TableHead>
              </TableRow>
            )}

            {activeTab === 'withdrawals' && (
              <TableRow className="hover:bg-transparent border-b border-border">
                <TableHead className="w-[120px]" aria-sort={getAriaSort('requested_at')}>
                  <button
                    type="button"
                    onClick={() => onSort('requested_at')}
                    className="flex items-center gap-1.5 font-bold text-xs text-foreground group"
                  >
                    <span>{t('reports.table.requestedDate')}</span>
                    {renderSortIcon('requested_at')}
                  </button>
                </TableHead>

                <TableHead aria-sort={getAriaSort('projects.name')}>
                  <button
                    type="button"
                    onClick={() => onSort('projects.name')}
                    className="flex items-center gap-1.5 font-bold text-xs text-foreground group"
                  >
                    <span>{t('reports.table.project')}</span>
                    {renderSortIcon('projects.name')}
                  </button>
                </TableHead>

                <TableHead aria-sort={getAriaSort('items.name')}>
                  <button
                    type="button"
                    onClick={() => onSort('items.name')}
                    className="flex items-center gap-1.5 font-bold text-xs text-foreground group"
                  >
                    <span>{t('reports.table.itemName')}</span>
                    {renderSortIcon('items.name')}
                  </button>
                </TableHead>

                <TableHead className="font-bold text-xs text-foreground">{t('reports.table.source')}</TableHead>

                <TableHead className="font-bold text-xs text-foreground">{t('reports.table.reference')}</TableHead>

                <TableHead className="font-bold text-xs text-foreground">{t('reports.table.requester')}</TableHead>

                <TableHead className="text-center font-bold text-xs text-foreground w-[150px]">
                  {t('reports.table.status')}
                </TableHead>

                <TableHead className="text-center font-bold text-xs text-foreground">
                  {t('reports.table.requested')}
                </TableHead>

                <TableHead className="text-center font-bold text-xs text-emerald-700 dark:text-emerald-400">
                  {t('reports.table.stockDeducted')}
                </TableHead>

                <TableHead className="text-center font-bold text-xs text-amber-700 dark:text-amber-400">
                  {t('reports.table.shortage')}
                </TableHead>
              </TableRow>
            )}

            {activeTab === 'balance' && (
              <TableRow className="hover:bg-transparent border-b border-border">
                <TableHead aria-sort={getAriaSort('project_name')}>
                  <button
                    type="button"
                    onClick={() => onSort('project_name')}
                    className="flex items-center gap-1.5 font-bold text-xs text-foreground group"
                  >
                    <span>{t('reports.table.project')}</span>
                    {renderSortIcon('project_name')}
                  </button>
                </TableHead>

                <TableHead aria-sort={getAriaSort('item_name')}>
                  <button
                    type="button"
                    onClick={() => onSort('item_name')}
                    className="flex items-center gap-1.5 font-bold text-xs text-foreground group"
                  >
                    <span>{t('reports.table.itemName')}</span>
                    {renderSortIcon('item_name')}
                  </button>
                </TableHead>

                <TableHead className="text-right" aria-sort={getAriaSort('total_in')}>
                  <button
                    type="button"
                    onClick={() => onSort('total_in')}
                    className="flex items-center justify-end gap-1.5 font-bold text-xs text-emerald-700 dark:text-emerald-400 group w-full"
                  >
                    <span>{t('reports.table.totalIn')}</span>
                    {renderSortIcon('total_in')}
                  </button>
                </TableHead>

                <TableHead className="text-right" aria-sort={getAriaSort('total_out')}>
                  <button
                    type="button"
                    onClick={() => onSort('total_out')}
                    className="flex items-center justify-end gap-1.5 font-bold text-xs text-amber-700 dark:text-amber-400 group w-full"
                  >
                    <span>{t('reports.table.totalOut')}</span>
                    {renderSortIcon('total_out')}
                  </button>
                </TableHead>

                <TableHead className="text-right" aria-sort={getAriaSort('balance')}>
                  <button
                    type="button"
                    onClick={() => onSort('balance')}
                    className="flex items-center justify-end gap-1.5 font-bold text-xs text-foreground group w-full"
                  >
                    <span>{t('reports.table.currentBalance')}</span>
                    {renderSortIcon('balance')}
                  </button>
                </TableHead>
              </TableRow>
            )}
          </TableHeader>

          <TableBody className="text-xs divide-y divide-border/40">
            {reportData.map((row, i) => (
              <TableRow key={row.id || `${row.project_id || ''}-${row.item_id || ''}-${row.sku || ''}-${i}`} className="hover:bg-muted/40 transition-colors">
                {/* Stock In View Rows */}
                {activeTab === 'stock_in' && (
                  <>
                    <TableCell className="font-medium text-foreground whitespace-nowrap">
                      {row.received_date}
                    </TableCell>

                    <TableCell className="font-semibold text-foreground">
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-accent text-accent-foreground border border-border/50 text-xs font-bold">
                          {row.projects?.project_code ? `${row.projects.project_code} — ` : ''}
                          {row.projects?.name}
                        </span>
                        {row.projects?.location && (
                          <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold pl-1 flex items-center gap-1">
                            <Building2 className="w-3 h-3 shrink-0 inline" />
                            <span>{row.projects.location}</span>
                          </div>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="align-top">
                      <div className="font-medium text-foreground">{row.items?.name}</div>
                      {row.model && (
                        <span className="text-xs text-muted-foreground">
                          {t('reports.table.model', { model: row.model })}
                        </span>
                      )}
                    </TableCell>

                    <TableCell className="align-top min-w-[220px] max-w-[360px]">
                      {(() => {
                        const serials = extractItemSerials(row);
                        if (serials.length === 0) {
                          return <span className="text-muted-foreground">-</span>;
                        }
                        const rowKey = String(row.id || `${row.order_id || ''}-${i}`);
                        const isExpanded = Boolean(expandedSerialRows[rowKey]);
                        const visibleSerials = isExpanded ? serials : serials.slice(0, MAX_VISIBLE_SERIALS);
                        const hiddenCount = serials.length - visibleSerials.length;
                        return (
                          <div className="space-y-1">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-semibold">
                              S/N ({serials.length})
                            </span>
                            <div className="flex flex-wrap gap-1">
                              {visibleSerials.map((sn, snIdx) => (
                                <span
                                  key={`${row.id || i}-sn-${snIdx}`}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-muted border border-border/60 font-mono text-[11px] text-foreground break-all"
                                >
                                  {sn}
                                </span>
                              ))}
                              {hiddenCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => toggleSerialRow(rowKey)}
                                  className="inline-flex items-center px-2 py-0.5 rounded bg-primary/10 text-primary hover:bg-primary/20 border border-primary/20 font-semibold text-[11px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {t('reports.table.moreSerials', '+{{count}} more', { count: hiddenCount })}
                                </button>
                              )}
                              {isExpanded && serials.length > MAX_VISIBLE_SERIALS && (
                                <button
                                  type="button"
                                  onClick={() => toggleSerialRow(rowKey)}
                                  className="inline-flex items-center px-2 py-0.5 rounded bg-muted text-muted-foreground hover:text-foreground border border-border font-semibold text-[11px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                >
                                  {t('common.collapse', 'Collapse')}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </TableCell>

                    <TableCell className="align-top text-muted-foreground">{row.supplier || '-'}</TableCell>
                    <TableCell className="align-top text-muted-foreground font-mono">{row.po_number || '-'}</TableCell>

                    <TableCell className="align-top text-right font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      +{row.quantity?.toLocaleString()} {row.items?.unit}
                    </TableCell>
                  </>
                )}

                {/* Withdrawals View Rows */}
                {activeTab === 'withdrawals' && (
                  <>
                    <TableCell
                      className="font-medium text-foreground whitespace-nowrap"
                      title={row.source === 'checkout_consumed' ? t('reports.table.consumedDateTooltip') : undefined}
                    >
                      {row.requested_at ? new Date(row.requested_at).toLocaleDateString(i18n.language === 'th' ? 'th-TH' : 'en-US') : '—'}
                    </TableCell>

                    <TableCell className="font-semibold text-foreground">
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-accent text-accent-foreground border border-border/50 text-xs font-bold">
                          {row.projects?.project_code ? `${row.projects.project_code} — ` : ''}
                          {row.projects?.name}
                        </span>
                        {row.projects?.location && (
                          <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold pl-1 flex items-center gap-1">
                            <Building2 className="w-3 h-3 shrink-0 inline" />
                            <span>{row.projects.location}</span>
                          </div>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="font-medium text-foreground">{row.items?.name}</TableCell>

                    <TableCell>
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-bold ${
                        row.source === 'checkout_consumed'
                          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25'
                          : 'bg-muted text-muted-foreground border-border/50'
                      }`}>
                        {row.source === 'checkout_consumed'
                          ? t('reports.table.sourceCheckoutConsumed')
                          : t('reports.table.sourceWithdrawal')}
                      </span>
                    </TableCell>

                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {row.reference || '-'}
                    </TableCell>

                    <TableCell className="text-muted-foreground">{row.profiles?.full_name || '-'}</TableCell>

                    <TableCell className="text-center">
                      <StatusBadge
                        status={row.status}
                        has_shortage={row.has_shortage}
                        size="sm"
                      />
                    </TableCell>

                    <TableCell className="text-center font-semibold text-foreground">
                      {row.quantity} {row.items?.unit}
                    </TableCell>

                    <TableCell className="text-center font-bold text-emerald-700 dark:text-emerald-400">
                      {row.deducted_quantity} {row.items?.unit}
                    </TableCell>

                    <TableCell className="text-center font-bold text-amber-700 dark:text-amber-400 bg-amber-500/5">
                      {row.shortage_quantity > 0 ? `${row.shortage_quantity} ${row.items?.unit}` : '-'}
                    </TableCell>
                  </>
                )}

                {/* Stock Balance View Rows */}
                {activeTab === 'balance' && (
                  <>
                    <TableCell className="font-semibold text-foreground">
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-accent text-accent-foreground border border-border/50 text-xs font-bold">
                          {row.projects?.project_code ? `${row.projects.project_code} — ` : ''}
                          {row.projects?.name || row.project_name}
                        </span>
                        {row.projects?.location && (
                          <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold pl-1 flex items-center gap-1">
                            <Building2 className="w-3 h-3 shrink-0 inline" />
                            <span>{row.projects.location}</span>
                          </div>
                        )}
                      </div>
                    </TableCell>


                    <TableCell className="font-medium text-foreground">{row.item_name}</TableCell>

                    <TableCell className="text-right font-semibold text-emerald-700 dark:text-emerald-400">
                      +{row.total_in?.toLocaleString()}
                    </TableCell>

                    <TableCell className="text-right font-semibold text-amber-700 dark:text-amber-400">
                      -{row.total_out?.toLocaleString()}
                    </TableCell>

                    <TableCell className="text-right font-bold text-foreground">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs ${
                          row.balance <= 0
                            ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-bold border border-rose-200 dark:border-rose-800'
                            : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-bold'
                        }`}
                      >
                        {row.balance?.toLocaleString()} {row.unit}
                      </span>
                    </TableCell>
                  </>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
};

export default ReportDataTable;

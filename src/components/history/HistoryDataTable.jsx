import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { FileText, Eye, ArrowUpDown, ArrowUp, ArrowDown, Building2 } from 'lucide-react';
import { format } from 'date-fns';
import { useTranslation } from '@/i18n';
import StatusBadge from '@/components/ui/StatusBadge';

export { StatusBadge };

const HistoryDataTable = ({
  data = [],
  sortField,
  sortDirection,
  onSort,
  onViewDetails,
  onDownloadPDF
}) => {
  const { t } = useTranslation();

  const getAriaSort = (field) => {
    if (sortField !== field) return 'none';
    return sortDirection === 'asc' ? 'ascending' : 'descending';
  };

  const renderSortIcon = (field) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 shrink-0 text-muted-foreground opacity-50" aria-hidden="true" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 shrink-0 text-primary" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 shrink-0 text-primary" aria-hidden="true" />
    );
  };

  const renderSortHeader = (label, field, alignCenter = false) => (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={`flex items-center gap-1 text-xs font-bold text-foreground hover:text-primary transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm ${
        alignCenter ? 'justify-center mx-auto' : ''
      }`}
    >
      <span>{label}</span>
      {renderSortIcon(field)}
    </button>
  );

  return (
    <Card className="overflow-hidden border border-border/60 shadow-xs rounded-2xl">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader className="bg-muted/40 backdrop-blur border-b border-border/50">
            <TableRow>
              <TableHead className="w-[110px] font-bold text-xs">{t('history.tableHeaders.orderNo', 'Order #')}</TableHead>
              <TableHead className="w-[140px] text-xs" aria-sort={getAriaSort('last_updated')}>
                {renderSortHeader(t('history.lastUpdated', 'Last Updated'), 'last_updated')}
              </TableHead>
              <TableHead className="min-w-[180px] text-xs" aria-sort={getAriaSort('project')}>
                {renderSortHeader(t('history.tableHeaders.project', 'Project'), 'project')}
              </TableHead>
              <TableHead className="min-w-[130px] text-xs" aria-sort={getAriaSort('requester')}>
                {renderSortHeader(t('history.tableHeaders.requester', 'Requester'), 'requester')}
              </TableHead>
              <TableHead className="min-w-[200px] text-xs">{t('history.tableHeaders.itemsCount', 'Items')}</TableHead>
              <TableHead className="w-[100px] text-center text-xs">{t('history.tableHeaders.totalQty', 'Total Qty')}</TableHead>
              <TableHead className="w-[170px] text-center text-xs" aria-sort={getAriaSort('status')}>
                {renderSortHeader(t('common.status', 'Status'), 'status', true)}
              </TableHead>
              <TableHead className="w-[140px] text-right text-xs font-bold">{t('common.actions', 'Actions')}</TableHead>
            </TableRow>
          </TableHeader>

          <TableBody>
            {data.map((order) => {
              const items = order.withdrawal_items || [];
              const firstItem = items[0];
              const totalItemsCount = items.length;
              const totalQuantitySum = items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
              const displayDate = order.completed_at || order.approved_at || order.requested_at;

              return (
                <TableRow key={order.id} className="hover:bg-muted/30 transition-colors group">
                  {/* Order ID */}
                  <TableCell className="font-mono font-bold text-xs text-primary">
                    #{order.id?.slice(0, 8)}
                  </TableCell>

                  {/* Timestamp (matches sorted last_updated column) */}
                  <TableCell className="text-muted-foreground text-xs whitespace-nowrap tabular-nums">
                    {displayDate ? format(new Date(displayDate), 'dd/MM/yy HH:mm') : '—'}
                  </TableCell>

                  {/* Project */}
                  <TableCell>
                    <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                      <Building2 className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                      <span className="truncate max-w-[220px]">
                        {order.projects?.project_code ? (
                          <strong className="text-primary mr-1">
                            [{order.projects.project_code}]
                          </strong>
                        ) : null}
                        {order.projects?.name || '—'}
                      </span>
                    </div>
                  </TableCell>

                  {/* Requester */}
                  <TableCell className="text-xs font-medium text-foreground whitespace-nowrap">
                    {order.profiles?.full_name || '—'}
                  </TableCell>

                  {/* Items summary */}
                  <TableCell className="text-xs">
                    {firstItem ? (
                      <div className="space-y-1">
                        <div className="font-medium text-foreground line-clamp-1">
                          {firstItem.items?.name || t('dashboard.item', 'Item')}
                        </div>
                        <div className="text-[11px] text-muted-foreground flex items-center gap-2">
                          <span>{t('withdrawals.requested', 'Requested')}: {firstItem.quantity} {firstItem.items?.unit || ''}</span>
                          {firstItem.shortage_quantity > 0 && (
                            <span className="text-amber-600 dark:text-amber-400 font-bold">
                              ({t('history.shortage', 'Shortage')}: {firstItem.shortage_quantity})
                            </span>
                          )}
                        </div>
                        {totalItemsCount > 1 && (
                          <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                            {t('history.moreItems', {
                              count: totalItemsCount - 1,
                              defaultValue: `+${totalItemsCount - 1} more items`
                            })}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>

                  {/* Total Quantity */}
                  <TableCell className="text-center font-bold text-xs text-foreground tabular-nums">
                    {totalQuantitySum.toLocaleString()}
                  </TableCell>

                  {/* Status Badge */}
                  <TableCell className="text-center">
                    <StatusBadge
                      status={order.status}
                      has_shortage={order.has_shortage}
                      is_shortage_override={order.is_shortage_override}
                    />
                  </TableCell>

                  {/* Actions */}
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onViewDetails(order)}
                        aria-label={`${t('history.viewDetails', 'View Details')} #${order.id?.slice(0, 8)}`}
                        className="h-11 sm:h-8 px-2.5 rounded-lg text-xs font-semibold hover:bg-accent border-border cursor-pointer gap-1"
                        title={t('history.viewDetails', 'View Details')}
                      >
                        <Eye className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                        <span className="hidden xl:inline">{t('history.details', 'Details')}</span>
                      </Button>

                      {(order.status === 'approved' || order.status === 'completed') && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onDownloadPDF(order)}
                          aria-label={`${t('history.downloadPdf', 'Download PDF')} #${order.id?.slice(0, 8)}`}
                          className="h-11 sm:h-8 px-2.5 rounded-lg text-xs font-semibold text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-900/60 hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer gap-1"
                          title={t('history.printPdf', 'Print / Download PDF')}
                        >
                          <FileText className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                          <span>{t('history.pdf', 'PDF')}</span>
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
};

export default HistoryDataTable;

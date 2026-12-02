import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  ChevronLeft,
  ChevronRight,
  Paperclip,
  Pencil,
  Printer,
  RotateCcw,
  SearchX,
} from 'lucide-react';
import { useTranslation } from '@/i18n';
import { formatI18nDate } from '@/lib/i18n-format';
import {
  getStockInWarehouseName,
  normalizeAttachmentsPayload,
} from '@/lib/stockInSubmission';

const STATUS_STYLE_MAP = {
  completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  pending_approval: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  draft: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  rejected: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
};

export const StockInTable = ({
  orders = [],
  loading = false,
  hasActiveFilters = false,
  onResetFilters,
  onViewOrder,
  onEditDraft,
  canEditDraftOrder,
  onPrintPdf,
  printingOrderId = null,
  currentPage = 1,
  totalPages = 1,
  totalCount = 0,
  onPageChange,
}) => {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden rounded-xl bg-card border border-border shadow-xs">
        <div className="overflow-x-auto">
          <Table aria-label={t('stockIn.title', 'รายการรับเข้าพัสดุ')}>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>{t('stockIn.receivedDate')}</TableHead>
                <TableHead>{t('stockIn.destinationWarehouse')}</TableHead>
                <TableHead>{t('stockIn.status')}</TableHead>
                <TableHead>{t('stockIn.receivedBy')}</TableHead>
                <TableHead className="text-right">{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-12 text-muted-foreground">
                    {t('common.loading')}
                  </TableCell>
                </TableRow>
              ) : orders.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-12">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <SearchX className="w-10 h-10 text-muted-foreground/40 stroke-1" />
                      <p className="text-sm font-semibold text-foreground">
                        {hasActiveFilters
                          ? t('stockIn.noOrdersFoundSearch', 'ไม่พบใบรับเข้าพัสดุที่ตรงกับคำค้นหา')
                          : t('common.noData')}
                      </p>
                      {hasActiveFilters && (
                        <>
                          <p className="text-xs text-muted-foreground max-w-sm">
                            {t('stockIn.noOrdersFoundDesc', 'ลองตรวจสอบตัวสะกดหรือค้นหาด้วยคำอื่น')}
                          </p>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={onResetFilters}
                            className="mt-2 h-8 text-xs rounded-lg gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{t('stockIn.clearSearch', 'ล้างคำค้นหา')}</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                orders.map((order) => {
                  const status = order.status || 'completed';
                  const statusStyle = STATUS_STYLE_MAP[status] || STATUS_STYLE_MAP.completed;
                  const attachments = normalizeAttachmentsPayload(order.attachment_urls || []);
                  const isPrinting = printingOrderId === order.id;
                  const showEditDraft =
                    status === 'draft' &&
                    typeof onEditDraft === 'function' &&
                    (typeof canEditDraftOrder === 'function' ? canEditDraftOrder(order) : true);

                  return (
                    <TableRow key={order.id} className="hover:bg-muted/20">
                      <TableCell className="text-muted-foreground font-mono whitespace-nowrap">
                        <div>{formatI18nDate(order.created_at, 'dd/MM/yyyy HH:mm')}</div>
                        {order.po_number && (
                          <div className="text-[11px] text-foreground/80 font-semibold mt-0.5">
                            PO: {order.po_number}
                          </div>
                        )}
                      </TableCell>

                      <TableCell className="font-medium">
                        <div>
                          {order.projects?.project_code ? (
                            <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold mr-1.5">
                              [{order.projects.project_code}]
                            </span>
                          ) : null}
                          {getStockInWarehouseName(order.projects) || '-'}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap mt-1">
                          {order.supplier && (
                            <span className="text-[11px] text-muted-foreground">
                              {order.supplier}
                            </span>
                          )}
                          {attachments.length > 0 && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20">
                              <Paperclip className="w-3 h-3" />
                              <span>{attachments.length}</span>
                            </span>
                          )}
                        </div>

                        {order.matched_items_snippet && (
                          <div className="mt-1 flex items-center gap-1.5">
                            <span
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-muted text-foreground border border-border/60 max-w-md truncate"
                              title={order.matched_items_snippet}
                            >
                              {t('stockIn.matchedItem', 'พบพัสดุ')}: {order.matched_items_snippet}
                            </span>
                          </div>
                        )}
                      </TableCell>

                      <TableCell className="whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusStyle}`}
                        >
                          {t(`stockIn.workflow.status.${status}`, status)}
                        </span>
                      </TableCell>

                      <TableCell className="whitespace-nowrap">
                        {order.profiles?.full_name || t('common.admin', 'Admin')}
                      </TableCell>

                      <TableCell className="text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {showEditDraft && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => onEditDraft(order)}
                              aria-label={t('stockIn.workflow.editDraft')}
                              className="h-8 min-h-[44px] sm:min-h-8 px-2.5 rounded-lg border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 gap-1.5 text-xs font-medium cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('stockIn.workflow.editDraft')}</span>
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            disabled={isPrinting}
                            onClick={() => onPrintPdf?.(order)}
                            aria-label={t('stockIn.workflow.printPdf')}
                            title={t('stockIn.workflow.printPdf')}
                            className="h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 rounded-lg border-border hover:bg-accent cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => onViewOrder?.(order)}
                            className="cursor-pointer rounded-lg hover:bg-accent min-h-[44px] sm:min-h-8"
                          >
                            {t('stockIn.viewDetails', 'View Details')}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {totalCount > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-card rounded-xl border border-border shadow-xs text-xs text-muted-foreground select-none">
          <div className="flex items-center gap-2">
            <span>
              {t('stockIn.totalRecords', 'รายการทั้งหมด')}:{' '}
              <strong className="text-foreground font-mono">{totalCount.toLocaleString()}</strong>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 rounded-lg border-border text-foreground hover:bg-accent disabled:opacity-30 cursor-pointer shadow-xs flex items-center justify-center"
              onClick={() => onPageChange?.(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1 || loading}
              aria-label={t('common.previous', 'ก่อนหน้า')}
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>

            <div className="flex items-center gap-1.5 font-medium text-foreground">
              <span>{t('items.pagination.page', 'Page')}</span>
              <span className="px-2 py-0.5 rounded bg-muted font-mono font-bold border border-border">
                {currentPage}
              </span>
              <span>{t('items.pagination.of', 'of')}</span>
              <span className="font-mono">{totalPages}</span>
            </div>

            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 rounded-lg border-border text-foreground hover:bg-accent disabled:opacity-30 cursor-pointer shadow-xs flex items-center justify-center"
              onClick={() => onPageChange?.(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage >= totalPages || loading}
              aria-label={t('common.next', 'ถัดไป')}
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

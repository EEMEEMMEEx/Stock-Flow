import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  CornerDownRight,
  ExternalLink,
  FileText,
  Package,
  Paperclip,
  Pencil,
  Printer,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import { useTranslation } from '@/i18n';
import { formatI18nDate } from '@/lib/i18n-format';
import { resolveStorageUrl } from '@/lib/r2Storage';
import {
  getStockInWarehouseName,
  normalizeAttachmentsPayload,
} from '@/lib/stockInSubmission';
import { extractItemSerials } from '@/lib/stockInSerials';

const STATUS_BADGE_MAP = {
  completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  pending_approval: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  draft: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  rejected: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
};

export const StockInOrderDetailModal = ({
  selectedOrder,
  orderDetails = [],
  onClose,
  canApprove = false,
  canReject = false,
  canSubmitDraft = false,
  canEditDraft = false,
  workflowBusy = false,
  onEditDraft,
  onSubmitDraftForApproval,
  onApproveOrder,
  onRejectOrder,
  onPrintPdf,
  isPrintingPdf = false,
}) => {
  const { t } = useTranslation();
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const status = selectedOrder?.status || 'completed';
  const statusBadgeClass = STATUS_BADGE_MAP[status] || STATUS_BADGE_MAP.completed;
  const attachments = normalizeAttachmentsPayload(selectedOrder?.attachment_urls || []);

  const handleClose = () => {
    setShowRejectBox(false);
    setRejectReason('');
    onClose?.();
  };

  const handleConfirmReject = async () => {
    await onRejectOrder?.(selectedOrder.id, rejectReason);
    setShowRejectBox(false);
    setRejectReason('');
  };

  return (
    <Dialog open={!!selectedOrder} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col p-6 rounded-xl bg-card border border-border shadow-xl">
        <DialogHeader className="pb-3 border-b shrink-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <DialogTitle className="text-xl font-bold flex items-center gap-2 text-foreground">
              <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <ArrowDownToLine className="w-5 h-5" aria-hidden="true" />
              </div>
              <span>{t('stockIn.orderDetailsTitle')}</span>
            </DialogTitle>
            <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${statusBadgeClass}`}>
              {t(`stockIn.workflow.status.${status}`, status)}
            </span>
          </div>
          <DialogDescription className="sr-only">
            Stock receipt details, metadata summary, attachments, workflow actions, and item list
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-4 overflow-y-auto flex-1 pr-1">
          {status === 'rejected' && selectedOrder?.rejection_reason && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">{t('stockIn.workflow.rejectionReasonLabel')}: </span>
                <span>{selectedOrder.rejection_reason}</span>
              </div>
            </div>
          )}

          {(status === 'draft' || status === 'pending_approval') && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{t('stockIn.workflow.notPostedYetBanner')}</span>
            </div>
          )}

          {/* Metadata Summary Banner */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs bg-muted/30 p-4 rounded-xl border border-border">
            <div className="space-y-1">
              <span className="text-muted-foreground font-medium block">
                {t('stockIn.destinationWarehouse')}
              </span>
              <span className="font-bold text-sm text-foreground block">
                {selectedOrder?.projects?.project_code ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-mono mr-1">
                    [{selectedOrder.projects.project_code}]
                  </span>
                ) : ''}
                {getStockInWarehouseName(selectedOrder?.projects) || '-'}
              </span>
            </div>
            <div className="space-y-1">
              <span className="text-muted-foreground font-medium block">
                {t('stockIn.receivedBy')}
              </span>
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <div className="w-5 h-5 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center">
                  {(selectedOrder?.profiles?.full_name || 'A')[0].toUpperCase()}
                </div>
                {selectedOrder?.profiles?.full_name || t('common.admin', 'Admin')}
              </span>
            </div>
            <div className="space-y-1">
              <span className="text-muted-foreground font-medium block">
                {t('stockIn.receivedDate')}
              </span>
              <span className="font-semibold font-mono text-foreground block">
                {formatI18nDate(selectedOrder?.created_at, 'dd/MM/yyyy HH:mm')}
              </span>
            </div>

            {selectedOrder?.supplier && (
              <div className="space-y-1">
                <span className="text-muted-foreground font-medium block">
                  {t('stockIn.vendorSupplier')}
                </span>
                <span className="font-semibold text-foreground block">{selectedOrder.supplier}</span>
              </div>
            )}
            {selectedOrder?.po_number && (
              <div className="space-y-1">
                <span className="text-muted-foreground font-medium block">
                  {t('stockIn.poNumber')}
                </span>
                <span className="font-semibold font-mono text-foreground block">
                  {selectedOrder.po_number}
                </span>
              </div>
            )}
            {selectedOrder?.approved_at && (
              <div className="space-y-1">
                <span className="text-muted-foreground font-medium block">
                  {t('stockIn.workflow.approvedAtLabel')}
                </span>
                <span className="font-semibold text-foreground block">
                  {selectedOrder.approved_by_name ? `${selectedOrder.approved_by_name} · ` : ''}
                  {formatI18nDate(selectedOrder.approved_at, 'dd/MM/yyyy HH:mm')}
                </span>
              </div>
            )}
            {selectedOrder?.notes && (
              <div className="space-y-1 sm:col-span-3 pt-2 border-t border-border/50">
                <span className="text-muted-foreground font-medium block">{t('stockIn.notes')}</span>
                <span className="text-foreground block">{selectedOrder.notes}</span>
              </div>
            )}
          </div>

          {/* R2 Reference Attachments */}
          {attachments.length > 0 && (
            <div className="bg-muted/30 p-3.5 rounded-xl border border-border space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Paperclip className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>
                  {t('stockIn.attachments.title')} ({attachments.length})
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {attachments.map((att, idx) => (
                  <a
                    key={att.key || idx}
                    href={resolveStorageUrl(att.key)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs font-medium text-foreground hover:border-primary hover:text-primary transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span className="max-w-[220px] truncate">{att.name}</span>
                    <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Items Summary Header */}
          <div className="flex items-center justify-between pt-1">
            <h3 className="font-bold text-sm flex items-center gap-2 text-foreground">
              <Package className="w-4 h-4 text-emerald-500" aria-hidden="true" />
              <span>
                {t('stockIn.itemsToReceive')} ({orderDetails.length})
              </span>
            </h3>
            <span className="text-xs text-muted-foreground font-mono">
              {t('stockIn.totalUnits')}:{' '}
              {orderDetails.reduce((sum, item) => sum + (item.quantity || 0), 0)}{' '}
              {t('common.piece')}
            </span>
          </div>

          {/* Scrollable Items Table */}
          <div className="border border-border rounded-xl overflow-hidden shadow-xs max-h-[42vh] overflow-y-auto overflow-x-auto">
            <Table className="min-w-[650px]" aria-label="Stock Receipt Details Table">
              <TableHeader className="bg-muted/60 sticky top-0 z-10 backdrop-blur text-xs">
                <TableRow className="border-b">
                  <TableHead className="w-[9%] font-bold">{t('stockIn.csvImport.typeCol')}</TableHead>
                  <TableHead className="w-[30%] font-bold">{t('stockIn.csvImport.previewTable.itemName')}</TableHead>
                  <TableHead className="w-[14%] font-bold">{t('stockIn.csvImport.previewTable.model')}</TableHead>
                  <TableHead className="w-[8%] text-right font-bold">{t('stockIn.csvImport.previewTable.quantity')}</TableHead>
                  <TableHead className="w-[7%] font-bold">{t('stockIn.csvImport.previewTable.unit')}</TableHead>
                  <TableHead className="w-[32%] font-bold">S/N & Part No. / {t('stockIn.csvImport.fields.notes')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-xs">
                {orderDetails.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                      {t('common.noData')}
                    </TableCell>
                  </TableRow>
                ) : (
                  orderDetails.map((item) => {
                    const isChild = item.item_type === 'CHILD' || !!item.parent_sku;
                    const itemName =
                      item.items?.name && item.items.name !== item.items?.sku
                        ? item.items.name
                        : item.notes || item.items?.name || item.items?.sku || '-';
                    const serialList = extractItemSerials(item);
                    const hasSerialMismatch =
                      serialList.length > 0 && serialList.length !== (Number(item.quantity) || 0);

                    return (
                      <TableRow
                        key={item.id}
                        className={`transition-colors hover:bg-muted/40 ${isChild ? 'bg-muted/20' : ''}`}
                      >
                        <TableCell className="align-top">
                          <span
                            className={`inline-block text-[11px] font-mono font-medium px-1.5 py-0.5 rounded border ${
                              isChild
                                ? 'bg-muted text-muted-foreground border-border/60'
                                : 'bg-muted text-foreground border-border/80'
                            }`}
                          >
                            {item.item_type || (isChild ? 'CHILD' : 'PARENT')}
                          </span>
                        </TableCell>

                        <TableCell className={`align-top ${isChild ? 'pl-6' : ''}`}>
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {isChild && (
                                <CornerDownRight
                                  className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0 inline-block select-none"
                                  aria-hidden="true"
                                />
                              )}
                              {item.items?.sku && (
                                <span className="font-mono font-bold text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground border">
                                  [{item.items.sku}]
                                </span>
                              )}
                              <span className="font-semibold text-foreground">{itemName}</span>
                            </div>
                            {item.parent_sku && (
                              <div className="text-xs text-muted-foreground font-mono pl-4 flex items-center gap-1">
                                <CornerDownRight
                                  className="w-3 h-3 text-muted-foreground/70 shrink-0 inline-block select-none"
                                  aria-hidden="true"
                                />
                                <span>
                                  Parent SKU:{' '}
                                  <span className="font-semibold text-foreground/80">
                                    {item.parent_sku}
                                  </span>
                                </span>
                              </div>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="align-top font-medium text-foreground">
                          {item.model || item.items?.model || '-'}
                        </TableCell>

                        <TableCell className="align-top text-right font-bold text-emerald-600 dark:text-emerald-400 text-sm font-mono">
                          +{item.quantity}
                        </TableCell>

                        <TableCell className="align-top text-muted-foreground font-medium">
                          {item.items?.unit || t('common.defaultUnit', 'ชิ้น')}
                        </TableCell>

                        <TableCell className="align-top text-muted-foreground font-mono text-xs space-y-1.5">
                          {serialList.length > 0 && (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                    hasSerialMismatch
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                  }`}
                                >
                                  {t('stockIn.serials.summaryBadge', {
                                    count: serialList.length,
                                    quantity: Number(item.quantity) || 0,
                                  })}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {serialList.map((sn, snIdx) => (
                                  <span
                                    key={`${sn}-${snIdx}`}
                                    className="inline-block px-1.5 py-0.5 rounded bg-muted/80 text-foreground border border-border/70 text-[11px] font-mono break-all"
                                  >
                                    {sn}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                          {item.part_number && <div className="break-words">PN: {item.part_number}</div>}
                          {item.notes && item.notes !== itemName && (
                            <div className="text-muted-foreground font-sans break-words">{item.notes}</div>
                          )}
                          {serialList.length === 0 && !item.part_number && (!item.notes || item.notes === itemName) && (
                            <span>-</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {showRejectBox && (
            <div className="p-3 rounded-xl bg-rose-500/5 border border-rose-500/30 space-y-2">
              <label className="text-xs font-semibold text-foreground block">
                {t('stockIn.workflow.rejectReasonPrompt')}
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder={t('stockIn.workflow.rejectReasonPlaceholder')}
                  className="h-9 text-xs flex-1 rounded-lg"
                />
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowRejectBox(false)}
                    className="h-9 text-xs cursor-pointer"
                  >
                    {t('common.cancel')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={workflowBusy}
                    onClick={handleConfirmReject}
                    className="h-9 text-xs bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                  >
                    {t('stockIn.workflow.confirmReject')}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="pt-3 border-t shrink-0 gap-2 flex-wrap sm:justify-between">
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              disabled={isPrintingPdf}
              onClick={() => onPrintPdf?.(selectedOrder, orderDetails)}
              className="rounded-lg h-9 px-3 text-xs font-semibold gap-1.5 cursor-pointer"
            >
              {isPrintingPdf ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              <span>{t('stockIn.workflow.printPdf')}</span>
            </Button>

            {status === 'draft' && canEditDraft && typeof onEditDraft === 'function' && (
              <Button
                type="button"
                variant="outline"
                disabled={workflowBusy}
                onClick={() => onEditDraft(selectedOrder, orderDetails)}
                className="rounded-lg h-9 px-3 text-xs font-semibold gap-1.5 border-primary/40 text-primary hover:bg-primary/10 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('stockIn.workflow.editDraft')}</span>
              </Button>
            )}

            {status === 'draft' && canSubmitDraft && (
              <Button
                type="button"
                variant="outline"
                disabled={workflowBusy}
                onClick={() => onSubmitDraftForApproval?.(selectedOrder.id)}
                className="rounded-lg h-9 px-3 text-xs font-semibold gap-1.5 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{t('stockIn.workflow.submitForApproval')}</span>
              </Button>
            )}

            {(status === 'draft' || status === 'pending_approval') && canReject && !showRejectBox && (
              <Button
                type="button"
                variant="outline"
                disabled={workflowBusy}
                onClick={() => setShowRejectBox(true)}
                className="rounded-lg h-9 px-3 text-xs font-semibold gap-1.5 border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>{t('stockIn.workflow.rejectOrder')}</span>
              </Button>
            )}

            {(status === 'draft' || status === 'pending_approval') && canApprove && (
              <Button
                type="button"
                disabled={workflowBusy}
                onClick={() => onApproveOrder?.(selectedOrder.id)}
                className="rounded-lg h-9 px-4 text-xs font-semibold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
              >
                {workflowBusy ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{t('stockIn.workflow.approveAndPost')}</span>
              </Button>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={handleClose}
            className="rounded-lg h-9 px-4 text-xs font-semibold cursor-pointer"
          >
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import {
  ArrowDownToLine,
  BarChart3,
  Building2,
  Check,
  CornerDownRight,
  Download,
  ExternalLink,
  FileText,
  Paperclip,
  Plus,
  RefreshCw,
  Save,
  Send,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ProjectLocationSelector } from '@/components/common/ProjectLocationSelector';
import { useTranslation } from '@/i18n';
import { resolveStorageUrl } from '@/lib/r2Storage';
import { STOCK_IN_STATUSES } from '@/lib/stockInSubmission';

const MAX_ATTACHMENTS = 5;

export const StockInCreateModal = ({
  open,
  onOpenChange,
  projects = [],
  formData,
  onChangeFormField,
  onChangeProject,
  csvDetectedWarehouses = [],
  onQuickFilterAllWarehouses,
  onQuickFilterWarehouse,
  onDownloadCsvTemplate,
  onTriggerFileImport,
  attachments = [],
  isUploadingAttachment = false,
  onUploadAttachments,
  onRemoveAttachment,
  lineItems = [],
  onAddLineItem,
  onRemoveLineItem,
  onUpdateLineItem,
  isSubmitting = false,
  onSubmitWithStatus,
}) => {
  const { t } = useTranslation();
  const attachmentInputRef = useRef(null);

  const totalItemsCount = lineItems.length;
  const totalQuantitySum = lineItems.reduce(
    (acc, row) => acc + (parseInt(row.quantity, 10) || 0),
    0
  );
  const canSubmit =
    !isSubmitting &&
    !isUploadingAttachment &&
    Boolean(formData.project_id) &&
    lineItems.length > 0 &&
    !lineItems.some((item) => !item.name && !item.sku);

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmitWithStatus?.(STOCK_IN_STATUSES.COMPLETED);
  };

  const handleAttachmentChange = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      onUploadAttachments?.(files);
    }
    if (attachmentInputRef.current) {
      attachmentInputRef.current.value = '';
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto p-6 rounded-xl bg-card border border-border shadow-xl">
        <form onSubmit={handleFormSubmit}>
          <DialogHeader className="border-b border-border/40 pb-3">
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <ArrowDownToLine className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
              <span>{t('stockIn.manualDialog.title')}</span>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-5 py-4">
            <div className="bg-muted/30 p-4 rounded-xl border border-border space-y-3">
              <ProjectLocationSelector
                id="direct-project-selector"
                projects={projects}
                value={formData.project_id}
                onChange={onChangeProject}
                required={true}
                mode="dual"
                label={t('stockIn.projectSite')}
                showSummaryCard={true}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border/40">
                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-foreground">{t('stockIn.vendorSupplier')}</span>
                  <Input
                    value={formData.supplier || ''}
                    onChange={(e) => onChangeFormField?.('supplier', e.target.value)}
                    placeholder={t('stockIn.workflow.supplierPlaceholder')}
                    className="h-9 text-xs rounded-lg"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-foreground">{t('stockIn.poNumber')}</span>
                  <Input
                    value={formData.po_number || ''}
                    onChange={(e) => onChangeFormField?.('po_number', e.target.value)}
                    placeholder={t('stockIn.workflow.poPlaceholder')}
                    className="h-9 text-xs font-mono rounded-lg"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-semibold text-foreground">{t('stockIn.notes')}</span>
                  <Input
                    value={formData.notes || ''}
                    onChange={(e) => onChangeFormField?.('notes', e.target.value)}
                    placeholder={t('stockIn.workflow.notesPlaceholder')}
                    className="h-9 text-xs rounded-lg"
                  />
                </label>
              </div>

              {csvDetectedWarehouses.length > 0 && (
                <div className="pt-2 border-t border-border/40 flex items-center justify-between gap-2 flex-wrap text-xs">
                  <span className="font-bold text-muted-foreground flex items-center gap-1">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{t('stockIn.csvImport.detectedWarehouses')}:</span>
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={onQuickFilterAllWarehouses}
                      className="min-h-[44px] sm:min-h-7 h-auto py-1 px-2.5 text-xs rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{t('stockIn.qtySourceTotal')}</span>
                    </Button>
                    {csvDetectedWarehouses.map((wh) => (
                      <Button
                        key={wh}
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => onQuickFilterWarehouse?.(wh)}
                        className="min-h-[44px] sm:min-h-7 h-auto py-1 px-2.5 text-xs rounded-lg font-bold border-indigo-500/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/10 flex items-center gap-1 cursor-pointer"
                      >
                        <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                        <span>{wh}</span>
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* R2 Reference Document Attachments */}
            <div className="bg-muted/30 p-3.5 rounded-xl border border-border space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Paperclip className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>
                    {t('stockIn.attachments.title')} ({attachments.length}/{MAX_ATTACHMENTS})
                  </span>
                </div>
                <div>
                  <input
                    ref={attachmentInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.jpg,.jpeg,.png,.webp,.csv,.xlsx"
                    className="hidden"
                    onChange={handleAttachmentChange}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isUploadingAttachment || attachments.length >= MAX_ATTACHMENTS}
                    onClick={() => attachmentInputRef.current?.click()}
                    className="h-8 text-xs gap-1.5 rounded-lg cursor-pointer"
                  >
                    {isUploadingAttachment ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>{t('stockIn.attachments.uploading')}</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        <span>{t('stockIn.attachments.uploadBtn')}</span>
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {attachments.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">{t('stockIn.attachments.emptyHint')}</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att, idx) => (
                    <div
                      key={att.key || idx}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-background border border-border text-xs"
                    >
                      <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <a
                        href={resolveStorageUrl(att.key)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="max-w-[200px] truncate font-medium text-foreground hover:text-primary hover:underline inline-flex items-center gap-1"
                      >
                        <span>{att.name}</span>
                        <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                      </a>
                      <button
                        type="button"
                        onClick={() => onRemoveAttachment?.(att.key)}
                        aria-label={t('common.delete')}
                        className="text-muted-foreground hover:text-destructive p-0.5 rounded cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Spreadsheet Import Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 p-3 rounded-xl border border-border">
              <div className="flex items-center gap-2 text-xs sm:text-sm text-foreground">
                <Upload className="w-4 h-4 text-muted-foreground shrink-0" />
                <span className="font-semibold">{t('stockIn.csvImport.dragDropPrompt')}</span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs gap-1 font-medium cursor-pointer"
                  onClick={onDownloadCsvTemplate}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('stockIn.workflow.downloadTemplate')}</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  className="h-8 text-xs gap-1 bg-primary text-primary-foreground hover:bg-primary/90 font-medium cursor-pointer"
                  onClick={onTriggerFileImport}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t('stockIn.importCsv')}</span>
                </Button>
              </div>
            </div>

            {/* Dynamic Line Items Section */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                <h3 className="font-semibold text-sm flex items-center gap-2">
                  {t('stockIn.itemsToReceive')} ({lineItems.length})
                </h3>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1.5 px-3 rounded-lg font-medium shadow-2xs cursor-pointer"
                    onClick={() => onAddLineItem?.('PARENT')}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ PARENT</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs gap-1.5 px-3 rounded-lg font-medium shadow-2xs cursor-pointer"
                    onClick={() => {
                      const lastParent = lineItems.slice().reverse().find((i) => i.item_type === 'PARENT');
                      onAddLineItem?.('CHILD', lastParent?.sku || '');
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ CHILD</span>
                  </Button>
                </div>
              </div>

              <div className="border border-border rounded-xl overflow-x-auto shadow-xs max-h-[40vh] overflow-y-auto">
                <Table aria-label="Direct Entry Line Items Table">
                  <TableHeader className="bg-muted/40 sticky top-0 z-10 backdrop-blur">
                    <TableRow className="text-xs">
                      <TableHead className="w-[8%] min-w-[75px]">{t('stockIn.csvImport.typeCol')}</TableHead>
                      <TableHead className="w-[10%] min-w-[100px]">{t('stockIn.csvImport.fields.sku')}</TableHead>
                      <TableHead className="w-[9%] min-w-[95px]">{t('stockIn.csvImport.fields.parent_sku')}</TableHead>
                      <TableHead className="w-[20%] min-w-[160px]">{t('stockIn.csvImport.fields.name')} *</TableHead>
                      <TableHead className="w-[12%] min-w-[110px]">{t('stockIn.csvImport.fields.model')}</TableHead>
                      <TableHead className="w-[7%] min-w-[65px] text-center">{t('stockIn.csvImport.fields.quantity')} *</TableHead>
                      <TableHead className="w-[10%] min-w-[95px]">S/N</TableHead>
                      <TableHead className="w-[10%] min-w-[95px]">Part No.</TableHead>
                      <TableHead className="w-[10%] min-w-[110px]">{t('stockIn.csvImport.fields.notes')}</TableHead>
                      <TableHead className="w-[4%] min-w-[45px] text-center">{t('common.delete')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {lineItems.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={10} className="text-center py-6 text-muted-foreground text-sm">
                          {t('stockIn.toasts.noItemsSelected')}
                        </TableCell>
                      </TableRow>
                    ) : (
                      lineItems.map((row) => {
                        const isChild = row.item_type === 'CHILD';
                        return (
                          <TableRow key={row.tempId} className={isChild ? 'bg-muted/30' : ''}>
                            <TableCell className="align-top">
                              <select
                                aria-label={`Item Type ${row.name || row.tempId}`}
                                value={row.item_type}
                                onChange={(e) => onUpdateLineItem?.(row.tempId, 'item_type', e.target.value)}
                                className={`h-9 w-full rounded-lg border px-1 text-xs font-mono font-medium ${
                                  isChild
                                    ? 'bg-muted text-muted-foreground border-border/60'
                                    : 'bg-muted text-foreground border-border/80'
                                }`}
                              >
                                <option value="PARENT">PARENT</option>
                                <option value="CHILD">CHILD</option>
                              </select>
                            </TableCell>

                            <TableCell className="align-top">
                              <Input
                                aria-label={`SKU ${row.name || row.tempId}`}
                                placeholder="SKU-001"
                                value={row.sku}
                                onChange={(e) => onUpdateLineItem?.(row.tempId, 'sku', e.target.value)}
                                className="h-9 text-xs font-mono font-semibold rounded-lg"
                              />
                            </TableCell>

                            <TableCell className="align-top">
                              <Input
                                aria-label={`Parent SKU ${row.name || row.tempId}`}
                                placeholder={isChild ? 'Parent SKU' : '-'}
                                disabled={!isChild}
                                value={row.parent_sku}
                                onChange={(e) => onUpdateLineItem?.(row.tempId, 'parent_sku', e.target.value)}
                                className="h-9 text-xs font-mono disabled:opacity-40 rounded-lg"
                              />
                            </TableCell>

                            <TableCell className={`align-top ${isChild ? 'pl-6' : ''}`}>
                              <div className="flex items-center gap-1">
                                {isChild && (
                                  <CornerDownRight
                                    className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0 inline-block select-none"
                                    aria-hidden="true"
                                  />
                                )}
                                <Input
                                  aria-label={`Item Name ${row.tempId}`}
                                  required
                                  placeholder={t('stockIn.csvImport.fields.name')}
                                  value={row.name}
                                  onChange={(e) => onUpdateLineItem?.(row.tempId, 'name', e.target.value)}
                                  className={`h-9 text-xs rounded-lg ${
                                    isChild ? 'font-medium text-foreground' : 'font-semibold'
                                  }`}
                                />
                              </div>
                            </TableCell>

                            <TableCell className="align-top">
                              <Input
                                aria-label={`Model ${row.name || row.tempId}`}
                                placeholder={t('stockIn.csvImport.fields.model')}
                                value={row.model}
                                onChange={(e) => onUpdateLineItem?.(row.tempId, 'model', e.target.value)}
                                className="h-9 text-xs font-medium rounded-lg"
                              />
                            </TableCell>

                            <TableCell className="align-top">
                              <Input
                                aria-label={`Quantity ${row.name || row.tempId}`}
                                type="number"
                                min="1"
                                required
                                value={row.quantity ?? ''}
                                onChange={(e) => onUpdateLineItem?.(row.tempId, 'quantity', e.target.value)}
                                className="h-9 text-center text-xs font-bold px-1 rounded-lg [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />
                            </TableCell>

                            <TableCell className="align-top">
                              <Input
                                aria-label={`Serial Number ${row.name || row.tempId}`}
                                placeholder="S/N"
                                value={row.serial_number}
                                onChange={(e) => onUpdateLineItem?.(row.tempId, 'serial_number', e.target.value)}
                                className="h-9 text-xs font-mono rounded-lg"
                              />
                            </TableCell>

                            <TableCell className="align-top">
                              <Input
                                aria-label={`Part Number ${row.name || row.tempId}`}
                                placeholder="Part No."
                                value={row.part_number}
                                onChange={(e) => onUpdateLineItem?.(row.tempId, 'part_number', e.target.value)}
                                className="h-9 text-xs font-mono rounded-lg"
                              />
                            </TableCell>

                            <TableCell className="align-top">
                              <Input
                                aria-label={`Notes ${row.name || row.tempId}`}
                                placeholder={t('stockIn.csvImport.fields.notes')}
                                value={row.notes}
                                onChange={(e) => onUpdateLineItem?.(row.tempId, 'notes', e.target.value)}
                                className="h-9 text-xs rounded-lg"
                              />
                            </TableCell>

                            <TableCell className="align-top text-center">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => onRemoveLineItem?.(row.tempId)}
                                className="h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 p-0 text-muted-foreground hover:text-destructive cursor-pointer flex items-center justify-center mx-auto"
                                aria-label={t('common.delete')}
                              >
                                <Trash2 className="w-4 h-4" />
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>

              <div className="flex items-center justify-between bg-muted/30 p-3 rounded-xl border border-border text-sm">
                <span className="font-medium text-muted-foreground">
                  {t('stockIn.totalItems')}:{' '}
                  <strong className="text-foreground">{totalItemsCount}</strong>
                </span>
                <span className="font-medium text-muted-foreground">
                  {t('stockIn.totalUnits')}:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400 font-bold text-base">
                    {totalQuantitySum.toLocaleString()} {t('common.piece')}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 border-t border-border/40 pt-4 flex-wrap sm:justify-between">
            <Button
              type="button"
              variant="outline"
              className="rounded-lg h-9 px-4 text-xs font-semibold cursor-pointer"
              onClick={() => onOpenChange?.(false)}
            >
              {t('common.cancel')}
            </Button>

            <div className="flex items-center gap-2 flex-wrap">
              <Button
                type="button"
                variant="outline"
                disabled={!canSubmit}
                onClick={() => onSubmitWithStatus?.(STOCK_IN_STATUSES.DRAFT)}
                className="h-9 px-3 rounded-lg font-semibold text-xs gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{t('stockIn.workflow.saveDraft')}</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={!canSubmit}
                onClick={() => onSubmitWithStatus?.(STOCK_IN_STATUSES.PENDING_APPROVAL)}
                className="h-9 px-3 rounded-lg font-semibold text-xs gap-1.5 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{t('stockIn.workflow.submitForApproval')}</span>
              </Button>

              <Button
                type="submit"
                disabled={!canSubmit}
                className="h-9 px-4 rounded-lg font-semibold text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 shrink-0 animate-spin" />
                    <span>{t('stockIn.manualDialog.submittingBtn')}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{t('stockIn.manualDialog.submitBtn')}</span>
                  </>
                )}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

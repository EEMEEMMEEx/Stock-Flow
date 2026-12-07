import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  CornerDownRight,
  Download,
  Image as ImageIcon,
  Lock,
  Paperclip,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ProjectLocationSelector } from '@/components/common/ProjectLocationSelector';
import { MasterItemCombobox } from '@/components/stockin/MasterItemCombobox';
import { MultiSerialInput } from '@/components/stockin/MultiSerialInput';
import { StockInAttachmentChip } from '@/components/stockin/StockInAttachmentChip';
import { useTranslation } from '@/i18n';
import { handleStorageImageError, resolveStorageUrl } from '@/lib/r2Storage';
import { STOCK_IN_STATUSES } from '@/lib/stockInSubmission';
import { findExactMasterMatch } from '@/lib/stockInCatalogSearch';
import { validateFormSerials } from '@/lib/stockInSerials';

const MAX_ATTACHMENTS = 5;

const hasMeaningfulMasterValue = (value) => {
  if (value === null || value === undefined) return false;
  const trimmed = String(value).trim();
  return trimmed.length > 0 && trimmed !== '-';
};

const hasSecondaryValues = (row) =>
  Boolean(
    row.item_type === 'CHILD' ||
      row.serial_number ||
      (Array.isArray(row.serial_numbers) && row.serial_numbers.length > 0) ||
      row.part_number ||
      row.notes ||
      row.parent_sku ||
      row.unit ||
      row.source ||
      row.category_id ||
      row.image_url
  );

const LineItemImageField = ({
  inputId,
  imageUrl,
  locked,
  uploading,
  disabled,
  compact = false,
  onUploadFile,
  onClearImage,
  t,
}) => {
  const fileInputRef = useRef(null);
  const previewClass = compact ? 'w-8 h-8' : 'w-11 h-11';
  const btnHeightClass = compact ? 'h-8 px-2.5 text-xs' : 'h-11 px-3 text-xs';

  return (
    <div className="space-y-1 text-xs">
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-muted-foreground block">{t('items.dialogs.itemImage')}</span>
        {locked && (
          <span
            title={t('stockIn.manualDialog.masterFieldLockedTitle')}
            className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground"
          >
            <Lock className="w-2.5 h-2.5" strokeWidth={1.75} aria-hidden="true" />
            {t('stockIn.manualDialog.masterFieldLockedHint')}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        {imageUrl ? (
          <img
            src={resolveStorageUrl(imageUrl)}
            alt={t('items.dialogs.itemImage')}
            onError={(e) => handleStorageImageError(e, imageUrl)}
            className={`${previewClass} object-cover rounded-md border border-border shrink-0 bg-muted`}
          />
        ) : (
          <div
            className={`${previewClass} rounded-md border border-dashed border-border bg-muted/40 flex items-center justify-center text-muted-foreground shrink-0`}
          >
            <ImageIcon className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" />
          </div>
        )}
        <input
          ref={fileInputRef}
          id={inputId}
          type="file"
          accept="image/*"
          disabled={disabled || locked || uploading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUploadFile?.(file);
            if (fileInputRef.current) fileInputRef.current.value = '';
          }}
          className="hidden"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || locked || uploading}
          onClick={() => fileInputRef.current?.click()}
          className={`${btnHeightClass} rounded-md gap-1.5 cursor-pointer flex-1 justify-center`}
        >
          {uploading ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
          ) : (
            <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
          )}
          <span className="truncate">
            {uploading
              ? t('stockIn.manualDialog.uploadingItemImage')
              : t('stockIn.manualDialog.uploadItemImage')}
          </span>
        </Button>
        {imageUrl && !locked && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            disabled={disabled || uploading}
            onClick={() => onClearImage?.()}
            aria-label={t('stockIn.manualDialog.removeItemImage')}
            title={t('stockIn.manualDialog.removeItemImage')}
            className={`${compact ? 'h-8 w-8' : 'h-11 w-11'} text-muted-foreground hover:text-destructive rounded-md shrink-0 cursor-pointer`}
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </Button>
        )}
      </div>
    </div>
  );
};

export const StockInCreateModal = ({
  open,
  onOpenChange,
  editingOrderId = null,
  projects = [],
  categories = [],
  masterItems = [],
  masterItemsLoading = false,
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
  onSelectMasterItem,
  onUnlinkMasterItem,
  uploadingItemImageRowId = null,
  onUploadLineItemImage,
  inStockClashMap = null,
  checkingSerials = false,
  serialSubmitAttempted = false,
  isSubmitting = false,
  onSubmitWithStatus,
}) => {
  const { t } = useTranslation();
  const attachmentInputRef = useRef(null);
  const [expandedRows, setExpandedRows] = useState({});
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const isEditingDraft = Boolean(editingOrderId);
  const isBusy = isSubmitting || isUploadingAttachment || Boolean(uploadingItemImageRowId);

  useEffect(() => {
    if (!open) {
      setShowDiscardConfirm(false);
    }
  }, [open]);

  const hasUnsavedChanges = useMemo(() => {
    if (
      String(formData?.supplier || '').trim() ||
      String(formData?.po_number || '').trim() ||
      String(formData?.notes || '').trim() ||
      attachments.length > 0
    ) {
      return true;
    }
    if (lineItems.length > 1) return true;
    return lineItems.some((row) =>
      Boolean(
        String(row?.name || '').trim() ||
          String(row?.sku || '').trim() ||
          String(row?.model || '').trim() ||
          String(row?.part_number || '').trim() ||
          String(row?.serial_number || '').trim() ||
          String(row?.notes || '').trim() ||
          String(row?.image_url || '').trim() ||
          (parseInt(row?.quantity, 10) || 1) > 1
      )
    );
  }, [formData, attachments.length, lineItems]);

  const handleRequestClose = () => {
    if (isBusy) return;
    if (hasUnsavedChanges) {
      setShowDiscardConfirm(true);
      return;
    }
    onOpenChange?.(false);
  };

  const handleDialogOpenChange = (nextOpen) => {
    if (nextOpen) {
      onOpenChange?.(true);
      return;
    }
    handleRequestClose();
  };

  const handleConfirmDiscard = () => {
    setShowDiscardConfirm(false);
    onOpenChange?.(false);
  };

  const totalItemsCount = lineItems.length;
  const totalQuantitySum = lineItems.reduce(
    (acc, row) => acc + (parseInt(row.quantity, 10) || 0),
    0
  );

  const serialValidation = useMemo(
    () =>
      validateFormSerials(lineItems, {
        mode: serialSubmitAttempted ? 'submit' : 'draft',
        existingInStockMap: inStockClashMap,
      }),
    [lineItems, serialSubmitAttempted, inStockClashMap]
  );

  const totalSerialsCount = useMemo(
    () => serialValidation.rowResults.reduce((sum, r) => sum + (r.count || 0), 0),
    [serialValidation]
  );

  const matchCounts = useMemo(() => {
    let existing = 0;
    let created = 0;
    for (const row of lineItems) {
      if (!row.name && !row.sku) continue;
      if (findExactMasterMatch(masterItems, row)) existing += 1;
      else created += 1;
    }
    return { existing, created };
  }, [lineItems, masterItems]);

  const masterItemsById = useMemo(() => {
    const map = new Map();
    for (const item of masterItems) {
      if (item?.id) map.set(item.id, item);
    }
    return map;
  }, [masterItems]);

  const getMasterFieldLocks = (row) => {
    const matched = row.item_id ? masterItemsById.get(row.item_id) : null;
    if (!matched) {
      return { source: false, category_id: false, image_url: false };
    }
    return {
      source: hasMeaningfulMasterValue(matched.source),
      category_id: Boolean(matched.category_id),
      image_url: hasMeaningfulMasterValue(matched.image_url),
    };
  };

  const canSubmit =
    !isSubmitting &&
    !isUploadingAttachment &&
    !uploadingItemImageRowId &&
    Boolean(formData.project_id) &&
    lineItems.length > 0 &&
    !lineItems.some((item) => !item.name && !item.sku);

  const isRowExpanded = (row, rowIndex) => {
    const rowResult = serialValidation.rowResults[rowIndex];
    if (serialSubmitAttempted && rowResult && !rowResult.valid) return true;
    if (rowResult && (rowResult.clashingSerials?.length > 0 || rowResult.duplicates?.length > 0 || rowResult.crossRowDuplicates?.length > 0)) {
      return true;
    }
    if (expandedRows[row.tempId] !== undefined) return expandedRows[row.tempId];
    if (lineItems.length === 1) return true;
    if (isEditingDraft && lineItems.length <= 3) return true;
    return hasSecondaryValues(row);
  };

  const toggleRowExpanded = (row, rowIndex) => {
    const currentlyOpen = isRowExpanded(row, rowIndex);
    setExpandedRows((prev) => ({ ...prev, [row.tempId]: !currentlyOpen }));
  };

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
    <>
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        className="max-w-5xl max-h-[92vh] overflow-y-auto p-6 rounded-xl bg-card border border-border shadow-lg"
        onEscapeKeyDown={(e) => {
          if (isBusy) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (isBusy || e.target?.closest?.('[data-combobox-portal="true"]')) {
            e.preventDefault();
          }
        }}
        onInteractOutside={(e) => {
          if (isBusy || e.target?.closest?.('[data-combobox-portal="true"]')) {
            e.preventDefault();
          }
        }}
      >
        <form onSubmit={handleFormSubmit} className="space-y-4">
          <DialogHeader className="border-b border-border pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <DialogTitle className="text-lg font-medium tracking-normal text-foreground">
                    {isEditingDraft
                      ? t('stockIn.manualDialog.editDraftTitle')
                      : t('stockIn.manualDialog.title')}
                  </DialogTitle>
                  {isEditingDraft && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                      <Pencil className="w-3 h-3" aria-hidden="true" />
                      <span>{t('stockIn.manualDialog.editingDraftBadge')}</span>
                    </span>
                  )}
                </div>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  {isEditingDraft
                    ? t('stockIn.manualDialog.editDraftSubtitle')
                    : t('stockIn.subtitle')}
                </DialogDescription>
              </div>

              <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-muted-foreground">
                <span>
                  {t('stockIn.manualDialog.existingSummary', { count: matchCounts.existing })}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {t('stockIn.manualDialog.newSummary', { count: matchCounts.created })}
                </span>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4">
            {/* Section 1: Destination & Receipt Metadata */}
            <section className="rounded-lg border border-border bg-muted/30 p-4 space-y-4">
              <ProjectLocationSelector
                id="direct-project-selector"
                projects={projects}
                value={formData.project_id}
                onChange={onChangeProject}
                required={true}
                mode="dual"
                label={t('stockIn.projectSite')}
                showSummaryCard={true}
                hideProjectName={true}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-border/60">
                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-foreground block">
                    {t('stockIn.vendorSupplier')}
                  </span>
                  <Input
                    value={formData.supplier || ''}
                    onChange={(e) => onChangeFormField?.('supplier', e.target.value)}
                    placeholder={t('stockIn.workflow.supplierPlaceholder')}
                    className="h-10 sm:h-9 text-base sm:text-sm rounded-md bg-background"
                  />
                  <span className="text-[11px] text-muted-foreground block">
                    {t('stockIn.manualDialog.supplierSyncHint')}
                  </span>
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-foreground block">{t('stockIn.poNumber')}</span>
                  <Input
                    value={formData.po_number || ''}
                    onChange={(e) => onChangeFormField?.('po_number', e.target.value)}
                    placeholder={t('stockIn.workflow.poPlaceholder')}
                    className="h-10 sm:h-9 text-base sm:text-sm font-mono rounded-md bg-background"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-foreground block">{t('stockIn.notes')}</span>
                  <Input
                    value={formData.notes || ''}
                    onChange={(e) => onChangeFormField?.('notes', e.target.value)}
                    placeholder={t('stockIn.workflow.notesPlaceholder')}
                    className="h-10 sm:h-9 text-base sm:text-sm rounded-md bg-background"
                  />
                </label>
              </div>

              {csvDetectedWarehouses.length > 0 && (
                <div className="pt-3 border-t border-border/60 flex items-center justify-between gap-2 flex-wrap text-xs">
                  <span className="font-medium text-muted-foreground">
                    {t('stockIn.csvImport.detectedWarehouses')}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={onQuickFilterAllWarehouses}
                      className="min-h-[44px] sm:min-h-8 sm:h-8 px-2.5 text-xs rounded-md font-medium cursor-pointer"
                    >
                      {t('stockIn.qtySourceTotal')}
                    </Button>
                    {csvDetectedWarehouses.map((wh) => (
                      <Button
                        key={wh}
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onQuickFilterWarehouse?.(wh)}
                        className="min-h-[44px] sm:min-h-8 sm:h-8 px-2.5 text-xs rounded-md font-medium cursor-pointer"
                      >
                        {wh}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Section 2: Reference Attachments & Spreadsheet Import */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <Paperclip className="w-4 h-4 text-muted-foreground shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span>{t('stockIn.attachments.title')}</span>
                    <span className="font-mono tabular-nums text-muted-foreground">
                      {attachments.length}/{MAX_ATTACHMENTS}
                    </span>
                  </div>
                  <div>
                    <input
                      ref={attachmentInputRef}
                      type="file"
                      aria-label={t('stockIn.attachments.uploadBtn')}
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
                      className="min-h-[44px] sm:min-h-8 sm:h-8 text-xs gap-1.5 rounded-md font-medium cursor-pointer"
                    >
                      {isUploadingAttachment ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                          <span>{t('stockIn.attachments.uploading')}</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} />
                          <span>{t('stockIn.attachments.uploadBtn')}</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {attachments.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t('stockIn.attachments.emptyHint')}</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {attachments.map((att, idx) => (
                      <StockInAttachmentChip
                        key={att.key || idx}
                        attachment={att}
                        variant="editor"
                        onRemove={onRemoveAttachment}
                      />
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-border bg-muted/30 p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <Upload className="w-4 h-4 text-muted-foreground shrink-0" strokeWidth={1.5} />
                    <span>{t('stockIn.importCsv')}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('stockIn.csvImport.dragDropPrompt')}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-[44px] sm:min-h-8 sm:h-8 text-xs gap-1.5 rounded-md font-medium cursor-pointer"
                    onClick={onDownloadCsvTemplate}
                  >
                    <Download className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
                    <span>{t('stockIn.workflow.downloadTemplate')}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-[44px] sm:min-h-8 sm:h-8 text-xs gap-1.5 rounded-md font-medium cursor-pointer"
                    onClick={onTriggerFileImport}
                  >
                    <Upload className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
                    <span>{t('stockIn.csvImport.selectFile')}</span>
                  </Button>
                </div>
              </div>
            </section>

            {/* Section 3: Line Items (Desktop Grid + Mobile Stacked Cards) */}
            <section className="space-y-3">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-medium text-foreground">
                    {t('stockIn.itemsToReceive')}
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-muted-foreground">
                    {totalItemsCount}
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-[44px] sm:min-h-8 sm:h-8 text-xs gap-1.5 px-3 rounded-md font-medium cursor-pointer"
                    onClick={() => onAddLineItem?.('PARENT')}
                  >
                    <Plus className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
                    <span>{t('stockIn.manualDialog.addParentItem')}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-[44px] sm:min-h-8 sm:h-8 text-xs gap-1.5 px-3 rounded-md font-medium cursor-pointer"
                    onClick={() => {
                      const lastParent = lineItems
                        .slice()
                        .reverse()
                        .find((i) => i.item_type === 'PARENT');
                      onAddLineItem?.('CHILD', lastParent?.sku || '');
                    }}
                  >
                    <CornerDownRight className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} />
                    <span>{t('stockIn.manualDialog.addChildItem')}</span>
                  </Button>
                </div>
              </div>

              {lineItems.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                  {t('stockIn.toasts.noItemsSelected')}
                </div>
              ) : (
                <>
                  {/* Desktop View (>= md): Wide breathable grid without horizontal scroll */}
                  <div className="hidden md:block space-y-2">
                    <div className="grid grid-cols-[100px_minmax(220px,1fr)_136px_136px_88px_72px] gap-2 px-3 py-2 text-xs font-medium text-muted-foreground border-b border-border">
                      <span>{t('stockIn.csvImport.typeCol')}</span>
                      <span>{t('stockIn.csvImport.fields.name')} *</span>
                      <span>{t('stockIn.csvImport.fields.sku')}</span>
                      <span>{t('stockIn.csvImport.fields.model')}</span>
                      <span className="text-right">{t('stockIn.csvImport.fields.quantity')} *</span>
                      <span className="text-right">{t('common.actions')}</span>
                    </div>

                    <div className="space-y-2 max-h-[42vh] overflow-y-auto pr-1">
                      {lineItems.map((row, rowIndex) => {
                        const isChild = row.item_type === 'CHILD';
                        const expanded = isRowExpanded(row, rowIndex);
                        const rowSerialResult = serialValidation.rowResults[rowIndex];
                        const rowCrossDups = (rowSerialResult?.crossRowDuplicates || []).map((d) =>
                          typeof d === 'string' ? d : d.serial
                        );
                        const rowClashes = rowSerialResult?.clashingSerials || [];
                        const rowSerialCount = rowSerialResult?.count || 0;
                        const rowQty = Math.max(0, parseInt(row.quantity, 10) || 0);
                        const rowHasHardError = Boolean(
                          rowSerialResult &&
                            (!rowSerialResult.valid ||
                              rowClashes.length > 0 ||
                              rowCrossDups.length > 0)
                        );
                        const rowSnBadgeClass = rowHasHardError
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                          : rowSerialCount === rowQty && rowQty > 0
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
                        const masterLocks = getMasterFieldLocks(row);

                        return (
                          <div
                            key={row.tempId}
                            className={`rounded-lg border p-3 transition-colors ${
                              rowHasHardError
                                ? 'border-rose-500/50'
                                : 'border-border'
                            } ${isChild ? 'bg-muted/25 ml-4' : 'bg-card'}`}
                          >
                            <div className="grid grid-cols-[100px_minmax(220px,1fr)_136px_136px_88px_72px] gap-2 items-center">
                              <select
                                aria-label={t('stockIn.csvImport.typeCol')}
                                value={row.item_type}
                                onChange={(e) =>
                                  onUpdateLineItem?.(row.tempId, 'item_type', e.target.value)
                                }
                                className="h-10 sm:h-9 w-full rounded-md border border-border bg-background px-2 text-base sm:text-xs font-medium text-foreground cursor-pointer focus:outline-none focus:ring-1 focus:ring-ring"
                              >
                                <option value="PARENT">{t('stockIn.manualDialog.typeParent')}</option>
                                <option value="CHILD">{t('stockIn.manualDialog.typeChild')}</option>
                              </select>

                              <div className="flex items-center gap-1.5 min-w-0">
                                {isChild && (
                                  <CornerDownRight
                                    className="w-4 h-4 text-muted-foreground shrink-0"
                                    strokeWidth={1.5}
                                    aria-hidden="true"
                                  />
                                )}
                                <MasterItemCombobox
                                  value={row.name}
                                  sku={row.sku}
                                  itemId={row.item_id || null}
                                  masterItems={masterItems}
                                  loading={masterItemsLoading}
                                  required={true}
                                  onChangeName={(val) => onUpdateLineItem?.(row.tempId, 'name', val)}
                                  onSelectMasterItem={(picked) =>
                                    onSelectMasterItem?.(row.tempId, picked)
                                  }
                                  onUnlinkMasterItem={() => onUnlinkMasterItem?.(row.tempId)}
                                />
                              </div>

                              <Input
                                aria-label={t('stockIn.csvImport.fields.sku')}
                                placeholder={t('stockIn.manualDialog.skuPlaceholder')}
                                value={row.sku}
                                onChange={(e) =>
                                  onUpdateLineItem?.(row.tempId, 'sku', e.target.value)
                                }
                                className="h-10 sm:h-9 text-base sm:text-xs font-mono rounded-md bg-background"
                              />

                              <Input
                                aria-label={t('stockIn.csvImport.fields.model')}
                                placeholder={t('stockIn.csvImport.fields.model')}
                                value={row.model}
                                onChange={(e) =>
                                  onUpdateLineItem?.(row.tempId, 'model', e.target.value)
                                }
                                className="h-10 sm:h-9 text-base sm:text-sm rounded-md bg-background"
                              />

                              <Input
                                aria-label={t('stockIn.csvImport.fields.quantity')}
                                type="number"
                                min="1"
                                required
                                value={row.quantity ?? ''}
                                onChange={(e) =>
                                  onUpdateLineItem?.(row.tempId, 'quantity', e.target.value)
                                }
                                className="h-10 sm:h-9 text-right text-base sm:text-sm font-medium tabular-nums rounded-md bg-background [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                              />

                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  aria-expanded={expanded}
                                  onClick={() => toggleRowExpanded(row, rowIndex)}
                                  aria-label={t('stockIn.manualDialog.extraDetails')}
                                  title={t('stockIn.manualDialog.extraDetails')}
                                  className="min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 sm:h-8 sm:w-8 text-muted-foreground hover:text-foreground rounded-md cursor-pointer"
                                >
                                  {expanded ? (
                                    <ChevronUp className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" />
                                  )}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => onRemoveLineItem?.(row.tempId)}
                                  aria-label={t('common.delete')}
                                  className="min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 sm:h-8 sm:w-8 text-muted-foreground hover:text-destructive rounded-md cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" />
                                </Button>
                              </div>
                            </div>

                            {!expanded && rowSerialCount > 0 && (
                              <div className="mt-2 flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => toggleRowExpanded(row, rowIndex)}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold border cursor-pointer ${rowSnBadgeClass}`}
                                >
                                  {t('stockIn.serials.summaryBadge', {
                                    count: rowSerialCount,
                                    quantity: rowQty,
                                  })}
                                </button>
                              </div>
                            )}

                            {expanded && (
                              <div className="pt-3 mt-3 border-t border-border/60 space-y-3">
                                <div
                                  className={`grid gap-2 ${
                                    isChild ? 'grid-cols-4' : 'grid-cols-3'
                                  }`}
                                >
                                  {isChild && (
                                    <label className="space-y-1 text-xs">
                                      <span className="text-muted-foreground block">
                                        {t('stockIn.csvImport.fields.parent_sku')}
                                      </span>
                                      <Input
                                        aria-label={t('stockIn.csvImport.fields.parent_sku')}
                                        placeholder={t('stockIn.csvImport.fields.parent_sku')}
                                        value={row.parent_sku}
                                        onChange={(e) =>
                                          onUpdateLineItem?.(
                                            row.tempId,
                                            'parent_sku',
                                            e.target.value
                                          )
                                        }
                                        className="h-10 sm:h-8 text-base sm:text-xs font-mono rounded-md bg-background"
                                      />
                                    </label>
                                  )}

                                  <label className="space-y-1 text-xs">
                                    <span className="text-muted-foreground block">
                                      {t('stockIn.csvImport.fields.unit')}
                                    </span>
                                    <Input
                                      aria-label={t('stockIn.csvImport.fields.unit')}
                                      placeholder={t('common.defaultUnit', 'ชิ้น')}
                                      value={row.unit || ''}
                                      onChange={(e) =>
                                        onUpdateLineItem?.(row.tempId, 'unit', e.target.value)
                                      }
                                      className="h-10 sm:h-8 text-base sm:text-xs rounded-md bg-background"
                                    />
                                  </label>

                                  <label className="space-y-1 text-xs">
                                    <span className="text-muted-foreground block">
                                      {t('stockIn.csvImport.fields.part_number')}
                                    </span>
                                    <Input
                                      aria-label={t('stockIn.csvImport.fields.part_number')}
                                      placeholder="Part No."
                                      value={row.part_number}
                                      onChange={(e) =>
                                        onUpdateLineItem?.(
                                          row.tempId,
                                          'part_number',
                                          e.target.value
                                        )
                                      }
                                      className="h-10 sm:h-8 text-base sm:text-xs font-mono rounded-md bg-background"
                                    />
                                  </label>

                                  <label className="space-y-1 text-xs">
                                    <span className="text-muted-foreground block">
                                      {t('stockIn.csvImport.fields.notes')}
                                    </span>
                                    <Input
                                      aria-label={t('stockIn.csvImport.fields.notes')}
                                      placeholder={t('stockIn.csvImport.fields.notes')}
                                      value={row.notes}
                                      onChange={(e) =>
                                        onUpdateLineItem?.(row.tempId, 'notes', e.target.value)
                                      }
                                      className="h-10 sm:h-8 text-base sm:text-xs rounded-md bg-background"
                                    />
                                  </label>
                                </div>

                                <div className="pt-2 border-t border-border/40 space-y-2">
                                  <span className="text-[11px] font-medium text-muted-foreground block">
                                    {t('stockIn.manualDialog.masterFieldsTitle')}
                                  </span>
                                  <div className="grid grid-cols-3 gap-2">
                                    <label className="space-y-1 text-xs">
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="text-muted-foreground block">
                                          {t('items.dialogs.source')}
                                        </span>
                                        {masterLocks.source && (
                                          <span
                                            title={t('stockIn.manualDialog.masterFieldLockedTitle')}
                                            className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground"
                                          >
                                            <Lock className="w-2.5 h-2.5" strokeWidth={1.75} aria-hidden="true" />
                                            {t('stockIn.manualDialog.masterFieldLockedHint')}
                                          </span>
                                        )}
                                      </div>
                                      <select
                                        aria-label={t('items.dialogs.source')}
                                        value={row.source || ''}
                                        disabled={isSubmitting || masterLocks.source}
                                        onChange={(e) =>
                                          onUpdateLineItem?.(row.tempId, 'source', e.target.value)
                                        }
                                        className="h-10 sm:h-8 w-full rounded-md border border-input bg-background px-2 text-base sm:text-xs text-foreground cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-1 focus:ring-ring"
                                      >
                                        <option value="">{t('items.dialogs.selectSource')}</option>
                                        <option value="Local">{t('items.sources.local')}</option>
                                        <option value="Import">{t('items.sources.import')}</option>
                                        {row.source &&
                                          row.source !== 'Local' &&
                                          row.source !== 'Import' && (
                                            <option value={row.source}>{row.source}</option>
                                          )}
                                      </select>
                                    </label>

                                    <label className="space-y-1 text-xs">
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="text-muted-foreground block">
                                          {t('items.dialogs.category')}
                                        </span>
                                        {masterLocks.category_id && (
                                          <span
                                            title={t('stockIn.manualDialog.masterFieldLockedTitle')}
                                            className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground"
                                          >
                                            <Lock className="w-2.5 h-2.5" strokeWidth={1.75} aria-hidden="true" />
                                            {t('stockIn.manualDialog.masterFieldLockedHint')}
                                          </span>
                                        )}
                                      </div>
                                      <select
                                        aria-label={t('items.dialogs.category')}
                                        value={row.category_id || ''}
                                        disabled={isSubmitting || masterLocks.category_id}
                                        onChange={(e) =>
                                          onUpdateLineItem?.(
                                            row.tempId,
                                            'category_id',
                                            e.target.value
                                          )
                                        }
                                        className="h-10 sm:h-8 w-full rounded-md border border-input bg-background px-2 text-base sm:text-xs text-foreground cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-1 focus:ring-ring"
                                      >
                                        <option value="">{t('items.dialogs.selectCategory')}</option>
                                        {categories.map((cat) => (
                                          <option key={cat.id} value={cat.id}>
                                            {cat.name}
                                          </option>
                                        ))}
                                      </select>
                                    </label>

                                    <LineItemImageField
                                      inputId={`desktop-item-image-${row.tempId}`}
                                      imageUrl={row.image_url || ''}
                                      locked={masterLocks.image_url}
                                      uploading={uploadingItemImageRowId === row.tempId}
                                      disabled={isSubmitting}
                                      compact={true}
                                      onUploadFile={(file) =>
                                        onUploadLineItemImage?.(row.tempId, file)
                                      }
                                      onClearImage={() =>
                                        onUpdateLineItem?.(row.tempId, 'image_url', '')
                                      }
                                      t={t}
                                    />
                                  </div>
                                </div>

                                <div className="pt-2 border-t border-border/40">
                                  <MultiSerialInput
                                    id={`desktop-sn-${row.tempId}`}
                                    value={row.serial_number || ''}
                                    quantity={row.quantity}
                                    onChange={(nextRaw) =>
                                      onUpdateLineItem?.(row.tempId, 'serial_number', nextRaw)
                                    }
                                    crossRowDuplicates={rowCrossDups}
                                    inStockClashes={rowClashes}
                                    showSubmitError={serialSubmitAttempted}
                                    disabled={isSubmitting}
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Mobile View (< md): Stacked Cards with >= 44px touch targets & zero horizontal overflow */}
                  <div className="md:hidden space-y-3">
                    {lineItems.map((row, idx) => {
                      const isChild = row.item_type === 'CHILD';
                      const expanded = isRowExpanded(row, idx);
                      const rowSerialResult = serialValidation.rowResults[idx];
                      const rowCrossDups = (rowSerialResult?.crossRowDuplicates || []).map((d) =>
                        typeof d === 'string' ? d : d.serial
                      );
                      const rowClashes = rowSerialResult?.clashingSerials || [];
                      const rowSerialCount = rowSerialResult?.count || 0;
                      const rowQty = Math.max(0, parseInt(row.quantity, 10) || 0);
                      const rowHasHardError = Boolean(
                        rowSerialResult &&
                          (!rowSerialResult.valid ||
                            rowClashes.length > 0 ||
                            rowCrossDups.length > 0)
                      );
                      const rowSnBadgeClass = rowHasHardError
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                        : rowSerialCount === rowQty && rowQty > 0
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
                      const masterLocks = getMasterFieldLocks(row);

                      return (
                        <div
                          key={row.tempId}
                          className={`rounded-lg border p-4 space-y-3 ${
                            rowHasHardError ? 'border-rose-500/50' : 'border-border'
                          } ${isChild ? 'bg-muted/25 ml-3' : 'bg-card'}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-mono tabular-nums text-muted-foreground">
                                #{idx + 1}
                              </span>
                              <select
                                aria-label={t('stockIn.csvImport.typeCol')}
                                value={row.item_type}
                                onChange={(e) =>
                                  onUpdateLineItem?.(row.tempId, 'item_type', e.target.value)
                                }
                                className="h-10 sm:h-9 rounded-md border border-border bg-background px-2 text-base sm:text-xs font-medium text-foreground cursor-pointer"
                              >
                                <option value="PARENT">{t('stockIn.manualDialog.typeParent')}</option>
                                <option value="CHILD">{t('stockIn.manualDialog.typeChild')}</option>
                              </select>
                            </div>

                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => onRemoveLineItem?.(row.tempId)}
                              aria-label={t('common.delete')}
                              className="h-11 w-11 text-muted-foreground hover:text-destructive rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" strokeWidth={1.5} />
                            </Button>
                          </div>

                          <div className="space-y-1.5">
                            <span className="text-xs font-medium text-foreground block">
                              {t('stockIn.csvImport.fields.name')} *
                            </span>
                            <MasterItemCombobox
                              value={row.name}
                              sku={row.sku}
                              itemId={row.item_id || null}
                              masterItems={masterItems}
                              loading={masterItemsLoading}
                              required={true}
                              onChangeName={(val) => onUpdateLineItem?.(row.tempId, 'name', val)}
                              onSelectMasterItem={(picked) =>
                                onSelectMasterItem?.(row.tempId, picked)
                              }
                              onUnlinkMasterItem={() => onUnlinkMasterItem?.(row.tempId)}
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <label className="space-y-1 text-xs">
                              <span className="text-muted-foreground block">
                                {t('stockIn.csvImport.fields.sku')}
                              </span>
                              <Input
                                aria-label={t('stockIn.csvImport.fields.sku')}
                                placeholder={t('stockIn.manualDialog.skuPlaceholder')}
                                value={row.sku}
                                onChange={(e) =>
                                  onUpdateLineItem?.(row.tempId, 'sku', e.target.value)
                                }
                                className="h-11 text-base sm:text-xs font-mono rounded-md bg-background"
                              />
                            </label>

                            <label className="space-y-1 text-xs">
                              <span className="text-muted-foreground block">
                                {t('stockIn.csvImport.fields.quantity')} *
                              </span>
                              <Input
                                aria-label={t('stockIn.csvImport.fields.quantity')}
                                type="number"
                                min="1"
                                required
                                value={row.quantity ?? ''}
                                onChange={(e) =>
                                  onUpdateLineItem?.(row.tempId, 'quantity', e.target.value)
                                }
                                className="h-11 text-right text-base sm:text-sm font-medium tabular-nums rounded-md bg-background"
                              />
                            </label>
                          </div>

                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => toggleRowExpanded(row, idx)}
                            className="w-full min-h-[44px] px-2 flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground hover:text-foreground rounded-md border border-border/60 transition-colors cursor-pointer"
                          >
                            <span className="truncate">{t('stockIn.manualDialog.extraDetails')}</span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {rowSerialCount > 0 && (
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${rowSnBadgeClass}`}
                                >
                                  {t('stockIn.serials.summaryBadge', {
                                    count: rowSerialCount,
                                    quantity: rowQty,
                                  })}
                                </span>
                              )}
                              {expanded ? (
                                <ChevronUp className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" />
                              ) : (
                                <ChevronDown className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" />
                              )}
                            </div>
                          </button>

                          {expanded && (
                            <div className="space-y-3 pt-1">
                              <div className="grid grid-cols-2 gap-3">
                                <label className="space-y-1 text-xs">
                                  <span className="text-muted-foreground block">
                                    {t('stockIn.csvImport.fields.model')}
                                  </span>
                                  <Input
                                    aria-label={t('stockIn.csvImport.fields.model')}
                                    placeholder={t('stockIn.csvImport.fields.model')}
                                    value={row.model}
                                    onChange={(e) =>
                                      onUpdateLineItem?.(row.tempId, 'model', e.target.value)
                                    }
                                    className="h-10 text-base sm:text-xs rounded-md bg-background"
                                  />
                                </label>

                                <label className="space-y-1 text-xs">
                                  <span className="text-muted-foreground block">
                                    {t('stockIn.csvImport.fields.unit')}
                                  </span>
                                  <Input
                                    aria-label={t('stockIn.csvImport.fields.unit')}
                                    placeholder={t('common.defaultUnit', 'ชิ้น')}
                                    value={row.unit || ''}
                                    onChange={(e) =>
                                      onUpdateLineItem?.(row.tempId, 'unit', e.target.value)
                                    }
                                    className="h-10 text-base sm:text-xs rounded-md bg-background"
                                  />
                                </label>

                                {isChild && (
                                  <label className="space-y-1 text-xs col-span-2">
                                    <span className="text-muted-foreground block">
                                      {t('stockIn.csvImport.fields.parent_sku')}
                                    </span>
                                    <Input
                                      aria-label={t('stockIn.csvImport.fields.parent_sku')}
                                      placeholder={t('stockIn.csvImport.fields.parent_sku')}
                                      value={row.parent_sku}
                                      onChange={(e) =>
                                        onUpdateLineItem?.(row.tempId, 'parent_sku', e.target.value)
                                      }
                                      className="h-10 text-base sm:text-xs font-mono rounded-md bg-background"
                                    />
                                  </label>
                                )}

                                <label className="space-y-1 text-xs col-span-2">
                                  <span className="text-muted-foreground block">
                                    {t('stockIn.csvImport.fields.part_number')}
                                  </span>
                                  <Input
                                    aria-label={t('stockIn.csvImport.fields.part_number')}
                                    placeholder="Part No."
                                    value={row.part_number}
                                    onChange={(e) =>
                                      onUpdateLineItem?.(row.tempId, 'part_number', e.target.value)
                                    }
                                    className="h-10 text-base sm:text-xs font-mono rounded-md bg-background"
                                  />
                                </label>

                                <label className="space-y-1 text-xs col-span-2">
                                  <span className="text-muted-foreground block">
                                    {t('stockIn.csvImport.fields.notes')}
                                  </span>
                                  <Input
                                    aria-label={t('stockIn.csvImport.fields.notes')}
                                    placeholder={t('stockIn.csvImport.fields.notes')}
                                    value={row.notes}
                                    onChange={(e) =>
                                      onUpdateLineItem?.(row.tempId, 'notes', e.target.value)
                                    }
                                    className="h-10 text-base sm:text-xs rounded-md bg-background"
                                  />
                                </label>
                              </div>

                              <div className="pt-2 border-t border-border/50 space-y-2.5">
                                <span className="text-[11px] font-medium text-muted-foreground block">
                                  {t('stockIn.manualDialog.masterFieldsTitle')}
                                </span>
                                <div className="grid grid-cols-1 gap-2.5">
                                  <label className="space-y-1 text-xs">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-muted-foreground block">
                                        {t('items.dialogs.source')}
                                      </span>
                                      {masterLocks.source && (
                                        <span
                                          title={t('stockIn.manualDialog.masterFieldLockedTitle')}
                                          className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground"
                                        >
                                          <Lock className="w-2.5 h-2.5" strokeWidth={1.75} aria-hidden="true" />
                                          {t('stockIn.manualDialog.masterFieldLockedHint')}
                                        </span>
                                      )}
                                    </div>
                                    <select
                                      aria-label={t('items.dialogs.source')}
                                      value={row.source || ''}
                                      disabled={isSubmitting || masterLocks.source}
                                      onChange={(e) =>
                                        onUpdateLineItem?.(row.tempId, 'source', e.target.value)
                                      }
                                      className="h-11 w-full rounded-md border border-input bg-background px-3 text-base sm:text-xs text-foreground cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-1 focus:ring-ring"
                                    >
                                      <option value="">{t('items.dialogs.selectSource')}</option>
                                      <option value="Local">{t('items.sources.local')}</option>
                                      <option value="Import">{t('items.sources.import')}</option>
                                      {row.source &&
                                        row.source !== 'Local' &&
                                        row.source !== 'Import' && (
                                          <option value={row.source}>{row.source}</option>
                                        )}
                                    </select>
                                  </label>

                                  <label className="space-y-1 text-xs">
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="text-muted-foreground block">
                                        {t('items.dialogs.category')}
                                      </span>
                                      {masterLocks.category_id && (
                                        <span
                                          title={t('stockIn.manualDialog.masterFieldLockedTitle')}
                                          className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground"
                                        >
                                          <Lock className="w-2.5 h-2.5" strokeWidth={1.75} aria-hidden="true" />
                                          {t('stockIn.manualDialog.masterFieldLockedHint')}
                                        </span>
                                      )}
                                    </div>
                                    <select
                                      aria-label={t('items.dialogs.category')}
                                      value={row.category_id || ''}
                                      disabled={isSubmitting || masterLocks.category_id}
                                      onChange={(e) =>
                                        onUpdateLineItem?.(
                                          row.tempId,
                                          'category_id',
                                          e.target.value
                                        )
                                      }
                                      className="h-11 w-full rounded-md border border-input bg-background px-3 text-base sm:text-xs text-foreground cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-1 focus:ring-ring"
                                    >
                                      <option value="">{t('items.dialogs.selectCategory')}</option>
                                      {categories.map((cat) => (
                                        <option key={cat.id} value={cat.id}>
                                          {cat.name}
                                        </option>
                                      ))}
                                    </select>
                                  </label>

                                  <LineItemImageField
                                    inputId={`mobile-item-image-${row.tempId}`}
                                    imageUrl={row.image_url || ''}
                                    locked={masterLocks.image_url}
                                    uploading={uploadingItemImageRowId === row.tempId}
                                    disabled={isSubmitting}
                                    compact={false}
                                    onUploadFile={(file) =>
                                      onUploadLineItemImage?.(row.tempId, file)
                                    }
                                    onClearImage={() =>
                                      onUpdateLineItem?.(row.tempId, 'image_url', '')
                                    }
                                    t={t}
                                  />
                                </div>
                              </div>

                              <div className="pt-2 border-t border-border/50">
                                <MultiSerialInput
                                  id={`mobile-sn-${row.tempId}`}
                                  value={row.serial_number || ''}
                                  quantity={row.quantity}
                                  onChange={(nextRaw) =>
                                    onUpdateLineItem?.(row.tempId, 'serial_number', nextRaw)
                                  }
                                  crossRowDuplicates={rowCrossDups}
                                  inStockClashes={rowClashes}
                                  showSubmitError={serialSubmitAttempted}
                                  disabled={isSubmitting}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {/* Summary Strip */}
              <div className="flex items-center justify-between gap-2 flex-wrap rounded-lg bg-muted/30 px-4 py-3 border border-border text-sm">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="text-muted-foreground">
                    {t('stockIn.totalItems')}:{' '}
                    <span className="font-mono font-medium tabular-nums text-foreground">
                      {totalItemsCount}
                    </span>
                  </span>
                  {totalSerialsCount > 0 && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-mono font-medium bg-muted text-foreground border border-border">
                      {t('stockIn.serials.totalSerialsBadge', { count: totalSerialsCount })}
                    </span>
                  )}
                  {checkingSerials && (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />
                      <span>{t('stockIn.serials.checkingInStock')}</span>
                    </span>
                  )}
                </div>
                <span className="text-muted-foreground">
                  {t('stockIn.totalUnits')}:{' '}
                  <span className="font-mono font-medium tabular-nums text-foreground">
                    {totalQuantitySum.toLocaleString()} {t('common.piece')}
                  </span>
                </span>
              </div>

              {!serialValidation.valid && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 space-y-1"
                >
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{t('stockIn.serials.validationBannerTitle')}</span>
                  </div>
                  {serialValidation.duplicateSerials.length > 0 && (
                    <div className="break-words">
                      • {t('stockIn.serials.duplicateInlineError', {
                        serials: serialValidation.duplicateSerials.join(', '),
                      })}
                    </div>
                  )}
                  {serialValidation.clashingSerials.length > 0 && (
                    <div className="break-words">
                      • {t('stockIn.serials.inStockClashError', {
                        serials: serialValidation.clashingSerials.join(', '),
                      })}
                    </div>
                  )}
                  {serialValidation.errors.some((e) => e.code === 'count_exceeds_quantity') && (
                    <div>• {t('stockIn.serials.toastCountExceeds')}</div>
                  )}
                  {serialSubmitAttempted &&
                    serialValidation.errors.some((e) => e.code === 'count_mismatch') && (
                      <div>• {t('stockIn.serials.toastCountMismatch')}</div>
                    )}
                </div>
              )}
            </section>
          </div>

          <DialogFooter className="gap-2 border-t border-border pt-4 flex-wrap sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              disabled={isBusy}
              className="rounded-md min-h-[44px] sm:min-h-9 sm:h-9 px-3 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer disabled:opacity-50"
              onClick={handleRequestClose}
            >
              {t('common.cancel')}
            </Button>

            <div className="flex items-center gap-2 flex-wrap">
              <Button
                type="button"
                variant="outline"
                disabled={!canSubmit}
                onClick={() => onSubmitWithStatus?.(STOCK_IN_STATUSES.DRAFT)}
                className="min-h-[44px] sm:min-h-9 sm:h-9 px-3 rounded-md font-medium text-xs gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
                <span>
                  {isEditingDraft
                    ? t('stockIn.workflow.updateDraft')
                    : t('stockIn.workflow.saveDraft')}
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={!canSubmit}
                onClick={() => onSubmitWithStatus?.(STOCK_IN_STATUSES.PENDING_APPROVAL)}
                className="min-h-[44px] sm:min-h-9 sm:h-9 px-3 rounded-md font-medium text-xs gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
                <span>{t('stockIn.workflow.submitForApproval')}</span>
              </Button>

              <Button
                type="submit"
                disabled={!canSubmit}
                className="min-h-[44px] sm:min-h-9 sm:h-9 px-4 rounded-md font-medium text-xs bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 shrink-0 animate-spin" strokeWidth={1.5} />
                    <span>{t('stockIn.manualDialog.submittingBtn')}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                    <span>{t('stockIn.manualDialog.submitBtn')}</span>
                  </>
                )}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <AlertDialog open={showDiscardConfirm} onOpenChange={setShowDiscardConfirm}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t('stockIn.manualDialog.unsavedTitle', 'Discard unsaved stock-in draft?')}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(
              'stockIn.manualDialog.unsavedDesc',
              'You have entered items, serial numbers, or notes that have not been saved. Closing now will discard these changes.'
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
            {t('stockIn.manualDialog.keepEditing', 'Keep Editing')}
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={handleConfirmDiscard}>
            {t('stockIn.manualDialog.discardChanges', 'Discard & Close')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
};

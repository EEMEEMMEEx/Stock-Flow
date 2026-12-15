import { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Building2,
  CheckCircle2,
  Columns3,
  CornerDownRight,
  FileSpreadsheet,
  Filter,
  Info,
  Layers,
  Link2,
  MapPin,
  PlusCircle,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ProjectLocationSelector } from '@/components/common/ProjectLocationSelector';
import { useTranslation } from '@/i18n';
import { formatI18nNumber } from '@/lib/i18n-format';
import { IMPORT_FIELD_SPECS } from '@/lib/stockInImport';
import { extractItemSerials } from '@/lib/stockInSerials';

export const StockInImportPreviewModal = ({
  open,
  onOpenChange,
  importFileName,
  importEncoding,
  sheetNames = [],
  activeSheet = '',
  onChangeSheet,
  parseMode = 'auto',
  onChangeParseMode,
  rawSheetRows = [],
  headerRowIndex = 0,
  onChangeHeaderRowIndex,
  detectedHeaders = [],
  columnMapping = {},
  onChangeColumnMapping,
  projects = [],
  previewProjectId,
  onChangePreviewProject,
  previewProjectManuallySelected = false,
  warehouseMatchNotice = { status: 'idle', unmatchedWarehouses: [] },
  csvDetectedWarehouses = [],
  selectedQtySource = 'คงเหลือ',
  onChangeQtySource,
  onlyPositiveFilter = true,
  onToggleOnlyPositive,
  previewItems = [],
  matchSummary = { total: 0, matched: 0, newCount: 0, similarWarningCount: 0 },
  masterItemsLoading = false,
  matchStatusFilter = 'all',
  onChangeMatchStatusFilter,
  previewSearch = '',
  onChangePreviewSearch,
  onRemovePreviewItem,
  onLinkSimilarItem,
  onApplyToForm,
  onDirectSubmit,
  isSubmitting = false,
}) => {
  const { t } = useTranslation();

  const headerRowOptions = useMemo(() => {
    const limit = Math.min(rawSheetRows.length, 15);
    const options = [];
    for (let i = 0; i < limit; i += 1) {
      const snippet = (rawSheetRows[i] || [])
        .filter((cell) => String(cell ?? '').trim() !== '')
        .slice(0, 4)
        .join(' | ');
      options.push({
        index: i,
        label: `${t('stockIn.csvImport.rowLabel', { row: i + 1 })}${snippet ? ` — ${snippet.slice(0, 60)}` : ''}`,
      });
    }
    return options;
  }, [rawSheetRows, t]);

  const filteredItems = useMemo(() => {
    const query = previewSearch.trim().toLowerCase();
    return previewItems.filter((item) => {
      if (matchStatusFilter === 'matched' && item.match_status !== 'matched') return false;
      if (matchStatusFilter === 'new' && item.match_status !== 'new') return false;
      if (!query) return true;
      const itemSerials = extractItemSerials(item);
      return (
        (item.name && item.name.toLowerCase().includes(query)) ||
        (item.sku && item.sku.toLowerCase().includes(query)) ||
        (item.model && item.model.toLowerCase().includes(query)) ||
        (item.part_number && item.part_number.toLowerCase().includes(query)) ||
        (item.notes && item.notes.toLowerCase().includes(query)) ||
        itemSerials.some((sn) => sn.toLowerCase().includes(query))
      );
    });
  }, [previewItems, matchStatusFilter, previewSearch]);

  const previewTotalQty = useMemo(
    () => previewItems.reduce((sum, item) => sum + (parseInt(item.quantity, 10) || 0), 0),
    [previewItems]
  );

  const missingRequiredMapping =
    parseMode === 'custom' &&
    (columnMapping.name === undefined ||
      columnMapping.name === '' ||
      columnMapping.quantity === undefined ||
      columnMapping.quantity === '');

  const encodingLabel = (importEncoding || '').toUpperCase();

  const unmatchedWarehouses = Array.isArray(warehouseMatchNotice?.unmatchedWarehouses)
    ? warehouseMatchNotice.unmatchedWarehouses
    : [];
  const unmatchedWarehousesLabel = unmatchedWarehouses.join(', ') || '-';
  let warehouseNotice = null;
  if (warehouseMatchNotice?.status === 'no-warehouse' && !previewProjectManuallySelected) {
    warehouseNotice = {
      variant: 'hint',
      message: t('stockIn.csvImport.warehouseNoColumnHint'),
    };
  } else if (parseMode === 'auto') {
    if (warehouseMatchNotice?.status === 'no-match') {
      warehouseNotice = {
        variant: 'warning',
        message: previewProjectManuallySelected
          ? t('stockIn.csvImport.warehouseUnmatchedWarning', {
              warehouses: unmatchedWarehousesLabel,
            })
          : t('stockIn.csvImport.warehouseNoMatchHint', {
              warehouses: unmatchedWarehousesLabel,
            }),
      };
    } else if (unmatchedWarehouses.length > 0) {
      warehouseNotice = {
        variant: 'warning',
        message: t('stockIn.csvImport.warehouseUnmatchedWarning', {
          warehouses: unmatchedWarehousesLabel,
        }),
      };
    }
  }

  const handleDialogOpenChange = (nextOpen) => {
    if (!nextOpen && isSubmitting) return;
    onOpenChange?.(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        className="max-w-6xl max-h-[92vh] overflow-hidden flex flex-col p-6 rounded-xl bg-card border border-border shadow-xl"
        onEscapeKeyDown={(e) => {
          if (isSubmitting) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (isSubmitting) e.preventDefault();
        }}
      >
        <DialogHeader className="pb-3 border-b border-border/40 shrink-0">
          <DialogDescription className="sr-only">
            {t('stockIn.csvImport.modalTitle')}
          </DialogDescription>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-lg font-bold flex items-center gap-2 text-foreground flex-wrap">
                  <span>{t('stockIn.csvImport.modalTitle')}</span>
                  {encodingLabel && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-muted text-muted-foreground border border-border/70">
                      {encodingLabel}
                    </span>
                  )}
                </DialogTitle>
                <div className="flex items-center gap-2 flex-wrap mt-0.5 text-xs text-muted-foreground">
                  <span className="truncate max-w-xs sm:max-w-md">
                    {t('stockIn.csvImport.fileLabel')}:{' '}
                    <strong className="text-foreground">{importFileName || 'Spreadsheet'}</strong>
                  </span>
                  {sheetNames.length > 1 && (
                    <label className="inline-flex items-center gap-1.5">
                      <span>{t('stockIn.csvImport.sheetLabel')}:</span>
                      <select
                        aria-label={t('stockIn.csvImport.sheetLabel')}
                        value={activeSheet}
                        onChange={(e) => onChangeSheet?.(e.target.value)}
                        className="h-7 px-2 rounded-md border border-border bg-background text-foreground text-base sm:text-xs font-medium cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        {sheetNames.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2 py-0.5 rounded text-xs font-mono font-medium bg-muted text-foreground border border-border/80">
                {t('stockIn.totalItems')}: {previewItems.length}
              </span>
              <span className="px-2 py-0.5 rounded text-xs font-mono font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                {t('stockIn.csvImport.matchedCount', { count: matchSummary.matched })}
              </span>
              <span className="px-2 py-0.5 rounded text-xs font-mono font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                {t('stockIn.csvImport.newCount', { count: matchSummary.newCount })}
              </span>
              <span className="px-2 py-0.5 rounded text-xs font-mono font-medium bg-muted text-foreground border border-border/80">
                {t('stockIn.totalUnits')}: {formatI18nNumber(previewTotalQty)} {t('common.piece')}
              </span>
            </div>
          </div>
        </DialogHeader>

        <div className="py-4 space-y-4 overflow-y-auto flex-1 pr-1">
          <div className="bg-muted/30 p-3.5 rounded-xl border border-border space-y-3">
            <ProjectLocationSelector
              id="preview-project-selector"
              projects={projects}
              value={previewProjectId}
              onChange={onChangePreviewProject}
              required={true}
              mode="dual"
              size="sm"
              label={t('stockIn.csvImport.chooseProjectDestination')}
              showSummaryCard={false}
              hideProjectName={true}
            />

            {warehouseNotice && (
              <div
                role="status"
                data-testid="warehouse-match-notice"
                data-notice-variant={warehouseNotice.variant}
                className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                  warehouseNotice.variant === 'warning'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
                    : 'bg-blue-500/10 border-blue-500/25 text-blue-800 dark:text-blue-200'
                }`}
              >
                {warehouseNotice.variant === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{warehouseNotice.message}</span>
              </div>
            )}

            <div className="pt-2 border-t border-border/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Button
                  type="button"
                  size="xs"
                  variant={parseMode === 'auto' ? 'default' : 'outline'}
                  onClick={() => onChangeParseMode?.('auto')}
                  className="min-h-[44px] sm:min-h-7 h-auto py-1 px-2.5 rounded-lg text-xs font-semibold gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('stockIn.csvImport.modeAuto')}</span>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={parseMode === 'custom' ? 'default' : 'outline'}
                  onClick={() => onChangeParseMode?.('custom')}
                  className="min-h-[44px] sm:min-h-7 h-auto py-1 px-2.5 rounded-lg text-xs font-semibold gap-1.5 cursor-pointer"
                >
                  <Columns3 className="w-3.5 h-3.5" />
                  <span>{t('stockIn.csvImport.modeCustomMapping')}</span>
                </Button>
              </div>

              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={onToggleOnlyPositive}
                aria-pressed={onlyPositiveFilter}
                className="min-h-[44px] sm:min-h-7 h-auto py-1 px-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground gap-1.5 self-start sm:self-auto cursor-pointer"
              >
                {onlyPositiveFilter ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{t('stockIn.csvImport.filterPositiveOnly')}</span>
                  </>
                ) : (
                  <>
                    <Layers className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{t('common.all')}</span>
                  </>
                )}
              </Button>
            </div>

            {parseMode === 'auto' && (
              <div className="pt-2 border-t border-border/40 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                  <Filter className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>{t('stockIn.csvImport.detectedWarehouses')}:</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Button
                    type="button"
                    size="xs"
                    variant={selectedQtySource === 'คงเหลือ' ? 'default' : 'outline'}
                    onClick={() => onChangeQtySource?.('คงเหลือ')}
                    aria-pressed={selectedQtySource === 'คงเหลือ'}
                    className={`min-h-[44px] sm:min-h-7 h-auto py-1 px-2.5 rounded-lg text-xs font-bold cursor-pointer transition-all flex items-center gap-1 ${
                      selectedQtySource === 'คงเหลือ'
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'border-border/60 hover:bg-muted'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>{t('stockIn.qtySourceTotal')}</span>
                  </Button>

                  {csvDetectedWarehouses.map((wh) => {
                    const isSelected = selectedQtySource === wh;
                    return (
                      <Button
                        key={wh}
                        type="button"
                        size="xs"
                        variant={isSelected ? 'default' : 'outline'}
                        onClick={() => onChangeQtySource?.(wh)}
                        aria-pressed={isSelected}
                        className={`min-h-[44px] sm:min-h-7 h-auto py-1 px-2.5 rounded-lg text-xs font-bold cursor-pointer transition-all flex items-center gap-1 ${
                          isSelected
                            ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-2xs'
                            : 'border-border/60 hover:bg-muted text-foreground'
                        }`}
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        <span>{wh}</span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}

            {parseMode === 'custom' && (
              <div className="pt-2 border-t border-border/40 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-foreground">
                    <span>{t('stockIn.csvImport.headerRowLabel')}:</span>
                    <select
                      aria-label={t('stockIn.csvImport.headerRowLabel')}
                      value={headerRowIndex}
                      onChange={(e) => onChangeHeaderRowIndex?.(Number(e.target.value))}
                      className="h-8 px-2.5 rounded-lg border border-border bg-background text-foreground text-base sm:text-xs max-w-xs sm:max-w-md cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary"
                    >
                      {headerRowOptions.map((opt) => (
                        <option key={opt.index} value={opt.index}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span className="text-[11px] text-muted-foreground">
                    {t('stockIn.csvImport.mappingHint')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {IMPORT_FIELD_SPECS.map((field) => {
                    const currentVal =
                      columnMapping[field.key] !== undefined && columnMapping[field.key] !== null
                        ? String(columnMapping[field.key])
                        : '';
                    return (
                      <label
                        key={field.key}
                        className="flex flex-col gap-1 text-xs bg-background/70 p-2 rounded-lg border border-border/70"
                      >
                        <span className="font-semibold text-foreground flex items-center gap-1">
                          <span>{t(`stockIn.csvImport.fields.${field.key}`)}</span>
                          {field.required && <span className="text-destructive">*</span>}
                        </span>
                        <select
                          aria-label={t(`stockIn.csvImport.fields.${field.key}`)}
                          value={currentVal}
                          onChange={(e) =>
                            onChangeColumnMapping?.(
                              field.key,
                              e.target.value === '' ? undefined : Number(e.target.value)
                            )
                          }
                          className="h-8 px-2 rounded-md border border-border bg-background text-foreground text-base sm:text-xs cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary"
                        >
                          <option value="">{t('stockIn.csvImport.unmappedOption')}</option>
                          {detectedHeaders.map((col) => (
                            <option key={col.index} value={String(col.index)}>
                              {col.label}
                              {col.sample ? ` (${col.sample.slice(0, 24)})` : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                </div>

                {missingRequiredMapping && (
                  <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{t('stockIn.csvImport.missingRequiredMapping')}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {parseMode === 'auto' && selectedQtySource !== 'คงเหลือ' && (
            <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <MapPin className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>
                  {t('stockIn.csvImport.activeSourceBanner')}:{' '}
                  <strong className="text-indigo-600 dark:text-indigo-300">{selectedQtySource}</strong>
                </span>
              </span>
              <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                {previewItems.length} ({formatI18nNumber(previewTotalQty)} {t('common.piece')})
              </span>
            </div>
          )}

          {matchSummary.similarWarningCount > 0 && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                {t('stockIn.csvImport.similarWarningBanner', {
                  count: matchSummary.similarWarningCount,
                })}
              </span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label={t('stockIn.csvImport.searchPreviewPlaceholder')}
                  placeholder={t('stockIn.csvImport.searchPreviewPlaceholder')}
                  value={previewSearch}
                  onChange={(e) => onChangePreviewSearch?.(e.target.value)}
                  className="pl-8 h-8 text-base sm:text-xs rounded-lg"
                />
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                {[
                  { key: 'all', label: `${t('common.all')} (${previewItems.length})` },
                  {
                    key: 'matched',
                    label: t('stockIn.csvImport.matchedCount', { count: matchSummary.matched }),
                  },
                  {
                    key: 'new',
                    label: t('stockIn.csvImport.newCount', { count: matchSummary.newCount }),
                  },
                ].map((tab) => (
                  <Button
                    key={tab.key}
                    type="button"
                    size="xs"
                    variant={matchStatusFilter === tab.key ? 'default' : 'outline'}
                    onClick={() => onChangeMatchStatusFilter?.(tab.key)}
                    className="min-h-[44px] sm:min-h-7 h-auto py-1 px-2.5 rounded-lg text-xs font-medium cursor-pointer"
                  >
                    {tab.label}
                  </Button>
                ))}
              </div>
            </div>

            <span className="text-xs text-muted-foreground shrink-0">
              {masterItemsLoading
                ? t('common.loading')
                : t('stockIn.csvImport.showingFilteredCount', {
                    shown: filteredItems.length,
                    total: previewItems.length,
                  })}
            </span>
          </div>

          <div className="border border-border rounded-xl overflow-hidden shadow-xs max-h-[40vh] overflow-y-auto overflow-x-auto">
            <Table className="min-w-[920px]" aria-label={t('stockIn.csvImport.modalTitle')}>
              <TableHeader className="bg-muted/60 sticky top-0 z-10 backdrop-blur text-xs">
                <TableRow className="border-b">
                  <TableHead className="w-[4%] text-center">#</TableHead>
                  <TableHead className="w-[12%]">{t('stockIn.csvImport.matchStatusCol')}</TableHead>
                  <TableHead className="w-[7%]">{t('stockIn.csvImport.typeCol')}</TableHead>
                  <TableHead className="w-[11%]">{t('stockIn.csvImport.previewTable.itemCode')}</TableHead>
                  <TableHead className="w-[22%]">{t('stockIn.csvImport.previewTable.itemName')}</TableHead>
                  <TableHead className="w-[10%]">{t('stockIn.csvImport.previewTable.model')}</TableHead>
                  <TableHead className="w-[7%] text-right">
                    {t('stockIn.csvImport.previewTable.quantity')}
                  </TableHead>
                  <TableHead className="w-[16%]">{t('stockIn.csvImport.previewTable.serialNumbers')}</TableHead>
                  <TableHead className="w-[8%]">{t('stockIn.csvImport.fields.notes')}</TableHead>
                  <TableHead className="w-[3%] text-center">{t('common.delete')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-xs">
                {filteredItems.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10} className="text-center py-8 text-muted-foreground">
                      {t('stockIn.csvImport.noItemsMatch')}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredItems.map((item, idx) => {
                    const isChild = item.item_type === 'CHILD';
                    const isMatched = item.match_status === 'matched';
                    const itemSerials = extractItemSerials(item);
                    const qty = parseInt(item.quantity, 10) || 0;
                    const snMismatch = itemSerials.length > 0 && itemSerials.length !== qty;

                    return (
                      <TableRow
                        key={item.tempId || idx}
                        className={`hover:bg-muted/30 transition-colors ${isChild ? 'bg-blue-50/20 dark:bg-blue-950/10' : ''}`}
                      >
                        <TableCell className="text-center font-mono text-muted-foreground">
                          {item.no || idx + 1}
                        </TableCell>

                        <TableCell>
                          {isMatched ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                <CheckCircle2 className="w-3 h-3 shrink-0" />
                                <span>
                                  {item.match_by === 'sku'
                                    ? t('stockIn.csvImport.statusMatchedSku')
                                    : t('stockIn.csvImport.statusMatchedName')}
                                </span>
                              </span>
                              {item.matched_item?.name && item.matched_item.name !== item.name && (
                                <div className="text-[11px] text-muted-foreground truncate max-w-[150px]">
                                  → {item.matched_item.name}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                <PlusCircle className="w-3 h-3 shrink-0" />
                                <span>{t('stockIn.csvImport.statusNewItem')}</span>
                              </span>
                              {item.similar_item && (
                                <div className="flex flex-col gap-0.5">
                                  <span className="text-[11px] text-amber-700 dark:text-amber-300 truncate max-w-[150px]">
                                    {t('stockIn.csvImport.similarItemHint', {
                                      name: item.similar_item.name,
                                    })}
                                  </span>
                                  {onLinkSimilarItem && (
                                    <button
                                      type="button"
                                      onClick={() => onLinkSimilarItem(item.tempId, item.similar_item)}
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline cursor-pointer w-fit"
                                    >
                                      <Link2 className="w-3 h-3" />
                                      <span>{t('stockIn.csvImport.useExistingItem')}</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </TableCell>

                        <TableCell>
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-medium border ${
                              isChild
                                ? 'bg-muted text-muted-foreground border-border/60'
                                : 'bg-muted text-foreground border-border/80'
                            }`}
                          >
                            <span>{isChild ? 'CHILD' : 'PARENT'}</span>
                            {isChild && <CornerDownRight className="w-3 h-3 text-muted-foreground/70 shrink-0" />}
                          </span>
                        </TableCell>

                        <TableCell className="font-mono text-muted-foreground text-xs">
                          {item.part_number || item.sku || '—'}
                        </TableCell>

                        <TableCell className={isChild ? 'pl-6' : ''}>
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1">
                              {isChild && (
                                <CornerDownRight className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0 select-none" />
                              )}
                              <span className="font-semibold text-foreground">{item.name}</span>
                            </div>
                            {item.parent_sku && isChild && (
                              <div className="text-xs text-muted-foreground font-mono pl-3">
                                Parent: {item.parent_sku}
                              </div>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="text-muted-foreground">{item.model || '—'}</TableCell>

                        <TableCell className="text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm align-top">
                          +{item.quantity}
                        </TableCell>

                        <TableCell className="align-top text-xs">
                          {itemSerials.length > 0 ? (
                            <div className="space-y-1">
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                                  snMismatch
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                }`}
                              >
                                {t('stockIn.serials.summaryBadge', {
                                  count: itemSerials.length,
                                  quantity: qty,
                                })}
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {itemSerials.map((sn, snIdx) => (
                                  <span
                                    key={`${sn}-${snIdx}`}
                                    className="inline-block px-1.5 py-0.5 rounded bg-muted/80 text-foreground border border-border/70 text-[10px] font-mono break-all"
                                  >
                                    {sn}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>

                        <TableCell className="align-top text-xs text-muted-foreground break-words">
                          {item.notes || '—'}
                        </TableCell>

                        <TableCell className="text-center">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => onRemovePreviewItem?.(item.tempId)}
                            className="h-11 sm:h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 text-muted-foreground hover:text-destructive rounded-lg cursor-pointer flex items-center justify-center mx-auto"
                            aria-label={t('common.delete')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-between border-t border-border/40 pt-3 shrink-0">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            className="rounded-lg h-11 sm:h-9 px-4 text-xs font-semibold cursor-pointer disabled:opacity-50"
            onClick={() => handleDialogOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting || previewItems.length === 0}
              onClick={onApplyToForm}
              className="rounded-lg h-11 sm:h-9 px-4 text-xs font-semibold gap-1.5 border-border text-foreground hover:bg-muted cursor-pointer disabled:opacity-50"
            >
              <span>{t('common.edit')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>

            <Button
              type="button"
              disabled={isSubmitting || !previewProjectId || previewItems.length === 0 || missingRequiredMapping}
              onClick={onDirectSubmit}
              className="rounded-lg h-11 sm:h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold gap-2 shadow-xs cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{t('stockIn.toasts.submitting')}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{t('stockIn.csvImport.importBtn', { count: previewItems.length })}</span>
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

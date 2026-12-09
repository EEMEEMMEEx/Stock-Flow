import {
  AlertCircle,
  Building2,
  Check,
  Edit3,
  FileEdit,
  ImageIcon,
  Lock,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { resolveStorageUrl, handleStorageImageError } from '@/lib/r2Storage';

export const ItemEditModal = ({
  open,
  onOpenChange,
  onSubmit,
  formData,
  setFormData,
  formErrors,
  setFormErrors,
  categories,
  projectsList,
  uploadingImage,
  onImageUpload,
  allowDirectStockAdjustment,
  canAdjustStock,
  adjustProjectId,
  onProjectChangeForAdjustment,
  currentStockQty,
  newStockQty,
  setNewStockQty,
  stockAdjustReason,
  setStockAdjustReason,
  isAdjustingStock,
  onCancel,
  t,
}) => {
  const parsedNewQty = parseInt(newStockQty, 10);
  const hasStockDelta = parsedNewQty !== currentStockQty && !isNaN(parsedNewQty);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-[480px] rounded-xl border-border bg-card shadow-lg"
        onEscapeKeyDown={(e) => {
          if (isAdjustingStock || uploadingImage) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (isAdjustingStock || uploadingImage) e.preventDefault();
        }}
      >
        <form onSubmit={onSubmit} noValidate>
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <Edit3 className="w-5 h-5 text-primary" aria-hidden="true" />
              <span>{t('items.dialogs.editItemTitle')}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {t('items.dialogs.editItemDesc', 'Update item details, image, and optional direct stock adjustment.')}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-name" className="text-xs font-semibold">
                {t('items.dialogs.itemName')} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="edit-name"
                required
                aria-invalid={Boolean(formErrors.name)}
                aria-describedby={formErrors.name ? 'edit-name-error' : undefined}
                value={formData.name}
                onChange={(e) => {
                  setFormData({ ...formData, name: e.target.value });
                  if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: undefined }));
                }}
                className="rounded-lg font-medium"
              />
              {formErrors.name && (
                <p id="edit-name-error" role="alert" className="text-xs text-destructive flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{formErrors.name}</span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-model" className="text-xs font-semibold">
                  {t('items.dialogs.model')} <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-model"
                  value={formData.model}
                  onChange={(e) => setFormData({ ...formData, model: e.target.value })}
                  placeholder={t('items.dialogs.enterModel')}
                  className="rounded-lg"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-sku" className="text-xs font-semibold">
                  {t('items.dialogs.sku')}
                </Label>
                <Input
                  id="edit-sku"
                  value={formData.sku}
                  onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                  className="rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-source" className="text-xs font-semibold">
                  {t('items.dialogs.source')}
                </Label>
                <select
                  id="edit-source"
                  className="flex h-11 sm:h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-base sm:text-xs font-medium"
                  value={formData.source}
                  onChange={(e) => setFormData({ ...formData, source: e.target.value })}
                >
                  <option value="">{t('items.dialogs.selectSource')}</option>
                  <option value="Local">{t('items.sources.local')}</option>
                  <option value="Import">{t('items.sources.import')}</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-vendor" className="text-xs font-semibold">
                  {t('items.dialogs.vendor')}
                </Label>
                <Input
                  id="edit-vendor"
                  value={formData.vendor}
                  onChange={(e) => setFormData({ ...formData, vendor: e.target.value })}
                  placeholder={t('items.dialogs.enterVendor')}
                  className="rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-category" className="text-xs font-semibold">
                  {t('items.dialogs.category')}
                </Label>
                <select
                  id="edit-category"
                  className="flex h-11 sm:h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-base sm:text-xs font-medium"
                  value={formData.category_id}
                  onChange={(e) => setFormData({ ...formData, category_id: e.target.value })}
                >
                  <option value="">{t('items.dialogs.selectCategory')}</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-unit" className="text-xs font-semibold">
                  {t('items.dialogs.unit')} <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="edit-unit"
                  required
                  aria-invalid={Boolean(formErrors.unit)}
                  aria-describedby={formErrors.unit ? 'edit-unit-error' : undefined}
                  value={formData.unit}
                  onChange={(e) => {
                    setFormData({ ...formData, unit: e.target.value });
                    if (formErrors.unit) setFormErrors((prev) => ({ ...prev, unit: undefined }));
                  }}
                  className="rounded-lg"
                />
                {formErrors.unit && (
                  <p id="edit-unit-error" role="alert" className="text-xs text-destructive flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{formErrors.unit}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-description" className="text-xs font-semibold">
                {t('items.dialogs.descriptionNotes')}
              </Label>
              <Input
                id="edit-description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                className="rounded-lg"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-image" className="text-xs font-semibold">
                {t('items.dialogs.itemImage')}
              </Label>
              <div className="flex items-center gap-3">
                {formData.image_url ? (
                  <img
                    src={resolveStorageUrl(formData.image_url)}
                    alt="Preview"
                    onError={(e) => handleStorageImageError(e, formData.image_url)}
                    className="w-14 h-14 object-cover rounded-lg border shadow-xs shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 bg-muted rounded-lg flex items-center justify-center border text-muted-foreground shrink-0">
                    <ImageIcon className="w-5 h-5" aria-hidden="true" />
                  </div>
                )}
                <Input
                  id="edit-image"
                  type="file"
                  accept="image/*"
                  onChange={onImageUpload}
                  disabled={uploadingImage}
                  className="rounded-lg text-base sm:text-xs"
                />
              </div>
            </div>

            {/* Section: Current Stock Adjustment */}
            <div className="pt-3 border-t border-border/40 space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold flex items-center gap-1.5 text-foreground">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                  <span>{t('items.dialogs.currentStockAdjustment')}</span>
                </Label>

                {allowDirectStockAdjustment && canAdjustStock ? (
                  <span className="text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Check className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>{t('items.dialogs.enabled')}</span>
                  </span>
                ) : (
                  <span className="text-[10px] font-bold bg-muted text-muted-foreground border border-border/40 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>{t('items.dialogs.disabled')}</span>
                  </span>
                )}
              </div>

              {!allowDirectStockAdjustment ? (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>{t('items.dialogs.directAdjustmentDisabled')}</div>
                </div>
              ) : !canAdjustStock ? (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>{t('items.dialogs.directAdjustmentNoPermission')}</div>
                </div>
              ) : (
                <div className="space-y-3 p-3 rounded-lg bg-primary/5 border border-primary/20">
                  <div className="space-y-1">
                    <Label
                      htmlFor="adjust-project"
                      className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1"
                    >
                      <Building2 className="w-3 h-3 text-primary" aria-hidden="true" />
                      <span>{t('items.dialogs.selectLocationToAdjust')}</span>
                    </Label>
                    <select
                      id="adjust-project"
                      value={adjustProjectId}
                      onChange={(e) => onProjectChangeForAdjustment(e.target.value)}
                      className="flex h-11 sm:h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-base sm:text-xs font-semibold text-foreground focus:ring-2 focus:ring-primary cursor-pointer"
                    >
                      {projectsList.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.project_code ? `${p.project_code} — ` : ''}
                          {p.name}
                          {p.location ? ` (${p.location})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3 items-end">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold text-muted-foreground">
                        {t('items.dialogs.currentStock')}
                      </Label>
                      <div className="h-11 sm:h-9 px-3 rounded-lg bg-background border border-border/80 flex items-center justify-between font-mono text-xs font-bold">
                        <span className="text-foreground">{currentStockQty}</span>
                        <span className="text-muted-foreground text-[10px]">{formData.unit || 'ชิ้น'}</span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label
                        htmlFor="adjust-new-qty"
                        className="text-[11px] font-bold text-foreground flex items-center justify-between"
                      >
                        <span>{t('items.dialogs.newStock')}</span>
                        {hasStockDelta && (
                          <span
                            className={`text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded-md ${
                              parsedNewQty > currentStockQty
                                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {parsedNewQty > currentStockQty
                              ? `+${parsedNewQty - currentStockQty}`
                              : `${parsedNewQty - currentStockQty}`}{' '}
                            {formData.unit}
                          </span>
                        )}
                      </Label>
                      <Input
                        id="adjust-new-qty"
                        type="number"
                        min="0"
                        aria-invalid={Boolean(formErrors.newStockQty)}
                        aria-describedby={formErrors.newStockQty ? 'adjust-new-qty-error' : undefined}
                        value={newStockQty}
                        onChange={(e) => {
                          setNewStockQty(e.target.value);
                          if (formErrors.newStockQty) {
                            setFormErrors((prev) => ({ ...prev, newStockQty: undefined }));
                          }
                        }}
                        className="h-11 sm:h-9 rounded-lg font-mono text-base sm:text-xs font-bold bg-background"
                        placeholder={t('items.dialogs.enterNewStock')}
                      />
                      {formErrors.newStockQty && (
                        <p id="adjust-new-qty-error" role="alert" className="text-xs text-destructive flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{formErrors.newStockQty}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {hasStockDelta && (
                    <div className="space-y-1.5 pt-1 animate-in fade-in-50 duration-200">
                      <Label
                        htmlFor="adjust-reason"
                        className="text-[11px] font-bold text-foreground flex items-center gap-1"
                      >
                        <FileEdit className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
                        <span>
                          {t('items.dialogs.adjustmentReason')} <span className="text-destructive">*</span>
                        </span>
                      </Label>
                      <textarea
                        id="adjust-reason"
                        rows={2}
                        required
                        aria-invalid={Boolean(formErrors.stockAdjustReason)}
                        aria-describedby={formErrors.stockAdjustReason ? 'adjust-reason-error' : undefined}
                        value={stockAdjustReason}
                        onChange={(e) => {
                          setStockAdjustReason(e.target.value);
                          if (formErrors.stockAdjustReason) {
                            setFormErrors((prev) => ({ ...prev, stockAdjustReason: undefined }));
                          }
                        }}
                        placeholder={t('items.dialogs.adjustmentReasonPlaceholder')}
                        className={`w-full rounded-lg border bg-background px-3 py-2 text-base sm:text-xs shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none ${
                          formErrors.stockAdjustReason ? 'border-destructive' : 'border-input'
                        }`}
                      />
                      {formErrors.stockAdjustReason && (
                        <p id="adjust-reason-error" role="alert" className="text-xs text-destructive flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{formErrors.stockAdjustReason}</span>
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              className="rounded-lg"
              disabled={isAdjustingStock || uploadingImage}
              onClick={onCancel}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={isAdjustingStock || uploadingImage}
              className="rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-medium shadow-xs gap-1.5"
            >
              {(isAdjustingStock || uploadingImage) && (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              )}
              <span>
                {uploadingImage
                  ? t('items.toasts.uploadingImage')
                  : isAdjustingStock
                  ? t('items.dialogs.saving')
                  : t('items.dialogs.updateItemAndStock')}
              </span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ItemEditModal;

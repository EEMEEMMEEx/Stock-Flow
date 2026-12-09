import { AlertCircle, RefreshCw } from 'lucide-react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export const ItemDeleteAlertDialog = ({
  open,
  onOpenChange,
  isDeleting,
  hasTransactionConflict,
  selectedItem,
  forceDeleteTarget,
  forceDeleteConfirmInput,
  onForceDeleteConfirmInputChange,
  isForceDeleteConfirmed,
  onCancel,
  onConfirmDelete,
  t,
}) => {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent
        className="sm:max-w-[460px] rounded-xl border-border bg-card shadow-lg"
        onEscapeKeyDown={(e) => {
          if (isDeleting) e.preventDefault();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="text-destructive font-bold text-lg flex items-center gap-2">
            <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>
              {hasTransactionConflict
                ? t('items.dialogs.transactionHistoryFound')
                : t('items.dialogs.confirmDeleteItem')}
            </span>
          </AlertDialogTitle>
          <AlertDialogDescription className="pt-2 text-foreground/80 space-y-2" asChild>
            <div>
              {hasTransactionConflict ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-300 text-xs">
                    {t('items.dialogs.hasHistoryWarning', {
                      name: selectedItem?.name,
                      sku: selectedItem?.sku || '-',
                    })}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('items.dialogs.hasHistoryDesc')}
                  </p>
                  {forceDeleteTarget && (
                    <div className="space-y-1.5 pt-1 text-left">
                      <Label
                        htmlFor="force-delete-confirm"
                        className="text-xs font-semibold text-foreground block"
                      >
                        {t('items.dialogs.forceDeleteConfirmLabel', {
                          target: forceDeleteTarget,
                          defaultValue: `Type ${forceDeleteTarget} to confirm permanent deletion`,
                        })}
                      </Label>
                      <Input
                        id="force-delete-confirm"
                        type="text"
                        autoComplete="off"
                        disabled={isDeleting}
                        value={forceDeleteConfirmInput}
                        onChange={(e) => onForceDeleteConfirmInputChange(e.target.value)}
                        placeholder={forceDeleteTarget}
                        aria-invalid={forceDeleteConfirmInput.length > 0 && !isForceDeleteConfirmed}
                        className="rounded-lg font-mono text-base sm:text-xs"
                      />
                      {forceDeleteConfirmInput.length > 0 && !isForceDeleteConfirmed && (
                        <p role="alert" className="text-xs text-destructive flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {t('items.dialogs.forceDeleteConfirmMismatch', {
                              target: forceDeleteTarget,
                              defaultValue: `Entered value does not match ${forceDeleteTarget}`,
                            })}
                          </span>
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t('items.dialogs.standardDeleteConfirm', {
                    name: selectedItem?.name,
                    sku: selectedItem?.sku || '-',
                  })}
                </p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="mt-4 gap-2 sm:gap-0">
          <AlertDialogCancel
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className="rounded-lg cursor-pointer"
          >
            {t('common.cancel')}
          </AlertDialogCancel>
          {hasTransactionConflict ? (
            <AlertDialogAction
              type="button"
              disabled={isDeleting || !isForceDeleteConfirmed}
              onClick={(e) => {
                e.preventDefault();
                if (isForceDeleteConfirmed) onConfirmDelete(true);
              }}
              className="rounded-lg font-medium bg-destructive hover:bg-destructive/90 text-destructive-foreground shadow-xs cursor-pointer gap-1.5"
            >
              {isDeleting && <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>{isDeleting ? t('items.dialogs.deleting') : t('items.dialogs.forceDeleteBtn')}</span>
            </AlertDialogAction>
          ) : (
            <AlertDialogAction
              type="button"
              disabled={isDeleting}
              onClick={(e) => {
                e.preventDefault();
                onConfirmDelete(false);
              }}
              className="rounded-lg font-medium bg-destructive hover:bg-destructive/90 text-destructive-foreground shadow-xs cursor-pointer gap-1.5"
            >
              {isDeleting && <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              <span>{isDeleting ? t('items.dialogs.checking') : t('items.dialogs.confirmDeleteBtn')}</span>
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default ItemDeleteAlertDialog;

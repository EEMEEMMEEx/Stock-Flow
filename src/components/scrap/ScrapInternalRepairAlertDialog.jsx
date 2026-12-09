import { Loader2, Wrench } from 'lucide-react';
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
import { resolveDefectiveSerial, formatDefectiveSerial } from '@/lib/scrapSerial';

const ScrapInternalRepairAlertDialog = ({
  repairConfirmLog,
  sendingRepairId,
  onClose,
  onConfirm,
  t,
}) => {
  return (
    <AlertDialog
      open={Boolean(repairConfirmLog)}
      onOpenChange={(open) => {
        if (!open && !sendingRepairId) onClose();
      }}
    >
      <AlertDialogContent
        onEscapeKeyDown={(e) => {
          if (sendingRepairId) e.preventDefault();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
            <Wrench className="w-5 h-5 text-emerald-500" aria-hidden="true" />
            {t('scrap.confirmInternalRepairTitle')}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-xs text-muted-foreground pt-1">
            {t('scrap.confirmInternalRepairDesc')}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {repairConfirmLog && (
          <div className="rounded-lg border border-border/70 bg-muted/40 p-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t('items.itemName', 'Item')}:</span>
              <span className="font-semibold text-foreground text-right truncate">
                {repairConfirmLog.checkout_items?.items?.name || '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">S/N:</span>
              <span className="font-mono font-medium text-foreground">
                {formatDefectiveSerial(resolveDefectiveSerial(repairConfirmLog)) || '—'}
              </span>
            </div>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel
            type="button"
            disabled={Boolean(sendingRepairId)}
            onClick={onClose}
            className="cursor-pointer"
          >
            {t('common.cancel', 'Cancel')}
          </AlertDialogCancel>
          <AlertDialogAction
            type="button"
            disabled={Boolean(sendingRepairId)}
            onClick={async (e) => {
              e.preventDefault();
              const ok = await onConfirm(repairConfirmLog);
              if (ok) onClose();
            }}
            className="bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer gap-1.5"
          >
            {sendingRepairId && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{t('scrap.sendToInternalRepairAction', 'ส่งซ่อมภายใน')}</span>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default ScrapInternalRepairAlertDialog;

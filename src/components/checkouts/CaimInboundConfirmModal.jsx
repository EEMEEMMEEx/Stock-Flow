import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  PackageCheck,
  PackageX,
  AlertCircle,
  Loader2,
  ExternalLink
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from '@/i18n';
import { confirmCaimInboundResolution } from '@/lib/caimSync';
import { getSafeExternalUrl } from '@/lib/urlSafety';

const CaimInboundConfirmModal = ({
  isOpen = false,
  onClose,
  log = null,
  onSuccess
}) => {
  const { t } = useTranslation();
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [rejectedAction, setRejectedAction] = useState('confirm');

  useEffect(() => {
    setNotes('');
    setErrorMessage('');
    setRejectedAction('confirm');
  }, [log?.id]);

  const order = log?.checkout_orders || {};
  const checkoutItem = log?.checkout_items || {};
  const masterItem = checkoutItem?.items || {};
  const repairResult = log?.caim_repair_result || '';
  const payload = log?.caim_inbound_payload || {};

  const isRestoration = repairResult === 'repaired' || repairResult === 'replaced_new';
  const isRejected = repairResult === 'rejected';

  const ticketId = log?.caim_ticket_id || payload?.ticketId || '-';
  const fallbackTicketUrl = `https://claims-nu-taupe.vercel.app/tickets?search=${encodeURIComponent(ticketId)}`;
  const safeTicketUrl = getSafeExternalUrl(log?.caim_ticket_url, fallbackTicketUrl);
  const serialNo = payload?.newSerialNo || payload?.replacedNewSerialNo || payload?.serialNo || log?.returned_serial_number || log?.replaced_serial_number || checkoutItem?.serial_number || '-';

  const handleConfirm = async () => {
    setErrorMessage('');
    try {
      setSubmitting(true);
      const action = isRejected ? rejectedAction : 'confirm';
      const res = await confirmCaimInboundResolution({
        returnLogId: log.id,
        action,
        notes: notes.trim()
      });

      toast.success(
        res?.message || t('checkouts.caimInbound.saveSuccess', 'Resolution recorded successfully')
      );
      if (onSuccess) onSuccess(res);
      onClose();
    } catch (err) {
      console.error('[CaimInboundConfirmModal] Error:', err);
      setErrorMessage(
        err.message || t('checkouts.caimInbound.actionFailed', 'Operation failed')
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!log) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !submitting && onClose()}>
      <DialogContent
        className="sm:max-w-lg rounded-xl bg-card p-6 border border-border shadow-xl"
        onEscapeKeyDown={(e) => {
          if (submitting) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (submitting) e.preventDefault();
        }}
      >
        <div className="space-y-4">
          <DialogHeader className="space-y-1.5 border-b border-border/40 pb-3">
            <div className="flex items-center gap-2">
              {isRestoration ? (
                <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <PackageCheck className="w-5 h-5" aria-hidden="true" />
                </div>
              ) : isRejected ? (
                <div className="p-1.5 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20">
                  <AlertCircle className="w-5 h-5" aria-hidden="true" />
                </div>
              ) : (
                <div className="p-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                  <PackageX className="w-5 h-5" aria-hidden="true" />
                </div>
              )}
              <DialogTitle className="text-base text-foreground font-bold">
                {isRestoration
                  ? t('checkouts.caimInbound.titleRestore', 'Confirm Return to Stock (+1 Unit)')
                  : isRejected
                  ? t('checkouts.caimInbound.titleRejected', 'Claim Result: Rejected by CAIM')
                  : t('checkouts.caimInbound.titleScrap', 'Confirm Scrap Disposal (No Stock Change)')}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-muted-foreground">
              {isRestoration
                ? t('checkouts.caimInbound.descRestore', 'CAIM reported the unit repaired or replaced. Confirming will immediately create a stock-in receipt.')
                : isRejected
                ? t('checkouts.caimInbound.descRejected', 'CAIM rejected this claim as out of warranty. Choose to dispose as scrap or return to internal repair queue.')
                : t('checkouts.caimInbound.descScrap', 'CAIM determined the unit is unrepairable. Confirming will log this item in the scrap registry.')}
            </DialogDescription>
          </DialogHeader>

          {errorMessage && (
            <div role="alert" className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 flex items-start gap-2 text-destructive text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Ticket & Result Details */}
          <div className="p-3 rounded-lg bg-muted/40 border border-border/50 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <span>Ticket: {ticketId}</span>
                {safeTicketUrl && (
                  <a
                    href={safeTicketUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('checkouts.caimInbound.openTicketAria', { ticket: ticketId, defaultValue: `Open CAIM ticket ${ticketId}` })}
                    className="text-blue-500 hover:text-blue-600 inline-flex items-center gap-0.5"
                  >
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                )}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-semibold text-xs border ${
                  repairResult === 'repaired'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : repairResult === 'replaced_new'
                    ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                    : repairResult === 'rejected'
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                }`}
              >
                {repairResult === 'repaired'
                  ? t('checkouts.caimInbound.statusRepaired', 'Repaired')
                  : repairResult === 'replaced_new'
                  ? t('checkouts.caimInbound.statusReplacedNew', 'Replaced New')
                  : repairResult === 'rejected'
                  ? t('checkouts.caimInbound.statusRejected', 'Claim Rejected')
                  : t('checkouts.caimInbound.statusScrap', 'Unrepairable (Scrap)')}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-muted-foreground pt-1 border-t border-border/30">
              <div className="truncate">
                <span className="font-medium text-foreground">{t('checkouts.caimInbound.itemLabel', 'Item')}: </span>
                {masterItem.name || '-'}
              </div>
              <div className="truncate font-mono">
                <span className="font-medium text-foreground">S/N: </span>
                {serialNo}
              </div>
              <div className="truncate">
                <span className="font-medium text-foreground">{t('checkouts.caimInbound.orderNoLabel', 'Checkout Order')}: </span>
                {order.order_number || '-'}
              </div>
              <div className="truncate">
                <span className="font-medium text-foreground">{t('checkouts.caimInbound.projectLabel', 'Project')}: </span>
                {log?.destination_project?.name || order.projects?.name || '-'}
              </div>
            </div>

            {(payload?.technicianNotes || payload?.notes) && (
              <div className="pt-1 border-t border-border/30 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{t('checkouts.caimInbound.caimNotesLabel', 'CAIM Notes')}: </span>
                {payload.technicianNotes || payload.notes}
              </div>
            )}
          </div>

          {/* Action selection for rejected claims */}
          {isRejected && (
            <fieldset className="space-y-2 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-xs">
              <legend className="font-semibold text-foreground px-1">
                {t('checkouts.caimInbound.rejectedActionLabel', 'Choose resolution action:')}
              </legend>
              <div className="space-y-1.5 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="rejectedAction"
                    value="confirm"
                    checked={rejectedAction === 'confirm'}
                    onChange={() => setRejectedAction('confirm')}
                    className="text-primary focus:ring-primary"
                  />
                  <span className="text-foreground">
                    {t('checkouts.caimInbound.actionScrap', 'Dispose as Scrap — no stock change')}
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="rejectedAction"
                    value="retry_internal"
                    checked={rejectedAction === 'retry_internal'}
                    onChange={() => setRejectedAction('retry_internal')}
                    className="text-primary focus:ring-primary"
                  />
                  <span className="text-foreground">
                    {t('checkouts.caimInbound.actionRetryInternal', 'Return to internal repair queue (Pending Review/Repair tab)')}
                  </span>
                </label>
              </div>
            </fieldset>
          )}

          {/* User confirmation notes */}
          <div>
            <Label htmlFor="inboundNotes" className="text-xs font-semibold">
              {t('checkouts.caimInbound.notesLabel', 'Restock / Disposal Notes (Optional)')}
            </Label>
            <textarea
              id="inboundNotes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('checkouts.caimInbound.notesPlaceholder', 'Add optional notes...')}
              className="w-full text-base sm:text-xs rounded-lg border border-input bg-background px-3 py-2 text-foreground focus:ring-2 focus:ring-primary focus:outline-none resize-none disabled:opacity-50 mt-1"
              disabled={submitting}
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/40">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={submitting}
              className="min-h-[44px] sm:min-h-8 sm:h-8 text-xs cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirm}
              disabled={submitting}
              className={`min-h-[44px] sm:min-h-8 sm:h-8 text-xs gap-1.5 font-semibold text-white cursor-pointer shadow-xs ${
                isRestoration
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : isRejected
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-rose-600 hover:bg-rose-700'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  <span>{t('checkouts.caimInbound.saving', 'Saving...')}</span>
                </>
              ) : isRestoration ? (
                <>
                  <PackageCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('checkouts.caimInbound.confirmRestore', 'Confirm Restock (+1)')}</span>
                </>
              ) : isRejected ? (
                <>
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {rejectedAction === 'retry_internal'
                      ? t('checkouts.caimInbound.confirmRetryInternal', 'Confirm Internal Repair')
                      : t('checkouts.caimInbound.confirmScrap', 'Confirm Scrap Disposal')}
                  </span>
                </>
              ) : (
                <>
                  <PackageX className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('checkouts.caimInbound.confirmScrap', 'Confirm Scrap Disposal')}</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default CaimInboundConfirmModal;

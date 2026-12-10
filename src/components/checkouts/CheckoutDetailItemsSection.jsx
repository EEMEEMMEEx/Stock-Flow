import { Button } from '@/components/ui/button';
import {
  Clock,
  Layers,
  RotateCcw,
  ExternalLink,
  Wrench,
  PackageCheck,
  Recycle,
  Trash2,
  Plus,
  Hash,
  Info,
  CheckCircle2,
  Loader2,
  Maximize2,
} from 'lucide-react';
import { useTranslation } from '@/i18n';
import { formatDateTime } from '@/lib/i18n-format';
import { resolveDefectiveSerial } from '@/lib/scrapSerial';
import { resolveStorageUrl, handleStorageImageError } from '@/lib/r2Storage';
import { getSafeExternalUrl } from '@/lib/urlSafety';

const RETURN_CONDITION_LABEL_KEYS = {
  normal: 'checkouts.normal',
  damaged: 'checkouts.damaged',
  needs_repair: 'checkouts.needsRepair',
  lost: 'checkouts.lost',
  consumed: 'checkouts.consumedShort',
};

const REPAIR_STATUS_META = {
  restored_to_stock: {
    Icon: PackageCheck,
    labelKey: 'checkouts.repairStatusRestored',
    className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  parts_harvested: {
    Icon: Recycle,
    labelKey: 'checkouts.repairStatusHarvested',
    className: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
  },
  scrapped: {
    Icon: Trash2,
    labelKey: 'checkouts.repairStatusScrapped',
    className: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/30',
  },
};

const RepairResolutionRow = ({
  log,
  canResolveRepair,
  canEditSerial,
  syncingCaimId,
  onOpenRepair,
  onSyncCaim,
  onOpenEditSerial,
}) => {
  const { t } = useTranslation();

  if (log.is_reverted || log.verification_status !== 'confirmed') return null;
  if (log.item_condition !== 'damaged' && log.item_condition !== 'needs_repair') return null;

  const status = log.repair_resolution_status || 'unresolved';
  const meta = REPAIR_STATUS_META[status];

  if (meta) {
    const { Icon } = meta;
    return (
      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
        <span
          className={
            'inline-flex items-center gap-1 text-[10px] font-bold border px-1.5 py-0.5 rounded-md ' +
            meta.className
          }
        >
          <Icon className="w-2.5 h-2.5" />
          <span>{t(meta.labelKey)}</span>
        </span>
        {log.repair_notes && (
          <span
            className="text-[10px] text-muted-foreground line-clamp-1 max-w-72"
            title={log.repair_notes}
          >
            {t('checkouts.repairNotesTag')}: {log.repair_notes}
          </span>
        )}
        {Number(log.spare_part_quantity) > 0 && (
          <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
            {t('checkouts.repairSpareTag')} -{log.spare_part_quantity}
          </span>
        )}
      </div>
    );
  }

  const serialForCaim =
    resolveDefectiveSerial(log) ||
    log?.replaced_serial_number ||
    log?.checkout_items?.serial_number;

  return (
    <div className="mt-1.5 flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 rounded-md">
          <Wrench className="w-2.5 h-2.5" />
          <span>{t('checkouts.repairPendingTag')}</span>
        </span>
        {canResolveRepair && log.caim_inbound_status !== 'pending_confirmation' && (
          <button
            type="button"
            onClick={() => onOpenRepair(log)}
            className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 px-1.5 py-0.5 rounded-md transition-colors cursor-pointer"
            title={t('checkouts.repairActionTitle')}
          >
            <Wrench className="w-2.5 h-2.5" />
            <span>{t('checkouts.repairAction')}</span>
          </button>
        )}
        {!log.caim_ticket_id && (
          <button
            type="button"
            disabled={syncingCaimId === log.id || !serialForCaim}
            onClick={() => onSyncCaim(log)}
            className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 px-1.5 py-0.5 rounded-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            title={serialForCaim ? t('checkouts.syncToCaimTitle') : t('checkouts.noSerialForCaim')}
          >
            <span>
              {syncingCaimId === log.id ? t('common.pleaseWait') : t('checkouts.syncToCaim')}
            </span>
            <ExternalLink className="w-2.5 h-2.5" />
          </button>
        )}
        {serialForCaim && canEditSerial && (
          <button
            type="button"
            onClick={() => onOpenEditSerial?.(log)}
            className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 underline decoration-dotted transition-colors cursor-pointer"
            title={t('checkouts.editSerialTitle', 'แก้ไขหมายเลขเครื่อง')}
          >
            <Hash className="w-2.5 h-2.5" />
            <span>{t('checkouts.editSerial', 'แก้ไข S/N')}</span>
          </button>
        )}
      </div>

      {!serialForCaim && !log.caim_ticket_id && (
        <div className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-md px-2 py-1 max-w-full flex-wrap">
          <Info
            className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden="true"
          />
          <span className="break-words">{t('checkouts.noSerialForCaim')}</span>
          {canEditSerial ? (
            <button
              type="button"
              onClick={() => onOpenEditSerial?.(log)}
              className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer ml-auto"
            >
              <Plus className="w-3 h-3" />
              <span>{t('checkouts.addSerialAction', 'เพิ่ม S/N')}</span>
            </button>
          ) : (
            <span className="text-[10px] text-muted-foreground ml-auto">
              ({t('checkouts.contactAdminToAddSerial', 'ติดต่อผู้ดูแลระบบเพื่อระบุ S/N')})
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export function CheckoutDetailItemsSection({
  checkoutItems = [],
  totalConsumed = 0,
  returnLogs = [],
  canApprove = false,
  canResolveRepair = false,
  canEditSerial = false,
  syncingCaimId = null,
  confirmingLogId = null,
  onPreviewPhoto,
  onOpenRepair,
  onSyncCaim,
  onOpenEditSerial,
  onConfirmReturnLog,
  renderReturnLogRevertedBadge,
  renderReturnLogRevertActions,
}) {
  const { t, lang } = useTranslation();

  return (
    <>
      {/* Borrowed Items Table */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-indigo-500" />
          <span>
            {t('checkouts.itemsInLoan')} ({checkoutItems.length} {t('common.piece')})
          </span>
        </h4>

        <div className="rounded-lg border border-border overflow-hidden">
          <div className="divide-y divide-border/40">
            <div className="bg-muted/50 p-2.5 grid grid-cols-12 text-[11px] font-bold text-muted-foreground">
              <div className="col-span-6">{t('items.itemName')}</div>
              <div className="col-span-2 text-center">{t('checkouts.borrowQty')}</div>
              <div className="col-span-2 text-center">{t('checkouts.returnQty')}</div>
              <div className="col-span-2 text-center">{t('stockIn.qtySourceRemaining')}</div>
            </div>

            {checkoutItems.map((item, idx) => {
              const rem =
                item.quantity_borrowed -
                (item.quantity_returned +
                  item.quantity_damaged +
                  item.quantity_lost +
                  (Number(item.quantity_consumed) || 0));
              return (
                <div key={item.id || idx} className="p-2.5 grid grid-cols-12 text-xs items-center">
                  <div className="col-span-6 space-y-0.5">
                    <p className="font-bold text-foreground line-clamp-1">
                      {item.items?.name || t('dashboard.item')}
                    </p>
                    {item.serial_number && (
                      <p className="text-[10px] text-indigo-600 dark:text-indigo-400 font-mono">
                        S/N: {item.serial_number}
                      </p>
                    )}
                    {Number(item.quantity_consumed) > 0 && (
                      <p className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                        {t('checkouts.consumedShort')}: {item.quantity_consumed}
                      </p>
                    )}
                  </div>
                  <div className="col-span-2 text-center font-mono font-semibold">
                    {item.quantity_borrowed} {item.items?.unit || t('common.piece')}
                  </div>
                  <div className="col-span-2 text-center font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {item.quantity_returned}
                  </div>
                  <div className="col-span-2 text-center font-mono font-bold">
                    <span
                      className={
                        rem > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-muted-foreground'
                      }
                    >
                      {rem}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Consumed (used as replacement) summary */}
      {totalConsumed > 0 && (
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 font-semibold flex items-start gap-1.5">
          <RotateCcw className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>
            {t('checkouts.consumedShort')}: {totalConsumed} {t('common.piece')} —{' '}
            {t('checkouts.consumedNoStockNote')}
          </span>
        </div>
      )}

      {/* Return Audit Logs */}
      {returnLogs.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-border/40">
          <h4 className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
            <RotateCcw className="w-3.5 h-3.5" />
            <span>
              {t('checkouts.loanHistory')} ({returnLogs.length} {t('common.results')})
            </span>
          </h4>

          <div className="space-y-2">
            {returnLogs.map((log) => (
              <div
                key={log.id}
                className="p-2.5 rounded-xl bg-muted/25 border border-border/40 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  {log.evidence_photo_url && (
                    <button
                      type="button"
                      onClick={() => onPreviewPhoto?.(resolveStorageUrl(log.evidence_photo_url))}
                      className="group relative w-14 h-14 rounded-lg overflow-hidden border border-border bg-muted shrink-0 cursor-pointer shadow-xs"
                      title={t('checkouts.viewReturnPhoto')}
                    >
                      <img
                        src={resolveStorageUrl(log.evidence_photo_url)}
                        alt={t('checkouts.returnProofPhoto')}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        onError={(e) => handleStorageImageError(e, log.evidence_photo_url)}
                      />
                      <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <Maximize2 className="w-3.5 h-3.5 text-white" />
                      </div>
                    </button>
                  )}
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground flex items-center gap-1.5 flex-wrap">
                      <span>{log.checkout_items?.items?.name || t('dashboard.item')}</span>
                      {log.returned_serial_number ? (
                        <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-1.5 py-0.5 rounded font-bold">
                          S/N: {log.returned_serial_number}
                        </span>
                      ) : log.checkout_items?.serial_number ? (
                        <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-1.5 py-0.5 rounded font-bold">
                          S/N: {log.checkout_items.serial_number}
                        </span>
                      ) : null}
                      <span>
                        — {t('checkouts.returnQty')} {log.returned_quantity}{' '}
                        {log.checkout_items?.items?.unit || t('common.piece')}
                      </span>
                      <span
                        className={`ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          log.item_condition === 'normal'
                            ? 'bg-emerald-500/10 text-emerald-600'
                            : log.item_condition === 'consumed'
                            ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                            : 'bg-red-500/10 text-red-600'
                        }`}
                      >
                        {RETURN_CONDITION_LABEL_KEYS[log.item_condition]
                          ? t(RETURN_CONDITION_LABEL_KEYS[log.item_condition])
                          : log.item_condition}
                      </span>
                      {!log.is_reverted && log.verification_status === 'pending_review' && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                          <Clock className="w-2.5 h-2.5" />
                          <span>{t('checkouts.pendingAdminReviewBadge')}</span>
                        </span>
                      )}
                      {!log.is_reverted && log.verification_status === 'confirmed' && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          <span>{t('checkouts.confirmedReturnBadge')}</span>
                        </span>
                      )}
                      {log.replaced_serial_number && (
                        <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded font-bold">
                          {t('checkouts.replacedSerialTag')} {log.replaced_serial_number}
                        </span>
                      )}
                      {renderReturnLogRevertedBadge?.(log)}
                      {log.caim_ticket_id
                        ? (() => {
                            const fallbackTicketUrl = `https://claims-nu-taupe.vercel.app/tickets?search=${encodeURIComponent(
                              log.caim_ticket_id
                            )}`;
                            const safeTicketUrl = getSafeExternalUrl(
                              log.caim_ticket_url,
                              fallbackTicketUrl
                            );
                            return safeTicketUrl ? (
                              <a
                                href={safeTicketUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 px-1.5 py-0.5 rounded-md transition-colors"
                                title={t('checkouts.viewInCaim', 'ดูใบแจ้งเคลมในระบบ CAIM')}
                              >
                                <span>Ticket: {log.caim_ticket_id}</span>
                                <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                              </a>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 border border-blue-500/20 px-1.5 py-0.5 rounded-md">
                                Ticket: {log.caim_ticket_id}
                              </span>
                            );
                          })()
                        : log.verification_status !== 'pending_review' &&
                          log.item_condition === 'consumed' &&
                          log.replaced_serial_number && (
                            <button
                              type="button"
                              disabled={syncingCaimId === log.id}
                              onClick={() => onSyncCaim?.(log)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 px-1.5 py-0.5 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                              title={t(
                                'checkouts.syncToCaimTitle',
                                'ส่งข้อมูลไปเปิด Ticket ในระบบ CAIM'
                              )}
                            >
                              <span>
                                {syncingCaimId === log.id
                                  ? t('common.pleaseWait')
                                  : t('checkouts.syncToCaim', 'ส่งเคลม CAIM')}
                              </span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </button>
                          )}
                    </div>
                    <div className="text-[10px] text-muted-foreground mt-0.5">
                      {t('items.location')}: {log.projects?.name} • {t('history.performedBy')}:{' '}
                      {log.profiles?.full_name || 'Staff'}
                    </div>
                    <RepairResolutionRow
                      log={log}
                      canResolveRepair={canResolveRepair}
                      canEditSerial={canEditSerial}
                      syncingCaimId={syncingCaimId}
                      onOpenRepair={onOpenRepair}
                      onSyncCaim={onSyncCaim}
                      onOpenEditSerial={onOpenEditSerial}
                    />
                    {log.is_reverted && log.revert_reason && (
                      <div className="text-[10px] text-amber-700 dark:text-amber-300 mt-0.5">
                        <span className="font-semibold">
                          {t('superRevert.returnLogRevertedReason')}:
                        </span>{' '}
                        {log.revert_reason}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <div className="text-[11px] text-muted-foreground font-mono">
                    {formatDateTime(log.returned_at, { lang })}
                  </div>
                  {canApprove && !log.is_reverted && log.verification_status === 'pending_review' && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={confirmingLogId === log.id}
                      onClick={() => onConfirmReturnLog?.(log)}
                      className="rounded-lg h-11 sm:h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] gap-1.5 font-semibold shadow-2xs cursor-pointer"
                    >
                      {confirmingLogId === log.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>{t('checkouts.confirmReturn')}</span>
                    </Button>
                  )}
                  {renderReturnLogRevertActions?.(log)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export default CheckoutDetailItemsSection;

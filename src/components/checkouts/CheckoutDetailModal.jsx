import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  FileText,
  Clock,
  User,
  Building2,
  Calendar,
  Phone,
  RotateCcw,
  CalendarClock,
  ArrowRight,
  Infinity as InfinityIcon,
  XCircle,
  AlertTriangle,
  Ban,
  Wrench,
  Camera,
} from 'lucide-react';
import { syncReturnLogToCaim } from '@/lib/caimSync';
import RepairResolutionModal from '@/components/checkouts/RepairResolutionModal';
import EditSerialModal from '@/components/checkouts/EditSerialModal';
import CheckoutDetailPdfActions from '@/components/checkouts/CheckoutDetailPdfActions';
import CheckoutDetailItemsSection from '@/components/checkouts/CheckoutDetailItemsSection';
import { useAuth } from '@/contexts/AuthContext';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { useTranslation } from '@/i18n';
import { formatDateTime, formatShortDate } from '@/lib/i18n-format';
import StatusBadge from '@/components/ui/StatusBadge';
import { REVERT_KINDS, formatRevertDate } from '@/lib/superRevert';
import { formatProjectLocation } from '@/lib/checkoutDisplay';
import { resolveDefectiveSerial } from '@/lib/scrapSerial';
import { handleStorageImageError } from '@/lib/r2Storage';
import PendingApprovalOverdueNotice, {
  PendingOverdueBadge,
} from '@/components/common/PendingApprovalOverdueNotice';

const logProfileFetchError = (scope, error) => {
  if (!error || error.code === 'PGRST116') return;
  console.error(
    `[CheckoutDetailModal] ${scope} profile fetch failed:`,
    `code=${error.code}`,
    `message=${error.message}`,
    `details=${error.details}`,
    `hint=${error.hint}`
  );
};

const CheckoutDetailModal = ({
  isOpen,
  onClose,
  order,
  pendingFollowUp = null,
  canReturn = true,
  canExtend = true,
  canApprove = false,
  isSuperAdmin = false,
  canCancel = false,
  canRevertAction = false,
  onOpenReturnModal,
  onOpenExtendModal,
  onOpenCancelModal,
  onOpenRevertModal,
  onConfirmReturnSuccess,
}) => {
  const { t, lang } = useTranslation();
  const { can } = useAuth();
  const canResolveRepair =
    can('checkouts.resolve_repair') || can('checkouts.return') || can('stock_in.create');
  const canEditSerial = can('checkouts.edit_serial');
  const [returnLogs, setReturnLogs] = useState([]);
  const [extensionLogs, setExtensionLogs] = useState([]);
  const [staffProfile, setStaffProfile] = useState(null);
  const [approverProfile, setApproverProfile] = useState(null);
  const [profileLoadError, setProfileLoadError] = useState('');
  const [syncingCaimId, setSyncingCaimId] = useState(null);
  const [repairLog, setRepairLog] = useState(null);
  const [isRepairModalOpen, setIsRepairModalOpen] = useState(false);
  const [editSerialLog, setEditSerialLog] = useState(null);
  const [isEditSerialModalOpen, setIsEditSerialModalOpen] = useState(false);
  const [confirmingLogId, setConfirmingLogId] = useState(null);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState(null);

  useEffect(() => {
    if (order?.id && isOpen) {
      fetchReturnLogs(order.id);
      fetchExtensionLogs(order.id);
    }
  }, [order?.id, isOpen]);

  // Resolve approver profile (officer who dispensed equipment)
  useEffect(() => {
    if (!order?.approved_by || !isOpen) {
      setApproverProfile(null);
      return undefined;
    }
    let cancelled = false;

    (async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, full_name, role, signature_url')
          .eq('id', order.approved_by)
          .maybeSingle();

        if (cancelled) return;
        if (error) {
          logProfileFetchError('approver', error);
          setProfileLoadError(t('checkouts.toasts.officerProfileLoadFailed'));
          return;
        }
        if (data) {
          setApproverProfile(data);
          setProfileLoadError('');
        }
      } catch (err) {
        if (!cancelled) {
          logProfileFetchError('approver', err);
          setProfileLoadError(t('checkouts.toasts.officerProfileLoadFailed'));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [order?.approved_by, isOpen, t]);

  // Resolve warehouse officer profile for the checkout transaction
  useEffect(() => {
    if (!order || !isOpen) {
      setStaffProfile(null);
      return undefined;
    }

    const existingProfile = Array.isArray(order.profiles)
      ? order.profiles[0]
      : order.profiles || order.creator || order.created_by_profile;

    if (existingProfile?.full_name) {
      setStaffProfile(existingProfile);
      return undefined;
    }

    if (!order.created_by) return undefined;

    let cancelled = false;

    (async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, full_name, role, signature_url')
          .eq('id', order.created_by)
          .maybeSingle();

        if (cancelled) return;
        if (error) {
          logProfileFetchError('warehouse officer', error);
          setProfileLoadError(t('checkouts.toasts.officerProfileLoadFailed'));
          return;
        }
        if (data) {
          setStaffProfile(data);
          setProfileLoadError('');
        }
      } catch (err) {
        if (!cancelled) {
          logProfileFetchError('warehouse officer', err);
          setProfileLoadError(t('checkouts.toasts.officerProfileLoadFailed'));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [order, isOpen, t]);

  const fetchExtensionLogs = async (orderId) => {
    try {
      const { data, error } = await supabase
        .from('checkout_extension_logs')
        .select(`
          *,
          profiles:extended_by (full_name)
        `)
        .eq('checkout_order_id', orderId)
        .order('extended_at', { ascending: false });

      if (!error && data) {
        setExtensionLogs(data);
      }
    } catch (err) {
      console.warn('Fetch extension logs notice:', err);
    }
  };

  const fetchReturnLogs = async (orderId) => {
    try {
      const { data, error } = await supabase
        .from('checkout_return_logs')
        .select(`
          *,
          checkout_items (
            serial_number,
            items (name, unit)
          ),
          projects (name, project_code),
          profiles:received_by (id, full_name, signature_url)
        `)
        .eq('checkout_order_id', orderId)
        .order('returned_at', { ascending: false });

      if (error) throw error;
      setReturnLogs(data || []);
    } catch (err) {
      console.error('Fetch return logs error:', err);
    }
  };

  const handleConfirmReturnLog = async (log) => {
    if (!order?.id || !log?.id || confirmingLogId) return;
    try {
      setConfirmingLogId(log.id);
      const { data, error } = await supabase.rpc('confirm_checkout_return', {
        p_payload: {
          order_id: order.id,
          return_log_id: log.id,
        },
      });
      if (error) throw error;

      toast.success(data?.message || t('checkouts.toasts.confirmReturnSuccess'));
      await fetchReturnLogs(order.id);
      onConfirmReturnSuccess?.();
    } catch (err) {
      console.error('Confirm return log error:', err);
      toast.error(err.message || t('checkouts.toasts.confirmReturnFailed'));
    } finally {
      setConfirmingLogId(null);
    }
  };

  const handleManualCaimSync = async (log) => {
    const serialNumber =
      resolveDefectiveSerial(log) ||
      log?.replaced_serial_number ||
      log?.checkout_items?.serial_number;
    if (!log?.id || !serialNumber) return;
    try {
      setSyncingCaimId(log.id);
      const syncRes = await syncReturnLogToCaim({
        returnLogId: log.id,
        orderNumber: order?.order_number,
        borrowerName: order?.borrower_name,
        projectName: log.projects?.name || order?.projects?.name,
        serialNumber,
        itemName: log.checkout_items?.items?.name,
        problemDesc: log.damage_notes,
        reporterName: staffProfile?.full_name,
      });
      toast.success(
        t('checkouts.toasts.caimTicketCreated', { ticket: syncRes.ticket_id }) ||
          `สร้างใบแจ้งเคลมใน CAIM เรียบร้อย: ${syncRes.ticket_id}`
      );
      if (order?.id) {
        await fetchReturnLogs(order.id);
      }
    } catch (err) {
      console.error('Manual CAIM sync error:', err);
      toast.error(
        err.message || t('checkouts.toasts.caimSyncFailed', 'ไม่สามารถส่งข้อมูลไปยัง CAIM ได้')
      );
    } finally {
      setSyncingCaimId(null);
    }
  };

  const handleSerialUpdated = ({ checkoutItemId, returnLogId, newSerial }) => {
    setReturnLogs((prev) =>
      prev.map((l) => {
        if (l.id === returnLogId || l.checkout_item_id === checkoutItemId) {
          return {
            ...l,
            replaced_serial_number: newSerial,
            checkout_items: l.checkout_items
              ? {
                  ...l.checkout_items,
                  serial_number: newSerial,
                }
              : l.checkout_items,
          };
        }
        return l;
      })
    );
    if (order?.id) {
      fetchReturnLogs(order.id);
    }
  };

  if (!order) return null;

  const isIndefinite = order.borrow_type === 'indefinite' || !order.expected_return_date;
  const checkoutItems = order.checkout_items || [];
  const totalBorrowed = checkoutItems.reduce((s, i) => s + Number(i.quantity_borrowed || 0), 0);
  const totalReturned = checkoutItems.reduce((s, i) => s + Number(i.quantity_returned || 0), 0);
  const totalDamaged = checkoutItems.reduce(
    (s, i) => s + Number(i.quantity_damaged || 0) + Number(i.quantity_lost || 0),
    0
  );
  const totalConsumed = checkoutItems.reduce((s, i) => s + Number(i.quantity_consumed || 0), 0);
  const remaining = Math.max(0, totalBorrowed - (totalReturned + totalDamaged + totalConsumed));
  const isOrderCompleted =
    order.status === 'completed' || Boolean(order.actual_returned_date) || remaining <= 0;

  const hasSubModalOpen = isRepairModalOpen || isEditSerialModalOpen || Boolean(previewPhotoUrl);

  const renderReturnLogRevertedBadge = (log) =>
    log.is_reverted ? (
      <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
        <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
        {t('superRevert.returnLogReverted', { date: formatRevertDate(log.reverted_at, lang) })}
      </span>
    ) : null;

  const renderReturnLogRevertActions = (log) => (
    <>
      {canRevertAction && !log.is_reverted && log.verification_status !== 'pending_review' && onOpenRevertModal && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onClose();
              onOpenRevertModal(order, REVERT_KINDS.CHECKOUT_RETURN, log);
            }}
            className="rounded-lg h-11 sm:h-9 min-h-[44px] sm:min-h-0 text-[11px] gap-1 font-semibold text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
            title={t('superRevert.revertReturnBtn')}
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>{t('superRevert.revertReturnBtn')}</span>
          </Button>
        )}
      {canRevertAction && !log.is_reverted && onOpenRevertModal &&
        !log.caim_stock_in_order_id &&
        !log.caim_inbound_processed_at &&
        log.repair_resolution_status &&
        log.repair_resolution_status !== 'unresolved' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onClose();
              onOpenRevertModal(order, REVERT_KINDS.CHECKOUT_REPAIR, log);
            }}
            className="rounded-lg h-11 sm:h-9 min-h-[44px] sm:min-h-0 text-[11px] gap-1 font-semibold text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer"
            title={t('superRevert.revertRepairBtn', 'ย้อนผลการซ่อม')}
          >
            <Wrench className="w-3 h-3" aria-hidden="true" />
            <span>{t('superRevert.revertRepairBtn', 'ย้อนผลการซ่อม')}</span>
          </Button>
        )}
      {canRevertAction && !log.is_reverted && onOpenRevertModal && log.caim_stock_in_order_id && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onClose();
              onOpenRevertModal(order, REVERT_KINDS.CAIM_STOCK_IN, log);
            }}
            className="rounded-lg h-11 sm:h-9 min-h-[44px] sm:min-h-0 text-[11px] gap-1 font-semibold text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
            title={t('superRevert.revertCaimStockInBtn', 'ย้อนการรับเข้า CAIM')}
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>{t('superRevert.revertCaimStockInBtn', 'ย้อนการรับเข้า CAIM')}</span>
          </Button>
        )}
    </>
  );

  return (
    <>
      <Dialog
        open={isOpen && !hasSubModalOpen}
        onOpenChange={(open) => {
          if (!open && !hasSubModalOpen) onClose();
        }}
      >
        <DialogContent className="sm:max-w-175 rounded-xl bg-card p-6 border border-border shadow-xl">
          <DialogHeader className="space-y-2 border-b border-border/40 pb-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400 shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <DialogTitle className="text-lg font-extrabold text-foreground tracking-tight flex items-center gap-2">
                    <span>{t('checkouts.title')}</span>
                    <span className="font-mono text-xs font-bold text-indigo-600 bg-indigo-500/10 px-2 py-0.5 rounded-md">
                      {order.order_number}
                    </span>
                    {isIndefinite && (
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 bg-slate-500/10 border border-slate-500/20 px-2 py-0.5 rounded-md flex items-center gap-1">
                        <InfinityIcon className="w-3 h-3 text-slate-600 dark:text-slate-400" />
                        {t('checkouts.indefiniteLoan')}
                      </span>
                    )}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    {t('checkouts.borrowDate')}: {formatDateTime(order.checkout_date, { lang })}
                  </DialogDescription>
                </div>
              </div>

              {/* Status Badge */}
              {order.status === 'cancelled' ? (
                <StatusBadge status="cancelled" size="lg" />
              ) : order.status === 'pending' ? (
                <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                  <PendingOverdueBadge evaluation={pendingFollowUp?.evaluation} />
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{t('checkouts.statusPending', 'รอตรวจสอบ')}</span>
                  </span>
                </div>
              ) : order.status === 'rejected' ? (
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-destructive/15 text-destructive border border-destructive/30 flex items-center gap-1.5">
                  <XCircle className="w-3.5 h-3.5" />
                  <span>{t('checkouts.statusRejected', 'ถูกปฏิเสธ')}</span>
                </span>
              ) : isOrderCompleted ? (
                <StatusBadge status="completed" size="lg" />
              ) : order.status === 'partial_returned' || totalReturned > 0 ? (
                <StatusBadge
                  status="pending"
                  size="lg"
                  title={`${t('checkouts.processing')} (${totalReturned}/${totalBorrowed})`}
                />
              ) : (
                <StatusBadge status="approved" size="lg" title={t('common.active')} />
              )}
            </div>
          </DialogHeader>

          <div className="space-y-4 max-h-110 overflow-y-auto pr-1">
            {/* Pending / Rejection Alert Banners */}
            {order.status === 'pending' && (
              <div className="p-3 rounded-xl bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20 text-xs flex items-center gap-2.5">
                <Clock className="w-4 h-4 shrink-0 text-amber-600" />
                <div>
                  <span className="font-semibold block">
                    {t(
                      'checkouts.pendingApprovalNotice',
                      'คำขอยืมพัสดุนี้อยู่ระหว่างรอเจ้าหน้าที่ตรวจสอบและอนุมัติจ่ายของ'
                    )}
                  </span>
                  <span className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
                    {t(
                      'checkouts.pendingStockNotice',
                      'สต็อกคงเหลือจะถูกตัดเมื่อเจ้าหน้าที่คลังตรวจสอบและยืนยันจ่ายพัสดุ'
                    )}
                  </span>
                </div>
              </div>
            )}

            {order.status === 'pending' && pendingFollowUp?.evaluation?.isPending && (
              <PendingApprovalOverdueNotice followUp={pendingFollowUp} variant="detail" />
            )}

            {order.status === 'rejected' && (
              <div className="p-3 rounded-xl bg-destructive/10 text-destructive border border-destructive/20 text-xs space-y-1">
                <div className="flex items-center gap-2 font-semibold">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>{t('checkouts.rejectedNotice', 'คำขอนี้ถูกปฏิเสธ')}</span>
                  {order.rejected_at && (
                    <span className="text-[11px] font-normal text-muted-foreground">
                      ({formatDateTime(order.rejected_at, { lang })})
                    </span>
                  )}
                </div>
                {order.rejection_reason && (
                  <p className="text-xs pl-6 text-foreground font-medium">
                    <span className="text-muted-foreground">
                      {t('checkouts.rejectionReasonLabel', 'เหตุผล')}:
                    </span>{' '}
                    {order.rejection_reason}
                  </p>
                )}
              </div>
            )}

            {(order.status === 'cancelled' || order.cancellation_reason) && (
              <div className="p-3 rounded-xl border border-slate-500/30 bg-slate-500/10 text-slate-800 dark:text-slate-200 text-xs space-y-1">
                <div className="flex items-center gap-2 font-semibold text-rose-600 dark:text-rose-400">
                  <Ban className="w-4 h-4 shrink-0" />
                  <span>{t('checkouts.cancelledNotice', 'รายการนี้ถูกยกเลิกแล้ว')}</span>
                  {order.cancelled_at && (
                    <span className="text-[11px] font-normal text-muted-foreground">
                      ({formatDateTime(order.cancelled_at, { lang })})
                    </span>
                  )}
                </div>
                {order.cancellation_reason && (
                  <p className="text-xs pl-6 text-foreground font-medium">
                    <span className="text-muted-foreground">
                      {t('checkouts.cancellationReasonLabel', 'เหตุผล')}:
                    </span>{' '}
                    {order.cancellation_reason}
                  </p>
                )}
              </div>
            )}

            {order.last_reverted_at && (
              <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-xs space-y-1">
                <div className="flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-300">
                  <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {t('superRevert.lastReverted', {
                      name: order.reverter?.full_name || 'SUPER',
                      date: formatRevertDate(order.last_reverted_at, lang),
                    })}
                  </span>
                </div>
                {order.last_revert_reason && (
                  <p className="text-xs pl-6 text-foreground font-medium">
                    <span className="text-muted-foreground">{t('superRevert.revertReason')}:</span>{' '}
                    {order.last_revert_reason}
                  </p>
                )}
                {(order.last_revert_from_status || order.last_revert_to_status) && (
                  <p className="text-[10px] pl-6 font-mono font-bold">
                    {String(order.last_revert_from_status || '-').toUpperCase()}
                    {' -> '}
                    {String(order.last_revert_to_status || '-').toUpperCase()}
                  </p>
                )}
              </div>
            )}

            {profileLoadError && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>{profileLoadError}</span>
              </div>
            )}

            {/* Info Card */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-muted/30 border border-border text-xs">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <User className="w-3.5 h-3.5 text-muted-foreground" />
                  <span className="text-muted-foreground">{t('checkouts.borrower')}:</span>
                  <strong className="text-foreground">{order.borrower_name}</strong>
                </div>
                {order.borrower_department && (
                  <div
                    className="text-muted-foreground pl-5.5 truncate"
                    title={order.borrower_department}
                  >
                    {t('checkouts.department')}: {order.borrower_department}
                  </div>
                )}
                {order.borrower_phone && (
                  <div className="text-muted-foreground pl-5.5 flex items-center gap-1">
                    <Phone className="w-3 h-3" /> {order.borrower_phone}
                  </div>
                )}
                {order.approved_by && (
                  <div className="text-muted-foreground pl-5.5 flex items-center gap-1">
                    <span>{t('checkouts.approvedBy')}:</span>
                    <strong className="text-foreground">
                      {approverProfile?.full_name || 'Admin'}
                    </strong>
                    {order.approved_at && (
                      <span className="text-[10px] text-muted-foreground">
                        ({formatDateTime(order.approved_at, { lang })})
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                  <span className="text-muted-foreground">{t('items.location')}:</span>
                  <strong
                    className="text-foreground truncate"
                    title={formatProjectLocation(order.projects) || undefined}
                  >
                    {formatProjectLocation(order.projects) || '-'}
                  </strong>
                </div>
                <div
                  className={`flex items-center gap-2 pl-5.5 font-semibold ${
                    isIndefinite
                      ? 'text-slate-600 dark:text-slate-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {isIndefinite ? (
                    <InfinityIcon className="w-3 h-3" />
                  ) : (
                    <Calendar className="w-3 h-3" />
                  )}
                  <span>
                    {t('checkouts.dueDate')}:{' '}
                    {isIndefinite
                      ? t('checkouts.indefiniteLoan')
                      : formatShortDate(order.expected_return_date, { lang })}
                  </span>
                </div>
                {order.purpose && (
                  <div className="text-muted-foreground pl-5.5">
                    {t('checkouts.purpose')}: {order.purpose}
                  </div>
                )}
              </div>
            </div>

            <CheckoutDetailItemsSection
              checkoutItems={checkoutItems}
              totalConsumed={totalConsumed}
              returnLogs={returnLogs}
              canApprove={canApprove}
              canResolveRepair={canResolveRepair}
              canEditSerial={canEditSerial}
              syncingCaimId={syncingCaimId}
              confirmingLogId={confirmingLogId}
              onPreviewPhoto={setPreviewPhotoUrl}
              onOpenRepair={(target) => {
                setRepairLog(target);
                setIsRepairModalOpen(true);
              }}
              onSyncCaim={handleManualCaimSync}
              onOpenEditSerial={(target) => {
                setEditSerialLog(target);
                setIsEditSerialModalOpen(true);
              }}
              onConfirmReturnLog={handleConfirmReturnLog}
              renderReturnLogRevertedBadge={renderReturnLogRevertedBadge}
              renderReturnLogRevertActions={renderReturnLogRevertActions}
            />

            {/* Due Date Extension Audit Logs */}
            {extensionLogs.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-border/40">
                <h4 className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>
                    {t('checkouts.extendDueDate')} ({extensionLogs.length} {t('common.results')})
                  </span>
                </h4>

                <div className="space-y-2">
                  {extensionLogs.map((log) => (
                    <div
                      key={log.id}
                      className="p-2.5 rounded-xl bg-amber-500/5 border border-amber-500/20 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-foreground flex items-center gap-1.5 flex-wrap">
                          <span className="text-muted-foreground line-through font-mono text-[11px]">
                            {log.previous_due_date
                              ? formatShortDate(log.previous_due_date, { lang })
                              : t('checkouts.indefiniteLoan')}
                          </span>
                          <ArrowRight className="w-3 h-3 text-amber-500" />
                          {log.new_due_date ? (
                            <span className="font-bold text-amber-700 dark:text-amber-400 font-mono">
                              {formatShortDate(log.new_due_date, { lang })}
                            </span>
                          ) : (
                            <span className="font-bold text-slate-600 dark:text-slate-400 font-mono inline-flex items-center gap-1">
                              <InfinityIcon className="w-3 h-3" />
                              {t('checkouts.indefiniteLoan')}
                            </span>
                          )}
                          {log.extension_reason && (
                            <span className="text-muted-foreground font-normal text-[11px]">
                              — &quot;{log.extension_reason}&quot;
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-muted-foreground mt-0.5">
                          {t('history.performedBy')}: {log.profiles?.full_name || 'Staff'}
                        </div>
                      </div>

                      <div className="text-[11px] text-muted-foreground font-mono self-end sm:self-auto">
                        {formatDateTime(log.extended_at, { lang })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 flex-wrap sm:justify-between border-t border-border/40 pt-3">
            <CheckoutDetailPdfActions
              order={order}
              checkoutItems={checkoutItems}
              returnLogs={returnLogs}
              staffProfile={staffProfile}
              approverProfile={approverProfile}
              isSuperAdmin={isSuperAdmin}
            />

            <div className="flex items-center gap-2 flex-wrap">
              {isIndefinite ? (
                <div className="inline-flex items-center gap-1.5 px-3 rounded-lg h-9 bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20 text-xs font-semibold select-none">
                  <InfinityIcon className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                  <span>{t('checkouts.indefiniteLoan')}</span>
                </div>
              ) : (
                !isOrderCompleted &&
                remaining > 0 &&
                order.status !== 'pending' &&
                order.status !== 'rejected' &&
                order.status !== 'cancelled' &&
                onOpenExtendModal &&
                canExtend && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenExtendModal(order);
                    }}
                    className="rounded-lg h-11 sm:h-9 border-amber-500/30 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 text-xs gap-1.5 font-semibold shadow-2xs cursor-pointer"
                  >
                    <CalendarClock className="w-3.5 h-3.5" />
                    <span>{t('checkouts.extendDueDate')}</span>
                  </Button>
                )
              )}

              {!isOrderCompleted &&
                remaining > 0 &&
                order.status !== 'pending' &&
                order.status !== 'rejected' &&
                order.status !== 'cancelled' &&
                onOpenReturnModal &&
                canReturn && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenReturnModal(order);
                    }}
                    className="rounded-lg h-11 sm:h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1.5 font-semibold shadow-xs cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t('checkouts.returnEquipment')}</span>
                  </Button>
                )}

              {canRevertAction &&
                onOpenRevertModal &&
                (order.status === 'active' || order.status === 'overdue') &&
                returnLogs.filter((log) => !log.is_reverted).length === 0 &&
                totalReturned + totalDamaged + totalConsumed === 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenRevertModal(order, REVERT_KINDS.CHECKOUT_APPROVAL);
                    }}
                    className="rounded-lg h-11 sm:h-9 min-h-[44px] sm:min-h-0 text-xs gap-1.5 font-semibold text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 shadow-2xs cursor-pointer px-4"
                    title={t('superRevert.revertCheckoutApprovalBtn')}
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('superRevert.revertCheckoutApprovalBtn')}</span>
                  </Button>
                )}

              {canRevertAction && onOpenRevertModal && order.status === 'rejected' && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onOpenRevertModal(order, REVERT_KINDS.CHECKOUT_REJECTION);
                  }}
                  className="rounded-lg h-11 sm:h-9 min-h-[44px] sm:min-h-0 text-xs gap-1.5 font-semibold text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 shadow-2xs cursor-pointer px-4"
                  title={t('superRevert.revertRejectionBtn')}
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('superRevert.revertRejectionBtn')}</span>
                </Button>
              )}

              {canRevertAction &&
                onOpenRevertModal &&
                (order.status === 'completed' || order.status === 'partial_returned') &&
                returnLogs.filter((log) => !log.is_reverted).length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenRevertModal(order, REVERT_KINDS.CHECKOUT_RETURNS);
                    }}
                    className="rounded-lg h-11 sm:h-9 min-h-[44px] sm:min-h-0 text-xs gap-1.5 font-semibold text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 shadow-2xs cursor-pointer px-4"
                    title={t('superRevert.revertAllReturnsBtn', 'ย้อนการรับคืนทั้งหมด')}
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('superRevert.revertAllReturnsBtn', 'ย้อนการรับคืนทั้งหมด')}</span>
                  </Button>
                )}

              {(canCancel || isSuperAdmin) && order.status !== 'cancelled' && onOpenCancelModal && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onOpenCancelModal(order);
                  }}
                  className="rounded-lg h-11 sm:h-9 text-xs gap-1.5 font-semibold text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 shadow-2xs cursor-pointer px-4"
                  title={t('checkouts.cancelOrder', 'ยกเลิกรายการ (SUPER)')}
                >
                  <Ban className="w-3.5 h-3.5 text-rose-600" />
                  <span>{t('checkouts.cancelOrder', 'ยกเลิกรายการ (SUPER)')}</span>
                </Button>
              )}

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClose}
                className="rounded-lg h-11 sm:h-9 text-xs font-semibold"
              >
                {t('common.close')}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RepairResolutionModal
        isOpen={isRepairModalOpen}
        onClose={() => {
          setIsRepairModalOpen(false);
          setRepairLog(null);
        }}
        returnLog={repairLog}
        order={order}
        onResolved={() => {
          if (order?.id) fetchReturnLogs(order.id);
        }}
      />

      <EditSerialModal
        isOpen={isEditSerialModalOpen}
        onClose={() => {
          setIsEditSerialModalOpen(false);
          setEditSerialLog(null);
        }}
        log={editSerialLog}
        order={order}
        onSuccess={handleSerialUpdated}
      />

      <Dialog
        open={Boolean(previewPhotoUrl)}
        onOpenChange={(open) => !open && setPreviewPhotoUrl(null)}
      >
        <DialogContent className="sm:max-w-2xl rounded-xl bg-card p-4 border border-border shadow-xl">
          <DialogHeader className="pb-2">
            <DialogTitle className="text-sm font-bold text-foreground flex items-center gap-2">
              <Camera className="w-4 h-4 text-emerald-600" />
              <span>{t('checkouts.returnProofPhoto')}</span>
            </DialogTitle>
            <DialogDescription className="sr-only">
              {t('checkouts.returnProofPhoto')}
            </DialogDescription>
          </DialogHeader>
          {previewPhotoUrl && (
            <div className="rounded-lg overflow-hidden bg-black/5 flex items-center justify-center max-h-[70vh]">
              <img
                src={previewPhotoUrl}
                alt={t('checkouts.returnProofPhoto')}
                className="max-w-full max-h-[70vh] object-contain"
                onError={(e) => handleStorageImageError(e, previewPhotoUrl)}
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default CheckoutDetailModal;

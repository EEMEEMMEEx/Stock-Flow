import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { 
  FileText, Clock, 
  User, Building2, Calendar, Phone, Layers, RotateCcw,
  CalendarClock, ArrowRight, Infinity as InfinityIcon, XCircle, AlertTriangle, FileSpreadsheet,
  ExternalLink, Ban, Wrench, PackageCheck, Recycle, Trash2,
  Plus, Hash, Info, CheckCircle2, Camera, Loader2, Maximize2
} from 'lucide-react';
import { CHECKOUT_DISPATCH_STATUSES, toSafeFileToken } from '@/lib/utils';
import { syncReturnLogToCaim } from '@/lib/caimSync';
import RepairResolutionModal from '@/components/checkouts/RepairResolutionModal';
import EditSerialModal from '@/components/checkouts/EditSerialModal';
import { useAuth } from '@/contexts/AuthContext';
import { canAccessCheckoutRecord } from '@/lib/orderHistoryAuth';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { supabase } from '@/lib/supabase';
import { useTranslation } from '@/i18n';
import StatusBadge from '@/components/ui/StatusBadge';
import { REVERT_KINDS, formatRevertDate } from '@/lib/superRevert';
import { formatProjectLocation } from '@/lib/checkoutDisplay';
import { resolveDefectiveSerial } from '@/lib/scrapSerial';
import { resolveStorageUrl, handleStorageImageError } from '@/lib/r2Storage';
import { getSafeExternalUrl } from '@/lib/urlSafety';
import PendingApprovalOverdueNotice, { PendingOverdueBadge } from '@/components/common/PendingApprovalOverdueNotice';

/**
 * public.profiles has NO email column (canonical emails live in auth.users only),
 * so selecting `email` from profiles fails with HTTP 400 / SQLSTATE 42703.
 * Log the full PostgREST error payload so the cause is never swallowed again.
 */
const RETURN_CONDITION_LABEL_KEYS = {
  normal: 'checkouts.normal',
  damaged: 'checkouts.damaged',
  needs_repair: 'checkouts.needsRepair',
  lost: 'checkouts.lost',
  consumed: 'checkouts.consumedShort',
};

/**
 * สถานะผลการซ่อมของรายการรับคืนสภาพชำรุด (migration 82) — `unresolved` = ยังไม่จัดการ
 */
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

/**
 * แถวจัดการต่อยอดของรายการที่รับคืนสภาพ 'ชำรุดเสียหาย' / 'ส่งซ่อม'
 * - ยังไม่จัดการ: ปุ่ม "บันทึกซ่อมเสร็จ / คืนคลัง" และปุ่ม "ส่งเคลม CAIM"
 * - จัดการแล้ว: Badge สถานะ + รายละเอียดการซ่อม/อะไหล่ที่เปลี่ยน
 */
const RepairResolutionRow = ({ log, canResolveRepair, canEditSerial, syncingCaimId, onOpenRepair, onSyncCaim, onOpenEditSerial }) => {
  const { t } = useTranslation();

  if (log.is_reverted || log.verification_status !== 'confirmed') return null;
  if (log.item_condition !== 'damaged' && log.item_condition !== 'needs_repair') return null;

  const status = log.repair_resolution_status || 'unresolved';
  const meta = REPAIR_STATUS_META[status];

  if (meta) {
    const { Icon } = meta;
    return (
      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
        <span className={'inline-flex items-center gap-1 text-[10px] font-bold border px-1.5 py-0.5 rounded-md ' + meta.className}>
          <Icon className="w-2.5 h-2.5" />
          <span>{t(meta.labelKey)}</span>
        </span>
        {log.repair_notes && (
          <span className="text-[10px] text-muted-foreground line-clamp-1 max-w-72" title={log.repair_notes}>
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

  const serialForCaim = resolveDefectiveSerial(log) || log?.replaced_serial_number || log?.checkout_items?.serial_number;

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
            <span>{syncingCaimId === log.id ? t('common.pleaseWait') : t('checkouts.syncToCaim')}</span>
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
          <Info className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <span className="break-words">
            {t('checkouts.noSerialForCaim')}
          </span>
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
  onConfirmReturnSuccess
}) => {
  const { t, lang } = useTranslation();
  const { can, user, profile, isAdmin, isSuperAdmin: authIsSuperAdmin, canAny, permissions } = useAuth();
  // บันทึกผลการซ่อมได้เมื่อมีสิทธิ์ checkouts.resolve_repair หรือรับคืนพัสดุ หรือรับเข้า Stock
  const canResolveRepair = can('checkouts.resolve_repair') || can('checkouts.return') || can('stock_in.create');
  const canEditSerial = can('checkouts.edit_serial');
  const [returnLogs, setReturnLogs] = useState([]);
  const [extensionLogs, setExtensionLogs] = useState([]);
  const [generatingPdf, setGeneratingPdf] = useState(false);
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

    return () => { cancelled = true; };
  }, [order?.approved_by, isOpen, t]);

  // Resolve warehouse officer profile for the checkout transaction
  useEffect(() => {
    if (!order || !isOpen) {
      setStaffProfile(null);
      return undefined;
    }

    const existingProfile = Array.isArray(order.profiles)
      ? order.profiles[0]
      : (order.profiles || order.creator || order.created_by_profile);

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

    return () => { cancelled = true; };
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
          return_log_id: log.id
        }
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
    const serialNumber = resolveDefectiveSerial(log) || log?.replaced_serial_number || log?.checkout_items?.serial_number;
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
      toast.error(err.message || t('checkouts.toasts.caimSyncFailed', 'ไม่สามารถส่งข้อมูลไปยัง CAIM ได้'));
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
            checkout_items: l.checkout_items ? {
              ...l.checkout_items,
              serial_number: newSerial
            } : l.checkout_items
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
  const totalDamaged = checkoutItems.reduce((s, i) => s + Number(i.quantity_damaged || 0) + Number(i.quantity_lost || 0), 0);
  // "นำไปใช้งานทดแทน" (consumed) clears the outstanding balance without returning stock.
  const totalConsumed = checkoutItems.reduce((s, i) => s + Number(i.quantity_consumed || 0), 0);
  const remaining = Math.max(0, totalBorrowed - (totalReturned + totalDamaged + totalConsumed));
  const isOrderCompleted = order.status === 'completed' || Boolean(order.actual_returned_date) || remaining <= 0;

  // PDF Export Handlers
  const handleDownloadCheckoutPDF = async () => {
    const authContext = { user, profile, isAdmin, isSuperAdmin: isSuperAdmin || authIsSuperAdmin, can, canAny, permissions };
    if (!canAccessCheckoutRecord(order, authContext)) {
      toast.error(t('common.unauthorized', 'Unauthorized access'));
      return;
    }

    if (!CHECKOUT_DISPATCH_STATUSES.includes(order.status)) {
      toast.error(t('checkouts.toasts.checkoutSlipNotAllowed', 'Checkout slip is available only for approved or dispensed loans'));
      return;
    }

    try {
      setGeneratingPdf(true);
      const [{ pdf }, { MaterialCheckoutPDF }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('@/lib/checkout-pdf-templates'),
      ]);
      const blob = await pdf(<MaterialCheckoutPDF order={order} staffProfile={approverProfile || staffProfile} />).toBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Checkout_Slip_${order.order_number || 'DOC'}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(t('checkouts.toasts.checkoutSlipDownloaded'));
    } catch (err) {
      console.error('PDF Error:', err);
      toast.error(t('checkouts.toasts.checkoutSlipPdfFailed'));
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadReturnPDF = async () => {
    const authContext = { user, profile, isAdmin, isSuperAdmin: isSuperAdmin || authIsSuperAdmin, can, canAny, permissions };
    if (!canAccessCheckoutRecord(order, authContext)) {
      toast.error(t('common.unauthorized', 'Unauthorized access'));
      return;
    }

    try {
      setGeneratingPdf(true);
      const [{ pdf }, { MaterialReturnPDF }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('@/lib/checkout-pdf-templates'),
      ]);
      const blob = await pdf(<MaterialReturnPDF order={order} returnLogs={returnLogs} staffProfile={staffProfile} />).toBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Return_Receipt_${order.order_number || 'DOC'}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(t('checkouts.toasts.returnReceiptDownloaded'));
    } catch (err) {
      console.error('PDF Error:', err);
      toast.error(t('checkouts.toasts.returnReceiptPdfFailed'));
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadDispatchPDF = async () => {
    const authContext = { user, profile, isAdmin, isSuperAdmin: isSuperAdmin || authIsSuperAdmin, can, canAny, permissions };
    if (!canAccessCheckoutRecord(order, authContext)) {
      toast.error(t('common.unauthorized', 'Unauthorized access'));
      return;
    }

    if (!CHECKOUT_DISPATCH_STATUSES.includes(order.status)) {
      toast.error(t('checkouts.toasts.dispatchNoteNotAllowed', 'Dispatch note is available only for approved or dispensed loans'));
      return;
    }

    try {
      setGeneratingPdf(true);
      const [{ pdf }, { MaterialDispatchPDF }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('@/lib/pdf-templates'),
      ]);
      const blob = await pdf(<MaterialDispatchPDF order={order} items={checkoutItems} mode="checkout" />).toBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Dispatch_Note_${toSafeFileToken(order.order_number)}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(t('checkouts.toasts.dispatchNoteDownloaded', 'Dispatch note downloaded'));
    } catch (err) {
      console.error('PDF Error:', err);
      toast.error(t('checkouts.toasts.dispatchNotePdfFailed', 'Failed to generate dispatch note PDF'));
    } finally {
      setGeneratingPdf(false);
    }
  };

  const hasSubModalOpen = isRepairModalOpen || isEditSerialModalOpen || Boolean(previewPhotoUrl);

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
                  {t('checkouts.borrowDate')}: {order.checkout_date ? format(new Date(order.checkout_date), 'dd/MM/yyyy HH:mm') : '-'}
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
              <StatusBadge status="pending" size="lg" title={`${t('checkouts.processing')} (${totalReturned}/${totalBorrowed})`} />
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
                <span className="font-semibold block">{t('checkouts.pendingApprovalNotice', 'คำขอยืมพัสดุนี้อยู่ระหว่างรอเจ้าหน้าที่ตรวจสอบและอนุมัติจ่ายของ')}</span>
                <span className="text-[11px] text-amber-700/80 dark:text-amber-400/80">{t('checkouts.pendingStockNotice', 'สต็อกคงเหลือจะถูกตัดเมื่อเจ้าหน้าที่คลังตรวจสอบและยืนยันจ่ายพัสดุ')}</span>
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
                    ({format(new Date(order.rejected_at), 'dd/MM/yyyy HH:mm')})
                  </span>
                )}
              </div>
              {order.rejection_reason && (
                <p className="text-xs pl-6 text-foreground font-medium">
                  <span className="text-muted-foreground">{t('checkouts.rejectionReasonLabel', 'เหตุผล')}:</span> {order.rejection_reason}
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
                    ({format(new Date(order.cancelled_at), 'dd/MM/yyyy HH:mm')})
                  </span>
                )}
              </div>
              {order.cancellation_reason && (
                <p className="text-xs pl-6 text-foreground font-medium">
                  <span className="text-muted-foreground">{t('checkouts.cancellationReasonLabel', 'เหตุผล')}:</span> {order.cancellation_reason}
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
                    date: formatRevertDate(order.last_reverted_at, lang)
                  })}
                </span>
              </div>
              {order.last_revert_reason && (
                <p className="text-xs pl-6 text-foreground font-medium">
                  <span className="text-muted-foreground">{t('superRevert.revertReason')}:</span> {order.last_revert_reason}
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
                <div className="text-muted-foreground pl-5.5 truncate" title={order.borrower_department}>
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
                  <strong className="text-foreground">{approverProfile?.full_name || 'Admin'}</strong>
                  {order.approved_at && (
                    <span className="text-[10px] text-muted-foreground">({format(new Date(order.approved_at), 'dd/MM/yyyy HH:mm')})</span>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                <span className="text-muted-foreground">{t('items.location')}:</span>
                <strong className="text-foreground truncate" title={formatProjectLocation(order.projects) || undefined}>
                  {formatProjectLocation(order.projects) || '-'}
                </strong>
              </div>
              <div className={`flex items-center gap-2 pl-5.5 font-semibold ${
                isIndefinite ? 'text-slate-600 dark:text-slate-400' : 'text-red-600 dark:text-red-400'
              }`}>
                {isIndefinite ? <InfinityIcon className="w-3 h-3" /> : <Calendar className="w-3 h-3" />}
                <span>
                  {t('checkouts.dueDate')}: {isIndefinite ? t('checkouts.indefiniteLoan') : (order.expected_return_date ? format(new Date(order.expected_return_date), 'dd/MM/yyyy') : '-')}
                </span>
              </div>
              {order.purpose && (
                <div className="text-muted-foreground pl-5.5">{t('checkouts.purpose')}: {order.purpose}</div>
              )}
            </div>
          </div>

          {/* Borrowed Items Table */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-500" />
              <span>{t('checkouts.itemsInLoan')} ({checkoutItems.length} {t('common.piece')})</span>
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
                  const rem = item.quantity_borrowed - (item.quantity_returned + item.quantity_damaged + item.quantity_lost + (Number(item.quantity_consumed) || 0));
                  return (
                    <div key={item.id || idx} className="p-2.5 grid grid-cols-12 text-xs items-center">
                      <div className="col-span-6 space-y-0.5">
                        <p className="font-bold text-foreground line-clamp-1">{item.items?.name || t('dashboard.item')}</p>
                        {item.serial_number && (
                          <p className="text-[10px] text-indigo-600 dark:text-indigo-400 font-mono">S/N: {item.serial_number}</p>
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
                        <span className={rem > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-muted-foreground'}>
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
                {t('checkouts.consumedShort')}: {totalConsumed} {t('common.piece')} — {t('checkouts.consumedNoStockNote')}
              </span>
            </div>
          )}

          {/* Return Audit Logs */}
          {returnLogs.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-border/40">
              <h4 className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('checkouts.loanHistory')} ({returnLogs.length} {t('common.results')})</span>
              </h4>

              <div className="space-y-2">
                {returnLogs.map(log => (
                  <div key={log.id} className="p-2.5 rounded-xl bg-muted/25 border border-border/40 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {log.evidence_photo_url && (
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoUrl(resolveStorageUrl(log.evidence_photo_url))}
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
                            <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-1.5 py-0.2 rounded font-bold">
                              S/N: {log.returned_serial_number}
                            </span>
                          ) : log.checkout_items?.serial_number ? (
                            <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-1.5 py-0.2 rounded font-bold">
                              S/N: {log.checkout_items.serial_number}
                            </span>
                          ) : null}
                          <span>— {t('checkouts.returnQty')} {log.returned_quantity} {log.checkout_items?.items?.unit || t('common.piece')}</span>
                          <span className={`ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            log.item_condition === 'normal'
                              ? 'bg-emerald-500/10 text-emerald-600'
                              : log.item_condition === 'consumed'
                              ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                              : 'bg-red-500/10 text-red-600'
                          }`}>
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
                            <span className="font-mono text-[10px] text-amber-700 dark:text-amber-400 bg-amber-500/10 px-1.5 py-0.2 rounded font-bold">
                              {t('checkouts.replacedSerialTag')} {log.replaced_serial_number}
                            </span>
                          )}
                          {log.is_reverted && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                              <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
                              {t('superRevert.returnLogReverted', { date: formatRevertDate(log.reverted_at, lang) })}
                            </span>
                          )}
                          {log.caim_ticket_id ? (() => {
                            const fallbackTicketUrl = `https://claims-nu-taupe.vercel.app/tickets?search=${encodeURIComponent(log.caim_ticket_id)}`;
                            const safeTicketUrl = getSafeExternalUrl(log.caim_ticket_url, fallbackTicketUrl);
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
                          })() : log.verification_status !== 'pending_review' && log.item_condition === 'consumed' && log.replaced_serial_number && (
                            <button
                              type="button"
                              disabled={syncingCaimId === log.id}
                              onClick={() => handleManualCaimSync(log)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 px-1.5 py-0.5 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                              title={t('checkouts.syncToCaimTitle', 'ส่งข้อมูลไปเปิด Ticket ในระบบ CAIM')}
                            >
                              <span>{syncingCaimId === log.id ? t('common.pleaseWait') : t('checkouts.syncToCaim', 'ส่งเคลม CAIM')}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                        <div className="text-[10px] text-muted-foreground mt-0.5">
                          {t('items.location')}: {log.projects?.name} • {t('history.performedBy')}: {log.profiles?.full_name || 'Staff'}
                        </div>
                        <RepairResolutionRow
                          log={log}
                          canResolveRepair={canResolveRepair}
                          canEditSerial={canEditSerial}
                          syncingCaimId={syncingCaimId}
                          onOpenRepair={(target) => {
                            setRepairLog(target);
                            setIsRepairModalOpen(true);
                          }}
                          onSyncCaim={handleManualCaimSync}
                          onOpenEditSerial={(target) => {
                            setEditSerialLog(target);
                            setIsEditSerialModalOpen(true);
                          }}
                        />
                        {log.is_reverted && log.revert_reason && (
                          <div className="text-[10px] text-amber-700 dark:text-amber-300 mt-0.5">
                            <span className="font-semibold">{t('superRevert.returnLogRevertedReason')}:</span> {log.revert_reason}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <div className="text-[11px] text-muted-foreground font-mono">
                        {format(new Date(log.returned_at), 'dd/MM/yyyy HH:mm')}
                      </div>
                      {canApprove && !log.is_reverted && log.verification_status === 'pending_review' && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={confirmingLogId === log.id}
                          onClick={() => handleConfirmReturnLog(log)}
                          className="rounded-lg h-8 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] gap-1.5 font-semibold shadow-2xs cursor-pointer"
                        >
                          {confirmingLogId === log.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>{t('checkouts.confirmReturn')}</span>
                        </Button>
                      )}
                      {canRevertAction && !log.is_reverted && log.verification_status !== 'pending_review' && onOpenRevertModal && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            onClose();
                            onOpenRevertModal(order, REVERT_KINDS.CHECKOUT_RETURN, log);
                          }}
                          className="rounded-lg h-9 min-h-[44px] sm:min-h-0 text-[11px] gap-1 font-semibold text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                          title={t('superRevert.revertReturnBtn')}
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          <span>{t('superRevert.revertReturnBtn')}</span>
                        </Button>
                      )}
                      {canRevertAction && !log.is_reverted && onOpenRevertModal
                        && !log.caim_stock_in_order_id && !log.caim_inbound_processed_at
                        && log.repair_resolution_status && log.repair_resolution_status !== 'unresolved' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            onClose();
                            onOpenRevertModal(order, REVERT_KINDS.CHECKOUT_REPAIR, log);
                          }}
                          className="rounded-lg h-9 min-h-[44px] sm:min-h-0 text-[11px] gap-1 font-semibold text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer"
                          title={t('superRevert.revertRepairBtn', 'ย้อนผลการซ่อม')}
                        >
                          <Wrench className="w-3 h-3" aria-hidden="true" />
                          <span>{t('superRevert.revertRepairBtn', 'ย้อนผลการซ่อม')}</span>
                        </Button>
                      )}
                      {canRevertAction && !log.is_reverted && onOpenRevertModal
                        && log.caim_stock_in_order_id && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            onClose();
                            onOpenRevertModal(order, REVERT_KINDS.CAIM_STOCK_IN, log);
                          }}
                          className="rounded-lg h-9 min-h-[44px] sm:min-h-0 text-[11px] gap-1 font-semibold text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title={t('superRevert.revertCaimStockInBtn', 'ย้อนการรับเข้า CAIM')}
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          <span>{t('superRevert.revertCaimStockInBtn', 'ย้อนการรับเข้า CAIM')}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Due Date Extension Audit Logs */}
          {extensionLogs.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-border/40">
              <h4 className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5" />
                <span>{t('checkouts.extendDueDate')} ({extensionLogs.length} {t('common.results')})</span>
              </h4>

              <div className="space-y-2">
                {extensionLogs.map(log => (
                  <div key={log.id} className="p-2.5 rounded-xl bg-amber-500/5 border border-amber-500/20 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-foreground flex items-center gap-1.5 flex-wrap">
                        <span className="text-muted-foreground line-through font-mono text-[11px]">
                          {log.previous_due_date ? format(new Date(log.previous_due_date), 'dd/MM/yyyy') : t('checkouts.indefiniteLoan')}
                        </span>
                        <ArrowRight className="w-3 h-3 text-amber-500" />
                        {log.new_due_date ? (
                          <span className="font-bold text-amber-700 dark:text-amber-400 font-mono">
                            {format(new Date(log.new_due_date), 'dd/MM/yyyy')}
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
                      {format(new Date(log.extended_at), 'dd/MM/yyyy HH:mm')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 flex-wrap sm:justify-between border-t border-border/40 pt-3">
          <div className="flex items-center gap-2">
            {CHECKOUT_DISPATCH_STATUSES.includes(order.status) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={generatingPdf}
                onClick={handleDownloadCheckoutPDF}
                className="rounded-lg h-9 text-xs gap-1.5 font-semibold text-indigo-700 dark:text-indigo-400 border-indigo-500/30 hover:bg-indigo-500/10 shadow-2xs cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{t('checkouts.printCheckoutSlip')}</span>
              </Button>
            )}

            {CHECKOUT_DISPATCH_STATUSES.includes(order.status) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={generatingPdf}
                onClick={handleDownloadDispatchPDF}
                className="rounded-lg h-9 text-xs gap-1.5 font-semibold text-sky-700 dark:text-sky-400 border-sky-500/30 hover:bg-sky-500/10 shadow-2xs cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span className="hidden sm:inline">{t('checkouts.printDispatchPdf', 'พิมพ์ใบนำส่งเบิกของ (PDF)')}</span>
              </Button>
            )}

            {returnLogs.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={generatingPdf}
                onClick={handleDownloadReturnPDF}
                className="rounded-lg h-9 text-xs gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 shadow-2xs cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{t('checkouts.printReturnReceipt')}</span>
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isIndefinite ? (
              <div className="inline-flex items-center gap-1.5 px-3 rounded-lg h-9 bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20 text-xs font-semibold select-none">
                <InfinityIcon className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                <span>{t('checkouts.indefiniteLoan')}</span>
              </div>
            ) : (
              !isOrderCompleted && remaining > 0 && order.status !== 'pending' && order.status !== 'rejected' && order.status !== 'cancelled' && onOpenExtendModal && canExtend && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onOpenExtendModal(order);
                  }}
                  className="rounded-lg h-9 border-amber-500/30 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 text-xs gap-1.5 font-semibold shadow-2xs cursor-pointer"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>{t('checkouts.extendDueDate')}</span>
                </Button>
              )
            )}

            {!isOrderCompleted && remaining > 0 && order.status !== 'pending' && order.status !== 'rejected' && order.status !== 'cancelled' && onOpenReturnModal && canReturn && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenReturnModal(order);
                }}
                className="rounded-lg h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1.5 font-semibold shadow-xs cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('checkouts.returnEquipment')}</span>
              </Button>
            )}

            {canRevertAction && onOpenRevertModal
              && (order.status === 'active' || order.status === 'overdue')
              && returnLogs.filter(log => !log.is_reverted).length === 0
              && (totalReturned + totalDamaged + totalConsumed) === 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenRevertModal(order, REVERT_KINDS.CHECKOUT_APPROVAL);
                }}
                className="rounded-lg h-9 min-h-[44px] sm:min-h-0 text-xs gap-1.5 font-semibold text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 shadow-2xs cursor-pointer px-4"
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
                className="rounded-lg h-9 min-h-[44px] sm:min-h-0 text-xs gap-1.5 font-semibold text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 shadow-2xs cursor-pointer px-4"
                title={t('superRevert.revertRejectionBtn')}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('superRevert.revertRejectionBtn')}</span>
              </Button>
            )}

            {canRevertAction && onOpenRevertModal
              && (order.status === 'completed' || order.status === 'partial_returned')
              && returnLogs.filter(log => !log.is_reverted).length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenRevertModal(order, REVERT_KINDS.CHECKOUT_RETURNS);
                }}
                className="rounded-lg h-9 min-h-[44px] sm:min-h-0 text-xs gap-1.5 font-semibold text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 shadow-2xs cursor-pointer px-4"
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
                className="rounded-lg h-9 text-xs gap-1.5 font-semibold text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 shadow-2xs cursor-pointer px-4"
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
              className="rounded-lg h-9 text-xs font-semibold"
            >
              {t('common.close')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* ซ่อมเสร็จ / แยกอะไหล่ / แทงจำหน่าย (migration 82) */}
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

    {/* ระบุ/แก้ไข S/N ย้อนหลังเพื่อส่งเคลม CAIM (migration 89) */}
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

    <Dialog open={Boolean(previewPhotoUrl)} onOpenChange={(open) => !open && setPreviewPhotoUrl(null)}>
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

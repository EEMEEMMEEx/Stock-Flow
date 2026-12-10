import { useState, useMemo, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import DataPagination from '@/components/data-display/DataPagination';
import { 
  Search, Clock, AlertTriangle, CheckCircle2, RotateCcw, 
  Eye, User, Building2, Phone, Layers, CalendarClock, Infinity as InfinityIcon, FileSpreadsheet, Camera
} from 'lucide-react';
import { differenceInDays } from 'date-fns';
import { CHECKOUT_DISPATCH_STATUSES, toSafeFileToken } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { canAccessCheckoutRecord } from '@/lib/orderHistoryAuth';
import toast from 'react-hot-toast';
import { useTranslation } from '@/i18n';
import { formatShortDate } from '@/lib/i18n-format';
import { REVERT_KINDS } from '@/lib/superRevert';
import { resolveCheckoutMeta } from '@/lib/checkoutDisplay';

const CheckoutActiveList = ({
  orders = [],
  loading = false,
  canReturn = true,
  canExtend = true,
  canApprove = false,
  currentUserId = null,
  onOpenReturnModal,
  onOpenReturnReviewModal,
  onOpenDetailModal,
  onOpenExtendModal,
  canRevertAction = false,
  onOpenRevertModal
}) => {
  const { t, lang } = useTranslation();
  const { user, profile, isAdmin, isSuperAdmin, can, canAny, permissions } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'overdue' | 'due_soon' | 'active'
  const [generatingPdf, setGeneratingPdf] = useState(false);

  const handleDownloadDispatchPDF = async (order) => {
    const authContext = { user, profile, isAdmin, isSuperAdmin, can, canAny, permissions };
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
      const blob = await pdf(<MaterialDispatchPDF order={order} items={order.checkout_items || []} mode="checkout" />).toBlob();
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

  const enrichedOrders = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return orders.map(order => {
      const isIndefinite = order.borrow_type === 'indefinite' || !order.expected_return_date;
      let isOverdue = false;
      let isDueSoon = false;
      let daysDiff = null;

      const totalBorrowed = (order.checkout_items || []).reduce((sum, i) => sum + Number(i.quantity_borrowed || 0), 0);
      const totalReturned = (order.checkout_items || []).reduce((sum, i) => sum + Number(i.quantity_returned || 0) + Number(i.quantity_damaged || 0) + Number(i.quantity_lost || 0) + Number(i.quantity_consumed || 0), 0);
      const remainingUnits = Math.max(0, totalBorrowed - totalReturned);
      const pendingReturnLogs = (order.checkout_return_logs || []).filter(
        (l) => l.verification_status === 'pending_review' && !l.is_reverted
      );
      const pendingReturnCount = pendingReturnLogs.length;
      const pendingReturnUnits = pendingReturnLogs.reduce(
        (sum, l) => sum + Number(l.returned_quantity || 0),
        0
      );
      const unsubmittedRemainingUnits = Math.max(0, remainingUnits - pendingReturnUnits);
      const isCompleted = order.status === 'completed' || Boolean(order.actual_returned_date) || remainingUnits <= 0;

      if (!isIndefinite && order.expected_return_date) {
        const dueDate = new Date(order.expected_return_date);
        dueDate.setHours(0, 0, 0, 0);
        isOverdue = dueDate < today && !isCompleted;
        daysDiff = differenceInDays(dueDate, today);
        isDueSoon = daysDiff >= 0 && daysDiff <= 2 && !isCompleted;
      }

      return {
        ...order,
        isIndefinite,
        isOverdue,
        isDueSoon,
        daysDiff,
        totalBorrowed,
        totalReturned,
        remainingUnits,
        pendingReturnLogs,
        pendingReturnCount,
        pendingReturnUnits,
        unsubmittedRemainingUnits,
        isCompleted
      };
    });
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return enrichedOrders.filter(order => {
      // CheckoutActiveList is exclusively for active (uncompleted) loans with remaining items.
      // Pending requisitions belong to CheckoutPendingList, and completed/rejected to CheckoutHistoryList.
      if (order.isCompleted || order.status === 'pending' || order.status === 'rejected' || order.status === 'cancelled') return false;

      // Filter by status
      if (statusFilter === 'overdue' && !order.isOverdue) return false;
      if (statusFilter === 'due_soon' && !order.isDueSoon) return false;
      if (statusFilter === 'active' && order.isOverdue) return false;

      // Filter by search query
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        order.order_number?.toLowerCase().includes(q) ||
        order.borrower_name?.toLowerCase().includes(q) ||
        order.borrower_department?.toLowerCase().includes(q) ||
        order.projects?.name?.toLowerCase().includes(q) ||
        order.projects?.project_code?.toLowerCase().includes(q) ||
        order.checkout_items?.some(i => i.items?.name?.toLowerCase().includes(q) || i.serial_number?.toLowerCase().includes(q))
      );
    });
  }, [enrichedOrders, statusFilter, searchQuery]);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, searchQuery, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const paginatedOrders = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredOrders.slice(start, start + pageSize);
  }, [filteredOrders, safePage, pageSize]);

  // Overall KPI metrics (calculated strictly from active loans)
  const activeOrders = enrichedOrders.filter(o => !o.isCompleted && o.status !== 'pending' && o.status !== 'rejected' && o.status !== 'cancelled');
  const overdueCount = activeOrders.filter(o => o.isOverdue).length;
  const dueSoonCount = activeOrders.filter(o => o.isDueSoon).length;
  const activeLoansCount = activeOrders.length;
  const totalUnitsBorrowed = activeOrders.reduce((sum, o) => sum + o.remainingUnits, 0);
  const onScheduleCount = Math.max(0, activeLoansCount - overdueCount);

  return (
    <div className="space-y-6">
      
      {/* Top Filter & Metric Badges */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          aria-pressed={statusFilter === 'all'}
          onClick={() => setStatusFilter('all')}
          className={`w-full text-left p-4 rounded-xl border text-card-foreground shadow-xs transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
            statusFilter === 'all' ? 'bg-indigo-500/10 border-indigo-500/40 ring-1 ring-indigo-500/30' : 'bg-card/70 border-border hover:bg-accent/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">{t('checkouts.activeLoans')}</span>
            <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Clock className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold tracking-tight text-foreground">{activeLoansCount}</span>
            <span className="text-xs text-muted-foreground font-medium">
              {activeLoansCount === 1 ? t('checkouts.order', 'order') : t('checkouts.orders', 'orders')} ({t('checkouts.unitsCount', { count: totalUnitsBorrowed })})
            </span>
          </div>
        </button>

        <button
          type="button"
          aria-pressed={statusFilter === 'due_soon'}
          onClick={() => setStatusFilter('due_soon')}
          className={`w-full text-left p-4 rounded-xl border text-card-foreground shadow-xs transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
            statusFilter === 'due_soon' ? 'bg-amber-500/10 border-amber-500/40 ring-1 ring-amber-500/30' : 'bg-card/70 border-border hover:bg-accent/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">{t('checkouts.dueSoon')}</span>
            <div className="p-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <Clock className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold tracking-tight text-amber-600 dark:text-amber-400">{dueSoonCount}</span>
            <span className="text-xs text-muted-foreground font-medium">
              {dueSoonCount === 1 ? t('checkouts.order', 'order') : t('checkouts.orders', 'orders')}
            </span>
          </div>
        </button>

        <button
          type="button"
          aria-pressed={statusFilter === 'overdue'}
          onClick={() => setStatusFilter('overdue')}
          className={`w-full text-left p-4 rounded-xl border text-card-foreground shadow-xs transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
            statusFilter === 'overdue' ? 'bg-red-500/10 border-red-500/40 ring-1 ring-red-500/30' : 'bg-card/70 border-border hover:bg-accent/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-red-600 dark:text-red-400">{t('checkouts.overdue')}</span>
            <div className="p-2 rounded-lg bg-red-500/10 text-red-600 dark:text-red-400">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold tracking-tight text-red-600 dark:text-red-400">{overdueCount}</span>
            <span className="text-xs text-muted-foreground font-medium">
              {overdueCount === 1 ? t('checkouts.order', 'order') : t('checkouts.orders', 'orders')}
            </span>
          </div>
        </button>

        <button
          type="button"
          aria-pressed={statusFilter === 'active'}
          onClick={() => setStatusFilter('active')}
          className={`w-full text-left p-4 rounded-xl border text-card-foreground shadow-xs transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${
            statusFilter === 'active' ? 'bg-emerald-500/10 border-emerald-500/40 ring-1 ring-emerald-500/30' : 'bg-card/70 border-border hover:bg-accent/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">{t('checkouts.onSchedule')}</span>
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
              {onScheduleCount}
            </span>
            <span className="text-xs text-muted-foreground font-medium">
              {onScheduleCount === 1 ? t('checkouts.order', 'order') : t('checkouts.orders', 'orders')}
            </span>
          </div>
        </button>
      </div>

      {/* Main Table Card */}
      <Card className="rounded-xl bg-card border border-border shadow-xs">
        <CardHeader className="border-b border-border/40 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <CardTitle className="text-sm font-bold flex items-center gap-2 text-foreground">
            <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Layers className="w-4 h-4" />
            </div>
            <span>{t('checkouts.activeLoans')} ({filteredOrders.length} {t('common.records')})</span>
          </CardTitle>

          {/* Search Box */}
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={t('checkouts.searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 h-9 text-base sm:text-xs rounded-lg"
            />
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="py-16 text-center text-muted-foreground text-xs">
              {t('common.loading')}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground text-xs space-y-1">
              <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-500 opacity-60 stroke-1" />
              <p className="font-semibold text-foreground">{t('checkouts.noActiveLoansFound')}</p>
              <p className="text-[11px]">{t('checkouts.noActiveLoansDesc')}</p>
            </div>
          ) : (
            <div className="divide-y divide-border/40">
              {paginatedOrders.map(order => {
                const { department, location } = resolveCheckoutMeta(order);

                return (
                  <div 
                    key={order.id}
                    data-order-number={order.order_number}
                    className="p-4 sm:p-5 hover:bg-muted/15 transition-all flex flex-col xl:flex-row xl:items-center justify-between gap-4"
                  >
                    {/* Left: Borrower & Order Info */}
                    <div className="space-y-1.5 min-w-0 flex-1 xl:min-w-[320px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-500/10 px-2.5 py-0.5 rounded-lg whitespace-nowrap shrink-0">
                          {order.order_number}
                        </span>

                        {/* Status Badges */}
                        {order.isIndefinite ? (
                          <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-bold bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                            <InfinityIcon className="w-3 h-3 text-slate-600 dark:text-slate-400" />
                            {t('checkouts.indefiniteLoan')}
                          </span>
                        ) : order.isOverdue ? (
                          <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-bold bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/30 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                            <AlertTriangle className="w-3 h-3" />
                            {t('checkouts.overdueBy', { days: Math.abs(order.daysDiff) })}
                          </span>
                        ) : order.isDueSoon ? (
                          <span className="px-2.5 py-0.5 rounded-lg text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                            <Clock className="w-3 h-3" />
                            {order.daysDiff === 0 ? t('checkouts.dueToday') : t('checkouts.dueIn', { days: order.daysDiff })}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 whitespace-nowrap shrink-0">
                            {t('common.active')}
                          </span>
                        )}

                        {order.status === 'partial_returned' && (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-blue-500/10 text-blue-600 border border-blue-500/20 whitespace-nowrap shrink-0">
                            {t('checkouts.processing')} ({order.totalReturned}/{order.totalBorrowed})
                          </span>
                        )}

                        {order.pendingReturnCount > 0 && (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                            <Camera className="w-3 h-3" />
                            <span>{t('checkouts.pendingReturnReviewBadge')} ({order.pendingReturnCount})</span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-foreground font-semibold">
                        <span className="flex items-center gap-1 min-w-0">
                          <User className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          <span className="truncate" title={order.borrower_name}>{order.borrower_name}</span>
                          {department && (
                            <span className="text-muted-foreground font-normal truncate" title={department}>
                              ({department})
                            </span>
                          )}
                        </span>
                        {order.borrower_phone && (
                          <span className="text-muted-foreground font-normal flex items-center gap-1" title={order.borrower_phone}>
                            <Phone className="w-3 h-3 shrink-0" />
                            <span className="truncate">{order.borrower_phone}</span>
                          </span>
                        )}
                        {location && (
                          <span className="text-muted-foreground font-normal flex items-center gap-1 min-w-0" title={location}>
                            <Building2 className="w-3 h-3 text-indigo-500 shrink-0" />
                            <span className="truncate">{location}</span>
                          </span>
                        )}
                      </div>

                      {/* Items Summary */}
                      <div className="text-[11px] text-muted-foreground pt-1 flex flex-wrap gap-1.5">
                        {order.checkout_items?.map((item, idx) => (
                          <span
                            key={item.id || idx}
                            title={`${item.items?.name || t('common.item')} ×${item.quantity_borrowed - (item.quantity_returned + item.quantity_damaged + item.quantity_lost + (Number(item.quantity_consumed) || 0))} ${item.items?.unit || t('common.piece')}${item.serial_number ? ` (S/N: ${item.serial_number})` : ''}`}
                            className="inline-block max-w-full truncate align-middle whitespace-nowrap bg-muted/60 px-2 py-0.5 rounded-md border border-border/40 font-mono text-[10px]"
                          >
                            {item.items?.name || t('common.item')} ×{item.quantity_borrowed - (item.quantity_returned + item.quantity_damaged + item.quantity_lost + (Number(item.quantity_consumed) || 0))} {item.items?.unit || t('common.piece')}
                            {item.serial_number && <span className="text-indigo-600 dark:text-indigo-400"> (S/N: {item.serial_number})</span>}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Right: Date & Action Buttons */}
                    <div className="flex flex-wrap items-center justify-end gap-2 min-w-0 w-full xl:w-auto self-end xl:self-center">
                      <div className="text-right mr-2 hidden sm:block whitespace-nowrap shrink-0">
                        <div className="text-[11px] text-muted-foreground">
                          {t('checkouts.borrowDate')}: {formatShortDate(order.checkout_date, { lang })}
                        </div>
                        <div className={`text-xs font-bold ${
                          order.isOverdue 
                            ? 'text-red-600 dark:text-red-400' 
                            : order.isIndefinite 
                            ? 'text-slate-600 dark:text-slate-400 font-medium' 
                            : 'text-foreground'
                        }`}>
                          {t('checkouts.dueDate')}: {order.isIndefinite ? t('checkouts.indefiniteLoan') : formatShortDate(order.expected_return_date, { lang })}
                        </div>
                      </div>

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onOpenDetailModal(order)}
                        className="rounded-lg h-11 sm:h-9 text-xs gap-1.5 font-semibold shadow-2xs cursor-pointer"
                        title={t('common.viewDetails')}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{t('common.viewDetails')}</span>
                      </Button>

                      {CHECKOUT_DISPATCH_STATUSES.includes(order.status) && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={generatingPdf}
                          onClick={() => handleDownloadDispatchPDF(order)}
                          className="rounded-lg h-11 sm:h-9 text-xs gap-1.5 font-semibold text-sky-700 dark:text-sky-400 border-sky-500/30 hover:bg-sky-500/10 shadow-2xs cursor-pointer"
                          title={t('checkouts.printDispatchPdf', 'พิมพ์ใบนำส่งเบิกของ (PDF)')}
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          <span className="hidden sm:inline">{t('checkouts.printDispatchPdf', 'พิมพ์ใบนำส่งเบิกของ')}</span>
                        </Button>
                      )}

                      {order.isIndefinite ? (
                        <div className="inline-flex items-center gap-1 px-2.5 rounded-lg h-9 bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20 text-xs font-semibold select-none" title={t('checkouts.indefiniteLoan')}>
                          <InfinityIcon className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                          <span className="hidden sm:inline">{t('checkouts.indefiniteLoan')}</span>
                        </div>
                      ) : (
                        canExtend && onOpenExtendModal && !order.isCompleted && order.remainingUnits > 0 && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenExtendModal(order)}
                            className="rounded-lg h-11 sm:h-9 text-xs gap-1.5 font-semibold border-amber-500/30 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 shadow-2xs cursor-pointer"
                            title={t('checkouts.extendLoan')}
                          >
                            <CalendarClock className="w-3.5 h-3.5" />
                            <span>{t('checkouts.extendLoan')}</span>
                          </Button>
                        )
                      )}

                      {canRevertAction && order.totalReturned === 0 && order.status !== 'partial_returned' && onOpenRevertModal && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenRevertModal(order, REVERT_KINDS.CHECKOUT_APPROVAL)}
                          className="rounded-lg h-11 sm:h-9 min-h-[44px] sm:min-h-0 text-xs gap-1.5 font-semibold text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/40 shadow-2xs cursor-pointer"
                          title={t('superRevert.revertCheckoutApprovalBtn')}
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline">{t('superRevert.revertCheckoutApprovalBtn')}</span>
                        </Button>
                      )}

                      {canApprove && order.pendingReturnCount > 0 && onOpenReturnReviewModal && (
                        <Button
                          size="sm"
                          onClick={() => onOpenReturnReviewModal(order)}
                          className="rounded-lg h-11 sm:h-9 px-3.5 bg-amber-600 hover:bg-amber-700 text-white text-xs gap-1.5 font-semibold shadow-xs cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t('checkouts.reviewReturnBtn')} ({order.pendingReturnCount})</span>
                        </Button>
                      )}

                      {(canReturn || (Boolean(currentUserId) && (order.borrower_id === currentUserId || order.created_by === currentUserId))) && !order.isCompleted && order.unsubmittedRemainingUnits > 0 && (
                        <Button
                          size="sm"
                          onClick={() => onOpenReturnModal(order)}
                          className="rounded-lg h-11 sm:h-9 px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs gap-1.5 font-semibold shadow-xs cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{t('checkouts.returnEquipment')}</span>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredOrders.length > 0 && (
            <DataPagination
              currentPage={safePage}
              totalPages={totalPages}
              totalItems={filteredOrders.length}
              pageSize={pageSize}
              pageSizeOptions={[10, 15, 30, 50]}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
              className="px-4 py-3"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default CheckoutActiveList;

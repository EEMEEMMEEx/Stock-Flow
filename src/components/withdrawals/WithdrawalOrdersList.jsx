import { Fragment, useState, useMemo, useRef, useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import DataPagination from '@/components/data-display/DataPagination';
import {
  ArrowUpFromLine, CheckCircle2, Clock,
  FileText, Search, Copy,
  Check, Eye, Download, RotateCcw, Printer, Ban, Loader2, MoreHorizontal, XCircle
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from '@/i18n';
import { formatDateTime, formatShortDate, formatTime } from '@/lib/i18n-format';
import { getWarehouseLabel } from '@/lib/withdrawalStock';
import StatusBadge from '@/components/ui/StatusBadge';
import { REVERT_KINDS } from '@/lib/superRevert';
import PendingApprovalOverdueNotice, { PendingOverdueBadge } from '@/components/common/PendingApprovalOverdueNotice';

const WithdrawalOrdersList = ({
  orders = [],
  projects = [],
  loading = false,
  isAdmin: _isAdmin = false,
  isSuperAdmin = false,
  canApprove = false,
  canReject = false,
  canComplete = false,
  canCancel = false,
  getPendingFollowUp = null,
  onOpenPosMode,
  onViewOrderDetails,
  onDownloadPDF,
  onDownloadDispatchPDF,
  onApproveOrder,
  onOpenRejectModal,
  onOpenCancelModal,
  onCompleteOrder,
  processingOrderId = null,
  canRevertAction = false,
  onOpenRevertModal
}) => {
  const { t, lang } = useTranslation();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [copiedId, setCopiedId] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [localConfirming, setLocalConfirming] = useState(false);
  const confirmLockRef = useRef(false);

  const isConfirmProcessing = Boolean(
    localConfirming ||
      (confirmAction && processingOrderId === confirmAction.order?.id)
  );

  const handleConfirmMutation = async () => {
    if (!confirmAction?.order || confirmLockRef.current || isConfirmProcessing) return;
    confirmLockRef.current = true;
    setLocalConfirming(true);
    try {
      const { type, order } = confirmAction;
      let result;
      if (type === 'approve' && onApproveOrder) {
        result = await onApproveOrder(order.id);
      } else if (type === 'complete' && onCompleteOrder) {
        result = await onCompleteOrder(order.id);
      }
      if (result !== false) {
        setConfirmAction(null);
      }
    } finally {
      confirmLockRef.current = false;
      setLocalConfirming(false);
    }
  };

  // Filter orders
  const filteredOrders = useMemo(() => {
    return orders.filter(order => {
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        (order.id && order.id.toLowerCase().includes(q)) ||
        (order.purpose && order.purpose.toLowerCase().includes(q)) ||
        (order.projects?.name && order.projects.name.toLowerCase().includes(q)) ||
        (order.projects?.project_code && order.projects.project_code.toLowerCase().includes(q)) ||
        (order.profiles?.full_name && order.profiles.full_name.toLowerCase().includes(q)) ||
        (order.delivery_address && order.delivery_address.toLowerCase().includes(q));

      const matchStatus = statusFilter === 'all' || order.status === statusFilter;

      return matchSearch && matchStatus;
    });
  }, [orders, search, statusFilter]);

  // Reset pagination whenever filters or pageSize change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedOrders = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredOrders.slice(start, start + pageSize);
  }, [filteredOrders, safePage, pageSize]);

  const handleCopyOrderId = (id, e) => {
    e.stopPropagation();
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    toast.success(t('withdrawals.requestIdCopied', 'Request ID copied'));
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Stats calculation
  const totalOrdersCount = orders.length;
  const pendingOrdersCount = orders.filter(o => o.status === 'pending').length;
  const approvedOrdersCount = orders.filter(o => o.status === 'approved').length;
  const completedOrdersCount = orders.filter(o => o.status === 'completed').length;
  const rejectedOrdersCount = orders.filter(o => o.status === 'rejected').length;
  const cancelledOrdersCount = orders.filter(o => o.status === 'cancelled').length;

  const getRevertKind = (status) => {
    if (status === 'completed') return REVERT_KINDS.WITHDRAWAL_COMPLETION;
    if (status === 'approved') return REVERT_KINDS.WITHDRAWAL_APPROVAL;
    return REVERT_KINDS.WITHDRAWAL_REJECTION;
  };

  const getRevertLabel = (status) => {
    if (status === 'completed') return t('superRevert.revertCompletionBtn');
    if (status === 'approved') return t('superRevert.revertApprovalBtn');
    return t('superRevert.revertRejectionBtn');
  };

  const renderSecondaryActionsMenu = (order) => {
    const isRowBusy = processingOrderId === order.id;
    const canDownloadPdfs = order.status === 'approved' || order.status === 'completed';
    const showReject = order.status === 'pending' && canReject;
    const showRevert = Boolean(
      canRevertAction &&
        (order.status === 'completed' || order.status === 'approved' || order.status === 'rejected')
    );
    const showCancel = Boolean((canCancel || isSuperAdmin) && order.status !== 'cancelled');
    const hasDangerActions = showReject || showRevert || showCancel;

    if (!canDownloadPdfs && !hasDangerActions) {
      return null;
    }

    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={isRowBusy}
            aria-label={t('common.actions', 'Actions')}
            title={t('common.actions', 'Actions')}
            className="h-11 w-11 sm:h-8 sm:w-8 rounded-lg border-border text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer shrink-0 disabled:opacity-50"
          >
            <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {canDownloadPdfs && (
            <>
              <DropdownMenuItem
                disabled={isRowBusy}
                onSelect={() => onDownloadPDF?.(order)}
                className="text-xs font-medium text-indigo-700 dark:text-indigo-300"
              >
                <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('withdrawals.printPdf', 'Print / Download Issue Slip (PDF)')}</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={isRowBusy}
                onSelect={() => onDownloadDispatchPDF?.(order)}
                className="text-xs font-medium text-sky-700 dark:text-sky-300"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('withdrawals.dispatchNote', 'ใบนำส่ง')} (PDF)</span>
              </DropdownMenuItem>
            </>
          )}

          {canDownloadPdfs && hasDangerActions && <DropdownMenuSeparator />}

          {showReject && (
            <DropdownMenuItem
              disabled={isRowBusy}
              onSelect={() => onOpenRejectModal?.(order)}
              className="text-xs font-medium text-destructive focus:text-destructive"
            >
              <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('common.rejected', 'Reject')}</span>
            </DropdownMenuItem>
          )}

          {showRevert && (
            <DropdownMenuItem
              disabled={isRowBusy}
              onSelect={() => onOpenRevertModal?.(order, getRevertKind(order.status))}
              className="text-xs font-medium text-amber-700 dark:text-amber-300"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{getRevertLabel(order.status)}</span>
            </DropdownMenuItem>
          )}

          {showCancel && (
            <DropdownMenuItem
              disabled={isRowBusy}
              onSelect={() => onOpenCancelModal?.(order)}
              className="text-xs font-medium text-destructive focus:text-destructive"
            >
              <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('withdrawals.cancelOrder', 'Cancel Request (SUPER)')}</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  return (
    <div className="space-y-5 animate-in fade-in-50 duration-200">
      {/* Stats KPI Header Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <Card className="p-4 rounded-xl bg-card border border-border shadow-xs space-y-1 hover:border-indigo-500/30 transition-colors">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>{t('withdrawals.totalRequests', 'Total Requests')}</span>
            <FileText className="w-4 h-4 text-indigo-500" aria-hidden="true" />
          </div>
          <p className="text-xl font-bold font-mono text-foreground">{loading ? '-' : totalOrdersCount}</p>
        </Card>

        <Card className="p-4 rounded-xl bg-card border border-amber-500/30 bg-amber-500/5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-amber-700 dark:text-amber-300 font-semibold">
            <span>{t('common.pending', 'Pending')}</span>
            <Clock className="w-4 h-4 text-amber-500" aria-hidden="true" />
          </div>
          <p className="text-xl font-bold font-mono text-amber-600 dark:text-amber-400">{loading ? '-' : pendingOrdersCount}</p>
        </Card>

        <Card className="p-4 rounded-xl bg-card border border-blue-500/30 bg-blue-500/5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-blue-700 dark:text-blue-300 font-semibold">
            <span>{t('common.approved', 'Approved')}</span>
            <CheckCircle2 className="w-4 h-4 text-blue-500" aria-hidden="true" />
          </div>
          <p className="text-xl font-bold font-mono text-blue-600 dark:text-blue-400">{loading ? '-' : approvedOrdersCount}</p>
        </Card>

        <Card className="p-4 rounded-xl bg-card border border-emerald-500/30 bg-emerald-500/5 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
            <span>{t('common.completed', 'Completed')}</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" aria-hidden="true" />
          </div>
          <p className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">{loading ? '-' : completedOrdersCount}</p>
        </Card>
      </div>

      {/* Search, Filter & Quick POS Action Toolbar */}
      <div className="p-4 rounded-xl bg-card border border-border shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              aria-label={t('withdrawals.searchRequestsPlaceholder', 'Search requests... (ID, Project, Requester, Purpose)')}
              placeholder={t('withdrawals.searchRequestsPlaceholder', 'Search requests... (ID, Project, Requester, Purpose)')}
              className="pl-9 h-11 sm:h-9 rounded-lg bg-background border-border text-base sm:text-xs shadow-2xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          {onOpenPosMode && (
            <Button
              type="button"
              onClick={onOpenPosMode}
              className="h-11 sm:h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs shadow-xs gap-2 transition-all cursor-pointer shrink-0"
            >
              <ArrowUpFromLine className="w-4 h-4" aria-hidden="true" />
              <span>{t('withdrawals.createRequestPos', '+ Create Request (POS)')}</span>
            </Button>
          )}
        </div>

        {/* Status Filter Buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-thin">
          <Button
            type="button"
            variant={statusFilter === 'all' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setStatusFilter('all')}
            className={`h-11 sm:h-9 sm:h-8 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              statusFilter === 'all'
                ? 'bg-slate-900 text-slate-50 dark:bg-slate-50 dark:text-slate-900'
                : 'border-border text-muted-foreground hover:bg-accent'
            }`}
          >
            {t('common.all', 'All')} ({orders.length})
          </Button>

          <Button
            type="button"
            variant={statusFilter === 'pending' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setStatusFilter('pending')}
            className={`h-11 sm:h-9 sm:h-8 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              statusFilter === 'pending'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted'
            }`}
          >
            {t('common.pending', 'Pending')} ({pendingOrdersCount})
          </Button>

          <Button
            type="button"
            variant={statusFilter === 'approved' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setStatusFilter('approved')}
            className={`h-11 sm:h-9 sm:h-8 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              statusFilter === 'approved'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted'
            }`}
          >
            {t('common.approved', 'Approved')} ({approvedOrdersCount})
          </Button>

          <Button
            type="button"
            variant={statusFilter === 'completed' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setStatusFilter('completed')}
            className={`h-11 sm:h-9 sm:h-8 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              statusFilter === 'completed'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted'
            }`}
          >
            {t('common.completed', 'Completed')} ({completedOrdersCount})
          </Button>

          <Button
            type="button"
            variant={statusFilter === 'rejected' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setStatusFilter('rejected')}
            className={`h-11 sm:h-9 sm:h-8 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              statusFilter === 'rejected'
                ? 'bg-red-600 text-white shadow-xs'
                : 'border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted'
            }`}
          >
            {t('common.rejected', 'Rejected')} ({rejectedOrdersCount})
          </Button>

          <Button
            type="button"
            variant={statusFilter === 'cancelled' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setStatusFilter('cancelled')}
            className={`h-11 sm:h-9 sm:h-8 px-2.5 rounded-lg text-xs font-semibold transition-all cursor-pointer shrink-0 ${
              statusFilter === 'cancelled'
                ? 'bg-slate-700 text-white shadow-xs'
                : 'border-slate-500/30 text-slate-700 dark:text-slate-300 hover:bg-slate-500/10'
            }`}
          >
            {t('common.cancelled', 'Cancelled')} ({cancelledOrdersCount})
          </Button>

          {(search || statusFilter !== 'all') && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch('');
                setStatusFilter('all');
              }}
              className="h-11 sm:h-9 sm:h-8 px-2 text-xs font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg shrink-0 gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> {t('common.reset', 'Reset')}
            </Button>
          )}
        </div>
      </div>

      {/* Loading / Empty / Responsive Orders Views */}
      {loading ? (
        <DataStateBanner
          state="loading"
          title={t('withdrawals.loadingRequests', 'Loading requisition requests...')}
          skeletonRows={5}
        />
      ) : filteredOrders.length === 0 ? (
        <DataStateBanner
          state="empty"
          icon={FileText}
          title={t('withdrawals.noRequestsFound', 'No requisition requests found')}
          description={t('withdrawals.noRequestsHint', 'Click "+ Create Request (POS)" above to create a new request')}
          action={
            (search || statusFilter !== 'all') ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('common.reset', 'Reset')}</span>
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          {/* Mobile Card Layout (< md) — zero horizontal table overflow */}
          <div className="md:hidden space-y-3">
            {paginatedOrders.map(order => {
              const sourceWarehouseNames = [...new Set((order.withdrawal_items || [])
                .map(item => item.project_id)
                .filter(Boolean))]
                .map(id => getWarehouseLabel(projects.find(p => p.id === id)))
                .filter(Boolean);

              const followUp = order.status === 'pending' ? (getPendingFollowUp?.(order) || null) : null;
              const isOverdue = Boolean(followUp?.evaluation?.isOverdue);
              const isRowBusy = processingOrderId === order.id;

              return (
                <Card
                  key={order.id}
                  className={`p-4 rounded-xl border shadow-xs space-y-3 ${
                    isOverdue
                      ? 'border-rose-500/40 bg-rose-500/5'
                      : 'border-border bg-card'
                  }`}
                >
                  {/* Card Header: Project, ID & Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-bold text-sm text-foreground leading-snug break-words">
                        {order.projects?.project_code ? `[${order.projects.project_code}] ` : ''}
                        {order.projects?.name || '-'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground font-mono">
                        <span>#{order.id?.slice(0, 8)}</span>
                        <button
                          type="button"
                          onClick={(e) => handleCopyOrderId(order.id, e)}
                          aria-label={t('common.copy', 'Copy Request ID')}
                          title={t('common.copy', 'Copy Request ID')}
                          className="inline-flex items-center justify-center p-1 rounded hover:bg-muted hover:text-foreground cursor-pointer"
                        >
                          {copiedId === order.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        <span>•</span>
                        <span>
                          {formatDateTime(order.requested_at, { lang })}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <StatusBadge
                        status={order.status}
                        has_shortage={order.has_shortage}
                        is_shortage_override={order.is_shortage_override}
                      />
                      <PendingOverdueBadge evaluation={followUp?.evaluation} showElapsed={false} />
                      {order.last_reverted_at && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
                          {t('superRevert.revertedBadge')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Multi-warehouse chips */}
                  {sourceWarehouseNames.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {sourceWarehouseNames.slice(0, 2).map(name => (
                        <span key={name} className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-muted text-muted-foreground border border-border/60">
                          {name}
                        </span>
                      ))}
                      {sourceWarehouseNames.length > 2 && (
                        <span className="px-1.5 py-0.5 rounded-md bg-muted border border-border text-[10px] font-bold text-muted-foreground">
                          +{sourceWarehouseNames.length - 2}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Requester & Purpose */}
                  <div className="text-xs space-y-1.5 pt-2 border-t border-border/50">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-bold flex items-center justify-center text-[10px] shrink-0">
                        {order.profiles?.full_name?.charAt(0) || 'U'}
                      </div>
                      <span className="font-semibold text-foreground truncate">
                        {order.profiles?.full_name || t('common.user', 'User')}
                      </span>
                    </div>
                    {order.purpose && (
                      <p className="text-foreground/90 line-clamp-2">{order.purpose}</p>
                    )}
                    {order.delivery_address && (
                      <p className="text-[11px] text-muted-foreground truncate">
                        {t('withdrawals.deliverTo', 'Deliver to: {{address}}', { address: order.delivery_address })}
                      </p>
                    )}
                  </div>

                  {followUp && (
                    <PendingApprovalOverdueNotice followUp={followUp} variant="compact" />
                  )}

                  {/* Touch-Friendly Action Row */}
                  <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onViewOrderDetails(order)}
                      className="flex-1 min-h-[44px] rounded-xl text-xs font-semibold gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-4 h-4" aria-hidden="true" />
                      <span>{t('common.details', 'Details')}</span>
                    </Button>

                    {order.status === 'pending' && canApprove && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isRowBusy}
                        className="flex-1 min-h-[44px] rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-2xs gap-1.5 disabled:opacity-50"
                        onClick={() => setConfirmAction({ type: 'approve', order })}
                      >
                        {isRowBusy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                        <span>{t('withdrawals.approveOrder', 'Approve')}</span>
                      </Button>
                    )}

                    {order.status === 'approved' && canComplete && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isRowBusy}
                        className="flex-1 min-h-[44px] rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer shadow-2xs gap-1.5 disabled:opacity-50"
                        onClick={() => setConfirmAction({ type: 'complete', order })}
                      >
                        {isRowBusy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                        <span>{t('withdrawals.confirmReceipt', 'Confirm Receipt')}</span>
                      </Button>
                    )}

                    {renderSecondaryActionsMenu(order)}
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Desktop Table Card (>= md) */}
          <Card className="hidden md:block overflow-hidden bg-card border border-border rounded-xl shadow-xs">
            <Table>
              <TableHeader className="bg-muted/50 text-xs">
                <TableRow>
                  <TableHead className="w-32">{t('withdrawals.requestDate', 'Request Date')}</TableHead>
                  <TableHead>{t('withdrawals.requestIdProject', 'Request ID / Project')}</TableHead>
                  <TableHead>{t('common.requester', 'Requester')}</TableHead>
                  <TableHead>{t('withdrawals.purpose', 'Purpose')}</TableHead>
                  <TableHead className="text-center">{t('common.status', 'Status')}</TableHead>
                  <TableHead className="text-right">{t('common.actions', 'Actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-xs">
                {paginatedOrders.map(order => {
                  const sourceWarehouseNames = [...new Set((order.withdrawal_items || [])
                    .map(item => item.project_id)
                    .filter(Boolean))]
                    .map(id => getWarehouseLabel(projects.find(p => p.id === id)))
                    .filter(Boolean);

                  const followUp = order.status === 'pending' ? (getPendingFollowUp?.(order) || null) : null;
                  const isOverdue = Boolean(followUp?.evaluation?.isOverdue);
                  const isRowBusy = processingOrderId === order.id;

                  return (
                    <Fragment key={order.id}>
                      <TableRow
                        className={`transition-colors cursor-pointer ${
                          followUp ? 'border-b-0 ' : ''
                        }${
                          isOverdue
                            ? 'bg-rose-500/5 hover:bg-rose-500/10'
                            : 'hover:bg-accent/40'
                        }`}
                        onClick={() => onViewOrderDetails(order)}
                      >
                        {/* Date Column */}
                        <TableCell className="font-medium text-xs whitespace-nowrap">
                          <div className="font-bold text-foreground">
                            {formatShortDate(order.requested_at, { lang })}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            {formatTime(order.requested_at, { lang, includeSeconds: true, fallback: '' })}
                          </div>
                        </TableCell>

                        {/* Project & Order ID Column */}
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-foreground">
                              {order.projects?.project_code ? `[${order.projects.project_code}] ` : ''}{order.projects?.name || '-'}
                            </span>
                          </div>
                          {sourceWarehouseNames.length > 1 && (
                            <div className="flex flex-wrap items-center gap-1 mt-1">
                              {sourceWarehouseNames.slice(0, 2).map(name => (
                                <span key={name} className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-muted text-muted-foreground border border-border/60">
                                  {name}
                                </span>
                              ))}
                              {sourceWarehouseNames.length > 2 && (
                                <span className="px-1.5 py-0.5 rounded-md bg-muted border border-border text-[10px] font-bold text-muted-foreground">
                                  +{sourceWarehouseNames.length - 2}
                                </span>
                              )}
                            </div>
                          )}
                          <div className="flex items-center gap-1 text-[10px] text-muted-foreground font-mono mt-0.5">
                            <span>ID: #{order.id?.slice(0, 8)}</span>
                            <button
                              type="button"
                              onClick={(e) => handleCopyOrderId(order.id, e)}
                              aria-label={t('common.copy', 'Copy Request ID')}
                              title={t('common.copy', 'Copy Request ID')}
                              className="hover:text-foreground p-0.5 rounded cursor-pointer"
                            >
                              {copiedId === order.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            </button>
                          </div>
                        </TableCell>

                        {/* Requester Column */}
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-bold flex items-center justify-center text-[10px]">
                              {order.profiles?.full_name?.charAt(0) || 'U'}
                            </div>
                            <span className="font-semibold text-foreground">{order.profiles?.full_name || t('common.user', 'User')}</span>
                          </div>
                        </TableCell>

                        {/* Purpose Column */}
                        <TableCell className="max-w-[200px]">
                          <p className="text-foreground truncate">{order.purpose || '-'}</p>
                          {order.delivery_address && (
                            <p className="text-[10px] text-muted-foreground truncate">
                              {t('withdrawals.deliverTo', 'Deliver to: {{address}}', { address: order.delivery_address })}
                            </p>
                          )}
                        </TableCell>

                        {/* Status Column */}
                        <TableCell className="text-center">
                          <div className="flex flex-col items-center gap-1">
                            <StatusBadge
                              status={order.status}
                              has_shortage={order.has_shortage}
                              is_shortage_override={order.is_shortage_override}
                            />
                            <PendingOverdueBadge evaluation={followUp?.evaluation} showElapsed={false} />
                            {order.last_reverted_at && (
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
                                {t('superRevert.revertedBadge')}
                              </span>
                            )}
                          </div>
                        </TableCell>

                        {/* Action Buttons Column: Primary Actions + Secondary DropdownMenu */}
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => onViewOrderDetails(order)}
                              className="h-11 sm:h-8 px-2.5 rounded-lg text-xs font-semibold gap-1 hover:bg-accent cursor-pointer"
                              title={t('common.viewDetails', 'View request details')}
                            >
                              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('common.details', 'Details')}</span>
                            </Button>

                            {order.status === 'pending' && canApprove && (
                              <Button
                                type="button"
                                size="xs"
                                disabled={isRowBusy}
                                className="h-11 sm:h-8 px-2.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-2xs gap-1 disabled:opacity-50"
                                onClick={() => setConfirmAction({ type: 'approve', order })}
                              >
                                {isRowBusy && (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                )}
                                <span>{t('withdrawals.approveOrder', 'Approve')}</span>
                              </Button>
                            )}

                            {order.status === 'approved' && canComplete && (
                              <Button
                                type="button"
                                size="xs"
                                disabled={isRowBusy}
                                className="h-11 sm:h-8 px-2.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer shadow-2xs gap-1 disabled:opacity-50"
                                onClick={() => setConfirmAction({ type: 'complete', order })}
                              >
                                {isRowBusy && (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                )}
                                <span>{t('withdrawals.confirmReceipt', 'Confirm Receipt')}</span>
                              </Button>
                            )}

                            {renderSecondaryActionsMenu(order)}
                          </div>
                        </TableCell>
                      </TableRow>
                      {followUp && (
                        <TableRow
                          className={isOverdue ? 'bg-rose-500/5 hover:bg-rose-500/5' : 'bg-muted/15 hover:bg-muted/15'}
                        >
                          <TableCell colSpan={6} className="pt-0 pb-3 px-3.5">
                            <PendingApprovalOverdueNotice followUp={followUp} variant="compact" />
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </Card>

          {/* Pagination */}
          <DataPagination
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={filteredOrders.length}
            pageSize={pageSize}
            pageSizeOptions={[10, 20, 50, 100]}
            onPageChange={setCurrentPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setCurrentPage(1);
            }}
          />
        </>
      )}

      {/* Confirmation AlertDialog for Stock-Mutating Row Actions */}
      <AlertDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open && !isConfirmProcessing) setConfirmAction(null);
        }}
      >
        <AlertDialogContent
          onEscapeKeyDown={(e) => {
            if (isConfirmProcessing) e.preventDefault();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <CheckCircle2 className={confirmAction?.type === 'approve' ? 'w-5 h-5 text-emerald-500' : 'w-5 h-5 text-primary'} aria-hidden="true" />
              {confirmAction?.type === 'approve'
                ? t('withdrawals.confirmApproveTitle')
                : t('withdrawals.confirmCompleteTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground pt-1">
              {confirmAction?.type === 'approve'
                ? t('withdrawals.confirmApproveDesc')
                : t('withdrawals.confirmCompleteDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {confirmAction?.order && (
            <div className="rounded-lg border border-border/70 bg-muted/40 p-3 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t('withdrawals.orderId', 'Order ID')}:</span>
                <span className="font-mono font-bold text-foreground">
                  #{confirmAction.order.id?.split('-')[0]?.toUpperCase()}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t('common.project', 'Project')}:</span>
                <span className="font-medium text-foreground text-right truncate">
                  {confirmAction.order.projects?.name || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t('withdrawals.requester', 'Requester')}:</span>
                <span className="font-medium text-foreground text-right truncate">
                  {confirmAction.order.profiles?.full_name || '—'}
                </span>
              </div>
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel
              type="button"
              disabled={isConfirmProcessing}
              onClick={() => setConfirmAction(null)}
              className="cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              type="button"
              disabled={isConfirmProcessing}
              onClick={handleConfirmMutation}
              className={
                confirmAction?.type === 'approve'
                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer gap-1.5'
                  : 'bg-primary hover:bg-primary/90 text-primary-foreground cursor-pointer gap-1.5'
              }
            >
              {isConfirmProcessing && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>
                {confirmAction?.type === 'approve'
                  ? t('withdrawals.approveOrder', 'Approve')
                  : t('withdrawals.confirmReceipt', 'Confirm Receipt')}
              </span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default WithdrawalOrdersList;

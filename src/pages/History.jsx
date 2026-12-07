import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { FileText, Building2, User, Calendar, MapPin, Target } from 'lucide-react';
// Dynamic import used in handleDownloadPDF to reduce initial bundle
import toast from 'react-hot-toast';
import { useAuth } from '@/contexts/AuthContext';
import { applyWithdrawalOrdersScope, canAccessWithdrawalRecord, isOrderHistoryAdmin, filterWithdrawalOrders } from '@/lib/orderHistoryAuth';
import { format } from 'date-fns';
import { useTranslation } from '@/i18n';

// Import Modular Components
import HistoryHeader from '@/components/history/HistoryHeader';
import HistoryKpiGrid from '@/components/history/HistoryKpiGrid';
import HistoryFilterBar from '@/components/history/HistoryFilterBar';
import HistoryDataTable, { StatusBadge } from '@/components/history/HistoryDataTable';
import HistoryPagination from '@/components/history/HistoryPagination';
import HistoryEmptyState, { HistoryLoadingSkeleton, HistoryErrorState } from '@/components/history/HistoryEmptyState';

const History = () => {
  const { t } = useTranslation();
  const { isAdmin, isSuperAdmin, can, canAny, profile, user, permissions } = useAuth();
  
  // Data State
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  
  // Selected Order for Dialog
  const [selectedOrder, setSelectedOrder] = useState(null);

  // Filter State
  const [filters, setFilters] = useState({
    search: '',
    project_id: '',
    status: '',
    requester_id: '',
    start_date: '',
    end_date: ''
  });

  // Sorting State
  const [sortField, setSortField] = useState('last_updated');
  const [sortDirection, setSortDirection] = useState('desc');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Per-line source warehouse is fetched only when the DB supports it (migration 80);
  // probing first keeps this query safe to run before the migration is applied.
  const lineSourceCapabilityRef = useRef(null);
  const detectLineSourceCapability = useCallback(async () => {
    if (lineSourceCapabilityRef.current !== null) return lineSourceCapabilityRef.current;
    const { error } = await supabase
      .from('withdrawal_items')
      .select('project_id')
      .limit(1);
    lineSourceCapabilityRef.current = !error;
    return lineSourceCapabilityRef.current;
  }, []);

  const fetchHistory = useCallback(async () => {
    if (!profile) return;
    try {
      setLoading(true);
      setFetchError(null);

      const supportsLineSource = await detectLineSourceCapability();
      const lineSourceFields = supportsLineSource
        ? `project_id,
            projects (
              id,
              name,
              location
            ),`
        : '';

      let query = supabase
        .from('withdrawal_orders')
        .select(`
          id,
          project_id,
          status,
          purpose,
          notes,
          delivery_address,
          work_order_no,
          requested_by,
          approved_by,
          reject_reason,
          rejected_by,
          rejected_at,
          requested_at,
          approved_at,
          completed_at,
          completed_by,
          has_shortage,
          is_shortage_override,
          override_reason,
          projects (
            id,
            name,
            project_code,
            location
          ),
          profiles:requested_by (
            id,
            full_name,
            signature_url
          ),
          approver:approved_by (
            id,
            full_name,
            signature_url
          ),
          withdrawal_items (
            id,
            quantity,
            deducted_quantity,
            shortage_quantity,
            delivery_to,
            serial_number,
            part_number,
            ${lineSourceFields}
            items (
              id,
              name,
              unit,
              sku
            )
          )
        `)
        .in('status', ['completed', 'rejected', 'approved'])
        .order('requested_at', { ascending: false })
        .limit(500);

      query = applyWithdrawalOrdersScope(query, {
        user,
        profile,
        isAdmin,
        isSuperAdmin,
        can,
        canAny,
        permissions
      });

      const { data, error: err } = await query;
      if (err && err.code !== '42P01') throw err;
      const scopedHistory = filterWithdrawalOrders(data || [], {
        user,
        profile,
        isAdmin,
        isSuperAdmin,
        can,
        canAny,
        permissions
      });
      setHistory(scopedHistory);
    } catch (err) {
      console.error('Fetch History Error:', err);
      setFetchError(err.message || t('history.errorTitle', 'Failed to load withdrawal history'));
    } finally {
      setLoading(false);
    }
  }, [profile, user, isAdmin, isSuperAdmin, can, canAny, permissions, detectLineSourceCapability, t]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  // Distinct Projects & Requesters for Filter Dropdowns
  const { projectsList, requestersList } = useMemo(() => {
    const pMap = new Map();
    const rMap = new Map();

    history.forEach(item => {
      if (item.projects && item.projects.id) {
        pMap.set(item.projects.id, item.projects);
      }
      if (item.profiles && item.profiles.id) {
        rMap.set(item.profiles.id, item.profiles);
      }
    });

    return {
      projectsList: Array.from(pMap.values()).sort((a, b) => (a.name || '').localeCompare(b.name || '')),
      requestersList: Array.from(rMap.values()).sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''))
    };
  }, [history]);

  // Filter Handlers
  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters(prev => ({ ...prev, [name]: value }));
    setCurrentPage(1);
  };

  const handleResetFilters = () => {
    setFilters({
      search: '',
      project_id: '',
      status: '',
      requester_id: '',
      start_date: '',
      end_date: ''
    });
    setCurrentPage(1);
  };

  // Sort Handler
  const handleSort = (field) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  // Filtered Data Computation
  const filteredData = useMemo(() => {
    return history.filter(item => {
      // 1. Search Query
      if (filters.search) {
        const query = filters.search.toLowerCase();
        const matchId = item.id?.toLowerCase().includes(query);
        const matchProject = item.projects?.name?.toLowerCase().includes(query) || item.projects?.project_code?.toLowerCase().includes(query);
        const matchRequester = item.profiles?.full_name?.toLowerCase().includes(query);
        const matchItems = item.withdrawal_items?.some(i => i.items?.name?.toLowerCase().includes(query) || i.items?.sku?.toLowerCase().includes(query));
        if (!matchId && !matchProject && !matchRequester && !matchItems) return false;
      }

      // 2. Project
      if (filters.project_id && item.projects?.id !== filters.project_id) {
        return false;
      }

      // 3. Status
      if (filters.status) {
        if (filters.status === 'shortage') {
          const hasShortage = item.has_shortage || item.is_shortage_override || item.withdrawal_items?.some(i => (i.shortage_quantity || 0) > 0);
          if (!hasShortage) return false;
        } else if (item.status !== filters.status) {
          return false;
        }
      }

      // 4. Requester
      if (filters.requester_id && item.profiles?.id !== filters.requester_id) {
        return false;
      }

      // 5. Date Range
      const itemDate = item.completed_at || item.approved_at || item.requested_at;
      if (itemDate) {
        const itemDateStr = format(new Date(itemDate), 'yyyy-MM-dd');
        if (filters.start_date && itemDateStr < filters.start_date) return false;
        if (filters.end_date && itemDateStr > filters.end_date) return false;
      }

      return true;
    });
  }, [history, filters]);

  // Sorted Data Computation
  const sortedData = useMemo(() => {
    return [...filteredData].sort((a, b) => {
      let valA, valB;

      if (sortField === 'last_updated' || sortField === 'requested_at') {
        valA = new Date(a.completed_at || a.approved_at || a.requested_at || 0).getTime();
        valB = new Date(b.completed_at || b.approved_at || b.requested_at || 0).getTime();
      } else if (sortField === 'project') {
        valA = a.projects?.name || '';
        valB = b.projects?.name || '';
      } else if (sortField === 'requester') {
        valA = a.profiles?.full_name || '';
        valB = b.profiles?.full_name || '';
      } else if (sortField === 'status') {
        valA = a.status || '';
        valB = b.status || '';
      }

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filteredData, sortField, sortDirection]);

  // Paginated Data Computation
  const totalPages = Math.ceil(sortedData.length / pageSize) || 1;
  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, currentPage, pageSize]);

  // View Details Handler
  const handleViewDetails = (order) => {
    if (!order) return;
    const authContext = { user, profile, isAdmin, isSuperAdmin, can, canAny, permissions };
    if (!canAccessWithdrawalRecord(order, authContext)) {
      toast.error(t('common.unauthorized', 'Unauthorized access'));
      return;
    }
    setSelectedOrder(order);
  };

  // PDF Export Handler
  const handleDownloadPDF = async (order) => {
    if (!order) return;

    const authContext = { user, profile, isAdmin, isSuperAdmin, can, canAny, permissions };
    if (!canAccessWithdrawalRecord(order, authContext)) {
      toast.error(t('common.unauthorized', 'Unauthorized access'));
      return;
    }

    // Strict Policy: PDF is generated only for approved or completed requests
    if (order.status !== 'approved' && order.status !== 'completed') {
      toast.error(t('withdrawals.toasts.pdfNotAllowed', 'PDF is available only for approved or completed requests'));
      return;
    }

    const toastId = toast.loading(t('reports.export.generatingPdf', 'Generating PDF...'));
    try {
      const [{ pdf }, { MaterialWithdrawalPDF }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('@/lib/pdf-templates')
      ]);
      const itemsList = order.withdrawal_items || [];
      const docBlob = await pdf(
        <MaterialWithdrawalPDF order={order} items={itemsList} profile={profile} projects={projectsList} />
      ).toBlob();

      const url = URL.createObjectURL(docBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `MaterialWithdrawal_${order.id?.slice(0, 8) || 'history'}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      toast.success(t('reports.export.pdfSuccess', 'PDF downloaded successfully'), { id: toastId });
    } catch (err) {
      console.error('PDF Download Error:', err);
      toast.error(t('reports.export.pdfFailed', 'Failed to download PDF'), { id: toastId });
    }
  };

  const canPrintSelected = selectedOrder?.status === 'approved' || selectedOrder?.status === 'completed';

  return (
    <div className="space-y-5 pb-10">
      {/* 1. Header Section */}
      <HistoryHeader
        totalCount={filteredData.length}
        loading={loading}
        onRefresh={fetchHistory}
      />

      {/* 2. KPI Summary Grid (synced with active filters) */}
      <HistoryKpiGrid historyData={filteredData} />

      {/* 3. Filter Bar */}
      <HistoryFilterBar
        filters={filters}
        onFilterChange={handleFilterChange}
        onResetFilters={handleResetFilters}
        projectsList={projectsList}
        requestersList={requestersList}
        canFilterRequester={isOrderHistoryAdmin({ user, profile, isAdmin, isSuperAdmin, can, canAny, permissions })}
      />

      {/* Non-blocking error banner when refresh fails with cached rows */}
      {fetchError && !loading && history.length > 0 && (
        <HistoryErrorState error={fetchError} onRetry={fetchHistory} />
      )}

      {/* 4. Main Data Table / States */}
      {loading ? (
        <HistoryLoadingSkeleton />
      ) : fetchError && history.length === 0 ? (
        <HistoryErrorState error={fetchError} onRetry={fetchHistory} />
      ) : sortedData.length === 0 ? (
        <HistoryEmptyState onResetFilters={handleResetFilters} />
      ) : (
        <>
          <HistoryDataTable
            data={paginatedData}
            sortField={sortField}
            sortDirection={sortDirection}
            onSort={handleSort}
            onViewDetails={handleViewDetails}
            onDownloadPDF={handleDownloadPDF}
          />

          {/* 5. Pagination */}
          <HistoryPagination
            currentPage={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            totalItems={sortedData.length}
            onPageChange={setCurrentPage}
            onPageSizeChange={(newSize) => {
              setPageSize(newSize);
              setCurrentPage(1);
            }}
          />
        </>
      )}

      {/* 6. Order Details Dialog */}
      <Dialog open={!!selectedOrder} onOpenChange={(open) => !open && setSelectedOrder(null)}>
        <DialogContent className="max-w-2xl rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between gap-2 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <span className="font-bold text-base sm:text-lg">
                  {t('history.orderDetails', { id: selectedOrder?.id?.slice(0, 8), defaultValue: `Withdrawal Request Details #${selectedOrder?.id?.slice(0, 8)}` })}
                </span>
              </div>
              {selectedOrder && (
                <StatusBadge
                  status={selectedOrder.status}
                  has_shortage={selectedOrder.has_shortage}
                  is_shortage_override={selectedOrder.is_shortage_override}
                />
              )}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {t('history.detailsModalTitle', 'Withdrawal Request Details')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Meta Information Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-muted/40 p-4 rounded-xl border border-border/50">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-500 shrink-0" />
                <div>
                  <span className="text-muted-foreground block">{t('history.project', 'Project')}:</span>
                  <span className="font-bold text-primary">
                    {selectedOrder?.projects?.project_code ? `[${selectedOrder.projects.project_code}] ` : ''}
                    {selectedOrder?.projects?.name || '—'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-indigo-500 shrink-0" />
                <div>
                  <span className="text-muted-foreground block">{t('history.requester', 'Requester')}:</span>
                  <span className="font-semibold text-foreground">{selectedOrder?.profiles?.full_name || '—'}</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-indigo-500 shrink-0" />
                <div>
                  <span className="text-muted-foreground block">{t('history.deliveryLocation', 'Delivery Location')}:</span>
                  <span className="font-medium text-foreground">{selectedOrder?.delivery_address || '—'}</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-indigo-500 shrink-0" />
                <div>
                  <span className="text-muted-foreground block">{t('history.lastUpdated', 'Last Updated')}:</span>
                  <span className="font-medium text-foreground">
                    {selectedOrder && format(new Date(selectedOrder.completed_at || selectedOrder.approved_at || selectedOrder.requested_at), 'dd/MM/yy HH:mm')}
                  </span>
                </div>
              </div>

              {selectedOrder?.purpose && (
                <div className="col-span-1 sm:col-span-2 pt-2 border-t border-border/40 flex items-start gap-2">
                  <Target className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="text-muted-foreground block">{t('history.purpose', 'Purpose')}:</span>
                    <span className="font-medium text-foreground">{selectedOrder.purpose}</span>
                  </div>
                </div>
              )}

              {(selectedOrder?.is_shortage_override || selectedOrder?.override_reason) && (
                <div className="col-span-1 sm:col-span-2 bg-amber-500/10 border border-amber-500/30 p-3 rounded-lg text-foreground">
                  <p className="font-bold flex items-center gap-1.5 text-xs text-amber-500">
                    {t('withdrawals.overrideReason', 'Shortage Override Note')}:
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{selectedOrder.override_reason || t('withdrawals.overrideReasonDefault', 'Approved with shortage per administrator decision')}</p>
                </div>
              )}

              {selectedOrder?.reject_reason && (
                <div className="col-span-1 sm:col-span-2 bg-destructive/10 border border-destructive/30 p-3 rounded-lg text-foreground">
                  <p className="font-bold text-xs text-destructive">{t('withdrawals.rejectReason', 'Reject Reason')}:</p>
                  <p className="mt-1 text-xs text-muted-foreground">{selectedOrder.reject_reason}</p>
                </div>
              )}
            </div>

            {/* Items Table */}
            <div>
              <h4 className="font-bold text-xs sm:text-sm mb-2 text-foreground flex items-center justify-between">
                <span>
                  {t('history.itemsInOrder', {
                    count: selectedOrder?.withdrawal_items?.length || 0,
                    itemWord: (selectedOrder?.withdrawal_items?.length || 0) === 1 ? t('history.itemWord_one', 'item') : t('history.itemWord_other', 'items'),
                    defaultValue: `Items in Order (${selectedOrder?.withdrawal_items?.length || 0} items)`
                  })}
                </span>
              </h4>

              <div className="border border-border/60 rounded-xl overflow-hidden max-h-[40vh] overflow-y-auto">
                <Table>
                  <TableHeader className="bg-muted/50 sticky top-0 backdrop-blur z-10">
                    <TableRow className="text-xs">
                      <TableHead className="font-bold">{t('items.itemName', 'Item Name')}</TableHead>
                      <TableHead className="text-center font-bold">{t('withdrawals.requested', 'Requested')}</TableHead>
                      <TableHead className="text-center text-emerald-500 font-bold">{t('history.stockDeducted', 'Stock Deducted')}</TableHead>
                      <TableHead className="text-center text-amber-500 font-bold">{t('history.shortage', 'Shortage')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs">
                    {selectedOrder?.withdrawal_items?.map((item, idx) => {
                      const isApprovedOrCompleted = selectedOrder.status === 'approved' || selectedOrder.status === 'completed';
                      const isPending = selectedOrder.status === 'pending';
                      const deducted = item.deducted_quantity !== undefined && item.deducted_quantity !== null
                        ? item.deducted_quantity
                        : (isApprovedOrCompleted ? item.quantity : 0);
                      const shortage = item.shortage_quantity !== undefined && item.shortage_quantity !== null ? item.shortage_quantity : 0;

                      return (
                        <TableRow key={idx} className="hover:bg-muted/20">
                          <TableCell className="font-medium text-foreground">
                            {item.items?.name || '—'}
                            {item.items?.sku && (
                              <span className="block text-xs text-muted-foreground font-mono">
                                SKU: {item.items.sku}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-center font-semibold">
                            {item.quantity} {item.items?.unit || ''}
                          </TableCell>
                          <TableCell className="text-center">
                            {isPending ? (
                              <span className="text-muted-foreground italic font-normal">{t('history.pendingLabel', '- (Pending)')}</span>
                            ) : isApprovedOrCompleted ? (
                              <span className="font-bold text-emerald-500">{deducted} {item.items?.unit || ''}</span>
                            ) : (
                              <span className="text-muted-foreground italic font-normal">-</span>
                            )}
                          </TableCell>
                          <TableCell className="text-center font-bold text-amber-500 bg-amber-500/10">
                            {shortage > 0 ? `${shortage} ${item.items?.unit || ''}` : '-'}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>

          {/* Dialog Footer Actions */}
          <div className="flex justify-between items-center mt-4 pt-3 border-t border-border/50">
            {canPrintSelected && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleDownloadPDF(selectedOrder)}
                className="text-sky-600 dark:text-sky-400 border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 font-semibold cursor-pointer gap-1.5"
              >
                <FileText className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <span>{t('history.printPdf', 'Print / Download PDF')}</span>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSelectedOrder(null)}
              className="rounded-xl cursor-pointer ml-auto"
            >
              {t('common.close', 'Close')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default History;

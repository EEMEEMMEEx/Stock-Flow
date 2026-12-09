import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  PackageX,
  Search,
  Filter,
  RefreshCw,
  Download,
  Wrench,
  AlertTriangle,
  PackageCheck
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/i18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import RepairResolutionModal from '@/components/checkouts/RepairResolutionModal';
import EditSerialModal from '@/components/checkouts/EditSerialModal';
import CaimClaimSubmitModal from '@/components/checkouts/CaimClaimSubmitModal';
import CaimInboundConfirmModal from '@/components/checkouts/CaimInboundConfirmModal';
import ScrapOutboundClaimTab from '@/components/scrap/ScrapOutboundClaimTab';
import ScrapInboundCaimTab from '@/components/scrap/ScrapInboundCaimTab';
import ScrapPendingTab from '@/components/scrap/ScrapPendingTab';
import ScrapDisposedTab from '@/components/scrap/ScrapDisposedTab';
import ScrapInternalRepairAlertDialog from '@/components/scrap/ScrapInternalRepairAlertDialog';
import {
  formatScrapDate,
  fetchScrapProjects,
  fetchOutboundClaimsQuery,
  fetchInboundCaimQuery,
  fetchPendingDamagedQuery,
  fetchDisposedScrapQuery,
  filterOutboundItems,
  filterInboundItems,
  filterPendingItems,
  filterDisposedItems,
  exportScrapTabToExcel
} from '@/components/scrap/scrapHelpers';

const SCRAP_TABS = ['outbound_claim', 'inbound_caim', 'pending', 'disposed'];

const Scrap = () => {
  const { t, i18n } = useTranslation();
  const { can, isSuperAdmin, isAdmin } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get('tab');
  const activeTab = SCRAP_TABS.includes(tabParam) ? tabParam : 'outbound_claim';

  const setActiveTab = useCallback((nextTab) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tab', nextTab);
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const canResolveRepair = can('checkouts.resolve_repair') || isAdmin || isSuperAdmin;
  const canSendClaim = can('checkouts.return') || can('checkouts.resolve_repair') || isAdmin || isSuperAdmin;
  const canConfirmInbound = can('stock_in.create') || can('checkouts.resolve_repair') || isAdmin || isSuperAdmin;
  const canEditSerial = can('checkouts.edit_serial') || can('checkouts.resolve_repair') || isAdmin || isSuperAdmin;

  // Data states
  const [outboundClaimItems, setOutboundClaimItems] = useState([]);
  const [inboundCaimItems, setInboundCaimItems] = useState([]);
  const [pendingItems, setPendingItems] = useState([]);
  const [disposedItems, setDisposedItems] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState(null);

  // Filters & Pagination
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('all');
  const [selectedMethod, setSelectedMethod] = useState('all');
  const [pageSize, setPageSize] = useState(20);
  const [pageByTab, setPageByTab] = useState({
    outbound_claim: 1,
    inbound_caim: 1,
    pending: 1,
    disposed: 1,
  });

  useEffect(() => {
    setPageByTab({
      outbound_claim: 1,
      inbound_caim: 1,
      pending: 1,
      disposed: 1,
    });
  }, [searchTerm, selectedProjectId, selectedMethod, pageSize]);

  const targetId = searchParams.get('id');

  useEffect(() => {
    if (targetId) {
      setSearchTerm(targetId);
    }
  }, [targetId]);

  // Modal states
  const [isRepairModalOpen, setIsRepairModalOpen] = useState(false);
  const [selectedReturnLog, setSelectedReturnLog] = useState(null);
  const [selectedOrder, setSelectedOrder] = useState(null);

  const [isEditSerialModalOpen, setIsEditSerialModalOpen] = useState(false);
  const [selectedSerialLog, setSelectedSerialLog] = useState(null);

  const [isClaimSubmitModalOpen, setIsClaimSubmitModalOpen] = useState(false);
  const [selectedClaimSubmitLog, setSelectedClaimSubmitLog] = useState(null);

  const [isInboundConfirmModalOpen, setIsInboundConfirmModalOpen] = useState(false);
  const [selectedInboundLog, setSelectedInboundLog] = useState(null);
  const [sendingRepairId, setSendingRepairId] = useState(null);
  const [repairConfirmLog, setRepairConfirmLog] = useState(null);
  const sendingRepairLockRef = useRef(false);

  const fetchTabDatasets = useCallback(async () => {
    const [outboundRes, inboundRes, pendingRes, disposedRes] = await Promise.all([
      fetchOutboundClaimsQuery(),
      fetchInboundCaimQuery(),
      fetchPendingDamagedQuery(),
      fetchDisposedScrapQuery()
    ]);
    if (outboundRes.ok) setOutboundClaimItems(outboundRes.data);
    if (inboundRes.ok) setInboundCaimItems(inboundRes.data);
    if (pendingRes.ok) setPendingItems(pendingRes.data);
    if (disposedRes.ok) setDisposedItems(disposedRes.data);
    return [outboundRes, inboundRes, pendingRes, disposedRes];
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    const [projectsRes, results] = await Promise.all([
      fetchScrapProjects(),
      fetchTabDatasets()
    ]);
    if (projectsRes.ok) setProjects(projectsRes.data);
    const firstFailure = results.find((r) => r && !r.ok);
    if (firstFailure) {
      setFetchError(firstFailure.error?.message || t('common.error', 'Failed to load data'));
    }
    setLoading(false);
  }, [fetchTabDatasets, t]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setFetchError(null);
    const results = await fetchTabDatasets();
    setRefreshing(false);
    const firstFailure = results.find((r) => r && !r.ok);
    if (firstFailure) {
      const msg = firstFailure.error?.message || t('common.error', 'Failed to load data');
      setFetchError(msg);
      toast.error(msg);
      return;
    }
    toast.success(t('common.dataRefreshed', 'Data refreshed'));
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleOpenRepairModal = (log) => {
    setSelectedReturnLog(log);
    setSelectedOrder(log.checkout_orders || { id: log.checkout_order_id });
    setIsRepairModalOpen(true);
  };

  const handleOpenEditSerialModal = (log) => {
    setSelectedSerialLog(log);
    setSelectedOrder(log.checkout_orders || { id: log.checkout_order_id });
    setIsEditSerialModalOpen(true);
  };

  const handleOpenClaimSubmitModal = (log) => {
    setSelectedClaimSubmitLog(log);
    setIsClaimSubmitModalOpen(true);
  };

  const handleOpenInboundConfirmModal = (log) => {
    setSelectedInboundLog(log);
    setIsInboundConfirmModalOpen(true);
  };

  const handleSendToInternalRepair = async (log) => {
    if (!log?.id || sendingRepairLockRef.current || sendingRepairId) return false;
    sendingRepairLockRef.current = true;
    setSendingRepairId(log.id);
    try {
      const { error } = await supabase.rpc('mark_return_for_internal_repair', {
        p_return_log_id: log.id
      });
      if (error) throw error;
      toast.success(t('scrap.sentToInternalRepairSuccess', 'ย้ายอุปกรณ์เข้าคิวซ่อมภายในเรียบร้อยแล้ว'));
      loadData();
      return true;
    } catch (err) {
      console.error('mark_return_for_internal_repair failed:', err);
      toast.error(err.message || t('scrap.sentToInternalRepairFailed', 'เกิดข้อผิดพลาดในการย้ายเข้าคิวซ่อมภายใน'));
      return false;
    } finally {
      sendingRepairLockRef.current = false;
      setSendingRepairId(null);
    }
  };

  // Filtered lists
  const filteredOutbound = useMemo(
    () => filterOutboundItems(outboundClaimItems, searchTerm, selectedProjectId),
    [outboundClaimItems, searchTerm, selectedProjectId]
  );

  const filteredInbound = useMemo(
    () => filterInboundItems(inboundCaimItems, searchTerm, selectedProjectId),
    [inboundCaimItems, searchTerm, selectedProjectId]
  );

  const filteredPending = useMemo(
    () => filterPendingItems(pendingItems, searchTerm, selectedProjectId),
    [pendingItems, searchTerm, selectedProjectId]
  );

  const filteredDisposed = useMemo(
    () => filterDisposedItems(disposedItems, searchTerm, selectedProjectId, selectedMethod),
    [disposedItems, searchTerm, selectedProjectId, selectedMethod]
  );

  const setTabPage = useCallback((tab, nextPage) => {
    setPageByTab((prev) => ({ ...prev, [tab]: nextPage }));
  }, []);

  const paginateList = useCallback((list, tab) => {
    const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
    const currentPage = Math.min(Math.max(1, pageByTab[tab] || 1), totalPages);
    const startIndex = (currentPage - 1) * pageSize;
    return {
      rows: list.slice(startIndex, startIndex + pageSize),
      currentPage,
      totalPages,
      totalItems: list.length,
    };
  }, [pageByTab, pageSize]);

  const outboundPage = useMemo(() => paginateList(filteredOutbound, 'outbound_claim'), [paginateList, filteredOutbound]);
  const inboundPage = useMemo(() => paginateList(filteredInbound, 'inbound_caim'), [paginateList, filteredInbound]);
  const pendingPage = useMemo(() => paginateList(filteredPending, 'pending'), [paginateList, filteredPending]);
  const disposedPage = useMemo(() => paginateList(filteredDisposed, 'disposed'), [paginateList, filteredDisposed]);

  const formatDate = useCallback(
    (dateString) => formatScrapDate(dateString, i18n.language),
    [i18n.language]
  );

  const handleExportExcel = () =>
    exportScrapTabToExcel({
      activeTab,
      filteredOutbound,
      filteredInbound,
      filteredPending,
      filteredDisposed,
      formatDate,
      t
    });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
              <PackageX className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                {t('scrap.title')}
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {t('scrap.subtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={refreshing || loading}
            className="h-11 sm:h-9 gap-1.5 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t('scrap.refresh')}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportExcel}
            disabled={loading}
            className="h-11 sm:h-9 gap-1.5 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('scrap.exportExcel')}</span>
          </Button>
        </div>
      </div>

      {/* Canonical Radix Tabs + Search/Filter + Tab Panels */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="w-full sm:w-fit flex-wrap h-auto">
          <TabsTrigger value="outbound_claim" className="text-xs font-semibold gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
            <span>{t('scrap.outboundClaimTab', 'รอส่งเคลม CAIM')}</span>
            {outboundClaimItems.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-400 text-xs font-mono font-bold">
                {outboundClaimItems.length}
              </span>
            )}
          </TabsTrigger>

          <TabsTrigger value="inbound_caim" className="text-xs font-semibold gap-2">
            <PackageCheck className="w-3.5 h-3.5 text-teal-500 shrink-0" aria-hidden="true" />
            <span>{t('scrap.inboundCaimTab', 'ผลเคลมรอรับเข้า/ตัดจำหน่าย')}</span>
            {inboundCaimItems.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-teal-500/15 text-teal-700 dark:text-teal-400 text-xs font-mono font-bold">
                {inboundCaimItems.length}
              </span>
            )}
          </TabsTrigger>

          <TabsTrigger value="pending" className="text-xs font-semibold gap-2">
            <Wrench className="w-3.5 h-3.5 text-blue-500 shrink-0" aria-hidden="true" />
            <span>{t('scrap.pendingTab', 'ซ่อมภายในคลัง')}</span>
            {pendingItems.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-blue-500/15 text-blue-700 dark:text-blue-400 text-xs font-mono font-bold">
                {pendingItems.length}
              </span>
            )}
          </TabsTrigger>

          <TabsTrigger value="disposed" className="text-xs font-semibold gap-2">
            <PackageX className="w-3.5 h-3.5 text-rose-500 shrink-0" aria-hidden="true" />
            <span>{t('scrap.disposedTab', 'ทะเบียนของเสีย')}</span>
            {disposedItems.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-rose-500/15 text-rose-700 dark:text-rose-400 text-xs font-mono font-bold">
                {disposedItems.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* Search & Filter Bar */}
        <div className="flex flex-col md:flex-row gap-3 bg-card border border-border/60 rounded-xl p-3 shadow-2xs">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('scrap.searchPlaceholder')}
              aria-label={t('scrap.searchPlaceholder')}
              className="pl-9 h-11 sm:h-9 text-base sm:text-xs bg-background"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-[180px] flex-1 sm:flex-none">
              <Filter className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                aria-label={t('scrap.filterProject')}
                className="w-full h-11 sm:h-9 px-2 text-base sm:text-xs rounded-md border border-input bg-background focus:outline-none focus:ring-1 focus:ring-ring"
              >
                <option value="all">{t('scrap.filterProject')}</option>
                {projects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.name} ({proj.project_code || proj.name})
                  </option>
                ))}
              </select>
            </div>

            {activeTab === 'disposed' && (
              <div className="min-w-[160px] flex-1 sm:flex-none">
                <select
                  value={selectedMethod}
                  onChange={(e) => setSelectedMethod(e.target.value)}
                  aria-label={t('scrap.filterMethod')}
                  className="w-full h-11 sm:h-9 px-2 text-base sm:text-xs rounded-md border border-input bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  <option value="all">{t('scrap.filterMethod')}</option>
                  <option value="parts_harvest">{t('scrap.disposalHarvest')}</option>
                  <option value="electronic_waste">{t('scrap.disposalElectronic')}</option>
                  <option value="recycle">{t('scrap.disposalRecycle')}</option>
                  <option value="dispose">{t('scrap.disposalDispose')}</option>
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Content Area */}
        {loading ? (
          <DataStateBanner
            state="loading"
            title={t('scrap.loading', 'Loading...')}
            skeletonRows={6}
          />
        ) : fetchError ? (
          <DataStateBanner
            state="error"
            title={t('common.error', 'Error')}
            description={fetchError}
            onRetry={loadData}
          />
        ) : (
          <>
            <ScrapOutboundClaimTab
              page={outboundPage}
              pageSize={pageSize}
              onPageChange={(page) => setTabPage('outbound_claim', page)}
              onPageSizeChange={setPageSize}
              formatDate={formatDate}
              canEditSerial={canEditSerial}
              canResolveRepair={canResolveRepair}
              canSendClaim={canSendClaim}
              sendingRepairId={sendingRepairId}
              onOpenEditSerialModal={handleOpenEditSerialModal}
              onRequestInternalRepair={setRepairConfirmLog}
              onOpenClaimSubmitModal={handleOpenClaimSubmitModal}
              t={t}
            />

            <ScrapInboundCaimTab
              page={inboundPage}
              pageSize={pageSize}
              onPageChange={(page) => setTabPage('inbound_caim', page)}
              onPageSizeChange={setPageSize}
              formatDate={formatDate}
              canConfirmInbound={canConfirmInbound}
              onOpenInboundConfirmModal={handleOpenInboundConfirmModal}
              t={t}
            />

            <ScrapPendingTab
              page={pendingPage}
              pageSize={pageSize}
              onPageChange={(page) => setTabPage('pending', page)}
              onPageSizeChange={setPageSize}
              formatDate={formatDate}
              canEditSerial={canEditSerial}
              canSendClaim={canSendClaim}
              canResolveRepair={canResolveRepair}
              onOpenEditSerialModal={handleOpenEditSerialModal}
              onOpenClaimSubmitModal={handleOpenClaimSubmitModal}
              onOpenRepairModal={handleOpenRepairModal}
              t={t}
            />

            <ScrapDisposedTab
              page={disposedPage}
              pageSize={pageSize}
              onPageChange={(page) => setTabPage('disposed', page)}
              onPageSizeChange={setPageSize}
              formatDate={formatDate}
              t={t}
            />
          </>
        )}
      </Tabs>

      {/* Modal 1: Repair Resolution (In-house) */}
      {isRepairModalOpen && selectedReturnLog && (
        <RepairResolutionModal
          isOpen={isRepairModalOpen}
          onClose={() => {
            setIsRepairModalOpen(false);
            setSelectedReturnLog(null);
            setSelectedOrder(null);
          }}
          returnLog={selectedReturnLog}
          order={selectedOrder}
          onResolved={() => {
            loadData();
          }}
        />
      )}

      {/* Modal 2: Edit Serial Number */}
      {isEditSerialModalOpen && selectedSerialLog && (
        <EditSerialModal
          isOpen={isEditSerialModalOpen}
          onClose={() => {
            setIsEditSerialModalOpen(false);
            setSelectedSerialLog(null);
            setSelectedOrder(null);
          }}
          log={selectedSerialLog}
          order={selectedOrder}
          onSuccess={() => {
            loadData();
          }}
        />
      )}

      {/* Modal 3: Submit Claim to CAIM */}
      {isClaimSubmitModalOpen && selectedClaimSubmitLog && (
        <CaimClaimSubmitModal
          isOpen={isClaimSubmitModalOpen}
          onClose={() => {
            setIsClaimSubmitModalOpen(false);
            setSelectedClaimSubmitLog(null);
          }}
          log={selectedClaimSubmitLog}
          onSuccess={() => {
            loadData();
          }}
        />
      )}

      {/* Modal 4: Confirm Inbound CAIM Resolution */}
      {isInboundConfirmModalOpen && selectedInboundLog && (
        <CaimInboundConfirmModal
          isOpen={isInboundConfirmModalOpen}
          onClose={() => {
            setIsInboundConfirmModalOpen(false);
            setSelectedInboundLog(null);
          }}
          log={selectedInboundLog}
          onSuccess={() => {
            loadData();
          }}
        />
      )}

      {/* Modal 5: Confirm Transfer to Internal Repair Queue */}
      <ScrapInternalRepairAlertDialog
        repairConfirmLog={repairConfirmLog}
        sendingRepairId={sendingRepairId}
        onClose={() => setRepairConfirmLog(null)}
        onConfirm={handleSendToInternalRepair}
        t={t}
      />
    </div>
  );
};

export default Scrap;

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  PackageX,
  Search,
  Filter,
  RefreshCw,
  Download,
  Recycle,
  Trash2,
  Cpu,
  Wrench,
  CheckCircle2,
  Boxes,
  Loader2,
  AlertTriangle,
  AlertCircle,
  PackageCheck,
  Send,
  ExternalLink,
  Hash
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/i18n';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import DataPagination from '@/components/data-display/DataPagination';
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
import RepairResolutionModal from '@/components/checkouts/RepairResolutionModal';
import EditSerialModal from '@/components/checkouts/EditSerialModal';
import CaimClaimSubmitModal from '@/components/checkouts/CaimClaimSubmitModal';
import CaimInboundConfirmModal from '@/components/checkouts/CaimInboundConfirmModal';
import { resolveDefectiveSerial, formatDefectiveSerial } from '@/lib/scrapSerial';
import { getSafeExternalUrl } from '@/lib/urlSafety';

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

  // Fetch projects for filter dropdown
  const fetchProjects = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('projects')
        .select('id, name, project_code')
        .order('name');
      if (!error && data) {
        setProjects(data);
      }
    } catch (err) {
      console.warn('Fetch projects failed:', err);
    }
  }, []);

  // 1. Fetch Outbound Claims: returned items in consumed/damaged/needs_repair condition needing CAIM ticket
  const fetchOutboundClaims = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('checkout_return_logs')
        .select(`
          id,
          returned_at,
          returned_quantity,
          item_condition,
          damage_notes,
          repair_resolution_status,
          replaced_serial_number,
          returned_serial_number,
          caim_ticket_id,
          caim_sync_status,
          caim_sync_error,
          checkout_order_id,
          destination_project_id,
          destination_project:projects!destination_project_id (id, name, project_code),
          evidence_photo_url,
          checkout_orders (
            id,
            order_number,
            borrower_name,
            project_id,
            projects (id, name, project_code)
          ),
          checkout_items (
            id,
            serial_number,
            items (id, name, model, unit, sku, vendor)
          )
        `)
        .in('item_condition', ['consumed', 'damaged', 'needs_repair'])
        .eq('is_reverted', false)
        .eq('verification_status', 'confirmed')
        .is('caim_ticket_id', null)
        .neq('caim_sync_status', 'synced')
        .eq('repair_resolution_status', 'unresolved')
        .eq('caim_inbound_status', 'none')
        .order('returned_at', { ascending: false });

      if (error) throw error;
      setOutboundClaimItems(data || []);
      return { ok: true };
    } catch (err) {
      console.error('Fetch outbound claims failed:', err);
      return { ok: false, error: err };
    }
  }, []);

  // 2. Fetch Inbound CAIM Results: closed tickets from CAIM awaiting user confirmation
  const fetchInboundCaim = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('checkout_return_logs')
        .select(`
          id,
          returned_at,
          returned_quantity,
          item_condition,
          damage_notes,
          repair_resolution_status,
          replaced_serial_number,
          returned_serial_number,
          caim_ticket_id,
          caim_ticket_url,
          caim_repair_result,
          caim_closed_at,
          caim_inbound_status,
          caim_inbound_payload,
          checkout_order_id,
          destination_project_id,
          destination_project:projects!destination_project_id (id, name, project_code),
          evidence_photo_url,
          checkout_orders (
            id,
            order_number,
            borrower_name,
            project_id,
            projects (id, name, project_code)
          ),
          checkout_items (
            id,
            serial_number,
            items (id, name, model, unit, sku)
          )
        `)
        .eq('is_reverted', false)
        .eq('caim_inbound_status', 'pending_confirmation')
        .order('caim_closed_at', { ascending: false, nullsFirst: false });

      if (error) throw error;
      setInboundCaimItems(data || []);
      return { ok: true };
    } catch (err) {
      console.error('Fetch inbound caim items failed:', err);
      return { ok: false, error: err };
    }
  }, []);

  // 3. Fetch In-House Pending Repairs
  const fetchPendingDamaged = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('checkout_return_logs')
        .select(`
          id,
          returned_at,
          returned_quantity,
          item_condition,
          damage_notes,
          repair_resolution_status,
          replaced_serial_number,
          returned_serial_number,
          destination_project_id,
          destination_project:projects!destination_project_id (id, name, project_code),
          evidence_photo_url,
          caim_ticket_id,
          checkout_order_id,
          checkout_orders (
            id,
            order_number,
            borrower_name,
            project_id,
            projects (id, name, project_code)
          ),
          checkout_items (
            id,
            serial_number,
            items (id, name, model, unit, sku)
          )
        `)
        .eq('is_reverted', false)
        .eq('verification_status', 'confirmed')
        .eq('repair_resolution_status', 'unresolved')
        .in('caim_inbound_status', ['internal_repair', 'retried_internal'])
        .order('returned_at', { ascending: false });

      if (error) throw error;
      setPendingItems(data || []);
      return { ok: true };
    } catch (err) {
      console.error('Fetch pending damaged returns failed:', err);
      return { ok: false, error: err };
    }
  }, []);

  // 4. Fetch Disposed Scrap Items
  const fetchDisposedScrap = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('scrap_disposal_items')
        .select(`
          id,
          project_id,
          checkout_return_log_id,
          checkout_order_id,
          disposed_at,
          quantity,
          serial_number,
          reason,
          disposal_method,
          notes,
          closed_by,
          caim_ticket_id,
          is_reverted,
          items (id, name, model, unit, sku),
          projects (id, name, project_code),
          checkout_orders (id, order_number, borrower_name)
        `)
        .eq('is_reverted', false)
        .order('disposed_at', { ascending: false });

      if (error) throw error;
      setDisposedItems(data || []);
      return { ok: true };
    } catch (err) {
      console.error('Fetch disposed scrap failed:', err);
      return { ok: false, error: err };
    }
  }, []);

  // Load all data
  const loadData = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    const [, outboundRes, inboundRes, pendingRes, disposedRes] = await Promise.all([
      fetchProjects(),
      fetchOutboundClaims(),
      fetchInboundCaim(),
      fetchPendingDamaged(),
      fetchDisposedScrap()
    ]);
    const firstFailure = [outboundRes, inboundRes, pendingRes, disposedRes].find((r) => r && !r.ok);
    if (firstFailure) {
      setFetchError(firstFailure.error?.message || t('common.error', 'Failed to load data'));
    }
    setLoading(false);
  }, [fetchProjects, fetchOutboundClaims, fetchInboundCaim, fetchPendingDamaged, fetchDisposedScrap, t]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setFetchError(null);
    const [outboundRes, inboundRes, pendingRes, disposedRes] = await Promise.all([
      fetchOutboundClaims(),
      fetchInboundCaim(),
      fetchPendingDamaged(),
      fetchDisposedScrap()
    ]);
    setRefreshing(false);
    const firstFailure = [outboundRes, inboundRes, pendingRes, disposedRes].find((r) => r && !r.ok);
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

  // Handle open repair modal
  const handleOpenRepairModal = (log) => {
    setSelectedReturnLog(log);
    setSelectedOrder(log.checkout_orders || { id: log.checkout_order_id });
    setIsRepairModalOpen(true);
  };

  // Handle open edit serial modal
  const handleOpenEditSerialModal = (log) => {
    setSelectedSerialLog(log);
    setSelectedOrder(log.checkout_orders || { id: log.checkout_order_id });
    setIsEditSerialModalOpen(true);
  };

  // Handle open claim submit modal
  const handleOpenClaimSubmitModal = (log) => {
    setSelectedClaimSubmitLog(log);
    setIsClaimSubmitModalOpen(true);
  };

  // Handle open inbound confirm modal
  const handleOpenInboundConfirmModal = (log) => {
    setSelectedInboundLog(log);
    setIsInboundConfirmModalOpen(true);
  };

  // Handle transfer to internal repair queue (Single Triage)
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
  const filteredOutbound = useMemo(() => {
    return outboundClaimItems.filter((item) => {
      const matchesSearch =
        !searchTerm.trim() ||
        (item.checkout_items?.items?.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        resolveDefectiveSerial(item).toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.checkout_orders?.order_number || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.checkout_orders?.borrower_name || '').toLowerCase().includes(searchTerm.toLowerCase());

      const itemProjectId = item.destination_project_id || item.checkout_orders?.project_id;
      const matchesProject = selectedProjectId === 'all' || itemProjectId === selectedProjectId;

      return matchesSearch && matchesProject;
    });
  }, [outboundClaimItems, searchTerm, selectedProjectId]);

  const filteredInbound = useMemo(() => {
    return inboundCaimItems.filter((item) => {
      const payload = item.caim_inbound_payload || {};
      const serialNo = payload.newSerialNo || payload.replacedNewSerialNo || payload.serialNo || resolveDefectiveSerial(item);

      const matchesSearch =
        !searchTerm.trim() ||
        (item.checkout_items?.items?.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.caim_ticket_id || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        serialNo.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.checkout_orders?.order_number || '').toLowerCase().includes(searchTerm.toLowerCase());

      const itemProjectId = item.destination_project_id || item.checkout_orders?.project_id;
      const matchesProject = selectedProjectId === 'all' || itemProjectId === selectedProjectId;

      return matchesSearch && matchesProject;
    });
  }, [inboundCaimItems, searchTerm, selectedProjectId]);

  const filteredPending = useMemo(() => {
    return pendingItems.filter((item) => {
      const matchesSearch =
        !searchTerm.trim() ||
        (item.checkout_items?.items?.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        resolveDefectiveSerial(item).toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.checkout_orders?.order_number || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.checkout_orders?.borrower_name || '').toLowerCase().includes(searchTerm.toLowerCase());

      const itemProjectId = item.destination_project_id || item.checkout_orders?.project_id;
      const matchesProject = selectedProjectId === 'all' || itemProjectId === selectedProjectId;

      return matchesSearch && matchesProject;
    });
  }, [pendingItems, searchTerm, selectedProjectId]);

  const filteredDisposed = useMemo(() => {
    return disposedItems.filter((item) => {
      const matchesSearch =
        !searchTerm.trim() ||
        (item.items?.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.serial_number || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.checkout_orders?.order_number || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.checkout_orders?.borrower_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.reason || '').toLowerCase().includes(searchTerm.toLowerCase());

      const matchesProject = selectedProjectId === 'all' || item.project_id === selectedProjectId;
      const matchesMethod = selectedMethod === 'all' || item.disposal_method === selectedMethod;

      return matchesSearch && matchesProject && matchesMethod;
    });
  }, [disposedItems, searchTerm, selectedProjectId, selectedMethod]);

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

  // Format date helper
  const formatDate = (dateString) => {
    if (!dateString) return '-';
    try {
      const date = new Date(dateString);
      return date.toLocaleDateString(i18n.language === 'th' ? 'th-TH' : 'en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dateString;
    }
  };

  // Render condition badge
  const renderConditionBadge = (condition) => {
    switch (condition) {
      case 'consumed':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-slate-500/10 text-slate-700 dark:text-slate-300 border border-slate-500/20">
            ใช้งานทดแทน
          </span>
        );
      case 'needs_repair':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20">
            ส่งซ่อม
          </span>
        );
      case 'damaged':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
            ชำรุดเสียหาย
          </span>
        );
    }
  };

  // Disposal badge color and label
  const renderDisposalBadge = (method) => {
    switch (method) {
      case 'parts_harvest':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
            <Recycle className="w-3 h-3" />
            {t('scrap.disposalHarvest')}
          </span>
        );
      case 'electronic_waste':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
            <Cpu className="w-3 h-3" />
            {t('scrap.disposalElectronic')}
          </span>
        );
      case 'recycle':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20">
            <Recycle className="w-3 h-3" />
            {t('scrap.disposalRecycle')}
          </span>
        );
      case 'dispose':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20">
            <Trash2 className="w-3 h-3" />
            {t('scrap.disposalDispose')}
          </span>
        );
    }
  };

  // Export to Excel
  const handleExportExcel = async () => {
    let targetData = [];
    let sheetName = 'Scrap_Export';

    if (activeTab === 'outbound_claim') {
      targetData = filteredOutbound.map((row, idx) => ({
        '#': idx + 1,
        [t('scrap.orderNumber')]: row.checkout_orders?.order_number || '-',
        [t('scrap.borrower')]: row.checkout_orders?.borrower_name || '-',
        [t('scrap.itemName')]: row.checkout_items?.items?.name || '-',
        [t('scrap.serialNumber')]: formatDefectiveSerial(row),
        [t('scrap.condition')]: row.item_condition || '-',
        [t('scrap.quantity')]: `${row.returned_quantity} ${row.checkout_items?.items?.unit || ''}`.trim(),
        [t('scrap.project')]: row.checkout_orders?.projects?.name || '-',
        [t('scrap.damagedDate')]: formatDate(row.returned_at),
        [t('scrap.damageNotes')]: row.damage_notes || '-'
      }));
      sheetName = 'Pending_CAIM_Claims';
    } else if (activeTab === 'inbound_caim') {
      targetData = filteredInbound.map((row, idx) => ({
        '#': idx + 1,
        [t('scrap.caimTicket')]: row.caim_ticket_id || '-',
        [t('scrap.orderNumber')]: row.checkout_orders?.order_number || '-',
        [t('scrap.itemName')]: row.checkout_items?.items?.name || '-',
        [t('scrap.serialNumber')]: row.caim_inbound_payload?.newSerialNo || row.caim_inbound_payload?.replacedNewSerialNo || row.caim_inbound_payload?.serialNo || formatDefectiveSerial(row),
        [t('scrap.caimResult')]: row.caim_repair_result || '-',
        [t('scrap.project')]: row.checkout_orders?.projects?.name || '-',
        [t('scrap.disposedDate')]: formatDate(row.caim_closed_at),
        [t('scrap.damageNotes')]: row.caim_inbound_payload?.notes || '-'
      }));
      sheetName = 'CAIM_Inbound_Confirmations';
    } else if (activeTab === 'pending') {
      targetData = filteredPending.map((row, idx) => ({
        '#': idx + 1,
        [t('scrap.orderNumber')]: row.checkout_orders?.order_number || '-',
        [t('scrap.borrower')]: row.checkout_orders?.borrower_name || '-',
        [t('scrap.itemName')]: row.checkout_items?.items?.name || '-',
        [t('scrap.serialNumber')]: formatDefectiveSerial(row),
        [t('scrap.quantity')]: `${row.returned_quantity} ${row.checkout_items?.items?.unit || ''}`.trim(),
        [t('scrap.project')]: row.checkout_orders?.projects?.name || '-',
        [t('scrap.damagedDate')]: formatDate(row.returned_at),
        [t('scrap.damageNotes')]: row.damage_notes || '-'
      }));
      sheetName = 'Pending_Inhouse_Repairs';
    } else {
      targetData = filteredDisposed.map((row, idx) => ({
        '#': idx + 1,
        [t('scrap.disposedDate')]: formatDate(row.disposed_at),
        [t('scrap.itemName')]: row.items?.name || '-',
        [t('scrap.serialNumber')]: row.serial_number || '-',
        [t('scrap.quantity')]: `${row.quantity} ${row.items?.unit || ''}`.trim(),
        [t('scrap.project')]: row.projects?.name || '-',
        [t('scrap.disposalMethod')]: row.disposal_method || '-',
        [t('scrap.orderNumber')]: row.checkout_orders?.order_number || '-',
        [t('scrap.caimTicket')]: row.caim_ticket_id || '-',
        [t('scrap.damageNotes')]: row.reason || row.notes || '-',
        [t('scrap.disposedBy')]: row.closed_by || '-'
      }));
      sheetName = 'Scrap_Register';
    }

    if (!targetData || targetData.length === 0) {
      toast.error(t('common.noDataToExport', 'No data to export'));
      return;
    }

    const { utils, writeFile } = await import('xlsx');
    const worksheet = utils.json_to_sheet(targetData);
    const workbook = utils.book_new();
    utils.book_append_sheet(workbook, worksheet, sheetName);

    const fileName = `StockFlow_${sheetName}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    writeFile(workbook, fileName);
    toast.success(t('common.exportSuccess', 'Exported successfully'));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
              <PackageX className="w-5 h-5" />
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
            className="h-9 gap-1.5 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{t('scrap.refresh')}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportExcel}
            disabled={loading}
            className="h-9 gap-1.5 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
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
              className="pl-9 h-9 text-xs bg-background"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 min-w-[180px] flex-1 sm:flex-none">
              <Filter className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                aria-label={t('scrap.filterProject')}
                className="w-full h-9 px-2 text-xs rounded-md border border-input bg-background focus:outline-none focus:ring-1 focus:ring-ring"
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
                  className="w-full h-9 px-2 text-xs rounded-md border border-input bg-background focus:outline-none focus:ring-1 focus:ring-ring"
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
            {/* Tab 1: Outbound CAIM Claims */}
            <TabsContent value="outbound_claim" className="mt-0 space-y-3">
              {outboundPage.totalItems === 0 ? (
                <DataStateBanner
                  state="empty"
                  icon={CheckCircle2}
                  title={t('scrap.noOutboundItems')}
                />
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block bg-card border border-border/60 rounded-xl shadow-2xs overflow-hidden">
                    <Table className="text-xs">
                      <TableHeader className="bg-muted/40">
                        <TableRow className="hover:bg-transparent">
                          <TableHead>{t('scrap.orderNumber')}</TableHead>
                          <TableHead>{t('scrap.itemName')}</TableHead>
                          <TableHead>{t('scrap.serialNumber')}</TableHead>
                          <TableHead>{t('scrap.condition')}</TableHead>
                          <TableHead>{t('scrap.quantity')}</TableHead>
                          <TableHead>{t('scrap.project')}</TableHead>
                          <TableHead>{t('scrap.damagedDate')}</TableHead>
                          <TableHead>{t('scrap.damageNotes')}</TableHead>
                          <TableHead className="text-right">{t('common.actions') || 'Action'}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {outboundPage.rows.map((log) => {
                          const itemName = log.checkout_items?.items?.name || '-';
                          const itemUnit = log.checkout_items?.items?.unit || '';
                          const itemSerial = resolveDefectiveSerial(log);
                          const orderNumber = log.checkout_orders?.order_number || '-';
                          const borrowerName = log.checkout_orders?.borrower_name || '';
                          const projectName = log.destination_project?.name || log.checkout_orders?.projects?.name || '-';
                          const hasSerial = Boolean(itemSerial && itemSerial.trim());

                          return (
                            <TableRow key={log.id}>
                              <TableCell className="font-mono font-medium text-foreground">
                                <div>
                                  <span>{orderNumber}</span>
                                  {borrowerName && (
                                    <div className="text-xs text-muted-foreground font-sans">{borrowerName}</div>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="font-medium text-foreground">{itemName}</TableCell>
                              <TableCell className="font-mono text-xs">
                                {hasSerial ? (
                                  <span className="px-1.5 py-0.5 rounded bg-muted text-foreground border border-border/50">
                                    {itemSerial}
                                  </span>
                                ) : (
                                  <span className="text-rose-500 italic text-[11px]">ยังไม่มี S/N</span>
                                )}
                              </TableCell>
                              <TableCell>{renderConditionBadge(log.item_condition)}</TableCell>
                              <TableCell className="font-semibold">{log.returned_quantity} {itemUnit}</TableCell>
                              <TableCell className="text-muted-foreground">{projectName}</TableCell>
                              <TableCell className="text-muted-foreground">{formatDate(log.returned_at)}</TableCell>
                              <TableCell className="max-w-xs truncate text-muted-foreground" title={log.damage_notes || ''}>
                                {log.damage_notes || '-'}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  {!hasSerial && canEditSerial && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => handleOpenEditSerialModal(log)}
                                      className="h-7 px-2 text-[11px] gap-1 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                                    >
                                      <Hash className="w-3 h-3" aria-hidden="true" />
                                      <span>{t('scrap.specifySerial', 'ระบุ S/N')}</span>
                                    </Button>
                                  )}

                                  {canResolveRepair && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={sendingRepairId === log.id}
                                      onClick={() => setRepairConfirmLog(log)}
                                      className="h-7 px-2 text-[11px] gap-1 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer disabled:opacity-50"
                                      title={t('scrap.sendToInternalRepairTitle', 'ส่งเข้าคิวซ่อมภายในคลัง')}
                                    >
                                      {sendingRepairId === log.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                      ) : (
                                        <Wrench className="w-3 h-3" aria-hidden="true" />
                                      )}
                                      <span>{t('scrap.sendToInternalRepairAction', 'ส่งซ่อมภายใน')}</span>
                                    </Button>
                                  )}

                                  {canSendClaim ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={!hasSerial}
                                      onClick={() => handleOpenClaimSubmitModal(log)}
                                      className="h-7 px-2.5 text-[11px] gap-1 font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
                                    >
                                      <Send className="w-3 h-3" aria-hidden="true" />
                                      <span>{t('scrap.sendCaimAction')}</span>
                                    </Button>
                                  ) : (
                                    <span className="text-xs text-muted-foreground italic">
                                      {t('common.viewOnly', 'View only')}
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="md:hidden space-y-3">
                    {outboundPage.rows.map((log) => {
                      const itemName = log.checkout_items?.items?.name || '-';
                      const itemUnit = log.checkout_items?.items?.unit || '';
                      const itemSerial = resolveDefectiveSerial(log);
                      const orderNumber = log.checkout_orders?.order_number || '-';
                      const borrowerName = log.checkout_orders?.borrower_name || '';
                      const projectName = log.destination_project?.name || log.checkout_orders?.projects?.name || '-';
                      const hasSerial = Boolean(itemSerial && itemSerial.trim());

                      return (
                        <div key={log.id} className="rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-2xs text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-foreground break-words">{itemName}</p>
                              <p className="font-mono text-muted-foreground mt-0.5">
                                {orderNumber}{borrowerName ? ` · ${borrowerName}` : ''}
                              </p>
                            </div>
                            <div className="shrink-0">{renderConditionBadge(log.item_condition)}</div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-2.5">
                            <div>
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.serialNumber')}</span>
                              {hasSerial ? (
                                <span className="font-mono font-medium text-foreground break-all">{itemSerial}</span>
                              ) : (
                                <span className="text-rose-500 italic">ยังไม่มี S/N</span>
                              )}
                            </div>
                            <div>
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.quantity')}</span>
                              <span className="font-semibold text-foreground">{log.returned_quantity} {itemUnit}</span>
                            </div>
                            <div className="min-w-0">
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.project')}</span>
                              <span className="text-foreground break-words">{projectName}</span>
                            </div>
                            <div>
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.damagedDate')}</span>
                              <span className="text-foreground">{formatDate(log.returned_at)}</span>
                            </div>
                          </div>

                          {log.damage_notes && (
                            <p className="text-muted-foreground break-words">
                              <span className="font-medium text-foreground">{t('scrap.damageNotes')}: </span>
                              {log.damage_notes}
                            </p>
                          )}

                          <div className="flex flex-wrap gap-2 pt-1">
                            {!hasSerial && canEditSerial && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleOpenEditSerialModal(log)}
                                className="min-h-[44px] flex-1 text-xs gap-1 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                              >
                                <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('scrap.specifySerial', 'ระบุ S/N')}</span>
                              </Button>
                            )}
                            {canResolveRepair && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={sendingRepairId === log.id}
                                onClick={() => setRepairConfirmLog(log)}
                                className="min-h-[44px] flex-1 text-xs gap-1 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                              >
                                {sendingRepairId === log.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                                <span>{t('scrap.sendToInternalRepairAction', 'ส่งซ่อมภายใน')}</span>
                              </Button>
                            )}
                            {canSendClaim ? (
                              <Button
                                type="button"
                                size="sm"
                                disabled={!hasSerial}
                                onClick={() => handleOpenClaimSubmitModal(log)}
                                className="min-h-[44px] w-full text-xs gap-1.5 font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                              >
                                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('scrap.sendCaimAction')}</span>
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground italic">{t('common.viewOnly', 'View only')}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <DataPagination
                    currentPage={outboundPage.currentPage}
                    totalPages={outboundPage.totalPages}
                    totalItems={outboundPage.totalItems}
                    pageSize={pageSize}
                    onPageChange={(page) => setTabPage('outbound_claim', page)}
                    onPageSizeChange={setPageSize}
                  />
                </>
              )}
            </TabsContent>

            {/* Tab 2: Inbound CAIM Results */}
            <TabsContent value="inbound_caim" className="mt-0 space-y-3">
              {inboundPage.totalItems === 0 ? (
                <DataStateBanner
                  state="empty"
                  icon={CheckCircle2}
                  title={t('scrap.noInboundItems')}
                />
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block bg-card border border-border/60 rounded-xl shadow-2xs overflow-hidden">
                    <Table className="text-xs">
                      <TableHeader className="bg-muted/40">
                        <TableRow className="hover:bg-transparent">
                          <TableHead>{t('scrap.caimTicket')}</TableHead>
                          <TableHead>{t('scrap.orderNumber')}</TableHead>
                          <TableHead>{t('scrap.itemName')}</TableHead>
                          <TableHead>{t('scrap.serialNumber')}</TableHead>
                          <TableHead>{t('scrap.caimResult')}</TableHead>
                          <TableHead>{t('scrap.project')}</TableHead>
                          <TableHead>วันที่ปิดเคส</TableHead>
                          <TableHead>หมายเหตุจาก CAIM</TableHead>
                          <TableHead className="text-right">{t('common.actions') || 'Action'}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {inboundPage.rows.map((log) => {
                          const itemName = log.checkout_items?.items?.name || '-';
                          const payload = log.caim_inbound_payload || {};
                          const serialNo = payload.newSerialNo || payload.replacedNewSerialNo || payload.serialNo || formatDefectiveSerial(log);
                          const orderNumber = log.checkout_orders?.order_number || '-';
                          const projectName = log.destination_project?.name || log.checkout_orders?.projects?.name || '-';
                          const repairResult = log.caim_repair_result || '';
                          const isRestoration = repairResult === 'repaired' || repairResult === 'replaced_new';
                          const ticketId = log.caim_ticket_id || payload.ticketId || '-';
                          const fallbackTicketUrl = `https://claims-nu-taupe.vercel.app/tickets?search=${encodeURIComponent(ticketId)}`;
                          const safeTicketUrl = getSafeExternalUrl(log.caim_ticket_url, fallbackTicketUrl);

                          return (
                            <TableRow key={log.id}>
                              <TableCell className="font-mono font-bold">
                                {safeTicketUrl ? (
                                  <a
                                    href={safeTicketUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                                  >
                                    <span>{ticketId}</span>
                                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                  </a>
                                ) : (
                                  <span>{ticketId}</span>
                                )}
                              </TableCell>
                              <TableCell className="font-mono text-muted-foreground">{orderNumber}</TableCell>
                              <TableCell className="font-medium text-foreground">{itemName}</TableCell>
                              <TableCell className="font-mono text-xs">
                                <span className="px-1.5 py-0.5 rounded bg-muted text-foreground border border-border/50">
                                  {serialNo}
                                </span>
                              </TableCell>
                              <TableCell>
                                <span
                                  className={`px-2 py-0.5 rounded-full font-semibold text-[11px] border ${
                                    repairResult === 'repaired'
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                      : repairResult === 'replaced_new'
                                      ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                                      : repairResult === 'rejected'
                                      ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                                      : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                                  }`}
                                >
                                  {repairResult === 'repaired'
                                    ? t('scrap.caimResultRepaired')
                                    : repairResult === 'replaced_new'
                                    ? t('scrap.caimResultReplaced')
                                    : repairResult === 'rejected'
                                    ? t('scrap.caimResultRejected', 'ปฏิเสธเคลม')
                                    : t('scrap.caimResultUnrepairable')}
                                </span>
                              </TableCell>
                              <TableCell className="text-muted-foreground">{projectName}</TableCell>
                              <TableCell className="text-muted-foreground">{formatDate(log.caim_closed_at)}</TableCell>
                              <TableCell className="max-w-xs truncate text-muted-foreground" title={payload.technicianNotes || payload.notes || ''}>
                                {payload.technicianNotes || payload.notes || '-'}
                              </TableCell>
                              <TableCell className="text-right">
                                {canConfirmInbound ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => handleOpenInboundConfirmModal(log)}
                                    className={`h-7 px-2.5 text-[11px] gap-1 font-semibold text-white cursor-pointer shadow-2xs ${
                                      isRestoration
                                        ? 'bg-emerald-600 hover:bg-emerald-700'
                                        : repairResult === 'rejected'
                                        ? 'bg-red-600 hover:bg-red-700'
                                        : 'bg-rose-600 hover:bg-rose-700'
                                    }`}
                                  >
                                    {isRestoration ? (
                                      <>
                                        <PackageCheck className="w-3 h-3" aria-hidden="true" />
                                        <span>{t('scrap.confirmStockInAction')}</span>
                                      </>
                                    ) : repairResult === 'rejected' ? (
                                      <>
                                        <AlertCircle className="w-3 h-3" aria-hidden="true" />
                                        <span>{t('scrap.manageRejectedAction', 'จัดการรายการ')}</span>
                                      </>
                                    ) : (
                                      <>
                                        <PackageX className="w-3 h-3" aria-hidden="true" />
                                        <span>{t('scrap.confirmScrapAction')}</span>
                                      </>
                                    )}
                                  </Button>
                                ) : (
                                  <span className="text-xs text-muted-foreground italic">
                                    {t('common.viewOnly', 'View only')}
                                  </span>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="md:hidden space-y-3">
                    {inboundPage.rows.map((log) => {
                      const itemName = log.checkout_items?.items?.name || '-';
                      const payload = log.caim_inbound_payload || {};
                      const serialNo = payload.newSerialNo || payload.replacedNewSerialNo || payload.serialNo || formatDefectiveSerial(log);
                      const orderNumber = log.checkout_orders?.order_number || '-';
                      const projectName = log.destination_project?.name || log.checkout_orders?.projects?.name || '-';
                      const repairResult = log.caim_repair_result || '';
                      const isRestoration = repairResult === 'repaired' || repairResult === 'replaced_new';
                      const ticketId = log.caim_ticket_id || payload.ticketId || '-';
                      const fallbackTicketUrl = `https://claims-nu-taupe.vercel.app/tickets?search=${encodeURIComponent(ticketId)}`;
                      const safeTicketUrl = getSafeExternalUrl(log.caim_ticket_url, fallbackTicketUrl);
                      const caimNotes = payload.technicianNotes || payload.notes || '';

                      return (
                        <div key={log.id} className="rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-2xs text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-foreground break-words">{itemName}</p>
                              <div className="flex items-center gap-2 flex-wrap mt-0.5 font-mono">
                                {safeTicketUrl ? (
                                  <a
                                    href={safeTicketUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 font-bold text-blue-600 dark:text-blue-400 hover:underline"
                                  >
                                    <span>{ticketId}</span>
                                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                  </a>
                                ) : (
                                  <span className="font-bold">{ticketId}</span>
                                )}
                                <span className="text-muted-foreground">· {orderNumber}</span>
                              </div>
                            </div>
                            <span
                              className={`shrink-0 px-2 py-0.5 rounded-full font-semibold text-[11px] border ${
                                repairResult === 'repaired'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                  : repairResult === 'replaced_new'
                                  ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                                  : repairResult === 'rejected'
                                  ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                              }`}
                            >
                              {repairResult === 'repaired'
                                ? t('scrap.caimResultRepaired')
                                : repairResult === 'replaced_new'
                                ? t('scrap.caimResultReplaced')
                                : repairResult === 'rejected'
                                ? t('scrap.caimResultRejected', 'ปฏิเสธเคลม')
                                : t('scrap.caimResultUnrepairable')}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-2.5">
                            <div>
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.serialNumber')}</span>
                              <span className="font-mono font-medium text-foreground break-all">{serialNo}</span>
                            </div>
                            <div>
                              <span className="text-[11px] text-muted-foreground block">วันที่ปิดเคส</span>
                              <span className="text-foreground">{formatDate(log.caim_closed_at)}</span>
                            </div>
                            <div className="col-span-2 min-w-0">
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.project')}</span>
                              <span className="text-foreground break-words">{projectName}</span>
                            </div>
                          </div>

                          {caimNotes && (
                            <p className="text-muted-foreground break-words">
                              <span className="font-medium text-foreground">หมายเหตุจาก CAIM: </span>
                              {caimNotes}
                            </p>
                          )}

                          <div className="pt-1">
                            {canConfirmInbound ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleOpenInboundConfirmModal(log)}
                                className={`min-h-[44px] w-full text-xs gap-1.5 font-semibold text-white cursor-pointer shadow-2xs ${
                                  isRestoration
                                    ? 'bg-emerald-600 hover:bg-emerald-700'
                                    : repairResult === 'rejected'
                                    ? 'bg-red-600 hover:bg-red-700'
                                    : 'bg-rose-600 hover:bg-rose-700'
                                }`}
                              >
                                {isRestoration ? (
                                  <>
                                    <PackageCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>{t('scrap.confirmStockInAction')}</span>
                                  </>
                                ) : repairResult === 'rejected' ? (
                                  <>
                                    <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>{t('scrap.manageRejectedAction', 'จัดการรายการ')}</span>
                                  </>
                                ) : (
                                  <>
                                    <PackageX className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>{t('scrap.confirmScrapAction')}</span>
                                  </>
                                )}
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground italic">{t('common.viewOnly', 'View only')}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <DataPagination
                    currentPage={inboundPage.currentPage}
                    totalPages={inboundPage.totalPages}
                    totalItems={inboundPage.totalItems}
                    pageSize={pageSize}
                    onPageChange={(page) => setTabPage('inbound_caim', page)}
                    onPageSizeChange={setPageSize}
                  />
                </>
              )}
            </TabsContent>

            {/* Tab 3: In-House Pending Repairs */}
            <TabsContent value="pending" className="mt-0 space-y-3">
              {pendingPage.totalItems === 0 ? (
                <DataStateBanner
                  state="empty"
                  icon={CheckCircle2}
                  title={t('scrap.noPendingItems')}
                />
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block bg-card border border-border/60 rounded-xl shadow-2xs overflow-hidden">
                    <Table className="text-xs">
                      <TableHeader className="bg-muted/40">
                        <TableRow className="hover:bg-transparent">
                          <TableHead>{t('scrap.orderNumber')}</TableHead>
                          <TableHead>{t('scrap.itemName')}</TableHead>
                          <TableHead>{t('scrap.serialNumber')}</TableHead>
                          <TableHead>{t('scrap.quantity')}</TableHead>
                          <TableHead>{t('scrap.project')}</TableHead>
                          <TableHead>{t('scrap.damagedDate')}</TableHead>
                          <TableHead>{t('scrap.damageNotes')}</TableHead>
                          <TableHead className="text-right">{t('common.actions') || 'Action'}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pendingPage.rows.map((log) => {
                          const itemName = log.checkout_items?.items?.name || '-';
                          const itemUnit = log.checkout_items?.items?.unit || '';
                          const itemSerial = formatDefectiveSerial(log);
                          const hasSerial = Boolean(resolveDefectiveSerial(log));
                          const orderNumber = log.checkout_orders?.order_number || '-';
                          const borrowerName = log.checkout_orders?.borrower_name || '';
                          const projectName = log.destination_project?.name || log.checkout_orders?.projects?.name || '-';

                          return (
                            <TableRow key={log.id}>
                              <TableCell className="font-mono font-medium text-foreground">
                                <div>
                                  <span>{orderNumber}</span>
                                  {borrowerName && (
                                    <div className="text-xs text-muted-foreground font-sans">{borrowerName}</div>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="font-medium text-foreground">{itemName}</TableCell>
                              <TableCell className="font-mono text-xs">
                                {itemSerial !== '-' ? (
                                  <span className="px-1.5 py-0.5 rounded bg-muted text-foreground border border-border/50">
                                    {itemSerial}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </TableCell>
                              <TableCell className="font-semibold">{log.returned_quantity} {itemUnit}</TableCell>
                              <TableCell className="text-muted-foreground">{projectName}</TableCell>
                              <TableCell className="text-muted-foreground">{formatDate(log.returned_at)}</TableCell>
                              <TableCell className="max-w-xs truncate text-muted-foreground" title={log.damage_notes || ''}>
                                {log.damage_notes || '-'}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  {!log.caim_ticket_id && !hasSerial && canEditSerial && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => handleOpenEditSerialModal(log)}
                                      className="h-8 px-2 text-xs gap-1 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                                    >
                                      <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>{t('scrap.specifySerial', 'ระบุ S/N')}</span>
                                    </Button>
                                  )}
                                  {!log.caim_ticket_id && canSendClaim && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={!hasSerial}
                                      onClick={() => handleOpenClaimSubmitModal(log)}
                                      className="h-8 px-2.5 text-xs gap-1 font-semibold border-blue-500/30 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>{t('scrap.sendCaimAction')}</span>
                                    </Button>
                                  )}

                                  {canResolveRepair ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      onClick={() => handleOpenRepairModal(log)}
                                      className="h-8 px-2.5 text-xs gap-1.5 font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-2xs cursor-pointer"
                                    >
                                      <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>{t('scrap.resolveAction')}</span>
                                    </Button>
                                  ) : (
                                    <span className="text-xs text-muted-foreground italic">
                                      {t('common.viewOnly', 'View only')}
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="md:hidden space-y-3">
                    {pendingPage.rows.map((log) => {
                      const itemName = log.checkout_items?.items?.name || '-';
                      const itemUnit = log.checkout_items?.items?.unit || '';
                      const itemSerial = formatDefectiveSerial(log);
                      const hasSerial = Boolean(resolveDefectiveSerial(log));
                      const orderNumber = log.checkout_orders?.order_number || '-';
                      const borrowerName = log.checkout_orders?.borrower_name || '';
                      const projectName = log.destination_project?.name || log.checkout_orders?.projects?.name || '-';

                      return (
                        <div key={log.id} className="rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-2xs text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-foreground break-words">{itemName}</p>
                            <p className="font-mono text-muted-foreground mt-0.5">
                              {orderNumber}{borrowerName ? ` · ${borrowerName}` : ''}
                            </p>
                          </div>

                          <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-2.5">
                            <div>
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.serialNumber')}</span>
                              <span className="font-mono font-medium text-foreground break-all">{itemSerial}</span>
                            </div>
                            <div>
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.quantity')}</span>
                              <span className="font-semibold text-foreground">{log.returned_quantity} {itemUnit}</span>
                            </div>
                            <div className="min-w-0">
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.project')}</span>
                              <span className="text-foreground break-words">{projectName}</span>
                            </div>
                            <div>
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.damagedDate')}</span>
                              <span className="text-foreground">{formatDate(log.returned_at)}</span>
                            </div>
                          </div>

                          {log.damage_notes && (
                            <p className="text-muted-foreground break-words">
                              <span className="font-medium text-foreground">{t('scrap.damageNotes')}: </span>
                              {log.damage_notes}
                            </p>
                          )}

                          <div className="flex flex-wrap gap-2 pt-1">
                            {!log.caim_ticket_id && !hasSerial && canEditSerial && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleOpenEditSerialModal(log)}
                                className="min-h-[44px] flex-1 text-xs gap-1 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                              >
                                <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('scrap.specifySerial', 'ระบุ S/N')}</span>
                              </Button>
                            )}
                            {!log.caim_ticket_id && canSendClaim && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={!hasSerial}
                                onClick={() => handleOpenClaimSubmitModal(log)}
                                className="min-h-[44px] flex-1 text-xs gap-1 font-semibold border-blue-500/30 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 cursor-pointer disabled:opacity-50"
                              >
                                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('scrap.sendCaimAction')}</span>
                              </Button>
                            )}
                            {canResolveRepair ? (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleOpenRepairModal(log)}
                                className="min-h-[44px] w-full text-xs gap-1.5 font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-2xs cursor-pointer"
                              >
                                <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('scrap.resolveAction')}</span>
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground italic">{t('common.viewOnly', 'View only')}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <DataPagination
                    currentPage={pendingPage.currentPage}
                    totalPages={pendingPage.totalPages}
                    totalItems={pendingPage.totalItems}
                    pageSize={pageSize}
                    onPageChange={(page) => setTabPage('pending', page)}
                    onPageSizeChange={setPageSize}
                  />
                </>
              )}
            </TabsContent>

            {/* Tab 4: Disposed Scrap Register */}
            <TabsContent value="disposed" className="mt-0 space-y-3">
              {disposedPage.totalItems === 0 ? (
                <DataStateBanner
                  state="empty"
                  icon={Boxes}
                  title={t('scrap.noDisposedItems')}
                />
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block bg-card border border-border/60 rounded-xl shadow-2xs overflow-hidden">
                    <Table className="text-xs">
                      <TableHeader className="bg-muted/40">
                        <TableRow className="hover:bg-transparent">
                          <TableHead>{t('scrap.disposedDate')}</TableHead>
                          <TableHead>{t('scrap.itemName')}</TableHead>
                          <TableHead>{t('scrap.serialNumber')}</TableHead>
                          <TableHead>{t('scrap.quantity')}</TableHead>
                          <TableHead>{t('scrap.project')}</TableHead>
                          <TableHead>{t('scrap.disposalMethod')}</TableHead>
                          <TableHead>{t('scrap.orderNumber')}</TableHead>
                          <TableHead>{t('scrap.damageNotes')}</TableHead>
                          <TableHead>{t('scrap.disposedBy')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {disposedPage.rows.map((item) => {
                          const itemName = item.items?.name || '-';
                          const itemUnit = item.items?.unit || '';
                          const orderNumber = item.checkout_orders?.order_number || (item.caim_ticket_id ? `CAIM: ${item.caim_ticket_id}` : '-');
                          const projectName = item.projects?.name || '-';

                          return (
                            <TableRow key={item.id}>
                              <TableCell className="text-muted-foreground">{formatDate(item.disposed_at)}</TableCell>
                              <TableCell className="font-medium text-foreground">{itemName}</TableCell>
                              <TableCell className="font-mono text-xs">
                                {item.serial_number ? (
                                  <span className="px-1.5 py-0.5 rounded bg-muted text-foreground border border-border/50">
                                    {item.serial_number}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </TableCell>
                              <TableCell className="font-semibold">{item.quantity} {itemUnit}</TableCell>
                              <TableCell className="text-muted-foreground">{projectName}</TableCell>
                              <TableCell>{renderDisposalBadge(item.disposal_method)}</TableCell>
                              <TableCell className="font-mono text-muted-foreground">{orderNumber}</TableCell>
                              <TableCell className="max-w-xs truncate text-muted-foreground" title={item.reason || item.notes || ''}>
                                {item.reason || item.notes || '-'}
                              </TableCell>
                              <TableCell className="text-muted-foreground">{item.closed_by || '-'}</TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Mobile Card List */}
                  <div className="md:hidden space-y-3">
                    {disposedPage.rows.map((item) => {
                      const itemName = item.items?.name || '-';
                      const itemUnit = item.items?.unit || '';
                      const orderNumber = item.checkout_orders?.order_number || (item.caim_ticket_id ? `CAIM: ${item.caim_ticket_id}` : '-');
                      const projectName = item.projects?.name || '-';
                      const notes = item.reason || item.notes || '';

                      return (
                        <div key={item.id} className="rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-2xs text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-foreground break-words">{itemName}</p>
                              <p className="font-mono text-muted-foreground mt-0.5">{orderNumber}</p>
                            </div>
                            <div className="shrink-0">{renderDisposalBadge(item.disposal_method)}</div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-2.5">
                            <div>
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.serialNumber')}</span>
                              <span className="font-mono font-medium text-foreground break-all">{item.serial_number || '-'}</span>
                            </div>
                            <div>
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.quantity')}</span>
                              <span className="font-semibold text-foreground">{item.quantity} {itemUnit}</span>
                            </div>
                            <div className="min-w-0">
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.project')}</span>
                              <span className="text-foreground break-words">{projectName}</span>
                            </div>
                            <div>
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.disposedDate')}</span>
                              <span className="text-foreground">{formatDate(item.disposed_at)}</span>
                            </div>
                            <div className="col-span-2">
                              <span className="text-[11px] text-muted-foreground block">{t('scrap.disposedBy')}</span>
                              <span className="text-foreground">{item.closed_by || '-'}</span>
                            </div>
                          </div>

                          {notes && (
                            <p className="text-muted-foreground break-words">
                              <span className="font-medium text-foreground">{t('scrap.damageNotes')}: </span>
                              {notes}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <DataPagination
                    currentPage={disposedPage.currentPage}
                    totalPages={disposedPage.totalPages}
                    totalItems={disposedPage.totalItems}
                    pageSize={pageSize}
                    onPageChange={(page) => setTabPage('disposed', page)}
                    onPageSizeChange={setPageSize}
                  />
                </>
              )}
            </TabsContent>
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
      <AlertDialog
        open={Boolean(repairConfirmLog)}
        onOpenChange={(open) => {
          if (!open && !sendingRepairId) setRepairConfirmLog(null);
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
              onClick={() => setRepairConfirmLog(null)}
              className="cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              type="button"
              disabled={Boolean(sendingRepairId)}
              onClick={async (e) => {
                e.preventDefault();
                const ok = await handleSendToInternalRepair(repairConfirmLog);
                if (ok) setRepairConfirmLog(null);
              }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer gap-1.5"
            >
              {sendingRepairId && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{t('scrap.sendToInternalRepairAction', 'ส่งซ่อมภายใน')}</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Scrap;

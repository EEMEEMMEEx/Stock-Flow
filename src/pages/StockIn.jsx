import { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertTriangle, ArrowDownToLine, Upload, Plus, Search, X, RotateCcw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import toast from 'react-hot-toast';

import {
  parseDopaStockRows,
  matchLocationToWarehouseColumn,
  filterAndAggregateWarehouseItems,
} from '@/lib/stock-in-parser';
import {
  annotateItemsWithMasterMatch,
  buildHeadersForRow,
  parseSheetWithAutoOrMapping,
  parseSpreadsheetArrayBuffer,
  parseStockRowsWithMapping,
} from '@/lib/stockInImport';
import { useTranslation } from '@/i18n';
import { filterStockInOrders } from '@/lib/stockInSearch';
import { extractStorageKey, uploadFileToR2, uploadFileWithKey } from '@/lib/r2Storage';
import {
  approveStockInOrderViaRpc,
  buildStockInPayload,
  checkExistingStockInSerialsViaRpc,
  classifyStockInRpcError,
  computeCsvIdempotencyKey,
  createManualIdempotencyKey,
  getStockInWarehouseName,
  normalizeAttachmentsPayload,
  rejectStockInOrderViaRpc,
  STOCK_IN_STATUSES,
  submitStockInForApprovalViaRpc,
  submitStockInViaRpc,
  updateStockInDraftViaRpc,
} from '@/lib/stockInSubmission';
import {
  buildStockInCsvTemplate,
  extractItemSerials,
  formatSerialsMultiline,
  parseSerialInput,
  validateFormSerials,
} from '@/lib/stockInSerials';
import {
  canUserApproveStockIn,
  resolveAssignedStockInApprover,
} from '@/lib/stockInApprovers';
import { StockInTable } from '@/components/stockin/StockInTable';
import { StockInCreateModal } from '@/components/stockin/StockInCreateModal';
import { StockInImportPreviewModal } from '@/components/stockin/StockInImportPreviewModal';
import { StockInOrderDetailModal } from '@/components/stockin/StockInOrderDetailModal';
import DataStateBanner from '@/components/data-display/DataStateBanner';

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_ITEM_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

const normalizeMasterText = (value) => {
  if (value === null || value === undefined) return '';
  const trimmed = String(value).trim();
  return trimmed && trimmed !== '-' ? trimmed : '';
};

const createEmptyRow = (item_type = 'PARENT', parent_sku = '') => ({
  tempId: Date.now() + Math.random(),
  item_id: null,
  no: null,
  item_type,
  sku: '',
  parent_sku,
  name: '',
  model: '',
  unit: '',
  source: '',
  vendor: '',
  category_id: '',
  image_url: '',
  quantity: 1,
  serial_number: '',
  serial_numbers: [],
  part_number: '',
  notes: '',
});

const formatRpcOrderRow = (row) => ({
  id: row.id,
  project_id: row.project_id,
  supplier: row.supplier,
  po_number: row.po_number,
  notes: row.notes,
  received_date: row.received_date,
  created_by: row.created_by,
  created_at: row.created_at,
  status: row.status || STOCK_IN_STATUSES.COMPLETED,
  attachment_urls: normalizeAttachmentsPayload(row.attachment_urls || []),
  approved_by: row.approved_by || null,
  approved_by_name: row.approved_by_name || null,
  approved_at: row.approved_at || null,
  rejection_reason: row.rejection_reason || null,
  matched_items_snippet: row.matched_items_snippet,
  projects: {
    id: row.project_id,
    name: row.project_name,
    project_code: row.project_code,
    location: row.project_location,
    description: row.project_description,
  },
  profiles: {
    full_name: row.received_by_name,
  },
});

const StockIn = () => {
  const { can, user, profile, isSuperAdmin } = useAuth();
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(searchParams.get('search') || '');
  const [warehouseFilter, setWarehouseFilter] = useState(searchParams.get('warehouse') || 'all');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || 'all');
  const [currentPage, setCurrentPage] = useState(
    Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1)
  );
  const [pageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [projects, setProjects] = useState([]);
  const [categories, setCategories] = useState([]);
  const [approverConfigs, setApproverConfigs] = useState([]);

  // Create Modal state
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState(null);
  const [formData, setFormData] = useState({ project_id: '', supplier: '', po_number: '', notes: '' });
  const [lineItems, setLineItems] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [uploadingItemImageRowId, setUploadingItemImageRowId] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [inStockClashMap, setInStockClashMap] = useState(() => new Map());
  const [checkingSerials, setCheckingSerials] = useState(false);
  const [serialSubmitAttempted, setSerialSubmitAttempted] = useState(false);
  const manualSubmissionKeyRef = useRef(createManualIdempotencyKey());
  const submissionLockRef = useRef(false);
  const serialCheckSeqRef = useRef(0);

  // Import state
  const fileInputRef = useRef(null);
  const [rawParsedCsvItems, setRawParsedCsvItems] = useState([]);
  const [csvDetectedWarehouses, setCsvDetectedWarehouses] = useState([]);
  const [isImportPreviewOpen, setIsImportPreviewOpen] = useState(false);
  const [previewItems, setPreviewItems] = useState([]);
  const [selectedQtySource, setSelectedQtySource] = useState('คงเหลือ');
  const [onlyPositiveFilter, setOnlyPositiveFilter] = useState(true);
  const [previewSearch, setPreviewSearch] = useState('');
  const [matchStatusFilter, setMatchStatusFilter] = useState('all');
  const [previewProjectId, setPreviewProjectId] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importFileMeta, setImportFileMeta] = useState({ name: '', size: 0, lastModified: 0 });
  const [importWorkbook, setImportWorkbook] = useState({
    fileType: 'csv',
    encoding: 'utf-8',
    sheetNames: [],
    activeSheet: '',
    sheets: {},
  });
  const [importParseMode, setImportParseMode] = useState('auto');
  const [importHeaderRowIndex, setImportHeaderRowIndex] = useState(0);
  const [importDetectedHeaders, setImportDetectedHeaders] = useState([]);
  const [importColumnMapping, setImportColumnMapping] = useState({});
  const [masterItemsForMatch, setMasterItemsForMatch] = useState([]);
  const [masterItemsLoading, setMasterItemsLoading] = useState(false);
  const [isFormFromCsv, setIsFormFromCsv] = useState(false);

  // Detail modal, workflow & PDF state
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [orderDetails, setOrderDetails] = useState([]);
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const [printingOrderId, setPrintingOrderId] = useState(null);
  const lastSyncedStatusRef = useRef(statusFilter);
  const handledDeepLinkIdRef = useRef(null);

  const urlStatusParam = searchParams.get('status') || 'all';
  const urlOrderIdParam = searchParams.get('id') || '';

  useEffect(() => {
    if (urlStatusParam !== lastSyncedStatusRef.current) {
      lastSyncedStatusRef.current = urlStatusParam;
      setStatusFilter(urlStatusParam);
      setCurrentPage(1);
    }
  }, [urlStatusParam]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    lastSyncedStatusRef.current = statusFilter;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (debouncedSearch.trim()) next.set('search', debouncedSearch.trim());
        else next.delete('search');

        if (warehouseFilter && warehouseFilter !== 'all') next.set('warehouse', warehouseFilter);
        else next.delete('warehouse');

        if (statusFilter && statusFilter !== 'all') next.set('status', statusFilter);
        else next.delete('status');

        if (currentPage > 1) next.set('page', String(currentPage));
        else next.delete('page');

        return next;
      },
      { replace: true }
    );
  }, [debouncedSearch, warehouseFilter, statusFilter, currentPage, setSearchParams]);

  const fetchMasterData = useCallback(async () => {
    try {
      const [projRes, catRes, approverRes] = await Promise.all([
        supabase
          .from('projects')
          .select('id, name, project_code, location, description')
          .eq('status', 'active')
          .order('name'),
        supabase
          .from('categories')
          .select('id, name')
          .order('name'),
        supabase.rpc('get_stock_in_approvers'),
      ]);
      if (projRes.error) throw projRes.error;
      setProjects(projRes.data || []);
      if (!catRes.error && Array.isArray(catRes.data)) {
        setCategories(catRes.data);
      }
      if (!approverRes.error && Array.isArray(approverRes.data)) {
        setApproverConfigs(approverRes.data);
      }
    } catch (err) {
      console.error('Error loading master data:', err);
    }
  }, []);

  useEffect(() => {
    fetchMasterData();
  }, [fetchMasterData]);

  const fetchMasterItemsForMatching = useCallback(async () => {
    try {
      setMasterItemsLoading(true);
      const { data, error } = await supabase
        .from('items')
        .select('id, name, sku, model, unit, source, vendor, category_id, image_url');
      if (error) throw error;
      setMasterItemsForMatch(data || []);
    } catch (err) {
      console.error('Error loading master items for dry-run match:', err);
    } finally {
      setMasterItemsLoading(false);
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError(null);
      const targetProject = warehouseFilter !== 'all' ? warehouseFilter : null;
      const targetStatus = statusFilter !== 'all' ? statusFilter : null;
      const offset = (currentPage - 1) * pageSize;

      let rpcRes = await supabase.rpc('search_stock_in_orders', {
        p_search: debouncedSearch.trim() || null,
        p_project_id: targetProject,
        p_limit: pageSize,
        p_offset: offset,
        p_status: targetStatus,
      });

      // Graceful backward compatibility if Migration 112 has not been applied yet
      if (rpcRes.error?.code === 'PGRST202') {
        rpcRes = await supabase.rpc('search_stock_in_orders', {
          p_search: debouncedSearch.trim() || null,
          p_project_id: targetProject,
          p_limit: pageSize,
          p_offset: offset,
        });
      }

      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        const formatted = rpcRes.data.map(formatRpcOrderRow);
        const filteredByStatus = targetStatus
          ? formatted.filter((o) => (o.status || STOCK_IN_STATUSES.COMPLETED) === targetStatus)
          : formatted;

        setOrders(filteredByStatus);
        const total = rpcRes.data.length > 0 ? Number(rpcRes.data[0].total_count || 0) : 0;
        setTotalCount(total);
        return;
      }

      let fallbackRes = await supabase
        .from('stock_in_orders')
        .select(
          '*, projects(id, name, project_code, location, description), profiles!created_by(full_name), stock_in_items(id, model, serial_number, part_number, stock_in_item_serials(id, serial_number, seq_no), items!stock_in_items_item_id_fkey(id, name, sku, model, description))'
        )
        .order('created_at', { ascending: false });

      if (fallbackRes.error) {
        fallbackRes = await supabase
          .from('stock_in_orders')
          .select(
            '*, projects(id, name, project_code, location, description), profiles!created_by(full_name), stock_in_items(id, model, serial_number, part_number, items(id, name, sku, model, description))'
          )
          .order('created_at', { ascending: false });
      }

      if (fallbackRes.error) throw fallbackRes.error;
      const fallbackData = fallbackRes.data;

      const filtered = filterStockInOrders(fallbackData || [], {
        search: debouncedSearch,
        projectId: targetProject,
      }).filter((o) => !targetStatus || (o.status || STOCK_IN_STATUSES.COMPLETED) === targetStatus);

      setTotalCount(filtered.length);
      setOrders(filtered.slice(offset, offset + pageSize));
    } catch (error) {
      console.error('fetchOrders error:', error);
      setFetchError({ message: error?.message || '' });
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, warehouseFilter, statusFilter, currentPage, pageSize]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const fetchData = async () => {
    await Promise.all([fetchMasterData(), fetchOrders()]);
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setCurrentPage(1);
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setWarehouseFilter('all');
    setStatusFilter('all');
    setCurrentPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const allFormSerialsKey = useMemo(() => {
    const unique = new Set();
    for (const row of lineItems) {
      for (const sn of parseSerialInput(row.serial_number || row.serial_numbers || '').uniqueSerials) {
        unique.add(sn);
      }
    }
    return Array.from(unique).sort().join('\n');
  }, [lineItems]);

  useEffect(() => {
    if (!isCreateDialogOpen) return;
    const serialList = allFormSerialsKey ? allFormSerialsKey.split('\n') : [];
    if (serialList.length === 0) {
      setInStockClashMap(new Map());
      setCheckingSerials(false);
      return;
    }

    const reqSeq = ++serialCheckSeqRef.current;
    const timer = setTimeout(async () => {
      try {
        setCheckingSerials(true);
        const { clashMap } = await checkExistingStockInSerialsViaRpc({
          supabaseClient: supabase,
          serialNumbers: serialList,
          excludeOrderId: editingOrderId || null,
        });
        if (serialCheckSeqRef.current === reqSeq) {
          setInStockClashMap(clashMap);
        }
      } catch (err) {
        console.error('checkExistingStockInSerials error:', err);
      } finally {
        if (serialCheckSeqRef.current === reqSeq) {
          setCheckingSerials(false);
        }
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [isCreateDialogOpen, allFormSerialsKey, editingOrderId]);

  const handleCreateDialogOpenChange = (open) => {
    if (!open && isSubmitting) return;
    setIsCreateDialogOpen(open);
    if (!open) {
      setEditingOrderId(null);
      setSerialSubmitAttempted(false);
      setInStockClashMap(new Map());
      setCheckingSerials(false);
    }
  };

  // Create Dialog & Line Item handlers
  const handleOpenCreateDialog = () => {
    const defaultProjId = projects[0]?.id || '';
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setEditingOrderId(null);
    setSerialSubmitAttempted(false);
    setInStockClashMap(new Map());
    setIsFormFromCsv(false);
    setFormData({ project_id: defaultProjId, supplier: '', po_number: '', notes: '' });
    setAttachments([]);
    setLineItems([createEmptyRow()]);
    setIsCreateDialogOpen(true);
    if (masterItemsForMatch.length === 0) {
      fetchMasterItemsForMatching();
    }
  };

  const handleChangeFormField = (field, value) => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleAddLineItem = (item_type = 'PARENT', parent_sku = '') => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setLineItems((prev) => [...prev, createEmptyRow(item_type, parent_sku)]);
  };

  const handleRemoveLineItem = (tempId) => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setLineItems((prev) => prev.filter((item) => item.tempId !== tempId));
  };

  const handleUpdateLineItem = (tempId, field, value) => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    if (field === 'serial_number' || field === 'quantity') {
      setSerialSubmitAttempted(false);
    }
    setLineItems((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        if (field === 'quantity') {
          const parsed = parseInt(value, 10);
          return { ...row, quantity: isNaN(parsed) ? '' : parsed };
        }
        if (field === 'serial_number') {
          return {
            ...row,
            serial_number: value,
            serial_numbers: parseSerialInput(value).serials,
          };
        }
        if (field === 'name' || field === 'sku') {
          return { ...row, [field]: value, item_id: null };
        }
        return { ...row, [field]: value };
      })
    );
  };

  const handleSelectMasterItem = (tempId, masterItem) => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setLineItems((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        const wasLinked = Boolean(row.item_id);
        const masterSource = normalizeMasterText(masterItem.source);
        const masterVendor = normalizeMasterText(masterItem.vendor);
        const masterCategoryId = masterItem.category_id || '';
        const masterImageUrl = normalizeMasterText(masterItem.image_url);
        return {
          ...row,
          item_id: masterItem.id,
          name: masterItem.name || row.name,
          sku: masterItem.sku || '',
          model: masterItem.model || (wasLinked ? '' : row.model) || '',
          unit: masterItem.unit || (wasLinked ? '' : row.unit) || '',
          source: masterSource || (wasLinked ? '' : row.source) || '',
          vendor: masterVendor || (wasLinked ? '' : row.vendor) || '',
          category_id: masterCategoryId || (wasLinked ? '' : row.category_id) || '',
          image_url: masterImageUrl || (wasLinked ? '' : row.image_url) || '',
        };
      })
    );
  };

  const handleUploadLineItemImage = async (tempId, file) => {
    if (!file) return;
    if (file.size > MAX_ITEM_IMAGE_SIZE_BYTES) {
      toast.error(t('items.toasts.imageSizeExceeded'));
      return;
    }

    const targetRow = lineItems.find((row) => row.tempId === tempId);
    const toastId = toast.loading(t('items.toasts.uploadingImage'));
    setUploadingItemImageRowId(tempId);

    try {
      const fileExt = file.name.split('.').pop()?.toLowerCase() || 'png';
      const safeBase = (targetRow?.sku || targetRow?.name || 'item')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 48) || 'item';
      const customFileName = `item-${safeBase}-${Date.now()}.${fileExt}`;

      const publicUrl = await uploadFileToR2(file, 'items', customFileName);
      if (publicUrl) {
        const objectKey = extractStorageKey(publicUrl) || publicUrl;
        handleUpdateLineItem(tempId, 'image_url', objectKey);
        toast.success(t('items.toasts.imageUploaded'), { id: toastId });
      } else {
        toast.error(t('items.toasts.imageUploadFailed'), { id: toastId });
      }
    } catch (err) {
      console.error('[StockIn] Item image upload error:', err);
      toast.error(`${t('items.toasts.imageUploadError')}: ${err.message || ''}`, { id: toastId });
    } finally {
      setUploadingItemImageRowId(null);
    }
  };

  const handleUnlinkMasterItem = (tempId) => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setLineItems((prev) =>
      prev.map((row) => (row.tempId === tempId ? { ...row, item_id: null } : row))
    );
  };

  const handleUploadAttachments = async (files) => {
    const remainingSlots = MAX_ATTACHMENTS - attachments.length;
    if (remainingSlots <= 0) {
      toast.error(t('stockIn.attachments.maxFilesError', { max: MAX_ATTACHMENTS }));
      return;
    }

    const candidates = files.slice(0, remainingSlots);
    const oversized = candidates.find((file) => file.size > MAX_ATTACHMENT_SIZE_BYTES);
    if (oversized) {
      toast.error(t('stockIn.attachments.fileTooLarge', { name: oversized.name }));
      return;
    }

    try {
      setIsUploadingAttachment(true);
      const uploadedList = [];
      const failedList = [];
      for (const file of candidates) {
        try {
          const result = await uploadFileWithKey(file, 'receipts', file.name, true, {
            throwOnError: true,
            verifyUpload: true,
          });
          if (result?.key && result?.verified !== false) {
            uploadedList.push({
              key: result.key,
              ...(result.provider ? { provider: result.provider } : {}),
              name: file.name,
              content_type: file.type || 'application/octet-stream',
              size: file.size || 0,
            });
          } else {
            failedList.push({ name: file.name, reason: 'Upload could not be verified' });
          }
        } catch (fileErr) {
          console.error('Attachment upload error:', file.name, fileErr);
          failedList.push({ name: file.name, reason: fileErr?.message || 'Upload failed' });
        }
      }
      if (uploadedList.length > 0) {
        manualSubmissionKeyRef.current = createManualIdempotencyKey();
        setAttachments((prev) => [...prev, ...uploadedList]);
        toast.success(t('stockIn.attachments.uploadSuccess', { count: uploadedList.length }));
      }
      if (failedList.length > 0) {
        failedList.forEach(({ name, reason }) => {
          toast.error(t('stockIn.attachments.uploadFailedDetail', { name, reason }));
        });
      } else if (uploadedList.length === 0) {
        toast.error(t('stockIn.attachments.uploadFailed'));
      }
    } catch (err) {
      console.error('Attachment upload error:', err);
      toast.error(t('stockIn.attachments.uploadFailed'));
    } finally {
      setIsUploadingAttachment(false);
    }
  };

  const handleRemoveAttachment = (key) => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setAttachments((prev) => prev.filter((item) => item.key !== key));
  };

  const handleDownloadCsvTemplate = () => {
    const csvContent = buildStockInCsvTemplate();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'DOPA_USO_Equipment_Template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(t('common.success'));
  };

  // Spreadsheet Import handlers
  const applyCustomMappingRows = (sheetRows, headerIdx, mapping, filterZero) => {
    const { items: mappedItems } = parseStockRowsWithMapping(sheetRows, {
      headerRowIndex: headerIdx,
      mapping,
    });
    return filterZero
      ? mappedItems.filter((item) => (parseInt(item.quantity, 10) || 0) > 0)
      : mappedItems;
  };

  const applySheetToPreview = (sheetRows, { initialProjectId, filterZero = true } = {}) => {
    const { mode, autoResult, headerInfo } = parseSheetWithAutoOrMapping(sheetRows);

    setImportHeaderRowIndex(headerInfo.headerRowIndex);
    setImportDetectedHeaders(headerInfo.headers);
    setImportColumnMapping(headerInfo.suggestedMapping);
    setImportParseMode(mode);
    setOnlyPositiveFilter(filterZero);
    setMatchStatusFilter('all');

    if (mode === 'auto') {
      setRawParsedCsvItems(autoResult.items);
      setCsvDetectedWarehouses(autoResult.detectedWarehouses);

      const targetProj = projects.find((p) => p.id === initialProjectId);
      const matchedWh = targetProj
        ? matchLocationToWarehouseColumn(targetProj.location, autoResult.detectedWarehouses)
        : null;
      const initialSource = matchedWh || 'คงเหลือ';
      setSelectedQtySource(initialSource);

      const aggregated = filterAndAggregateWarehouseItems(autoResult.items, initialSource, {
        filterZeroQty: filterZero,
      });
      setPreviewItems(aggregated);
      return aggregated.length;
    }

    setRawParsedCsvItems([]);
    setCsvDetectedWarehouses([]);
    setSelectedQtySource('คงเหลือ');
    const mapped = applyCustomMappingRows(
      sheetRows,
      headerInfo.headerRowIndex,
      headerInfo.suggestedMapping,
      filterZero
    );
    setPreviewItems(mapped);
    return mapped.length;
  };

  const handleCsvFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportFileName(file.name);
    setImportFileMeta({
      name: file.name,
      size: file.size || 0,
      lastModified: file.lastModified || 0,
    });

    try {
      const [buffer] = await Promise.all([file.arrayBuffer(), fetchMasterItemsForMatching()]);
      const workbookData = await parseSpreadsheetArrayBuffer(buffer, file.name);
      const activeRows = workbookData.sheets[workbookData.activeSheet] || [];

      if (activeRows.length === 0) {
        toast.error(t('stockIn.csvImport.noItemsMatch'));
        return;
      }

      setImportWorkbook(workbookData);
      const initialProjectId = formData.project_id || projects[0]?.id || '';
      setPreviewProjectId(initialProjectId);

      const count = applySheetToPreview(activeRows, { initialProjectId, filterZero: true });
      setPreviewSearch('');
      setIsImportPreviewOpen(true);
      if (count > 0) {
        toast.success(t('stockIn.toasts.csvParsed', { count }));
      }
    } catch (err) {
      console.error('Spreadsheet parsing error:', err);
      toast.error(t('stockIn.toasts.csvParseError'));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleChangeImportSheet = (nextSheetName) => {
    const nextRows = importWorkbook.sheets[nextSheetName] || [];
    setImportWorkbook((prev) => ({ ...prev, activeSheet: nextSheetName }));
    applySheetToPreview(nextRows, {
      initialProjectId: previewProjectId,
      filterZero: onlyPositiveFilter,
    });
  };

  const handleChangeParseMode = (nextMode) => {
    const activeRows = importWorkbook.sheets[importWorkbook.activeSheet] || [];
    setImportParseMode(nextMode);
    setMatchStatusFilter('all');

    if (nextMode === 'auto') {
      const autoResult = parseDopaStockRows(activeRows);
      setRawParsedCsvItems(autoResult.items);
      setCsvDetectedWarehouses(autoResult.detectedWarehouses);
      const targetProj = projects.find((p) => p.id === previewProjectId);
      const matchedWh = targetProj
        ? matchLocationToWarehouseColumn(targetProj.location, autoResult.detectedWarehouses)
        : null;
      const source = matchedWh || 'คงเหลือ';
      setSelectedQtySource(source);
      setPreviewItems(
        filterAndAggregateWarehouseItems(autoResult.items, source, {
          filterZeroQty: onlyPositiveFilter,
        })
      );
      return;
    }

    setPreviewItems(
      applyCustomMappingRows(activeRows, importHeaderRowIndex, importColumnMapping, onlyPositiveFilter)
    );
  };

  const handleChangeHeaderRowIndex = (nextHeaderIdx) => {
    const activeRows = importWorkbook.sheets[importWorkbook.activeSheet] || [];
    const headerInfo = buildHeadersForRow(activeRows, nextHeaderIdx);
    setImportHeaderRowIndex(headerInfo.headerRowIndex);
    setImportDetectedHeaders(headerInfo.headers);
    setImportColumnMapping(headerInfo.suggestedMapping);
    setPreviewItems(
      applyCustomMappingRows(
        activeRows,
        headerInfo.headerRowIndex,
        headerInfo.suggestedMapping,
        onlyPositiveFilter
      )
    );
  };

  const handleChangeColumnMapping = (fieldKey, colIndex) => {
    const activeRows = importWorkbook.sheets[importWorkbook.activeSheet] || [];
    const nextMapping = { ...importColumnMapping };
    if (colIndex === undefined || colIndex === null) delete nextMapping[fieldKey];
    else nextMapping[fieldKey] = colIndex;

    setImportColumnMapping(nextMapping);
    setPreviewItems(
      applyCustomMappingRows(activeRows, importHeaderRowIndex, nextMapping, onlyPositiveFilter)
    );
  };

  const handleLinkSimilarItem = (tempId, similarItem) => {
    setPreviewItems((prev) =>
      prev.map((row) =>
        row.tempId === tempId
          ? {
              ...row,
              item_id: similarItem.id,
              name: similarItem.name,
              sku: similarItem.sku || row.sku,
            }
          : row
      )
    );
  };

  const handlePreviewProjectChange = (newProjId) => {
    setPreviewProjectId(newProjId);
    if (importParseMode !== 'auto') return;
    const targetProj = projects.find((p) => p.id === newProjId);
    if (!targetProj || rawParsedCsvItems.length === 0) return;

    const matchedWh = matchLocationToWarehouseColumn(targetProj.location, csvDetectedWarehouses);
    if (matchedWh) {
      setSelectedQtySource(matchedWh);
      const aggregated = filterAndAggregateWarehouseItems(rawParsedCsvItems, matchedWh, {
        filterZeroQty: onlyPositiveFilter,
      });
      setPreviewItems(aggregated);
      toast.success(
        t('stockIn.toasts.filteredByLocation', {
          location: targetProj.location,
          count: aggregated.length,
        })
      );
    }
  };

  const handleChangeQtySource = (sourceName, filterZero = onlyPositiveFilter) => {
    setSelectedQtySource(sourceName);
    if (rawParsedCsvItems.length > 0) {
      setPreviewItems(
        filterAndAggregateWarehouseItems(rawParsedCsvItems, sourceName, {
          filterZeroQty: filterZero,
        })
      );
    }
  };

  const handleToggleOnlyPositive = () => {
    const nextVal = !onlyPositiveFilter;
    setOnlyPositiveFilter(nextVal);
    if (importParseMode === 'auto') {
      handleChangeQtySource(selectedQtySource, nextVal);
    } else {
      const activeRows = importWorkbook.sheets[importWorkbook.activeSheet] || [];
      setPreviewItems(
        applyCustomMappingRows(activeRows, importHeaderRowIndex, importColumnMapping, nextVal)
      );
    }
  };

  const handleDirectProjectChange = (newProjId) => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setFormData((prev) => ({ ...prev, project_id: newProjId }));

    if (rawParsedCsvItems.length > 0) {
      const targetProj = projects.find((p) => p.id === newProjId);
      if (targetProj) {
        const matchedWh = matchLocationToWarehouseColumn(targetProj.location, csvDetectedWarehouses);
        if (matchedWh) {
          const aggregated = filterAndAggregateWarehouseItems(rawParsedCsvItems, matchedWh, {
            filterZeroQty: true,
          });
          if (aggregated.length > 0) {
            setLineItems(aggregated);
            toast.success(
              t('stockIn.toasts.filteredByLocation', {
                location: targetProj.location,
                count: aggregated.length,
              })
            );
          }
        }
      }
    }
  };

  const annotatedPreview = useMemo(
    () => annotateItemsWithMasterMatch(previewItems, masterItemsForMatch),
    [previewItems, masterItemsForMatch]
  );

  const handleApplyPreviewToForm = () => {
    if (annotatedPreview.items.length === 0) return;
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setEditingOrderId(null);
    setSerialSubmitAttempted(false);
    setInStockClashMap(new Map());
    setIsFormFromCsv(true);
    setLineItems(
      annotatedPreview.items.map((item) => {
        const serials = extractItemSerials(item);
        return {
          ...item,
          serial_numbers: serials,
          serial_number: formatSerialsMultiline(serials),
        };
      })
    );
    setFormData((prev) => ({
      ...prev,
      project_id: previewProjectId || prev.project_id || projects[0]?.id || '',
    }));
    setIsImportPreviewOpen(false);
    setIsCreateDialogOpen(true);
    toast.success(
      t('stockIn.toasts.loadedIntoForm', { count: annotatedPreview.items.length })
    );
  };

  const handleDirectSubmitFromPreview = async () => {
    if (!previewProjectId) return toast.error(t('stockIn.toasts.selectWarehouseFirst'));
    if (annotatedPreview.items.length === 0) return toast.error(t('stockIn.toasts.noItemsSelected'));

    const normalizedPreviewItems = annotatedPreview.items.map((item) => {
      const serials = extractItemSerials(item);
      return {
        ...item,
        serial_numbers: serials,
        serial_number: formatSerialsMultiline(serials),
      };
    });

    setEditingOrderId(null);
    setFormData((prev) => ({ ...prev, project_id: previewProjectId }));
    setLineItems(normalizedPreviewItems);
    await executeStockInSubmission(previewProjectId, normalizedPreviewItems, {
      isCsvImport: true,
      status: STOCK_IN_STATUSES.COMPLETED,
      overrideEditingOrderId: null,
    });
  };

  const showClassifiedRpcError = (error, fallbackKey = 'stockIn.toasts.createFailed') => {
    const classified = classifyStockInRpcError(error);
    if (classified.category === 'idempotency_conflict') {
      manualSubmissionKeyRef.current = createManualIdempotencyKey();
    }
    if (classified.category === 'duplicate_serial') {
      toast.error(
        t('stockIn.serials.toastDuplicateSerial', {
          serials: (classified.serials || []).join(', ') || error?.message || '',
        })
      );
      return;
    }
    if (classified.category === 'serial_in_stock_conflict') {
      toast.error(
        t('stockIn.serials.toastInStockClash', {
          serials: (classified.serials || []).join(', ') || error?.message || '',
        })
      );
      return;
    }
    if (classified.category === 'serial_count_mismatch') {
      if (classified.count !== undefined && classified.quantity !== undefined) {
        toast.error(
          t('stockIn.serials.submitMismatchError', {
            count: classified.count,
            quantity: classified.quantity,
          })
        );
      } else {
        toast.error(t('stockIn.serials.toastCountMismatch'));
      }
      return;
    }
    const errorToastKeyMap = {
      duplicate_po: 'stockIn.toasts.duplicatePo',
      permission_denied: 'stockIn.toasts.permissionDenied',
      inactive_project: 'stockIn.toasts.inactiveProject',
      invalid_item: 'stockIn.toasts.invalidItem',
      idempotency_conflict: 'stockIn.toasts.idempotencyConflict',
      rpc_unavailable: 'stockIn.toasts.rpcUnavailable',
    };
    toast.error(t(errorToastKeyMap[classified.category] || fallbackKey));
  };

  const executeStockInSubmission = async (
    projectId,
    itemsToSubmit,
    {
      isCsvImport = false,
      status = STOCK_IN_STATUSES.COMPLETED,
      overrideEditingOrderId,
    } = {}
  ) => {
    if (submissionLockRef.current || isSubmitting) return false;

    if (!projectId) {
      toast.error(t('stockIn.toasts.selectWarehouseFirst'));
      return false;
    }

    const activeEditingOrderId =
      overrideEditingOrderId !== undefined ? overrideEditingOrderId : editingOrderId;
    const isDraftTarget = status === STOCK_IN_STATUSES.DRAFT;
    const validationMode = isDraftTarget ? 'draft' : 'submit';

    if (!isDraftTarget) {
      setSerialSubmitAttempted(true);
    }

    const preCheck = validateFormSerials(itemsToSubmit, { mode: validationMode });
    if (preCheck.duplicateSerials.length > 0) {
      toast.error(
        t('stockIn.serials.toastDuplicateSerial', {
          serials: preCheck.duplicateSerials.join(', '),
        })
      );
      return false;
    }
    if (preCheck.errors.some((e) => e.code === 'count_exceeds_quantity')) {
      toast.error(t('stockIn.serials.toastCountExceeds'));
      return false;
    }
    if (!isDraftTarget && preCheck.errors.some((e) => e.code === 'count_mismatch')) {
      toast.error(t('stockIn.serials.toastCountMismatch'));
      return false;
    }

    const payloadResult = buildStockInPayload(itemsToSubmit, {
      defaultUnit: t('common.defaultUnit', 'ชิ้น'),
    });

    if (!payloadResult.valid) {
      toast.error(
        payloadResult.errorCode === 'empty_items'
          ? t('stockIn.toasts.noItemsSelected')
          : t('stockIn.toasts.invalidItem')
      );
      return false;
    }

    const idempotencyKey = isCsvImport
      ? computeCsvIdempotencyKey({
          projectId,
          fileName: importFileMeta.name || importFileName,
          fileSize: importFileMeta.size,
          fileLastModified: importFileMeta.lastModified,
          qtySource: `${importWorkbook.activeSheet || 'default'}:${importParseMode === 'auto' ? selectedQtySource : 'custom'}:${status}`,
          items: payloadResult.items,
        })
      : manualSubmissionKeyRef.current || (manualSubmissionKeyRef.current = createManualIdempotencyKey());

    try {
      submissionLockRef.current = true;
      setIsSubmitting(true);

      if (preCheck.allUniqueSerials.length > 0) {
        const clashCheck = await checkExistingStockInSerialsViaRpc({
          supabaseClient: supabase,
          serialNumbers: preCheck.allUniqueSerials,
          excludeOrderId: activeEditingOrderId || null,
        });
        setInStockClashMap(clashCheck.clashMap);
        const fullCheck = validateFormSerials(itemsToSubmit, {
          mode: validationMode,
          existingInStockMap: clashCheck.clashMap,
        });
        if (fullCheck.clashingSerials.length > 0) {
          toast.error(
            t('stockIn.serials.toastInStockClash', {
              serials: fullCheck.clashingSerials.join(', '),
            })
          );
          return false;
        }
      }

      const result = activeEditingOrderId
        ? await updateStockInDraftViaRpc({
            supabaseClient: supabase,
            orderId: activeEditingOrderId,
            projectId,
            supplier: formData.supplier || null,
            poNumber: formData.po_number || null,
            notes: formData.notes || null,
            items: payloadResult.items,
            status,
            attachments,
          })
        : await submitStockInViaRpc({
            supabaseClient: supabase,
            projectId,
            supplier: formData.supplier || null,
            poNumber: formData.po_number || null,
            notes: formData.notes || null,
            items: payloadResult.items,
            idempotencyKey,
            status,
            attachments,
          });

      const hasIncompleteDraftWarning =
        isDraftTarget && preCheck.warnings.some((w) => w.code === 'incomplete_count');

      if (result.duplicate) {
        toast.success(t('stockIn.toasts.duplicateIgnored'));
      } else if (result.status === STOCK_IN_STATUSES.DRAFT) {
        if (hasIncompleteDraftWarning) {
          toast(t('stockIn.workflow.toasts.draftSavedIncompleteSerialWarning'), {
            duration: 6000,
            icon: <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />,
          });
        } else {
          toast.success(
            activeEditingOrderId
              ? t('stockIn.workflow.toasts.draftUpdated')
              : t('stockIn.workflow.toasts.draftSaved')
          );
        }
      } else if (result.status === STOCK_IN_STATUSES.PENDING_APPROVAL) {
        toast.success(t('stockIn.workflow.toasts.submittedForApproval'));
      } else {
        toast.success(t('stockIn.toasts.created'));
      }

      manualSubmissionKeyRef.current = createManualIdempotencyKey();
      setEditingOrderId(null);
      setSerialSubmitAttempted(false);
      setInStockClashMap(new Map());
      setIsFormFromCsv(false);
      setAttachments([]);
      setIsCreateDialogOpen(false);
      setIsImportPreviewOpen(false);
      fetchData();
      fetchMasterItemsForMatching();
      return true;
    } catch (error) {
      console.error('StockIn Submit Error:', error);
      showClassifiedRpcError(error, 'stockIn.toasts.createFailed');
      return false;
    } finally {
      submissionLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const fetchOrderItemsById = useCallback(async (orderId) => {
    let res = await supabase
      .from('stock_in_items')
      .select(
        '*, items!stock_in_items_item_id_fkey(id, name, model, unit, sku, source, vendor, category_id, image_url), stock_in_item_serials(id, serial_number, seq_no)'
      )
      .eq('order_id', orderId);

    if (res.error) {
      res = await supabase
        .from('stock_in_items')
        .select('*, items!item_id(id, name, model, unit, sku, source, vendor, category_id, image_url)')
        .eq('order_id', orderId);
    }

    if (res.error) throw res.error;
    return res.data || [];
  }, []);

  const viewOrderDetails = useCallback(
    async (order) => {
      try {
        const itemsList = await fetchOrderItemsById(order.id);
        setOrderDetails(itemsList);
        setSelectedOrder(order);
      } catch (error) {
        console.error('viewOrderDetails error:', error);
        toast.error(t('stockIn.toasts.loadDetailsFailed'));
      }
    },
    [fetchOrderItemsById, t]
  );

  useEffect(() => {
    if (!urlOrderIdParam) {
      handledDeepLinkIdRef.current = null;
      return;
    }
    if (handledDeepLinkIdRef.current === urlOrderIdParam) return;
    handledDeepLinkIdRef.current = urlOrderIdParam;

    let cancelled = false;
    const openDeepLinkedOrder = async () => {
      try {
        const existingOrder = orders.find((o) => o.id === urlOrderIdParam);
        let targetOrder = existingOrder || null;

        if (!targetOrder) {
          const { data, error } = await supabase
            .from('stock_in_orders')
            .select(
              '*, projects(id, name, project_code, location, description), profiles!created_by(full_name)'
            )
            .eq('id', urlOrderIdParam)
            .maybeSingle();
          if (error) throw error;
          if (data) {
            targetOrder = {
              ...data,
              attachment_urls: normalizeAttachmentsPayload(data.attachment_urls || []),
            };
          }
        }

        if (!cancelled && targetOrder) {
          await viewOrderDetails(targetOrder);
        }
      } catch (error) {
        console.error('openDeepLinkedOrder error:', error);
      } finally {
        if (!cancelled) {
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              next.delete('id');
              return next;
            },
            { replace: true }
          );
        }
      }
    };

    openDeepLinkedOrder();
    return () => {
      cancelled = true;
    };
  }, [urlOrderIdParam, orders, viewOrderDetails, setSearchParams]);

  const handleOpenEditDraft = async (order, preloadedItems = null) => {
    if (!order || order.status !== STOCK_IN_STATUSES.DRAFT) return;
    try {
      const itemsList = preloadedItems || (await fetchOrderItemsById(order.id));
      const mappedRows =
        itemsList.length > 0
          ? itemsList.map((item, idx) => {
              const serials = extractItemSerials(item);
              const itemName = item.items?.name || item.notes || '';
              return {
                tempId: `${item.id || idx}-${Date.now()}-${Math.random()}`,
                item_id: item.item_id || item.items?.id || null,
                no: idx + 1,
                item_type: item.item_type || (item.parent_sku ? 'CHILD' : 'PARENT'),
                sku: item.items?.sku || '',
                parent_sku: item.parent_sku || '',
                name: itemName,
                model: item.model || item.items?.model || '',
                unit: item.items?.unit || '',
                source: normalizeMasterText(item.items?.source),
                vendor: normalizeMasterText(item.items?.vendor),
                category_id: item.items?.category_id || '',
                image_url: normalizeMasterText(item.items?.image_url),
                quantity: Number(item.quantity) || 1,
                serial_number: formatSerialsMultiline(serials),
                serial_numbers: serials,
                part_number: item.part_number || '',
                notes: item.notes && item.notes !== itemName ? item.notes : '',
              };
            })
          : [createEmptyRow()];

      setSelectedOrder(null);
      manualSubmissionKeyRef.current = createManualIdempotencyKey();
      setEditingOrderId(order.id);
      setSerialSubmitAttempted(false);
      setInStockClashMap(new Map());
      setIsFormFromCsv(false);
      setFormData({
        project_id: order.project_id || order.projects?.id || '',
        supplier: order.supplier || '',
        po_number: order.po_number || '',
        notes: order.notes || '',
      });
      setAttachments(normalizeAttachmentsPayload(order.attachment_urls || []));
      setLineItems(mappedRows);
      setIsCreateDialogOpen(true);
      if (masterItemsForMatch.length === 0) {
        fetchMasterItemsForMatching();
      }
    } catch (error) {
      console.error('handleOpenEditDraft error:', error);
      toast.error(t('stockIn.toasts.loadDetailsFailed'));
    }
  };

  const validateExistingOrderSerialsBeforeTransition = async (orderId) => {
    const itemsList =
      selectedOrder?.id === orderId && orderDetails.length > 0
        ? orderDetails
        : await fetchOrderItemsById(orderId);

    const preCheck = validateFormSerials(itemsList, { mode: 'submit' });
    if (preCheck.duplicateSerials.length > 0) {
      toast.error(
        t('stockIn.serials.toastDuplicateSerial', {
          serials: preCheck.duplicateSerials.join(', '),
        })
      );
      return false;
    }
    if (preCheck.errors.some((e) => e.code === 'count_mismatch' || e.code === 'count_exceeds_quantity')) {
      toast.error(t('stockIn.serials.toastCountMismatch'));
      return false;
    }
    if (preCheck.allUniqueSerials.length > 0) {
      const clashCheck = await checkExistingStockInSerialsViaRpc({
        supabaseClient: supabase,
        serialNumbers: preCheck.allUniqueSerials,
        excludeOrderId: orderId,
      });
      if (clashCheck.clashes.length > 0) {
        toast.error(
          t('stockIn.serials.toastInStockClash', {
            serials: clashCheck.clashes.map((c) => c.serial_number).join(', '),
          })
        );
        return false;
      }
    }
    return true;
  };

  const handleSubmitDraftForApproval = async (orderId) => {
    try {
      setWorkflowBusy(true);
      const ok = await validateExistingOrderSerialsBeforeTransition(orderId);
      if (!ok) return;

      await submitStockInForApprovalViaRpc({ supabaseClient: supabase, orderId });
      toast.success(t('stockIn.workflow.toasts.submittedForApproval'));
      setSelectedOrder((prev) =>
        prev?.id === orderId ? { ...prev, status: STOCK_IN_STATUSES.PENDING_APPROVAL } : prev
      );
      await fetchOrders();
    } catch (error) {
      console.error('submit_stock_in_for_approval error:', error);
      showClassifiedRpcError(error, 'stockIn.workflow.toasts.actionFailed');
    } finally {
      setWorkflowBusy(false);
    }
  };

  const handleApproveOrder = async (orderId) => {
    try {
      setWorkflowBusy(true);
      const ok = await validateExistingOrderSerialsBeforeTransition(orderId);
      if (!ok) return;

      await approveStockInOrderViaRpc({ supabaseClient: supabase, orderId });
      toast.success(t('stockIn.workflow.toasts.approved'));
      setSelectedOrder((prev) =>
        prev?.id === orderId
          ? {
              ...prev,
              status: STOCK_IN_STATUSES.COMPLETED,
              approved_at: new Date().toISOString(),
            }
          : prev
      );
      await fetchOrders();
    } catch (error) {
      console.error('approve_stock_in_order error:', error);
      showClassifiedRpcError(error, 'stockIn.workflow.toasts.actionFailed');
    } finally {
      setWorkflowBusy(false);
    }
  };

  const handleRejectOrder = async (orderId, reason) => {
    try {
      setWorkflowBusy(true);
      await rejectStockInOrderViaRpc({ supabaseClient: supabase, orderId, reason });
      toast.success(t('stockIn.workflow.toasts.rejected'));
      setSelectedOrder((prev) =>
        prev?.id === orderId
          ? {
              ...prev,
              status: STOCK_IN_STATUSES.REJECTED,
              rejection_reason: reason?.trim() || null,
            }
          : prev
      );
      await fetchOrders();
    } catch (error) {
      console.error('reject_stock_in_order error:', error);
      toast.error(error.message || t('stockIn.workflow.toasts.actionFailed'));
    } finally {
      setWorkflowBusy(false);
    }
  };

  const handlePrintReceiptPdf = async (order, preloadedItems = null) => {
    if (!order?.id) return;
    try {
      setPrintingOrderId(order.id);
      const profileIds = Array.from(
        new Set([order.created_by, order.approved_by].filter(Boolean))
      );

      const [itemsList, profilesRes, approverRes, reactPdfMod, receiptPdfMod] = await Promise.all([
        preloadedItems ? Promise.resolve(preloadedItems) : fetchOrderItemsById(order.id),
        profileIds.length > 0
          ? supabase
              .from('profiles')
              .select('id, full_name, position, signature_url')
              .in('id', profileIds)
          : Promise.resolve({ data: [] }),
        supabase.rpc('resolve_stock_in_approver', {
          p_project_id: order.project_id || order.projects?.id || null,
        }),
        import('@react-pdf/renderer'),
        import('@/lib/stockInReceiptPdf'),
      ]);

      const profileById = new Map((profilesRes?.data || []).map((row) => [row.id, row]));
      const recorderProfile = order.created_by ? profileById.get(order.created_by) : null;
      const approverProfile = order.approved_by ? profileById.get(order.approved_by) : null;

      const assignedApprover = !approverRes?.error && approverRes?.data
        ? resolveAssignedStockInApprover({
            projectId: order.project_id || order.projects?.id || null,
            rpcResolved: approverRes.data,
          })
        : resolveAssignedStockInApprover({
            projectId: order.project_id || order.projects?.id || null,
            approverConfigs,
          });

      const enrichedOrder = {
        ...order,
        profiles: recorderProfile
          ? {
              ...order.profiles,
              id: recorderProfile.id,
              full_name: recorderProfile.full_name || order.profiles?.full_name,
              position: recorderProfile.position || null,
              signature_url: recorderProfile.signature_url || null,
            }
          : order.profiles,
        approver: approverProfile
          ? {
              id: approverProfile.id,
              full_name: approverProfile.full_name || order.approved_by_name,
              position: approverProfile.position || null,
              signature_url: approverProfile.signature_url || null,
            }
          : order.approver || null,
      };

      const { pdf } = reactPdfMod;
      const { StockInReceiptPDF } = receiptPdfMod;
      const blob = await pdf(
        <StockInReceiptPDF
          order={enrichedOrder}
          items={itemsList}
          viewerProfile={profile}
          assignedApprover={assignedApprover}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `StockIn_Receipt_${String(order.id).slice(0, 8).toUpperCase()}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast.success(t('stockIn.workflow.toasts.pdfGenerated'));
    } catch (error) {
      console.error('Stock-In PDF export error:', error);
      toast.error(t('stockIn.workflow.toasts.pdfFailed'));
    } finally {
      setPrintingOrderId(null);
    }
  };

  const isStockInAdmin = Boolean(isSuperAdmin || can('settings.update'));
  const selectedOrderApprover = useMemo(
    () =>
      selectedOrder
        ? resolveAssignedStockInApprover({
            projectId: selectedOrder.project_id || selectedOrder.projects?.id || null,
            approverConfigs,
          })
        : null,
    [selectedOrder, approverConfigs]
  );
  const canApproveOrders = canUserApproveStockIn({
    userEmail: user?.email,
    isAdmin: isStockInAdmin,
    assignedApprover: selectedOrderApprover,
  });
  const canRejectSelectedOrder =
    can('stock_in.cancel') ||
    canApproveOrders ||
    (selectedOrder?.status === STOCK_IN_STATUSES.DRAFT && selectedOrder?.created_by === user?.id);
  const canSubmitSelectedDraft = can('stock_in.create') || canApproveOrders;
  const canEditDraftOrder = (order) =>
    Boolean(
      order?.status === STOCK_IN_STATUSES.DRAFT &&
        (can('stock_in.create') ||
          can('stock_in.update') ||
          isStockInAdmin ||
          order?.created_by === user?.id)
    );

  const hasActiveFilters =
    Boolean(debouncedSearch.trim()) || warehouseFilter !== 'all' || statusFilter !== 'all';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ArrowDownToLine className="w-7 h-7 text-emerald-600 dark:text-emerald-400" />
            <span>{t('stockIn.title', 'Stock Receipts')}</span>
          </h1>
          <p className="text-muted-foreground mt-2">
            {t('stockIn.subtitle', 'History and records of incoming project materials')}
          </p>
        </div>

        {can('stock_in.create') && (
          <div className="flex items-center gap-2.5">
            <input
              type="file"
              ref={fileInputRef}
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={handleCsvFileUpload}
            />
            <Button
              variant="outline"
              className="h-9 px-3 rounded-lg font-semibold text-xs border-border hover:bg-muted text-foreground gap-1.5 cursor-pointer shadow-2xs"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-4 h-4" />
              <span>{t('stockIn.importCsv', 'Import CSV / Excel')}</span>
            </Button>

            <Button
              className="h-9 px-4 rounded-lg font-semibold text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs flex items-center gap-2 cursor-pointer shrink-0"
              onClick={handleOpenCreateDialog}
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{t('stockIn.directStockIn', 'Receive Stock')}</span>
            </Button>
          </div>
        )}
      </div>

      {/* Search, Warehouse & Status Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 flex-wrap">
          <div className="relative flex-1 min-w-[220px] max-w-lg">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              aria-label={t('stockIn.searchPlaceholder', 'ค้นหา SKU, ชื่อพัสดุ, ผู้รับ, เลขที่ใบรับเข้า...')}
              placeholder={t('stockIn.searchPlaceholder', 'ค้นหา SKU, ชื่อพัสดุ, ผู้รับ, เลขที่ใบรับเข้า...')}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="pl-8 pr-8 h-9 text-xs rounded-lg bg-background border-border shadow-2xs focus-visible:ring-1"
            />
            {searchInput && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer transition-colors"
                title={t('stockIn.clearSearch', 'ล้างคำค้นหา')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="w-full sm:w-52 shrink-0">
            <select
              id="warehouse-filter-select"
              aria-label={t('stockIn.destinationWarehouse', 'คลังสินค้าปลายทาง')}
              value={warehouseFilter}
              onChange={(e) => {
                setWarehouseFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-9 px-3 text-xs rounded-lg bg-background border border-border text-foreground shadow-2xs focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="all">{t('stockIn.allWarehouses', 'คลังทั้งหมด')}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.project_code ? `[${p.project_code}] ` : ''}
                  {getStockInWarehouseName(p) || '-'}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full sm:w-44 shrink-0">
            <select
              id="status-filter-select"
              aria-label={t('stockIn.status')}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-9 px-3 text-xs rounded-lg bg-background border border-border text-foreground shadow-2xs focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="all">{t('stockIn.workflow.allStatuses')}</option>
              <option value={STOCK_IN_STATUSES.PENDING_APPROVAL}>
                {t('stockIn.workflow.status.pending_approval')}
              </option>
              <option value={STOCK_IN_STATUSES.DRAFT}>{t('stockIn.workflow.status.draft')}</option>
              <option value={STOCK_IN_STATUSES.COMPLETED}>
                {t('stockIn.workflow.status.completed')}
              </option>
              <option value={STOCK_IN_STATUSES.REJECTED}>
                {t('stockIn.workflow.status.rejected')}
              </option>
            </select>
          </div>

          {(searchInput || warehouseFilter !== 'all' || statusFilter !== 'all') && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetFilters}
              className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground rounded-lg gap-1.5 cursor-pointer shrink-0"
              title={t('common.reset', 'รีเซ็ต')}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t('common.reset', 'รีเซ็ต')}</span>
            </Button>
          )}
        </div>

        {hasActiveFilters && (
          <div className="text-xs text-muted-foreground shrink-0 flex items-center gap-1.5 font-medium">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>{t('stockIn.showingResults', { count: totalCount, defaultValue: `พบ ${totalCount} รายการ` })}</span>
          </div>
        )}
      </div>

      {/* Main Orders Table + Pagination */}
      {fetchError && !loading ? (
        <DataStateBanner
          state="error"
          title={t('common.errorLoadData', 'Failed to load data')}
          description={fetchError.message || undefined}
          onRetry={fetchOrders}
        />
      ) : loading ? (
        <DataStateBanner state="loading" skeletonRows={6} />
      ) : (
        <StockInTable
          orders={orders}
          loading={loading}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={handleResetFilters}
          onViewOrder={viewOrderDetails}
          onEditDraft={handleOpenEditDraft}
          canEditDraftOrder={canEditDraftOrder}
          onPrintPdf={(order) => handlePrintReceiptPdf(order)}
          printingOrderId={printingOrderId}
          currentPage={currentPage}
          totalPages={totalPages}
          totalCount={totalCount}
          onPageChange={setCurrentPage}
        />
      )}

      {/* Interactive CSV / Excel Import & Dry-Run Preview Modal */}
      <StockInImportPreviewModal
        open={isImportPreviewOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && isSubmitting) return;
          setIsImportPreviewOpen(nextOpen);
        }}
        importFileName={importFileName}
        importEncoding={importWorkbook.encoding}
        sheetNames={importWorkbook.sheetNames}
        activeSheet={importWorkbook.activeSheet}
        onChangeSheet={handleChangeImportSheet}
        parseMode={importParseMode}
        onChangeParseMode={handleChangeParseMode}
        rawSheetRows={importWorkbook.sheets[importWorkbook.activeSheet] || []}
        headerRowIndex={importHeaderRowIndex}
        onChangeHeaderRowIndex={handleChangeHeaderRowIndex}
        detectedHeaders={importDetectedHeaders}
        columnMapping={importColumnMapping}
        onChangeColumnMapping={handleChangeColumnMapping}
        projects={projects}
        previewProjectId={previewProjectId}
        onChangePreviewProject={handlePreviewProjectChange}
        csvDetectedWarehouses={csvDetectedWarehouses}
        selectedQtySource={selectedQtySource}
        onChangeQtySource={handleChangeQtySource}
        onlyPositiveFilter={onlyPositiveFilter}
        onToggleOnlyPositive={handleToggleOnlyPositive}
        previewItems={annotatedPreview.items}
        matchSummary={annotatedPreview.summary}
        masterItemsLoading={masterItemsLoading}
        matchStatusFilter={matchStatusFilter}
        onChangeMatchStatusFilter={setMatchStatusFilter}
        previewSearch={previewSearch}
        onChangePreviewSearch={setPreviewSearch}
        onRemovePreviewItem={(tempId) =>
          setPreviewItems((prev) => prev.filter((item) => item.tempId !== tempId))
        }
        onLinkSimilarItem={handleLinkSimilarItem}
        onApplyToForm={handleApplyPreviewToForm}
        onDirectSubmit={handleDirectSubmitFromPreview}
        isSubmitting={isSubmitting}
      />

      {/* Direct Receipt Create Modal (with R2 Attachments & Draft/Approval Workflow) */}
      <StockInCreateModal
        open={isCreateDialogOpen}
        onOpenChange={handleCreateDialogOpenChange}
        editingOrderId={editingOrderId}
        projects={projects}
        categories={categories}
        masterItems={masterItemsForMatch}
        masterItemsLoading={masterItemsLoading}
        formData={formData}
        onChangeFormField={handleChangeFormField}
        onChangeProject={handleDirectProjectChange}
        csvDetectedWarehouses={csvDetectedWarehouses}
        onQuickFilterAllWarehouses={() => {
          const allAgg = filterAndAggregateWarehouseItems(rawParsedCsvItems, 'คงเหลือ', {
            filterZeroQty: false,
          });
          setLineItems(allAgg);
          toast.success(t('stockIn.qtySourceTotal'));
        }}
        onQuickFilterWarehouse={(wh) => {
          const whAgg = filterAndAggregateWarehouseItems(rawParsedCsvItems, wh, {
            filterZeroQty: true,
          });
          setLineItems(whAgg);
          toast.success(`${wh}: ${whAgg.length}`);
        }}
        onDownloadCsvTemplate={handleDownloadCsvTemplate}
        onTriggerFileImport={() => fileInputRef.current?.click()}
        attachments={attachments}
        isUploadingAttachment={isUploadingAttachment}
        onUploadAttachments={handleUploadAttachments}
        onRemoveAttachment={handleRemoveAttachment}
        lineItems={lineItems}
        onAddLineItem={handleAddLineItem}
        onRemoveLineItem={handleRemoveLineItem}
        onUpdateLineItem={handleUpdateLineItem}
        onSelectMasterItem={handleSelectMasterItem}
        onUnlinkMasterItem={handleUnlinkMasterItem}
        uploadingItemImageRowId={uploadingItemImageRowId}
        onUploadLineItemImage={handleUploadLineItemImage}
        inStockClashMap={inStockClashMap}
        checkingSerials={checkingSerials}
        serialSubmitAttempted={serialSubmitAttempted}
        isSubmitting={isSubmitting}
        onSubmitWithStatus={(targetStatus) =>
          executeStockInSubmission(formData.project_id, lineItems, {
            isCsvImport: isFormFromCsv,
            status: targetStatus,
          })
        }
      />

      {/* Receipt Details, Attachments, Approval Actions & PDF Print Modal */}
      <StockInOrderDetailModal
        selectedOrder={selectedOrder}
        orderDetails={orderDetails}
        onClose={() => setSelectedOrder(null)}
        canApprove={canApproveOrders}
        canReject={canRejectSelectedOrder}
        canSubmitDraft={canSubmitSelectedDraft}
        canEditDraft={canEditDraftOrder(selectedOrder)}
        workflowBusy={workflowBusy}
        onEditDraft={handleOpenEditDraft}
        onSubmitDraftForApproval={handleSubmitDraftForApproval}
        onApproveOrder={handleApproveOrder}
        onRejectOrder={handleRejectOrder}
        onPrintPdf={(order, itemsList) => handlePrintReceiptPdf(order, itemsList)}
        isPrintingPdf={Boolean(selectedOrder && printingOrderId === selectedOrder.id)}
      />
    </div>
  );
};

export default StockIn;

import { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import {
  ArrowDownToLine, Download, Upload, Plus, Trash2, Check,
  RefreshCw, Building2, Search, X, RotateCcw, SearchX,
  ChevronLeft, ChevronRight,
  SlidersHorizontal, BarChart3, CornerDownRight
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import toast from 'react-hot-toast';

import {
  parseDopaStockRows,
  matchLocationToWarehouseColumn,
  filterAndAggregateWarehouseItems
} from '@/lib/stock-in-parser';
import {
  annotateItemsWithMasterMatch,
  buildHeadersForRow,
  parseSheetWithAutoOrMapping,
  parseSpreadsheetArrayBuffer,
  parseStockRowsWithMapping,
} from '@/lib/stockInImport';
import { ProjectLocationSelector } from '@/components/common/ProjectLocationSelector';
import { useTranslation } from '@/i18n';
import { formatI18nDate } from '@/lib/i18n-format';
import { filterStockInOrders } from '@/lib/stockInSearch';
import { StockInOrderDetailModal } from '@/components/stockin/StockInOrderDetailModal';
import { StockInImportPreviewModal } from '@/components/stockin/StockInImportPreviewModal';
import {
  buildStockInPayload,
  classifyStockInRpcError,
  computeCsvIdempotencyKey,
  createManualIdempotencyKey,
  submitStockInViaRpc,
} from '@/lib/stockInSubmission';

const StockIn = () => {
  const { can } = useAuth();
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  // URL Query Sync & Search States
  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(searchParams.get('search') || '');
  const [warehouseFilter, setWarehouseFilter] = useState(searchParams.get('warehouse') || 'all');
  const [currentPage, setCurrentPage] = useState(
    Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1)
  );
  const [pageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  
  const [projects, setProjects] = useState([]);
  
  // Create Modal State
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [formData, setFormData] = useState({ project_id: '' });
  const [lineItems, setLineItems] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const manualSubmissionKeyRef = useRef(createManualIdempotencyKey());
  const submissionLockRef = useRef(false);
  
  // Master Raw Parsed Items from CSV (to allow dynamic warehouse re-filtering anytime)
  const [rawParsedCsvItems, setRawParsedCsvItems] = useState([]);
  const [csvDetectedWarehouses, setCsvDetectedWarehouses] = useState([]);

  // File Input Ref for CSV Upload
  const fileInputRef = useRef(null);

  // Interactive CSV / Excel Preview Modal State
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

  // Details Dialog State
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [orderDetails, setOrderDetails] = useState([]);

  // 300ms debounce for search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchMasterItemsForMatching = useCallback(async () => {
    try {
      setMasterItemsLoading(true);
      const { data, error } = await supabase
        .from('items')
        .select('id, name, sku, model, unit');
      if (error) throw error;
      setMasterItemsForMatch(data || []);
    } catch (err) {
      console.error('Error loading master items for dry-run match:', err);
    } finally {
      setMasterItemsLoading(false);
    }
  }, []);

  // Sync state to URL search params
  useEffect(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (debouncedSearch.trim()) next.set('search', debouncedSearch.trim());
        else next.delete('search');

        if (warehouseFilter && warehouseFilter !== 'all') next.set('warehouse', warehouseFilter);
        else next.delete('warehouse');

        if (currentPage > 1) next.set('page', String(currentPage));
        else next.delete('page');

        return next;
      },
      { replace: true }
    );
  }, [debouncedSearch, warehouseFilter, currentPage, setSearchParams]);

  useEffect(() => {
    fetchMasterData();
  }, []);

  const fetchMasterData = async () => {
    try {
      const { data, error } = await supabase
        .from('projects')
        .select('id, name, project_code, location, description')
        .eq('status', 'active')
        .order('name');
      if (error) throw error;
      setProjects(data || []);
    } catch (err) {
      console.error('Error loading master data:', err);
    }
  };

  const fetchOrders = useCallback(async () => {
    try {
      setLoading(true);
      const targetProject = warehouseFilter !== 'all' ? warehouseFilter : null;
      const offset = (currentPage - 1) * pageSize;

      // 1. Primary: Dedicated RPC (with GIN Trigram indexes & EXISTS subqueries)
      const { data: rpcData, error: rpcError } = await supabase.rpc('search_stock_in_orders', {
        p_search: debouncedSearch.trim() || null,
        p_project_id: targetProject,
        p_limit: pageSize,
        p_offset: offset,
      });

      if (!rpcError && Array.isArray(rpcData)) {
        const formatted = rpcData.map((row) => ({
          id: row.id,
          project_id: row.project_id,
          supplier: row.supplier,
          po_number: row.po_number,
          notes: row.notes,
          received_date: row.received_date,
          created_by: row.created_by,
          created_at: row.created_at,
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
        }));

        setOrders(formatted);
        const total = rpcData.length > 0 ? Number(rpcData[0].total_count || 0) : 0;
        setTotalCount(total);
        return;
      }

      // 2. Resilient Client Fallback: If RPC not deployed yet, query table and filter client-side
      let query = supabase
        .from('stock_in_orders')
        .select('*, projects(id, name, project_code, location, description), profiles(full_name), stock_in_items(id, name, sku, model, serial_number, part_number, items(id, name, sku, model, description))')
        .order('created_at', { ascending: false });

      if (targetProject) {
        query = query.eq('project_id', targetProject);
      }

      const { data: fallbackData, error: fallbackError } = await query.limit(200);
      if (fallbackError && fallbackError.code !== '42P01') throw fallbackError;

      const allOrders = fallbackData || [];
      const filtered = filterStockInOrders(allOrders, {
        search: debouncedSearch,
        projectId: targetProject,
      });

      setTotalCount(filtered.length);
      setOrders(filtered.slice(offset, offset + pageSize));
    } catch (error) {
      console.error('fetchOrders error:', error);
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, warehouseFilter, currentPage, pageSize]);

  // Fetch orders on filter / search / pagination changes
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
    setCurrentPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const handleOpenCreateDialog = () => {
    const defaultProjId = projects[0]?.id || '';
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setIsFormFromCsv(false);
    setFormData({ project_id: defaultProjId });
    setLineItems([createEmptyRow()]);
    setIsCreateDialogOpen(true);
  };

  const createEmptyRow = (item_type = 'PARENT', parent_sku = '') => ({
    tempId: Date.now() + Math.random(),
    no: null,
    item_type: item_type,
    sku: '',
    parent_sku: parent_sku,
    name: '',
    model: '',
    quantity: 1,
    serial_number: '',
    part_number: '',
    notes: ''
  });

  const handleAddLineItem = (item_type = 'PARENT', parent_sku = '') => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setLineItems(prev => [...prev, createEmptyRow(item_type, parent_sku)]);
  };

  const handleRemoveLineItem = (tempId) => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setLineItems(prev => prev.filter(item => item.tempId !== tempId));
  };

  const handleUpdateLineItem = (tempId, field, value) => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setLineItems(prev => prev.map(row => {
      if (row.tempId !== tempId) return row;
      if (field === 'quantity') {
        const parsed = parseInt(value, 10);
        return { ...row, quantity: isNaN(parsed) ? '' : parsed };
      }
      return { ...row, [field]: value };
    }));
  };

  // Download CSV Template with DOPA+USO Standard Format (UTF-8 BOM \uFEFF)
  const handleDownloadCsvTemplate = () => {
    const bom = '\uFEFF';
    const csvContent = bom + 
      `ลำดับ,Part No.,,รายการ,รุ่น/ยี่ห้อ,คลัง Factory C,คลัง EMS (SAP),เบิกใช้งาน,คงเหลือ,หมายเหตุ\n` +
      `1,,PARENT,ตู้ชุดDMO-GW+ขาตั้ง (ตั้งนอกอาคาร), -,7,,,7,ส่งมอบกรมการปกครอง DMO\n` +
      `,,CHILD,    - Support ขายึด SC-489 (2ชุด/1ตู้), -,3,,,3,\n` +
      `,,CHILD,    - Lightning_arrestor NF-NF,Comsolution,5,,,5,\n` +
      `1,30207-0024-04412,,สายอากาศ SC-488-HF1LDF(D00),Sinclar/Base,,6,,6,\n` +
      `2,30207-0024-01779,,สายอากาศ Yagi 406-SF1SNF (ABK),Sinclar/Fixed,10,5,,15,\n` +
      `3,30207-0024-01903,,CellFlex cable 1/2" (500m.),Comsolution,2317,1000,,3317,2317 อยู่โรงสีรอขอย้ายเข้า EMS\n`;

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

  const applyCustomMappingRows = (sheetRows, headerIdx, mapping, filterZero) => {
    const { items: mappedItems } = parseStockRowsWithMapping(sheetRows, {
      headerRowIndex: headerIdx,
      mapping,
    });
    return filterZero ? mappedItems.filter((item) => (parseInt(item.quantity, 10) || 0) > 0) : mappedItems;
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
      const [buffer] = await Promise.all([
        file.arrayBuffer(),
        fetchMasterItemsForMatching(),
      ]);

      const workbookData = await parseSpreadsheetArrayBuffer(buffer, file.name);
      const activeRows = workbookData.sheets[workbookData.activeSheet] || [];

      if (activeRows.length === 0) {
        toast.error(t('stockIn.csvImport.noItemsMatch'));
        return;
      }

      setImportWorkbook(workbookData);

      const initialProjectId = formData.project_id || projects[0]?.id || '';
      setPreviewProjectId(initialProjectId);

      const count = applySheetToPreview(activeRows, {
        initialProjectId,
        filterZero: true,
      });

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

    const mapped = applyCustomMappingRows(
      activeRows,
      importHeaderRowIndex,
      importColumnMapping,
      onlyPositiveFilter
    );
    setPreviewItems(mapped);
  };

  const handleChangeHeaderRowIndex = (nextHeaderIdx) => {
    const activeRows = importWorkbook.sheets[importWorkbook.activeSheet] || [];
    const headerInfo = buildHeadersForRow(activeRows, nextHeaderIdx);
    setImportHeaderRowIndex(headerInfo.headerRowIndex);
    setImportDetectedHeaders(headerInfo.headers);
    setImportColumnMapping(headerInfo.suggestedMapping);
    const mapped = applyCustomMappingRows(
      activeRows,
      headerInfo.headerRowIndex,
      headerInfo.suggestedMapping,
      onlyPositiveFilter
    );
    setPreviewItems(mapped);
  };

  const handleChangeColumnMapping = (fieldKey, colIndex) => {
    const activeRows = importWorkbook.sheets[importWorkbook.activeSheet] || [];
    const nextMapping = { ...importColumnMapping };
    if (colIndex === undefined || colIndex === null) {
      delete nextMapping[fieldKey];
    } else {
      nextMapping[fieldKey] = colIndex;
    }
    setImportColumnMapping(nextMapping);
    const mapped = applyCustomMappingRows(
      activeRows,
      importHeaderRowIndex,
      nextMapping,
      onlyPositiveFilter
    );
    setPreviewItems(mapped);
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
    const targetProj = projects.find(p => p.id === newProjId);
    if (!targetProj || rawParsedCsvItems.length === 0) return;

    const matchedWh = matchLocationToWarehouseColumn(targetProj.location, csvDetectedWarehouses);
    if (matchedWh) {
      setSelectedQtySource(matchedWh);
      const aggregated = filterAndAggregateWarehouseItems(rawParsedCsvItems, matchedWh, { filterZeroQty: onlyPositiveFilter });
      setPreviewItems(aggregated);
      toast.success(`Filtered by [${targetProj.location}]: ${aggregated.length} item(s) found`);
    }
  };

  const handleChangeQtySource = (sourceName, filterZero = onlyPositiveFilter) => {
    setSelectedQtySource(sourceName);
    if (rawParsedCsvItems.length > 0) {
      const aggregated = filterAndAggregateWarehouseItems(rawParsedCsvItems, sourceName, { filterZeroQty: filterZero });
      setPreviewItems(aggregated);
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

  // Handle Project Location change in Direct Creation Modal -> Auto re-filter lineItems if CSV data is present
  const handleDirectProjectChange = (newProjId) => {
    manualSubmissionKeyRef.current = createManualIdempotencyKey();
    setFormData(prev => ({ ...prev, project_id: newProjId }));
    
    if (rawParsedCsvItems.length > 0) {
      const targetProj = projects.find(p => p.id === newProjId);
      if (targetProj) {
        const matchedWh = matchLocationToWarehouseColumn(targetProj.location, csvDetectedWarehouses);
        if (matchedWh) {
          const aggregated = filterAndAggregateWarehouseItems(rawParsedCsvItems, matchedWh, { filterZeroQty: true });
          if (aggregated.length > 0) {
            setLineItems(aggregated);
            toast.success(`Updated items for [${targetProj.location}]: ${aggregated.length} item(s)`);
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
    setIsFormFromCsv(true);
    setLineItems(annotatedPreview.items);
    setFormData(prev => ({ ...prev, project_id: previewProjectId || prev.project_id || projects[0]?.id || '' }));
    setIsImportPreviewOpen(false);
    setIsCreateDialogOpen(true);
    toast.success(`Loaded ${annotatedPreview.items.length} item(s) into the form`);
  };

  const handleDirectSubmitFromPreview = async () => {
    if (!previewProjectId) {
      return toast.error(t('stockIn.toasts.selectWarehouseFirst'));
    }
    if (annotatedPreview.items.length === 0) {
      return toast.error(t('stockIn.toasts.noItemsSelected'));
    }

    setFormData(prev => ({ ...prev, project_id: previewProjectId }));
    setLineItems(annotatedPreview.items);
    await executeStockInSubmission(previewProjectId, annotatedPreview.items, { isCsvImport: true });
  };

  const executeStockInSubmission = async (projectId, itemsToSubmit, { isCsvImport = false } = {}) => {
    if (submissionLockRef.current || isSubmitting) return false;

    if (!projectId) {
      toast.error(t('stockIn.toasts.selectWarehouseFirst'));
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
          qtySource: `${importWorkbook.activeSheet || 'default'}:${importParseMode === 'auto' ? selectedQtySource : 'custom'}`,
          items: payloadResult.items,
        })
      : manualSubmissionKeyRef.current || (manualSubmissionKeyRef.current = createManualIdempotencyKey());

    try {
      submissionLockRef.current = true;
      setIsSubmitting(true);

      const result = await submitStockInViaRpc({
        supabaseClient: supabase,
        projectId,
        supplier: formData.supplier || null,
        poNumber: formData.po_number || null,
        notes: formData.notes || null,
        items: payloadResult.items,
        idempotencyKey,
      });

      if (result.duplicate) {
        toast.success(t('stockIn.toasts.duplicateIgnored'));
      } else {
        toast.success(t('stockIn.toasts.created'));
      }

      manualSubmissionKeyRef.current = createManualIdempotencyKey();
      setIsFormFromCsv(false);
      setIsCreateDialogOpen(false);
      setIsImportPreviewOpen(false);
      fetchData();
      return true;
    } catch (error) {
      console.error('StockIn Submit Error:', error);
      const { category } = classifyStockInRpcError(error);
      if (category === 'idempotency_conflict') {
        manualSubmissionKeyRef.current = createManualIdempotencyKey();
      }
      const errorToastKeyMap = {
        duplicate_po: 'stockIn.toasts.duplicatePo',
        permission_denied: 'stockIn.toasts.permissionDenied',
        inactive_project: 'stockIn.toasts.inactiveProject',
        invalid_item: 'stockIn.toasts.invalidItem',
        idempotency_conflict: 'stockIn.toasts.idempotencyConflict',
        rpc_unavailable: 'stockIn.toasts.rpcUnavailable',
      };
      toast.error(t(errorToastKeyMap[category] || 'stockIn.toasts.createFailed'));
      return false;
    } finally {
      submissionLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSubmitOrder = async (e) => {
    e.preventDefault();
    if (submissionLockRef.current || isSubmitting) return;
    await executeStockInSubmission(formData.project_id, lineItems, { isCsvImport: isFormFromCsv });
  };

  const viewOrderDetails = async (order) => {
    try {
      const { data, error } = await supabase
        .from('stock_in_items')
        .select('*, items!item_id(name, model, unit, sku)')
        .eq('order_id', order.id);
      if (error) throw error;
      setOrderDetails(data || []);
      setSelectedOrder(order);
    } catch (error) {
      console.error('viewOrderDetails error:', error);
      toast.error('Unable to load receipt details');
    }
  };

  const totalItemsCount = lineItems.length;
  const totalQuantitySum = lineItems.reduce((acc, row) => acc + (parseInt(row.quantity, 10) || 0), 0);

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
              <span>{t('stockIn.importCsv', 'Import CSV (.csv)')}</span>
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

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          {/* Search Box */}
          <div className="relative flex-1 max-w-lg">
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

          {/* Destination Warehouse Dropdown */}
          <div className="w-full sm:w-56 shrink-0">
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
                  {p.project_code ? `[${p.project_code}] ` : ''}{p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Reset Filters Button */}
          {(searchInput || warehouseFilter !== 'all') && (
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

        {/* Results Counter */}
        {(debouncedSearch || warehouseFilter !== 'all') && (
          <div className="text-xs text-muted-foreground shrink-0 flex items-center gap-1.5 font-medium">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>{t('stockIn.showingResults', { count: totalCount, defaultValue: `พบ ${totalCount} รายการ` })}</span>
          </div>
        )}
      </div>

      {/* Main Stock Receipts Table */}
      <Card className="overflow-hidden rounded-xl bg-card border border-border shadow-xs">
        <div className="overflow-x-auto">
        <Table aria-label={t('stockIn.title', 'รายการรับเข้าพัสดุ')}>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead>{t('stockIn.receivedDate')}</TableHead>
              <TableHead>{t('stockIn.destinationWarehouse')}</TableHead>
              <TableHead>{t('stockIn.receivedBy')}</TableHead>
              <TableHead className="text-right">{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow><TableCell colSpan={4} className="text-center py-12 text-muted-foreground">{t('common.loading')}</TableCell></TableRow>
            ) : orders.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-center py-12">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <SearchX className="w-10 h-10 text-muted-foreground/40 stroke-1" />
                    <p className="text-sm font-semibold text-foreground">
                      {debouncedSearch || warehouseFilter !== 'all'
                        ? t('stockIn.noOrdersFoundSearch', 'ไม่พบใบรับเข้าพัสดุที่ตรงกับคำค้นหา')
                        : t('common.noData')}
                    </p>
                    {(debouncedSearch || warehouseFilter !== 'all') && (
                      <>
                        <p className="text-xs text-muted-foreground max-w-sm">
                          {t('stockIn.noOrdersFoundDesc', 'ลองตรวจสอบตัวสะกดหรือค้นหาด้วยคำอื่น')}
                        </p>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleResetFilters}
                          className="mt-2 h-8 text-xs rounded-lg gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{t('stockIn.clearSearch', 'ล้างคำค้นหา')}</span>
                        </Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              orders.map((o) => (
                <TableRow key={o.id} className="hover:bg-muted/20">
                  <TableCell className="text-muted-foreground font-mono">{formatI18nDate(o.created_at, 'dd/MM/yyyy HH:mm')}</TableCell>
                  <TableCell className="font-medium">
                    {o.projects?.project_code ? (
                      <span className="font-mono text-emerald-600 dark:text-emerald-400 font-bold mr-1.5">
                        [{o.projects.project_code}]
                      </span>
                    ) : ''}
                    {o.projects?.name}
                    {o.projects?.location && (
                      <span className="text-xs text-muted-foreground font-normal ml-2">
                        ({o.projects.location})
                      </span>
                    )}

                    {/* Matched item snippet badge (ทางเลือก ข) */}
                    {o.matched_items_snippet && (
                      <div className="mt-1 flex items-center gap-1.5">
                        <span
                          className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-muted text-foreground border border-border/60 max-w-md truncate"
                          title={o.matched_items_snippet}
                        >
                          <span className="font-semibold text-muted-foreground mr-1">{t('stockIn.matchedItem', 'พบพัสดุ')}:</span>
                          {o.matched_items_snippet}
                        </span>
                      </div>
                    )}
                  </TableCell>
                  <TableCell>{o.profiles?.full_name || 'Admin User'}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" className="rounded-xl min-h-[44px] sm:min-h-8 h-10 sm:h-8 px-3 text-xs font-semibold cursor-pointer" onClick={() => viewOrderDetails(o)} aria-label={t('common.viewDetails')}>
                      {t('common.viewDetails')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        </div>
      </Card>

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-card rounded-xl border border-border shadow-xs text-xs text-muted-foreground select-none">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={currentPage <= 1 || loading}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 rounded-lg border-border text-foreground hover:bg-accent disabled:opacity-30 cursor-pointer shadow-xs flex items-center justify-center"
              aria-label={t('common.previous', 'Previous')}
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>

            <div className="flex items-center gap-1.5 font-medium text-foreground">
              <span>{t('items.pagination.page', 'Page')}</span>
              <span className="font-mono font-bold text-foreground px-2 py-0.5 rounded bg-muted/60 border border-border/60">
                {currentPage}
              </span>
              <span>{t('items.pagination.of', 'of')}</span>
              <span className="font-mono font-bold text-foreground">{totalPages}</span>
            </div>

            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={currentPage >= totalPages || loading}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 rounded-lg border-border text-foreground hover:bg-accent disabled:opacity-30 cursor-pointer shadow-xs flex items-center justify-center"
              aria-label={t('common.next', 'Next')}
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          <div className="text-xs text-muted-foreground font-medium">
            {t('stockIn.totalRecords', 'Total records')}: <span className="font-mono font-bold text-foreground">{totalCount}</span>
          </div>
        </div>
      )}

      <StockInImportPreviewModal
        open={isImportPreviewOpen}
        onOpenChange={setIsImportPreviewOpen}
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

      {/* ========================================================================= */}
      {/* 2. DIRECT STOCK RECEIPT EDIT / MANUAL ENTRY MODAL */}
      {/* ========================================================================= */}
      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto p-6 rounded-xl bg-card border border-border shadow-xl">
          <form onSubmit={handleSubmitOrder}>
            <DialogHeader className="border-b border-border/40 pb-3">
              <DialogTitle className="text-xl font-bold flex items-center gap-2">
                <ArrowDownToLine className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                <span>Direct Stock Receipt (Parent/Child Hierarchy)</span>
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-6 py-4">
              {/* Destination Project & Storage Location Selection */}
              <div className="bg-muted/30 p-4 rounded-xl border border-border space-y-3">
                <ProjectLocationSelector
                  id="direct-project-selector"
                  projects={projects}
                  value={formData.project_id}
                  onChange={handleDirectProjectChange}
                  required={true}
                  mode="dual"
                  label="Project & Storage Location"
                  showSummaryCard={true}
                />

                {/* CSV Detected Warehouse Balance Selector (If CSV has been imported) */}
                {csvDetectedWarehouses.length > 0 && (
                  <div className="pt-2 border-t border-border/40 flex items-center justify-between gap-2 flex-wrap text-xs">
                    <span className="font-bold text-muted-foreground flex items-center gap-1">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Quick filter by file warehouse:</span>
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          const allAgg = filterAndAggregateWarehouseItems(rawParsedCsvItems, 'คงเหลือ', { filterZeroQty: false });
                          setLineItems(allAgg);
                          toast.success('Showing total balance across all warehouses');
                        }}
                        className="min-h-[44px] sm:min-h-7 h-auto py-1 px-2.5 text-xs rounded-lg font-bold flex items-center gap-1"
                      >
                        <BarChart3 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Total Balance</span>
                      </Button>
                      {csvDetectedWarehouses.map(wh => (
                        <Button
                          key={wh}
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            const whAgg = filterAndAggregateWarehouseItems(rawParsedCsvItems, wh, { filterZeroQty: true });
                            setLineItems(whAgg);
                            toast.success(`Filtered for [${wh}]: ${whAgg.length} item(s)`);
                          }}
                          className="min-h-[44px] sm:min-h-7 h-auto py-1 px-2.5 text-xs rounded-lg font-bold border-indigo-500/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/10 flex items-center gap-1"
                        >
                          <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                          <span>{wh}</span>
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* CSV Tools Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 p-3 rounded-xl border border-border">
                <div className="flex items-center gap-2 text-sm text-foreground">
                  <Upload className="w-4 h-4 text-muted-foreground" />
                  <span className="font-semibold">Import CSV with Parent-Child structure or multi-warehouse columns (UTF-8 BOM)</span>
                </div>
                <div className="flex items-center gap-2">
                  <Button 
                    type="button" 
                    variant="outline" 
                    size="sm"
                    className="h-8 text-xs gap-1 font-medium"
                    onClick={handleDownloadCsvTemplate}
                  >
                    <Download className="w-3.5 h-3.5" /> Download CSV Template
                  </Button>
                  
                  <Button 
                    type="button" 
                    size="sm"
                    className="h-8 text-xs gap-1 bg-primary text-primary-foreground hover:bg-primary/90 font-medium cursor-pointer"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="w-3.5 h-3.5" /> Import CSV File
                  </Button>
                </div>
              </div>

              {/* Dynamic Line Items Section */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                  <h3 className="font-semibold text-sm flex items-center gap-2">
                    Incoming Material Items ({lineItems.length} {lineItems.length === 1 ? 'item' : 'items'})
                  </h3>
                  <div className="flex gap-2">
                    <Button 
                      type="button" 
                      variant="outline" 
                      size="sm"
                      className="h-8 text-xs gap-1.5 px-3 rounded-lg font-medium shadow-2xs cursor-pointer"
                      onClick={() => handleAddLineItem('PARENT')}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Parent Item</span>
                    </Button>
                    <Button 
                      type="button" 
                      variant="outline" 
                      size="sm"
                      className="h-8 text-xs gap-1.5 px-3 rounded-lg font-medium shadow-2xs cursor-pointer"
                      onClick={() => {
                        const lastParent = lineItems.slice().reverse().find(i => i.item_type === 'PARENT');
                        handleAddLineItem('CHILD', lastParent?.sku || '');
                      }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Child Item</span>
                    </Button>
                  </div>
                </div>

                <div className="border border-border rounded-xl overflow-x-auto shadow-xs max-h-[44vh] overflow-y-auto">
                  <Table aria-label="Direct Entry Line Items Table">
                    <TableHeader className="bg-muted/40 sticky top-0 z-10 backdrop-blur">
                      <TableRow className="text-xs">
                        <TableHead className="w-[8%] min-w-[75px]">Type</TableHead>
                        <TableHead className="w-[10%] min-w-[100px]">Item SKU</TableHead>
                        <TableHead className="w-[9%] min-w-[95px]">Parent SKU</TableHead>
                        <TableHead className="w-[20%] min-w-[160px]">Item Name *</TableHead>
                        <TableHead className="w-[12%] min-w-[110px]">Model / Brand</TableHead>
                        <TableHead className="w-[7%] min-w-[65px] text-center">Quantity *</TableHead>
                        <TableHead className="w-[10%] min-w-[95px]">S/N</TableHead>
                        <TableHead className="w-[10%] min-w-[95px]">Part No.</TableHead>
                        <TableHead className="w-[10%] min-w-[110px]">Notes</TableHead>
                        <TableHead className="w-[4%] min-w-[45px] text-center">Remove</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {lineItems.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={10} className="text-center py-6 text-muted-foreground text-sm">
                            No items added yet. Click &quot;+ Add Parent Item&quot; or import a CSV file
                          </TableCell>
                        </TableRow>
                      ) : (
                        lineItems.map((row) => {
                          const isChild = row.item_type === 'CHILD';
                          return (
                            <TableRow key={row.tempId} className={isChild ? "bg-muted/30" : ""}>
                              <TableCell className="align-top">
                                <select 
                                  aria-label={`Item Type ${row.name || row.tempId}`}
                                  value={row.item_type} 
                                  onChange={e => handleUpdateLineItem(row.tempId, 'item_type', e.target.value)}
                                  className={`h-9 w-full rounded-lg border px-1 text-xs font-mono font-medium ${isChild ? 'bg-muted text-muted-foreground border-border/60' : 'bg-muted text-foreground border-border/80'}`}
                                >
                                  <option value="PARENT">PARENT</option>
                                  <option value="CHILD">CHILD</option>
                                </select>
                              </TableCell>

                              <TableCell className="align-top">
                                <Input 
                                  aria-label={`SKU ${row.name || row.tempId}`}
                                  placeholder="SKU-001" 
                                  value={row.sku} 
                                  onChange={e => handleUpdateLineItem(row.tempId, 'sku', e.target.value)} 
                                  className="h-9 text-xs font-mono font-semibold rounded-lg"
                                />
                              </TableCell>

                              <TableCell className="align-top">
                                <Input 
                                  aria-label={`Parent SKU ${row.name || row.tempId}`}
                                  placeholder={isChild ? "Parent SKU" : "-"} 
                                  disabled={!isChild}
                                  value={row.parent_sku} 
                                  onChange={e => handleUpdateLineItem(row.tempId, 'parent_sku', e.target.value)} 
                                  className="h-9 text-xs font-mono disabled:opacity-40 rounded-lg"
                                />
                              </TableCell>

                              <TableCell className={`align-top ${isChild ? 'pl-6' : ''}`}>
                                <div className="flex items-center gap-1">
                                  {isChild && <CornerDownRight className="w-3.5 h-3.5 text-muted-foreground/70 shrink-0 inline-block select-none" aria-hidden="true" />}
                                  <Input 
                                    aria-label={`Item Name ${row.tempId}`}
                                    required
                                    placeholder={isChild ? "Enter child item name" : "Enter item name"} 
                                    value={row.name} 
                                    onChange={e => handleUpdateLineItem(row.tempId, 'name', e.target.value)} 
                                    className={`h-9 text-xs rounded-lg ${isChild ? 'font-medium text-foreground' : 'font-semibold'}`}
                                  />
                                </div>
                              </TableCell>

                              <TableCell className="align-top">
                                <Input 
                                  aria-label={`Model ${row.name || row.tempId}`}
                                  placeholder="Model (optional)" 
                                  value={row.model} 
                                  onChange={e => handleUpdateLineItem(row.tempId, 'model', e.target.value)} 
                                  className="h-9 text-xs font-medium rounded-lg"
                                />
                              </TableCell>

                              <TableCell className="align-top">
                                <Input 
                                  aria-label={`Quantity ${row.name || row.tempId}`}
                                  type="number" 
                                  min="1" 
                                  required 
                                  value={row.quantity ?? ''} 
                                  onChange={e => handleUpdateLineItem(row.tempId, 'quantity', e.target.value)} 
                                  className="h-9 text-center text-xs font-bold px-1 rounded-lg [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                />
                              </TableCell>

                              <TableCell className="align-top">
                                <Input 
                                  aria-label={`Serial Number ${row.name || row.tempId}`}
                                  placeholder="S/N (optional)" 
                                  value={row.serial_number} 
                                  onChange={e => handleUpdateLineItem(row.tempId, 'serial_number', e.target.value)} 
                                  className="h-9 text-xs font-mono rounded-lg"
                                />
                              </TableCell>

                              <TableCell className="align-top">
                                <Input 
                                  aria-label={`Part Number ${row.name || row.tempId}`}
                                  placeholder="Part No." 
                                  value={row.part_number} 
                                  onChange={e => handleUpdateLineItem(row.tempId, 'part_number', e.target.value)} 
                                  className="h-9 text-xs font-mono rounded-lg"
                                />
                              </TableCell>

                              <TableCell className="align-top">
                                <Input 
                                  aria-label={`Notes ${row.name || row.tempId}`}
                                  placeholder="Notes" 
                                  value={row.notes} 
                                  onChange={e => handleUpdateLineItem(row.tempId, 'notes', e.target.value)} 
                                  className="h-9 text-xs rounded-lg"
                                />
                              </TableCell>

                              <TableCell className="align-top text-center">
                                <Button 
                                  type="button" 
                                  variant="ghost" 
                                  size="sm" 
                                  className="h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 p-0 text-muted-foreground hover:text-destructive cursor-pointer flex items-center justify-center mx-auto"
                                  onClick={() => handleRemoveLineItem(row.tempId)}
                                  aria-label={t('common.delete', 'ลบรายการ')}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
              </div>

              {/* Receipt Summary Calculation */}
              <div className="flex items-center justify-between bg-muted/30 p-3 rounded-xl border border-border text-sm">
                <div className="flex gap-6 text-xs sm:text-sm font-medium flex-wrap">
                  <span>Total Items: <strong className="text-foreground font-bold">{totalItemsCount}</strong></span>
                  <span>Parent Items: <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{lineItems.filter(i => i.item_type === 'PARENT').length}</strong></span>
                  <span>Child Items: <strong className="text-blue-600 dark:text-blue-400 font-bold">{lineItems.filter(i => i.item_type === 'CHILD').length}</strong></span>
                  <span>Total Quantity: <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{totalQuantitySum}</strong> pcs</span>
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0 border-t border-border/40 pt-4">
              <Button type="button" variant="outline" onClick={() => setIsCreateDialogOpen(false)} disabled={isSubmitting} className="rounded-lg h-9 px-4 text-xs font-semibold">
                {t('common.cancel')}
              </Button>
              <Button 
                type="submit" 
                className="h-9 px-4 rounded-lg font-semibold text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" 
                disabled={isSubmitting || !formData.project_id || lineItems.some(i => (!i.name && !i.sku))}
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 shrink-0 animate-spin" />
                    <span>{t('stockIn.toasts.submitting')}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{t('stockIn.completeStockIn')}</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* 3. ORDER DETAILS DIALOG */}
      {/* ========================================================================= */}
      <StockInOrderDetailModal
        selectedOrder={selectedOrder}
        orderDetails={orderDetails}
        onClose={() => setSelectedOrder(null)}
      />
    </div>
  );
};

export default StockIn;

import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import { 
  Search, Package, Tag, Building2, Edit3, Trash2, 
  LayoutGrid, List, RefreshCw, ImageIcon, Box, 
  CheckCircle2, ChevronLeft, ChevronRight,
  ArrowRightLeft, History,
  ChevronDown, ArrowUpDown, ArrowUp, ArrowDown, CornerDownRight, FolderTree,
  MapPin, Plane
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import toast from 'react-hot-toast';
import { ProjectLocationSelector } from '@/components/common/ProjectLocationSelector';
import { TransferItemDialog } from '@/components/items/TransferItemDialog';
import { ItemStockHistoryDialog } from '@/components/items/ItemStockHistoryDialog';
import { ItemsGridView } from '@/components/items/ItemsGridView';
import { ItemEditModal } from '@/components/items/ItemEditModal';
import { ItemDeleteAlertDialog } from '@/components/items/ItemDeleteAlertDialog';
import { uploadFileToR2, resolveStorageUrl, extractStorageKey, handleStorageImageError } from '@/lib/r2Storage';
import { useTranslation } from '@/i18n';
import { isSchemaMismatchError, cleanRpcMessage } from '@/lib/rpcErrors';
import { validateItemEditPayload } from '@/lib/itemValidation';
import { executeItemStockAdjustment } from '@/lib/itemStockAdjustment';
import { extractItemSerials } from '@/lib/stockInSerials';

const isMissingSerialRelationError = (error) => {
  if (!error) return false;
  const msg = `${error.message || ''} ${error.details || ''} ${error.hint || ''}`.toLowerCase();
  return error.code === 'PGRST200' || error.code === '42P01' || msg.includes('stock_in_item_serials');
};

const Items = () => {
  const { can, canAny, profile } = useAuth();
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [projectsList, setProjectsList] = useState([]);
  const [rawStockBalances, setRawStockBalances] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState(null);

  // Filters & Layout States
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [viewMode, setViewMode] = useState('table'); // 'table' | 'grid'

  // Hierarchical & Sorting States
  const [sortConfig, setSortConfig] = useState({ key: 'name', direction: 'asc' });
  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState(new Set());

  // Pagination States
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [pageInput, setPageInput] = useState('1');

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [allowItemDeletion, setAllowItemDeletion] = useState(true);
  const [allowDirectStockAdjustment, setAllowDirectStockAdjustment] = useState(false);
  const [hasTransactionConflict, setHasTransactionConflict] = useState(false);
  const [forceDeleteConfirmInput, setForceDeleteConfirmInput] = useState('');
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [itemToTransfer, setItemToTransfer] = useState(null);
  const [formData, setFormData] = useState({ name: '', model: '', sku: '', source: '', vendor: '', category_id: '', unit: 'ชิ้น', description: '', image_url: '' });
  const [formErrors, setFormErrors] = useState({});
  const [selectedItem, setSelectedItem] = useState(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const realtimeTimeoutRef = useRef(null);

  // Direct Stock Adjustment States in Edit Dialog
  const [adjustProjectId, setAdjustProjectId] = useState('');
  const [currentStockQty, setCurrentStockQty] = useState(0);
  const [newStockQty, setNewStockQty] = useState('');
  const [stockAdjustReason, setStockAdjustReason] = useState('');
  const [isAdjustingStock, setIsAdjustingStock] = useState(false);

  // Stock Adjustment History Dialog States
  const [isHistoryDialogOpen, setIsHistoryDialogOpen] = useState(false);
  const [selectedItemForHistory, setSelectedItemForHistory] = useState(null);
  const [adjustmentHistoryLogs, setAdjustmentHistoryLogs] = useState([]);
  const [stockInHistoryEntries, setStockInHistoryEntries] = useState([]);
  const [loadingHistoryLogs, setLoadingHistoryLogs] = useState(false);

  const canAdjustStock = can('items.adjust_stock') && allowDirectStockAdjustment;
  const canTransferInventory = canAny(['inventory.transfer', 'inventory.manage']);

  const fetchSettings = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('system_settings')
        .select('key, value')
        .in('key', ['allow_item_deletion', 'allow_direct_stock_adjustment']);

      if (!error && data) {
        data.forEach(setting => {
          if (setting.key === 'allow_item_deletion') {
            setAllowItemDeletion(Boolean(setting.value));
          } else if (setting.key === 'allow_direct_stock_adjustment') {
            setAllowDirectStockAdjustment(Boolean(setting.value));
          }
        });
      }
    } catch (err) {
      console.warn('[Items] Failed to fetch system_settings:', err);
    }
  }, []);

  const fetchCategories = useCallback(async () => {
    try {
      let { data, error } = await supabase.from('categories').select('id, name, description').order('name');
      if (error) throw error;
      
      if (!data || data.length === 0) {
        const defaultCats = [
          { name: t('items.categories.construction'), description: t('items.categories.constructionDesc') },
          { name: t('items.categories.electrical'), description: t('items.categories.electricalDesc') },
          { name: t('items.categories.plumbing'), description: t('items.categories.plumbingDesc') },
          { name: t('items.categories.tools'), description: t('items.categories.toolsDesc') },
          { name: t('items.categories.chemical'), description: t('items.categories.chemicalDesc') },
          { name: t('items.categories.miscellaneous'), description: t('items.categories.miscellaneousDesc') }
        ];
        const { data: seeded } = await supabase.from('categories').insert(defaultCats).select();
        if (seeded && seeded.length > 0) data = seeded;
      }
      setCategories(data || []);
    } catch (error) {
      console.error("Fetch Categories Error:", error);
    }
  }, [t]);

  const fetchItems = useCallback(async (isInitial = false) => {
    try {
      setFetchError(null);
      if (isInitial) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }

      const [itemsRes, stockRes, projectsRes, serialsRes, legacySerialsRes] = await Promise.all([
        supabase
          .from('items')
          .select('id, name, model, sku, source, vendor, item_type, parent_sku, parent_id, seq_no, unit, description, notes, image_url, category_id, categories(name)')
          .order('name'),
        supabase
          .from('stock_balance')
          .select('project_id, item_id, item_name, unit, project_name, balance'),
        supabase
          .from('projects')
          .select('id, name, project_code, location, description, status')
          .eq('status', 'active'),
        supabase
          .from('stock_in_item_serials')
          .select('item_id, project_id, serial_number, seq_no, stock_in_orders!inner(status)')
          .neq('stock_in_orders.status', 'rejected')
          .order('seq_no', { ascending: true }),
        supabase
          .from('stock_in_items')
          .select('item_id, serial_number, stock_in_orders!inner(project_id, status)')
          .not('serial_number', 'is', null)
          .neq('stock_in_orders.status', 'rejected')
      ]);

      if (itemsRes.error) throw itemsRes.error;

      const iData = itemsRes.data || [];
      const bData = stockRes.data || [];
      const pData = projectsRes.data || [];

      const serialsByRecordKey = new Map();
      const addSerialToRecord = (itemId, projectId, sn) => {
        if (!itemId || !projectId || !sn) return;
        const key = `${itemId}_${projectId}`;
        let list = serialsByRecordKey.get(key);
        if (!list) {
          list = [];
          serialsByRecordKey.set(key, list);
        }
        if (!list.includes(sn)) {
          list.push(sn);
        }
      };

      if (!serialsRes.error && Array.isArray(serialsRes.data)) {
        serialsRes.data.forEach((row) => {
          extractItemSerials({ serial_number: row.serial_number }).forEach((sn) => {
            addSerialToRecord(row.item_id, row.project_id, sn);
          });
        });
      }

      if (!legacySerialsRes.error && Array.isArray(legacySerialsRes.data)) {
        legacySerialsRes.data.forEach((row) => {
          const projId = row.stock_in_orders?.project_id;
          extractItemSerials({ serial_number: row.serial_number }).forEach((sn) => {
            addSerialToRecord(row.item_id, projId, sn);
          });
        });
      }

      setProjectsList(pData);
      setRawStockBalances(bData);

      const projectMap = {};
      pData.forEach(p => { projectMap[p.id] = p; });

      const itemMap = {};
      iData.forEach(i => { itemMap[i.id] = i; });

      const records = [];

      // Construct project-specific stock balance records (only for active projects)
      bData.forEach(b => {
        const project = projectMap[b.project_id];
        // Exclude stock balance records belonging to deleted or inactive projects
        if (!project || project.status === 'inactive') {
          return;
        }

        // Balance rows must resolve to the canonical item master. The old
        // fallback rendered partial transfer rows with empty master metadata.
        const item = itemMap[b.item_id];
        if (!item) {
          console.warn('[Items] Ignoring stock balance with missing item master:', b.item_id);
          return;
        }

        // A warehouse row represents current inventory, not historical
        // activity. Once a transfer drains the source, stock_balance can
        // still expose the grouped source record at zero; do not render it
        // as an empty warehouse row.
        const balance = Number(b.balance);
        if (!Number.isFinite(balance) || balance <= 0) {
          return;
        }


        const projectCode = project.project_code || '';
        const projectName = project.name || b.project_name || '';
        const projectDisplay = projectCode ? `${projectCode} — ${projectName}` : (projectName || '-');

        const recordKey = `${b.item_id}_${b.project_id}`;
        if (records.some(record => record.recordKey === recordKey)) return;

        records.push({
          recordKey,
          id: item.id,
          project_id: b.project_id,
          name: item.name || 'Material Item',
          model: item.model || '-',
          sku: item.sku || '-',
          source: item.source || '',
          vendor: item.vendor || '',
          item_type: item.item_type || 'PARENT',
          parent_sku: item.parent_sku || '',
          parent_id: item.parent_id || null,
          seq_no: item.seq_no || null,
          category_name: item.categories?.name || '-',
          category_id: item.category_id,
          project_code: projectCode,
          project_name: projectName,
          project_location: project.location || '',
          project_display: projectDisplay,
          balance,
          unit: item.unit || b.unit || 'ชิ้น',
          description: item.description || item.notes || '',
          image_url: item.image_url || '',
          serial_numbers: serialsByRecordKey.get(recordKey) || [],
          originalItem: item
        });
      });


      // Sort by item name then project name
      records.sort((a, b) => a.name.localeCompare(b.name, 'th'));
      setItems(records);
      setFetchError(null);
    } catch (error) {
      console.error("Fetch Items Error:", error);
      const errMsg = error?.message || t('items.toasts.loadCatalogFailed');
      setFetchError(errMsg);
      toast.error(t('items.toasts.loadCatalogFailed') + ': ' + (error.message || ''));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  const triggerDebouncedFetch = useCallback(() => {
    if (realtimeTimeoutRef.current) {
      clearTimeout(realtimeTimeoutRef.current);
    }
    realtimeTimeoutRef.current = setTimeout(() => {
      fetchItems(false);
    }, 300);
  }, [fetchItems]);

  useEffect(() => {
    fetchItems(true);
    fetchCategories();
    fetchSettings();

    // Live Realtime synchronization on projects, items, transactions, and system_settings with debouncing
    const channel = supabase
      .channel('items-master-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, triggerDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, triggerDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_in_orders' }, triggerDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_in_items' }, triggerDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_in_item_serials' }, triggerDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_transactions' }, triggerDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'system_settings' }, () => {
        fetchSettings();
      })
      .subscribe();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerDebouncedFetch();
        fetchSettings();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const handleSettingsUpdated = () => void fetchSettings();
    window.addEventListener('stockflow:settings-updated', handleSettingsUpdated);

    return () => {
      if (realtimeTimeoutRef.current) {
        clearTimeout(realtimeTimeoutRef.current);
      }
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('stockflow:settings-updated', handleSettingsUpdated);
    };
  }, [fetchItems, fetchCategories, fetchSettings, triggerDebouncedFetch]);

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      return toast.error(t('items.toasts.imageSizeExceeded'));
    }

    setUploadingImage(true);
    const toastId = toast.loading(t('items.toasts.uploadingImage'));

    try {
      const fileExt = file.name.split('.').pop()?.toLowerCase() || 'png';
      const safeItemName = (selectedItem?.sku || selectedItem?.id || 'item').replace(/[^a-zA-Z0-9_-]/g, '_');
      const customFileName = `item-${safeItemName}-${Date.now()}.${fileExt}`;

      const publicUrl = await uploadFileToR2(file, 'items', customFileName);
      if (publicUrl) {
        const objectKey = extractStorageKey(publicUrl) || publicUrl;
        setFormData(prev => ({ ...prev, image_url: objectKey }));
        toast.success(t('items.toasts.imageUploaded'), { id: toastId });
      } else {
        toast.error(t('items.toasts.imageUploadFailed'), { id: toastId });
      }
    } catch (err) {
      console.error('[Items] Image upload error:', err);
      toast.error(t('items.toasts.imageUploadError') + ': ' + (err.message || ''));
    } finally {
      setUploadingImage(false);
    }
  };

  const handleProjectChangeForAdjustment = (projId) => {
    setAdjustProjectId(projId);
    if (!selectedItem) return;
    const foundBalance = rawStockBalances.find(b => b.item_id === selectedItem.id && b.project_id === projId);
    const qty = foundBalance && foundBalance.balance !== undefined ? foundBalance.balance : 0;
    setCurrentStockQty(qty);
    setNewStockQty(String(qty));
    setStockAdjustReason('');
  };

  const openAdjustmentHistoryDialog = async (item) => {
    setSelectedItemForHistory(item);
    setIsHistoryDialogOpen(true);
    setLoadingHistoryLogs(true);
    try {
      const fetchStockInHistory = async (withSerialRelation) => {
        const serialRel = withSerialRelation
          ? ', stock_in_item_serials(id, serial_number, seq_no)'
          : '';
        return supabase
          .from('stock_in_items')
          .select(`
            id,
            order_id,
            item_id,
            quantity,
            model,
            serial_number,
            notes,
            created_at${serialRel},
            stock_in_orders!inner(
              id,
              project_id,
              received_date,
              supplier,
              po_number,
              status,
              created_at,
              projects:project_id (name, location, project_code)
            )
          `)
          .eq('item_id', item.id)
          .order('created_at', { ascending: false });
      };

      const [logsRes, stockInPrimaryRes] = await Promise.all([
        supabase
          .from('stock_adjustment_logs')
          .select(`
            id,
            previous_quantity,
            new_quantity,
            difference,
            reason,
            created_at,
            projects:project_id (name, location, project_code),
            profiles:created_by (full_name)
          `)
          .eq('item_id', item.id)
          .order('created_at', { ascending: false }),
        fetchStockInHistory(true)
      ]);

      let stockInRes = stockInPrimaryRes;
      if (stockInRes.error && isMissingSerialRelationError(stockInRes.error)) {
        stockInRes = await fetchStockInHistory(false);
      }

      setAdjustmentHistoryLogs(!logsRes.error && logsRes.data ? logsRes.data : []);

      if (!stockInRes.error && Array.isArray(stockInRes.data)) {
        const normalizedEntries = stockInRes.data
          .map((row) => ({
            ...row,
            serial_numbers: extractItemSerials(row),
            order: row.stock_in_orders || null,
          }))
          .sort((a, b) => {
            const dateA = a.order?.received_date || a.order?.created_at || a.created_at || '';
            const dateB = b.order?.received_date || b.order?.created_at || b.created_at || '';
            return String(dateB).localeCompare(String(dateA));
          });
        setStockInHistoryEntries(normalizedEntries);
      } else {
        setStockInHistoryEntries([]);
      }
    } catch (err) {
      console.warn('[Items] Failed to fetch item stock history:', err);
      setAdjustmentHistoryLogs([]);
      setStockInHistoryEntries([]);
    } finally {
      setLoadingHistoryLogs(false);
    }
  };

  const handleEditItem = async (e) => {
    e.preventDefault();
    if (uploadingImage || isAdjustingStock) return;

    const nextErrors = {};
    const validation = validateItemEditPayload({
      name: formData.name,
      unit: formData.unit
    });
    if (!validation.valid) {
      if (validation.errors.name) {
        nextErrors.name = t('items.toasts.invalidName');
      }
      if (validation.errors.unit) {
        nextErrors.unit = t('items.toasts.invalidUnit');
      }
    }

    const trimmedNewStock = String(newStockQty ?? '').trim();
    const parsedNewStock = Number(trimmedNewStock);
    const isStockInputInvalid =
      canAdjustStock &&
      trimmedNewStock !== '' &&
      (!Number.isInteger(parsedNewStock) || parsedNewStock < 0);

    if (isStockInputInvalid) {
      nextErrors.newStockQty = t('items.dialogs.invalidStockQty', 'Stock quantity must be a whole number of 0 or greater');
    }

    const isStockChanged =
      !isStockInputInvalid &&
      trimmedNewStock !== '' &&
      Number.isInteger(parsedNewStock) &&
      parsedNewStock >= 0 &&
      parsedNewStock !== currentStockQty;

    if (isStockChanged) {
      if (!allowDirectStockAdjustment) {
        toast.error(t('items.toasts.directAdjustmentDisabled'));
        return;
      }
      if (!canAdjustStock) {
        toast.error(t('items.toasts.noAdjustPermission'));
        return;
      }
      if (!adjustProjectId) {
        nextErrors.adjustProjectId = t('items.toasts.selectProjectToAdjust');
      }
      if (!stockAdjustReason.trim()) {
        nextErrors.stockAdjustReason = t('items.toasts.reasonRequired');
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      toast.error(Object.values(nextErrors)[0]);
      return;
    }

    setFormErrors({});

    try {
      setIsAdjustingStock(true);

      const updatePayload = {
        name: validation.normalized.name,
        model: formData.model || null,
        sku: formData.sku || null,
        source: formData.source || null,
        vendor: formData.vendor || null,
        category_id: formData.category_id || null,
        unit: validation.normalized.unit,
        description: formData.description || null,
        notes: formData.description || null,
        image_url: formData.image_url || null,
        updated_at: new Date().toISOString(),
      };

      const { data: updatedRows, error: itemErr } = await supabase
        .from('items')
        .update(updatePayload)
        .eq('id', selectedItem.id)
        .select('id');

      if (itemErr) throw itemErr;

      if (!updatedRows || updatedRows.length === 0) {
        throw new Error('Update failed: 0 rows affected. You may not have permission to edit this item or the record was not found.');
      }

      if (isStockChanged) {
        const rpcData = await executeItemStockAdjustment(supabase, {
          itemId: selectedItem.id,
          projectId: adjustProjectId,
          newQuantity: parsedNewStock,
          reason: stockAdjustReason,
          actorId: profile?.id || null
        });
        toast.success(rpcData?.message || t('items.toasts.stockAdjustedSuccess', { current: currentStockQty, newQty: parsedNewStock, unit: formData.unit }));
      } else {
        toast.success(t('items.toasts.itemUpdatedSuccess'));
      }

      setIsEditOpen(false);
      fetchItems();
    } catch (error) {
      console.error('[Items] Update error:', error);
      const code = error?.code;
      if (code === '23505') {
        const detail = error?.details || '';
        if (detail.includes('sku')) {
          toast.error(t('items.toasts.skuExists'));
        } else {
          toast.error(t('items.toasts.duplicateEntry') + ': ' + (error?.message || ''));
        }
      } else if (code === '23503') {
        toast.error(t('items.toasts.categoryNotFound'));
      } else if (code === '23502') {
        toast.error(t('items.toasts.requiredFields'));
      } else if (code === '23514') {
        toast.error(t('items.toasts.validationFailed') + ': ' + (error?.message || ''));
      } else if (error?.status === 403 || code === '42501') {
        toast.error(t('items.toasts.noEditPermission'));
      } else if (error?.message) {
        toast.error(t('common.error') + ': ' + error.message);
      } else {
        toast.error(t('items.toasts.saveUnexpectedError'));
      }
    } finally {
      setIsAdjustingStock(false);
    }
  };

  const handleDeleteItem = async (force = false) => {
    if (!selectedItem || isDeleting) return;
    if (!allowItemDeletion) {
      toast.error(t('items.toasts.itemDeletionDisabled'));
      return;
    }
    setIsDeleting(true);
    try {
      if (force || hasTransactionConflict) {
        // Attempt atomic force delete RPC (Migration 92 / 48)
        const { data, error: rpcError } = await supabase.rpc('admin_force_delete_item', {
          p_item_id: selectedItem.id
        });

        if (rpcError) {
          throw rpcError;
        }

        toast.success(data?.message || t('items.toasts.forceDeletedSuccess'));
        setIsDeleteOpen(false);
        setHasTransactionConflict(false);
        setForceDeleteConfirmInput('');
        fetchItems();
        return;
      }

      // Standard delete
      const { error } = await supabase
        .from('items')
        .delete()
        .eq('id', selectedItem.id);

      if (error) {
        if (error.code === '23503') {
          // Foreign key violation: switch dialog to Force Delete mode
          setHasTransactionConflict(true);
          setForceDeleteConfirmInput('');
          return;
        }
        throw error;
      }

      toast.success(t('items.toasts.itemDeletedSuccess'));
      setIsDeleteOpen(false);
      setHasTransactionConflict(false);
      setForceDeleteConfirmInput('');
      fetchItems();
    } catch (error) {
      console.error('Delete Item Error:', error);

      if (isSchemaMismatchError(error)) {
        toast.error(t('items.toasts.forceDeleteSchemaMismatch'));
      } else if (error?.status === 403 || error?.code === '42501' || String(error?.message).includes('Unauthorized')) {
        toast.error(t('items.toasts.requiresDeletePermission'));
      } else if (error?.code === '23503') {
        toast.error(t('items.toasts.cannotDeleteHasReference'));
      } else if (error?.code === 'PGRST202' || error?.status === 404) {
        toast.error(t('items.toasts.forceDeleteRpcMissing'));
      } else {
        const cleanMsg = cleanRpcMessage(error);
        toast.error(cleanMsg ? `${t('items.toasts.deleteItemError')}: ${cleanMsg}` : t('items.toasts.deleteItemError'));
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const openEditDialog = (item) => {
    if (!can('items.update')) {
      toast.error(t('items.toasts.requiresEditPermission'));
      return;
    }
    setSelectedItem(item);
    setFormData({ 
      name: item.name, 
      model: item.model !== '-' ? (item.model || '') : '',
      sku: item.sku !== '-' ? (item.sku || '') : '', 
      source: item.source !== '-' ? (item.source || '') : '',
      vendor: item.vendor !== '-' ? (item.vendor || '') : '',
      category_id: item.category_id || '',
      unit: item.unit || 'ชิ้น', 
      description: item.description || item.notes || '',
      image_url: item.image_url || ''
    });

    // Initialize stock adjustment states
    const targetProjId = item.project_id || (projectsList[0]?.id || '');
    setAdjustProjectId(targetProjId);
    
    let currentQty = 0;
    if (item.balance !== undefined && item.project_id === targetProjId) {
      currentQty = item.balance;
    } else {
      const foundBalance = rawStockBalances.find(b => b.item_id === item.id && b.project_id === targetProjId);
      currentQty = foundBalance && foundBalance.balance !== undefined ? foundBalance.balance : 0;
    }
    setCurrentStockQty(currentQty);
    setNewStockQty(String(currentQty));
    setStockAdjustReason('');
    setFormErrors({});
    setIsEditOpen(true);
  };

  const openDeleteDialog = (item) => {
    if (!can('items.delete')) {
      toast.error(t('items.toasts.requiresDeletePermission'));
      return;
    }
    setSelectedItem(item);
    setHasTransactionConflict(false);
    setForceDeleteConfirmInput('');
    setIsDeleteOpen(true);
  };

  const forceDeleteTarget = useMemo(() => {
    const sku = (selectedItem?.sku || '').trim();
    if (sku && sku !== '-') return sku;
    return (selectedItem?.name || '').trim();
  }, [selectedItem]);

  const isForceDeleteConfirmed = !hasTransactionConflict || (
    Boolean(forceDeleteTarget) && forceDeleteConfirmInput.trim() === forceDeleteTarget
  );

  const openTransferDialog = (item) => {
    if (!canTransferInventory) {
      toast.error(t('items.toasts.requiresTransferPermission'));
      return;
    }
    setItemToTransfer(item);
    setIsTransferOpen(true);
  };

  // Interactive Column Sorting Handler
  const handleSort = (key) => {
    setSortConfig(prev => {
      if (prev.key === key) {
        return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: 'asc' };
    });
  };

  // Expand / Collapse group handlers
  const toggleGroupCollapse = (groupKey) => {
    setCollapsedGroupKeys(prev => {
      const next = new Set(prev);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
  };

  // Build hierarchical groups
  const hierarchicalGroups = useMemo(() => {
    const childRecords = [];
    const parentRecords = [];

    items.forEach(r => {
      const isChild = r.item_type === 'CHILD' || Boolean(r.parent_sku) || Boolean(r.parent_id);
      if (isChild) {
        childRecords.push(r);
      } else {
        parentRecords.push(r);
      }
    });

    const parentMapBySku = new Map();
    const parentMapById = new Map();

    const groups = parentRecords.map(p => {
      const group = {
        key: p.recordKey,
        parent: p,
        children: []
      };
      if (p.sku && p.sku !== '-') {
        const normSku = p.sku.trim().toLowerCase();
        if (!parentMapBySku.has(normSku)) {
          parentMapBySku.set(normSku, []);
        }
        parentMapBySku.get(normSku).push(group);
      }
      if (p.id) {
        if (!parentMapById.has(p.id)) {
          parentMapById.set(p.id, []);
        }
        parentMapById.get(p.id).push(group);
      }
      return group;
    });

    const orphanGroups = [];
    childRecords.forEach(c => {
      let matchedGroup = null;
      const pSku = c.parent_sku ? c.parent_sku.trim().toLowerCase() : null;

      if (pSku && parentMapBySku.has(pSku)) {
        const candidates = parentMapBySku.get(pSku);
        matchedGroup = candidates.find(g => g.parent.project_id === c.project_id) || candidates[0];
      } else if (c.parent_id && parentMapById.has(c.parent_id)) {
        const candidates = parentMapById.get(c.parent_id);
        matchedGroup = candidates.find(g => g.parent.project_id === c.project_id) || candidates[0];
      }

      if (matchedGroup) {
        // Prevent accidental duplicate child entries
        if (!matchedGroup.children.some(existing => existing.recordKey === c.recordKey)) {
          matchedGroup.children.push(c);
        }
      } else {
        orphanGroups.push({
          key: c.recordKey,
          parent: { ...c, isOrphanChild: true },
          children: []
        });
      }
    });

    return [...groups, ...orphanGroups];
  }, [items]);

  // Filter groups according to search, category, and project
  const filteredGroups = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();

    const matchesItemSearch = (item) => {
      if (!q) return true;
      return (
        (item.name && item.name.toLowerCase().includes(q)) ||
        (item.model && item.model.toLowerCase().includes(q)) ||
        (item.sku && item.sku.toLowerCase().includes(q)) ||
        (item.source && item.source.toLowerCase().includes(q)) ||
        (item.vendor && item.vendor.toLowerCase().includes(q)) ||
        (item.description && item.description.toLowerCase().includes(q)) ||
        (item.project_display && item.project_display.toLowerCase().includes(q)) ||
        (item.category_name && item.category_name.toLowerCase().includes(q)) ||
        (Array.isArray(item.serial_numbers) &&
          item.serial_numbers.some((sn) => sn.toLowerCase().includes(q)))
      );
    };

    const matchesItemCategory = (item) => {
      return categoryFilter === 'all' || item.category_id === categoryFilter;
    };

    const matchesItemProject = (item) => {
      if (projectFilter === 'all') return true;
      if (projectFilter === 'none') return !item.project_id;
      return item.project_id === projectFilter;
    };

    return hierarchicalGroups.reduce((acc, group) => {
      const parentMatchesProj = matchesItemProject(group.parent);
      const parentMatchesCat = matchesItemCategory(group.parent);
      const parentMatchesSearch = matchesItemSearch(group.parent);

      // Filter children by project and category
      const validChildren = group.children.filter(c => {
        return matchesItemProject(c) && (categoryFilter === 'all' || matchesItemCategory(c));
      });

      const hasChildMatchingSearch = validChildren.some(c => matchesItemSearch(c));

      // Case 1: Parent matches project & category & search -> include parent and its valid children
      if (parentMatchesProj && parentMatchesCat && parentMatchesSearch) {
        acc.push({
          ...group,
          children: validChildren
        });
      }
      // Case 2: Parent doesn't match search text directly, but a child does -> keep parent as context + matching children
      else if ((parentMatchesProj || validChildren.length > 0) && hasChildMatchingSearch) {
        acc.push({
          ...group,
          children: q ? validChildren.filter(c => matchesItemSearch(c)) : validChildren
        });
      }

      return acc;
    }, []);
  }, [hierarchicalGroups, searchQuery, categoryFilter, projectFilter]);

  // Sort groups (Preserves parent-child hierarchy by sorting at root/parent level)
  const sortedGroups = useMemo(() => {
    return [...filteredGroups].sort((groupA, groupB) => {
      const pA = groupA.parent;
      const pB = groupB.parent;
      let valA, valB;

      switch (sortConfig.key) {
        case 'name':
          valA = pA.name || '';
          valB = pB.name || '';
          break;
        case 'model':
          valA = pA.model || '';
          valB = pB.model || '';
          break;
        case 'source':
          valA = pA.source || '';
          valB = pB.source || '';
          break;
        case 'vendor':
          valA = pA.vendor || '';
          valB = pB.vendor || '';
          break;
        case 'project_display':
          valA = pA.project_location || pA.project_display || '';
          valB = pB.project_location || pB.project_display || '';
          break;
        case 'category_name':
          valA = pA.category_name || '';
          valB = pB.category_name || '';
          break;
        case 'balance':
          valA = Number(pA.balance) || 0;
          valB = Number(pB.balance) || 0;
          break;
        default:
          valA = pA.name || '';
          valB = pB.name || '';
      }

      let comp = 0;
      if (typeof valA === 'number' && typeof valB === 'number') {
        comp = valA - valB;
      } else {
        comp = String(valA).localeCompare(String(valB), 'th', { numeric: true, sensitivity: 'base' });
      }

      return sortConfig.direction === 'asc' ? comp : -comp;
    });
  }, [filteredGroups, sortConfig]);

  // Pagination calculations based on Parent Groups
  const totalRootGroups = sortedGroups.length;
  const totalFilteredRecords = useMemo(() => {
    return sortedGroups.reduce((sum, g) => sum + 1 + g.children.length, 0);
  }, [sortedGroups]);

  const totalPages = Math.max(1, Math.ceil(totalRootGroups / rowsPerPage));
  const startIndex = (currentPage - 1) * rowsPerPage;
  const endIndex = Math.min(startIndex + rowsPerPage, totalRootGroups);
  const paginatedGroups = sortedGroups.slice(startIndex, endIndex);

  // Flatten active page groups into display rows for rendering
  const paginatedItems = useMemo(() => {
    const rows = [];
    paginatedGroups.forEach(group => {
      const isCollapsed = collapsedGroupKeys.has(group.key);
      const hasChildren = group.children.length > 0;

      // Add parent row
      rows.push({
        ...group.parent,
        isParentRow: true,
        isChildRow: false,
        hasChildren: hasChildren,
        childCount: group.children.length,
        isCollapsed: isCollapsed,
        groupKey: group.key,
      });

      // Add children if not collapsed
      if (hasChildren && !isCollapsed) {
        const sortedChildren = [...group.children].sort((cA, cB) => {
          if (cA.seq_no && cB.seq_no && cA.seq_no !== cB.seq_no) {
            return cA.seq_no - cB.seq_no;
          }
          return (cA.name || '').localeCompare(cB.name || '', 'th', { numeric: true });
        });

        sortedChildren.forEach((child, idx) => {
          rows.push({
            ...child,
            isParentRow: false,
            isChildRow: true,
            parentName: group.parent.name,
            parentSku: group.parent.sku,
            parentModel: group.parent.model,
            isLastChild: idx === sortedChildren.length - 1,
            groupKey: group.key,
          });
        });
      }
    });
    return rows;
  }, [paginatedGroups, collapsedGroupKeys]);

  const expandAllGroups = () => setCollapsedGroupKeys(new Set());
  const collapseAllGroups = () => {
    const allKeys = new Set(filteredGroups.filter(g => g.children.length > 0).map(g => g.key));
    setCollapsedGroupKeys(allKeys);
  };

  useEffect(() => {
    setCurrentPage(1);
    setPageInput('1');
  }, [searchQuery, categoryFilter, projectFilter, rowsPerPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
      setPageInput(String(totalPages));
    }
  }, [totalPages, currentPage]);

  const handlePageInputChange = (e) => {
    const val = e.target.value;
    setPageInput(val);
    const num = parseInt(val, 10);
    if (!isNaN(num) && num >= 1 && num <= totalPages) {
      setCurrentPage(num);
    }
  };

  const handlePageInputBlur = () => {
    const num = parseInt(pageInput, 10);
    if (isNaN(num) || num < 1) {
      setCurrentPage(1);
      setPageInput('1');
    } else if (num > totalPages) {
      setCurrentPage(totalPages);
      setPageInput(String(totalPages));
    } else {
      setCurrentPage(num);
      setPageInput(String(num));
    }
  };

  // Master KPI Summary Calculations
  const uniqueMasterItemsCount = new Set(items.map(i => i.id)).size;
  const parentKitsCount = useMemo(() => new Set(items.filter(i => i.item_type !== 'CHILD' && !i.parent_sku).map(i => i.id)).size, [items]);
  const childKitsCount = useMemo(() => new Set(items.filter(i => i.item_type === 'CHILD' || Boolean(i.parent_sku)).map(i => i.id)).size, [items]);
  const totalStockQuantity = items.reduce((acc, i) => acc + (parseInt(i.balance, 10) || 0), 0);
  const totalCategoriesCount = categories.length;
  const activeLocationsWithStockCount = new Set(items.filter(i => i.balance > 0 && i.project_id).map(i => i.project_id)).size;

  // Sort Icon Renderer
  const renderSortIcon = (key) => {
    if (sortConfig.key !== key) {
      return <ArrowUpDown className="w-3 h-3 text-muted-foreground/40 shrink-0" />;
    }
    return sortConfig.direction === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-primary shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-primary shrink-0" />
    );
  };

  // Source Badge Renderer (Clean Industrial Micro-tag)
  const renderSourceBadge = (source) => {
    const src = (source || '').trim().toLowerCase();
    if (src === 'local') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted/60 text-muted-foreground border border-border/60">
          <MapPin className="w-3 h-3 shrink-0" />
          <span className="hidden sm:inline">{t('items.table.local')}</span>
          <span className="sm:hidden">L</span>
        </span>
      );
    }
    if (src === 'import') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted/60 text-muted-foreground border border-border/60">
          <Plane className="w-3 h-3 shrink-0" />
          <span className="hidden sm:inline">{t('items.table.import')}</span>
          <span className="sm:hidden">I</span>
        </span>
      );
    }
    if (source && source.trim() !== '-' && source.trim() !== '') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted/60 text-muted-foreground border border-border/60">
          <span>{source}</span>
        </span>
      );
    }
    return <span className="text-muted-foreground/50">-</span>;
  };

  // Vendor Pill Renderer (Muted pill matching Model column, truncated with tooltip)
  const renderVendorCell = (vendor) => {
    if (!vendor || vendor.trim() === '-' || vendor.trim() === '') {
      return <span className="text-muted-foreground/50">-</span>;
    }
    return (
      <span 
        className="inline-block max-w-[180px] px-2 py-0.5 rounded bg-muted/60 font-mono text-[11px] text-foreground font-medium truncate line-clamp-1"
        title={vendor}
      >
        {vendor}
      </span>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-200">
      {/* Top Banner Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400">
              <Package className="w-7 h-7" />
            </div>
            <span>{t('items.title')}</span>
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {t('items.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchItems(false)}
            disabled={loading || refreshing}
            className="rounded-lg h-11 sm:h-9 px-3 gap-1.5 border-input hover:bg-accent text-xs font-medium cursor-pointer shadow-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${(loading || refreshing) ? 'animate-spin text-indigo-600' : ''}`} />
            <span>{refreshing ? t('common.pleaseWait') : t('common.refresh')}</span>
          </Button>
        </div>
      </div>

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <Card className="p-4 rounded-xl bg-card border border-border shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">{t('items.kpis.totalMasterItems')}</span>
            <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Box className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono tabular-nums tracking-tight">{uniqueMasterItemsCount}</span>
            <span className="text-xs text-muted-foreground font-medium">{t('items.kpis.itemsUnit')}</span>
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground font-mono">
            {parentKitsCount} {t('items.kpis.parents')} • {childKitsCount} {t('items.kpis.children')}
          </div>
        </Card>

        <Card className="p-4 rounded-xl bg-card border border-border shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">{t('items.kpis.totalStockBalance')}</span>
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono tabular-nums tracking-tight text-emerald-600 dark:text-emerald-400">
              {totalStockQuantity.toLocaleString()}
            </span>
            <span className="text-xs text-muted-foreground font-medium">{t('items.kpis.units')}</span>
          </div>
        </Card>

        <Card className="p-4 rounded-xl bg-card border border-border shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">{t('items.kpis.activeLocations')}</span>
            <div className="p-2 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono tabular-nums tracking-tight">{activeLocationsWithStockCount}</span>
            <span className="text-xs text-muted-foreground font-medium">{t('items.kpis.locationsUnit')}</span>
          </div>
        </Card>

        <Card className="p-4 rounded-xl bg-card border border-border shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">{t('items.kpis.categories')}</span>
            <div className="p-2 rounded-lg bg-slate-500/10 text-slate-700 dark:text-slate-400">
              <Tag className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-bold font-mono tabular-nums tracking-tight">{totalCategoriesCount}</span>
            <span className="text-xs text-muted-foreground font-medium">{t('items.kpis.categoriesUnit')}</span>
          </div>
        </Card>
      </div>

      {/* Filter, Search & Layout Control Toolbar */}
      <Card className="p-4 rounded-xl bg-card border border-border shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1 min-w-[240px]">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              aria-label={t('items.filters.searchPlaceholder')}
              placeholder={t('items.filters.searchPlaceholder')}
              className="pl-9 pr-4 h-9 rounded-lg text-base sm:text-xs bg-background border-input shadow-xs"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Filter Dropdowns */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Category Filter */}
            <div className="flex items-center gap-1.5 min-w-[150px] flex-1 sm:flex-initial">
              <Tag className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <select
                className="h-11 sm:h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-base sm:text-xs font-medium focus:ring-2 focus:ring-primary transition-colors cursor-pointer shadow-xs"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="all">{t('items.filters.allCategoriesCount', { count: categories.length })}</option>
                {categories.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            {/* Project & Storage Location Filter */}
            <div className="min-w-[260px] flex-1 sm:flex-initial">
              <ProjectLocationSelector
                projects={projectsList}
                value={projectFilter}
                onChange={(val) => setProjectFilter(val)}
                allowAll={true}
                allLabel={t('items.filters.allProjectsLocations')}
                mode="unified"
                size="sm"
                showSummaryCard={false}
              />
            </div>

            {/* View Mode Switcher (Desktop only — mobile always renders cards) */}
            <div className="hidden md:flex items-center bg-muted/50 p-0.5 rounded-lg border border-border shrink-0">
              <Button
                type="button"
                variant={viewMode === 'table' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('table')}
                className={`h-11 sm:h-8 px-3 sm:px-2.5 rounded-md text-xs gap-1 font-medium cursor-pointer ${viewMode === 'table' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <List className="w-3.5 h-3.5" /> {t('items.filters.table')}
              </Button>
              <Button
                type="button"
                variant={viewMode === 'grid' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('grid')}
                className={`h-11 sm:h-8 px-3 sm:px-2.5 rounded-md text-xs gap-1 font-medium cursor-pointer ${viewMode === 'grid' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <LayoutGrid className="w-3.5 h-3.5" /> {t('items.filters.grid')}
              </Button>
            </div>
          </div>
        </div>

        {/* Status Count Summary Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground pt-2 border-t border-border/40">
          <div className="flex items-center gap-3">
            <span>
              {t('items.filters.filteredSummary', { groups: totalRootGroups, total: totalFilteredRecords })}
            </span>

            {/* Expand / Collapse All Controls for Desktop Table Mode */}
            {viewMode === 'table' && (
              <div className="hidden md:flex items-center gap-1 bg-muted/60 p-0.5 rounded-lg border border-border/60">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={expandAllGroups}
                  className="h-11 sm:h-6 px-2 text-[11px] font-medium text-foreground hover:bg-background rounded shadow-xs cursor-pointer"
                  title={t('items.filters.expandAll')}
                >
                  <ChevronDown className="w-3 h-3 mr-1 text-indigo-600 dark:text-indigo-400" />
                  <span>{t('items.filters.expandAll')}</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={collapseAllGroups}
                  className="h-11 sm:h-6 px-2 text-[11px] font-medium text-foreground hover:bg-background rounded shadow-xs cursor-pointer"
                  title={t('items.filters.collapseAll')}
                >
                  <ChevronRight className="w-3 h-3 mr-1 text-indigo-600 dark:text-indigo-400" />
                  <span>{t('items.filters.collapseAll')}</span>
                </Button>
              </div>
            )}
          </div>

          {(searchQuery || categoryFilter !== 'all' || projectFilter !== 'all') && (
            <button
              onClick={() => { setSearchQuery(''); setCategoryFilter('all'); setProjectFilter('all'); }}
              className="text-xs text-primary hover:underline font-semibold cursor-pointer"
            >
              {t('items.filters.clearAll')}
            </button>
          )}
        </div>
      </Card>

      {/* Main Content Area: Table View vs Grid View */}
      {loading ? (
        <DataStateBanner
          state="loading"
          title={t('items.loadingData')}
          skeletonRows={6}
        />
      ) : fetchError ? (
        <DataStateBanner
          state="error"
          title={t('items.toasts.loadCatalogFailed')}
          description={fetchError}
          onRetry={() => fetchItems(true)}
        />
      ) : totalRootGroups === 0 ? (
        <DataStateBanner
          state="empty"
          icon={Package}
          title={t('items.noItemsFound')}
          description={t('items.noItemsFoundDesc')}
        />
      ) : viewMode === 'table' ? (
        <>
          {/* Desktop Table View (Hidden on mobile < md) */}
          <Card className="hidden md:block overflow-hidden rounded-xl border border-border bg-card shadow-xs">
            <div className="overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/40 select-none">
                <TableRow className="text-xs hover:bg-transparent">
                  <TableHead className="w-14 text-center">{t('items.table.image')}</TableHead>
                  <TableHead 
                    className="min-w-[200px] cursor-pointer hover:text-foreground transition-colors"
                    onClick={() => handleSort('name')}
                    title={t('items.table.sortByItemName')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold">{t('items.table.itemName')}</span>
                      {renderSortIcon('name')}
                    </div>
                  </TableHead>
                  <TableHead 
                    className="min-w-[120px] cursor-pointer hover:text-foreground transition-colors"
                    onClick={() => handleSort('model')}
                    title={t('items.table.sortByModel')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold">{t('items.table.model')}</span>
                      {renderSortIcon('model')}
                    </div>
                  </TableHead>
                  <TableHead 
                    className="min-w-[120px] cursor-pointer hover:text-foreground transition-colors"
                    onClick={() => handleSort('category_name')}
                    title={t('items.table.sortByCategory')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold">{t('items.table.category')}</span>
                      {renderSortIcon('category_name')}
                    </div>
                  </TableHead>
                  {/* Source */}
                  <TableHead 
                    className="w-[100px] text-left cursor-pointer hover:text-foreground transition-colors"
                    onClick={() => handleSort('source')}
                    title={t('items.table.sortBySource')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold">{t('items.table.source')}</span>
                      {renderSortIcon('source')}
                    </div>
                  </TableHead>
                  {/* Vendor */}
                  <TableHead 
                    className="min-w-[140px] text-left hidden lg:table-cell cursor-pointer hover:text-foreground transition-colors"
                    onClick={() => handleSort('vendor')}
                    title={t('items.table.sortByVendor')}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold">{t('items.table.vendor')}</span>
                      {renderSortIcon('vendor')}
                    </div>
                  </TableHead>
                  <TableHead 
                    className="min-w-[180px] cursor-pointer hover:text-foreground transition-colors"
                    onClick={() => handleSort('project_display')}
                    title={t('items.table.sortByLocation')}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      <span>{t('items.table.location')}</span>
                      {renderSortIcon('project_display')}
                    </div>
                  </TableHead>
                  <TableHead 
                    className="text-right w-[110px] cursor-pointer hover:text-foreground transition-colors"
                    onClick={() => handleSort('balance')}
                    title={t('items.table.sortByStock')}
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <span className="font-bold">{t('items.table.currentStock')}</span>
                      {renderSortIcon('balance')}
                    </div>
                  </TableHead>
                  <TableHead className="w-[70px]">{t('items.table.unit')}</TableHead>
                  <TableHead className="text-right w-[90px]">{t('items.table.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-xs">
                {paginatedItems.map((item) => {
                  const isChild = item.isChildRow;

                  return (
                    <TableRow 
                      key={`${item.recordKey}_${isChild ? 'child' : 'parent'}`} 
                      className={`transition-colors ${
                        isChild ? "bg-muted/40 dark:bg-muted/20 hover:bg-muted/60" 
                          : item.hasChildren
                            ? "hover:bg-muted/60 font-medium bg-card"
                            : "hover:bg-muted/50 bg-card"
                      }`}
                    >
                      {/* Image Thumbnail */}
                      <TableCell className="w-14">
                        {item.image_url ? (
                          <img 
                            src={resolveStorageUrl(item.image_url)} 
                            alt={item.name} 
                            className={`object-cover rounded-lg border border-border shadow-xs ${
                              isChild ? "w-8 h-8 ml-2" : "w-10 h-10"
                            }`}
                            onError={(e) => handleStorageImageError(e, item.image_url)} 
                          />
                        ) : (
                          <div className={`bg-muted/60 rounded-lg flex items-center justify-center border border-border/60 text-muted-foreground/60 ${
                            isChild ? "w-8 h-8 ml-2" : "w-10 h-10"
                          }`}>
                            <ImageIcon className={isChild ? "w-3.5 h-3.5" : "w-4 h-4"} />
                          </div>
                        )}
                      </TableCell>

                      {/* Name & Parent/Child Badge */}
                      <TableCell className="font-semibold text-foreground">
                        {isChild ? (
                          /* CHILD Row Layout with Clean Branch Guide */
                          <div className="flex items-start gap-2 pl-3">
                            <div className="flex items-center gap-1 mt-0.5 text-muted-foreground shrink-0 select-none">
                              <CornerDownRight className="w-3.5 h-3.5 text-muted-foreground/70" />
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-muted text-muted-foreground border border-border/60">
                                {t('items.table.child')}
                              </span>
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className="text-foreground line-clamp-2">{item.name}</span>
                              <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-muted-foreground font-mono">
                                <span>{t('items.table.parentLabel')}</span>
                                <span className="font-medium text-foreground/80 truncate max-w-[200px]" title={item.parentName}>
                                  {item.parentName || item.parentSku}
                                </span>
                                {item.parentSku && item.parentSku !== '-' && (
                                  <span className="text-muted-foreground/60 font-mono">({item.parentSku})</span>
                                )}
                              </div>
                            </div>
                          </div>
                        ) : (
                          /* PARENT / Standard Row Layout */
                          <div className="flex items-center gap-2">
                            {item.hasChildren && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => toggleGroupCollapse(item.groupKey)}
                                className="h-11 w-11 sm:h-6 sm:w-6 p-0 rounded hover:bg-muted text-muted-foreground hover:text-foreground shrink-0 cursor-pointer shadow-none"
                                title={item.isCollapsed ? t('items.table.expandChildren') : t('items.table.collapseChildren')}
                                aria-label={item.isCollapsed ? t('items.table.expandChildren') : t('items.table.collapseChildren')}
                              >
                                {item.isCollapsed ? (
                                  <ChevronRight className="w-4 h-4 text-foreground/70" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-foreground/70" />
                                )}
                              </Button>
                            )}

                            {item.hasChildren ? (
                              <button
                                type="button"
                                onClick={() => toggleGroupCollapse(item.groupKey)}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-muted text-foreground border border-border/60 shrink-0 hover:bg-muted/80 transition-colors cursor-pointer"
                                title={t('items.table.clickToExpand')}
                              >
                                <FolderTree className="w-3 h-3 text-muted-foreground" />
                                <span>{t('items.table.parent', { count: item.childCount })}</span>
                              </button>
                            ) : item.isOrphanChild ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-muted text-muted-foreground border border-border/60 shrink-0">
                                {t('items.table.childSingle')}
                              </span>
                            ) : null}

                            <div className="min-w-0">
                              <span className="line-clamp-2 text-sm font-bold text-foreground">
                                {item.name}
                              </span>
                              {Array.isArray(item.serial_numbers) && item.serial_numbers.length > 0 && (() => {
                                const q = searchQuery.toLowerCase().trim();
                                const matchedSerials = q
                                  ? item.serial_numbers.filter((sn) => sn.toLowerCase().includes(q))
                                  : [];
                                return (
                                  <div className="mt-1 flex flex-wrap items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => openAdjustmentHistoryDialog(item)}
                                      className="inline-flex items-center px-1.5 py-0.5 rounded bg-primary/10 text-primary hover:bg-primary/20 text-[10px] font-semibold font-mono transition-colors cursor-pointer"
                                    >
                                      {t('items.dialogs.serialCountBadge', { count: item.serial_numbers.length })}
                                    </button>
                                    {matchedSerials.map((sn) => (
                                      <span
                                        key={`${item.recordKey}-match-${sn}`}
                                        className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[10px] font-mono break-all"
                                      >
                                        {sn}
                                      </span>
                                    ))}
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        )}
                      </TableCell>

                      {/* Model */}
                      <TableCell className="font-medium text-muted-foreground">
                        {item.model && item.model.trim() !== '-' && item.model.trim() !== '' ? (
                          <span className="px-2 py-0.5 rounded bg-muted/60 font-mono text-[11px] text-foreground font-medium">
                            {item.model}
                          </span>
                        ) : (
                          <span className="text-muted-foreground/50">-</span>
                        )}
                      </TableCell>

                      {/* Category */}
                      <TableCell>
                        <span className="text-xs text-muted-foreground">
                          {item.category_name}
                        </span>
                      </TableCell>

                      {/* Source */}
                      <TableCell className="w-[100px] text-left">
                        {renderSourceBadge(item.source)}
                      </TableCell>

                      {/* Vendor */}
                      <TableCell className="min-w-[140px] text-left hidden lg:table-cell font-medium text-muted-foreground">
                        {renderVendorCell(item.vendor)}
                      </TableCell>

                      {/* Destination Storage Location / Warehouse Tag */}
                      <TableCell>
                        {item.project_location ? (
                          <div className="flex items-center gap-1.5 text-xs text-foreground/90 font-medium">
                            <Building2 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                            <span className="truncate max-w-[200px]" title={item.project_location}>{item.project_location}</span>
                          </div>
                        ) : item.project_display !== '-' ? (
                          <span className="text-muted-foreground/50 italic text-[11px]">{t('items.table.noLocation')}</span>
                        ) : (
                          <span className="text-muted-foreground/50 italic text-[11px]">{t('items.table.noProject')}</span>
                        )}
                      </TableCell>

                      {/* Balance Badge */}
                      <TableCell className="text-right">
                        <span className={`font-mono tabular-nums text-xs font-semibold ${
                          item.balance > 0 
                            ? 'text-foreground' 
                            : 'text-rose-600 dark:text-rose-400 font-medium'
                        }`}>
                          {item.balance}
                        </span>
                      </TableCell>

                      {/* Unit */}
                      <TableCell className="text-muted-foreground font-medium">
                        {item.unit && item.unit !== '-' ? item.unit : <span className="text-muted-foreground/50">-</span>}
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-0.5">
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            className="h-11 w-11 sm:h-8 sm:w-8 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer" 
                            onClick={() => openAdjustmentHistoryDialog(item)} 
                            title={t('items.table.stockHistoryTitle')} 
                            aria-label={t('items.table.stockHistoryTitle')}
                          >
                            <History className="w-3.5 h-3.5" />
                          </Button>
                          {canTransferInventory && (
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-11 w-11 sm:h-8 sm:w-8 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer" 
                              onClick={() => openTransferDialog(item)} 
                              aria-label={t('items.table.transferLocationTitle')} 
                              disabled={!item.project_id || (parseInt(item.balance, 10) || 0) <= 0}
                              title={
                                !item.project_id || (parseInt(item.balance, 10) || 0) <= 0 
                                  ? t('items.table.cannotTransferNoStock') 
                                  : t('items.table.transferLocationTitle')
                              }
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {can('items.update') && (
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-11 w-11 sm:h-8 sm:w-8 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer" 
                              onClick={() => openEditDialog(item)} 
                              aria-label={t('items.table.editMasterItem')} 
                              title={t('items.table.editMasterItem')}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {can('items.delete') && allowItemDeletion && (
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="h-11 w-11 sm:h-8 sm:w-8 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer" 
                              onClick={() => openDeleteDialog(item.originalItem || item)} 
                              aria-label={t('items.table.deleteItem')} 
                              title={t('items.table.deleteItem')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Card>

        {/* Mobile Card List View (Visible only on mobile < md) */}
        <ItemsGridView
          items={paginatedItems}
          variant="mobile"
          searchQuery={searchQuery}
          canTransferInventory={canTransferInventory}
          canUpdate={can('items.update')}
          canDelete={can('items.delete')}
          allowItemDeletion={allowItemDeletion}
          onOpenHistory={openAdjustmentHistoryDialog}
          onOpenTransfer={openTransferDialog}
          onOpenEdit={openEditDialog}
          onOpenDelete={openDeleteDialog}
          t={t}
        />
      </>
      ) : (
        /* Grid Bento Card View */
        <ItemsGridView
          items={paginatedItems}
          variant="grid"
          searchQuery={searchQuery}
          canTransferInventory={canTransferInventory}
          canUpdate={can('items.update')}
          canDelete={can('items.delete')}
          allowItemDeletion={allowItemDeletion}
          onOpenHistory={openAdjustmentHistoryDialog}
          onOpenTransfer={openTransferDialog}
          onOpenEdit={openEditDialog}
          onOpenDelete={openDeleteDialog}
          t={t}
        />
      )}

      {/* Supabase-Style Compact Pagination Footer Bar */}
      {totalRootGroups > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-card rounded-xl border border-border shadow-xs text-xs text-muted-foreground select-none">
          {/* Left Controls: Navigation & Page Input */}
          <div className="flex items-center gap-2">
            {/* Previous Page Button */}
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={currentPage <= 1}
              onClick={() => {
                const p = Math.max(1, currentPage - 1);
                setCurrentPage(p);
                setPageInput(String(p));
              }}
              className="h-11 w-11 sm:h-8 sm:w-8 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 rounded-lg border-border text-foreground hover:bg-accent disabled:opacity-30 transition-colors cursor-pointer shadow-xs"
              aria-label={t('items.pagination.prevPage')}
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>

            {/* Page Counter & Editable Numeric Input */}
            <div className="flex items-center gap-1.5 font-medium text-foreground">
              <span>{t('items.pagination.page')}</span>
              <input
                type="number"
                min={1}
                max={totalPages}
                value={pageInput}
                onChange={handlePageInputChange}
                onBlur={handlePageInputBlur}
                onKeyDown={(e) => { if (e.key === 'Enter') handlePageInputBlur(); }}
                className="h-11 sm:h-8 w-12 text-center font-mono text-base sm:text-xs font-bold rounded-lg border border-input bg-background focus:ring-2 focus:ring-primary focus:outline-none transition-colors shadow-xs"
                aria-label={t('items.pagination.currentPaginationNumber')}
              />
              <span>{t('items.pagination.of')}</span>
              <span className="font-mono font-bold text-foreground">{totalPages}</span>
            </div>

            {/* Next Page Button */}
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={currentPage >= totalPages}
              onClick={() => {
                const p = Math.min(totalPages, currentPage + 1);
                setCurrentPage(p);
                setPageInput(String(p));
              }}
              className="h-11 w-11 sm:h-8 sm:w-8 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 rounded-lg border-border text-foreground hover:bg-accent disabled:opacity-30 transition-colors cursor-pointer shadow-xs"
              aria-label={t('items.pagination.nextPage')}
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          {/* Right Controls: Rows per Page Selector & Total Records Count */}
          <div className="flex items-center gap-3">
            {/* Rows per page selector */}
            <div className="flex items-center gap-1.5">
              <select
                value={rowsPerPage}
                onChange={(e) => {
                  setRowsPerPage(Number(e.target.value));
                }}
                className="h-11 sm:h-8 rounded-lg border border-input bg-background px-2.5 text-base sm:text-xs font-medium text-foreground focus:ring-2 focus:ring-primary cursor-pointer shadow-xs transition-colors"
                aria-label={t('items.pagination.rowsPerPage')}
              >
                <option value={25}>{t('items.pagination.groupsPerPage', { count: 25 })}</option>
                <option value={50}>{t('items.pagination.groupsPerPage', { count: 50 })}</option>
                <option value={100}>{t('items.pagination.groupsPerPage', { count: 100 })}</option>
                <option value={200}>{t('items.pagination.groupsPerPage', { count: 200 })}</option>
              </select>
            </div>

            {/* Total Records Counter */}
            <span className="font-mono text-xs text-muted-foreground font-medium">
              {t('items.pagination.groupsAndItemsCount', { groups: totalRootGroups.toLocaleString(), items: totalFilteredRecords.toLocaleString() })}
            </span>
          </div>
        </div>
      )}

      {/* Edit Master Item Modal */}
      <ItemEditModal
        open={isEditOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && (isAdjustingStock || uploadingImage)) return;
          setIsEditOpen(nextOpen);
          if (!nextOpen) setFormErrors({});
        }}
        onSubmit={handleEditItem}
        formData={formData}
        setFormData={setFormData}
        formErrors={formErrors}
        setFormErrors={setFormErrors}
        categories={categories}
        projectsList={projectsList}
        uploadingImage={uploadingImage}
        onImageUpload={handleImageUpload}
        allowDirectStockAdjustment={allowDirectStockAdjustment}
        canAdjustStock={canAdjustStock}
        adjustProjectId={adjustProjectId}
        onProjectChangeForAdjustment={handleProjectChangeForAdjustment}
        currentStockQty={currentStockQty}
        newStockQty={newStockQty}
        setNewStockQty={setNewStockQty}
        stockAdjustReason={stockAdjustReason}
        setStockAdjustReason={setStockAdjustReason}
        isAdjustingStock={isAdjustingStock}
        onCancel={() => setIsEditOpen(false)}
        t={t}
      />

      {/* Delete / Force Delete Master Item Confirmation */}
      <ItemDeleteAlertDialog
        open={isDeleteOpen}
        onOpenChange={(open) => {
          if (!open && isDeleting) return;
          setIsDeleteOpen(open);
          if (!open) {
            setHasTransactionConflict(false);
            setForceDeleteConfirmInput('');
          }
        }}
        isDeleting={isDeleting}
        hasTransactionConflict={hasTransactionConflict}
        selectedItem={selectedItem}
        forceDeleteTarget={forceDeleteTarget}
        forceDeleteConfirmInput={forceDeleteConfirmInput}
        onForceDeleteConfirmInputChange={setForceDeleteConfirmInput}
        isForceDeleteConfirmed={isForceDeleteConfirmed}
        onCancel={() => {
          setIsDeleteOpen(false);
          setHasTransactionConflict(false);
          setForceDeleteConfirmInput('');
        }}
        onConfirmDelete={handleDeleteItem}
        t={t}
      />

      {/* Item Warehouse Transfer Dialog Modal */}
      <TransferItemDialog
        open={isTransferOpen}
        onOpenChange={setIsTransferOpen}
        item={itemToTransfer}
        projectsList={projectsList}
        onSuccess={fetchItems}
        currentProfile={profile}
      />

      {/* Stock Card & Adjustment Audit History Dialog */}
      <ItemStockHistoryDialog
        open={isHistoryDialogOpen}
        onOpenChange={setIsHistoryDialogOpen}
        selectedItem={selectedItemForHistory}
        loading={loadingHistoryLogs}
        logs={adjustmentHistoryLogs}
        stockInEntries={stockInHistoryEntries}
        initialSearch={searchQuery}
      />
    </div>
  );
};

export default Items;

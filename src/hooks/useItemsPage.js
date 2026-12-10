import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import toast from 'react-hot-toast';
import { uploadFileToR2, extractStorageKey } from '@/lib/r2Storage';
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

export function useItemsPage() {
  const { can, canAny, profile } = useAuth();
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [projectsList, setProjectsList] = useState([]);
  const [rawStockBalances, setRawStockBalances] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [viewMode, setViewMode] = useState('table');

  const [sortConfig, setSortConfig] = useState({ key: 'name', direction: 'asc' });
  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState(new Set());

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

  const [adjustProjectId, setAdjustProjectId] = useState('');
  const [currentStockQty, setCurrentStockQty] = useState(0);
  const [newStockQty, setNewStockQty] = useState('');
  const [stockAdjustReason, setStockAdjustReason] = useState('');
  const [isAdjustingStock, setIsAdjustingStock] = useState(false);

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

      bData.forEach(b => {
        const project = projectMap[b.project_id];
        if (!project || project.status === 'inactive') {
          return;
        }

        const item = itemMap[b.item_id];
        if (!item) {
          console.warn('[Items] Ignoring stock balance with missing item master:', b.item_id);
          return;
        }

        // Warehouse view hides zero-balance leftovers after full transfers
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

      const { error } = await supabase
        .from('items')
        .delete()
        .eq('id', selectedItem.id);

      if (error) {
        if (error.code === '23503') {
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

    const targetProjId = item.project_id || (projectsList[0]?.id || '');
    setAdjustProjectId(targetProjId);

    let currentQty;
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

  const handleSort = (key) => {
    setSortConfig(prev => {
      if (prev.key === key) {
        return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: 'asc' };
    });
  };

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

      const validChildren = group.children.filter(c => {
        return matchesItemProject(c) && (categoryFilter === 'all' || matchesItemCategory(c));
      });

      const hasChildMatchingSearch = validChildren.some(c => matchesItemSearch(c));

      if (parentMatchesProj && parentMatchesCat && parentMatchesSearch) {
        acc.push({
          ...group,
          children: validChildren
        });
      } else if ((parentMatchesProj || validChildren.length > 0) && hasChildMatchingSearch) {
        acc.push({
          ...group,
          children: q ? validChildren.filter(c => matchesItemSearch(c)) : validChildren
        });
      }

      return acc;
    }, []);
  }, [hierarchicalGroups, searchQuery, categoryFilter, projectFilter]);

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

      let comp;
      if (typeof valA === 'number' && typeof valB === 'number') {
        comp = valA - valB;
      } else {
        comp = String(valA).localeCompare(String(valB), 'th', { numeric: true, sensitivity: 'base' });
      }

      return sortConfig.direction === 'asc' ? comp : -comp;
    });
  }, [filteredGroups, sortConfig]);

  const totalRootGroups = sortedGroups.length;
  const totalFilteredRecords = useMemo(() => {
    return sortedGroups.reduce((sum, g) => sum + 1 + g.children.length, 0);
  }, [sortedGroups]);

  const totalPages = Math.max(1, Math.ceil(totalRootGroups / rowsPerPage));
  const startIndex = (currentPage - 1) * rowsPerPage;
  const endIndex = Math.min(startIndex + rowsPerPage, totalRootGroups);
  const paginatedGroups = sortedGroups.slice(startIndex, endIndex);

  const paginatedItems = useMemo(() => {
    const rows = [];
    paginatedGroups.forEach(group => {
      const isCollapsed = collapsedGroupKeys.has(group.key);
      const hasChildren = group.children.length > 0;

      rows.push({
        ...group.parent,
        isParentRow: true,
        isChildRow: false,
        hasChildren: hasChildren,
        childCount: group.children.length,
        isCollapsed: isCollapsed,
        groupKey: group.key,
      });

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

  const uniqueMasterItemsCount = new Set(items.map(i => i.id)).size;
  const parentKitsCount = useMemo(() => new Set(items.filter(i => i.item_type !== 'CHILD' && !i.parent_sku).map(i => i.id)).size, [items]);
  const childKitsCount = useMemo(() => new Set(items.filter(i => i.item_type === 'CHILD' || Boolean(i.parent_sku)).map(i => i.id)).size, [items]);
  const totalStockQuantity = items.reduce((acc, i) => acc + (parseInt(i.balance, 10) || 0), 0);
  const totalCategoriesCount = categories.length;
  const activeLocationsWithStockCount = new Set(items.filter(i => i.balance > 0 && i.project_id).map(i => i.project_id)).size;

  return {
    can,
    profile,
    t,
    categories,
    projectsList,
    loading,
    refreshing,
    fetchError,
    fetchItems,
    searchQuery,
    setSearchQuery,
    categoryFilter,
    setCategoryFilter,
    projectFilter,
    setProjectFilter,
    viewMode,
    setViewMode,
    sortConfig,
    handleSort,
    currentPage,
    setCurrentPage,
    rowsPerPage,
    setRowsPerPage,
    pageInput,
    setPageInput,
    totalPages,
    totalRootGroups,
    totalFilteredRecords,
    paginatedItems,
    expandAllGroups,
    collapseAllGroups,
    toggleGroupCollapse,
    handlePageInputChange,
    handlePageInputBlur,
    uniqueMasterItemsCount,
    parentKitsCount,
    childKitsCount,
    totalStockQuantity,
    totalCategoriesCount,
    activeLocationsWithStockCount,
    canAdjustStock,
    canTransferInventory,
    allowItemDeletion,
    allowDirectStockAdjustment,
    isEditOpen,
    setIsEditOpen,
    isDeleteOpen,
    setIsDeleteOpen,
    isDeleting,
    hasTransactionConflict,
    setHasTransactionConflict,
    forceDeleteTarget,
    forceDeleteConfirmInput,
    setForceDeleteConfirmInput,
    isForceDeleteConfirmed,
    isTransferOpen,
    setIsTransferOpen,
    itemToTransfer,
    formData,
    setFormData,
    formErrors,
    setFormErrors,
    selectedItem,
    uploadingImage,
    adjustProjectId,
    currentStockQty,
    newStockQty,
    setNewStockQty,
    stockAdjustReason,
    setStockAdjustReason,
    isAdjustingStock,
    isHistoryDialogOpen,
    setIsHistoryDialogOpen,
    selectedItemForHistory,
    adjustmentHistoryLogs,
    stockInHistoryEntries,
    loadingHistoryLogs,
    handleImageUpload,
    handleProjectChangeForAdjustment,
    openAdjustmentHistoryDialog,
    handleEditItem,
    handleDeleteItem,
    openEditDialog,
    openDeleteDialog,
    openTransferDialog,
  };
}

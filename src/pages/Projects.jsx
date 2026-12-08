import { useEffect, useState, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import DataPagination from '@/components/data-display/DataPagination';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Label } from '@/components/ui/label';
import { 
  Plus, Search, MapPin, Edit, Trash2, Building2, 
  Layers, ChevronDown, ChevronUp, Info, X, AlertTriangle, ShieldAlert 
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/i18n';
import { formatDateTime } from '@/lib/i18n-format';
import toast from 'react-hot-toast';

// Interactive Multi-Code Tag Input Component
const ProjectCodeTagInput = ({
  codes = [],
  onChange,
  placeholder = "Enter project code, then press Enter or comma ,"
}) => {
  const [inputValue, setInputValue] = useState('');

  const addCode = (codeStr) => {
    const trimmed = codeStr.trim();
    if (!trimmed) return;
    const parts = trimmed.split(/[,;\n]+/).map(p => p.trim()).filter(Boolean);
    const newCodes = Array.from(new Set([...codes, ...parts]));
    onChange(newCodes);
    setInputValue('');
  };

  const removeCode = (indexToRemove) => {
    onChange(codes.filter((_, idx) => idx !== indexToRemove));
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addCode(inputValue);
    } else if (e.key === 'Backspace' && !inputValue && codes.length > 0) {
      removeCode(codes.length - 1);
    }
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    if (pasted) {
      addCode(pasted);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-lg border border-input bg-background focus-within:ring-1 focus-within:ring-primary min-h-[38px]">
        {codes.map((code, idx) => (
          <span
            key={`${code}-${idx}`}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-mono font-medium bg-muted text-foreground border border-border animate-in zoom-in-95"
          >
            <span>{code}</span>
            <button
              type="button"
              onClick={() => removeCode(idx)}
              className="hover:text-destructive p-0.5 rounded-full hover:bg-muted-foreground/10 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onBlur={() => {
            if (inputValue.trim()) addCode(inputValue);
          }}
          placeholder={codes.length === 0 ? placeholder : "Add more..."}
          className="flex-1 min-w-[140px] bg-transparent border-none text-base sm:text-xs font-mono focus:outline-none p-1 text-foreground placeholder:text-muted-foreground/70"
        />
      </div>
      <p className="text-[11px] text-muted-foreground flex items-center justify-between">
        <span>Press <strong>Enter</strong> or <strong>,</strong> to add multiple codes</span>
        {codes.length > 0 && (
          <span className="font-mono font-semibold text-primary">
            {codes.length} {codes.length === 1 ? 'code' : 'codes'} entered
          </span>
        )}
      </p>
    </div>
  );
};

const Projects = () => {
  const { can, profile } = useAuth();
  const { t, lang } = useTranslation();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  
  // Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isAddLocationOpen, setIsAddLocationOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  
  // Delete & Stock Transfer States
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isCheckingStock, setIsCheckingStock] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null); // { type: 'project' | 'location', name: string, projectIds: string[], stockItems: [] }
  const [destinationProjectId, setDestinationProjectId] = useState('');
  const [isProcessingDelete, setIsProcessingDelete] = useState(false);

  const [formData, setFormData] = useState({ 
    name: '', 
    project_code: '', 
    project_codes: [],
    description: '', 
    location: '', 
    status: 'active' 
  });
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [selectedLogicalProject, setSelectedLogicalProject] = useState(null);
  
  // Track expanded locations state per logical project key
  const [expandedKeys, setExpandedKeys] = useState({});

  const fetchProjects = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError(null);
      const { data: rawProjects, error: projError } = await supabase
        .from('projects')
        .select('id, name, project_code, location, description, status, created_at, created_by')
        .neq('status', 'inactive')
        .order('created_at', { ascending: false });
        
      if (projError) throw projError;

      if (rawProjects && rawProjects.length > 0) {
        const creatorIds = [...new Set(rawProjects.map(p => p.created_by).filter(Boolean))];
        let profileMap = new Map();
        if (creatorIds.length > 0) {
          const { data: profilesData } = await supabase
            .from('profiles')
            .select('id, full_name')
            .in('id', creatorIds);
          if (profilesData) {
            profilesData.forEach(pr => profileMap.set(pr.id, pr));
          }
        }

        const enrichedProjects = rawProjects.map(p => ({
          ...p,
          profiles: p.created_by && profileMap.has(p.created_by) ? profileMap.get(p.created_by) : null
        }));
        setProjects(enrichedProjects);
      } else {
        setProjects([]);
      }
    } catch (error) {
      console.error('Fetch projects error:', error);
      setFetchError(error?.message || t('projects.toasts.loadFailed', 'Failed to load projects'));
      toast.error(t('projects.toasts.loadFailed', 'Failed to load projects'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchProjects();

    // Live Realtime synchronization on projects
    const channel = supabase
      .channel('projects-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, () => {
        fetchProjects();
      })
      .subscribe();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchProjects();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchProjects]);

  // Group raw database records into logical projects (Name + Code)
  const groupLogicalProjects = (rawProjects) => {
    const map = new Map();

    rawProjects.forEach(record => {
      if (record.status === 'inactive') return; // Filter out inactive projects
      const nameKey = (record.name || '').trim().toLowerCase();
      const codeKey = (record.project_code || '').trim().toLowerCase();
      const key = `${nameKey}|||${codeKey}`;

      if (!map.has(key)) {
        map.set(key, {
          key,
          canonicalName: record.name,
          canonicalCode: record.project_code,
          status: record.status || 'active',
          created_at: record.created_at,
          records: [record]
        });
      } else {
        const group = map.get(key);
        group.records.push(record);
        if (new Date(record.created_at) < new Date(group.created_at)) {
          group.created_at = record.created_at;
        }
      }
    });

    return Array.from(map.values());
  };

  const logicalProjects = groupLogicalProjects(projects);

  const filteredLogicalProjects = logicalProjects.filter(group => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return true;
    const matchName = group.canonicalName.toLowerCase().includes(query);
    const matchCode = (group.canonicalCode || '').toLowerCase().includes(query);
    const matchLocationOrDesc = group.records.some(r => 
      (r.location && r.location.toLowerCase().includes(query)) ||
      (r.description && r.description.toLowerCase().includes(query))
    );
    return matchName || matchCode || matchLocationOrDesc;
  });

  const totalLocationsCount = projects.filter(p => p.status !== 'inactive').length;

  const totalPages = Math.max(1, Math.ceil(filteredLogicalProjects.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const paginatedLogicalProjects = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredLogicalProjects.slice(start, start + pageSize);
  }, [filteredLogicalProjects, safePage, pageSize]);

  const toggleExpand = (key) => {
    setExpandedKeys(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCreateProject = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!can('projects.create')) return toast.error(t('common.unauthorized', 'Unauthorized'));

    const projectCodeString = Array.isArray(formData.project_codes) && formData.project_codes.length > 0
      ? formData.project_codes.map(c => c.trim()).filter(Boolean).join(', ')
      : (formData.project_code?.trim() || null);

    try {
      setSubmitting(true);
      const { error } = await supabase
        .from('projects')
        .insert([{ 
          name: formData.name.trim(),
          project_code: projectCodeString,
          location: formData.location.trim() || null,
          description: formData.description.trim() || null,
          created_by: profile.id,
          owner_id: profile.id
        }]);

      if (error) throw error;
      toast.success(t('projects.toasts.created', 'Project created successfully'));
      setIsCreateOpen(false);
      setFormData({ name: '', project_code: '', project_codes: [], description: '', location: '', status: 'active' });
      fetchProjects();
    } catch (error) {
      console.error('Create Project Error:', error);
      toast.error(error.message || t('projects.toasts.createFailed', 'Failed to create project'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddLocationToProject = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!can('projects.create')) return toast.error(t('common.unauthorized', 'Unauthorized'));

    try {
      setSubmitting(true);
      const { error } = await supabase
        .from('projects')
        .insert([{ 
          name: selectedLogicalProject.canonicalName,
          project_code: selectedLogicalProject.canonicalCode || null,
          location: formData.location.trim() || null,
          description: formData.description.trim() || null,
          created_by: profile.id,
          owner_id: profile.id
        }]);

      if (error) throw error;
      toast.success(t('projects.toasts.locationAdded', { name: selectedLogicalProject.canonicalName, defaultValue: `Location added for "${selectedLogicalProject.canonicalName}"` }));
      setIsAddLocationOpen(false);
      setFormData({ name: '', project_code: '', project_codes: [], description: '', location: '', status: 'active' });
      fetchProjects();
    } catch (error) {
      console.error('Add Location Error:', error);
      toast.error(error.message || t('projects.toasts.addLocationFailed', 'Failed to add location'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditRecord = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!can('projects.update')) return toast.error(t('common.unauthorized', 'Unauthorized'));

    const projectCodeString = Array.isArray(formData.project_codes) && formData.project_codes.length > 0
      ? formData.project_codes.map(c => c.trim()).filter(Boolean).join(', ')
      : (formData.project_code?.trim() || null);

    try {
      setSubmitting(true);
      const updatePayload = {
        name: formData.name.trim(),
        project_code: projectCodeString,
        location: formData.location.trim() || null,
        description: formData.description.trim() || null,
        status: formData.status || 'active'
      };

      const { error } = await supabase
        .from('projects')
        .update(updatePayload)
        .eq('id', selectedRecord.id);

      if (error) throw error;
      toast.success(t('projects.toasts.updated', 'Project updated successfully'));
      setIsEditOpen(false);
      fetchProjects();
    } catch (error) {
      console.error('Edit Project Error:', error);
      toast.error(t('projects.toasts.updateFailed', 'Failed to update project') + ': ' + (error.message || error.details || 'Bad Request'));
    } finally {
      setSubmitting(false);
    }
  };

  // Initiate Delete with Stock Verification
  const startDeleteProcess = async (type, name, projectIds) => {
    if (!can('projects.delete')) return toast.error('Permission denied. Requires projects.delete');

    setIsCheckingStock(true);
    const toastId = toast.loading('Checking remaining stock in project...');

    try {
      // Query stock_balance for all project IDs being deleted
      const { data: stockData, error: stockError } = await supabase
        .from('stock_balance')
        .select('*')
        .in('project_id', projectIds)
        .gt('balance', 0);

      if (stockError && stockError.code !== '42P01') throw stockError;

      const itemsWithStock = stockData || [];

      setDeleteTarget({
        type, // 'project' | 'location'
        name,
        projectIds,
        stockItems: itemsWithStock
      });
      setDestinationProjectId('');
      setIsDeleteModalOpen(true);
      toast.dismiss(toastId);
    } catch (err) {
      console.error('Check Stock Error:', err);
      toast.error('Failed to check stock', { id: toastId });
    } finally {
      setIsCheckingStock(false);
    }
  };

  // Confirm Delete & Stock Transfer
  const handleConfirmDeleteAndTransfer = async () => {
    if (!deleteTarget || isProcessingDelete) return;

    const hasStock = deleteTarget.stockItems.length > 0;
    if (hasStock && !destinationProjectId) {
      toast.error('Please select destination storage location for stock transfer');
      return;
    }

    setIsProcessingDelete(true);
    const toastId = toast.loading(hasStock ? 'Transferring stock and deleting project...' : 'Deleting project...');

    try {
      // 1. Try atomic RPC
      const { error: rpcError } = await supabase.rpc('transfer_and_delete_project', {
        p_source_project_ids: deleteTarget.projectIds,
        p_dest_project_id: destinationProjectId || null,
        p_actor_id: profile?.id || null
      });

      if (rpcError) {
        // Fallback to client-side transfer & delete if RPC is missing
        console.warn('RPC transfer_and_delete_project not found or failed, using client fallback:', rpcError);
        
        if (hasStock && destinationProjectId) {
          // Create stock_in_order in destination
          const { data: inOrder, error: inOrderErr } = await supabase
            .from('stock_in_orders')
            .insert([{
              project_id: destinationProjectId,
              created_by: profile?.id,
              received_date: new Date().toISOString().split('T')[0],
              notes: `Automatic stock transfer from deleted project: ${deleteTarget.name}`
            }])
            .select()
            .single();

          if (inOrderErr) throw inOrderErr;

          // Insert stock_in_items
          const inItems = deleteTarget.stockItems.map(item => ({
            order_id: inOrder.id,
            item_id: item.item_id,
            quantity: item.balance,
            notes: `Transferred from project: ${deleteTarget.name}`
          }));
          await supabase.from('stock_in_items').insert(inItems);

          // Insert stock_out transactions on sources
          const outTransactions = deleteTarget.stockItems.map(item => ({
            project_id: item.project_id,
            item_id: item.item_id,
            quantity: item.balance,
            transaction_type: 'stock_out',
            created_by: profile?.id
          }));
          await supabase.from('stock_transactions').insert(outTransactions);

          // Reassign historical foreign key records to destination project
          for (const pid of deleteTarget.projectIds) {
            await supabase.from('stock_in_orders').update({ project_id: destinationProjectId }).eq('project_id', pid);
            await supabase.from('withdrawal_orders').update({ project_id: destinationProjectId }).eq('project_id', pid);
            await supabase.from('stock_transactions').update({ project_id: destinationProjectId }).eq('project_id', pid);
            await supabase.from('user_notifications').update({ project_id: destinationProjectId }).eq('project_id', pid);
          }
        } else {
          // Delete foreign keys for projects with 0 stock
          for (const pid of deleteTarget.projectIds) {
            await supabase.from('stock_transactions').delete().eq('project_id', pid);
            await supabase.from('withdrawal_orders').delete().eq('project_id', pid);
            await supabase.from('stock_in_orders').delete().eq('project_id', pid);
            await supabase.from('user_notifications').delete().eq('project_id', pid);
          }
        }

        // Delete user assignments
        await supabase.from('user_project_assignments').delete().in('project_id', deleteTarget.projectIds);

        // Permanently delete project rows from database
        for (const pid of deleteTarget.projectIds) {
          const { error: delErr } = await supabase.from('projects').delete().eq('id', pid);
          if (delErr) {
            console.warn('Hard delete failed, setting status to inactive:', delErr);
            await supabase.from('projects').update({ 
              status: 'inactive', 
              description: `[Project deleted - Stock transferred]` 
            }).eq('id', pid);
          }
        }
      }

      // Remove from local UI state immediately
      setProjects(prev => prev.filter(p => !deleteTarget.projectIds.includes(p.id)));

      toast.success(
        hasStock 
          ? `Transferred ${deleteTarget.stockItems.length} items and deleted project successfully`
          : 'Project deleted successfully',
        { id: toastId }
      );

      setIsDeleteModalOpen(false);
      setDeleteTarget(null);
      fetchProjects();
    } catch (err) {
      console.error('Delete & Transfer Error:', err);
      toast.error('Failed to delete project: ' + (err.message || 'Error'), { id: toastId });
    } finally {
      setIsProcessingDelete(false);
    }
  };

  const openAddLocationDialog = (group) => {
    setSelectedLogicalProject(group);
    const parsedCodes = (group.canonicalCode || '')
      .split(/[,;]+/)
      .map(s => s.trim())
      .filter(Boolean);

    setFormData({ 
      name: group.canonicalName, 
      project_code: group.canonicalCode || '', 
      project_codes: parsedCodes,
      location: '', 
      description: '',
      status: 'active'
    });
    setIsAddLocationOpen(true);
  };

  const openEditDialog = (record) => {
    setSelectedRecord(record);
    const parsedCodes = (record.project_code || '')
      .split(/[,;]+/)
      .map(s => s.trim())
      .filter(Boolean);

    setFormData({ 
      name: record.name, 
      project_code: record.project_code || '', 
      project_codes: parsedCodes,
      description: record.description || '', 
      location: record.location || '',
      status: record.status || 'active'
    });
    setIsEditOpen(true);
  };

  // Available destination projects (exclude source project IDs)
  const availableDestinationProjects = useMemo(() => {
    if (!deleteTarget) return [];
    const sourceSet = new Set(deleteTarget.projectIds);
    return projects.filter(p => !sourceSet.has(p.id) && p.status === 'active');
  }, [projects, deleteTarget]);

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-200">
      {/* Header Section */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-2 border-b border-border">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5 text-foreground">
            <div className="p-2 rounded-lg bg-primary/10 text-primary">
              <Building2 className="w-5 h-5" />
            </div>
            <span>{t('projects.title')}</span>
          </h1>
          <p className="text-muted-foreground mt-1 text-xs sm:text-sm flex items-center gap-2">
            <span>{t('projects.subtitle')}</span>
            <span className="text-muted-foreground/60">•</span>
            <span className="text-xs bg-muted text-muted-foreground px-2.5 py-0.5 rounded-full border border-border font-medium">
              {totalLocationsCount} {t('projects.location')}
            </span>
          </p>
        </div>
        
        <div className="flex w-full sm:w-auto items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              type="search"
              aria-label={t('projects.searchPlaceholder')}
              placeholder={t('projects.searchPlaceholder')}
              className="pl-9 h-9 text-base sm:text-sm rounded-lg bg-background border border-input focus-visible:ring-1 focus-visible:ring-primary"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          
          {can('projects.create') && (
            <Dialog open={isCreateOpen} onOpenChange={(open) => {
              if (!open && submitting) return;
              setIsCreateOpen(open);
              if (open) {
                setFormData({ name: '', project_code: '', project_codes: [], description: '', location: '', status: 'active' });
              }
            }}>
              <DialogTrigger asChild>
                <Button className="shrink-0 gap-2 rounded-lg font-semibold bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs cursor-pointer min-h-[44px] sm:min-h-9 sm:h-9 px-4 text-xs">
                  <Plus className="h-4 w-4" aria-hidden="true" /> {t('projects.newProject')}
                </Button>
              </DialogTrigger>
              <DialogContent
                className="sm:max-w-[480px] rounded-xl bg-card text-card-foreground p-6 border border-border shadow-xl"
                onEscapeKeyDown={(e) => { if (submitting) e.preventDefault(); }}
                onPointerDownOutside={(e) => { if (submitting) e.preventDefault(); }}
              >
                <form onSubmit={handleCreateProject}>
                  <DialogHeader>
                    <DialogTitle className="text-lg font-bold flex items-center gap-2 text-foreground">
                      <div className="p-2 rounded-lg bg-primary/10 text-primary">
                        <Building2 className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <span>{t('projects.newProject')}</span>
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground">
                      {t('projects.subtitle')}
                    </DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-3.5 py-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="name" className="text-xs font-bold text-foreground">{t('projects.projectName', 'ชื่อโครงการ')} <span className="text-destructive">*</span></Label>
                      <Input 
                        id="name" 
                        required 
                        placeholder={t('projects.namePlaceholder', 'เช่น DTRS-DOPA')} 
                        value={formData.name} 
                        onChange={e => setFormData({...formData, name: e.target.value})} 
                        className="rounded-lg h-9 text-base sm:text-sm" 
                      />
                    </div>

                    {/* Multi-Code Tag Input */}
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                        <span>{t('projects.projectCodes', 'รหัสโครงการ')}</span>
                      </Label>
                      <ProjectCodeTagInput
                        codes={formData.project_codes || []}
                        onChange={(newCodes) => setFormData({ ...formData, project_codes: newCodes })}
                        placeholder={t('projects.codePlaceholder', 'เช่น 20317-9999 (กด Enter เพื่อเพิ่มหลายรหัส)')}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="location" className="text-xs font-bold text-foreground">{t('projects.locationLabel', 'สถานที่จัดเก็บเริ่มต้น')}</Label>
                      <Input 
                        id="location" 
                        placeholder={t('projects.locationPlaceholder', 'เช่น คลังหลัก FORTH HQ')} 
                        value={formData.location} 
                        onChange={e => setFormData({...formData, location: e.target.value})} 
                        className="rounded-lg h-9 text-base sm:text-sm" 
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="description" className="text-xs font-bold text-foreground">{t('common.description', 'คำอธิบาย / บันทึกเพิ่มเติม')}</Label>
                      <Input 
                        id="description" 
                        placeholder={t('projects.notesPlaceholder', 'บันทึกเพิ่มเติมหรือรายละเอียดจุดติดตั้ง')} 
                        value={formData.description} 
                        onChange={e => setFormData({...formData, description: e.target.value})} 
                        className="rounded-lg h-9 text-base sm:text-sm" 
                      />
                    </div>
                  </div>
                  <DialogFooter className="gap-2 sm:gap-0 border-t border-border pt-3">
                    <Button type="button" variant="outline" disabled={submitting} className="rounded-lg text-xs min-h-[44px] sm:min-h-9 sm:h-9" onClick={() => setIsCreateOpen(false)}>{t('common.cancel', 'ยกเลิก')}</Button>
                    <Button type="submit" disabled={submitting} className="rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs min-h-[44px] sm:min-h-9 sm:h-9 cursor-pointer shadow-xs">
                      {submitting ? t('common.saving', 'กำลังบันทึก...') : t('common.save', 'บันทึกโครงการ')}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          )}
        </div>
      </div>

      {/* Logical Project Cards Grid */}
      {fetchError ? (
        <DataStateBanner
          state="error"
          title={t('projects.toasts.loadFailed', 'Failed to load projects')}
          description={fetchError}
          onRetry={fetchProjects}
        />
      ) : loading ? (
        <DataStateBanner state="loading" skeletonRows={5} />
      ) : (
        <div className="space-y-5">
        <div className="grid gap-6 md:grid-cols-2">
          {paginatedLogicalProjects.map((group) => {
            const isExpanded = expandedKeys[group.key] ?? true;
            const projectCodesList = (group.canonicalCode || '')
              .split(/[,;]+/)
              .map(c => c.trim())
              .filter(Boolean);

            const allGroupProjectIds = group.records.map(r => r.id);
            const statusToneClass =
              group.status === 'active'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20'
                : group.status === 'completed'
                ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20'
                : 'bg-muted text-muted-foreground border-border';
            const statusLabel =
              group.status === 'active'
                ? t('status.active', 'ใช้งาน')
                : group.status === 'completed'
                ? t('common.completed', 'เสร็จสิ้น')
                : group.status === 'inactive'
                ? t('status.inactive', 'ปิดใช้งาน')
                : group.status;

            return (
              <Card 
                key={group.key} 
                className="overflow-hidden rounded-xl bg-card border border-border shadow-xs hover:shadow-md transition-all duration-200 flex flex-col justify-between"
              >
                <CardHeader className="pb-3 bg-muted/20 border-b border-border">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <CardTitle className="text-base font-bold tracking-tight text-foreground truncate">
                          {group.canonicalName}
                        </CardTitle>
                        <span className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full border ${statusToneClass}`}>
                          {statusLabel}
                        </span>
                      </div>
                      
                      {/* Render multiple code tags */}
                      {projectCodesList.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {projectCodesList.map((code, idx) => (
                            <div 
                              key={`${code}-${idx}`}
                              className="inline-flex items-center gap-1 text-xs font-mono font-medium text-foreground bg-muted px-2.5 py-0.5 rounded-md border border-border"
                            >
                              <Layers className="w-3 h-3 shrink-0 text-muted-foreground" />
                              <span>{code}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Card Actions: Add Location & Delete Project */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {can('projects.create') && (
                        <Button 
                          variant="outline" 
                          size="sm" 
                          className="min-h-[44px] sm:min-h-8 sm:h-8 text-xs gap-1.5 px-3 rounded-lg border border-border hover:bg-muted font-medium cursor-pointer transition-colors shadow-xs"
                          onClick={() => openAddLocationDialog(group)}
                        >
                          <Plus className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                          <span>{t('projects.addLocation', 'เพิ่มสถานที่')}</span>
                        </Button>
                      )}

                      {can('projects.delete') && (
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          className="min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 sm:h-8 sm:w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg cursor-pointer"
                          title={t('projects.deleteEntireProject', 'ลบโครงการและโอนย้ายสต็อก')}
                          aria-label={t('projects.deleteEntireProject', 'ลบโครงการและโอนย้ายสต็อก')}
                          disabled={isCheckingStock || isProcessingDelete}
                          onClick={() => startDeleteProcess('project', group.canonicalName, allGroupProjectIds)}
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="pt-4 space-y-4 flex-1">
                  {/* Locations Count & Toggle Header */}
                  <div className="flex items-center justify-between text-xs pb-1 border-b border-border">
                    <span className="font-semibold text-muted-foreground flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                      <span>{t('projects.location')} ({group.records.length})</span>
                    </span>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className="min-h-[44px] sm:min-h-7 sm:h-7 text-[11px] gap-1 px-2 text-muted-foreground hover:text-foreground cursor-pointer"
                      onClick={() => toggleExpand(group.key)}
                    >
                      {isExpanded ? (
                        <><span>{t('common.collapse', 'ย่อ')}</span> <ChevronUp className="w-3 h-3" /></>
                      ) : (
                        <><span>{t('common.expandAll', 'ขยายทั้งหมด')} ({group.records.length})</span> <ChevronDown className="w-3 h-3" /></>
                      )}
                    </Button>
                  </div>

                  {/* Locations List */}
                  {isExpanded && (
                    <div className="space-y-2.5">
                      {group.records.map((rec) => (
                        <div 
                          key={rec.id} 
                          className="group/item flex items-start justify-between gap-3 p-3 rounded-lg bg-muted/20 hover:bg-muted/40 border border-border transition-colors duration-150"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-primary"></span>
                                {rec.location || 'Main Warehouse / Unspecified'}
                              </span>
                            </div>
                            {rec.description && (
                              <p className="text-[11px] text-muted-foreground pl-2.5 border-l-2 border-border line-clamp-2">
                                {rec.description}
                              </p>
                            )}
                            <div className="text-[10px] text-muted-foreground/80 pl-2.5 font-mono">
                              Created: {formatDateTime(rec.created_at, { lang })}
                            </div>
                          </div>

                          {(can('projects.update') || can('projects.delete')) && (
                            <div className="flex items-center gap-1 shrink-0 opacity-100 sm:opacity-80 sm:group-hover/item:opacity-100 transition-opacity">
                              {can('projects.update') && (
                                <Button 
                                  variant="ghost" 
                                  size="icon" 
                                  className="min-h-[44px] min-w-[44px] sm:min-h-7 sm:min-w-7 sm:h-7 sm:w-7 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-md cursor-pointer"
                                  title={t('common.edit', 'Edit')}
                                  aria-label={t('common.edit', 'Edit')}
                                  onClick={() => openEditDialog(rec)}
                                >
                                  <Edit className="h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                              )}
                              {can('projects.delete') && (
                                <Button 
                                  variant="ghost" 
                                  size="icon" 
                                  disabled={isCheckingStock || isProcessingDelete}
                                  className="min-h-[44px] min-w-[44px] sm:min-h-7 sm:min-w-7 sm:h-7 sm:w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md cursor-pointer"
                                  title={t('common.delete', 'Delete')}
                                  aria-label={t('common.delete', 'Delete')}
                                  onClick={() => startDeleteProcess('location', `${group.canonicalName} (${rec.location || 'Main Warehouse'})`, [rec.id])}
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}

          {filteredLogicalProjects.length === 0 && (
            <div className="col-span-full py-16 text-center text-muted-foreground bg-muted/10 rounded-xl border border-dashed border-border flex flex-col items-center gap-2">
              <Info className="w-8 h-8 text-muted-foreground/50" aria-hidden="true" />
              <span>{t('common.noData', 'No data found')}</span>
            </div>
          )}
        </div>

        {filteredLogicalProjects.length > 0 && (
          <DataPagination
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={filteredLogicalProjects.length}
            pageSize={pageSize}
            pageSizeOptions={[6, 10, 20, 40]}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
          />
        )}
        </div>
      )}

      {/* Add Location Modal */}
      <Dialog open={isAddLocationOpen} onOpenChange={(open) => { if (!open && submitting) return; setIsAddLocationOpen(open); }}>
        <DialogContent
          className="sm:max-w-[450px] rounded-xl bg-card text-card-foreground p-6 border border-border shadow-lg"
          onEscapeKeyDown={(e) => { if (submitting) e.preventDefault(); }}
          onPointerDownOutside={(e) => { if (submitting) e.preventDefault(); }}
        >
          <form onSubmit={handleAddLocationToProject}>
            <DialogHeader>
              <DialogTitle className="text-lg font-bold flex items-center gap-2 text-foreground">
                <div className="p-2 rounded-lg bg-primary/10 text-primary">
                  <MapPin className="w-5 h-5" aria-hidden="true" />
                </div>
                <span>{t('projects.addLocationModalTitle', 'เพิ่มสถานที่จัดเก็บภายใต้โครงการ')}</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {t('projects.addLocationUnder', 'เพิ่มจุดจัดเก็บภายใต้โครงการ')} <strong>{selectedLogicalProject?.canonicalName}</strong>
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3.5 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="add-proj-name" className="text-xs font-bold text-foreground">{t('projects.projectName', 'ชื่อโครงการ')}</Label>
                <Input id="add-proj-name" disabled value={selectedLogicalProject?.canonicalName || ''} className="rounded-lg font-semibold bg-muted/50 text-base sm:text-sm h-9" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-proj-codes" className="text-xs font-bold text-foreground">{t('projects.projectCodes', 'รหัสโครงการ')}</Label>
                <Input id="add-proj-codes" disabled value={selectedLogicalProject?.canonicalCode || '-'} className="rounded-lg font-mono bg-muted/50 text-base sm:text-sm h-9" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-location" className="text-xs font-bold text-foreground">{t('projects.locationNameLabel', 'ชื่อสถานที่ / คลังย่อย')} <span className="text-destructive">*</span></Label>
                <Input id="add-location" required placeholder={t('projects.locationPlaceholder', 'เช่น FORTH EMS2 (TAOBIN)')} value={formData.location} onChange={e => setFormData({...formData, location: e.target.value})} className="rounded-lg text-base sm:text-sm h-9" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="add-description" className="text-xs font-bold text-foreground">{t('common.description', 'คำอธิบาย / บันทึกเพิ่มเติม')}</Label>
                <Input id="add-description" placeholder={t('projects.notesPlaceholder', 'รายละเอียดคลังหรือโซนจัดเก็บ')} value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} className="rounded-lg text-base sm:text-sm h-9" />
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0 border-t border-border pt-3">
              <Button type="button" variant="outline" disabled={submitting} className="rounded-lg text-xs min-h-[44px] sm:min-h-9 sm:h-9" onClick={() => setIsAddLocationOpen(false)}>{t('common.cancel', 'ยกเลิก')}</Button>
              <Button type="submit" disabled={submitting} className="rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs min-h-[44px] sm:min-h-9 sm:h-9 cursor-pointer shadow-xs">
                {submitting ? t('common.saving', 'กำลังบันทึก...') : t('projects.confirmAddLocation', 'ยืนยันเพิ่มสถานที่')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Record Dialog */}
      <Dialog open={isEditOpen} onOpenChange={(open) => { if (!open && submitting) return; setIsEditOpen(open); }}>
        <DialogContent
          className="sm:max-w-[480px] rounded-xl bg-card text-card-foreground p-6 border border-border shadow-lg"
          onEscapeKeyDown={(e) => { if (submitting) e.preventDefault(); }}
          onPointerDownOutside={(e) => { if (submitting) e.preventDefault(); }}
        >
          <form onSubmit={handleEditRecord}>
            <DialogHeader>
              <DialogTitle className="text-lg font-bold flex items-center gap-2 text-foreground">
                <div className="p-2 rounded-lg bg-primary/10 text-primary">
                  <Edit className="w-5 h-5" aria-hidden="true" />
                </div>
                <span>{t('projects.editTitle', 'แก้ไขโครงการ / สถานที่จัดเก็บ')}</span>
              </DialogTitle>
              <DialogDescription className="sr-only">
                {t('projects.editTitle', 'แก้ไขโครงการ / สถานที่จัดเก็บ')}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3.5 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="edit-name" className="text-xs font-bold text-foreground">{t('projects.projectName', 'ชื่อโครงการ')} <span className="text-destructive">*</span></Label>
                <Input id="edit-name" required value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="rounded-lg text-base sm:text-sm h-9" />
              </div>

              {/* Multi-Code Tag Input */}
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                  <span>{t('projects.projectCodes', 'รหัสโครงการ')}</span>
                </Label>
                <ProjectCodeTagInput
                  codes={formData.project_codes || []}
                  onChange={(newCodes) => setFormData({ ...formData, project_codes: newCodes })}
                  placeholder={t('projects.codePlaceholder', 'เช่น 20317-9999 (กด Enter เพื่อเพิ่มหลายรหัส)')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-location" className="text-xs font-bold text-foreground">{t('projects.locationLabel', 'สถานที่จัดเก็บ')}</Label>
                <Input id="edit-location" value={formData.location} onChange={e => setFormData({...formData, location: e.target.value})} className="rounded-lg text-base sm:text-sm h-9" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-description" className="text-xs font-bold text-foreground">{t('common.description', 'คำอธิบาย / บันทึกเพิ่มเติม')}</Label>
                <Input id="edit-description" value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} className="rounded-lg text-base sm:text-sm h-9" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="edit-status" className="text-xs font-bold text-foreground">{t('common.status', 'สถานะโครงการ')}</Label>
                <select
                  id="edit-status"
                  className="flex h-10 sm:h-9 w-full rounded-lg border border-input bg-background px-3 text-base sm:text-xs font-medium focus:ring-1 focus:ring-primary cursor-pointer"
                  value={formData.status || 'active'}
                  onChange={e => setFormData({ ...formData, status: e.target.value })}
                >
                  <option value="active">{t('status.active', 'กำลังดำเนินการ')}</option>
                  <option value="completed">{t('common.completed', 'เสร็จสิ้น')}</option>
                  <option value="inactive">{t('status.inactive', 'ปิดใช้งาน')}</option>
                </select>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0 border-t border-border pt-3">
              <Button type="button" variant="outline" disabled={submitting} className="rounded-lg text-xs min-h-[44px] sm:min-h-9 sm:h-9" onClick={() => setIsEditOpen(false)}>{t('common.cancel', 'ยกเลิก')}</Button>
              <Button type="submit" disabled={submitting} className="rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs min-h-[44px] sm:min-h-9 sm:h-9 cursor-pointer shadow-xs">
                {submitting ? t('common.saving', 'กำลังบันทึก...') : t('common.save', 'บันทึกการแก้ไข')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete & Stock Transfer Confirmation AlertDialog */}
      <AlertDialog open={isDeleteModalOpen} onOpenChange={(open) => { if (!open && !isProcessingDelete) setIsDeleteModalOpen(false); }}>
        <AlertDialogContent
          className="sm:max-w-[540px]"
          onEscapeKeyDown={(e) => { if (isProcessingDelete) e.preventDefault(); }}
        >
          <AlertDialogHeader className="space-y-2 border-b border-border pb-3">
            <AlertDialogTitle className="text-lg font-bold flex items-center gap-2.5 text-foreground">
              <div className={`p-2 rounded-lg ${deleteTarget?.stockItems?.length > 0 ? 'bg-amber-500/15 text-amber-600' : 'bg-destructive/10 text-destructive'}`}>
                {deleteTarget?.stockItems?.length > 0 ? <AlertTriangle className="w-5 h-5" aria-hidden="true" /> : <Trash2 className="w-5 h-5" aria-hidden="true" />}
              </div>
              <span>
                {deleteTarget?.stockItems?.length > 0 
                  ? t('projects.deleteModal.transferTitle', 'Transfer Stock Before Deleting Project')
                  : t('projects.deleteModal.confirmTitle', 'Confirm Project Deletion')}
              </span>
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground">
              {deleteTarget?.type === 'project'
                ? t('projects.deleteModal.deletingProject', 'Deleting project:')
                : t('projects.deleteModal.deletingLocation', 'Deleting location:')}{' '}
              <strong className="text-foreground">{deleteTarget?.name}</strong>
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="py-3 space-y-4 text-xs">
            {deleteTarget?.stockItems?.length > 0 ? (
              <div className="space-y-3">
                <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 space-y-1 leading-relaxed">
                  <p className="font-bold flex items-center gap-1.5 text-xs">
                    <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                    <span>
                      {t('projects.deleteModal.foundStockSummary', {
                        items: deleteTarget.stockItems.length,
                        units: deleteTarget.stockItems.reduce((s, i) => s + (Number(i.balance) || 0), 0),
                        defaultValue: `Found ${deleteTarget.stockItems.length} remaining item(s) (${deleteTarget.stockItems.reduce((s, i) => s + (Number(i.balance) || 0), 0)} units)`
                      })}
                    </span>
                  </p>
                  <p className="text-[11px] pl-5 opacity-90">
                    {t('projects.deleteModal.transferRequiredDesc', 'To maintain inventory integrity, please select a destination location to receive all transferred items before deleting.')}
                  </p>
                </div>

                <div className="border border-border rounded-lg overflow-hidden bg-card shadow-xs max-h-[180px] overflow-y-auto">
                  <Table>
                    <TableHeader className="bg-muted/50 text-[11px]">
                      <TableRow>
                        <TableHead>{t('items.itemName', 'Item Name')}</TableHead>
                        <TableHead className="text-center">{t('projects.location', 'Location')}</TableHead>
                        <TableHead className="text-right">{t('items.currentStock', 'Remaining Balance')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="text-xs">
                      {deleteTarget.stockItems.map(item => (
                        <TableRow key={`${item.project_id}-${item.item_id}`}>
                          <TableCell className="font-bold text-foreground py-2">
                            {item.item_name}
                          </TableCell>
                          <TableCell className="text-center text-muted-foreground text-[11px] py-2">
                            {item.project_name || '-'}
                          </TableCell>
                          <TableCell className="text-right font-mono font-semibold text-primary py-2">
                            {item.balance} {item.unit || t('common.defaultUnit', 'ชิ้น')}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div className="space-y-1.5 pt-1">
                  <Label htmlFor="delete-destination-project" className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                    <span>{t('projects.deleteModal.selectDestinationLabel', 'Select Destination Location for Stock Transfer')} <span className="text-destructive">*</span></span>
                  </Label>
                  <select
                    id="delete-destination-project"
                    className="flex h-10 sm:h-9 w-full rounded-lg border border-input bg-background px-3 text-base sm:text-xs font-medium text-foreground focus:ring-1 focus:ring-primary cursor-pointer shadow-xs transition-all"
                    value={destinationProjectId}
                    disabled={isProcessingDelete}
                    onChange={(e) => setDestinationProjectId(e.target.value)}
                  >
                    <option value="" disabled>{t('projects.deleteModal.selectDestinationPlaceholder', '-- Select an active destination location --')}</option>
                    {availableDestinationProjects.map(proj => (
                      <option key={proj.id} value={proj.id}>
                        {proj.project_code ? `[${proj.project_code}] ` : ''}{proj.name} ({proj.location || 'Main Warehouse'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-muted/40 border border-border space-y-2">
                <p className="font-semibold text-foreground">
                  {t('projects.deleteModal.noRemainingStock', 'This project has no remaining stock (0 balance).')}
                </p>
                <p className="text-muted-foreground text-[11px]">
                  {t('projects.deleteModal.confirmNoStockDesc', 'Are you sure you want to delete this from the system? The record will be safely removed or deactivated.')}
                </p>
              </div>
            )}
          </div>

          <AlertDialogFooter className="border-t border-border pt-3">
            <AlertDialogCancel
              type="button"
              className="rounded-lg text-xs h-9 cursor-pointer"
              disabled={isProcessingDelete}
              onClick={() => setIsDeleteModalOpen(false)}
            >
              {t('common.cancel', 'Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              type="button"
              variant={deleteTarget?.stockItems?.length > 0 ? 'default' : 'destructive'}
              disabled={isProcessingDelete || (deleteTarget?.stockItems?.length > 0 && !destinationProjectId)}
              onClick={handleConfirmDeleteAndTransfer}
              className={`rounded-lg text-xs h-9 font-semibold shadow-xs cursor-pointer ${
                deleteTarget?.stockItems?.length > 0
                  ? 'bg-amber-600 hover:bg-amber-700 text-white'
                  : ''
              }`}
            >
              {isProcessingDelete
                ? t('common.pleaseWait', 'Processing...')
                : deleteTarget?.stockItems?.length > 0
                  ? t('projects.deleteModal.transferAndDeleteBtn', 'Transfer Stock & Delete')
                  : t('projects.deleteModal.confirmDeleteBtn', 'Confirm Delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Projects;

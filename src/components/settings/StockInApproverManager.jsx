import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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
import DataStateBanner from '@/components/data-display/DataStateBanner';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from '@/i18n';
import {
  DEFAULT_GLOBAL_APPROVER_EMAIL,
  isValidApproverEmail,
  normalizeBackupEmails,
} from '@/lib/stockInApprovers';
import { getStockInWarehouseName } from '@/lib/stockInSubmission';

const StockInApproverManager = ({ canManage = false }) => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [savingWarehouse, setSavingWarehouse] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [pendingDeleteRow, setPendingDeleteRow] = useState(null);

  const [projects, setProjects] = useState([]);
  const [approvers, setApprovers] = useState([]);

  // Global default form
  const [globalPrimaryEmail, setGlobalPrimaryEmail] = useState(DEFAULT_GLOBAL_APPROVER_EMAIL);
  const [globalBackupInput, setGlobalBackupInput] = useState('');

  // Warehouse override form
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [warehousePrimaryEmail, setWarehousePrimaryEmail] = useState('');
  const [warehouseBackupInput, setWarehouseBackupInput] = useState('');

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError(null);
      const [projRes, appRes] = await Promise.all([
        supabase
          .from('projects')
          .select('id, name, project_code, location')
          .eq('status', 'active')
          .order('location'),
        supabase.rpc('get_stock_in_approvers'),
      ]);

      if (projRes.error && projRes.error.code !== '42P01') throw projRes.error;
      if (appRes.error && appRes.error.code !== '42P01') throw appRes.error;

      setProjects(projRes.data || []);

      if (Array.isArray(appRes.data)) {
        setApprovers(appRes.data);
        const globalRow = appRes.data.find((row) => !row.project_id);
        if (globalRow) {
          setGlobalPrimaryEmail(globalRow.primary_approver_email || DEFAULT_GLOBAL_APPROVER_EMAIL);
          setGlobalBackupInput((globalRow.backup_approver_emails || []).join(', '));
        }
      } else {
        setApprovers([]);
      }
    } catch (err) {
      console.error('[StockInApproverManager] loadData error:', err);
      setFetchError(err?.message || t('common.error', 'Error'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveGlobalDefault = async (e) => {
    e.preventDefault();
    if (!canManage) {
      toast.error(t('settings.stockInApprovers.adminOnlyError'));
      return;
    }
    if (!isValidApproverEmail(globalPrimaryEmail)) {
      toast.error(t('settings.stockInApprovers.invalidPrimaryEmail'));
      return;
    }
    const backupCheck = normalizeBackupEmails(globalBackupInput, globalPrimaryEmail);
    if (!backupCheck.valid) {
      toast.error(
        t('settings.stockInApprovers.invalidBackupEmail', {
          emails: backupCheck.invalidEmails.join(', '),
        })
      );
      return;
    }

    try {
      setSavingGlobal(true);
      const { data, error } = await supabase.rpc('admin_upsert_stock_in_approver', {
        p_project_id: null,
        p_primary_email: globalPrimaryEmail.trim().toLowerCase(),
        p_backup_emails: backupCheck.emails,
      });
      if (error) throw error;

      toast.success(t('settings.stockInApprovers.savedSuccess'));
      if (data?.resolved?.primary && !data.resolved.primary.found) {
        toast(t('settings.stockInApprovers.userNotFoundWarning'), { icon: '!' });
      }
      await loadData();
    } catch (err) {
      console.error('Save global approver error:', err);
      toast.error(err?.message || t('settings.stockInApprovers.saveFailed'));
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleSaveWarehouseOverride = async (e) => {
    e.preventDefault();
    if (!canManage) {
      toast.error(t('settings.stockInApprovers.adminOnlyError'));
      return;
    }
    if (!selectedProjectId) {
      toast.error(t('settings.stockInApprovers.selectWarehouseError'));
      return;
    }
    if (!isValidApproverEmail(warehousePrimaryEmail)) {
      toast.error(t('settings.stockInApprovers.invalidPrimaryEmail'));
      return;
    }
    const backupCheck = normalizeBackupEmails(warehouseBackupInput, warehousePrimaryEmail);
    if (!backupCheck.valid) {
      toast.error(
        t('settings.stockInApprovers.invalidBackupEmail', {
          emails: backupCheck.invalidEmails.join(', '),
        })
      );
      return;
    }

    try {
      setSavingWarehouse(true);
      const { data, error } = await supabase.rpc('admin_upsert_stock_in_approver', {
        p_project_id: selectedProjectId,
        p_primary_email: warehousePrimaryEmail.trim().toLowerCase(),
        p_backup_emails: backupCheck.emails,
      });
      if (error) throw error;

      toast.success(t('settings.stockInApprovers.savedSuccess'));
      if (data?.resolved?.primary && !data.resolved.primary.found) {
        toast(t('settings.stockInApprovers.userNotFoundWarning'), { icon: '!' });
      }
      setSelectedProjectId('');
      setWarehousePrimaryEmail('');
      setWarehouseBackupInput('');
      await loadData();
    } catch (err) {
      console.error('Save warehouse approver error:', err);
      toast.error(err?.message || t('settings.stockInApprovers.saveFailed'));
    } finally {
      setSavingWarehouse(false);
    }
  };

  const handleDeleteOverride = async (rowId) => {
    if (!canManage) {
      toast.error(t('settings.stockInApprovers.adminOnlyError'));
      return;
    }
    try {
      setDeletingId(rowId);
      const { error } = await supabase.rpc('admin_delete_stock_in_approver', { p_id: rowId });
      if (error) throw error;
      toast.success(t('settings.stockInApprovers.deletedSuccess'));
      setPendingDeleteRow(null);
      await loadData();
    } catch (err) {
      console.error('Delete warehouse approver error:', err);
      toast.error(err?.message || t('settings.stockInApprovers.deleteFailed'));
    } finally {
      setDeletingId(null);
    }
  };

  const globalConfig = approvers.find((row) => !row.project_id) || null;
  const warehouseConfigs = approvers.filter((row) => Boolean(row.project_id));

  return (
    <div className="pt-4 mt-4 border-t border-border/60 space-y-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-primary shrink-0" />
            <span>{t('settings.stockInApprovers.title')}</span>
          </h4>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t('settings.stockInApprovers.subtitle')}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={loading}
          onClick={loadData}
          className="h-11 sm:h-8 text-xs gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{t('common.refresh', 'รีเฟรช')}</span>
        </Button>
      </div>

      {fetchError && !loading && (
        <DataStateBanner
          state="error"
          title={t('common.error', 'Error')}
          description={fetchError}
          onRetry={loadData}
        />
      )}

      {/* Global Default Fallback Approver */}
      <form
        onSubmit={handleSaveGlobalDefault}
        className="rounded-xl border border-border bg-muted/30 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>{t('settings.stockInApprovers.globalDefaultTitle')}</span>
          </span>
          {globalConfig?.primary && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                globalConfig.primary.found
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
              }`}
            >
              {globalConfig.primary.found ? (
                <>
                  <CheckCircle2 className="w-3 h-3" />
                  <span>
                    {globalConfig.primary.full_name || globalConfig.primary.email}
                    {globalConfig.primary.position ? ` (${globalConfig.primary.position})` : ''}
                  </span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3 h-3" />
                  <span>{t('settings.stockInApprovers.userNotRegistered')}</span>
                </>
              )}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <Label htmlFor="global-approver-email" className="text-xs font-medium">
              {t('settings.stockInApprovers.primaryEmailLabel')} *
            </Label>
            <Input
              id="global-approver-email"
              type="email"
              required
              disabled={!canManage || savingGlobal}
              value={globalPrimaryEmail}
              onChange={(e) => setGlobalPrimaryEmail(e.target.value)}
              placeholder={DEFAULT_GLOBAL_APPROVER_EMAIL}
              className="mt-1 h-11 sm:h-9 text-base sm:text-xs font-mono rounded-lg bg-background"
            />
          </div>

          <div>
            <Label htmlFor="global-backup-emails" className="text-xs font-medium">
              {t('settings.stockInApprovers.backupEmailsLabel')}
            </Label>
            <Input
              id="global-backup-emails"
              type="text"
              disabled={!canManage || savingGlobal}
              value={globalBackupInput}
              onChange={(e) => setGlobalBackupInput(e.target.value)}
              placeholder={t('settings.stockInApprovers.backupEmailsPlaceholder')}
              className="mt-1 h-11 sm:h-9 text-base sm:text-xs font-mono rounded-lg bg-background"
            />
          </div>
        </div>

        {canManage && (
          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              disabled={savingGlobal}
              className="h-11 sm:h-8 px-3 text-xs gap-1.5 rounded-lg cursor-pointer"
            >
              {savingGlobal ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{t('settings.stockInApprovers.saveGlobalBtn')}</span>
            </Button>
          </div>
        )}
      </form>

      {/* Per-Warehouse Override Form (Admin only) */}
      {canManage && (
        <form
          onSubmit={handleSaveWarehouseOverride}
          className="rounded-xl border border-border bg-card p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-foreground">
            {t('settings.stockInApprovers.addWarehouseOverrideTitle')}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <Label htmlFor="override-warehouse-select" className="text-xs font-medium">
                {t('stockIn.destinationWarehouse')} *
              </Label>
              <select
                id="override-warehouse-select"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                disabled={savingWarehouse}
                className="mt-1 w-full h-11 sm:h-9 px-2.5 text-base sm:text-xs rounded-lg border border-input bg-background text-foreground cursor-pointer"
              >
                <option value="">{t('stockIn.selectWarehouse')}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_code ? `[${p.project_code}] ` : ''}
                    {getStockInWarehouseName(p) || p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Label htmlFor="override-primary-email" className="text-xs font-medium">
                {t('settings.stockInApprovers.primaryEmailLabel')} *
              </Label>
              <Input
                id="override-primary-email"
                type="email"
                required
                disabled={savingWarehouse}
                value={warehousePrimaryEmail}
                onChange={(e) => setWarehousePrimaryEmail(e.target.value)}
                placeholder="approver@forth.co.th"
                className="mt-1 h-11 sm:h-9 text-base sm:text-xs font-mono rounded-lg bg-background"
              />
            </div>

            <div>
              <Label htmlFor="override-backup-emails" className="text-xs font-medium">
                {t('settings.stockInApprovers.backupEmailsLabel')}
              </Label>
              <Input
                id="override-backup-emails"
                type="text"
                disabled={savingWarehouse}
                value={warehouseBackupInput}
                onChange={(e) => setWarehouseBackupInput(e.target.value)}
                placeholder={t('settings.stockInApprovers.backupEmailsPlaceholder')}
                className="mt-1 h-11 sm:h-9 text-base sm:text-xs font-mono rounded-lg bg-background"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={savingWarehouse}
              className="h-11 sm:h-8 px-3 text-xs gap-1.5 rounded-lg cursor-pointer"
            >
              {savingWarehouse ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>{t('settings.stockInApprovers.saveWarehouseBtn')}</span>
            </Button>
          </div>
        </form>
      )}

      {/* Warehouse Overrides Table */}
      <div className="border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <Table aria-label={t('settings.stockInApprovers.title')}>
            <TableHeader className="bg-muted/50 text-xs">
              <TableRow>
                <TableHead>{t('stockIn.destinationWarehouse')}</TableHead>
                <TableHead>{t('settings.stockInApprovers.primaryEmailLabel')}</TableHead>
                <TableHead>{t('settings.stockInApprovers.resolvedUserCol')}</TableHead>
                <TableHead>{t('settings.stockInApprovers.backupEmailsLabel')}</TableHead>
                {canManage && <TableHead className="text-right">{t('common.actions')}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody className="text-xs">
              {warehouseConfigs.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={canManage ? 5 : 4}
                    className="text-center py-5 text-muted-foreground"
                  >
                    {t('settings.stockInApprovers.noWarehouseOverrides')}
                  </TableCell>
                </TableRow>
              ) : (
                warehouseConfigs.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium">
                      {row.project_code ? (
                        <span className="font-mono text-emerald-600 dark:text-emerald-400 mr-1">
                          [{row.project_code}]
                        </span>
                      ) : null}
                      {getStockInWarehouseName({
                        location: row.project_location,
                        name: row.project_name,
                      }) || '-'}
                    </TableCell>
                    <TableCell className="font-mono">{row.primary_approver_email}</TableCell>
                    <TableCell>
                      {row.primary?.found ? (
                        <div>
                          <div className="font-medium text-foreground">
                            {row.primary.full_name || row.primary.email}
                          </div>
                          {row.primary.position && (
                            <div className="text-[11px] text-muted-foreground">
                              {row.primary.position}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400">
                          {t('settings.stockInApprovers.userNotRegistered')}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-muted-foreground">
                      {(row.backup_approver_emails || []).length > 0
                        ? row.backup_approver_emails.join(', ')
                        : '-'}
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={deletingId === row.id}
                          onClick={() => setPendingDeleteRow(row)}
                          aria-label={t('common.delete')}
                          className="h-11 w-11 sm:h-8 sm:w-8 text-muted-foreground hover:text-destructive cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Confirm Delete Warehouse Approver Override */}
      <AlertDialog
        open={Boolean(pendingDeleteRow)}
        onOpenChange={(open) => {
          if (!open && !deletingId) setPendingDeleteRow(null);
        }}
      >
        <AlertDialogContent
          onEscapeKeyDown={(e) => {
            if (deletingId) e.preventDefault();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <AlertTriangle className="w-5 h-5 text-destructive shrink-0" aria-hidden="true" />
              {t('settings.stockInApprovers.deleteConfirmTitle', 'Delete Warehouse Approver Override?')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground">
              {t('settings.stockInApprovers.deleteConfirmDesc', 'This warehouse will fall back to the Global Default Approver.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {pendingDeleteRow && (
            <div className="rounded-lg border border-border/70 bg-muted/40 p-3 text-xs space-y-1">
              <div className="font-semibold text-foreground">
                {getStockInWarehouseName({
                  location: pendingDeleteRow.project_location,
                  name: pendingDeleteRow.project_name,
                }) || '-'}
              </div>
              <div className="font-mono text-muted-foreground">
                {pendingDeleteRow.primary_approver_email}
              </div>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel
              type="button"
              disabled={Boolean(deletingId)}
              onClick={() => setPendingDeleteRow(null)}
              className="cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              type="button"
              disabled={Boolean(deletingId)}
              onClick={() => pendingDeleteRow && handleDeleteOverride(pendingDeleteRow.id)}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground cursor-pointer"
            >
              {deletingId ? t('common.processing', 'Processing...') : t('common.delete', 'Delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default StockInApproverManager;

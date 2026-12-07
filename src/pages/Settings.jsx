import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  Settings as SettingsIcon, AppWindow, Package, ShieldCheck, 
  Database, Server, Save, ChevronDown, ChevronRight, RefreshCw, Lock, Eye, AlertTriangle, Globe, Bot, Wrench
} from 'lucide-react';
import { APP_CONFIG } from '@/config/appConfig';
import toast from 'react-hot-toast';
import DefaultPasswordManager from '@/components/settings/DefaultPasswordManager';
import GeminiApiKeyManager from '@/components/settings/GeminiApiKeyManager';
import StockInApproverManager from '@/components/settings/StockInApproverManager';
import { useTranslation } from '@/i18n';
import LanguageSwitcher from '@/components/common/LanguageSwitcher';

const Settings = () => {
  const { can, isSuperAdmin } = useAuth();
  const { t } = useTranslation();
  const canUpdate = can('settings.update');

  const [loading, setLoading] = useState(true);
  const [savingCategory, setSavingCategory] = useState(null);
  const [dbConnected, setDbConnected] = useState(true);
  const [systemStats, setSystemStats] = useState({ projects: 0, users: 0, roles: 0 });
  const [persistedMaintenanceEnabled, setPersistedMaintenanceEnabled] = useState(false);
  const [confirmEnableMaintenance, setConfirmEnableMaintenance] = useState(false);

  // Open/Close Accordion Sections
  const [openSections, setOpenSections] = useState({
    app: true,
    inventory: true,
    security: false,
    gemini: false,
    storage: false,
    system: false,
    maintenance: false
  });

  // App Settings State
  const [appForm, setAppForm] = useState({
    app_name: APP_CONFIG.name,
    company_name: '',
    app_subtitle: APP_CONFIG.subtitle
  });

  // Inventory Settings State
  const [inventoryForm, setInventoryForm] = useState({
    low_stock_threshold: 10,
    require_withdrawal_purpose: true,
    allow_inactive_project_view: true,
    allow_item_deletion: true,
    allow_direct_stock_adjustment: false
  });

  // Maintenance Mode State (SUPER Only)
  const [maintenanceForm, setMaintenanceForm] = useState({
    enabled: false,
    message: '',
    estimated_end: ''
  });

  const toggleSection = (sectionKey) => {
    setOpenSections(prev => ({ ...prev, [sectionKey]: !prev[sectionKey] }));
  };

  const fetchSettingsFromDb = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('admin_get_system_settings');
      if (error) {
        console.error('[Settings] Unable to load system settings:', error.code);
        throw error;
      }

      if (data) {
        if (data.app_name !== undefined) {
          setAppForm({
            app_name: data.app_name || APP_CONFIG.name,
            company_name: data.company_name || '',
            app_subtitle: data.app_subtitle || APP_CONFIG.subtitle
          });
        }
        if (data.low_stock_threshold !== undefined || data.allow_item_deletion !== undefined || data.allow_direct_stock_adjustment !== undefined) {
          setInventoryForm({
            low_stock_threshold: Number(data.low_stock_threshold) || 10,
            require_withdrawal_purpose: data.require_withdrawal_purpose ?? true,
            allow_inactive_project_view: data.allow_inactive_project_view ?? true,
            allow_item_deletion: data.allow_item_deletion !== undefined ? Boolean(data.allow_item_deletion) : true,
            allow_direct_stock_adjustment: data.allow_direct_stock_adjustment !== undefined ? Boolean(data.allow_direct_stock_adjustment) : false
          });
        }
        if (data.maintenance_mode && typeof data.maintenance_mode === 'object') {
          const isEnabled = Boolean(data.maintenance_mode.enabled);
          setPersistedMaintenanceEnabled(isEnabled);
          setMaintenanceForm({
            enabled: isEnabled,
            message: typeof data.maintenance_mode.message === 'string' ? data.maintenance_mode.message : '',
            estimated_end: typeof data.maintenance_mode.estimated_end === 'string' ? data.maintenance_mode.estimated_end : ''
          });
        }
      }
      setDbConnected(true);
    } catch (e) {
      setDbConnected(false);
      console.warn('Using fallback settings:', e);
    }
  }, []);

  const fetchStats = useCallback(async () => {
    try {
      const [{ count: pCount }, { count: uCount }, { count: rCount }] = await Promise.all([
        supabase.from('projects').select('*', { count: 'exact', head: true }).eq('status', 'active'),
        supabase.from('profiles').select('*', { count: 'exact', head: true }),
        supabase.from('roles').select('*', { count: 'exact', head: true })
      ]);
      setSystemStats({
        projects: pCount || 0,
        users: uCount || 0,
        roles: rCount || 0
      });
    } catch (e) {
      console.warn('Failed to load stats:', e);
    }
  }, []);

  const fetchInitialSettings = useCallback(async () => {
    try {
      setLoading(true);
      await Promise.all([fetchSettingsFromDb(), fetchStats()]);
    } catch (error) {
      console.error('Fetch Settings Error:', error);
      toast.error(t('settings.toasts.fetchError', 'Failed to load system settings'));
    } finally {
      setLoading(false);
    }
  }, [fetchSettingsFromDb, fetchStats, t]);

  useEffect(() => {
    fetchInitialSettings();
  }, [fetchInitialSettings]);

  const handleSaveAppSettings = async (e) => {
    e.preventDefault();
    if (!canUpdate) return toast.error(t('settings.toasts.permissionDenied', { perm: 'settings.update', defaultValue: 'Permission denied. Requires settings.update' }));

    try {
      setSavingCategory('app');
      const payload = {
        app_name: appForm.app_name.trim() || APP_CONFIG.name,
        company_name: appForm.company_name.trim(),
        app_subtitle: appForm.app_subtitle.trim() || APP_CONFIG.subtitle
      };

      const { data, error } = await supabase.rpc('admin_update_system_settings', {
        p_settings: payload,
        p_category: 'application'
      });

      if (error) {
        if (error.code === 'PGRST202' || error.status === 404) {
          toast.error(t('settings.toasts.saveFailed', 'Failed to save settings'));
          return;
        }
        throw error;
      }

      if (data?.success) {
        toast.success(t('settings.toasts.appSaved', 'Application and footer settings saved successfully'));
        window.dispatchEvent(new Event('stockflow:settings-updated'));
      }
    } catch (error) {
      console.error('Save App Settings Error:', error);
      toast.error(error.message || t('settings.toasts.saveFailed', 'Failed to save settings'));
    } finally {
      setSavingCategory(null);
    }
  };

  const handleSaveInventorySettings = async (e) => {
    e.preventDefault();
    if (!canUpdate) return toast.error(t('settings.toasts.permissionDenied', { perm: 'settings.update', defaultValue: 'Permission denied. Requires settings.update' }));

    try {
      setSavingCategory('inventory');
      const payload = {
        low_stock_threshold: Number(inventoryForm.low_stock_threshold) || 10,
        require_withdrawal_purpose: Boolean(inventoryForm.require_withdrawal_purpose),
        allow_inactive_project_view: Boolean(inventoryForm.allow_inactive_project_view),
        allow_item_deletion: Boolean(inventoryForm.allow_item_deletion),
        allow_direct_stock_adjustment: Boolean(inventoryForm.allow_direct_stock_adjustment)
      };

      const { data, error } = await supabase.rpc('admin_update_system_settings', {
        p_settings: payload,
        p_category: 'inventory'
      });

      if (error) throw error;
      if (data?.success) {
        toast.success(t('settings.toasts.inventorySaved', 'Inventory and withdrawal rules saved successfully'));
        window.dispatchEvent(new Event('stockflow:settings-updated'));
      }
    } catch (error) {
      console.error('Save Inventory Settings Error:', error);
      toast.error(error.message || t('settings.toasts.saveFailed', 'Failed to save settings'));
    } finally {
      setSavingCategory(null);
    }
  };

  const executeSaveMaintenanceSettings = async () => {
    if (!isSuperAdmin) {
      return toast.error(t('settings.maintenance.superOnlyError', 'Only System Administrator (SUPER) can modify Maintenance Mode'));
    }

    setSavingCategory('maintenance');
    try {
      const nextEnabled = Boolean(maintenanceForm.enabled);
      const payload = {
        maintenance_mode: {
          enabled: nextEnabled,
          message: (maintenanceForm.message || '').trim(),
          estimated_end: (maintenanceForm.estimated_end || '').trim()
        }
      };

      const { error } = await supabase.rpc('admin_update_system_settings', {
        p_settings: payload,
        p_category: 'maintenance'
      });

      if (error) throw error;

      setPersistedMaintenanceEnabled(nextEnabled);
      setConfirmEnableMaintenance(false);
      toast.success(
        nextEnabled
          ? t('settings.maintenance.enabledToast', 'Maintenance Mode enabled — regular users are now blocked')
          : t('settings.maintenance.disabledToast', 'Maintenance Mode disabled — system is back online')
      );
      window.dispatchEvent(new Event('stockflow:settings-updated'));
    } catch (error) {
      console.error('Save Maintenance Settings Error:', error);
      toast.error(error.message || t('settings.toasts.saveFailed', 'Failed to save settings'));
    } finally {
      setSavingCategory(null);
    }
  };

  const handleSaveMaintenanceSettings = async (e) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      return toast.error(t('settings.maintenance.superOnlyError', 'Only System Administrator (SUPER) can modify Maintenance Mode'));
    }
    if (maintenanceForm.enabled && !persistedMaintenanceEnabled) {
      setConfirmEnableMaintenance(true);
      return;
    }
    await executeSaveMaintenanceSettings();
  };

  return (
    <div className="space-y-6 pb-16 max-w-5xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <SettingsIcon className="w-7 h-7 text-primary" />
            {t('settings.title', 'System Settings')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {t('settings.subtitleNoSmtp', 'Manage system preferences, inventory rules, AI Copilot, and security configurations')}
          </p>
        </div>

        <Button
          variant="outline"
          onClick={fetchInitialSettings}
          disabled={loading}
          className="h-11 sm:h-9 rounded-lg font-semibold flex items-center gap-2 text-xs cursor-pointer shadow-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? t('common.loading', 'Loading...') : t('common.refresh', 'Refresh')}
        </Button>
      </div>

      {/* Read-only permission notice */}
      {!canUpdate && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 flex items-center gap-2 text-xs">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{t('settings.readOnlyNotice', { perm: 'settings.update', defaultValue: 'Your account has read-only access to settings (Requires settings.update to save changes)' })}</span>
        </div>
      )}

      {/* SECTION 1: Application & Footer Settings */}
      <Card className="rounded-xl bg-card border border-border shadow-xs overflow-hidden">
        <CardHeader className="p-0">
          <button
            type="button"
            aria-expanded={openSections.app}
            aria-controls="settings-section-app"
            onClick={() => toggleSection('app')}
            className="w-full text-left px-6 py-4 cursor-pointer hover:bg-muted/40 transition-colors flex flex-row items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <div className="flex items-center gap-2.5">
              <AppWindow className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
              <div>
                <CardTitle className="text-base font-bold">{t('settings.sections.app.title', '1. Application & Footer')}</CardTitle>
                <CardDescription className="text-xs">{t('settings.sections.app.description', 'System name, organization, description, and footer display')}</CardDescription>
              </div>
            </div>
            {openSections.app ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />}
          </button>
        </CardHeader>

        {openSections.app && (
          <CardContent id="settings-section-app" className="pt-2 pb-6 space-y-4 border-t border-border/40">
            <form onSubmit={handleSaveAppSettings} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="app_name" className="text-xs font-semibold">{t('settings.app.appName', 'Application Name')}</Label>
                  <Input
                    id="app_name"
                    required
                    disabled={!canUpdate}
                    value={appForm.app_name}
                    onChange={(e) => setAppForm(prev => ({ ...prev, app_name: e.target.value }))}
                    className="mt-1 h-11 sm:h-9 text-base sm:text-xs rounded-lg bg-background border border-input"
                  />
                </div>

                <div>
                  <Label htmlFor="company_name" className="text-xs font-semibold">{t('settings.app.companyName', 'Company / Organization')}</Label>
                  <Input
                    id="company_name"
                    disabled={!canUpdate}
                    placeholder={t('settings.app.companyPlaceholder', 'e.g. Forth Co., Ltd. (optional)')}
                    value={appForm.company_name}
                    onChange={(e) => setAppForm(prev => ({ ...prev, company_name: e.target.value }))}
                    className="mt-1 h-11 sm:h-9 text-base sm:text-xs rounded-lg bg-background border border-input"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="app_subtitle" className="text-xs font-semibold">{t('settings.app.appSubtitle', 'Application Subtitle')}</Label>
                <Input
                  id="app_subtitle"
                  disabled={!canUpdate}
                  value={appForm.app_subtitle}
                  onChange={(e) => setAppForm(prev => ({ ...prev, app_subtitle: e.target.value }))}
                  className="mt-1 h-11 sm:h-9 text-base sm:text-xs rounded-lg bg-background border border-input"
                />
              </div>

              {/* Version & Build Info (Read-only) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="settings_app_version" className="text-xs font-semibold text-muted-foreground">{t('settings.app.appVersion', 'Application Version (Build Metadata)')}</Label>
                  <Input
                    id="settings_app_version"
                    disabled
                    value={`v${APP_CONFIG.version}`}
                    className="mt-1 h-11 sm:h-9 text-base sm:text-xs rounded-lg bg-muted/40 text-muted-foreground font-mono cursor-not-allowed border border-input"
                  />
                </div>

                <div>
                  <Label htmlFor="settings_app_env" className="text-xs font-semibold text-muted-foreground">{t('settings.app.environment', 'Environment')}</Label>
                  <Input
                    id="settings_app_env"
                    disabled
                    value={import.meta.env.MODE || 'production'}
                    className="mt-1 h-11 sm:h-9 text-base sm:text-xs rounded-lg bg-muted/40 text-muted-foreground font-mono uppercase cursor-not-allowed border border-input"
                  />
                </div>
              </div>

              {/* System Language Preference */}
              <div className="p-3.5 rounded-lg border border-border/60 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-primary" />
                    {t('settings.app.displayLanguage', 'Display Language')}
                  </Label>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {t('settings.defaultLangDesc', 'Configure application default display language (Thai / English)')}
                  </p>
                </div>
                <div className="shrink-0">
                  <LanguageSwitcher />
                </div>
              </div>

              {/* Live Preview Box */}
              <div className="p-3.5 rounded-lg bg-muted/30 border border-border/50 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                  <Eye className="w-3.5 h-3.5" />
                  <span>{t('settings.app.liveFooterPreview', 'Live Footer Preview:')}</span>
                </div>
                <div className="p-2.5 rounded-lg bg-background border border-border/50 text-xs text-muted-foreground flex flex-wrap items-center gap-2 justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-primary" />
                    <span className="font-semibold text-foreground">© {APP_CONFIG.year} {appForm.app_name || APP_CONFIG.name}</span>
                    <span>•</span>
                    <span className="text-[11px]">{appForm.app_subtitle || APP_CONFIG.subtitle}</span>
                    {appForm.company_name && (
                      <>
                        <span>•</span>
                        <span className="text-[11px] font-medium text-foreground/80">{appForm.company_name}</span>
                      </>
                    )}
                  </div>
                  <span className="text-[10px] font-mono bg-muted px-2 py-0.5 rounded-full">v{APP_CONFIG.version}</span>
                </div>
              </div>

              {canUpdate && (
                <div className="flex justify-end pt-2">
                  <Button type="submit" disabled={savingCategory === 'app'} className="h-11 sm:h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground flex items-center gap-2 text-xs font-semibold cursor-pointer shadow-xs">
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    {savingCategory === 'app' ? t('settings.app.savingBtn', 'Saving...') : t('settings.app.saveBtn', 'Save App & Footer Settings')}
                  </Button>
                </div>
              )}
            </form>
          </CardContent>
        )}
      </Card>

      {/* SECTION 2: Inventory & Withdrawal Rules */}
      <Card className="rounded-xl bg-card border border-border shadow-xs overflow-hidden">
        <CardHeader className="p-0">
          <button
            type="button"
            aria-expanded={openSections.inventory}
            aria-controls="settings-section-inventory"
            onClick={() => toggleSection('inventory')}
            className="w-full text-left px-6 py-4 cursor-pointer hover:bg-muted/40 transition-colors flex flex-row items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <div className="flex items-center gap-2.5">
              <Package className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />
              <div>
                <CardTitle className="text-base font-bold">{t('settings.sections.inventory.title', '2. Inventory & Withdrawal Rules')}</CardTitle>
                <CardDescription className="text-xs">{t('settings.sections.inventory.description', 'Configure low-stock threshold, withdrawal purpose requirements, and transaction policies')}</CardDescription>
              </div>
            </div>
            {openSections.inventory ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />}
          </button>
        </CardHeader>

        {openSections.inventory && (
          <CardContent id="settings-section-inventory" className="pt-2 pb-6 space-y-4 border-t border-border/40">
            <form onSubmit={handleSaveInventorySettings} className="space-y-4">
              {/* Read-only Approval Policy Alert */}
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs space-y-1">
                <span className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  {t('settings.inventory.policyTitle', 'Approval Policy: All-or-Nothing (Enforced by system to prevent negative stock)')}
                </span>
                <p className="text-[11px] leading-relaxed opacity-90 pl-5.5">
                  {t('settings.inventory.policyDesc', 'StockFlow enforces atomic all-or-nothing approvals. If any requested item lacks sufficient stock, approvers cannot partially fulfill the order and must reject the entire request to maintain inventory integrity.')}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="low_stock_threshold" className="text-xs font-semibold">{t('settings.inventory.lowStockThreshold', 'Default Low Stock Threshold')}</Label>
                  <Input
                    id="low_stock_threshold"
                    type="number"
                    min="0"
                    disabled={!canUpdate}
                    value={inventoryForm.low_stock_threshold}
                    onChange={(e) => setInventoryForm(prev => ({ ...prev, low_stock_threshold: e.target.value }))}
                    className="mt-1 h-11 sm:h-9 text-base sm:text-xs rounded-lg bg-background border border-input"
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {t('settings.inventory.lowStockThresholdHint', '* When inventory falls below this threshold, items display a "Low Stock" badge in inventory')}
                  </p>
                </div>

                <div className="space-y-3 pt-1">
                  <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canUpdate}
                      checked={inventoryForm.require_withdrawal_purpose}
                      onChange={(e) => setInventoryForm(prev => ({ ...prev, require_withdrawal_purpose: e.target.checked }))}
                      className="rounded text-primary focus:ring-primary h-4 w-4"
                    />
                    <span>{t('settings.inventory.requirePurpose', 'Require purpose for all withdrawal requests')}</span>
                  </label>

                  <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canUpdate}
                      checked={inventoryForm.allow_inactive_project_view}
                      onChange={(e) => setInventoryForm(prev => ({ ...prev, allow_inactive_project_view: e.target.checked }))}
                      className="rounded text-primary focus:ring-primary h-4 w-4"
                    />
                    <span>{t('settings.inventory.allowInactiveView', 'Allow users to view history and balances from inactive projects')}</span>
                  </label>

                  <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canUpdate}
                      checked={inventoryForm.allow_item_deletion}
                      onChange={(e) => setInventoryForm(prev => ({ ...prev, allow_item_deletion: e.target.checked }))}
                      className="rounded text-primary focus:ring-primary h-4 w-4"
                    />
                    <span>{t('settings.inventory.allowItemDeletion', 'Enable Item Deletion Button')}</span>
                  </label>

                  <div className="space-y-1.5 pt-1 border-t border-border/40">
                    <label className="flex items-center gap-2.5 text-xs font-bold text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canUpdate}
                        checked={inventoryForm.allow_direct_stock_adjustment}
                        onChange={(e) => setInventoryForm(prev => ({ ...prev, allow_direct_stock_adjustment: e.target.checked }))}
                        className="rounded text-primary focus:ring-primary h-4 w-4"
                      />
                      <span>{t('settings.inventory.allowDirectStockAdjustment', 'Enable Current Stock Editing on Master Items')}</span>
                    </label>
                    <div className="pl-6.5 text-[11px] text-amber-800 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 p-2 rounded-lg">
                      {t('settings.inventory.directStockAdjustmentWarning', 'Warning: Adjust physical stock before enabling direct stock editing.')}
                    </div>
                  </div>
                </div>
              </div>

              {canUpdate && (
                <div className="flex justify-end pt-2">
                  <Button type="submit" disabled={savingCategory === 'inventory'} className="h-11 sm:h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground flex items-center gap-2 text-xs font-semibold cursor-pointer shadow-xs">
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    {savingCategory === 'inventory' ? t('settings.inventory.savingBtn', 'Saving...') : t('settings.inventory.saveBtn', 'Save Inventory Rules')}
                  </Button>
                </div>
              )}
            </form>

            <StockInApproverManager canManage={canUpdate || isSuperAdmin} />
          </CardContent>
        )}
      </Card>

      {/* SECTION 3: User & Security Policy */}
      <Card className="rounded-xl bg-card border border-border shadow-xs overflow-hidden">
        <CardHeader className="p-0">
          <button
            type="button"
            aria-expanded={openSections.security}
            aria-controls="settings-section-security"
            onClick={() => toggleSection('security')}
            className="w-full text-left px-6 py-4 cursor-pointer hover:bg-muted/40 transition-colors flex flex-row items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
              <div>
                <CardTitle className="text-base font-bold">{t('settings.sections.security.title', '3. User & Security Policy')}</CardTitle>
                <CardDescription className="text-xs">{t('settings.sections.security.description', 'Password policy, user account management, and application-level security')}</CardDescription>
              </div>
            </div>
            {openSections.security ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />}
          </button>
        </CardHeader>

        {openSections.security && (
          <CardContent id="settings-section-security" className="pt-2 pb-6 space-y-4 border-t border-border/40 text-xs">
            {/* Default Reset Password Manager */}
            <DefaultPasswordManager canUpdate={canUpdate} />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="p-3.5 rounded-lg bg-muted/30 border border-border/50 space-y-2">
                <span className="font-bold text-foreground block text-sm">{t('settings.securityPolicy.passwordPolicyTitle', 'Password Policy')}</span>
                <ul className="list-disc list-inside text-muted-foreground space-y-1">
                  <li>{t('settings.securityPolicy.passwordReq1', 'Passwords must be at least 12 characters and include uppercase, lowercase, numbers, and special characters')}</li>
                  <li>{t('settings.securityPolicy.passwordReq2', 'Support for generating secure temporary passwords (Set Random Default) in settings')}</li>
                  <li><strong className="text-foreground">{t('settings.securityPolicy.vaultTitle', 'Secure Vault Storage:')}</strong> {t('settings.securityPolicy.vaultDesc', 'Passwords are encrypted and stored server-side. They are never returned to the client or displayed on screen under any circumstances.')}</li>
                </ul>
              </div>

              <div className="p-3.5 rounded-lg bg-muted/30 border border-border/50 space-y-2">
                <span className="font-bold text-foreground block text-sm">{t('settings.securityPolicy.lifecycleTitle', 'User Account Lifecycle & Protection')}</span>
                <ul className="list-disc list-inside text-muted-foreground space-y-1">
                  <li><strong className="text-foreground font-semibold">{t('settings.securityPolicy.inactiveRecommendTitle', 'Recommended: Inactive Status:')}</strong> {t('settings.securityPolicy.inactiveRecommendDesc', 'Accounts with transaction history should be marked Inactive rather than permanently deleted.')}</li>
                  <li><strong className="text-foreground font-bold">{t('settings.securityPolicy.lastAdminTitle', 'Last Admin Protection:')}</strong> {t('settings.securityPolicy.lastAdminDesc', 'Prevents deleting or demoting the last active administrator across both client UI and database triggers.')}</li>
                </ul>
              </div>
            </div>
          </CardContent>
        )}

      </Card>

      {/* SECTION 4: AI Copilot (Google Gemini) */}
      <Card className="rounded-xl bg-card border border-border shadow-xs overflow-hidden">
        <CardHeader className="p-0">
          <button
            type="button"
            aria-expanded={openSections.gemini}
            aria-controls="settings-section-gemini"
            onClick={() => toggleSection('gemini')}
            className="w-full text-left px-6 py-4 cursor-pointer hover:bg-muted/40 transition-colors flex flex-row items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <div className="flex items-center gap-2.5">
              <Bot className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
              <div>
                <CardTitle className="text-base font-bold">{t('settings.sections.gemini.title', '4. AI Copilot (Google Gemini)')}</CardTitle>
                <CardDescription className="text-xs">{t('settings.sections.gemini.description', 'Configure Gemini API Key and settings for StockFlow Copilot AI assistant')}</CardDescription>
              </div>
            </div>
            {openSections.gemini ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />}
          </button>
        </CardHeader>

        {openSections.gemini && (
          <CardContent id="settings-section-gemini" className="pt-2 pb-6 border-t border-border/40 text-xs">
            <GeminiApiKeyManager canUpdate={canUpdate} />
          </CardContent>
        )}
      </Card>

      {/* SECTION 5: Storage & Notifications Status */}
      <Card className="rounded-xl bg-card border border-border shadow-xs overflow-hidden">
        <CardHeader className="p-0">
          <button
            type="button"
            aria-expanded={openSections.storage}
            aria-controls="settings-section-storage"
            onClick={() => toggleSection('storage')}
            className="w-full text-left px-6 py-4 cursor-pointer hover:bg-muted/40 transition-colors flex flex-row items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <div className="flex items-center gap-2.5">
              <Database className="w-5 h-5 text-cyan-600 shrink-0" aria-hidden="true" />
              <div>
                <CardTitle className="text-base font-bold">{t('settings.sections.storage.title', '5. Storage Status')}</CardTitle>
                <CardDescription className="text-xs">{t('settings.sections.storage.description', 'Status of Object Storage and image asset policies')}</CardDescription>
              </div>
            </div>
            {openSections.storage ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />}
          </button>
        </CardHeader>

        {openSections.storage && (
          <CardContent id="settings-section-storage" className="pt-2 pb-6 border-t border-border/40 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-muted/30 border border-border/50 space-y-1">
                <span className="text-muted-foreground text-[11px] block">{t('settings.storage.provider', 'Provider')}</span>
                <span className="font-bold text-sm text-foreground">{t('settings.storage.r2ProviderValue', 'Cloudflare R2 (S3 Presigned URLs)')}</span>
              </div>

              <div className="p-3 rounded-lg bg-muted/30 border border-border/50 space-y-1">
                <span className="text-muted-foreground text-[11px] block">{t('settings.storage.maxFileSize', 'Max File Size')}</span>
                <span className="font-bold text-sm text-emerald-600 dark:text-emerald-400">{t('settings.storage.maxFileSizeValue', '5 MB (JPG / PNG / WebP)')}</span>
              </div>

              <div className="p-3 rounded-lg bg-muted/30 border border-border/50 space-y-1">
                <span className="text-muted-foreground text-[11px] block">{t('settings.storage.emailDeliveryLabel', 'Email Delivery (SMTP)')}</span>
                <span className="font-bold text-sm text-muted-foreground">{t('settings.storage.emailDecommissioned', 'Decommissioned (In-App Notifications Active)')}</span>
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      {/* SECTION 6: System Information */}
      <Card className="rounded-xl bg-card border border-border shadow-xs overflow-hidden">
        <CardHeader className="p-0">
          <button
            type="button"
            aria-expanded={openSections.system}
            aria-controls="settings-section-system"
            onClick={() => toggleSection('system')}
            className="w-full text-left px-6 py-4 cursor-pointer hover:bg-muted/40 transition-colors flex flex-row items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <div className="flex items-center gap-2.5">
              <Server className="w-5 h-5 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
              <div>
                <CardTitle className="text-base font-bold">{t('settings.sections.system.title', '6. System Information')}</CardTitle>
                <CardDescription className="text-xs">{t('settings.sections.system.description', 'Summary of version metadata, environment, and database connectivity')}</CardDescription>
              </div>
            </div>
            {openSections.system ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />}
          </button>
        </CardHeader>

        {openSections.system && (
          <CardContent id="settings-section-system" className="pt-2 pb-6 border-t border-border/40 text-xs space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 text-center">
              <div className="p-3 rounded-lg bg-muted/30 border border-border/50">
                <span className="text-[10px] text-muted-foreground block">{t('settings.system.version', 'Version')}</span>
                <span className="font-mono font-bold text-xs text-primary">v{APP_CONFIG.version}</span>
              </div>

              <div className="p-3 rounded-lg bg-muted/30 border border-border/50">
                <span className="text-[10px] text-muted-foreground block">{t('settings.system.environment', 'Environment')}</span>
                <span className="font-mono font-bold text-xs uppercase">{import.meta.env.MODE || 'production'}</span>
              </div>

              <div className="p-3 rounded-lg bg-muted/30 border border-border/50">
                <span className="text-[10px] text-muted-foreground block">{t('settings.system.database', 'Database')}</span>
                <span className={`font-bold text-xs ${dbConnected ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive'}`}>
                  {dbConnected
                    ? t('settings.system.connected', 'Connected')
                    : t('settings.system.disconnected', 'Unavailable')}
                </span>
              </div>

              <div className="p-3 rounded-lg bg-muted/30 border border-border/50">
                <span className="text-[10px] text-muted-foreground block">{t('common.allProjects', 'Projects')}</span>
                <span className="font-bold text-xs text-foreground">
                  {t('settings.system.projects', { count: systemStats.projects, defaultValue: `${systemStats.projects} Projects` })}
                </span>
              </div>

              <div className="p-3 rounded-lg bg-muted/30 border border-border/50">
                <span className="text-[10px] text-muted-foreground block">{t('common.users', 'Users')}</span>
                <span className="font-bold text-xs text-foreground">
                  {t('settings.system.users', { count: systemStats.users, defaultValue: `${systemStats.users} Users` })}
                </span>
              </div>

              <div className="p-3 rounded-lg bg-muted/30 border border-border/50">
                <span className="text-[10px] text-muted-foreground block">{t('common.allRoles', 'Roles')}</span>
                <span className="font-bold text-xs text-foreground font-mono tabular-nums">
                  {t('settings.system.roles', { count: systemStats.roles, defaultValue: `${systemStats.roles} Roles` })}
                </span>
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      {/* SECTION 7: Maintenance Mode (SUPER Only) */}
      {isSuperAdmin && (
        <Card className={`rounded-xl bg-card border shadow-xs overflow-hidden ${maintenanceForm.enabled ? 'border-amber-500/50' : 'border-border'}`}>
          <CardHeader className="p-0">
            <button
              type="button"
              aria-expanded={openSections.maintenance}
              aria-controls="settings-section-maintenance"
              onClick={() => toggleSection('maintenance')}
              className="w-full text-left px-6 py-4 cursor-pointer hover:bg-muted/40 transition-colors flex flex-row items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <div className="flex items-center gap-2.5">
                <Wrench className={`w-5 h-5 shrink-0 ${maintenanceForm.enabled ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`} aria-hidden="true" />
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-base font-bold">
                      {t('settings.sections.maintenance.title', '7. Maintenance Mode (SUPER Only)')}
                    </CardTitle>
                    {maintenanceForm.enabled && (
                      <span className="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                        {t('settings.maintenance.activeBadge', 'ACTIVE')}
                      </span>
                    )}
                  </div>
                  <CardDescription className="text-xs">
                    {t('settings.sections.maintenance.description', 'Temporarily block regular users from accessing the system during maintenance')}
                  </CardDescription>
                </div>
              </div>
              {openSections.maintenance ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />}
            </button>
          </CardHeader>

          {openSections.maintenance && (
            <CardContent id="settings-section-maintenance" className="pt-4 pb-6 border-t border-border/40">
              <form onSubmit={handleSaveMaintenanceSettings} className="space-y-4">
                <div className="flex items-center justify-between gap-4 p-3.5 rounded-lg bg-muted/30 border border-border/60">
                  <div className="space-y-0.5">
                    <Label htmlFor="maintenance_enabled" className="text-sm font-semibold cursor-pointer">
                      {t('settings.maintenance.toggleLabel', 'Enable Maintenance Mode')}
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      {t('settings.maintenance.toggleHelp', 'When enabled, only System Administrator (SUPER) can access the app.')}
                    </p>
                  </div>
                  <button
                    id="maintenance_enabled"
                    type="button"
                    role="switch"
                    aria-checked={maintenanceForm.enabled}
                    aria-label={t('settings.maintenance.toggleLabel', 'Enable Maintenance Mode')}
                    disabled={savingCategory === 'maintenance'}
                    onClick={() => setMaintenanceForm(prev => ({ ...prev, enabled: !prev.enabled }))}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 ${
                      maintenanceForm.enabled ? 'bg-amber-500' : 'bg-muted-foreground/30'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                        maintenanceForm.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="maintenance_message" className="text-xs font-medium">
                    {t('settings.maintenance.messageLabel', 'Notice Message (Optional)')}
                  </Label>
                  <textarea
                    id="maintenance_message"
                    rows={3}
                    value={maintenanceForm.message}
                    onChange={(e) => setMaintenanceForm(prev => ({ ...prev, message: e.target.value }))}
                    disabled={savingCategory === 'maintenance'}
                    placeholder={t('settings.maintenance.messagePlaceholder', 'e.g. Upgrading database and inventory services. Please try again later.')}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="maintenance_estimated_end" className="text-xs font-medium">
                    {t('settings.maintenance.estimatedEndLabel', 'Estimated Completion Time (Optional)')}
                  </Label>
                  <Input
                    id="maintenance_estimated_end"
                    value={maintenanceForm.estimated_end}
                    onChange={(e) => setMaintenanceForm(prev => ({ ...prev, estimated_end: e.target.value }))}
                    disabled={savingCategory === 'maintenance'}
                    placeholder={t('settings.maintenance.estimatedEndPlaceholder', 'e.g. Today 18:00 (UTC+7)')}
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <Button
                    type="submit"
                    disabled={savingCategory === 'maintenance'}
                    className="min-h-[44px] cursor-pointer"
                  >
                    <Save className="w-4 h-4 mr-2" />
                    {savingCategory === 'maintenance'
                      ? t('common.saving', 'Saving...')
                      : t('settings.maintenance.saveButton', 'Save Maintenance Settings')}
                  </Button>
                </div>
              </form>
            </CardContent>
          )}
        </Card>
      )}

      {/* Confirmation AlertDialog before enabling Maintenance Mode */}
      <AlertDialog
        open={confirmEnableMaintenance}
        onOpenChange={(open) => {
          if (!open && savingCategory !== 'maintenance') {
            setConfirmEnableMaintenance(false);
          }
        }}
      >
        <AlertDialogContent
          onEscapeKeyDown={(e) => {
            if (savingCategory === 'maintenance') e.preventDefault();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
              {t('settings.maintenance.confirmEnableTitle', 'Enable Maintenance Mode?')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground leading-relaxed">
              {t('settings.maintenance.confirmEnableDesc', 'All non-SUPER users will be immediately blocked from accessing StockFlow until Maintenance Mode is disabled.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              type="button"
              disabled={savingCategory === 'maintenance'}
              onClick={() => setConfirmEnableMaintenance(false)}
              className="cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              type="button"
              disabled={savingCategory === 'maintenance'}
              onClick={executeSaveMaintenanceSettings}
              className="bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
            >
              {savingCategory === 'maintenance'
                ? t('common.saving', 'Saving...')
                : t('settings.maintenance.confirmEnableBtn', 'Enable Maintenance Mode')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Settings;

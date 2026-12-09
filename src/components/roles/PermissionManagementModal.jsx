import { useState, useEffect, useMemo } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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
import { ShieldCheck, ChevronDown, ChevronRight, RefreshCw, Lock, Search, X } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { useAuth } from '@/contexts/AuthContext';
import { SUPER_GOVERNED_PERMISSIONS, SUPER_STRICT_ONLY_PERMISSIONS } from '@/lib/roleUtils';

const PERMISSION_DEPENDENCIES = {
  'projects.create': ['projects.view'],
  'projects.update': ['projects.view'],
  'projects.delete': ['projects.view'],
  'items.create': ['items.view'],
  'items.update': ['items.view'],
  'items.delete': ['items.view'],
  'items.transfer': ['items.view'],
  'items.manage': ['items.view'],
  'inventory.view': ['items.view'],
  'inventory.transfer': ['items.view'],
  'items.adjust_stock': ['items.view', 'items.update'],
  'stock_in.create': ['stock_in.view'],
  'stock_in.update': ['stock_in.view'],
  'stock_in.cancel': ['stock_in.view'],
  'stock_in.delete': ['stock_in.view'],
  'withdrawals.create': ['withdrawals.view'],
  'withdrawals.approve': ['withdrawals.view'],
  'withdrawals.reject': ['withdrawals.view'],
  'withdrawals.complete': ['withdrawals.view'],
  'withdrawals.cancel': ['withdrawals.view'],
  'withdrawals.update': ['withdrawals.view'],
  'withdrawals.delete': ['withdrawals.view'],
  'checkouts.create': ['checkouts.view'],
  'checkouts.approve': ['checkouts.view'],
  'checkouts.reject': ['checkouts.view'],
  'checkouts.return': ['checkouts.view'],
  'checkouts.extend': ['checkouts.view'],
  'checkouts.edit_serial': ['checkouts.view'],
  'checkouts.cancel': ['checkouts.view'],
  'checkouts.update': ['checkouts.view'],
  'checkouts.delete': ['checkouts.view'],
  'checkouts.resolve_repair': ['checkouts.view'],
  'reports.export': ['reports.view'],
  'users.create': ['users.view'],
  'users.update': ['users.view'],
  'users.deactivate': ['users.view'],
  'users.reset_password': ['users.view'],
  'users.delete': ['users.view'],
  'users.manage': ['users.view'],
  'roles.create': ['roles.view'],
  'roles.update': ['roles.view'],
  'roles.delete': ['roles.view'],
  'roles.manage_permissions': ['roles.view'],
  'system.audit_log.view': ['roles.view'],
  'system.backup': ['settings.view'],
  'system.import_export': ['settings.view'],
  'settings.update': ['settings.view'],
};

const PermissionManagementModal = ({
  isOpen,
  onClose,
  onSave,
  role,
  catalog = [],
  currentPermissions = [],
  isCallerSuper = undefined
}) => {
  const { t } = useTranslation();
  const { isSuperAdmin } = useAuth();
  const effectiveIsCallerSuper = isCallerSuper !== undefined ? Boolean(isCallerSuper) : Boolean(isSuperAdmin);
  const isSuperRole = role?.code === 'SUPER';

  const [selectedIds, setSelectedIds] = useState([]);
  const [initialIds, setInitialIds] = useState([]);
  const [collapsedCategories, setCollapsedCategories] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const isPermissionLocked = (permission) => {
    if (!permission) return true;
    if (isSuperRole) return true;
    if (SUPER_STRICT_ONLY_PERMISSIONS.includes(permission.code)) return true;
    if (SUPER_GOVERNED_PERMISSIONS.includes(permission.code) && !effectiveIsCallerSuper) return true;
    return false;
  };

  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setShowDiscardConfirm(false);
    }
  }, [isOpen, role?.id]);

  useEffect(() => {
    if (isSuperRole && catalog.length > 0) {
      const allIds = catalog.map((p) => p.id);
      setSelectedIds(allIds);
      setInitialIds(allIds);
      return;
    }
    if (role && currentPermissions) {
      const revertPermission = catalog.find((p) => p.code === 'system.revert_actions');
      const ids = currentPermissions
        .map((p) => (typeof p === 'object' && p !== null ? (p.permission_id || p.id) : p))
        .filter((id) => Boolean(id) && (!revertPermission || id !== revertPermission.id));
      setSelectedIds(ids);
      setInitialIds(ids);
    }
  }, [role, currentPermissions, isSuperRole, catalog]);

  const catalogById = useMemo(
    () => new Map(catalog.map((item) => [item.id, item])),
    [catalog]
  );

  const catalogByCode = useMemo(
    () => new Map(catalog.map((item) => [item.code, item])),
    [catalog]
  );

  // Add permission IDs together with all transitive required parent dependencies
  const addIdsWithDependencies = (baseIds, idsToAdd) => {
    const next = new Set(baseIds);
    const queue = [...idsToAdd];

    while (queue.length > 0) {
      const id = queue.shift();
      const perm = catalogById.get(id);
      if (!perm || isPermissionLocked(perm)) continue;
      if (!next.has(id)) {
        next.add(id);
      }
      const requiredCodes = PERMISSION_DEPENDENCIES[perm.code] || [];
      for (const reqCode of requiredCodes) {
        const reqPerm = catalogByCode.get(reqCode);
        if (reqPerm && !isPermissionLocked(reqPerm) && !next.has(reqPerm.id)) {
          queue.push(reqPerm.id);
        }
      }
    }

    return Array.from(next);
  };

  // Remove permission IDs together with all transitive dependent child permissions
  const removeIdsWithDependents = (baseIds, idsToRemove) => {
    const removableSet = new Set(
      idsToRemove.filter((id) => {
        const perm = catalogById.get(id);
        return perm && !isPermissionLocked(perm);
      })
    );

    let changed = true;
    while (changed) {
      changed = false;
      for (const id of baseIds) {
        if (removableSet.has(id)) continue;
        const perm = catalogById.get(id);
        if (!perm || isPermissionLocked(perm)) continue;
        const requiredCodes = PERMISSION_DEPENDENCIES[perm.code] || [];
        const hasRemovedParent = requiredCodes.some((reqCode) => {
          const parentPerm = catalogByCode.get(reqCode);
          return parentPerm && removableSet.has(parentPerm.id);
        });
        if (hasRemovedParent) {
          removableSet.add(id);
          changed = true;
        }
      }
    }

    return baseIds.filter((id) => !removableSet.has(id));
  };

  // Filter and group permissions by normalized category name
  const groupedCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.reduce((acc, item) => {
      const cat = (item.category || 'General').trim() || 'General';
      if (q) {
        const match =
          cat.toLowerCase().includes(q) ||
          (item.name || '').toLowerCase().includes(q) ||
          (item.code || '').toLowerCase().includes(q) ||
          (item.description || '').toLowerCase().includes(q);
        if (!match) return acc;
      }
      if (!acc[cat]) acc[cat] = [];
      acc[cat].push(item);
      return acc;
    }, {});
  }, [catalog, searchQuery]);

  const toggleCategoryCollapse = (cat) => {
    setCollapsedCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  const handlePermissionToggle = (permission) => {
    if (isPermissionLocked(permission)) return;
    const isCurrentlySelected = selectedIds.includes(permission.id);

    if (!isCurrentlySelected) {
      setSelectedIds((prev) => addIdsWithDependencies(prev, [permission.id]));
    } else {
      setSelectedIds((prev) => removeIdsWithDependents(prev, [permission.id]));
    }
  };

  const selectableCategoryIds = (categoryItems) =>
    categoryItems.filter((p) => !isPermissionLocked(p)).map((p) => p.id);

  const handleSelectAllCategory = (categoryItems) => {
    if (isSuperRole) return;
    const catIds = selectableCategoryIds(categoryItems);
    if (catIds.length === 0) return;
    setSelectedIds((prev) => addIdsWithDependencies(prev, catIds));
  };

  const handleClearAllCategory = (categoryItems) => {
    if (isSuperRole) return;
    const catIds = selectableCategoryIds(categoryItems);
    if (catIds.length === 0) return;
    setSelectedIds((prev) => removeIdsWithDependents(prev, catIds));
  };

  const handleSelectAllEditable = () => {
    if (isSuperRole) return;
    const editableIds = catalog.filter((p) => !isPermissionLocked(p)).map((p) => p.id);
    setSelectedIds((prev) => addIdsWithDependencies(prev, editableIds));
  };

  const handleClearAllEditable = () => {
    if (isSuperRole) return;
    const editableIds = catalog.filter((p) => !isPermissionLocked(p)).map((p) => p.id);
    setSelectedIds((prev) => removeIdsWithDependents(prev, editableIds));
  };

  const addedCount = selectedIds.filter((id) => !initialIds.includes(id)).length;
  const removedCount = initialIds.filter((id) => !selectedIds.includes(id)).length;
  const hasUnsavedChanges = !isSuperRole && (addedCount > 0 || removedCount > 0);

  const handleRequestClose = () => {
    if (loading) return;
    if (hasUnsavedChanges) {
      setShowDiscardConfirm(true);
      return;
    }
    onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      let sanitizedIds;
      if (isSuperRole) {
        sanitizedIds = catalog.map((p) => p.id);
      } else {
        sanitizedIds = selectedIds.filter((id) => {
          const permission = catalogById.get(id);
          return permission?.code !== 'system.revert_actions';
        });

        if (!effectiveIsCallerSuper) {
          const initialGovernedIds = initialIds.filter((id) => {
            const p = catalogById.get(id);
            return p && SUPER_GOVERNED_PERMISSIONS.includes(p.code);
          });

          sanitizedIds = sanitizedIds.filter((id) => {
            const p = catalogById.get(id);
            if (p && SUPER_GOVERNED_PERMISSIONS.includes(p.code)) {
              return initialGovernedIds.includes(id);
            }
            return true;
          });

          sanitizedIds = Array.from(new Set([...sanitizedIds, ...initialGovernedIds]));
        }
      }

      await onSave(role.id, sanitizedIds);
      setShowDiscardConfirm(false);
      onClose();
    } catch (error) {
      console.error('Save Role Permissions Error:', error);
    } finally {
      setLoading(false);
    }
  };

  const categoryNames = Object.keys(groupedCatalog);

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => { if (!open) handleRequestClose(); }}>
        <DialogContent
          className="w-[calc(100%-2rem)] max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden bg-card text-card-foreground rounded-xl border border-border shadow-xl"
          onEscapeKeyDown={(e) => {
            if (loading) {
              e.preventDefault();
            } else if (hasUnsavedChanges) {
              e.preventDefault();
              setShowDiscardConfirm(true);
            }
          }}
          onPointerDownOutside={(e) => {
            if (loading) {
              e.preventDefault();
            } else if (hasUnsavedChanges) {
              e.preventDefault();
              setShowDiscardConfirm(true);
            }
          }}
        >
          <DialogHeader className="shrink-0">
            <DialogTitle className="text-xl font-bold flex items-center gap-2 text-foreground">
              <ShieldCheck className="w-6 h-6 text-primary shrink-0" aria-hidden="true" />
              <span className="truncate">
                {t('roles.permissionsModal.title', 'Permissions Configuration')} — {role?.name} ({role?.code})
              </span>
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              {isSuperRole
                ? t('roles.permissionsModal.superLockedDesc', 'System Administrator (SUPER) automatically holds all system permissions.')
                : t('roles.permissionsModal.subtitle', 'Configure permissions for this role. Required dependencies are resolved automatically.')}
            </DialogDescription>
          </DialogHeader>

          {/* Status & Search Bar */}
          <div className="shrink-0 space-y-2.5 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-muted/30 border border-border/50 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  {t('roles.permissionsModal.selectedCount', 'Selected permissions')}:{' '}
                  <strong className="text-primary text-sm font-bold tabular-nums">{selectedIds.length}</strong> / {catalog.length}
                </span>
                {!isSuperRole && (addedCount > 0 || removedCount > 0) && (
                  <span className="flex items-center gap-2 font-medium tabular-nums">
                    {addedCount > 0 && <span className="text-emerald-600 dark:text-emerald-400">+{addedCount}</span>}
                    {removedCount > 0 && <span className="text-destructive">-{removedCount}</span>}
                  </span>
                )}
              </div>

              {isSuperRole ? (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-bold text-xs">
                  <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t('roles.permissionsModal.superAutoLocked', 'Locked for System Administrator (SUPER)')}</span>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSelectAllEditable}
                    className="text-xs h-11 sm:h-8 px-3 rounded-lg cursor-pointer"
                  >
                    {t('roles.permissionsModal.selectAll', 'Select All')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleClearAllEditable}
                    className="text-xs h-11 sm:h-8 px-3 rounded-lg cursor-pointer"
                  >
                    {t('roles.permissionsModal.clearAll', 'Clear All')}
                  </Button>
                </div>
              )}
            </div>

            {/* Permission Search Filter */}
            <div className="relative">
              <label htmlFor="permission-catalog-search" className="sr-only">
                {t('roles.permissionsModal.searchPlaceholder', 'Search permissions by name, code, or category...')}
              </label>
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <Input
                id="permission-catalog-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('roles.permissionsModal.searchPlaceholder', 'Search permissions by name, code, or category...')}
                className="pl-9 pr-10 h-11 sm:h-9"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('common.clearSearch', 'Clear search')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {/* Single Scrollable Permission Categories Area */}
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 mt-3 gap-3">
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain pr-1 space-y-3">
              {categoryNames.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground rounded-lg border border-dashed border-border">
                  {t('common.noData', 'No data available')}
                </div>
              ) : (
                categoryNames.map((categoryName) => {
                  const categoryItems = groupedCatalog[categoryName];
                  const isCollapsed = !searchQuery.trim() && Boolean(collapsedCategories[categoryName]);
                  const selectedCategoryCount = isSuperRole
                    ? categoryItems.length
                    : categoryItems.filter((p) => selectedIds.includes(p.id)).length;
                  const selectableIds = selectableCategoryIds(categoryItems);
                  const isAllCategorySelected =
                    selectableIds.length > 0 && selectableIds.every((id) => selectedIds.includes(id));

                  return (
                    <div key={categoryName} className="rounded-lg border border-border bg-card overflow-hidden">
                      {/* Category Header */}
                      <div className="p-3 bg-muted/30 border-b border-border/50 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={() => toggleCategoryCollapse(categoryName)}
                          className="flex items-center gap-2 font-semibold text-sm hover:text-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                        >
                          {isCollapsed ? <ChevronRight className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
                          <span>{categoryName}</span>
                          <span className="text-xs font-normal text-muted-foreground bg-muted px-2 py-0.5 rounded-full font-mono tabular-nums">
                            {selectedCategoryCount} / {categoryItems.length}
                          </span>
                        </button>

                        {!isSuperRole && selectableIds.length > 0 && (
                          <div className="flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() =>
                                isAllCategorySelected
                                  ? handleClearAllCategory(categoryItems)
                                  : handleSelectAllCategory(categoryItems)
                              }
                              className="text-primary hover:underline font-medium cursor-pointer py-1 px-2 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {isAllCategorySelected
                                ? t('roles.permissionsModal.deselectCategory', 'Deselect Category')
                                : t('roles.permissionsModal.selectCategory', 'Select Category')}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Category Permissions List */}
                      {!isCollapsed && (
                        <div className="p-3 grid grid-cols-1 md:grid-cols-2 gap-2 bg-transparent">
                          {categoryItems.map((permission) => {
                            const isGoverned = SUPER_GOVERNED_PERMISSIONS.includes(permission.code);
                            const isStrictOnly = SUPER_STRICT_ONLY_PERMISSIONS.includes(permission.code);
                            const isLocked = isPermissionLocked(permission);
                            const isChecked = isSuperRole ? true : selectedIds.includes(permission.id);
                            return (
                              <label
                                key={permission.id}
                                className={`flex items-start gap-3 p-2.5 rounded-lg border transition-all ${
                                  isLocked ? 'cursor-not-allowed opacity-85' : 'cursor-pointer'
                                } ${
                                  isChecked
                                    ? 'border-primary bg-primary/10 font-medium shadow-xs'
                                    : 'border-border/60 bg-background hover:bg-muted/40'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={isLocked}
                                  onChange={() => handlePermissionToggle(permission)}
                                  className="mt-0.5 rounded text-primary focus:ring-primary h-4 w-4 disabled:opacity-40"
                                />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-xs font-semibold flex items-center gap-1">
                                      {isLocked && <Lock className="w-3 h-3 text-amber-500 shrink-0" aria-hidden="true" />}
                                      {permission.name}
                                    </span>
                                    <code className="text-[10px] bg-muted px-1.5 py-0.5 rounded text-muted-foreground font-mono shrink-0">
                                      {permission.code}
                                    </code>
                                  </div>
                                  {isLocked && (
                                    <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                      <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                      {isSuperRole
                                        ? t('roles.permissionsModal.lockedPermanentSuper', 'Permanently locked for SUPER')
                                        : isStrictOnly
                                          ? t('superRevert.permissionLocked', 'System Administrator (SUPER) only')
                                          : t('roles.permissionsModal.superGovernedOnly', 'Restricted to SUPER assignment only')}
                                    </span>
                                  )}
                                  {!isLocked && isGoverned && effectiveIsCallerSuper && (
                                    <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary">
                                      <ShieldCheck className="w-2.5 h-2.5" aria-hidden="true" />
                                      {t('roles.permissionsModal.superDelegated', 'SUPER Delegated')}
                                    </span>
                                  )}
                                  {permission.description && (
                                    <p className="text-[11px] text-muted-foreground mt-0.5 leading-tight">
                                      {permission.description}
                                    </p>
                                  )}
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <DialogFooter className="shrink-0 pt-3 border-t border-border gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={loading}
                onClick={handleRequestClose}
                className="h-11 sm:h-9 px-4 rounded-lg text-xs cursor-pointer"
              >
                {t('common.cancel', 'Cancel')}
              </Button>
              <Button
                type="submit"
                disabled={loading}
                className="h-11 sm:h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs shadow-xs cursor-pointer gap-1.5"
              >
                {loading ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>{t('common.saving', 'Saving...')}</span>
                  </>
                ) : isSuperRole ? (
                  `${t('roles.permissionsModal.syncAll', 'Synchronize All')} (${catalog.length})`
                ) : (
                  t('roles.permissionsModal.saveBtn', 'Save Permissions')
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Unsaved Changes Confirmation AlertDialog */}
      <AlertDialog open={showDiscardConfirm} onOpenChange={setShowDiscardConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('roles.permissionsModal.unsavedTitle', 'Discard unsaved permission changes?')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground">
              {t('roles.permissionsModal.unsavedDesc', 'You have unsaved permission edits for this role. Closing now will discard those changes.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              type="button"
              onClick={() => setShowDiscardConfirm(false)}
              className="cursor-pointer"
            >
              {t('roles.permissionsModal.keepEditing', 'Keep Editing')}
            </AlertDialogCancel>
            <AlertDialogAction
              type="button"
              onClick={() => {
                setShowDiscardConfirm(false);
                onClose();
              }}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground cursor-pointer"
            >
              {t('roles.permissionsModal.discardChanges', 'Discard Changes')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default PermissionManagementModal;

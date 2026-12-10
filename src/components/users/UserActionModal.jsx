import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/i18n';
import RoleBadge from '@/components/ui/RoleBadge';
import UserStatusDot from '@/components/ui/UserStatusDot';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertCircle,
  AlertTriangle,
  UserX,
  UserCheck,
  Trash2,
  ShieldAlert,
  CheckCircle2,
  ArrowLeft,
  RefreshCw,
  Mail,
} from 'lucide-react';
import { resolveStorageUrl, handleStorageImageError } from '@/lib/r2Storage';

const UserActionModal = ({
  isOpen,
  onClose,
  user,
  allUsers = [],
  onToggleStatus,
  onDeletePermanent,
}) => {
  const { can } = useAuth();
  const { t } = useTranslation();
  
  // RBAC Permission checks
  const canSuspend = can('users.deactivate') || can('users.suspend');
  const canDelete = can('users.delete');

  // Step state: 1 = Action overview, 2 = Delete confirmation
  const [step, setStep] = useState(1);
  const [confirmInput, setConfirmInput] = useState('');
  
  // Integrity check state
  const [checkingIntegrity, setCheckingIntegrity] = useState(true);
  const [integrityBlock, setIntegrityBlock] = useState({ isBlocked: false, reason: '' });

  // Action pending states
  const [isSuspending, setIsSuspending] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Perform database integrity check before allowing hard delete
  const runIntegrityCheck = useCallback(async () => {
    if (!user) return;
    setCheckingIntegrity(true);
    setIntegrityBlock({ isBlocked: false, reason: '' });

    try {
      // 1. Check if user is active admin and is the last admin
      const isTargetAdmin = (user.role === 'admin' || user.role === 'ADMIN');
      if (isTargetAdmin && user.status === 'active') {
        const activeAdmins = allUsers.filter(
          (u) => (u.role === 'admin' || u.role === 'ADMIN') && u.status === 'active'
        );
        if (activeAdmins.length <= 1) {
          setIntegrityBlock({
            isBlocked: true,
            reason: t('users.actionModal.blockLastAdmin', 'Cannot delete or disable the last Administrator account in the system'),
          });
          setCheckingIntegrity(false);
          return;
        }
      }

      // 2. Check historical transactions (stock_transactions)
      const { count: txCount, error: txErr } = await supabase
        .from('stock_transactions')
        .select('id', { count: 'exact', head: true })
        .eq('created_by', user.id);

      if (!txErr && txCount && txCount > 0) {
        setIntegrityBlock({
          isBlocked: true,
          reason: t('users.actionModal.blockTransactions', { count: txCount, defaultValue: `Found ${txCount} historical stock transaction(s) linked to this user` }),
        });
        setCheckingIntegrity(false);
        return;
      }

      // 3. Check withdrawal requests & approvals
      const { count: withdrawalCount, error: wdErr } = await supabase
        .from('withdrawal_orders')
        .select('id', { count: 'exact', head: true })
        .or(`requested_by.eq.${user.id},approved_by.eq.${user.id},rejected_by.eq.${user.id}`);

      if (!wdErr && withdrawalCount && withdrawalCount > 0) {
        setIntegrityBlock({
          isBlocked: true,
          reason: t('users.actionModal.blockWithdrawals', { count: withdrawalCount, defaultValue: `Found ${withdrawalCount} material withdrawal request(s) linked to this user` }),
        });
        setCheckingIntegrity(false);
        return;
      }

      // 4. Check stock in orders
      const { count: stockInCount, error: siErr } = await supabase
        .from('stock_in_orders')
        .select('id', { count: 'exact', head: true })
        .eq('created_by', user.id);

      if (!siErr && stockInCount && stockInCount > 0) {
        setIntegrityBlock({
          isBlocked: true,
          reason: t('users.actionModal.blockStockIn', { count: stockInCount, defaultValue: `Found ${stockInCount} stock-in order(s) linked to this user` }),
        });
        setCheckingIntegrity(false);
        return;
      }
    } catch (err) {
      console.warn('Integrity check query error:', err);
    } finally {
      setCheckingIntegrity(false);
    }
  }, [user, allUsers, t]);

  useEffect(() => {
    if (isOpen && user) {
      setStep(1);
      setConfirmInput('');
      runIntegrityCheck();
    }
  }, [isOpen, user, runIntegrityCheck]);

  if (!user) return null;

  const isActive = user.status === 'active';
  const getInitials = (name) => {
    if (!name) return 'U';
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.substring(0, 2).toUpperCase();
  };

  // Input confirmation validation: exact match for email or "DELETE"
  const expectedConfirmText = user.email || 'DELETE';
  const isConfirmMatched =
    confirmInput.trim() === expectedConfirmText ||
    confirmInput.trim().toUpperCase() === 'DELETE';

  // Handle Suspend/Reactivate toggle
  const handleSuspendAction = async () => {
    try {
      setIsSuspending(true);
      await onToggleStatus(user);
      onClose();
    } catch (err) {
      console.error('Suspend Action Error:', err);
    } finally {
      setIsSuspending(false);
    }
  };

  // Handle final Permanent Delete execution
  const handleDeleteAction = async () => {
    if (!isConfirmMatched) return;
    try {
      setIsDeleting(true);
      await onDeletePermanent(user);
      onClose();
    } catch (err) {
      console.error('Delete Action Error:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  const isBusy = isDeleting || isSuspending;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!isBusy && !open) onClose(); }}>
      <DialogContent
        className="max-w-lg bg-card text-card-foreground border border-border shadow-xl p-0 overflow-hidden rounded-xl"
        onEscapeKeyDown={(e) => { if (isBusy) e.preventDefault(); }}
        onPointerDownOutside={(e) => { if (isBusy) e.preventDefault(); }}
      >
        {/* Modal Header */}
        <div className="px-6 pt-6 pb-4 border-b border-border/40 bg-muted/20">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2.5 text-foreground">
              <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
              <span>{t('users.actionModal.title', 'User Security Actions')}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground mt-1">
              {step === 1
                ? t('users.actionModal.descStep1', 'Choose security action for this user account')
                : t('users.actionModal.descStep2', 'Please confirm permanent deletion of this user account')}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* 1. Compact User Identity Card */}
          <div className="p-4 rounded-lg bg-muted/30 border border-border/50 flex items-start gap-4">
            {user.avatar_url ? (
              <img
                src={resolveStorageUrl(user.avatar_url)}
                alt={user.full_name}
                className="w-12 h-12 rounded-full object-cover shadow-sm border border-white/40 shrink-0"
                onError={(e) => handleStorageImageError(e, user.avatar_url)}
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-bold text-base shrink-0">
                {getInitials(user.full_name)}
              </div>
            )}

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-foreground text-sm truncate">
                  {user.full_name}
                </span>
                {user.position && (
                  <span className="text-[11px] font-normal text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                    {user.position}
                  </span>
                )}
              </div>

              <div className="text-xs text-muted-foreground flex items-center gap-1.5 mt-1 truncate">
                <Mail className="w-3.5 h-3.5 shrink-0 text-muted-foreground/70" />
                <span className="truncate">{user.email}</span>
              </div>

              <div className="flex items-center gap-2 mt-2">
                {/* Role Badge */}
                <RoleBadge 
                  role={user.roles?.code || user.role} 
                  roleName={user.roles?.name}
                  roleObj={user.roles}
                  size="sm"
                />

                {/* Status Indicator Dot */}
                <UserStatusDot status={user.status} />
              </div>
            </div>
          </div>

          {/* STEP 1: Main Action Options */}
          {step === 1 && (
            <>
              {/* 2. Reversible Action: Suspend / Reactivate */}
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0">
                    {isActive ? (
                      <UserX className="w-5 h-5" />
                    ) : (
                      <UserCheck className="w-5 h-5" />
                    )}
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                      {isActive
                        ? t('users.actionModal.suspendTitle', 'Suspend Account')
                        : t('users.actionModal.reactivateTitle', 'Reactivate Account')}
                    </h4>
                    <p className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-1 leading-relaxed">
                      {isActive
                        ? t('users.actionModal.suspendDesc', 'Temporarily revoke sign-in access. All transaction history will be safely preserved and can be reactivated at any time.')
                        : t('users.actionModal.reactivateDesc', 'Allow this user account to sign in and perform inventory operations normally.')}
                    </p>
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    type="button"
                    onClick={handleSuspendAction}
                    disabled={!canSuspend || isBusy}
                    className={`min-h-[44px] px-4 rounded-xl font-semibold text-xs transition-all w-full sm:w-auto cursor-pointer ${
                      isActive
                        ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-sm'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                    }`}
                  >
                    {isSuspending ? (
                      <span className="flex items-center gap-2">
                        <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                        {t('common.pleaseWait', 'Processing...')}
                      </span>
                    ) : isActive ? (
                      <span className="flex items-center gap-2">
                        <UserX className="w-4 h-4" aria-hidden="true" />
                        {t('users.actionModal.suspendTitle', 'Suspend Account')}
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <UserCheck className="w-4 h-4" aria-hidden="true" />
                        {t('users.actionModal.reactivateTitle', 'Reactivate Account')}
                      </span>
                    )}
                  </Button>
                </div>
              </div>

              {/* 3. Danger Zone: Permanent Delete */}
              <div className="p-4 rounded-xl bg-red-500/5 dark:bg-red-950/20 border border-red-500/30 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-red-500/20 text-red-600 dark:text-red-400 shrink-0">
                    <Trash2 className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-red-700 dark:text-red-300">
                      {t('users.actionModal.dangerZoneTitle', 'Danger Zone (Permanent Delete)')}
                    </h4>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      {t('users.actionModal.dangerZoneDesc', 'Permanent deletion cannot be undone. The Auth account and profile will be deleted from the database.')}
                    </p>
                  </div>
                </div>

                {/* Audit Integrity Check Status */}
                {checkingIntegrity ? (
                  <div className="p-3 rounded-lg bg-muted/40 text-xs text-muted-foreground flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary" aria-hidden="true" />
                    <span>{t('users.actionModal.checkingIntegrity', 'Checking transaction history and data integrity...')}</span>
                  </div>
                ) : integrityBlock.isBlocked ? (
                  /* Blocked Notice */
                  <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-700 dark:text-red-300 text-xs space-y-1.5">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                      <span>{t('users.actionModal.deleteBlockedTitle', 'Permanent Deletion Blocked')}</span>
                    </div>
                    <p className="text-[11px] leading-relaxed opacity-90">
                      {integrityBlock.reason}. {t('users.actionModal.useSuspendInstead', 'To maintain audit trail and inventory history, please use Suspend Account instead.')}
                    </p>
                  </div>
                ) : (
                  /* Delete Permitted Button */
                  <div className="flex justify-end pt-1">
                    <Button
                      type="button"
                      onClick={() => setStep(2)}
                      disabled={!canDelete || isBusy}
                      variant="outline"
                      className="min-h-[44px] px-4 rounded-xl font-semibold text-xs border-red-500/40 text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:hover:bg-red-950/40 w-full sm:w-auto cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4 mr-2" aria-hidden="true" />
                      <span>{t('users.actionModal.proceedDeleteBtn', 'Proceed to Delete...')}</span>
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}

          {/* STEP 2: Two-Step Delete Confirmation */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/40 space-y-2">
                <div className="flex items-center gap-2 font-bold text-red-700 dark:text-red-300 text-sm">
                  <AlertCircle className="w-5 h-5 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                  <span>{t('users.actionModal.warningIrreversible', 'Warning: This action cannot be undone.')}</span>
                </div>
                <p className="text-xs text-red-800/90 dark:text-red-200/90 leading-relaxed">
                  {t('users.actionModal.aboutToDelete', { name: user.full_name, defaultValue: `You are about to permanently delete user ${user.full_name} from the system.` })}
                </p>
              </div>

              <div className="space-y-2">
                <label htmlFor="user-delete-confirm-input" className="text-xs font-semibold text-foreground block">
                  {t('users.actionModal.typeToConfirm', { target: user.email, defaultValue: `Please type ${user.email} or DELETE to confirm:` })}
                </label>
                <div className="relative">
                  <Input
                    id="user-delete-confirm-input"
                    type="text"
                    value={confirmInput}
                    onChange={(e) => setConfirmInput(e.target.value)}
                    placeholder={t('users.actionModal.confirmPlaceholder', { target: user.email, defaultValue: `Type ${user.email} or DELETE` })}
                    className={`h-10 text-base sm:text-sm pr-9 rounded-lg bg-background border ${
                      confirmInput.length > 0
                        ? isConfirmMatched
                          ? 'border-emerald-500 ring-1 ring-emerald-500'
                          : 'border-red-500 ring-1 ring-red-500'
                        : 'border-input'
                    }`}
                    autoFocus
                  />
                  {isConfirmMatched && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-muted/20 border-t border-border/40 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2">
          {step === 2 ? (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setStep(1)}
                disabled={isBusy}
                className="h-11 sm:h-10 text-xs font-semibold cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 mr-1.5" aria-hidden="true" />
                {t('common.back', 'Back')}
              </Button>

              <Button
                type="button"
                variant="destructive"
                onClick={handleDeleteAction}
                disabled={!isConfirmMatched || isBusy}
                className="h-11 sm:h-10 px-5 rounded-lg font-semibold text-xs shadow-xs bg-red-600 hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {isDeleting ? (
                  <span className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                    {t('users.actionModal.deletingAccount', 'Deleting account...')}
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    {t('users.actionModal.confirmDeleteBtn', 'Confirm Permanent Delete')}
                  </span>
                )}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              variant="ghost"
              disabled={isBusy}
              onClick={onClose}
              className="h-11 sm:h-9 px-4 rounded-lg text-xs font-semibold ml-auto w-full sm:w-auto cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default UserActionModal;

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ShieldAlert, Eye, EyeOff, LogOut } from 'lucide-react';
import { validatePasswordPolicy } from '@/lib/passwordPolicy';
import { useTranslation } from '@/i18n';
import { useAuth } from '@/contexts/AuthContext';
import PasswordPolicyChecklist from '@/components/data-display/PasswordPolicyChecklist';
import toast from 'react-hot-toast';

const ForceChangePasswordModal = ({ isOpen, onPasswordChanged }) => {
  const { t } = useTranslation();
  const { signOut } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [validation, setValidation] = useState({ isValid: false, message: '' });

  useEffect(() => {
    if (newPassword) {
      setValidation(validatePasswordPolicy(newPassword));
    } else {
      setValidation({ isValid: false, message: '' });
    }
  }, [newPassword]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!newPassword || !confirmPassword) {
      return toast.error(t('auth.forceChange.enterBoth', 'Please enter and confirm your new password'));
    }

    if (newPassword !== confirmPassword) {
      return toast.error(t('auth.forceChange.mismatch', 'New password and confirmation do not match'));
    }

    const policyCheck = validatePasswordPolicy(newPassword);
    if (!policyCheck.isValid) {
      return toast.error(policyCheck.message);
    }

    try {
      setLoading(true);

      // 1. Update Auth User Password in Supabase GoTrue
      const { error: authErr } = await supabase.auth.updateUser({ password: newPassword });
      if (authErr) throw authErr;

      // 2. Clear must_change_password flag via RPC
      const { error: rpcErr } = await supabase.rpc('complete_force_password_change');
      if (rpcErr) {
        await supabase
          .from('profiles')
          .update({ must_change_password: false, updated_at: new Date().toISOString() })
          .eq('id', (await supabase.auth.getUser())?.data?.user?.id);
      }

      toast.success(t('auth.forceChange.success', 'Password changed successfully. Welcome to StockFlow!'));
      setNewPassword('');
      setConfirmPassword('');

      if (onPasswordChanged) {
        await onPasswordChanged();
      }
    } catch (err) {
      console.error('Force Change Password Error:', err);
      toast.error(err.message || t('auth.forceChange.failed', 'Failed to change password'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={() => {}}>
      <DialogContent
        className="max-w-md rounded-xl bg-card text-card-foreground border border-border shadow-xl p-6 [&>button]:hidden"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader className="space-y-2">
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-1">
            <ShieldAlert className="w-6 h-6" aria-hidden="true" />
          </div>
          <DialogTitle className="text-xl font-bold text-foreground flex items-center gap-2">
            {t('auth.forceChange.title', 'Set New Password (First-Time Login)')}
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
            {t('auth.forceChange.description', 'Your account was created with a temporary default password. Please set a secure password before proceeding.')}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="force_new_password" className="text-xs font-semibold text-foreground">
                {t('auth.forceChange.newPasswordLabel', 'New Password')} *
              </Label>
              <div className="relative">
                <Input
                  id="force_new_password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  placeholder={t('auth.forceChange.newPasswordPlaceholder', 'At least 12 characters (uppercase, lowercase, numbers, symbols)')}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="pr-10 text-base sm:text-sm rounded-lg bg-background border border-input focus-visible:ring-1 focus-visible:ring-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? t('common.hide', 'Hide password') : t('common.show', 'Show password')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded text-muted-foreground hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="force_confirm_password" className="text-xs font-semibold text-foreground">
                {t('auth.forceChange.confirmPasswordLabel', 'Confirm New Password')} *
              </Label>
              <Input
                id="force_confirm_password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                placeholder={t('auth.forceChange.confirmPasswordPlaceholder', 'Re-enter your new password')}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="text-base sm:text-sm rounded-lg bg-background border border-input focus-visible:ring-1 focus-visible:ring-primary"
              />
            </div>
          </div>

          <PasswordPolicyChecklist password={newPassword} />

          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => signOut?.()}
              className="sm:w-auto min-h-[44px] sm:min-h-[38px] rounded-lg text-xs font-semibold cursor-pointer gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('maintenance.signOut', 'Sign Out')}</span>
            </Button>

            <Button
              type="submit"
              disabled={loading || !validation.isValid}
              className="flex-1 min-h-[44px] sm:min-h-[38px] rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs shadow-xs cursor-pointer disabled:opacity-50"
            >
              {loading
                ? t('auth.forceChange.saving', 'Saving password...')
                : t('auth.forceChange.submit', 'Save Password & Get Started')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ForceChangePasswordModal;

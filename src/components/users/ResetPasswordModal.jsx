import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { KeyRound, RefreshCw, Eye, EyeOff, ShieldCheck, Copy, Check } from 'lucide-react';
import { generateStrongPassword, validatePasswordPolicy } from '@/lib/passwordPolicy';
import PasswordPolicyChecklist from '@/components/data-display/PasswordPolicyChecklist';
import { useTranslation } from '@/i18n';
import toast from 'react-hot-toast';

const ResetPasswordModal = ({ isOpen, onClose, onResetPassword, user }) => {
  const { t } = useTranslation();
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(true);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fetchingDefault, setFetchingDefault] = useState(false);

  const handleGenerateRandom = () => {
    const randPw = generateStrongPassword();
    setNewPassword(randPw);
    setShowPassword(true);
    setCopied(false);
    toast.success(t('users.resetPassword.generatedToast', 'Generated strong password successfully'));
  };

  const handleCopyPassword = async () => {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setCopied(true);
      toast.success(t('users.resetPassword.copiedToast', 'Password copied to clipboard'));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t('users.resetPassword.copyFailed', 'Unable to copy password'));
    }
  };

  const handleUseDefaultPassword = async () => {
    try {
      setFetchingDefault(true);
      const { data, error } = await supabase.rpc('admin_get_default_password_for_reset');
      if (error) throw error;

      if (data) {
        setNewPassword(data);
        setShowPassword(true);
        setCopied(false);
        toast.success(t('users.resetPassword.defaultLoadedToast', 'Default reset password loaded'));
      } else {
        toast.error(t('users.resetPassword.defaultNotConfigured', 'Default reset password is not configured. Generate a password or configure it in Settings.'));
      }
    } catch (err) {
      console.error('Fetch default reset password error:', err);
      toast.error(t('users.resetPassword.defaultLoadFailed', 'Failed to load default reset password'));
    } finally {
      setFetchingDefault(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    const policyCheck = validatePasswordPolicy(newPassword);
    if (!policyCheck.isValid) {
      toast.error(policyCheck.message);
      return;
    }

    try {
      setLoading(true);
      await onResetPassword(user.id, newPassword);
      setNewPassword('');
      setCopied(false);
      onClose();
    } catch (error) {
      console.error('Reset password error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (loading) return;
    setNewPassword('');
    setCopied(false);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) handleClose(); }}>
      <DialogContent
        className="max-w-md bg-card text-card-foreground rounded-xl border border-border shadow-xl"
        onEscapeKeyDown={(e) => { if (loading) e.preventDefault(); }}
        onPointerDownOutside={(e) => { if (loading) e.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-bold flex items-center gap-2 text-foreground">
            <KeyRound className="w-5 h-5 text-primary" aria-hidden="true" />
            <span>{t('users.resetPassword.title', 'Reset Password')}</span>
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {t('users.resetPassword.description', 'Set a new password for user:')}{' '}
            <strong className="text-foreground">{user?.full_name}</strong> ({user?.email})
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="p-4 rounded-lg bg-muted/30 border border-border/50 space-y-3">
            <div className="flex items-center justify-between gap-1 flex-wrap">
              <Label htmlFor="new_password" className="text-sm font-medium">
                {t('users.resetPassword.newPasswordLabel', 'New Password')} *
              </Label>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={fetchingDefault || loading}
                  onClick={handleUseDefaultPassword}
                  className="text-[11px] text-primary hover:underline flex items-center gap-1 h-11 sm:h-7 px-2 cursor-pointer"
                >
                  <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                  <span>
                    {fetchingDefault
                      ? t('common.loading', 'Loading...')
                      : t('users.resetPassword.useDefaultBtn', 'Use Default Password')}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={loading}
                  onClick={handleGenerateRandom}
                  className="text-[11px] text-primary hover:underline flex items-center gap-1 h-11 sm:h-7 px-2 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>{t('users.resetPassword.generateBtn', 'Generate Password')}</span>
                </Button>
              </div>
            </div>

            <div className="relative">
              <Input
                id="new_password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                placeholder={t('users.resetPassword.placeholder', 'At least 12 characters (A-Z, a-z, 0-9, symbol)')}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setCopied(false);
                }}
                className="pr-20 h-9 text-base sm:text-sm font-mono rounded-lg bg-background border border-input"
              />

              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                {newPassword && (
                  <button
                    type="button"
                    onClick={handleCopyPassword}
                    aria-label={t('users.resetPassword.copyBtn', 'Copy password')}
                    title={t('users.resetPassword.copyBtn', 'Copy password')}
                    className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? t('common.hide', 'Hide password') : t('common.show', 'Show password')}
                  className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            <PasswordPolicyChecklist password={newPassword} />
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="ghost"
              disabled={loading}
              onClick={handleClose}
              className="h-11 sm:h-9 px-3 rounded-lg text-xs cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              disabled={loading}
              className="h-11 sm:h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs cursor-pointer shadow-xs"
            >
              {loading
                ? t('common.saving', 'Saving...')
                : t('users.resetPassword.saveBtn', 'Save New Password')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default ResetPasswordModal;

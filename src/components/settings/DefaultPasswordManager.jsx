import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { KeyRound, Eye, EyeOff, Save, RefreshCw, CheckCircle2, XCircle, AlertCircle } from 'lucide-react';
import { validatePasswordPolicy, generateStrongPassword } from '@/lib/passwordPolicy';
import toast from 'react-hot-toast';
import { useTranslation } from '@/i18n';

const DefaultPasswordManager = ({ canUpdate }) => {
  const { t } = useTranslation();
  const [status, setStatus] = useState({ configured: false, updated_at: null });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [validation, setValidation] = useState({ isValid: false, message: '' });

  useEffect(() => {
    fetchConfigStatus();
  }, []);

  useEffect(() => {
    if (passwordInput) {
      setValidation(validatePasswordPolicy(passwordInput));
    } else {
      setValidation({ isValid: false, message: '' });
    }
  }, [passwordInput]);

  const fetchConfigStatus = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase.rpc('admin_get_default_password_status');
      if (!error && data) {
        setStatus(data);
      } else {
        // Fallback check if RPC not executed in database yet
        const { data: dbSetting } = await supabase
          .from('system_settings')
          .select('updated_at')
          .eq('key', 'default_reset_password_config')
          .maybeSingle();

        if (dbSetting) {
          setStatus({ configured: true, updated_at: dbSetting.updated_at });
        }
      }
    } catch (e) {
      console.warn('Fetch password config status error:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleSetRandomPassword = () => {
    const strongPw = generateStrongPassword();
    setPasswordInput(strongPw);
    setShowPassword(true);
    toast.success(t('settings.toasts.generatePasswordSuccess', 'Generated secure password matching policy successfully'));
  };

  const handleSavePassword = async (e) => {
    e.preventDefault();
    if (!canUpdate) {
      return toast.error(t('settings.toasts.permissionDenied', { perm: 'settings.update', defaultValue: 'You do not have permission to update settings (Requires settings.update)' }));
    }

    const policyCheck = validatePasswordPolicy(passwordInput);
    if (!policyCheck.isValid) {
      return toast.error(policyCheck.message);
    }

    try {
      setSaving(true);
      const { data, error } = await supabase.rpc('admin_update_default_password', {
        p_password: passwordInput
      });

      if (error) throw error;

      if (data?.success) {
        toast.success(t('settings.toasts.defaultPasswordSaved', 'Default reset password saved successfully'));
        setStatus({ configured: true, updated_at: data.updated_at || new Date().toISOString() });
        setPasswordInput('');
        setShowPassword(false);
      } else {
        toast.error(data?.message || t('settings.toasts.defaultPasswordSaveFailed', 'An error occurred while saving default reset password'));
      }
    } catch (err) {
      console.error('Save default password error:', err);
      toast.error(err.message || t('settings.toasts.defaultPasswordSaveFailed', 'An error occurred while saving default reset password'));
    } finally {
      setSaving(false);
    }
  };

  // Password Policy Checklist Helpers
  const reqMinLen = passwordInput.length >= 12;
  const reqUpper = /[A-Z]/.test(passwordInput);
  const reqLower = /[a-z]/.test(passwordInput);
  const reqDigit = /[0-9]/.test(passwordInput);
  const reqSymbol = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(passwordInput);
  const reqNoSpace = passwordInput.length > 0 && passwordInput === passwordInput.trim();

  return (
    <div className="p-4 rounded-xl bg-card border border-border shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/20 pb-3">
        <div className="flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-primary shrink-0" />
          <div>
            <h4 className="text-sm font-bold text-foreground">
              {t('settings.defaultPassword.title')}
            </h4>
            <p className="text-[11px] text-muted-foreground">
              {t('settings.defaultPassword.description')}
            </p>
          </div>
        </div>

        {/* Status Badge */}
        <div className="shrink-0">
          {loading ? (
            <span className="text-[11px] text-muted-foreground animate-pulse">{t('common.loading')}</span>
          ) : status.configured ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t('status.active')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border border-zinc-500/30">
              <XCircle className="w-3.5 h-3.5" />
              {t('status.inactive')}
            </span>
          )}
        </div>
      </div>

      <form onSubmit={handleSavePassword} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div className="md:col-span-2 space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="default_reset_pw" className="text-xs font-semibold text-foreground">
                {t('settings.defaultPassword.inputLabel', 'New Default Reset Password *')}
              </Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleSetRandomPassword}
                disabled={!canUpdate || saving}
                className="text-[11px] text-primary hover:underline h-11 sm:h-7 px-2 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                {t('settings.defaultPassword.generateBtn', 'Generate Secure Default')}
              </Button>
            </div>


            <div className="relative">
              <Input
                id="default_reset_pw"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                disabled={!canUpdate || saving}
                placeholder={status.configured ? t('settings.defaultPassword.placeholderConfigured', '•••••••••••• (Configured - enter new value to change)') : t('settings.defaultPassword.placeholderEmpty', 'Enter default password (minimum 12 characters)')}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                className="pr-10 h-11 sm:h-9 text-base sm:text-xs rounded-lg bg-background border border-input"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? t('common.hidePassword', 'Hide password') : t('common.showPassword', 'Show password')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-muted-foreground hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          </div>

          <div>
            <Button
              type="submit"
              disabled={!canUpdate || saving || !passwordInput || !validation.isValid}
              className="w-full h-11 sm:h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground flex items-center justify-center gap-2 text-xs font-semibold cursor-pointer shadow-xs"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? t('settings.defaultPassword.saving', 'Saving...') : t('settings.defaultPassword.savePasswordBtn', 'Save Default Password')}
            </Button>
          </div>
        </div>

        {/* Live Password Policy Checklist */}
        {passwordInput && (
          <div className="p-3 rounded-lg bg-muted/30 border border-border/50 space-y-2 text-[11px]">
            <span className="font-bold text-foreground block">{t('settings.defaultPassword.checklistTitle', 'Password Policy Checklist (Live Validation):')}</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              <span className={`flex items-center gap-1.5 ${reqMinLen ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}`}>
                {reqMinLen ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                {t('settings.defaultPassword.reqMinLen', 'Minimum 12 characters')}
              </span>
              <span className={`flex items-center gap-1.5 ${reqUpper ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}`}>
                {reqUpper ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                {t('settings.defaultPassword.reqUpper', 'At least 1 uppercase letter (A-Z)')}
              </span>
              <span className={`flex items-center gap-1.5 ${reqLower ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}`}>
                {reqLower ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                {t('settings.defaultPassword.reqLower', 'At least 1 lowercase letter (a-z)')}
              </span>
              <span className={`flex items-center gap-1.5 ${reqDigit ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}`}>
                {reqDigit ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                {t('settings.defaultPassword.reqDigit', 'At least 1 number (0-9)')}
              </span>
              <span className={`flex items-center gap-1.5 ${reqSymbol ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}`}>
                {reqSymbol ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                {t('settings.defaultPassword.reqSymbol', 'At least 1 special character (!@#$%^&*)')}
              </span>
              <span className={`flex items-center gap-1.5 ${reqNoSpace ? 'text-emerald-600 font-semibold' : 'text-muted-foreground'}`}>
                {reqNoSpace ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                {t('settings.defaultPassword.reqNoSpace', 'No leading or trailing spaces')}
              </span>
            </div>

            {validation.message && !validation.isValid && (
              <p className="text-red-500 font-medium text-[11px] pt-1 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {validation.message}
              </p>
            )}
          </div>
        )}
      </form>
    </div>
  );
};

export default DefaultPasswordManager;

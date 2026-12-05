import { CheckCircle2, XCircle } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { cn } from '@/lib/utils';

const PasswordPolicyChecklist = ({ password = '', className = '' }) => {
  const { t } = useTranslation();
  if (!password) return null;

  const rules = [
    {
      id: 'minLen',
      met: password.length >= 12,
      label: t('settings.defaultPassword.reqMinLen', 'Minimum 12 characters'),
    },
    {
      id: 'upper',
      met: /[A-Z]/.test(password),
      label: t('settings.defaultPassword.reqUpper', 'At least 1 uppercase letter (A-Z)'),
    },
    {
      id: 'lower',
      met: /[a-z]/.test(password),
      label: t('settings.defaultPassword.reqLower', 'At least 1 lowercase letter (a-z)'),
    },
    {
      id: 'digit',
      met: /[0-9]/.test(password),
      label: t('settings.defaultPassword.reqDigit', 'At least 1 number (0-9)'),
    },
    {
      id: 'symbol',
      met: /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password),
      label: t('settings.defaultPassword.reqSymbol', 'At least 1 special character (!@#$%^&*)'),
    },
    {
      id: 'noSpace',
      met: password.length > 0 && password === password.trim(),
      label: t('settings.defaultPassword.reqNoSpace', 'No leading or trailing spaces'),
    },
  ];

  return (
    <div
      className={cn(
        'p-3 rounded-lg bg-muted/40 border border-border/60 space-y-2 text-xs',
        className
      )}
    >
      <span className="font-semibold text-foreground block">
        {t('settings.defaultPassword.checklistTitle', 'Password Policy Checklist (Live Validation):')}
      </span>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {rules.map((rule) => (
          <span
            key={rule.id}
            className={cn(
              'flex items-center gap-1.5',
              rule.met ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-muted-foreground'
            )}
          >
            {rule.met ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{rule.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
};

export default PasswordPolicyChecklist;

import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Mail,
  Phone,
  UserCheck,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useTranslation } from '@/i18n';
import { formatWaitingDuration } from '@/lib/pendingApprovalOverdue';

const COMPACT_MAX_VISIBLE_APPROVERS = 2;

export const PendingOverdueBadge = ({ evaluation, showElapsed = true, className = '' }) => {
  const { t } = useTranslation();

  if (!evaluation?.isPending || !evaluation?.isOverdue) {
    return null;
  }

  const waitingText = formatWaitingDuration(evaluation.elapsedMs, t);

  return (
    <span
      role="status"
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 whitespace-nowrap ${className}`}
      title={`${t('pendingApprovalOverdue.badge', 'Overdue')} (${waitingText})`}
    >
      <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{t('pendingApprovalOverdue.badge', 'Overdue')}</span>
      {showElapsed && (
        <span className="font-semibold opacity-90">({waitingText})</span>
      )}
    </span>
  );
};

const ApproverContactActions = ({ approver, copiedKey, onCopy, compact = false }) => {
  const { t } = useTranslation();
  const hasPhone = Boolean(approver?.phone);
  const hasEmail = Boolean(approver?.email);

  if (!hasPhone && !hasEmail) {
    return null;
  }

  const phoneCopyKey = `phone:${approver.id}`;
  const emailCopyKey = `email:${approver.id}`;

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 ${compact ? 'mt-1' : 'mt-1.5'}`}
      onClick={(e) => e.stopPropagation()}
    >
      {hasPhone && (
        <span className="inline-flex items-center rounded-md border border-border/70 bg-background/80 text-[11px] overflow-hidden max-w-full">
          <a
            href={`tel:${approver.phone}`}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 px-2 py-1 text-foreground hover:text-primary hover:bg-accent/60 transition-colors cursor-pointer min-w-0"
            aria-label={t('pendingApprovalOverdue.callApprover', 'Call {{name}}', {
              name: approver.fullName,
            })}
            title={approver.phone}
          >
            <Phone className="w-3 h-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span className="truncate font-mono">{approver.phone}</span>
          </a>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCopy(phoneCopyKey, approver.phone, 'phone');
            }}
            className="px-1.5 py-1 border-l border-border/60 text-muted-foreground hover:text-foreground hover:bg-accent/60 transition-colors cursor-pointer"
            aria-label={t('pendingApprovalOverdue.copyPhone', 'Copy phone number')}
            title={t('pendingApprovalOverdue.copyPhone', 'Copy phone number')}
          >
            {copiedKey === phoneCopyKey ? (
              <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="w-3 h-3" aria-hidden="true" />
            )}
          </button>
        </span>
      )}

      {hasEmail && (
        <span className="inline-flex items-center rounded-md border border-border/70 bg-background/80 text-[11px] overflow-hidden max-w-full">
          <a
            href={`mailto:${approver.email}`}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 px-2 py-1 text-foreground hover:text-primary hover:bg-accent/60 transition-colors cursor-pointer min-w-0 max-w-[200px] sm:max-w-[240px]"
            aria-label={t('pendingApprovalOverdue.emailApprover', 'Email {{name}}', {
              name: approver.fullName,
            })}
            title={approver.email}
          >
            <Mail className="w-3 h-3 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span className="truncate">{approver.email}</span>
          </a>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCopy(emailCopyKey, approver.email, 'email');
            }}
            className="px-1.5 py-1 border-l border-border/60 text-muted-foreground hover:text-foreground hover:bg-accent/60 transition-colors cursor-pointer shrink-0"
            aria-label={t('pendingApprovalOverdue.copyEmail', 'Copy email address')}
            title={t('pendingApprovalOverdue.copyEmail', 'Copy email address')}
          >
            {copiedKey === emailCopyKey ? (
              <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="w-3 h-3" aria-hidden="true" />
            )}
          </button>
        </span>
      )}
    </div>
  );
};

export const PendingApprovalOverdueNotice = ({
  followUp,
  variant = 'compact',
  className = '',
}) => {
  const { t } = useTranslation();
  const [copiedKey, setCopiedKey] = useState(null);
  const [expanded, setExpanded] = useState(false);

  if (!followUp || !followUp.evaluation?.isPending) {
    return null;
  }

  const { evaluation, approvers = [], loading = false } = followUp;
  const isOverdue = Boolean(evaluation.isOverdue);
  const isCompact = variant === 'compact';
  const waitingText = isOverdue ? formatWaitingDuration(evaluation.elapsedMs, t) : null;

  const visibleApprovers =
    isCompact && !expanded && approvers.length > COMPACT_MAX_VISIBLE_APPROVERS
      ? approvers.slice(0, COMPACT_MAX_VISIBLE_APPROVERS)
      : approvers;
  const hiddenCount = Math.max(0, approvers.length - visibleApprovers.length);

  const handleCopy = async (key, value, type) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(
        type === 'phone'
          ? t('pendingApprovalOverdue.phoneCopied', 'Phone number copied')
          : t('pendingApprovalOverdue.emailCopied', 'Email copied')
      );
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      toast.error(t('pendingApprovalOverdue.copyFailed', 'Copy failed'));
    }
  };

  const containerTone = isOverdue
    ? 'border-rose-500/35 bg-rose-500/10 text-rose-950 dark:text-rose-100'
    : 'border-amber-500/25 bg-amber-500/5 text-foreground';

  const headerTextTone = isOverdue
    ? 'text-rose-700 dark:text-rose-300'
    : 'text-amber-700 dark:text-amber-300';

  return (
    <div
      className={`rounded-xl border ${containerTone} ${isCompact ? 'p-2.5 space-y-2 text-[11px]' : 'p-3.5 space-y-2.5 text-xs'} ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className={`flex items-center gap-1.5 font-bold ${headerTextTone}`}>
          {isOverdue ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {isOverdue
              ? t('pendingApprovalOverdue.followUpTitle', 'Approval Overdue')
              : t('pendingApprovalOverdue.pendingApproverTitle', 'Pending Approval By')}
          </span>
        </div>

        {isOverdue && waitingText && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600/15 text-rose-700 dark:text-rose-200 border border-rose-500/30 whitespace-nowrap">
            <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{waitingText}</span>
          </span>
        )}
      </div>

      {!isCompact && (
        <p className={`text-[11px] ${isOverdue ? 'text-rose-800/90 dark:text-rose-200/90' : 'text-muted-foreground'}`}>
          {isOverdue
            ? t(
                'pendingApprovalOverdue.followUpSubtitle',
                'Waiting over {{hours}}h — follow up with the approver below',
                { hours: evaluation.thresholdHours }
              )
            : t(
                'pendingApprovalOverdue.pendingApproverSubtitle',
                'You can contact the approver below to follow up'
              )}
        </p>
      )}

      {loading && approvers.length === 0 ? (
        <p className="text-[11px] text-muted-foreground italic">
          {t('common.loading', 'Loading...')}
        </p>
      ) : approvers.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          {t('pendingApprovalOverdue.noApproverFound', 'Please contact an administrator to follow up')}
        </p>
      ) : (
        <div className="space-y-1.5">
          {!isCompact && (
            <div className="text-[11px] font-semibold text-muted-foreground">
              {t('pendingApprovalOverdue.approversLabel', 'Responsible Approver(s)')} ({approvers.length})
            </div>
          )}

          <ul className="space-y-1.5 list-none p-0 m-0">
            {visibleApprovers.map((approver) => (
              <li
                key={approver.id}
                className={`rounded-lg border ${
                  isOverdue
                    ? 'border-rose-500/20 bg-background/70'
                    : 'border-border/60 bg-background/70'
                } ${isCompact ? 'px-2 py-1.5' : 'px-3 py-2'}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-semibold text-foreground truncate">
                    {approver.fullName}
                  </span>
                  {!isCompact && approver.roleLabel && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                      {approver.roleLabel}
                    </span>
                  )}
                </div>

                <ApproverContactActions
                  approver={approver}
                  copiedKey={copiedKey}
                  onCopy={handleCopy}
                  compact={isCompact}
                />
              </li>
            ))}
          </ul>

          {isCompact && approvers.length > COMPACT_MAX_VISIBLE_APPROVERS && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((prev) => !prev);
              }}
              className={`inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer hover:underline ${headerTextTone}`}
            >
              {expanded ? (
                <>
                  <ChevronUp className="w-3 h-3" aria-hidden="true" />
                  <span>{t('pendingApprovalOverdue.showLessApprovers', 'Show fewer')}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3 h-3" aria-hidden="true" />
                  <span>
                    {t('pendingApprovalOverdue.moreApprovers', '+{{count}} more approver(s)', {
                      count: hiddenCount,
                    })}
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default PendingApprovalOverdueNotice;

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { useTranslation } from '@/i18n';
import {
  probeAttachmentAvailability,
  resolveAttachmentUrl,
} from '@/lib/r2Storage';

const isImageAttachment = (attachment) => {
  const contentType = String(attachment?.content_type || '').toLowerCase();
  if (contentType.startsWith('image/')) return true;
  const nameOrKey = String(attachment?.name || attachment?.key || '').toLowerCase();
  return /\.(jpg|jpeg|png|webp|gif|svg)$/.test(nameOrKey);
};

export function StockInAttachmentChip({
  attachment,
  onRemove = null,
  variant = 'editor',
}) {
  const { t } = useTranslation();
  const attachmentKey = attachment?.key || attachment?.url || '';
  const attachmentProvider = attachment?.provider || null;
  const initialUrl = resolveAttachmentUrl({ key: attachmentKey, provider: attachmentProvider });
  const [probeState, setProbeState] = useState({
    status: 'checking',
    url: initialUrl,
  });

  useEffect(() => {
    let cancelled = false;
    const descriptor = { key: attachmentKey, provider: attachmentProvider };
    const fallbackUrl = resolveAttachmentUrl(descriptor);
    setProbeState({ status: 'checking', url: fallbackUrl });

    probeAttachmentAvailability(descriptor).then((result) => {
      if (cancelled) return;
      setProbeState({
        status: result.status,
        url: result.url || fallbackUrl,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [attachmentKey, attachmentProvider]);

  const isImage = isImageAttachment(attachment);
  const isMissing = probeState.status === 'missing';
  const displayName = attachment?.name || attachment?.key || '';
  const maxWidthClass = variant === 'detail' ? 'max-w-[220px]' : 'max-w-[180px]';

  if (isMissing) {
    return (
      <div
        role="status"
        data-attachment-status="missing"
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/40 text-xs text-amber-800 dark:text-amber-200"
        title={`${displayName} — ${t('stockIn.attachments.fileMissing')}`}
      >
        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" strokeWidth={1.75} />
        <span className={`${maxWidthClass} truncate font-medium line-through opacity-80`}>
          {displayName}
        </span>
        <span className="shrink-0 font-semibold text-amber-700 dark:text-amber-300">
          · {t('stockIn.attachments.fileMissing')}
        </span>
        {typeof onRemove === 'function' && (
          <button
            type="button"
            onClick={() => onRemove(attachment.key)}
            aria-label={t('common.delete')}
            className="text-amber-700/80 dark:text-amber-300/80 hover:text-destructive p-0.5 rounded transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        )}
      </div>
    );
  }

  const IconComponent = isImage ? ImageIcon : FileText;

  if (variant === 'detail') {
    return (
      <a
        href={probeState.url}
        target="_blank"
        rel="noopener noreferrer"
        data-attachment-status={probeState.status}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs font-medium text-foreground hover:border-primary hover:text-primary transition-colors cursor-pointer"
      >
        <IconComponent className="w-3.5 h-3.5 text-indigo-500 shrink-0" strokeWidth={1.5} />
        <span className={`${maxWidthClass} truncate`}>{displayName}</span>
        <ExternalLink className="w-3 h-3 opacity-60 shrink-0" strokeWidth={1.5} />
      </a>
    );
  }

  return (
    <div
      data-attachment-status={probeState.status}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-background border border-border text-xs"
    >
      <IconComponent className="w-4 h-4 text-muted-foreground shrink-0" strokeWidth={1.5} />
      <a
        href={probeState.url}
        target="_blank"
        rel="noopener noreferrer"
        className={`${maxWidthClass} truncate text-foreground hover:underline inline-flex items-center gap-1 cursor-pointer`}
      >
        <span className="truncate">{displayName}</span>
        <ExternalLink className="w-3 h-3 shrink-0 text-muted-foreground" strokeWidth={1.5} />
      </a>
      {typeof onRemove === 'function' && (
        <button
          type="button"
          onClick={() => onRemove(attachment.key)}
          aria-label={t('common.delete')}
          className="text-muted-foreground hover:text-destructive p-0.5 rounded transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      )}
    </div>
  );
}

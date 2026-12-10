import { useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Hash, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/i18n';
import { parseSerialInput } from '@/lib/stockInSerials';

const SERIAL_COLLAPSE_THRESHOLD = 20;

export const MultiSerialInput = ({
  id,
  value = '',
  quantity = 1,
  onChange,
  crossRowDuplicates = [],
  inStockClashes = [],
  showSubmitError = false,
  disabled = false,
}) => {
  const { t } = useTranslation();
  const [isChipsExpanded, setIsChipsExpanded] = useState(false);

  const parsed = useMemo(() => parseSerialInput(value), [value]);
  const qty = Math.max(0, parseInt(quantity, 10) || 0);

  const inLineDupSet = useMemo(() => new Set(parsed.duplicates), [parsed.duplicates]);
  const crossRowDupSet = useMemo(
    () => new Set((crossRowDuplicates || []).map((sn) => String(sn).trim().toUpperCase())),
    [crossRowDuplicates]
  );
  const inStockClashSet = useMemo(
    () => new Set((inStockClashes || []).map((sn) => String(sn).trim().toUpperCase())),
    [inStockClashes]
  );

  const isEmpty = parsed.count === 0;
  const isExact = !isEmpty && qty > 0 && parsed.count === qty;
  const isIncomplete = !isEmpty && qty > 0 && parsed.count < qty;
  const isExceeds = !isEmpty && parsed.count > qty;
  const hasDuplicates = parsed.duplicates.length > 0 || crossRowDupSet.size > 0;
  const hasClashes = inStockClashSet.size > 0;
  const hasHardError =
    hasDuplicates || hasClashes || isExceeds || (showSubmitError && isIncomplete);

  const counterToneClass = useMemo(() => {
    if (hasHardError) {
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
    }
    if (isEmpty) {
      return 'bg-muted text-muted-foreground border-border';
    }
    if (isExact) {
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    }
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
  }, [hasHardError, isEmpty, isExact]);

  const textareaBorderClass = useMemo(() => {
    if (hasHardError) {
      return 'border-rose-500/60 focus:ring-rose-500/40';
    }
    if (isIncomplete) {
      return 'border-amber-500/50 focus:ring-amber-500/40';
    }
    if (isExact) {
      return 'border-emerald-500/50 focus:ring-emerald-500/40';
    }
    return 'border-border focus:ring-ring';
  }, [hasHardError, isIncomplete, isExact]);

  const handleTextareaChange = (e) => {
    const nextRaw = e.target.value;
    onChange?.(nextRaw, parseSerialInput(nextRaw));
  };

  const handleRemoveChipAt = (removeIndex) => {
    if (disabled) return;
    const nextList = parsed.serials.filter((_, idx) => idx !== removeIndex);
    const nextRaw = nextList.join('\n');
    onChange?.(nextRaw, parseSerialInput(nextRaw));
  };

  const handleClearAll = () => {
    if (disabled) return;
    onChange?.('', parseSerialInput(''));
  };

  const crossRowDupList = useMemo(() => Array.from(crossRowDupSet), [crossRowDupSet]);
  const inStockClashList = useMemo(() => Array.from(inStockClashSet), [inStockClashSet]);

  return (
    <div className="space-y-2 w-full min-w-0">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label
          htmlFor={id}
          className="text-xs font-medium text-foreground inline-flex items-center gap-1.5"
        >
          <Hash className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
          <span>{t('stockIn.serials.label')}</span>
          <span className="text-[11px] font-normal text-muted-foreground hidden sm:inline">
            ({t('stockIn.serials.optionalHint')})
          </span>
        </label>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            title={t('stockIn.serials.counterTooltip')}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold tabular-nums border ${counterToneClass}`}
          >
            {isExact && !hasHardError ? (
              <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
            ) : hasHardError ? (
              <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
            ) : isIncomplete ? (
              <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
            ) : null}
            <span>
              {parsed.count} / {qty}
            </span>
          </span>

          {!isEmpty && !disabled && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClearAll}
              className="h-11 sm:h-7 min-h-[36px] sm:min-h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive gap-1 rounded-md cursor-pointer"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>{t('stockIn.serials.clearAll')}</span>
            </Button>
          )}
        </div>
      </div>

      <textarea
        id={id}
        rows={Math.min(6, Math.max(2, parsed.count > 0 ? Math.min(4, Math.ceil(parsed.count / 3)) : 2))}
        disabled={disabled}
        value={value}
        onChange={handleTextareaChange}
        placeholder={t('stockIn.serials.placeholder')}
        spellCheck={false}
        className={`w-full min-h-[68px] rounded-md border bg-background px-3 py-2 text-base sm:text-xs font-mono text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-1 resize-y disabled:opacity-50 ${textareaBorderClass}`}
      />

      {parsed.count > 0 && (() => {
        const shouldCollapse = parsed.count > SERIAL_COLLAPSE_THRESHOLD && !isChipsExpanded;
        const visibleSerials = shouldCollapse
          ? parsed.serials.slice(0, SERIAL_COLLAPSE_THRESHOLD)
          : parsed.serials;
        const hiddenCount = parsed.count - visibleSerials.length;

        return (
          <div className="rounded-md border border-border/70 bg-muted/20 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-muted-foreground">
              <span>{t('stockIn.serials.normalizedPreview', { count: parsed.count })}</span>
              <div className="flex items-center gap-2">
                <span>
                  {isExact && !hasHardError
                    ? t('stockIn.serials.statusExact')
                    : isIncomplete
                      ? t('stockIn.serials.statusIncomplete', { missing: qty - parsed.count })
                      : isExceeds
                        ? t('stockIn.serials.statusExceeds', { excess: parsed.count - qty })
                        : ''}
                </span>
                {parsed.count > SERIAL_COLLAPSE_THRESHOLD && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-expanded={isChipsExpanded}
                    onClick={() => setIsChipsExpanded((prev) => !prev)}
                    className="h-11 sm:h-7 min-h-[36px] sm:min-h-7 px-2 text-[11px] text-primary hover:bg-primary/10 gap-1 rounded-md cursor-pointer"
                  >
                    {isChipsExpanded ? (
                      <>
                        <ChevronUp className="w-3 h-3" aria-hidden="true" />
                        <span>{t('common.collapse', 'Collapse')}</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3 h-3" aria-hidden="true" />
                        <span>
                          {t('common.expandAll', 'Expand All')} (+{hiddenCount})
                        </span>
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
              {visibleSerials.map((sn, idx) => {
                const isClash = inStockClashSet.has(sn);
                const isDup = inLineDupSet.has(sn) || crossRowDupSet.has(sn);
                const chipTone = isClash || isDup
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40'
                  : 'bg-background text-foreground border-border';

                return (
                  <span
                    key={`${sn}-${idx}`}
                    className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-md border text-[11px] font-mono max-w-full break-all ${chipTone}`}
                  >
                    <span className="text-[10px] text-muted-foreground/80 tabular-nums select-none">
                      {idx + 1}.
                    </span>
                    <span className="font-medium break-all">{sn}</span>
                    {!disabled && (
                      <button
                        type="button"
                        onClick={() => handleRemoveChipAt(idx)}
                        aria-label={t('stockIn.serials.removeSerialAria', { serial: sn })}
                        className="ml-0.5 p-1 min-w-[24px] min-h-[24px] rounded hover:bg-destructive/15 hover:text-destructive inline-flex items-center justify-center cursor-pointer transition-colors"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })()}

      {parsed.duplicates.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md px-2.5 py-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="break-words">
            {t('stockIn.serials.duplicateInlineError', {
              serials: parsed.duplicates.join(', '),
            })}
          </span>
        </div>
      )}

      {crossRowDupList.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md px-2.5 py-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="break-words">
            {t('stockIn.serials.duplicateCrossLineError', {
              serials: crossRowDupList.join(', '),
            })}
          </span>
        </div>
      )}

      {inStockClashList.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md px-2.5 py-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="break-words">
            {t('stockIn.serials.inStockClashError', {
              serials: inStockClashList.join(', '),
            })}
          </span>
        </div>
      )}

      {isExceeds && (
        <div
          role="alert"
          className="flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md px-2.5 py-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {t('stockIn.serials.exceedsError', { count: parsed.count, quantity: qty })}
          </span>
        </div>
      )}

      {isIncomplete && showSubmitError && (
        <div
          role="alert"
          className="flex items-start gap-1.5 text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md px-2.5 py-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {t('stockIn.serials.submitMismatchError', { count: parsed.count, quantity: qty })}
          </span>
        </div>
      )}

      {isIncomplete && !showSubmitError && (
        <div className="flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-md px-2.5 py-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {t('stockIn.serials.draftIncompleteWarning', { count: parsed.count, quantity: qty })}
          </span>
        </div>
      )}
    </div>
  );
};

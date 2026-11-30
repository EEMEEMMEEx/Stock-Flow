import { useEffect, useMemo, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Plus, Search, X } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { findExactMasterMatch, searchMasterItems } from '@/lib/stockInCatalogSearch';

export const MasterItemCombobox = ({
  value = '',
  sku = '',
  itemId = null,
  masterItems = [],
  loading = false,
  onChangeName,
  onSelectMasterItem,
  onUnlinkMasterItem,
  placeholder,
  ariaLabel,
  required = false,
}) => {
  const { t } = useTranslation();
  const containerRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const matchedItem = useMemo(
    () => findExactMasterMatch(masterItems, { item_id: itemId, sku, name: value }),
    [masterItems, itemId, sku, value]
  );

  const suggestions = useMemo(
    () => searchMasterItems(masterItems, value, { limit: 8 }),
    [masterItems, value]
  );

  const trimmedQuery = String(value || '').trim();
  const showCreateOption = trimmedQuery.length > 0 && !matchedItem;
  const totalOptions = suggestions.length + (showCreateOption ? 1 : 0);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSelectOption = (index) => {
    if (index < suggestions.length) {
      const picked = suggestions[index];
      onSelectMasterItem?.(picked);
      setIsOpen(false);
      return;
    }
    if (showCreateOption) {
      onUnlinkMasterItem?.();
      setIsOpen(false);
    }
  };

  const handleKeyDown = (e) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setIsOpen(true);
      return;
    }
    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalOptions > 0) setActiveIndex((prev) => (prev + 1) % totalOptions);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalOptions > 0) setActiveIndex((prev) => (prev - 1 + totalOptions) % totalOptions);
    } else if (e.key === 'Enter' && totalOptions > 0) {
      e.preventDefault();
      handleSelectOption(activeIndex);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search
          className="w-4 h-4 text-muted-foreground absolute left-2.5 pointer-events-none"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <Input
          aria-label={ariaLabel || t('stockIn.manualDialog.searchOrCreatePlaceholder')}
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          required={required}
          value={value}
          placeholder={placeholder || t('stockIn.manualDialog.searchOrCreatePlaceholder')}
          onFocus={() => {
            setIsOpen(true);
            setActiveIndex(0);
          }}
          onChange={(e) => {
            onChangeName?.(e.target.value);
            setIsOpen(true);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          className="h-9 pl-8 pr-20 text-sm font-normal rounded-md bg-background border-border"
        />

        <div className="absolute right-2 flex items-center gap-1">
          {matchedItem ? (
            <>
              <span className="px-1.5 py-0.5 rounded text-[11px] font-mono font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                {t('stockIn.manualDialog.existingBadge')}
              </span>
              {itemId && (
                <button
                  type="button"
                  onClick={() => onUnlinkMasterItem?.()}
                  aria-label={t('stockIn.manualDialog.unlinkMasterItem')}
                  title={t('stockIn.manualDialog.unlinkMasterItem')}
                  className="p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              )}
            </>
          ) : trimmedQuery ? (
            <span className="px-1.5 py-0.5 rounded text-[11px] font-mono font-medium bg-muted text-muted-foreground border border-border">
              {t('stockIn.manualDialog.newBadge')}
            </span>
          ) : null}
        </div>
      </div>

      {isOpen && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-md"
        >
          {loading ? (
            <div className="px-3 py-2 text-xs text-muted-foreground">{t('common.loading')}</div>
          ) : suggestions.length === 0 && !showCreateOption ? (
            <div className="px-3 py-2 text-xs text-muted-foreground">
              {t('stockIn.manualDialog.noMatchesHint')}
            </div>
          ) : (
            <>
              {suggestions.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectOption(idx);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-md flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isActive ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60 text-popover-foreground'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{item.name}</div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground truncate">
                        {item.sku && <span className="font-mono">{item.sku}</span>}
                        {item.model && <span>{item.model}</span>}
                      </div>
                    </div>
                    {item.unit && (
                      <span className="text-xs font-mono text-muted-foreground shrink-0">
                        {item.unit}
                      </span>
                    )}
                  </button>
                );
              })}

              {showCreateOption && (
                <button
                  type="button"
                  role="option"
                  aria-selected={activeIndex === suggestions.length}
                  onMouseEnter={() => setActiveIndex(suggestions.length)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectOption(suggestions.length);
                  }}
                  className={`w-full text-left px-2.5 py-2 mt-0.5 border-t border-border/60 rounded-md flex items-center gap-2 text-xs transition-colors cursor-pointer ${
                    activeIndex === suggestions.length
                      ? 'bg-accent text-accent-foreground'
                      : 'hover:bg-accent/60 text-muted-foreground'
                  }`}
                >
                  <Plus className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                  <span className="truncate">
                    {t('stockIn.manualDialog.createNewOption', { name: trimmedQuery })}
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

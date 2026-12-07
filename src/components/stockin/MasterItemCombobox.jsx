import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Input } from '@/components/ui/input';
import { Plus, Search, X } from 'lucide-react';
import { useTranslation } from '@/i18n';
import { findExactMasterMatch, searchMasterItems } from '@/lib/stockInCatalogSearch';

const DROPDOWN_MAX_HEIGHT = 240;
const DROPDOWN_GAP = 4;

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
  const listboxId = useId();
  const containerRef = useRef(null);
  const inputWrapperRef = useRef(null);
  const listboxRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [portalStyle, setPortalStyle] = useState(null);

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

  const updatePosition = useCallback(() => {
    const anchor = inputWrapperRef.current || containerRef.current;
    if (!anchor || typeof window === 'undefined') return;

    const rect = anchor.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - DROPDOWN_GAP - 8;
    const spaceAbove = rect.top - DROPDOWN_GAP - 8;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      120,
      Math.min(DROPDOWN_MAX_HEIGHT, openUpward ? spaceAbove : spaceBelow)
    );

    const nextStyle = {
      position: 'fixed',
      left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
      width: Math.min(rect.width, window.innerWidth - 16),
      maxHeight,
    };

    if (openUpward) {
      nextStyle.bottom = window.innerHeight - rect.top + DROPDOWN_GAP;
    } else {
      nextStyle.top = rect.bottom + DROPDOWN_GAP;
    }

    setPortalStyle(nextStyle);
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    updatePosition();

    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, updatePosition, suggestions.length, showCreateOption]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutsideClick = (event) => {
      const target = event.target;
      const inContainer = containerRef.current?.contains(target);
      const inListbox = listboxRef.current?.contains(target);
      if (!inContainer && !inListbox) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen]);

  const handleSelectOption = (index) => {
    if (index >= 0 && index < suggestions.length) {
      const picked = suggestions[index];
      onSelectMasterItem?.(picked);
      setIsOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (showCreateOption && index === suggestions.length) {
      onUnlinkMasterItem?.();
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const handleKeyDown = (e) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setIsOpen(true);
      setActiveIndex(totalOptions > 0 ? (e.key === 'ArrowDown' ? 0 : totalOptions - 1) : -1);
      return;
    }
    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalOptions > 0) {
        setActiveIndex((prev) => (prev < 0 ? 0 : (prev + 1) % totalOptions));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalOptions > 0) {
        setActiveIndex((prev) => (prev < 0 ? totalOptions - 1 : (prev - 1 + totalOptions) % totalOptions));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && activeIndex < totalOptions) {
        handleSelectOption(activeIndex);
      } else {
        setIsOpen(false);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const activeDescendantId =
    isOpen && activeIndex >= 0 && activeIndex < totalOptions
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  const dropdownContent =
    isOpen && portalStyle && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={listboxRef}
            id={listboxId}
            role="listbox"
            data-combobox-portal="true"
            style={portalStyle}
            onWheel={(e) => e.stopPropagation()}
            className="z-[60] pointer-events-auto overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-lg"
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
                      id={`${listboxId}-opt-${idx}`}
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
                    id={`${listboxId}-opt-${suggestions.length}`}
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
                    <Plus className="w-4 h-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    <span className="truncate">
                      {t('stockIn.manualDialog.createNewOption', { name: trimmedQuery })}
                    </span>
                  </button>
                )}
              </>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className="relative w-full">
      <div ref={inputWrapperRef} className="relative flex items-center">
        <Search
          className="w-4 h-4 text-muted-foreground absolute left-2.5 pointer-events-none"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <Input
          aria-label={ariaLabel || t('stockIn.manualDialog.searchOrCreatePlaceholder')}
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={isOpen ? listboxId : undefined}
          aria-activedescendant={activeDescendantId}
          aria-autocomplete="list"
          required={required}
          value={value}
          placeholder={placeholder || t('stockIn.manualDialog.searchOrCreatePlaceholder')}
          onFocus={() => {
            setIsOpen(true);
            setActiveIndex(-1);
          }}
          onChange={(e) => {
            onChangeName?.(e.target.value);
            setIsOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={handleKeyDown}
          className="h-9 pl-8 pr-20 text-base sm:text-sm font-normal rounded-md bg-background border-border"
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
                  <X className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" />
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

      {dropdownContent}
    </div>
  );
};

import { Globe } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { useTranslation } from '@/i18n';
import { cn } from '@/lib/utils';

export default function LanguageSwitcher({ className = '', variant = 'button' }) {
  const { lang, changeLanguage, languages, t } = useTranslation();

  const toggleLanguage = () => {
    changeLanguage(lang === 'th' ? 'en' : 'th');
  };

  if (variant === 'toggle') {
    return (
      <button
        type="button"
        onClick={toggleLanguage}
        title={t('nav.switchLanguage', 'Language')}
        aria-label={t('nav.switchLanguage', 'Language')}
        className={cn(
          'inline-flex h-10 min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 text-xs font-semibold text-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 cursor-pointer',
          className
        )}
      >
        <Globe className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
        <span className="uppercase font-bold tracking-wider text-[11px] text-primary">
          {lang === 'th' ? 'TH' : 'EN'}
        </span>
      </button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={t('nav.switchLanguage', 'Language')}
          aria-label={t('nav.switchLanguage', 'Language')}
          className={cn(
            'inline-flex h-10 min-h-[44px] sm:min-h-0 items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 text-xs font-semibold text-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 cursor-pointer',
            className
          )}
        >
          <Globe className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
          <span className="font-bold text-[11px] tracking-wide text-foreground uppercase">
            {lang === 'th' ? 'TH' : 'EN'}
          </span>
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" sideOffset={8} className="min-w-[8rem] p-1">
        {languages.map((l) => {
          const isSelected = l.code === lang;
          return (
            <DropdownMenuItem
              key={l.code}
              onSelect={() => changeLanguage(l.code)}
              className={cn(
                'justify-between px-2.5 py-1.5 text-xs font-medium',
                isSelected && 'bg-primary/10 text-primary font-bold'
              )}
            >
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] rounded px-1 py-0.5 bg-muted font-bold text-muted-foreground">
                  {l.flag}
                </span>
                <span>{l.label}</span>
              </div>
              {isSelected && <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

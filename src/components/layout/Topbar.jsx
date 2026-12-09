import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown, HelpCircle, LogOut, Menu, Moon, 
  Settings, ShieldCheck, Sun, UserRound
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/components/theme-provider';
import { useTranslation } from '@/i18n';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import NotificationBell from './NotificationBell';
import LanguageSwitcher from '@/components/common/LanguageSwitcher';
import RoleBadge from '@/components/ui/RoleBadge';
import { getRoleLabel, getRoleTextColorClass } from '@/lib/roleUtils';
import { resolveStorageUrl, handleStorageImageError } from '@/lib/r2Storage';

const controlClassName = 'h-10 w-10 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 shrink-0 inline-flex items-center justify-center rounded-lg border border-input bg-background text-foreground shadow-xs transition-colors duration-300 ease-in-out motion-reduce:transition-none hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 cursor-pointer';

const ROUTE_TITLE_KEYS = [
  ['/dashboard', 'nav.dashboard'],
  ['/projects', 'nav.projects'],
  ['/items', 'nav.items'],
  ['/stock-in', 'nav.stockIn'],
  ['/withdrawals', 'nav.withdrawals'],
  ['/checkouts', 'nav.checkouts'],
  ['/scrap', 'nav.scrap'],
  ['/history', 'nav.history'],
  ['/reports', 'nav.reports'],
  ['/users', 'nav.users'],
  ['/roles', 'nav.roles'],
  ['/settings', 'nav.settings'],
  ['/profile', 'nav.profile'],
  ['/manual', 'nav.manual'],
];

const getInitial = (name, email) => (name || email || 'U').trim().charAt(0).toUpperCase() || 'U';

const Avatar = ({ profile, user, className = '' }) => profile?.avatar_url ? (
  <img
    src={resolveStorageUrl(profile.avatar_url)}
    alt={profile.full_name || user?.email || 'User'}
    className={cn('rounded-full border border-border object-cover', className)}
    onError={(e) => handleStorageImageError(e, profile.avatar_url)}
  />
) : (
  <span className={cn('inline-flex items-center justify-center rounded-full bg-primary/15 font-semibold text-primary', className)}>
    {getInitial(profile?.full_name, user?.email)}
  </span>
);

const Topbar = ({ onMenuClick, menuButtonRef, isMobileMenuOpen }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { profile, user, signOut, can } = useAuth();
  const { theme, resolvedTheme, toggleTheme } = useTheme();
  const { t } = useTranslation();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const roleLabel = getRoleLabel(profile?.roles?.code || profile?.role || 'STAFF', profile?.roles?.name);
  const roleColorClass = getRoleTextColorClass(profile?.roles?.code || profile?.role || 'STAFF', profile?.roles?.name, profile?.roles);
  const themeLabel = resolvedTheme === 'dark' ? t('nav.lightMode') : t('nav.darkMode');

  const matchedRoute = ROUTE_TITLE_KEYS.find(([prefix]) =>
    location.pathname === prefix || location.pathname.startsWith(`${prefix}/`)
  );
  const currentPageTitle = matchedRoute ? t(matchedRoute[1]) : t('nav.dashboard');

  const handleSignOut = async () => {
    setUserMenuOpen(false);
    const { error: signOutError } = await signOut();
    if (!signOutError) navigate('/login', { replace: true });
  };

  return (
    <header className="sticky top-0 z-30 flex min-h-14 h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between border-b border-border bg-card/95 px-3 shadow-xs transition-colors duration-300 ease-in-out motion-reduce:transition-none sm:px-4 md:px-6 pt-[env(safe-area-inset-top)]">
      {/* Left side: Mobile Navigation Drawer Trigger + Desktop Route Title */}
      <div className="flex items-center gap-2 min-w-0">
        <div className="flex items-center md:hidden">
          <Button
            ref={menuButtonRef}
            variant="ghost"
            size="icon"
            type="button"
            title={isMobileMenuOpen ? t('nav.closeNavigation') : t('nav.openNavigation')}
            aria-label={isMobileMenuOpen ? t('nav.closeNavigation') : t('nav.openNavigation')}
            aria-expanded={isMobileMenuOpen}
            aria-controls="stockflow-sidebar"
            onClick={onMenuClick}
            className={controlClassName}
          >
            <Menu className="h-[19px] w-[19px]" aria-hidden="true" />
          </Button>
        </div>
        <span className="hidden md:inline-block truncate text-sm font-semibold text-foreground tracking-tight">
          {currentPageTitle}
        </span>
      </div>

      {/* Right side: Global Actions & User Profile Dropdown */}
      <div role="toolbar" className="flex items-center gap-2 ml-auto" aria-label={t('nav.headerControls', 'Header controls')}>
        {/* Language Switcher Dropdown */}
        <LanguageSwitcher />

        {/* Dark/Light Theme Toggle */}
        <Button
          variant="ghost"
          size="icon"
          type="button"
          title={themeLabel}
          aria-label={themeLabel}
          aria-pressed={resolvedTheme === 'dark'}
          onClick={(event) => toggleTheme(event)}
          className={cn('relative', controlClassName)}
        >
          <span
            className="relative inline-flex h-[18px] w-[18px] items-center justify-center pointer-events-none"
            aria-hidden="true"
          >
            <Sun
              data-theme-toggle-icon="true"
              aria-hidden="true"
              className={cn(
                'absolute h-[18px] w-[18px] transition-[transform,translate,scale,rotate,opacity] duration-300 ease-in-out motion-reduce:transition-none',
                resolvedTheme === 'dark' ? 'rotate-0 scale-100 opacity-100' : 'rotate-90 scale-0 opacity-0'
              )}
            />
            <Moon
              data-theme-toggle-icon="true"
              aria-hidden="true"
              className={cn(
                'absolute h-[18px] w-[18px] transition-[transform,translate,scale,rotate,opacity] duration-300 ease-in-out motion-reduce:transition-none',
                resolvedTheme === 'dark' ? '-rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100'
              )}
            />
          </span>
          <span className="sr-only">
            {theme === 'system' ? t('nav.darkMode') : themeLabel}
          </span>
        </Button>

        {/* Interactive In-App Notification Bell */}
        <NotificationBell />

        {/* User Profile Dropdown */}
        <DropdownMenu open={userMenuOpen} onOpenChange={setUserMenuOpen}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-10 min-h-[44px] sm:min-h-0 max-w-48 items-center gap-1.5 rounded-lg border border-input bg-background px-1.5 text-left text-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 cursor-pointer"
              aria-label={t('nav.userMenu')}
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
            >
              <Avatar profile={profile} user={user} className="h-6 w-6 shrink-0 text-xs" />
              <span className="hidden min-w-0 flex-1 lg:block">
                <span className="block truncate text-xs font-semibold">{profile?.full_name || user?.email || 'User'}</span>
                <span className={cn("mt-0.5 block truncate text-[10px] tracking-wide font-bold", roleColorClass)}>{roleLabel}</span>
              </span>
              <ChevronDown className={cn('hidden h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 sm:block', userMenuOpen && 'rotate-180')} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={10} className="w-[min(20rem,calc(100vw-1.5rem))]" aria-label={t('nav.userMenu')}>
            <div className="flex items-center gap-3 px-3 py-3">
              <Avatar profile={profile} user={user} className="h-10 w-10 shrink-0 text-base" />
              <div className="min-w-0">
                <DropdownMenuLabel className="truncate p-0 text-sm font-semibold">{profile?.full_name || user?.email || 'User'}</DropdownMenuLabel>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{user?.email || ''}</p>
                <div className="mt-1">
                  <RoleBadge role={profile?.roles?.code || profile?.role || 'STAFF'} roleName={profile?.roles?.name} roleObj={profile?.roles} size="sm" />
                </div>
              </div>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link to="/profile"><UserRound className="h-4 w-4 text-primary" aria-hidden="true" />{t('nav.profile')}</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to="/profile?tab=password"><ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />{t('auth.changePassword')}</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to="/manual"><HelpCircle className="h-4 w-4 text-primary" aria-hidden="true" />{t('nav.manual')}</Link></DropdownMenuItem>
            {can('settings.view') && <DropdownMenuItem asChild><Link to="/settings"><Settings className="h-4 w-4 text-primary" aria-hidden="true" />{t('nav.settings')}</Link></DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-destructive focus:bg-destructive/10 focus:text-destructive" onSelect={() => void handleSignOut()}><LogOut className="h-4 w-4" aria-hidden="true" />{t('nav.logout')}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
};

export default Topbar;

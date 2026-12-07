import { useState, useEffect } from 'react';
import { ArrowUpRight, ShieldCheck, Layers, Cpu, Compass, Menu, X, Play } from 'lucide-react';
import LanguageSwitcher from './LanguageSwitcher';
import BrandLogo from '@/components/common/BrandLogo';
import { useLandingLanguage } from '../context/LandingLanguageContext';
import { getAppLaunchUrl } from '../utils/appUrl';
import { APP_CONFIG } from '@/config/appConfig';

export default function LandingNavbar() {
  const { t } = useLandingLanguage();
  const appUrl = getAppLaunchUrl();
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      const nextScrolled = window.scrollY > 20;
      setIsScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled));
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const navLinks = [
    { label: t.nav.features, href: '#features', icon: Layers },
    { label: t.nav.simulator || 'จำลองการทำงาน', href: '#simulator', icon: Play },
    { label: t.nav.workflows, href: '#workflows', icon: Compass },
    { label: t.nav.architecture, href: '#architecture', icon: Cpu },
    { label: t.nav.security, href: '#security', icon: ShieldCheck },
  ];

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        isScrolled
          ? 'bg-zinc-950/85 backdrop-blur-xl border-b border-white/10 shadow-lg shadow-black/40 py-3'
          : 'bg-transparent py-4 sm:py-5'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        {/* Unified BrandLogo (Option A — Unified Brand Bridge) */}
        <a href="#" className="flex items-center gap-3 group shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl">
          <BrandLogo variant="showcase" size="md" />
          <div className="hidden sm:flex flex-col">
            <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold self-start">
              v{APP_CONFIG.version}
            </span>
            <span className="text-[11px] text-zinc-400 mt-0.5 tracking-wide">
              Inventory &amp; Material OS
            </span>
          </div>
        </a>

        {/* Desktop Navigation */}
        <nav className="hidden lg:flex items-center gap-1 bg-zinc-900/60 border border-white/10 rounded-full px-4 py-1.5 backdrop-blur-md">
          {navLinks.map((link) => {
            const Icon = link.icon;
            return (
              <a
                key={link.label}
                href={link.href}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white rounded-full transition-colors duration-150 hover:bg-white/5"
              >
                <Icon className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} />
                <span>{link.label}</span>
              </a>
            );
          })}
        </nav>

        {/* Actions: Multi-language Switcher & CTA Launch Web App button */}
        <div className="hidden sm:flex items-center gap-3">
          <LanguageSwitcher />

          <a
            href={appUrl}
            className="flex items-center gap-2 px-4 py-2 min-h-[40px] rounded-xl text-xs font-semibold text-primary-foreground bg-primary hover:bg-primary/90 shadow-lg shadow-primary/25 transition-all duration-200 hover:scale-[1.02] active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <span>{t.nav.launchApp}</span>
            <ArrowUpRight className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
          </a>
        </div>

        {/* Mobile menu toggle and compact language switcher */}
        <div className="flex sm:hidden items-center gap-2">
          <LanguageSwitcher />
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg bg-zinc-900 border border-white/10 text-zinc-400 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            aria-label="Toggle menu"
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? (
              <X className="w-5 h-5" strokeWidth={2} aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5" strokeWidth={2} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Menu Dropdown */}
      {mobileMenuOpen && (
        <div className="lg:hidden px-4 pt-3 pb-6 bg-zinc-950/95 border-b border-white/10 backdrop-blur-2xl">
          <div className="flex flex-col gap-2">
            {navLinks.map((link) => {
              const Icon = link.icon;
              return (
                <a
                  key={link.label}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-zinc-200 hover:bg-white/5"
                >
                  <Icon className="w-4 h-4 text-primary" strokeWidth={2} aria-hidden="true" />
                  <span>{link.label}</span>
                </a>
              );
            })}
            <div className="pt-2 border-t border-white/10 mt-1 flex flex-col gap-2">
              <a
                href={appUrl}
                className="w-full flex items-center justify-center gap-2 py-3 min-h-[44px] rounded-xl text-sm font-semibold text-primary-foreground bg-primary hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span>{t.nav.launchApp}</span>
                <ArrowUpRight className="w-4 h-4" strokeWidth={2.2} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

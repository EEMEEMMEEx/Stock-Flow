import { Github, ExternalLink } from 'lucide-react';
import BrandLogo from '@/components/common/BrandLogo';
import { useLandingLanguage } from '../context/LandingLanguageContext';
import { getAppLaunchUrl } from '../utils/appUrl';

export default function LandingFooter() {
  const { t } = useLandingLanguage();
  const appUrl = getAppLaunchUrl();
  const isExternalAppUrl = appUrl.startsWith('http');

  return (
    <footer className="bg-zinc-950 border-t border-white/10 text-zinc-400 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6">
        {/* Brand & Tagline */}
        <div className="flex items-center gap-3 flex-wrap justify-center md:justify-start">
          <BrandLogo variant="showcase" size="sm" />
          <span className="text-xs text-zinc-400">{t.footer.tagline}</span>
        </div>

        {/* Live System Operational Telemetry Badge */}
        <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900 border border-white/10 text-xs text-zinc-300 font-mono">
          <span className="relative flex h-2 w-2" aria-hidden="true">
            <span className="animate-ping motion-reduce:animate-none absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          <span>{t.footer.operational}</span>
        </div>

        {/* Links */}
        <div className="flex items-center gap-6 text-xs">
          <a
            href={appUrl}
            target={isExternalAppUrl ? '_blank' : undefined}
            rel={isExternalAppUrl ? 'noopener noreferrer' : undefined}
            className="flex items-center gap-1 text-zinc-300 hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            <span>{t.footer.liveApp}</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
          <a
            href="https://github.com/eemeemmeex/Stock-Flow"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-zinc-300 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          >
            <Github className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.footer.github}</span>
          </a>
        </div>
      </div>

      <div className="max-w-7xl mx-auto mt-8 pt-6 border-t border-white/5 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-zinc-400 font-mono">
        <p>&copy; {new Date().getFullYear()} StockFlow. {t.footer.copyright}</p>
        <p>{t.footer.notice}</p>
      </div>
    </footer>
  );
}

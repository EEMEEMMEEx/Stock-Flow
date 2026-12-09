import { useState, useEffect } from 'react';
import { Download, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useTranslation } from '@/i18n';

// PWA installation is only allowed on the primary web app production domain and local development
const ALLOWED_APP_DOMAINS = [
  'stockflowth.online',
  'www.stockflowth.online',
  'stock-flow-pi-coral.vercel.app',
  'localhost',
  '127.0.0.1'
];

const InstallPrompt = () => {
  const { t } = useTranslation();
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  const isGithubPages = typeof window !== 'undefined' && (
    window.location.hostname === 'github.io' ||
    window.location.hostname.endsWith('.github.io')
  );
  const isAllowedDomain = typeof window !== 'undefined' && !isGithubPages && (
    ALLOWED_APP_DOMAINS.some(domain =>
      window.location.hostname === domain ||
      window.location.hostname.endsWith(`.${domain}`)
    )
  );

  const isLandingPage = typeof window !== 'undefined' && (
    window.location.pathname.endsWith('/landing') ||
    isGithubPages
  );

  useEffect(() => {
    if (!isAllowedDomain || isLandingPage) {
      return undefined;
    }

    const isIosDevice = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    setIsIOS(isIosDevice);

    if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone) {
      return undefined;
    }

    let iosTimerId = null;
    if (isIosDevice) {
      const hasDismissed = localStorage.getItem('pwa_prompt_dismissed');
      if (!hasDismissed) {
        iosTimerId = window.setTimeout(() => setShowPrompt(true), 3000);
      }
    }

    const handler = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      const hasDismissed = localStorage.getItem('pwa_prompt_dismissed');
      if (!hasDismissed) {
        setShowPrompt(true);
      }
    };

    window.addEventListener('beforeinstallprompt', handler);

    return () => {
      if (iosTimerId !== null) {
        window.clearTimeout(iosTimerId);
      }
      window.removeEventListener('beforeinstallprompt', handler);
    };
  }, [isAllowedDomain, isLandingPage]);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    try {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setShowPrompt(false);
        setDeferredPrompt(null);
      }
    } catch (e) {
      console.warn('[InstallPrompt] Prompt error:', e);
    }
  };

  const handleDismiss = () => {
    try {
      localStorage.setItem('pwa_prompt_dismissed', 'true');
    } catch (e) {
      console.warn('[PWA] Dismiss storage write failed:', e);
    }
    setShowPrompt(false);
  };

  if (!isAllowedDomain || isLandingPage || !showPrompt) return null;

  return (
    <div className="fixed bottom-20 left-4 right-4 z-50 md:left-auto md:right-6 md:w-96 animate-in slide-in-from-bottom-10 fade-in duration-300">
      <Card className="p-4 shadow-xl border-primary/20 bg-background/95 backdrop-blur-sm">
        <div className="flex items-start gap-3">
          <div className="bg-primary/10 p-2 rounded-xl text-primary shrink-0">
            <Download className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold text-sm leading-snug">{t('pwa.installTitle')}</h3>
            <p className="text-xs text-muted-foreground mt-1 mb-3 leading-relaxed">
              {t('pwa.installDesc')}
            </p>

            {isIOS ? (
              <div className="text-xs bg-muted p-2.5 rounded-md leading-relaxed">
                <strong>{t('pwa.iosTitle')}</strong> {t('pwa.iosInstructions')}{' '}
                <span className="font-semibold text-primary">&quot;{t('pwa.iosAddToHome')}&quot;</span>
              </div>
            ) : (
              <Button type="button" size="sm" className="w-full" onClick={handleInstall}>
                {t('pwa.installNow')}
              </Button>
            )}
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={t('common.close', 'Close')}
            title={t('common.close', 'Close')}
            className="inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </Card>
    </div>
  );
};

export default InstallPrompt;

import { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import LandingNavbar from './components/LandingNavbar';
import HeroSection from './components/HeroSection';
import StatsSection from './components/StatsSection';
import BentoFeatures from './components/BentoFeatures';
import LiveSimulatorSection from './components/LiveSimulatorSection';
import WorkflowSection from './components/WorkflowSection';
import TechStackSection from './components/TechStackSection';
import CtaSection from './components/CtaSection';
import LandingFooter from './components/LandingFooter';
import { LandingLanguageProvider } from './context/LandingLanguageProvider';

export default function LandingPage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'StockFlow | Precision Inventory & Material Flow OS';
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <LandingLanguageProvider>
        <div className="min-h-screen bg-[#090d16] text-white font-sans selection:bg-primary selection:text-primary-foreground">
          <LandingNavbar />
          <main>
            <HeroSection />
            <StatsSection />
            <BentoFeatures />
            <LiveSimulatorSection />
            <WorkflowSection />
            <TechStackSection />
            <CtaSection />
          </main>
          <LandingFooter />
        </div>
      </LandingLanguageProvider>
    </MotionConfig>
  );
}

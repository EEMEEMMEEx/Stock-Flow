import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  CheckCircle2,
  ScanBarcode,
  FileText,
  ShieldCheck,
  Zap,
  Boxes,
  SlidersHorizontal,
  CalendarClock,
  PackageCheck,
  TrendingUp,
  FileEdit,
  Database,
  HardDrive,
  Layers
} from 'lucide-react';
import { useLandingLanguage } from '../context/LandingLanguageContext';
import { getAppLaunchUrl } from '../utils/appUrl';
import TiltedCard from '../../components/reactbits/TiltedCard';
import Squares from '../../components/reactbits/Squares';
import DecryptedText from '../../components/reactbits/DecryptedText';
import Magnet from '../../components/reactbits/Magnet';

export default function HeroSection() {
  const { t } = useLandingLanguage();
  const appUrl = getAppLaunchUrl();
  const [activeTab, setActiveTab] = useState('pos'); // 'pos' | 'stock' | 'duedate' | 'sitekits'

  // Interactive local states for mockup simulations
  const mockStockQty = 14;
  const [mockNewStockQty, setMockNewStockQty] = useState('20');
  const [mockStockReason, setMockStockReason] = useState('ตรวจนับสต็อกประจำงวด');
  const [mockDueDate, setMockDueDate] = useState('2026-09-15');

  return (
    <section className="relative min-h-[94dvh] flex flex-col justify-center items-center pt-28 pb-16 px-4 sm:px-6 lg:px-8 overflow-hidden bg-zinc-950 text-white">
      {/* Background Interactive Squares & Subtle Grid Pattern */}
      <div className="absolute inset-0 z-0 pointer-events-none" aria-hidden="true">
        <Squares
          direction="diagonal"
          speed={0.35}
          squareSize={44}
          borderColor="rgba(16, 185, 129, 0.07)"
          hoverFillColor="rgba(16, 185, 129, 0.12)"
          className="absolute inset-0 z-0 opacity-60 pointer-events-none"
        />
        <div
          className="absolute inset-0 z-0 opacity-15 pointer-events-none bg-[radial-gradient(#3f3f46_1px,transparent_1px)] [background-size:24px_24px]"
        />
      </div>

      <div className="relative z-10 max-w-5xl mx-auto text-center flex flex-col items-center">
        {/* Top Status & Announcement Pill */}
        <motion.div
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-zinc-900 border border-zinc-800 mb-6 shadow-xs"
        >
          <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
          <span className="text-xs font-mono uppercase tracking-widest font-semibold text-zinc-300">
            {t.hero.pill}
          </span>
        </motion.div>

        {/* Main Display Headline */}
        <motion.h1
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.1 }}
          className="text-4xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight text-white max-w-4xl leading-[1.08]"
        >
          <span>{t.hero.headlinePrefix}</span>
          <DecryptedText
            key={t.hero.headlineDynamic}
            text={t.hero.headlineDynamic}
            speed={35}
            maxIterations={10}
            parentClassName="ml-2"
            className="text-emerald-400"
          />
        </motion.h1>

        {/* Value Proposition Subtitle */}
        <motion.p
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.2 }}
          className="mt-6 text-base sm:text-lg text-zinc-400 max-w-2xl font-normal leading-relaxed"
        >
          {t.hero.subtitle}
        </motion.p>

        {/* Dual High-Conversion Call To Actions */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.3 }}
          className="mt-8 flex flex-wrap items-center justify-center gap-4"
        >
          <Magnet padding={40} magnetStrength={3}>
            <a
              href={appUrl}
              className="flex items-center gap-2.5 px-6 py-3.5 min-h-[44px] rounded-xl font-semibold text-sm text-primary-foreground bg-primary hover:bg-primary/90 transition-colors shadow-lg shadow-primary/25 border border-primary/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
            >
              <span>{t.hero.launchCta}</span>
              <ArrowUpRight className="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
            </a>
          </Magnet>

          <a
            href="#simulator"
            className="flex items-center gap-2 px-5 py-3.5 min-h-[44px] rounded-xl font-medium text-sm text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-700 transition-colors shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
          >
            <span>{t.hero.exploreCta}</span>
            <ChevronDown className="w-4 h-4 text-primary" strokeWidth={2} aria-hidden="true" />
          </a>
        </motion.div>

        {/* Trust Badges Minimal Row */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.8, delay: 0.45 }}
          className="mt-8 flex flex-wrap items-center justify-center gap-6 text-xs text-zinc-400 font-mono"
        >
          <div className="flex items-center gap-1.5 bg-zinc-900/40 px-3 py-1 rounded-full border border-white/5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" strokeWidth={2} />
            <span>{t.hero.badgeZeroRace}</span>
          </div>
          <div className="flex items-center gap-1.5 bg-zinc-900/40 px-3 py-1 rounded-full border border-white/5">
            <Zap className="w-3.5 h-3.5 text-cyan-400" strokeWidth={2} />
            <span>{t.hero.badgeAtomic}</span>
          </div>
          <div className="flex items-center gap-1.5 bg-zinc-900/40 px-3 py-1 rounded-full border border-white/5">
            <FileText className="w-3.5 h-3.5 text-emerald-400" strokeWidth={2} />
            <span>{t.hero.badgePdf}</span>
          </div>
        </motion.div>
      </div>

      {/* Interactive UI Mockup Showcase with 4 Tabs & TiltedCard */}
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.9, delay: 0.4 }}
        style={{ perspective: 1200, transformStyle: 'preserve-3d' }}
        className="relative z-10 mt-12 w-full max-w-5xl mx-auto px-2"
      >
        {/* Floating 3D Spatial HUD Badges (Desktop) */}
        <div
          aria-hidden="true"
          style={{ transform: 'translateZ(36px)' }}
          className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-900/90 border border-emerald-500/30 shadow-lg shadow-emerald-950/50 backdrop-blur-md text-[11px] font-mono font-semibold text-emerald-300 absolute -top-4 left-8 z-20 pointer-events-none"
        >
          <Database className="w-3.5 h-3.5 text-emerald-400" strokeWidth={2} />
          <span>ROW LOCK: 28ms</span>
        </div>
        <div
          aria-hidden="true"
          style={{ transform: 'translateZ(36px)' }}
          className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-900/90 border border-cyan-500/30 shadow-lg shadow-cyan-950/50 backdrop-blur-md text-[11px] font-mono font-semibold text-cyan-300 absolute -top-4 right-8 z-20 pointer-events-none"
        >
          <HardDrive className="w-3.5 h-3.5 text-cyan-400" strokeWidth={2} />
          <span>R2 CDN: ZERO EGRESS</span>
        </div>
        <div
          aria-hidden="true"
          style={{ transform: 'translateZ(36px)' }}
          className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-900/90 border border-blue-500/30 shadow-lg shadow-blue-950/50 backdrop-blur-md text-[11px] font-mono font-semibold text-blue-300 absolute -bottom-4 right-12 z-20 pointer-events-none"
        >
          <Layers className="w-3.5 h-3.5 text-blue-400" strokeWidth={2} />
          <span>BOM ENGINE: 4 SITES</span>
        </div>

        <TiltedCard className="w-full" maxTilt={5} glare={true}>
          <div className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl p-4 sm:p-6 shadow-xl">
            {/* Window header with Tab Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-white/10">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-red-500/80" />
                <div className="w-3 h-3 rounded-full bg-amber-500/80" />
                <div className="w-3 h-3 rounded-full bg-emerald-500/80" />
                <span className="ml-2 text-xs font-mono text-zinc-400">
                  stockflow-terminal://{activeTab}
                </span>
              </div>

              {/* Mockup Interactive Navigation Tabs */}
              <div className="flex items-center gap-1 bg-zinc-900/80 p-1 rounded-xl border border-white/10 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setActiveTab('pos')}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    activeTab === 'pos'
                      ? 'bg-emerald-500 text-zinc-950 font-semibold shadow-xs'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <span>{t.hero.tabPos || 'POS Dispatch'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('stock')}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    activeTab === 'stock'
                      ? 'bg-emerald-500 text-zinc-950 font-semibold shadow-xs'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <span>{t.hero.tabStockAdjust || 'Stock Adjust'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('duedate')}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    activeTab === 'duedate'
                      ? 'bg-emerald-500 text-zinc-950 font-semibold shadow-xs'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <span>{t.hero.tabDueDate || 'Extend Due Date'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('sitekits')}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    activeTab === 'sitekits'
                      ? 'bg-emerald-500 text-zinc-950 font-semibold shadow-xs'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <span>{t.hero.tabSiteKits || 'Site Kits BOM'}</span>
                </button>
              </div>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, rotateX: -10, y: 12 }}
                animate={{ opacity: 1, rotateX: 0, y: 0 }}
                exit={{ opacity: 0, rotateX: 10, y: -12 }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
                style={{ transformPerspective: 1200 }}
              >
                {/* Tab 1: POS-Style Rapid Dispatch */}
                {activeTab === 'pos' && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    {/* Left Column: Quick Search & Material Catalog */}
                    <div className="md:col-span-7 flex flex-col gap-3">
                      <div className="flex items-center gap-2 bg-zinc-900/80 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-zinc-400">
                        <ScanBarcode className="w-4 h-4 text-emerald-400" strokeWidth={2} />
                        <span className="text-zinc-400 font-mono">{t.hero.mockupSearchPlaceholder}</span>
                      </div>

                      <div className="relative overflow-hidden rounded-xl">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="p-3 rounded-xl bg-zinc-900/50 border border-white/10 hover:border-emerald-500/30 transition-colors">
                            <div className="flex items-start justify-between">
                              <span className="text-xs font-medium text-white">Cisco Catalyst 9200L</span>
                              <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                                {t.hero.mockupInStock}: 14
                              </span>
                            </div>
                            <span className="text-xs text-zinc-400 mt-1 block font-mono">SKU: NET-CS-9200</span>
                            <div className="mt-2.5 flex items-center justify-between text-xs">
                              <span className="text-zinc-400">Project: DOPA Q1</span>
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-medium">
                                {t.hero.mockupAddPos}
                              </span>
                            </div>
                          </div>

                          <div className="p-3 rounded-xl bg-zinc-900/50 border border-white/10 hover:border-emerald-500/30 transition-colors">
                            <div className="flex items-start justify-between">
                              <span className="text-xs font-medium text-white">Hikvision IP PTZ 4K</span>
                              <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                                {t.hero.mockupInStock}: 28
                              </span>
                            </div>
                            <span className="text-xs text-zinc-400 mt-1 block font-mono">SKU: CAM-HK-4K</span>
                            <div className="mt-2.5 flex items-center justify-between text-xs">
                              <span className="text-zinc-400">Project: USO Phase 3</span>
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-medium">
                                {t.hero.mockupAddPos}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Animated Emerald Barcode Laser Sweep */}
                        <motion.div
                          aria-hidden="true"
                          animate={{ y: ['0%', '100%', '0%'] }}
                          transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
                          className="pointer-events-none absolute inset-x-0 top-0 h-[calc(100%-2px)]"
                        >
                          <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_2px_rgba(16,185,129,0.7)]" />
                        </motion.div>
                      </div>

                      <div className="p-3 rounded-xl bg-zinc-900/30 border border-white/5 flex items-center justify-between text-xs text-zinc-400 font-mono">
                        <div className="flex items-center gap-2">
                          <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{t.hero.mockupLedgerSynced}</span>
                        </div>
                        <span className="text-emerald-400 font-bold">{t.hero.mockupLatency}: 28ms</span>
                      </div>
                    </div>

                    {/* Right Column: Checkout Cart */}
                    <div className="md:col-span-5 bg-zinc-900/60 border border-white/10 rounded-xl p-4 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
                          <span className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-1.5">
                            <Boxes className="w-3.5 h-3.5 text-emerald-400" />
                            {t.hero.mockupCartTitle} (2 Items)
                          </span>
                          <span className="text-xs font-mono text-zinc-400">TX #9842</span>
                        </div>

                        <div className="space-y-2 text-xs">
                          <div className="flex justify-between items-center py-1 border-b border-white/5">
                            <span className="text-zinc-300">Cisco Catalyst 9200L</span>
                            <span className="font-mono text-emerald-400 font-semibold">x 2 {t.hero.mockupUnits}</span>
                          </div>
                          <div className="flex justify-between items-center py-1 border-b border-white/5">
                            <span className="text-zinc-300">Hikvision IP PTZ Camera</span>
                            <span className="font-mono text-emerald-400 font-semibold">x 4 {t.hero.mockupUnits}</span>
                          </div>
                        </div>

                        <div className="mt-3 p-2 rounded-lg bg-zinc-950/60 border border-white/5 text-xs text-zinc-400 space-y-1">
                          <div className="flex justify-between">
                            <span>{t.hero.mockupProject}:</span>
                            <span className="text-zinc-200 font-medium">USO Phase 3 / DOPA</span>
                          </div>
                          <div className="flex justify-between">
                            <span>{t.hero.mockupRequester}:</span>
                            <span className="text-zinc-200 font-medium">Engineer S. Watchara</span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-white/10 flex flex-col gap-2">
                        <div className="flex items-center justify-between text-xs font-semibold text-white">
                          <span>{t.hero.mockupValidation}:</span>
                          <span className="text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {t.hero.mockupLocksAcquired}
                          </span>
                        </div>

                        <a
                          href={appUrl}
                          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-bold text-xs shadow-lg shadow-primary/20 hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t.hero.mockupConfirmPrint}</span>
                        </a>
                      </div>
                    </div>
                  </div>
                )}

                {/* Tab 2: Current Stock Adjustment & Audit Trail (New in v1.3.0) */}
                {activeTab === 'stock' && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <div className="md:col-span-7 bg-zinc-900/50 border border-white/10 rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
                          <span>Edit Master Item / ปรับยอดสต็อกคงเหลือปัจจุบัน</span>
                        </span>
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold">
                          SETTING: ENABLED
                        </span>
                      </div>

                      <div className="space-y-2 text-xs">
                        <div className="p-2.5 rounded-xl bg-zinc-950/60 border border-white/5">
                          <span className="text-zinc-400 text-xs block">รายการวัสดุ (Item Catalog)</span>
                          <span className="font-bold text-white">Fortinet FortiGate 60F Security Gateway</span>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="p-2.5 rounded-xl bg-zinc-950/60 border border-white/5">
                            <span className="text-zinc-400 text-xs">สต็อกเดิม (Current Stock)</span>
                            <div className="text-sm font-mono font-bold text-zinc-300">{mockStockQty} ชิ้น</div>
                          </div>
                          <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
                            <span className="text-emerald-300 text-xs font-bold">ยอดใหม่ (New Stock)</span>
                            <input
                              type="number"
                              aria-label="New Stock Quantity"
                              value={mockNewStockQty}
                              onChange={(e) => setMockNewStockQty(e.target.value)}
                              className="w-full bg-zinc-900 border border-white/10 rounded px-2 py-0.5 text-base sm:text-xs font-mono font-bold text-white focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            />
                          </div>
                        </div>

                        <div className="p-2.5 rounded-xl bg-zinc-950/60 border border-white/5 space-y-1">
                          <span className="text-xs text-zinc-400 font-bold flex items-center gap-1">
                            <FileEdit className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                            <span>เหตุผลในการปรับปรุงยอดสต็อก (Mandatory Reason) *</span>
                          </span>
                          <input
                            type="text"
                            aria-label="Mandatory Stock Adjustment Reason"
                            value={mockStockReason}
                            onChange={(e) => setMockStockReason(e.target.value)}
                            className="w-full bg-zinc-900 border border-white/10 rounded px-2 py-1 text-base sm:text-xs text-zinc-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="md:col-span-5 bg-zinc-900/60 border border-white/10 rounded-xl p-4 flex flex-col justify-between">
                      <div>
                        <span className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 pb-2 mb-2 border-b border-white/10">
                          <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Audit Trail Preview</span>
                        </span>
                        <div className="space-y-2 text-xs font-mono">
                          <div className="flex justify-between py-1 border-b border-white/5">
                            <span className="text-zinc-400">Previous Qty:</span>
                            <span className="text-zinc-200">{mockStockQty}</span>
                          </div>
                          <div className="flex justify-between py-1 border-b border-white/5">
                            <span className="text-zinc-400">New Target Qty:</span>
                            <span className="text-emerald-400 font-bold">{mockNewStockQty}</span>
                          </div>
                          <div className="flex justify-between py-1 border-b border-white/5">
                            <span className="text-zinc-400">Difference (Delta):</span>
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                              +{Number(mockNewStockQty || 0) - mockStockQty} Units
                            </span>
                          </div>
                          <div className="text-xs text-zinc-400 pt-1 font-sans">
                            RPC: <code className="text-emerald-300 font-mono">adjust_item_current_stock()</code>
                          </div>
                        </div>
                      </div>

                      <a
                        href={appUrl}
                        className="w-full mt-3 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-bold text-xs shadow-lg shadow-primary/20 hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span>บันทึก &amp; อัปเดต Ledger</span>
                      </a>
                    </div>
                  </div>
                )}

                {/* Tab 3: Return Due Date Extension (New in v1.2.0) */}
                {activeTab === 'duedate' && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <div className="md:col-span-7 bg-zinc-900/50 border border-white/10 rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <CalendarClock className="w-4 h-4 text-amber-400" />
                          <span>Active Loan / ขยายกำหนดวันส่งคืนเครื่องมือ</span>
                        </span>
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                          RECALCULATED: NORMAL
                        </span>
                      </div>

                      <div className="p-3 rounded-xl bg-zinc-950/60 border border-white/5 space-y-2 text-xs">
                        <div className="flex justify-between">
                          <span className="text-zinc-400">อุปกรณ์ที่ยืม:</span>
                          <span className="text-white font-semibold">Fluke DSX-8000 CableAnalyzer</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-zinc-400">ผู้ยืม:</span>
                          <span className="text-zinc-300">นายสมศักดิ์ วิศวกรโครงการ</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-zinc-400">กำหนดคืนเดิม:</span>
                          <span className="text-rose-400 font-mono font-bold">2026-08-28 (Overdue)</span>
                        </div>
                      </div>

                      <div className="space-y-1 text-xs">
                        <label htmlFor="hero-mock-due-date" className="text-xs font-semibold text-zinc-300">เลือกกำหนดส่งคืนใหม่ (New Due Date):</label>
                        <div className="flex gap-2">
                          <input
                            id="hero-mock-due-date"
                            type="date"
                            value={mockDueDate}
                            onChange={(e) => setMockDueDate(e.target.value)}
                            className="bg-zinc-900 border border-white/10 rounded-lg px-3 py-1.5 text-base sm:text-xs text-white font-mono flex-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setMockDueDate('2026-09-30')}
                            className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-mono text-zinc-200 border border-white/10 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            +30 วัน
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="md:col-span-5 bg-zinc-900/60 border border-white/10 rounded-xl p-4 flex flex-col justify-between">
                      <div>
                        <span className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 pb-2 mb-2 border-b border-white/10">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                          <span>Extension Log Tracked</span>
                        </span>
                        <div className="space-y-2 text-xs font-mono">
                          <div className="p-2 rounded-lg bg-emerald-950/20 border border-emerald-500/20 text-emerald-300 text-xs flex items-start gap-1.5">
                            <Check className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-400" aria-hidden="true" />
                            <span>สถานะจะเปลี่ยนจาก <span className="text-rose-400">Overdue</span> กลับเป็น <span className="text-emerald-400">Active</span> โดยอัตโนมัติ</span>
                          </div>
                          <div className="text-xs text-zinc-400 pt-1 font-sans">
                            บันทึกลงตาราง <code className="text-emerald-300 font-mono">checkout_extension_logs</code> และ Audit Trail
                          </div>
                        </div>
                      </div>

                      <a
                        href={appUrl}
                        className="w-full mt-3 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-bold text-xs shadow-lg shadow-primary/20 hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span>ยืนยันขยายกำหนดวันส่งคืน</span>
                      </a>
                    </div>
                  </div>
                )}

                {/* Tab 4: Site Installation Kits (BOM) */}
                {activeTab === 'sitekits' && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <div className="md:col-span-7 bg-zinc-900/50 border border-white/10 rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          <PackageCheck className="w-4 h-4 text-blue-400" aria-hidden="true" />
                          <span>Site Kits BOM / ชุดติดตั้งไซต์งานสำเร็จรูป</span>
                        </span>
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold">
                          READY FOR 4 SITES
                        </span>
                      </div>

                      <div className="space-y-1.5 text-xs">
                        <div className="flex justify-between items-center p-2 rounded-lg bg-zinc-950/60 border border-white/5 font-mono">
                          <span>1. Cisco Switch (1 per site)</span>
                          <span className="text-emerald-400 font-bold inline-flex items-center gap-1">
                            <span>In Stock: 14 pcs</span>
                            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          </span>
                        </div>
                        <div className="flex justify-between items-center p-2 rounded-lg bg-zinc-950/60 border border-white/5 font-mono">
                          <span>2. IP PTZ Camera (4 per site)</span>
                          <span className="text-emerald-400 font-bold inline-flex items-center gap-1">
                            <span>In Stock: 28 pcs</span>
                            <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          </span>
                        </div>
                        <div className="flex justify-between items-center p-2 rounded-lg bg-zinc-950/60 border border-white/5 font-mono">
                          <span>3. Cat6 Patch Cord (10 per site)</span>
                          <span className="text-amber-400 font-bold">In Stock: 42 pcs (Bottleneck)</span>
                        </div>
                      </div>
                    </div>

                    <div className="md:col-span-5 bg-zinc-900/60 border border-white/10 rounded-xl p-4 flex flex-col justify-between">
                      <div>
                        <span className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5 pb-2 mb-2 border-b border-white/10">
                          <Boxes className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
                          <span>BOM Dispatch Engine</span>
                        </span>
                        <p className="text-xs text-zinc-400 leading-relaxed">
                          คำนวณความพร้อมของชุดติดตั้งตามสูตร BOM อัตโนมัติ พร้อมตรวจจับพัสดุที่เป็นคอขวด (Bottleneck) ก่อนเบิกจริง
                        </p>
                      </div>

                      <a
                        href={appUrl}
                        className="w-full mt-3 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-primary text-primary-foreground font-bold text-xs shadow-lg shadow-primary/20 hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span>สร้างชุดเบิกไซต์งาน</span>
                      </a>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </TiltedCard>
      </motion.div>
    </section>
  );
}

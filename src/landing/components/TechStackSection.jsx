import { motion } from 'framer-motion';
import { 
  Code2, 
  Database, 
  Cpu, 
  FileText, 
  Server, 
  Cloud,
  ShieldCheck,
  Lock
} from 'lucide-react';
import { useLandingLanguage } from '../context/LandingLanguageContext';

export default function TechStackSection() {
  const { t } = useLandingLanguage();

  const stackItems = [
    {
      title: 'React 18 & Vite',
      description: 'Ultra-fast Single Page Application with optimized bundle splitting and instant hydration',
      icon: Code2,
      category: 'Frontend Core',
    },
    {
      title: 'Tailwind CSS v4 & Motion',
      description: 'High-performance modern utility styling with Framer Motion spring physics',
      icon: Cpu,
      category: 'Design System',
    },
    {
      title: 'Supabase & PostgreSQL',
      description: 'ACID-compliant relational database with Row Level Security (RLS) and stored RPCs',
      icon: Database,
      category: 'Database & Auth',
    },
    {
      title: 'S3-Compatible Object Storage',
      description: 'Zero-egress asset storage with global CDN caching & presigned browser S3 direct upload',
      icon: Cloud,
      category: 'Cloud Storage',
    },
    {
      title: 'Vercel Serverless Functions',
      description: 'Dedicated serverless endpoints for secure backend APIs and presigned URLs',
      icon: Server,
      category: 'Backend Microservice',
    },
    {
      title: '@react-pdf/renderer',
      description: 'Client-side high-fidelity PDF issue voucher and material receipt generator',
      icon: FileText,
      category: 'Document Automation',
    },
  ];

  return (
    <section id="architecture" className="scroll-mt-24 py-24 bg-zinc-950 text-white relative">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-mono font-medium mb-3">
            <Server className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t.tech.badge}</span>
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            {t.tech.title}
          </h2>
          <p className="mt-4 text-zinc-400 text-base leading-relaxed">
            {t.tech.subtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {stackItems.map((item, index) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.title}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.45, delay: index * 0.08 }}
                className="p-6 rounded-2xl bg-zinc-900/40 border border-white/10 hover:border-primary/40 transition-all duration-300"
              >
                <div className="flex items-center justify-between mb-4">
                  <div className="w-10 h-10 rounded-xl bg-zinc-800/80 border border-white/10 flex items-center justify-center text-emerald-400">
                    <Icon className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider bg-zinc-800/40 px-2 py-0.5 rounded">
                    {item.category}
                  </span>
                </div>
                <h3 className="text-base font-bold text-white mb-2">{item.title}</h3>
                <p className="text-zinc-400 text-xs leading-relaxed">{item.description}</p>
              </motion.div>
            );
          })}
        </div>

        {/* Dedicated Security & Access Control Anchor */}
        <div
          id="security"
          className="scroll-mt-24 mt-14 p-6 sm:p-8 rounded-2xl bg-zinc-900/50 border border-white/10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6"
        >
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[11px] font-mono font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t.nav.security}</span>
            </div>
            <h3 className="text-xl font-bold text-white">{t.cta.secureBadge}</h3>
            <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
              {t.features.rlsDesc}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-300 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 border border-white/10">
              <Lock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>RLS + SECURITY DEFINER</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950 border border-white/10">
              <Database className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>SELECT ... FOR UPDATE</span>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

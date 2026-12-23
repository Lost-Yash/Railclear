import { Clock, ShieldCheck, Train } from 'lucide-react';
import { motion } from 'framer-motion';

export interface LiveStatusMetrics {
  totalCrossings: number;
  openCrossings: number;
  closedCrossings: number;
  approachingTrains: number;
  lastUpdated: string;
}

interface LiveStatusPreviewProps {
  metrics: LiveStatusMetrics;
  onOpenDashboard: () => void;
}

export function LiveStatusPreview({ metrics, onOpenDashboard }: LiveStatusPreviewProps) {
  const cards = [
    {
      label: 'Total Crossings Monitored',
      value: metrics.totalCrossings,
      detail: 'Meerut Rail Corridor',
      dotColor: 'bg-slate-300',
      ring: 'border-white/10',
      textColor: 'text-white',
    },
    {
      label: 'Open Crossings',
      value: metrics.openCrossings,
      detail: 'Clear / Verified Open',
      dotColor: 'bg-emerald-400',
      ring: 'border-emerald-500/25',
      textColor: 'text-emerald-300',
    },
    {
      label: 'Closed Crossings',
      value: metrics.closedCrossings,
      detail: 'Gate Closed / High Risk',
      dotColor: 'bg-red-500',
      ring: 'border-red-500/25',
      textColor: 'text-red-300',
    },
    {
      label: 'Approaching Trains',
      value: metrics.approachingTrains,
      detail: 'Predicted Closure Windows',
      dotColor: 'bg-amber-400',
      ring: 'border-amber-500/25',
      textColor: 'text-amber-300',
    },
  ];

  return (
    <section className="relative z-20 -mt-20 pb-20 px-5 sm:px-8">
      <motion.div
        initial={{ opacity: 0, y: 28 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.25 }}
        transition={{ duration: 0.65 }}
        className="max-w-7xl mx-auto rounded-2xl bg-[#0a0f22]/90 backdrop-blur-2xl border border-white/10 shadow-[0_30px_90px_rgba(0,0,0,0.65)] overflow-hidden"
      >
        {/* Top Window Chrome */}
        <div className="px-5 py-3.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-3 bg-white/[0.02]">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/80" />
            </div>
            <span className="text-xs font-mono text-slate-400 ml-2">
              railclear.local / live-status-preview
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              Last updated: <span className="text-slate-200 font-medium">{metrics.lastUpdated}</span>
            </span>
            <button
              onClick={onOpenDashboard}
              className="text-slate-200 hover:text-white font-medium transition cursor-pointer"
            >
              Open Full Monitor →
            </button>
          </div>
        </div>

        {/* Status Grid */}
        <div className="p-5 sm:p-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {cards.map((card, i) => (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.45, delay: i * 0.08 }}
              className={`rounded-xl bg-[#070b18]/90 border ${card.ring} p-5 hover:bg-[#0d1329] transition-colors`}
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium text-slate-400">{card.label}</span>
                <span className={`inline-flex rounded-full h-2.5 w-2.5 ${card.dotColor}`} />
              </div>
              <div className={`text-4xl font-bold tracking-tight ${card.textColor}`}>{card.value}</div>
              <div className="text-xs text-slate-500 mt-1.5">{card.detail}</div>
            </motion.div>
          ))}
        </div>

        {/* Legend & Advisory Strip */}
        <div className="px-5 sm:px-7 py-3 bg-white/[0.02] border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-5 text-slate-300">
            <span className="inline-flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              Green = Open
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              Red = Closed
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Yellow = Train Approaching
            </span>
          </div>
          <div className="inline-flex items-center gap-2 text-slate-400">
            <ShieldCheck className="w-3.5 h-3.5 text-slate-300" />
            <span>Predicted vs. Verified statuses separated for safety</span>
            <Train className="w-3.5 h-3.5 text-emerald-400 ml-1" />
          </div>
        </div>
      </motion.div>
    </section>
  );
}

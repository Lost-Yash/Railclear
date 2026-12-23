import { Activity, Bell, GitBranch, Layers, Navigation, Radar } from 'lucide-react';
import { motion } from 'framer-motion';

const FEATURES = [
  {
    icon: Radar,
    title: 'Real-Time Train Monitoring',
    description:
      'Ingest authorized timetable and live-running feeds with automatic staleness detection so missing data is never assumed open.',
    accent: 'text-slate-200 bg-white/[0.06] border-white/15',
  },
  {
    icon: Activity,
    title: 'Railway Crossing Status Prediction',
    description:
      'Forecast arrival and gate-closure windows per crossing while keeping Predicted and Verified statuses clearly separated.',
    accent: 'text-amber-300 bg-amber-500/10 border-amber-500/25',
  },
  {
    icon: GitBranch,
    title: 'Emergency Route Optimization',
    description:
      'Compare ambulance ETA against predicted closures and automatically recommend faster overpass or clear detour routes.',
    accent: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/25',
  },
  {
    icon: Layers,
    title: 'Multiple Crossing Monitoring',
    description:
      'Monitor entire railway corridors at once with OpenStreetMap crossing sync, flyover separation, and admin verification.',
    accent: 'text-sky-300 bg-sky-500/10 border-sky-500/25',
  },
  {
    icon: Navigation,
    title: 'Live Ambulance Tracking',
    description:
      'Continuous browser GPS tracking with freshness indicators, multi-unit fleet view, and auto-zoom navigation mode.',
    accent: 'text-rose-300 bg-rose-500/10 border-rose-500/25',
  },
  {
    icon: Bell,
    title: 'Smart Notifications',
    description:
      'Instant WebSocket alerts for approaching trains, verified gate closures, driver emergency alarms, and recommended reroutes.',
    accent: 'text-slate-200 bg-white/[0.06] border-white/15',
  },
];

export function FeaturesSection() {
  return (
    <section id="features" className="py-24 px-5 sm:px-8 relative">
      <div className="max-w-7xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6 }}
          className="text-center max-w-2xl mx-auto mb-14"
        >
          <span className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
            Platform Capabilities
          </span>
          <h2 className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight text-white">
            Built for Mission-Critical Mobility
          </h2>
          <p className="mt-4 text-slate-400 text-sm sm:text-base">
            Every layer of RailClear is engineered to eliminate avoidable crossing delays without compromising railway
            safety.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map((feat, idx) => {
            const Icon = feat.icon;
            return (
              <motion.div
                key={feat.title}
                initial={{ opacity: 0, y: 22 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.5, delay: idx * 0.06 }}
                whileHover={{ y: -4 }}
                className="group relative rounded-2xl bg-[#090e20]/85 border border-white/10 hover:border-white/25 p-6 transition-all duration-300"
              >
                <div className={`w-11 h-11 rounded-xl border flex items-center justify-center mb-5 ${feat.accent}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-semibold text-white group-hover:text-slate-100 transition-colors">
                  {feat.title}
                </h3>
                <p className="mt-2.5 text-sm text-slate-400 leading-relaxed">{feat.description}</p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

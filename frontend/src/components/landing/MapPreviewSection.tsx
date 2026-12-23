import { useState } from 'react';
import { ArrowUpRight, MapPin, Navigation, Route, Train } from 'lucide-react';
import { motion } from 'framer-motion';

interface MapPreviewSectionProps {
  onOpenFullMap: () => void;
}

interface DemoCrossing {
  id: string;
  name: string;
  x: string;
  y: string;
  status: 'open' | 'closed' | 'approaching';
  label: string;
  eta: string;
  train: string;
}

const DEMO_CROSSINGS: DemoCrossing[] = [
  {
    id: 'LC-MRT-04',
    name: 'Kankar Khera / Rohta Rd (LC-33)',
    x: '56%',
    y: '24%',
    status: 'open',
    label: 'Verified Open',
    eta: 'Clear corridor',
    train: 'No active train window',
  },
  {
    id: 'LC-MRT-03',
    name: 'Baghpat Rd / Lisari (LC-30)',
    x: '44%',
    y: '50%',
    status: 'closed',
    label: 'Expected Closure',
    eta: '~6 min delay',
    train: '12017 Dehradun Shatabdi',
  },
  {
    id: 'LC-MRT-02',
    name: 'Partapur Industrial (LC-27)',
    x: '32%',
    y: '72%',
    status: 'approaching',
    label: 'Train Approaching',
    eta: 'Closing in ~4m',
    train: '04403 Delhi–SRE MEMU',
  },
  {
    id: 'LC-MRT-06',
    name: 'Nauchandi / Hapur Rd (LC-04B)',
    x: '68%',
    y: '62%',
    status: 'open',
    label: 'Clear (Predicted)',
    eta: 'No gate delay',
    train: '14511 Nauchandi Exp (18m)',
  },
];

const STATUS_STYLE = {
  open: {
    dot: 'bg-emerald-400',
    ping: 'bg-emerald-400',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    ring: '',
  },
  closed: {
    dot: 'bg-red-500',
    ping: 'bg-red-500',
    badge: 'bg-red-500/15 text-red-300 border-red-500/35',
    ring: '',
  },
  approaching: {
    dot: 'bg-amber-400',
    ping: 'bg-amber-400',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    ring: '',
  },
};

export function MapPreviewSection({ onOpenFullMap }: MapPreviewSectionProps) {
  const [selectedId, setSelectedId] = useState<string>('LC-MRT-03');
  const selected = DEMO_CROSSINGS.find((c) => c.id === selectedId) || DEMO_CROSSINGS[1];

  return (
    <section id="meerut-map" className="py-20 px-5 sm:px-8 relative overflow-hidden">
      <div className="max-w-7xl mx-auto relative">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.6 }}
          className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10"
        >
          <div>
            <span className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
              Meerut Corridor Visualization
            </span>
            <h2 className="mt-2.5 text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Live Railway Crossings &amp; Smart Rerouting
            </h2>
            <p className="mt-3 text-slate-400 max-w-xl text-sm sm:text-base">
              Real-time overview of Meerut, Uttar Pradesh — tracking approaching trains, blocked level crossings,
              active ambulances, and green overpass detours.
            </p>
          </div>
          <button
            onClick={onOpenFullMap}
            className="self-start md:self-auto inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-sm font-medium text-white transition cursor-pointer"
          >
            Launch Interactive Map
            <ArrowUpRight className="w-4 h-4 text-emerald-300" />
          </button>
        </motion.div>

        {/* Map Canvas + Side Info Cards */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.65 }}
          className="grid grid-cols-1 lg:grid-cols-12 gap-5"
        >
          {/* Styled Interactive-Looking Map */}
          <div className="lg:col-span-8 relative rounded-2xl bg-[#070c1e] border border-white/10 min-h-[420px] sm:min-h-[480px] overflow-hidden shadow-[0_25px_70px_rgba(0,0,0,0.55)]">
            {/* Subtle dark grid map background */}
            <div
              className="absolute inset-0 opacity-25"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(148,163,184,0.18) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.18) 1px, transparent 1px)',
                backgroundSize: '42px 42px',
              }}
            />

            {/* SVG Tracks, Delayed Route & Green Alternative Route */}
            <svg className="absolute inset-0 w-full h-full" viewBox="0 0 800 480" preserveAspectRatio="none">
              {/* Railway Main Line */}
              <path
                d="M 190 460 Q 280 320 355 240 T 485 30"
                fill="none"
                stroke="#64748b"
                strokeWidth="3"
                strokeDasharray="8 6"
                opacity="0.7"
              />
              {/* Hapur Branch Line */}
              <path
                d="M 380 210 Q 480 250 560 320 T 660 460"
                fill="none"
                stroke="#64748b"
                strokeWidth="2.5"
                strokeDasharray="6 6"
                opacity="0.55"
              />
              {/* Delayed Primary Route (dashed red) */}
              <path
                d="M 160 280 Q 290 260 355 240 T 660 210"
                fill="none"
                stroke="#ef4444"
                strokeWidth="3"
                strokeDasharray="8 8"
                opacity="0.7"
              />
              {/* Suggested Alternative Route via Flyover (solid emerald) */}
              <path
                d="M 160 280 Q 290 120 445 140 T 660 210"
                fill="none"
                stroke="#10b981"
                strokeWidth="4.5"
                strokeLinecap="round"
              />
              <path
                d="M 160 280 Q 290 120 445 140 T 660 210"
                fill="none"
                stroke="#a7f3d0"
                strokeWidth="1.5"
                strokeDasharray="10 14"
                className="animate-dash-flow"
              />
            </svg>

            {/* Animated Train Movement Indicator */}
            <motion.div
              animate={{
                left: ['25%', '44%', '56%'],
                top: ['82%', '50%', '24%'],
              }}
              transition={{ duration: 10, repeat: Infinity, ease: 'linear' }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800 border border-slate-500/60 text-[10px] font-semibold text-white"
            >
              <Train className="w-3 h-3" />
              12017 Shatabdi
            </motion.div>

            {/* Active Ambulance Marker */}
            <motion.div
              animate={{ scale: [1, 1.04, 1] }}
              transition={{ duration: 2.2, repeat: Infinity }}
              className="absolute left-[19%] top-[58%] -translate-x-1/2 -translate-y-1/2 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-600 border-2 border-white text-[11px] font-bold text-white"
            >
              <Navigation className="w-3 h-3" />
              AMB 108
            </motion.div>

            {/* Hospital Destination Marker */}
            <div className="absolute left-[82%] top-[44%] -translate-x-1/2 -translate-y-1/2 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-600/90 border border-sky-200/70 text-[10px] font-bold text-white">
              <MapPin className="w-3 h-3" />
              LLRM Hospital
            </div>

            {/* Suggested Route Label */}
            <div className="absolute left-[50%] top-[27%] -translate-x-1/2 px-2.5 py-1 rounded-full bg-emerald-950/90 border border-emerald-400/50 text-[10px] font-semibold text-emerald-300 shadow">
              <Route className="w-3 h-3 inline mr-1" />
              Flyover Detour • Saves ~6 min
            </div>

            {/* Clickable Crossing Markers */}
            {DEMO_CROSSINGS.map((c) => {
              const st = STATUS_STYLE[c.status];
              const isSelected = c.id === selectedId;
              return (
                <button
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  style={{ left: c.x, top: c.y }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20 group cursor-pointer focus:outline-none"
                  aria-label={c.name}
                >
                  <span className={`relative flex h-4 w-4 ${isSelected ? 'scale-125' : ''} transition-transform`}>
                    <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${st.ping} opacity-75`} />
                    <span className={`relative inline-flex rounded-full h-4 w-4 ${st.dot} border-2 border-[#050814] ${st.ring}`} />
                  </span>
                </button>
              );
            })}

            {/* Top Left Map Badge */}
            <div className="absolute top-4 left-4 px-3 py-1.5 rounded-lg bg-[#050814]/85 backdrop-blur-md border border-white/10 text-xs text-slate-300">
              <span className="font-semibold text-white">Meerut, Uttar Pradesh</span> • 28.9845° N, 77.7064° E
            </div>
          </div>

          {/* Crossing Status Info Cards */}
          <div className="lg:col-span-4 flex flex-col gap-3">
            {/* Highlighted Selected Crossing */}
            <div className="rounded-2xl bg-[#0a0f22] border border-white/15 p-5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-mono text-slate-400">{selected.id}</span>
                <span className={`text-[11px] px-2 py-0.5 rounded-full border font-medium ${STATUS_STYLE[selected.status].badge}`}>
                  {selected.label}
                </span>
              </div>
              <h3 className="text-base font-semibold text-white">{selected.name}</h3>
              <p className="text-xs text-slate-400 mt-1.5">{selected.train}</p>
              <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-xs">
                <span className="text-slate-400">Impact</span>
                <span className="text-slate-100 font-semibold">{selected.eta}</span>
              </div>
            </div>

            {/* Crossing List */}
            <div className="space-y-2.5 flex-1">
              {DEMO_CROSSINGS.map((c) => {
                const st = STATUS_STYLE[c.status];
                const active = c.id === selectedId;
                return (
                  <button
                    key={c.id}
                    onClick={() => setSelectedId(c.id)}
                    className={`w-full text-left rounded-xl p-3.5 border transition cursor-pointer ${
                      active
                        ? 'bg-white/[0.08] border-white/25'
                        : 'bg-[#0a0f22]/80 border-white/10 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-medium text-white truncate">
                        <span className={`w-2 h-2 rounded-full ${st.dot} shrink-0`} />
                        {c.name}
                      </span>
                      <span className="text-[11px] text-slate-400 shrink-0">{c.eta}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

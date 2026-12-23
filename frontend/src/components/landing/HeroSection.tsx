import { ArrowRight, PlayCircle } from 'lucide-react';
import { motion } from 'framer-motion';

interface HeroSectionProps {
  onExploreDashboard: () => void;
  onHowItWorks: () => void;
}

const STARS = [
  { top: '8%', left: '12%', delay: '0s', size: 2 },
  { top: '14%', left: '28%', delay: '1.1s', size: 2.5 },
  { top: '6%', left: '46%', delay: '0.6s', size: 2 },
  { top: '19%', left: '62%', delay: '1.8s', size: 2 },
  { top: '10%', left: '78%', delay: '0.3s', size: 3 },
  { top: '24%', left: '88%', delay: '1.4s', size: 2 },
  { top: '29%', left: '18%', delay: '2.2s', size: 2 },
  { top: '22%', left: '40%', delay: '0.9s', size: 1.5 },
  { top: '12%', left: '56%', delay: '2.5s', size: 2 },
  { top: '16%', left: '92%', delay: '1.7s', size: 2.5 },
];

export function HeroSection({ onExploreDashboard, onHowItWorks }: HeroSectionProps) {
  return (
    <section className="relative min-h-screen flex items-center overflow-hidden bg-[#050814]">
      {/* Illustrated Night Mountain Railway Backdrop */}
      <div className="absolute inset-0">
        <img
          src="/hero-railway.jpg"
          alt="Night-time mountain railway bridge with illuminated purple train, ambulance, and green overpass"
          className="w-full h-full object-cover object-center scale-[1.01]"
        />
        {/* Subtle dark readability scrims */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#050814]/80 via-[#050814]/35 to-[#050814]" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#050814]/85 via-[#050814]/45 to-transparent" />
      </div>

      {/* Subtle twinkling star accents */}
      <div className="absolute inset-0 pointer-events-none">
        {STARS.map((s, i) => (
          <span
            key={i}
            className="absolute rounded-full bg-slate-200/80 animate-twinkle"
            style={{
              top: s.top,
              left: s.left,
              width: `${s.size}px`,
              height: `${s.size}px`,
              animationDelay: s.delay,
            }}
          />
        ))}
      </div>

      {/* Hero Content */}
      <div className="relative z-10 max-w-7xl mx-auto px-5 sm:px-8 pt-28 pb-32 w-full">
        <div className="max-w-3xl">
          {/* Status Pill */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55 }}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.06] border border-white/15 backdrop-blur-md text-xs font-medium text-slate-200 mb-7"
          >
            <span className="inline-flex rounded-full h-2 w-2 bg-emerald-400" />
            Live Corridor Intelligence • Meerut, Uttar Pradesh
          </motion.div>

          {/* Main Headline */}
          <motion.h1
            initial={{ opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.1 }}
            className="text-4xl sm:text-6xl lg:text-[68px] font-bold tracking-[-0.03em] leading-[1.06] text-white"
          >
            Every Second Matters.
            <br />
            <span className="text-slate-300">
              Every Crossing Counts.
            </span>
          </motion.h1>

          {/* Subtitle */}
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.22 }}
            className="mt-6 text-base sm:text-lg text-slate-300/95 leading-relaxed max-w-2xl"
          >
            Smart railway crossing intelligence for faster emergency response. Monitor train movements, identify
            blocked crossings and find faster routes for ambulances.
          </motion.p>

          {/* CTA Buttons */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.34 }}
            className="mt-9 flex flex-wrap items-center gap-4"
          >
            <button
              onClick={onExploreDashboard}
              className="group inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white hover:bg-slate-200 text-[#070b1a] font-semibold text-sm transition-colors duration-200 cursor-pointer"
            >
              Explore Live Dashboard
              <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
            </button>
            <button
              onClick={onHowItWorks}
              className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 backdrop-blur-md text-slate-100 font-medium text-sm transition-all duration-200 cursor-pointer"
            >
              <PlayCircle className="w-4 h-4 text-emerald-300" />
              How It Works
            </button>
          </motion.div>
        </div>
      </div>

      {/* Bottom fade into Live Status Preview */}
      <div className="pointer-events-none absolute bottom-0 inset-x-0 h-28 bg-gradient-to-t from-[#050814] to-transparent" />
    </section>
  );
}

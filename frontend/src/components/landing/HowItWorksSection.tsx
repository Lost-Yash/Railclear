import { ArrowRight, CheckCircle2, Radio, Route, TrainFront } from 'lucide-react';
import { motion } from 'framer-motion';

interface HowItWorksSectionProps {
  onGetStarted: () => void;
}

const STEPS = [
  {
    step: '01',
    icon: TrainFront,
    title: 'Ingest Train & Crossing Data',
    desc: 'RailClear collects timetable/live-running updates and matches each train route to registered Meerut level crossings.',
  },
  {
    step: '02',
    icon: Radio,
    title: 'Predict Gate Closure Windows',
    desc: 'Estimated arrival and clearance windows are pushed over WebSockets — clearly distinguishing Predicted from Verified states.',
  },
  {
    step: '03',
    icon: Route,
    title: 'Reroute Ambulances in Real Time',
    desc: 'When an ambulance ETA overlaps a closed or predicted-blocked gate, drivers receive a faster alternative route instantly.',
  },
];

export function HowItWorksSection({ onGetStarted }: HowItWorksSectionProps) {
  return (
    <section id="how-it-works" className="py-20 px-5 sm:px-8 border-t border-white/[0.06] bg-[#060a18]">
      <div className="max-w-7xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6 }}
          className="text-center max-w-2xl mx-auto mb-14"
        >
          <span className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">How It Works</span>
          <h2 className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight text-white">
            From Live Track Signal to Clear Emergency Route
          </h2>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {STEPS.map((item, i) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.step}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.5, delay: i * 0.1 }}
                className="relative rounded-2xl bg-[#0a1025] border border-white/10 p-6"
              >
                <div className="flex items-center justify-between mb-4">
                  <span className="text-xs font-mono text-slate-400">STEP {item.step}</span>
                  <Icon className="w-5 h-5 text-emerald-400" />
                </div>
                <h3 className="text-lg font-semibold text-white">{item.title}</h3>
                <p className="mt-2 text-sm text-slate-400 leading-relaxed">{item.desc}</p>
              </motion.div>
            );
          })}
        </div>

        {/* Bottom CTA Card */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6 }}
          className="mt-16 rounded-2xl bg-[#0a1025] border border-white/15 p-8 sm:p-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6"
        >
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs text-emerald-300 font-medium mb-2">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Advisory Navigation Prototype • Meerut, UP
            </div>
            <h3 className="text-2xl sm:text-3xl font-bold text-white">Ready to explore RailClear live?</h3>
            <p className="mt-2 text-sm text-slate-300 max-w-xl">
              Launch the interactive dashboard to test approaching train alerts, operator gate verification, live GPS
              tracking, and crossing-aware ambulance rerouting.
            </p>
          </div>
          <button
            onClick={onGetStarted}
            className="shrink-0 inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white text-[#070b1a] hover:bg-slate-200 font-semibold text-sm transition cursor-pointer"
          >
            Launch Live Dashboard
            <ArrowRight className="w-4 h-4" />
          </button>
        </motion.div>
      </div>
    </section>
  );
}

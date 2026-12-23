import { AlertTriangle } from 'lucide-react';
import type { AppDestination } from './LandingNavbar';

interface LandingFooterProps {
  onNavigateApp: (tab: AppDestination) => void;
}

export function LandingFooter({ onNavigateApp }: LandingFooterProps) {
  return (
    <footer className="border-t border-white/10 bg-[#040611] px-5 sm:px-8 py-10">
      <div className="max-w-7xl mx-auto flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="h-7 w-7 rounded-md bg-slate-800 border border-white/15 flex items-center justify-center font-bold text-[10px] text-white">
              RC
            </div>
            <span className="text-sm font-semibold text-white">
              Rail<span className="text-slate-300">Clear</span>
            </span>
            <span className="text-xs text-slate-500 ml-2">Smarter Routes. Faster Emergencies. Safer Journeys.</span>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-400">
            <button onClick={() => onNavigateApp('coordinator')} className="hover:text-white transition cursor-pointer">
              Dashboard
            </button>
            <button onClick={() => onNavigateApp('map')} className="hover:text-white transition cursor-pointer">
              Live Map
            </button>
            <button onClick={() => onNavigateApp('ambulance')} className="hover:text-white transition cursor-pointer">
              Ambulance App
            </button>
            <button onClick={() => onNavigateApp('admin')} className="hover:text-white transition cursor-pointer">
              Admin Controls
            </button>
          </div>
        </div>

        <div className="pt-5 border-t border-white/[0.06] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-[11px] text-slate-500">
          <div className="inline-flex items-center gap-1.5 text-amber-300/80">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Advisory information system only — railway signals, barriers, and authorized railway instructions always
              take priority.
            </span>
          </div>
          <span>© 2026 RailClear • Meerut MVP v1.0</span>
        </div>
      </div>
    </footer>
  );
}

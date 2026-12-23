import { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

export type AppDestination = 'ambulance' | 'map' | 'coordinator' | 'admin';

interface LandingNavbarProps {
  onNavigateApp: (tab: AppDestination) => void;
}

export function LandingNavbar({ onNavigateApp }: LandingNavbarProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const navItems: { label: string; action: () => void }[] = [
    { label: 'Dashboard', action: () => onNavigateApp('coordinator') },
    { label: 'Live Tracking', action: () => onNavigateApp('map') },
    {
      label: 'Railway Crossings',
      action: () => document.getElementById('meerut-map')?.scrollIntoView({ behavior: 'smooth' }),
    },
    {
      label: 'About Us',
      action: () => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' }),
    },
  ];

  return (
    <header
      className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 ${
        scrolled
          ? 'bg-[#050814]/85 backdrop-blur-xl border-b border-white/10 shadow-[0_8px_30px_rgba(0,0,0,0.4)]'
          : 'bg-gradient-to-b from-[#050814]/80 to-transparent border-b border-transparent'
      }`}
    >
      <div className="max-w-7xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
        {/* Brand Logo */}
        <button
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="flex items-center gap-2.5 group focus:outline-none"
        >
          <div className="h-8 w-8 rounded-lg bg-slate-800 border border-white/15 flex items-center justify-center font-bold text-xs tracking-wider text-white">
            RC
          </div>
          <span className="text-base font-semibold tracking-tight text-white group-hover:text-slate-200 transition">
            Rail<span className="text-slate-300">Clear</span>
          </span>
        </button>

        {/* Desktop Nav */}
        <nav className="hidden md:flex items-center gap-7 text-sm text-slate-300">
          {navItems.map((item) => (
            <button
              key={item.label}
              onClick={item.action}
              className="hover:text-white transition-colors duration-200 cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Right Actions */}
        <div className="hidden md:flex items-center gap-3">
          <button
            onClick={() => onNavigateApp('admin')}
            className="text-sm text-slate-300 hover:text-white px-3 py-1.5 transition cursor-pointer"
          >
            Sign In
          </button>
          <button
            onClick={() => onNavigateApp('ambulance')}
            className="text-sm font-medium px-4 py-2 rounded-lg bg-white text-[#070b1a] hover:bg-slate-200 transition-colors duration-200 cursor-pointer"
          >
            Get Started
          </button>
        </div>

        {/* Mobile Menu Button */}
        <button
          onClick={() => setMobileOpen((v) => !v)}
          className="md:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition"
          aria-label="Toggle Menu"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="md:hidden bg-[#060a19]/95 backdrop-blur-xl border-b border-white/10 overflow-hidden"
          >
            <div className="px-5 py-4 flex flex-col gap-3">
              {navItems.map((item) => (
                <button
                  key={item.label}
                  onClick={() => {
                    setMobileOpen(false);
                    item.action();
                  }}
                  className="text-left text-sm text-slate-200 hover:text-white py-1.5"
                >
                  {item.label}
                </button>
              ))}
              <div className="pt-3 border-t border-white/10 flex flex-col gap-2">
                <button
                  onClick={() => {
                    setMobileOpen(false);
                    onNavigateApp('admin');
                  }}
                  className="w-full py-2 rounded-lg border border-white/15 text-sm text-slate-200"
                >
                  Sign In
                </button>
                <button
                  onClick={() => {
                    setMobileOpen(false);
                    onNavigateApp('ambulance');
                  }}
                  className="w-full py-2 rounded-lg bg-white text-[#070b1a] text-sm font-medium"
                >
                  Get Started
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

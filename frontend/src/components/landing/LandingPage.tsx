import { LandingNavbar, type AppDestination } from './LandingNavbar';
import { HeroSection } from './HeroSection';
import { LiveStatusPreview, type LiveStatusMetrics } from './LiveStatusPreview';
import { MapPreviewSection } from './MapPreviewSection';
import { FeaturesSection } from './FeaturesSection';
import { HowItWorksSection } from './HowItWorksSection';
import { LandingFooter } from './LandingFooter';

interface LandingPageProps {
  metrics: LiveStatusMetrics;
  onEnterApp: (tab: AppDestination) => void;
}

export function LandingPage({ metrics, onEnterApp }: LandingPageProps) {
  return (
    <div className="min-h-screen bg-[#050814] text-slate-100 overflow-x-clip">
      <LandingNavbar onNavigateApp={onEnterApp} />
      <main>
        <HeroSection
          onExploreDashboard={() => onEnterApp('coordinator')}
          onHowItWorks={() => document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' })}
        />
        <LiveStatusPreview metrics={metrics} onOpenDashboard={() => onEnterApp('coordinator')} />
        <MapPreviewSection onOpenFullMap={() => onEnterApp('map')} />
        <FeaturesSection />
        <HowItWorksSection onGetStarted={() => onEnterApp('ambulance')} />
      </main>
      <LandingFooter onNavigateApp={onEnterApp} />
    </div>
  );
}

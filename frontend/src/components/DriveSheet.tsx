import { useState } from 'react';
import {
  Bike,
  Car,
  ChevronRight,
  Clock,
  Footprints,
  Leaf,
  MapPin,
  Navigation,
  Share2,
  SlidersHorizontal,
  TrainFront,
  X,
} from 'lucide-react';
import type { RouteCalculateResponse } from '../types';

type DriveMode = 'car' | 'bike' | 'train' | 'walk';

interface DriveSheetProps {
  open: boolean;
  destinationName: string;
  destinationAddress?: string;
  routeResult: RouteCalculateResponse | null;
  isDriving: boolean;
  onStartDrive: () => void;
  onStopDrive: () => void;
  onNearestHospital: () => void;
  onClose: () => void;
}

export function DriveSheet({
  open,
  destinationName,
  destinationAddress = 'Meerut, Uttar Pradesh',
  routeResult,
  isDriving,
  onStartDrive,
  onStopDrive,
  onNearestHospital,
  onClose,
}: DriveSheetProps) {
  const [mode, setMode] = useState<DriveMode>('car');
  const [avoidCrossings, setAvoidCrossings] = useState(true);
  const [avoidTolls, setAvoidTolls] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const activeRoute =
    avoidCrossings && routeResult?.recommended_route
      ? routeResult.recommended_route
      : routeResult?.primary_route;

  const distKm = activeRoute ? activeRoute.distance_m / 1000 : 8.5;
  const baseCarMins = activeRoute ? Math.max(1, Math.round(activeRoute.effective_duration_sec / 60)) : 14;

  // Estimate per-mode ETAs from road distance/duration
  const modeEtaMins: Record<DriveMode, number> = {
    car: baseCarMins,
    bike: Math.max(1, Math.round(baseCarMins * 0.88)),
    train: Math.max(5, Math.round(baseCarMins * 1.9)),
    walk: Math.max(10, Math.round(distKm * 12)),
  };

  const formatDuration = (mins: number) => {
    if (mins < 60) return `${mins} min`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h} hr ${m}m` : `${h} hr`;
  };

  const nowStr = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const crossings = routeResult?.primary_route.crossings_encountered ?? [];
  const hasBlocked = Boolean(routeResult?.reroute_recommended);
  const savedMins =
    routeResult?.recommended_route
      ? Math.max(
          1,
          Math.round(
            (routeResult.primary_route.effective_duration_sec -
              routeResult.recommended_route.effective_duration_sec) /
              60
          )
        )
      : 0;

  const handleShare = async () => {
    const text = `RailClear Route to ${destinationName}: ${formatDuration(modeEtaMins[mode])} (${distKm.toFixed(1)} km)`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'RailClear Drive Route', text });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // user cancelled share
    }
  };

  const tabs: { id: DriveMode; icon: typeof Car; label: string }[] = [
    { id: 'car', icon: Car, label: formatDuration(modeEtaMins.car) },
    { id: 'bike', icon: Bike, label: formatDuration(modeEtaMins.bike) },
    { id: 'train', icon: TrainFront, label: formatDuration(modeEtaMins.train) },
    { id: 'walk', icon: Footprints, label: formatDuration(modeEtaMins.walk) },
  ];

  return (
    <div
      className="fixed inset-x-0 bottom-0 sm:left-auto sm:right-4 sm:bottom-4 sm:w-[390px] max-h-[78vh] z-[1200] rounded-t-3xl sm:rounded-2xl bg-[#10161B] border border-[#24303A] text-[#F4F4F5] shadow-2xl flex flex-col overflow-hidden"
      role="dialog"
      aria-label="Drive navigation panel"
    >
      {/* Drag Handle (mobile) */}
      <div className="sm:hidden flex justify-center pt-2 pb-1">
        <span className="w-10 h-1 rounded-full bg-white/25" />
      </div>

      {/* Header */}
      <div className="px-4 pt-2 sm:pt-3.5 pb-2 flex items-center justify-between">
        <h2 className="text-xl font-semibold tracking-tight">Drive</h2>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setAvoidCrossings((v) => !v)}
            title="Toggle avoid closed crossings"
            className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${
              avoidCrossings ? 'bg-[#00D6A0]/20 text-[#00D6A0]' : 'bg-[#1D2730] text-[#CBD5E1]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
          <button
            onClick={handleShare}
            title="Share route"
            className="w-8 h-8 rounded-full bg-[#1D2730] hover:bg-[#273542] text-[#CBD5E1] flex items-center justify-center transition cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
          </button>
          <button
            onClick={onClose}
            title="Close Drive panel"
            className="w-8 h-8 rounded-full bg-[#1D2730] hover:bg-[#273542] text-[#CBD5E1] flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mode ETA Tabs */}
      <div className="px-3 flex items-center gap-1 border-b border-[#24303A] overflow-x-auto no-scrollbar">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = mode === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setMode(t.id)}
              className={`flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold whitespace-nowrap border-b-2 transition cursor-pointer ${
                active
                  ? 'border-[#38BDF8] text-[#38BDF8]'
                  : 'border-transparent text-[#CBD5E1] hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3.5">
        {/* Option Pills */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1D2730] border border-[#2C3A47] text-xs font-medium text-[#E2E8F0] whitespace-nowrap shrink-0">
            <Clock className="w-3.5 h-3.5 text-[#94A3B8]" />
            Leave {nowStr}
          </span>
          <button
            onClick={() => setAvoidCrossings((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              avoidCrossings
                ? 'bg-[#00D6A0]/15 border-[#00D6A0]/50 text-[#00D6A0]'
                : 'bg-[#1D2730] border-[#2C3A47] text-[#CBD5E1]'
            }`}
          >
            Avoid crossings
          </button>
          <button
            onClick={() => setAvoidTolls((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
              avoidTolls
                ? 'bg-[#299CFF]/20 border-[#299CFF]/50 text-[#7DD3FC]'
                : 'bg-[#1D2730] border-[#2C3A47] text-[#CBD5E1]'
            }`}
          >
            Avoid tolls
          </button>
        </div>

        {/* Big Green ETA + Summary */}
        <div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#4ADE80]">
              {formatDuration(modeEtaMins[mode])}
            </span>
            <span className="text-lg text-[#94A3B8]">({distKm.toFixed(1)} km)</span>
          </div>
          <p className="text-xs text-[#CBD5E1] mt-1">
            {hasBlocked && avoidCrossings
              ? `Fastest route now, avoids closed railway crossing (saves ${savedMins} min)`
              : 'Fastest route now via clear corridor'}
          </p>
        </div>

        {/* Eco / Fuel Savings Notice */}
        <div className="flex items-start gap-2.5 text-xs">
          <Leaf className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-[#F4F4F5]">
              {hasBlocked
                ? `Saves ${Math.max(12, Math.min(24, savedMins * 2))}% more fuel by avoiding gate idling`
                : 'Fuel-efficient route with fewer stops & steady speeds'}
            </div>
            <div className="text-[11px] text-[#94A3B8] mt-0.5">
              Avoiding closed level crossings cuts idling delays and emergency response time.
            </div>
          </div>
        </div>

        {/* Destination Card */}
        <div className="rounded-2xl bg-[#182128] border border-[#24303A] divide-y divide-[#24303A]">
          <div className="p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <MapPin className="w-4 h-4 text-[#F4F4F5] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#F4F4F5] truncate">{destinationName}</div>
                <div className="text-xs text-[#94A3B8] truncate">{destinationAddress}</div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
          </div>
          <div className="px-3.5 py-2.5 flex items-center gap-3 text-xs text-[#E2E8F0]">
            <span className="w-5 h-5 rounded-full bg-[#299CFF] text-white font-bold text-[10px] flex items-center justify-center shrink-0">
              P
            </span>
            <span>Emergency bay / On-site parking available</span>
          </div>
        </div>

        {/* Steps Preview */}
        <div className="space-y-2 pb-1">
          <div className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">Steps</div>
          <div className="flex items-center gap-3 text-xs text-[#F4F4F5]">
            <span className="w-3.5 h-3.5 rounded-full bg-[#299CFF] ring-4 ring-[#299CFF]/25 shrink-0" />
            <span>Your location</span>
          </div>
          {crossings.length > 0 && (
            <div className="pl-5 text-[11px] text-[#94A3B8] space-y-1">
              {crossings.slice(0, 2).map((c) => {
                const blocked =
                  c.verified_status === 'Verified Closed' ||
                  c.predicted_status === 'Expected Closure (Predicted)';
                return (
                  <div key={c.crossing_id} className="flex items-center justify-between gap-2">
                    <span className="truncate">• {c.name}</span>
                    <span className={blocked ? 'text-[#FF4057] font-semibold' : 'text-[#00D6A0]'}>
                      {blocked ? 'Bypassed' : 'Open'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex items-center gap-3 text-xs text-[#F4F4F5]">
            <MapPin className="w-3.5 h-3.5 text-[#FF4057] shrink-0" />
            <span className="truncate">{destinationName}</span>
          </div>
        </div>
      </div>

      {/* Bottom Action Pill Bar (matching Google Maps screenshot) */}
      <div className="px-4 py-3 border-t border-[#24303A] bg-[#0C1116] flex items-center gap-2 overflow-x-auto no-scrollbar">
        <button
          onClick={isDriving ? onStopDrive : onStartDrive}
          className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${
            isDriving
              ? 'bg-[#FF4057] hover:bg-[#E03248] text-white'
              : 'bg-[#5EEAD4] hover:bg-[#2DD4BF] text-[#042F2E]'
          }`}
        >
          <Navigation className="w-3.5 h-3.5" />
          {isDriving ? 'Stop' : 'Start'}
        </button>
        <button
          onClick={onNearestHospital}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#1D2730] hover:bg-[#273542] border border-[#2C3A47] text-xs font-semibold text-[#7DD3FC] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <MapPin className="w-3.5 h-3.5" />
          Nearest Hospital
        </button>
        <button
          onClick={handleShare}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#1D2730] hover:bg-[#273542] border border-[#2C3A47] text-xs font-semibold text-[#E2E8F0] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Share2 className="w-3.5 h-3.5" />
          {copied ? 'Copied!' : 'Share'}
        </button>
      </div>
    </div>
  );
}

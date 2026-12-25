import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Bike,
  Car,
  Clock,
  Crosshair,
  Footprints,
  MapPin,
  Moon,
  Navigation,
  Route,
  Siren,
  Sun,
  X,
} from 'lucide-react';
import type { RouteCalculateResponse } from '../types';

export type TransportMode = 'best' | 'ambulance' | 'car' | 'bike' | 'walk';

export interface RoutePlace {
  name: string;
  address: string;
  lat: number;
  lng: number;
}

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

interface RoutePlannerPanelProps {
  /** Currently selected starting coordinates */
  startPos: [number, number];
  /** Currently selected destination coordinates */
  destPos: [number, number];
  /** Currently selected destination name */
  destName: string;
  /** External label update when user clicks map or enables GPS */
  startLabelOverride?: string | null;
  destLabelOverride?: string | null;
  /** Live GPS tracking status */
  isLiveGpsTracking: boolean;
  gpsAccuracyM: number | null;
  gpsError: string | null;
  /** Active map click target */
  activeField: 'start' | 'dest';
  onActiveFieldChange: (field: 'start' | 'dest') => void;
  /** Route state */
  routeResult: RouteCalculateResponse | null;
  routingLoading: boolean;
  /** Handlers */
  onSelectStart: (place: RoutePlace) => void;
  onSelectDest: (place: RoutePlace) => void;
  onSwapLocations: () => void;
  onUsePreciseLocation: () => void;
  onClose: () => void;
  onModeChange?: (mode: TransportMode) => void;
}

const STORAGE_KEY = 'railclear_recent_locations';

const DEFAULT_QUICK_LOCATIONS: RoutePlace[] = [
  {
    name: 'LLRM Medical College',
    address: 'Garh Road, Meerut, Uttar Pradesh',
    lat: 28.9606,
    lng: 77.7453,
  },
  {
    name: 'Subharti Hospital',
    address: 'NH-58 Bypass, Meerut, Uttar Pradesh',
    lat: 28.9612,
    lng: 77.6378,
  },
  {
    name: 'Anand Hospital',
    address: 'Garh Road, Meerut, Uttar Pradesh',
    lat: 28.9672,
    lng: 77.7346,
  },
  {
    name: 'PL Sharma District Hospital',
    address: 'Civil Lines, Meerut, Uttar Pradesh',
    lat: 28.9835,
    lng: 77.7061,
  },
  {
    name: 'Meerut City Junction (MTC)',
    address: 'Station Road, Meerut, Uttar Pradesh',
    lat: 28.9722,
    lng: 77.6754,
  },
];

const MODES: { id: TransportMode; label: string; icon: typeof Route }[] = [
  { id: 'best', label: 'Best', icon: Route },
  { id: 'ambulance', label: 'Emergency', icon: Siren },
  { id: 'car', label: 'Car', icon: Car },
  { id: 'bike', label: 'Bike', icon: Bike },
  { id: 'walk', label: 'Walk', icon: Footprints },
];

function loadRecentLocations(): RoutePlace[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_QUICK_LOCATIONS;
    const parsed = JSON.parse(raw) as RoutePlace[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_QUICK_LOCATIONS;
  } catch {
    return DEFAULT_QUICK_LOCATIONS;
  }
}

function saveRecentLocation(place: RoutePlace, existing: RoutePlace[]): RoutePlace[] {
  const deduped = existing.filter(
    (item) => !(Math.abs(item.lat - place.lat) < 0.0005 && Math.abs(item.lng - place.lng) < 0.0005)
  );
  const updated = [place, ...deduped].slice(0, 6);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage quota errors
  }
  return updated;
}

export async function reverseGeocode(lat: number, lng: number): Promise<RoutePlace> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16`
    );
    if (res.ok) {
      const data = await res.json();
      const display: string = data.display_name || '';
      const parts = display.split(',').map((s: string) => s.trim()).filter(Boolean);
      return {
        name: parts[0] || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        address: parts.slice(1, 4).join(', ') || 'Meerut, Uttar Pradesh',
        lat,
        lng,
      };
    }
  } catch {
    // fallback to coordinates
  }
  return {
    name: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    address: 'Live GPS Coordinates',
    lat,
    lng,
  };
}

export function RoutePlannerPanel({
  startPos,
  destPos,
  destName,
  startLabelOverride,
  destLabelOverride,
  isLiveGpsTracking,
  gpsAccuracyM,
  gpsError,
  activeField,
  onActiveFieldChange,
  routeResult,
  routingLoading,
  onSelectStart,
  onSelectDest,
  onSwapLocations,
  onUsePreciseLocation,
  onClose,
  onModeChange,
}: RoutePlannerPanelProps) {
  const [mode, setMode] = useState<TransportMode>('ambulance');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [startQuery, setStartQuery] = useState<string>('');
  const [destQuery, setDestQuery] = useState<string>(destName);
  const [suggestions, setSuggestions] = useState<RoutePlace[]>([]);
  const [searching, setSearching] = useState<boolean>(false);
  const [showRecentMobile, setShowRecentMobile] = useState<boolean>(false);
  const [recentLocations, setRecentLocations] = useState<RoutePlace[]>(loadRecentLocations);
  const debounceRef = useRef<number | null>(null);

  // Sync external label overrides (e.g., after clicking map or reverse-geocoding live GPS)
  useEffect(() => {
    if (startLabelOverride) {
      setStartQuery(startLabelOverride);
    }
  }, [startLabelOverride]);

  useEffect(() => {
    if (destLabelOverride) {
      setDestQuery(destLabelOverride);
    } else {
      setDestQuery(destName);
    }
  }, [destLabelOverride, destName]);

  // Debounced OpenStreetMap Nominatim autocomplete
  const runSearch = (query: string) => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
    }
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    debounceRef.current = window.setTimeout(async () => {
      try {
        const viewbox = '77.52,29.18,77.88,28.82'; // Meerut corridor bias
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(
          trimmed
        )}&limit=5&countrycodes=in&viewbox=${viewbox}&bounded=0`;
        const res = await fetch(url);
        if (!res.ok) {
          setSuggestions([]);
          return;
        }
        const data = (await res.json()) as NominatimResult[];
        setSuggestions(
          data.map((item) => {
            const parts = item.display_name.split(',').map((p) => p.trim());
            return {
              name: parts[0] || item.display_name,
              address: parts.slice(1, 4).join(', ') || 'Uttar Pradesh, India',
              lat: parseFloat(item.lat),
              lng: parseFloat(item.lon),
            };
          })
        );
      } catch {
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 350);
  };

  const choosePlace = (place: RoutePlace, target: 'start' | 'dest' = activeField) => {
    const updated = saveRecentLocation(place, recentLocations);
    setRecentLocations(updated);
    setSuggestions([]);

    if (target === 'start') {
      setStartQuery(place.name);
      onSelectStart(place);
    } else {
      setDestQuery(place.name);
      onSelectDest(place);
    }
  };

  const handleModeClick = (nextMode: TransportMode) => {
    setMode(nextMode);
    onModeChange?.(nextMode);
  };

  const handleSwap = () => {
    const prevStart = startQuery || `${startPos[0].toFixed(4)}, ${startPos[1].toFixed(4)}`;
    const prevDest = destQuery || destName;
    setStartQuery(prevDest);
    setDestQuery(prevStart);
    onSwapLocations();
  };

  // Theme tokens supporting both clean Google Maps Light Mode and neutral dark graphite dispatch mode
  const panelCls = darkMode
    ? 'bg-[#141416] text-[#F4F4F5] border-[#27272A] shadow-lg'
    : 'bg-white text-zinc-900 border-zinc-300 shadow-lg';
  const inputCls = darkMode
    ? 'bg-[#0D0D0F] border-[#2E2E32] text-[#F4F4F5] placeholder-[#71717A] focus:border-[#F4F4F5]'
    : 'bg-zinc-50 border-zinc-300 text-zinc-900 placeholder-zinc-500 focus:border-[#0284C7] focus:bg-white';
  const subtleText = darkMode ? 'text-[#A1A1AA]' : 'text-zinc-500';
  const dividerCls = darkMode ? 'border-[#27272A]' : 'border-zinc-200';
  const hoverRowCls = darkMode ? 'hover:bg-[#1E1E21]' : 'hover:bg-zinc-100';

  const activeRoute = routeResult?.recommended_route || routeResult?.primary_route;
  const routeCrossings = routeResult?.primary_route.crossings_encountered ?? [];

  return (
    <aside
      aria-label="Route planning panel"
      className={`w-full lg:w-[368px] lg:max-h-[calc(100vh-220px)] flex flex-col rounded-xl border overflow-hidden transition-colors ${panelCls}`}
    >
      {/* 1. Top Transport Mode Bar */}
      <div className={`px-3 py-2.5 border-b ${dividerCls} flex items-center justify-between gap-1`}>
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {MODES.map((m) => {
            const Icon = m.icon;
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                onClick={() => handleModeClick(m.id)}
                title={m.label}
                className={`flex items-center justify-center w-9 h-9 rounded-full transition-colors cursor-pointer shrink-0 ${
                  active
                    ? darkMode
                      ? 'bg-blue-500/20 text-blue-300 ring-1 ring-blue-500/40'
                      : 'bg-blue-50 text-blue-700 ring-1 ring-blue-200'
                    : darkMode
                    ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => setDarkMode((v) => !v)}
            title={darkMode ? 'Switch to light panel' : 'Switch to dark panel'}
            className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${hoverRowCls}`}
          >
            {darkMode ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-slate-600" />}
          </button>
          <button
            onClick={onClose}
            title="Close directions panel"
            className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${hoverRowCls}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 2. Stacked Location Inputs + Visual Indicator + Swap Button */}
      <div className="px-4 pt-3.5 pb-2.5">
        <div className="flex items-center gap-2.5">
          {/* Route visual indicator: open circle -> vertical dots -> red pin */}
          <div className="flex flex-col items-center py-1 shrink-0 select-none" aria-hidden="true">
            <span
              className={`w-3.5 h-3.5 rounded-full border-2 ${
                darkMode ? 'border-slate-300 bg-slate-900' : 'border-slate-600 bg-white'
              }`}
            />
            <span className="flex flex-col gap-1 my-1">
              <span className={`w-1 h-1 rounded-full ${darkMode ? 'bg-slate-500' : 'bg-slate-400'}`} />
              <span className={`w-1 h-1 rounded-full ${darkMode ? 'bg-slate-500' : 'bg-slate-400'}`} />
              <span className={`w-1 h-1 rounded-full ${darkMode ? 'bg-slate-500' : 'bg-slate-400'}`} />
            </span>
            <MapPin className="w-4 h-4 text-red-500 fill-red-500/20" />
          </div>

          {/* Stacked Inputs */}
          <div className="flex-1 flex flex-col gap-2 min-w-0">
            <input
              type="text"
              value={startQuery}
              onFocus={() => {
                onActiveFieldChange('start');
                if (startQuery.trim().length >= 3) runSearch(startQuery);
              }}
              onChange={(e) => {
                setStartQuery(e.target.value);
                onActiveFieldChange('start');
                runSearch(e.target.value);
              }}
              placeholder="Choose starting point, or click on the map"
              className={`w-full rounded-lg border px-3 py-2 text-xs outline-none transition ${inputCls} ${
                activeField === 'start' ? (darkMode ? 'ring-1 ring-blue-500/60' : 'ring-1 ring-blue-600/40') : ''
              }`}
            />
            <input
              type="text"
              value={destQuery}
              onFocus={() => {
                onActiveFieldChange('dest');
                if (destQuery.trim().length >= 3) runSearch(destQuery);
              }}
              onChange={(e) => {
                setDestQuery(e.target.value);
                onActiveFieldChange('dest');
                runSearch(e.target.value);
              }}
              placeholder="Choose destination..."
              className={`w-full rounded-lg border px-3 py-2 text-xs outline-none transition ${inputCls} ${
                activeField === 'dest' ? (darkMode ? 'ring-1 ring-blue-500/60' : 'ring-1 ring-blue-600/40') : ''
              }`}
            />
          </div>

          {/* Swap Button */}
          <button
            onClick={handleSwap}
            title="Reverse starting point and destination"
            className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${hoverRowCls}`}
          >
            <ArrowUpDown className="w-4 h-4" />
          </button>
        </div>

        {/* 3. "Use precise location" pill button */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            onClick={onUsePreciseLocation}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-xs font-medium transition cursor-pointer ${
              isLiveGpsTracking
                ? 'bg-blue-600 text-white border-blue-500'
                : darkMode
                ? 'bg-slate-800 hover:bg-slate-700 text-blue-300 border-slate-600'
                : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200'
            }`}
          >
            <Crosshair className={`w-3.5 h-3.5 ${isLiveGpsTracking ? 'animate-spin' : ''}`} />
            {isLiveGpsTracking ? 'Tracking precise location' : 'Use precise location'}
          </button>
          {gpsAccuracyM !== null && isLiveGpsTracking && (
            <span className={`text-[11px] ${subtleText}`}>±{gpsAccuracyM}m</span>
          )}
        </div>

        {/* GPS error notice */}
        {gpsError && (
          <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[11px] text-red-500">
            {gpsError}
          </div>
        )}

        <p className={`hidden sm:block mt-1.5 text-[11px] ${subtleText}`}>
          Tip: Click anywhere on the map to set the <strong>{activeField === 'start' ? 'starting point' : 'destination'}</strong>.
        </p>
      </div>

      {/* Scrollable Body: Autocomplete OR Route Summary + Recent Locations */}
      <div className={`flex-1 overflow-y-auto border-t ${dividerCls}`}>
        {/* Autocomplete Suggestions */}
        {(searching || suggestions.length > 0) && (
          <div className={`py-1.5 border-b ${dividerCls}`}>
            {searching ? (
              <div className={`px-4 py-2 text-xs ${subtleText}`}>Searching places...</div>
            ) : (
              suggestions.map((place, idx) => (
                <button
                  key={`${place.lat}-${place.lng}-${idx}`}
                  onClick={() => choosePlace(place, activeField)}
                  className={`w-full px-4 py-2 text-left flex items-start gap-3 transition cursor-pointer ${hoverRowCls}`}
                >
                  <MapPin className={`w-4 h-4 mt-0.5 shrink-0 ${darkMode ? 'text-blue-400' : 'text-blue-600'}`} />
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{place.name}</div>
                    <div className={`text-[11px] truncate ${subtleText}`}>{place.address}</div>
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {/* RailClear Active Route & Crossing Check Summary */}
        {routeResult && activeRoute && (
          <div className={`px-4 py-3 border-b ${dividerCls} space-y-2`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Navigation className="w-3.5 h-3.5 text-emerald-500" />
                <span className="text-xs font-semibold">
                  {routingLoading
                    ? 'Updating route...'
                    : `${Math.max(1, Math.round(activeRoute.effective_duration_sec / 60))} min`}
                </span>
                <span className={`text-[11px] ${subtleText}`}>
                  ({(activeRoute.distance_m / 1000).toFixed(1)} km)
                </span>
              </div>
              {routeResult.reroute_recommended && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30">
                  Alternate Route
                </span>
              )}
            </div>

            <div className={`text-[11px] ${subtleText}`}>{routeResult.recommendation_reason}</div>

            {routeCrossings.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {routeCrossings.map((c) => {
                  const isClosed =
                    c.verified_status === 'Verified Closed' ||
                    c.predicted_status === 'Expected Closure (Predicted)';
                  const isApproaching = c.predicted_status === 'Train Approaching (Predicted)';
                  return (
                    <span
                      key={c.crossing_id}
                      className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${
                        isClosed
                          ? 'bg-red-500/15 text-red-500 border-red-500/30'
                          : isApproaching
                          ? 'bg-amber-500/15 text-amber-600 border-amber-500/30'
                          : 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
                      }`}
                    >
                      {c.crossing_id}: {isClosed ? 'Closed' : isApproaching ? 'Approaching' : 'Open'}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 4. Recent / Quick Locations List (collapsible on mobile so map stays visible above fold) */}
        <div className="py-1">
          <div className="px-4 py-1 flex items-center justify-between">
            <span className={`text-[10px] font-semibold uppercase tracking-wider ${subtleText}`}>
              Recent &amp; Quick Locations
            </span>
            <button
              type="button"
              onClick={() => setShowRecentMobile((v) => !v)}
              className={`lg:hidden text-[11px] font-medium cursor-pointer ${darkMode ? 'text-blue-400' : 'text-blue-600'}`}
            >
              {showRecentMobile ? 'Hide' : 'Show'}
            </button>
          </div>
          <div className={`${showRecentMobile ? 'block max-h-44 overflow-y-auto' : 'hidden'} lg:block`}>
            {recentLocations.map((loc, idx) => (
              <button
                key={`${loc.name}-${idx}`}
                onClick={() => {
                  setShowRecentMobile(false);
                  choosePlace(loc, activeField);
                }}
                className={`w-full px-4 py-2 text-left flex items-start gap-3 transition cursor-pointer ${hoverRowCls}`}
              >
                <Clock className={`w-4 h-4 mt-0.5 shrink-0 ${subtleText}`} />
                <div className="min-w-0">
                  <div className="text-xs font-medium truncate">{loc.name}</div>
                  <div className={`text-[11px] truncate ${subtleText}`}>{loc.address}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Footer coords info (desktop only to keep mobile clean) */}
        <div className={`hidden sm:flex px-4 py-2 border-t ${dividerCls} text-[10px] ${subtleText} justify-between`}>
          <span>Start: {startPos[0].toFixed(4)}, {startPos[1].toFixed(4)}</span>
          <span>End: {destPos[0].toFixed(4)}, {destPos[1].toFixed(4)}</span>
        </div>
      </div>
    </aside>
  );
}

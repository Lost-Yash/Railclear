import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  Crosshair,
  Flag,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Crossing, RouteCalculateResponse } from '../types';

interface NavigationOverlayProps {
  open: boolean;
  destinationName: string;
  routeResult: RouteCalculateResponse | null;
  crossings: Crossing[];
  initialPos: [number, number];
  isLiveGps: boolean;
  onExit: () => void;
}

interface TurnStep {
  index: number;
  point: [number, number];
  maneuver: 'straight' | 'slight-left' | 'left' | 'slight-right' | 'right' | 'arrive';
  label: string;
  instruction: string;
  distanceToTurnM: number;
  bearingDeg: number;
}

function haversineM(a: [number, number], b: [number, number]): number {
  const r = 6371000;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function bearingDeg(a: [number, number], b: [number, number]): number {
  const y = Math.sin(((b[1] - a[1]) * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180);
  const x =
    Math.cos((a[0] * Math.PI) / 180) * Math.sin((b[0] * Math.PI) / 180) -
    Math.sin((a[0] * Math.PI) / 180) *
      Math.cos((b[0] * Math.PI) / 180) *
      Math.cos(((b[1] - a[1]) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function computeTurnSteps(geom: [number, number][], destName: string): TurnStep[] {
  if (geom.length < 2) {
    return [];
  }
  const steps: TurnStep[] = [];
  let segDist = 0;

  for (let i = 1; i < geom.length - 1; i++) {
    segDist += haversineM(geom[i - 1], geom[i]);
    const b1 = bearingDeg(geom[i - 1], geom[i]);
    const b2 = bearingDeg(geom[i], geom[i + 1]);
    let delta = b2 - b1;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;

    if (Math.abs(delta) >= 22 && segDist >= 35) {
      let maneuver: TurnStep['maneuver'] = 'straight';
      let label = 'CONTINUE STRAIGHT';
      if (delta <= -55) {
        maneuver = 'left';
        label = 'TURN LEFT';
      } else if (delta <= -22) {
        maneuver = 'slight-left';
        label = 'SLIGHT LEFT';
      } else if (delta >= 55) {
        maneuver = 'right';
        label = 'TURN RIGHT';
      } else if (delta >= 22) {
        maneuver = 'slight-right';
        label = 'SLIGHT RIGHT';
      }
      steps.push({
        index: i,
        point: geom[i],
        maneuver,
        label,
        instruction: `Continue straight for ${Math.round(segDist)} m and then ${label.toLowerCase()}.`,
        distanceToTurnM: Math.round(segDist),
        bearingDeg: b2,
      });
      segDist = 0;
    }
  }

  steps.push({
    index: geom.length - 1,
    point: geom[geom.length - 1],
    maneuver: 'arrive',
    label: 'ARRIVE AT DESTINATION',
    instruction: `Arrive at ${destName}`,
    distanceToTurnM: Math.max(0, Math.round(segDist)),
    bearingDeg: bearingDeg(geom[geom.length - 2], geom[geom.length - 1]),
  });

  return steps;
}

function formatDist(meters: number): string {
  if (meters < 1000) return `${Math.max(0, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function NavigationOverlay({
  open,
  destinationName,
  routeResult,
  crossings,
  initialPos,
  isLiveGps,
  onExit,
}: NavigationOverlayProps) {
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const ambMarkerRef = useRef<L.Marker | null>(null);

  const [stepIdx, setStepIdx] = useState(0);
  const [follow, setFollow] = useState(true);
  const [voiceOn, setVoiceOn] = useState(false);
  const [tilesLoading, setTilesLoading] = useState(true);
  const [tileError, setTileError] = useState<string | null>(null);
  const fallbackActivatedRef = useRef(false);

  const routeGeom = useMemo<[number, number][]>(() => {
    if (routeResult) {
      return (routeResult.recommended_route || routeResult.primary_route).geometry;
    }
    return [initialPos, [28.9606, 77.7453]];
  }, [routeResult, initialPos]);

  const turnSteps = useMemo(() => computeTurnSteps(routeGeom, destinationName), [routeGeom, destinationName]);

  const activePos = routeGeom[Math.min(stepIdx, Math.max(0, routeGeom.length - 1))] || initialPos;
  const heading =
    stepIdx < routeGeom.length - 1
      ? bearingDeg(routeGeom[stepIdx], routeGeom[stepIdx + 1])
      : 0;

  // Determine next turn ahead of current index
  const nextTurn = useMemo<TurnStep>(() => {
    const found = turnSteps.find((t) => t.index > stepIdx);
    return (
      found ||
      turnSteps[turnSteps.length - 1] || {
        index: routeGeom.length - 1,
        point: routeGeom[routeGeom.length - 1],
        maneuver: 'arrive',
        label: 'ARRIVE',
        instruction: `Proceed to ${destinationName}`,
        distanceToTurnM: 0,
        bearingDeg: 0,
      }
    );
  }, [turnSteps, stepIdx, routeGeom, destinationName]);

  // Distance remaining to next turn and total destination
  const distToNextTurnM = useMemo(() => {
    let sum = 0;
    const end = Math.min(nextTurn.index, routeGeom.length - 1);
    for (let i = stepIdx; i < end; i++) {
      sum += haversineM(routeGeom[i], routeGeom[i + 1]);
    }
    return sum;
  }, [routeGeom, stepIdx, nextTurn.index]);

  const totalRemainingM = useMemo(() => {
    let sum = 0;
    for (let i = stepIdx; i < routeGeom.length - 1; i++) {
      sum += haversineM(routeGeom[i], routeGeom[i + 1]);
    }
    return sum;
  }, [routeGeom, stepIdx]);

  const etaMins = Math.max(1, Math.round(totalRemainingM / 550)); // ~33 km/h urban ambulance avg
  const arrivalTimeStr = new Date(Date.now() + etaMins * 60000).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  // Initialize dark-blue Leaflet navigation map
  useEffect(() => {
    if (!open || !mapDivRef.current) return;

    const map = L.map(mapDivRef.current, {
      center: activePos,
      zoom: 16,
      zoomControl: false,
    });

    // Primary basemap: OpenStreetMap (free, no API key required)
    const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 19,
    });

    // Automatic fallback basemap: Esri World Street Map (free, no API key required)
    const fallbackLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        attribution: 'Tiles &copy; Esri',
        maxZoom: 19,
      }
    );

    let failedTiles = 0;
    fallbackActivatedRef.current = false;
    setTilesLoading(true);
    setTileError(null);

    osmLayer.on('loading', () => setTilesLoading(true));
    osmLayer.on('load', () => {
      setTilesLoading(false);
      setTileError(null);
    });
    osmLayer.on('tileerror', () => {
      failedTiles += 1;
      if (failedTiles >= 3 && !fallbackActivatedRef.current) {
        fallbackActivatedRef.current = true;
        if (map.hasLayer(osmLayer)) map.removeLayer(osmLayer);
        fallbackLayer.addTo(map);
        fallbackLayer.bringToBack();
        setTileError('Primary OpenStreetMap tiles unavailable — switched to fallback street map.');
      }
    });

    fallbackLayer.on('load', () => setTilesLoading(false));
    fallbackLayer.on('tileerror', () => {
      setTilesLoading(false);
      setTileError('Unable to load map tiles. Please check your internet connection.');
    });

    osmLayer.addTo(map);

    // Subtle dark-blue route casing + bright cyan inner stroke
    L.polyline(routeGeom, {
      color: '#083344',
      weight: 16,
      opacity: 0.9,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);
    L.polyline(routeGeom, {
      color: '#22D3EE',
      weight: 8,
      opacity: 1,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    // Delayed original route in muted dashed red if rerouted
    if (routeResult?.recommended_route) {
      L.polyline(routeResult.primary_route.geometry, {
        color: '#FF4057',
        weight: 4,
        dashArray: '8 10',
        opacity: 0.65,
      }).addTo(map);
    }

    // Crossing markers along map
    for (const c of crossings.filter((x) => x.crossing_type === 'level_crossing')) {
      const blocked =
        c.status?.verified_status === 'Verified Closed' ||
        c.status?.predicted_status === 'Expected Closure (Predicted)';
      L.circleMarker([c.latitude, c.longitude], {
        radius: 7,
        color: '#070B16',
        weight: 2,
        fillColor: blocked ? '#FF4057' : '#00D6A0',
        fillOpacity: 1,
      })
        .bindTooltip(`${c.name} (${blocked ? 'CLOSED' : 'OPEN'})`)
        .addTo(map);
    }

    // White ambulance marker with cyan heading cone
    const ambIcon = L.divIcon({
      className: 'rc-nav-amb',
      html: `<div style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center;transform:rotate(${heading}deg)">
        <div style="position:absolute;top:-6px;width:0;height:0;border-left:10px solid transparent;border-right:10px solid transparent;border-bottom:18px solid rgba(34,211,238,0.45)"></div>
        <div style="width:22px;height:22px;border-radius:9999px;background:#FFFFFF;border:3px solid #06B6D4;box-shadow:0 0 18px rgba(34,211,238,0.85);display:flex;align-items:center;justify-content:center">
          <div style="width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:8px solid #0E7490"></div>
        </div>
      </div>`,
      iconSize: [40, 40],
      iconAnchor: [20, 20],
    });
    const ambMarker = L.marker(activePos, { icon: ambIcon, zIndexOffset: 900 }).addTo(map);
    ambMarkerRef.current = ambMarker;

    // Destination pin
    const destIcon = L.divIcon({
      className: 'rc-nav-dest',
      html: `<div style="background:#FF4057;color:#fff;font-weight:800;font-size:10px;padding:3px 7px;border-radius:9999px;border:2px solid #fff;white-space:nowrap">H</div>`,
      iconSize: [28, 24],
      iconAnchor: [14, 12],
    });
    L.marker(routeGeom[routeGeom.length - 1], { icon: destIcon }).addTo(map);

    map.on('dragstart', () => setFollow(false));
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      ambMarkerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, routeGeom]);

  // Smooth step progression along the route when not using live GPS
  useEffect(() => {
    if (!open || isLiveGps || routeGeom.length < 2) return;
    setStepIdx(0);
    const id = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= routeGeom.length - 1) return prev;
        return prev + 1;
      });
    }, 900);
    return () => window.clearInterval(id);
  }, [open, isLiveGps, routeGeom]);

  // Update ambulance marker & follow camera smoothly
  useEffect(() => {
    const map = mapRef.current;
    const marker = ambMarkerRef.current;
    if (!map || !marker) return;

    marker.setLatLng(activePos);
    const ambIcon = L.divIcon({
      className: 'rc-nav-amb',
      html: `<div style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center;transform:rotate(${heading}deg)">
        <div style="position:absolute;top:-6px;width:0;height:0;border-left:10px solid transparent;border-right:10px solid transparent;border-bottom:18px solid rgba(34,211,238,0.45)"></div>
        <div style="width:22px;height:22px;border-radius:9999px;background:#FFFFFF;border:3px solid #06B6D4;box-shadow:0 0 18px rgba(34,211,238,0.85);display:flex;align-items:center;justify-content:center">
          <div style="width:0;height:0;border-left:4px solid transparent;border-right:4px solid transparent;border-bottom:8px solid #0E7490"></div>
        </div>
      </div>`,
      iconSize: [40, 40],
      iconAnchor: [20, 20],
    });
    marker.setIcon(ambIcon);

    if (follow) {
      map.panTo(activePos, { animate: true, duration: 0.65, noMoveStart: true });
    }
  }, [activePos, heading, follow]);

  // Optional spoken turn instruction
  useEffect(() => {
    if (!open || !voiceOn || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(nextTurn.instruction);
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  }, [open, voiceOn, nextTurn.label, nextTurn.index, nextTurn.instruction]);

  if (!open) return null;

  const TurnIcon =
    nextTurn.maneuver === 'left'
      ? ArrowLeft
      : nextTurn.maneuver === 'slight-left'
      ? ArrowUpLeft
      : nextTurn.maneuver === 'right'
      ? ArrowRight
      : nextTurn.maneuver === 'slight-right'
      ? ArrowUpRight
      : nextTurn.maneuver === 'arrive'
      ? Flag
      : ArrowUp;

  return (
    <div className="fixed inset-0 z-[2000] bg-[#050A14] flex flex-col rc-nav-dark-tiles">
      {/* Full-Screen Dark-Blue Navigation Map (OpenStreetMap + Esri Fallback) */}
      <div ref={mapDivRef} className="w-full h-full" />

      {/* Loading / Tile Error Status Pill */}
      {(tilesLoading || tileError) && (
        <div className="absolute bottom-24 left-1/2 -translate-x-1/2 z-[2100] px-3 py-1.5 rounded-full bg-[#0B1E2D]/95 border border-[#1E293B] text-[11px] font-medium text-slate-200 shadow-lg whitespace-nowrap max-w-[92vw] truncate">
          {tileError ? (
            <span className="text-[#FFB020]">{tileError}</span>
          ) : (
            <span>Loading Meerut street map...</span>
          )}
        </div>
      )}

      {/* Top Floating Turn-by-Turn Instruction Card */}
      <div className="absolute top-3 inset-x-3 sm:left-4 sm:right-auto sm:w-[400px] z-[2100] rounded-2xl bg-[#0B1E2D]/95 border border-[#22D3EE]/35 shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-4 text-white backdrop-blur-md">
        <div className="flex items-start gap-3.5">
          <div className="w-14 h-14 rounded-xl bg-[#06B6D4]/20 border border-[#22D3EE]/50 flex items-center justify-center shrink-0">
            <TurnIcon className="w-9 h-9 text-[#22D3EE]" strokeWidth={2.5} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-2xl sm:text-3xl font-extrabold leading-none tracking-tight text-white">
              {formatDist(distToNextTurnM)}
            </div>
            <div className="text-sm font-bold tracking-wide text-[#22D3EE] mt-1">
              {nextTurn.label}
            </div>
            <p className="text-xs text-slate-300 mt-1 leading-snug line-clamp-2">
              {nextTurn.instruction}
            </p>
          </div>
        </div>
        <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1.5 text-[#00D6A0] font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            {routeResult?.reroute_recommended ? 'Bypassing Closed Crossing' : 'Route Clear of Blocked Gates'}
          </span>
          <span className="font-mono text-slate-400">
            {isLiveGps ? 'LIVE GPS' : 'SIM'}
          </span>
        </div>
      </div>

      {/* Right Floating Controls */}
      <div className="absolute right-3 bottom-28 z-[2100] flex flex-col gap-2.5">
        <button
          onClick={() => setVoiceOn((v) => !v)}
          className={`w-11 h-11 rounded-full border shadow-lg flex items-center justify-center cursor-pointer ${
            voiceOn
              ? 'bg-[#22D3EE] text-[#052630] border-[#22D3EE]'
              : 'bg-[#0B1E2D]/95 text-white border-[#1E293B]'
          }`}
          title={voiceOn ? 'Mute voice guidance' : 'Enable voice guidance'}
        >
          {voiceOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
        </button>
        <button
          onClick={() => {
            setFollow(true);
            mapRef.current?.flyTo(activePos, 16, { animate: true, duration: 0.6 });
          }}
          className={`w-11 h-11 rounded-full border shadow-lg flex items-center justify-center cursor-pointer ${
            follow
              ? 'bg-[#0B1E2D]/95 text-[#22D3EE] border-[#22D3EE]/50'
              : 'bg-[#22D3EE] text-[#052630] border-[#22D3EE]'
          }`}
          title="Re-center ambulance"
        >
          <Crosshair className="w-5 h-5" />
        </button>
      </div>

      {/* Bottom ETA & Exit Bar */}
      <div className="absolute bottom-3 inset-x-3 sm:left-4 sm:right-auto sm:w-[400px] z-[2100] rounded-2xl bg-[#0B1E2D]/95 border border-[#1E293B] shadow-2xl px-4 py-3 flex items-center justify-between gap-3 backdrop-blur-md">
        <div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#00D6A0]">{etaMins} min</span>
            <span className="text-xs text-slate-300">({formatDist(totalRemainingM)})</span>
          </div>
          <div className="text-[11px] text-slate-400">
            Arrive {arrivalTimeStr} • {destinationName}
          </div>
        </div>
        <button
          onClick={onExit}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#FF4057] hover:bg-[#E03248] text-white text-xs font-bold cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
          Exit
        </button>
      </div>
    </div>
  );
}

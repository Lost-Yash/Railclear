import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  LocateFixed,
  Map as MapIcon,
  Minimize2,
  Navigation,
  Play,
  Plus,
  Radio,
  RefreshCw,
  ShieldAlert,
  Siren,
  Square,
  Train,
} from 'lucide-react';
import {
  calculateRoute,
  createCrossing,
  fetchAmbulanceAlarms,
  fetchAmbulances,
  fetchCrossings,
  fetchDashboardSummary,
  fetchPredictions,
  fetchRouteHistory,
  fetchSections,
  fetchTrainFeedStatus,
  fetchTrains,
  getWebSocketUrl,
  sendAmbulanceAlarm,
  syncLiveTrains,
  syncOsmCrossings,
  triggerScenario,
  updateAmbulanceLocation,
  updateCrossingStatus,
  updateTrainDelay,
  verifyCrossing,
} from './api';
import { MeerutMap } from './components/MeerutMap';
import { LandingPage } from './components/landing/LandingPage';
import type { LiveStatusMetrics } from './components/landing/LiveStatusPreview';
import type {
  Ambulance,
  AmbulanceAlarm,
  Crossing,
  DashboardSummary,
  RailwaySection,
  RouteCalculateResponse,
  RouteHistoryItem,
  TrainInfo,
  TrainPrediction,
} from './types';

type Tab = 'ambulance' | 'map' | 'coordinator' | 'admin';

const MEERUT_HOSPITALS = [
  { name: 'LLRM Medical College, Garh Road', lat: 28.9606, lng: 77.7453 },
  { name: 'Subharti Hospital, NH-58 Bypass', lat: 28.9612, lng: 77.6378 },
  { name: 'Anand Hospital, Garh Road', lat: 28.9672, lng: 77.7346 },
  { name: 'PL Sharma District Hospital', lat: 28.9835, lng: 77.7061 },
];

function statusBadgeClass(status: string): string {
  if (status.includes('Closed') || status.includes('Expected Closure')) {
    return 'bg-red-500/20 text-red-300 border-red-500/40';
  }
  if (status.includes('Approaching')) {
    return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
  }
  if (status.includes('Stale') || status.includes('Unknown')) {
    return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
  }
  if (status.includes('Open') || status.includes('Clear')) {
    return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
  }
  return 'bg-slate-700/60 text-slate-300 border-slate-600';
}

export default function App() {
  const [viewMode, setViewMode] = useState<'landing' | 'app'>('landing');
  const [activeTab, setActiveTab] = useState<Tab>('ambulance');
  const [crossings, setCrossings] = useState<Crossing[]>([]);
  const [sections, setSections] = useState<RailwaySection[]>([]);
  const [predictions, setPredictions] = useState<TrainPrediction[]>([]);
  const [trains, setTrains] = useState<TrainInfo[]>([]);
  const [ambulances, setAmbulances] = useState<Ambulance[]>([]);
  const [alarms, setAlarms] = useState<AmbulanceAlarm[]>([]);
  const [activeAlarmBanner, setActiveAlarmBanner] = useState<AmbulanceAlarm | null>(null);
  const [alarmType, setAlarmType] = useState<string>('CRITICAL_CROSSING_DELAY');
  const [alarmNote, setAlarmNote] = useState<string>('Emergency ambulance approaching blocked crossing — requesting priority clearance');
  const [alarmSending, setAlarmSending] = useState(false);
  const [routeHistory, setRouteHistory] = useState<RouteHistoryItem[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);

  // Ambulance state
  const [activeAmbulanceId, setActiveAmbulanceId] = useState<string>('AMB-MRT-01');
  const [ambPos, setAmbPos] = useState<[number, number]>([28.948, 77.648]);
  const [isSimulatingDrive, setIsSimulatingDrive] = useState(false);
  const [isLiveGpsTracking, setIsLiveGpsTracking] = useState(false);
  const [gpsSource, setGpsSource] = useState<'Simulated GPS' | 'Browser GPS' | 'Live Browser GPS'>('Simulated GPS');
  const [gpsAccuracyM, setGpsAccuracyM] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsUpdatedAt, setGpsUpdatedAt] = useState<Date>(new Date());
  const [gpsTick, setGpsTick] = useState<number>(0);
  const lastRoutedPosRef = useRef<[number, number] | null>(null);
  const lastGpsPushAtRef = useRef<number>(0);
  const [selectedHospitalIdx, setSelectedHospitalIdx] = useState<number>(0);
  const [routeResult, setRouteResult] = useState<RouteCalculateResponse | null>(null);
  const [routingLoading, setRoutingLoading] = useState(false);
  const [mapClickMode, setMapClickMode] = useState<'none' | 'ambulance' | 'new_crossing'>('none');

  // Live WS feed
  const [wsConnected, setWsConnected] = useState(false);
  const [liveFeed, setLiveFeed] = useState<string[]>([]);

  // Admin new crossing form
  const [newCrossingName, setNewCrossingName] = useState('');
  const [newCrossingLat, setNewCrossingLat] = useState('28.9750');
  const [newCrossingLng, setNewCrossingLng] = useState('77.6780');
  const [newCrossingType, setNewCrossingType] = useState('level_crossing');
  const [feedMode, setFeedMode] = useState<string>('Sample Timetable / Push Ingest Ready');
  const [feedConfigured, setFeedConfigured] = useState(false);
  const [syncingOsm, setSyncingOsm] = useState(false);
  const [syncingTrains, setSyncingTrains] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const destination = MEERUT_HOSPITALS[selectedHospitalIdx];

  const loadAll = useCallback(async () => {
    try {
      const [c, s, p, d, t, ambs, rh, alms, feed] = await Promise.all([
        fetchCrossings(),
        fetchSections(),
        fetchPredictions(),
        fetchDashboardSummary(),
        fetchTrains(),
        fetchAmbulances(),
        fetchRouteHistory(),
        fetchAmbulanceAlarms(),
        fetchTrainFeedStatus(),
      ]);
      setCrossings(c);
      setSections(s);
      setPredictions(p);
      setSummary(d);
      setTrains(t);
      setAmbulances(ambs);
      setRouteHistory(rh);
      setAlarms(alms);
      setFeedMode(feed.mode);
      setFeedConfigured(feed.live_api_configured);
    } catch (err) {
      console.error('Failed to load RailClear data', err);
    }
  }, []);

  const handleCalculateRoute = useCallback(
    async (startLat = ambPos[0], startLng = ambPos[1], ambId = activeAmbulanceId) => {
      setRoutingLoading(true);
      try {
        const res = await calculateRoute({
          ambulance_id: ambId,
          start_lat: startLat,
          start_lng: startLng,
          dest_lat: destination.lat,
          dest_lng: destination.lng,
          dest_name: destination.name,
        });
        setRouteResult(res);
      } catch (err) {
        console.error(err);
        setToast('Failed to calculate route. Check backend connection.');
      } finally {
        setRoutingLoading(false);
      }
    },
    [ambPos, activeAmbulanceId, destination]
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    handleCalculateRoute(ambPos[0], ambPos[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHospitalIdx]);

  useEffect(() => {
    const ws = new WebSocket(getWebSocketUrl());

    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data);
        const line = `[${new Date().toLocaleTimeString()}] ${data.message || data.type}`;
        setLiveFeed((prev) => [line, ...prev].slice(0, 15));
        if (data.type === 'emergency_alarm') {
          setActiveAlarmBanner(data as AmbulanceAlarm);
        }
        loadAll();
      } catch {
        // ignore malformed event
      }
    };

    return () => ws.close();
  }, [loadAll]);

  useEffect(() => {
    if (!isSimulatingDrive || !routeResult) return;
    const activeGeom = (routeResult.recommended_route || routeResult.primary_route).geometry;
    if (!activeGeom || activeGeom.length < 2) {
      setIsSimulatingDrive(false);
      return;
    }

    let stepIdx = 0;
    const stepStride = Math.max(1, Math.floor(activeGeom.length / 18));
    const timer = window.setInterval(async () => {
      stepIdx = Math.min(activeGeom.length - 1, stepIdx + stepStride);
      const [lat, lng] = activeGeom[stepIdx];
      setAmbPos([lat, lng]);
      setGpsSource('Simulated GPS');
      setGpsUpdatedAt(new Date());
      await updateAmbulanceLocation({ ambulance_id: activeAmbulanceId, latitude: lat, longitude: lng });
      if (stepIdx >= activeGeom.length - 1) {
        setIsSimulatingDrive(false);
        setToast(`${activeAmbulanceId} arrived at ${destination.name}`);
      }
    }, 700);

    return () => window.clearInterval(timer);
  }, [isSimulatingDrive, routeResult, activeAmbulanceId, destination.name]);

  // Live GPS freshness ticker (updates "Xs ago" every second)
  useEffect(() => {
    const id = window.setInterval(() => setGpsTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Continuous browser Live GPS tracking (watchPosition) with auto-rerouting
  useEffect(() => {
    if (!isLiveGpsTracking) return;
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported by your browser.');
      setIsLiveGpsTracking(false);
      return;
    }

    setGpsError(null);
    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        const accuracy = Math.round(pos.coords.accuracy);

        setAmbPos([lat, lng]);
        setGpsAccuracyM(accuracy);
        setGpsSource('Live Browser GPS');
        setGpsUpdatedAt(new Date());
        setGpsError(null);

        const nowMs = Date.now();
        // Throttle backend GPS location pushes to max once every 3s
        if (nowMs - lastGpsPushAtRef.current >= 3000) {
          lastGpsPushAtRef.current = nowMs;
          updateAmbulanceLocation({
            ambulance_id: activeAmbulanceId,
            latitude: lat,
            longitude: lng,
            gps_status: 'active',
          }).catch(() => {});
        }

        // Auto-recalculate best crossing-aware route if moved > ~40m (0.00036 deg)
        const prev = lastRoutedPosRef.current;
        const movedEnough =
          !prev ||
          Math.abs(lat - prev[0]) > 0.00036 ||
          Math.abs(lng - prev[1]) > 0.00036;
        if (movedEnough) {
          lastRoutedPosRef.current = [lat, lng];
          handleCalculateRoute(lat, lng, activeAmbulanceId);
        }
      },
      (err) => {
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Enable GPS access in your browser.'
            : err.code === err.POSITION_UNAVAILABLE
            ? 'GPS signal unavailable. Check device location settings.'
            : 'GPS request timed out. Retrying...';
        setGpsError(msg);
        if (err.code === err.PERMISSION_DENIED) {
          setIsLiveGpsTracking(false);
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 10000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [isLiveGpsTracking, activeAmbulanceId, handleCalculateRoute]);

  const gpsAgeSec = useMemo(
    () => Math.max(0, Math.round((Date.now() - gpsUpdatedAt.getTime()) / 1000)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gpsUpdatedAt, gpsTick]
  );

  const handleSelectAmbulance = async (ambId: string) => {
    setIsSimulatingDrive(false);
    setActiveAmbulanceId(ambId);
    const found = ambulances.find((a) => a.ambulance_id === ambId);
    if (found) {
      setAmbPos([found.current_lat, found.current_lng]);
      setGpsUpdatedAt(new Date());
      await handleCalculateRoute(found.current_lat, found.current_lng, ambId);
    }
  };

  const handleTrainDelayChange = async (trainId: string, newDelay: number) => {
    await updateTrainDelay(trainId, newDelay);
    setToast(`Updated train delay to ${newDelay}m and recomputed predictions.`);
    await loadAll();
    await handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId);
  };

  const handleToggleCrossingActive = async (c: Crossing) => {
    const nextStatus = c.operational_status === 'active' ? 'inactive' : 'active';
    await updateCrossingStatus(c.crossing_id, nextStatus);
    setToast(`${c.name} marked ${nextStatus}.`);
    await loadAll();
    await handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId);
  };

  const handleSendEmergencyAlarm = async () => {
    setAlarmSending(true);
    try {
      const sent = await sendAmbulanceAlarm({
        ambulance_id: activeAmbulanceId,
        alarm_type: alarmType,
        message: alarmNote.trim() || 'Emergency ambulance requesting priority clearance',
        latitude: ambPos[0],
        longitude: ambPos[1],
      });
      setActiveAlarmBanner(sent);
      setToast(`EMERGENCY ALARM SENT by ${sent.callsign}`);
      await loadAll();
    } catch {
      setToast('Failed to send emergency alarm.');
    } finally {
      setAlarmSending(false);
    }
  };

  const handleToggleLiveGps = () => {
    if (!navigator.geolocation) {
      setToast('Geolocation is not supported by your browser.');
      return;
    }
    if (isLiveGpsTracking) {
      setIsLiveGpsTracking(false);
      setToast('Live GPS tracking stopped.');
    } else {
      setIsSimulatingDrive(false);
      lastRoutedPosRef.current = null;
      setGpsError(null);
      setIsLiveGpsTracking(true);
      setToast('Live GPS tracking enabled — route updates as you move.');
    }
  };

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      setToast('Geolocation is not supported by your browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setAmbPos([lat, lng]);
        setGpsAccuracyM(Math.round(pos.coords.accuracy));
        setGpsSource('Browser GPS');
        setGpsUpdatedAt(new Date());
        setGpsError(null);
        await updateAmbulanceLocation({ ambulance_id: activeAmbulanceId, latitude: lat, longitude: lng });
        await handleCalculateRoute(lat, lng, activeAmbulanceId);
      },
      () => setToast('Location permission denied; continuing with Simulated GPS.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleMapClick = async (lat: number, lng: number) => {
    if (mapClickMode === 'ambulance') {
      setIsLiveGpsTracking(false);
      setAmbPos([lat, lng]);
      setGpsSource('Simulated GPS');
      setGpsUpdatedAt(new Date());
      setMapClickMode('none');
      await updateAmbulanceLocation({ ambulance_id: activeAmbulanceId, latitude: lat, longitude: lng });
      await handleCalculateRoute(lat, lng, activeAmbulanceId);
    } else if (mapClickMode === 'new_crossing') {
      setNewCrossingLat(String(lat));
      setNewCrossingLng(String(lng));
      setMapClickMode('none');
    }
  };

  const handleScenario = async (scenario: 'approaching_train' | 'verified_closed' | 'stale_data' | 'reset') => {
    const res = await triggerScenario(scenario);
    setToast(res.message);
    await loadAll();
    await handleCalculateRoute(ambPos[0], ambPos[1]);
  };

  const handleSyncOsm = async () => {
    setSyncingOsm(true);
    try {
      const res = await syncOsmCrossings();
      setToast(res.message);
      await loadAll();
    } catch {
      setToast('Failed to sync OpenStreetMap crossings.');
    } finally {
      setSyncingOsm(false);
    }
  };

  const handleSyncLiveTrains = async () => {
    setSyncingTrains(true);
    try {
      const res = await syncLiveTrains();
      setToast(res.message);
      await loadAll();
      await handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId);
    } catch {
      setToast('Failed to sync live train API.');
    } finally {
      setSyncingTrains(false);
    }
  };

  const handleCreateCrossing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCrossingName.trim()) return;
    await createCrossing({
      name: newCrossingName.trim(),
      latitude: parseFloat(newCrossingLat),
      longitude: parseFloat(newCrossingLng),
      railway_section_id: 'SEC-DEL-SRE',
      adjacent_stations: 'Meerut City (MTC) – Meerut Cantt (MUT)',
      crossing_type: newCrossingType,
      verification_source: 'Admin Dashboard Entry',
    });
    setNewCrossingName('');
    setToast('Crossing registered and displayed on map.');
    await loadAll();
  };

  const handleVerify = async (crossingId: string, verifiedStatus: 'Verified Open' | 'Verified Closed' | 'Unverified') => {
    await verifyCrossing(crossingId, {
      verified_status: verifiedStatus,
      source: 'Authorized Railway Operator',
      verification_details: `Updated via Admin Dashboard at ${new Date().toLocaleTimeString()}`,
    });
    await loadAll();
    await handleCalculateRoute(ambPos[0], ambPos[1]);
  };

  const liveLandingMetrics: LiveStatusMetrics = useMemo(() => {
    const levelCrossings = crossings.filter((c) => c.crossing_type === 'level_crossing');
    if (levelCrossings.length === 0) {
      return {
        totalCrossings: 7,
        openCrossings: 5,
        closedCrossings: 1,
        approachingTrains: 2,
        lastUpdated: new Date().toLocaleTimeString(),
      };
    }
    const closedCount = levelCrossings.filter(
      (c) =>
        c.status?.verified_status === 'Verified Closed' ||
        c.status?.predicted_status === 'Expected Closure (Predicted)'
    ).length;
    const approachingCount = levelCrossings.filter(
      (c) => c.status?.predicted_status === 'Train Approaching (Predicted)'
    ).length;
    const openCount = Math.max(0, levelCrossings.length - closedCount - approachingCount);
    return {
      totalCrossings: levelCrossings.length,
      openCrossings: openCount,
      closedCrossings: closedCount,
      approachingTrains: predictions.filter((p) => !p.is_stale).length || approachingCount,
      lastUpdated: new Date().toLocaleTimeString(),
    };
  }, [crossings, predictions]);

  if (viewMode === 'landing') {
    return (
      <LandingPage
        metrics={liveLandingMetrics}
        onEnterApp={(tab) => {
          setActiveTab(tab);
          setViewMode('app');
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      {/* Top Header */}
      <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={() => setViewMode('landing')}
          className="flex items-center gap-3 text-left group cursor-pointer focus:outline-none"
          title="Back to RailClear Home"
        >
          <div className="h-9 w-9 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-white">
            RC
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight group-hover:text-slate-300 transition">RAILCLEAR</h1>
              <span className="text-xs px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                Meerut MVP
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Intelligent Railway Crossing Monitoring &amp; Emergency Ambulance Navigation
            </p>
          </div>
        </button>

        {/* Role Navigation */}
        <nav className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
          {(
            [
              ['ambulance', 'Ambulance Navigation', Navigation],
              ['map', 'Full Map', MapIcon],
              ['coordinator', 'Coordinator Monitor', Activity],
              ['admin', 'Admin & Demo Controls', ShieldAlert],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition ${
                activeTab === id ? 'bg-sky-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 text-xs">
          <span
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${
              wsConnected
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            <Radio className="w-3 h-3" />
            {wsConnected ? 'Live WS Connected' : 'WS Reconnecting'}
          </span>
        </div>
      </header>

      {/* Active Emergency Alarm Banner */}
      {activeAlarmBanner && (
        <div className="bg-red-600 text-white px-4 py-2 text-xs flex items-center justify-between gap-2 animate-pulse">
          <div className="flex items-center gap-2 font-semibold">
            <Siren className="w-4 h-4 shrink-0" />
            <span>
              EMERGENCY ALARM [{activeAlarmBanner.callsign} • {activeAlarmBanner.alarm_type}]:{' '}
              {activeAlarmBanner.message}
            </span>
          </div>
          <button
            onClick={() => setActiveAlarmBanner(null)}
            className="bg-red-900/70 hover:bg-red-950 px-2.5 py-1 rounded text-white font-semibold shrink-0"
          >
            Acknowledge &amp; Clear
          </button>
        </div>
      )}

      {/* Safety Advisory Banner */}
      <div className="bg-amber-950/50 border-b border-amber-500/30 px-4 py-1.5 text-xs text-amber-200 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>
            <strong>ADVISORY ONLY:</strong> RailClear distinguishes <em>Predicted</em> train windows from{' '}
            <em>Verified</em> gate states. Railway signals, barriers, and authorized railway instructions always take
            priority.
          </span>
        </div>
        {toast && (
          <button
            onClick={() => setToast(null)}
            className="bg-slate-900/80 border border-slate-700 px-2 py-0.5 rounded text-slate-200 shrink-0"
          >
            {toast} ×
          </button>
        )}
      </div>

      {/* Main Workspace */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
        {/* Role-Specific Content Pages (separate from dedicated Full Map page) */}
        {activeTab !== 'map' && (
        <section className="lg:col-span-12 max-w-5xl mx-auto w-full flex flex-col gap-4">
          {activeTab === 'ambulance' && (
            <>
              {/* Ambulance GPS & Destination Card */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Navigation className="w-4 h-4 text-red-400" />
                    <select
                      value={activeAmbulanceId}
                      onChange={(e) => handleSelectAmbulance(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-xs font-semibold text-slate-100"
                    >
                      {ambulances.length === 0 ? (
                        <option value="AMB-MRT-01">108-MEERUT-01</option>
                      ) : (
                        ambulances.map((a) => (
                          <option key={a.ambulance_id} value={a.ambulance_id}>
                            {a.callsign} ({a.driver_name || 'Unit'})
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <span
                    className={`text-xs px-2 py-0.5 rounded border ${
                      gpsError
                        ? 'bg-red-500/15 text-red-300 border-red-500/30'
                        : isLiveGpsTracking
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50 animate-pulse'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    }`}
                  >
                    {gpsError ? 'GPS Issue' : gpsSource} • {gpsAgeSec}s ago
                    {gpsAccuracyM !== null && !gpsError ? ` (±${gpsAccuracyM}m)` : ''}
                  </span>
                </div>

                {gpsError && (
                  <div className="text-xs bg-red-950/40 border border-red-500/40 text-red-200 rounded-lg px-2.5 py-1.5">
                    {gpsError}
                  </div>
                )}

                <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2">
                  <span>
                    Coords: {ambPos[0]}, {ambPos[1]}
                  </span>
                  <button
                    onClick={handleToggleLiveGps}
                    className={`px-2.5 py-1 rounded border font-semibold flex items-center gap-1 ${
                      isLiveGpsTracking
                        ? 'bg-emerald-600 text-white border-emerald-400 shadow shadow-emerald-900/40'
                        : 'bg-sky-600/20 hover:bg-sky-600/30 text-sky-200 border-sky-500/40'
                    }`}
                  >
                    <LocateFixed className={`w-3.5 h-3.5 ${isLiveGpsTracking ? 'animate-spin' : ''}`} />
                    {isLiveGpsTracking ? 'Live GPS ON (Stop)' : 'Start Live GPS'}
                  </button>
                  <button
                    onClick={handleUseBrowserGps}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700"
                  >
                    One-Time GPS
                  </button>
                  <button
                    onClick={() => {
                      setMapClickMode(mapClickMode === 'ambulance' ? 'none' : 'ambulance');
                      if (mapClickMode !== 'ambulance') setActiveTab('map');
                    }}
                    className={`px-2 py-1 rounded border ${
                      mapClickMode === 'ambulance'
                        ? 'bg-sky-600 text-white border-sky-400'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                    }`}
                  >
                    {mapClickMode === 'ambulance' ? 'Click Map Now...' : 'Move on Map'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Destination Hospital</label>
                  <select
                    value={selectedHospitalIdx}
                    onChange={(e) => setSelectedHospitalIdx(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100"
                  >
                    {MEERUT_HOSPITALS.map((h, i) => (
                      <option key={h.name} value={i}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId)}
                    disabled={routingLoading}
                    className="py-2.5 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 font-semibold text-xs flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${routingLoading ? 'animate-spin' : ''}`} />
                    {routingLoading ? 'Calculating...' : 'Recalculate Route'}
                  </button>
                  <button
                    onClick={() => setIsSimulatingDrive((v) => !v)}
                    disabled={!routeResult}
                    className={`py-2.5 px-3 rounded-lg font-semibold text-xs flex items-center justify-center gap-1.5 border ${
                      isSimulatingDrive
                        ? 'bg-red-600/20 text-red-300 border-red-500/40'
                        : 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/40'
                    }`}
                  >
                    {isSimulatingDrive ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {isSimulatingDrive ? 'Stop Drive' : 'Simulate Drive'}
                  </button>
                </div>
              </div>

              {/* Driver Emergency Alarm Card */}
              <div className="bg-red-950/30 border border-red-500/40 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-red-200 flex items-center gap-2">
                    <Siren className="w-4 h-4 text-red-400" />
                    Driver Emergency Alarm
                  </h2>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-red-500/20 text-red-200 border border-red-500/30">
                    Alerts Coordinator &amp; Map
                  </span>
                </div>
                <select
                  value={alarmType}
                  onChange={(e) => setAlarmType(e.target.value)}
                  className="w-full bg-slate-950 border border-red-500/30 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                >
                  <option value="CRITICAL_CROSSING_DELAY">Critical — Crossing Blocked / Gate Delay</option>
                  <option value="SOS_MEDICAL_EMERGENCY">SOS — Critical Patient Emergency</option>
                  <option value="PRIORITY_GATE_CLEARANCE">Request Priority Corridor Clearance</option>
                </select>
                <input
                  type="text"
                  value={alarmNote}
                  onChange={(e) => setAlarmNote(e.target.value)}
                  placeholder="Optional message for emergency coordinator..."
                  className="w-full bg-slate-950 border border-red-500/30 rounded-lg px-3 py-1.5 text-xs text-slate-100"
                />
                <button
                  onClick={handleSendEmergencyAlarm}
                  disabled={alarmSending}
                  className="w-full py-2.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-bold text-xs tracking-wide flex items-center justify-center gap-2 shadow-lg shadow-red-900/30"
                >
                  <BellRing className="w-4 h-4" />
                  {alarmSending ? 'SENDING EMERGENCY ALARM...' : 'SEND EMERGENCY ALARM'}
                </button>
              </div>

              {/* Route Recommendation & Alerts */}
              {routeResult && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">Route &amp; Rerouting Evaluation</h3>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full border ${
                        routeResult.reroute_recommended
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                      }`}
                    >
                      {routeResult.reroute_recommended ? 'Alternative Recommended' : 'Primary Route'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-200 bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                    {routeResult.recommendation_reason}
                  </p>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5">
                      <div className="text-slate-400">Primary Route</div>
                      <div className="text-base font-bold mt-0.5">
                        {Math.round(routeResult.primary_route.effective_duration_sec / 60)} min
                      </div>
                      <div className="text-slate-400">
                        {(routeResult.primary_route.distance_m / 1000).toFixed(1)} km •{' '}
                        {routeResult.primary_route.estimated_delay_sec > 0
                          ? `+${Math.round(routeResult.primary_route.estimated_delay_sec / 60)}m delay`
                          : 'No delay'}
                      </div>
                    </div>

                    {routeResult.recommended_route && (
                      <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-lg p-2.5">
                        <div className="text-emerald-300">Recommended Alternative</div>
                        <div className="text-base font-bold text-emerald-200 mt-0.5">
                          {Math.round(routeResult.recommended_route.effective_duration_sec / 60)} min
                        </div>
                        <div className="text-emerald-300/80">
                          {(routeResult.recommended_route.distance_m / 1000).toFixed(1)} km • Faster &amp; Clear
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Alerts */}
                  {routeResult.alerts.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Active Alerts</div>
                      {routeResult.alerts.map((a, idx) => (
                        <div
                          key={idx}
                          className={`p-2.5 rounded-lg border text-xs ${
                            a.severity === 'critical'
                              ? 'bg-red-950/40 border-red-500/40 text-red-200'
                              : a.severity === 'warning'
                              ? 'bg-purple-950/40 border-purple-500/40 text-purple-200'
                              : 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                          }`}
                        >
                          <div className="font-semibold">{a.title}</div>
                          <div className="opacity-90 mt-0.5">{a.message}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Crossings along primary route */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                      Crossings on Primary Route ({routeResult.primary_route.crossings_encountered.length})
                    </div>
                    {routeResult.primary_route.crossings_encountered.length === 0 ? (
                      <div className="text-xs text-slate-400">No active level crossings intersected on this route.</div>
                    ) : (
                      routeResult.primary_route.crossings_encountered.map((c) => (
                        <div key={c.crossing_id} className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-100">{c.name}</span>
                            <span className="text-slate-400">ETA {Math.round(c.eta_seconds / 60)}m</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            <span className={`px-2 py-0.5 rounded border text-[11px] ${statusBadgeClass(c.predicted_status)}`}>
                              Predicted: {c.predicted_status}
                            </span>
                            <span className={`px-2 py-0.5 rounded border text-[11px] ${statusBadgeClass(c.verified_status)}`}>
                              Verified: {c.verified_status}
                            </span>
                          </div>
                          <p className="text-slate-400 mt-1">{c.reason}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {activeTab === 'coordinator' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                  <div className="text-[11px] text-slate-400">Active Crossings</div>
                  <div className="text-lg font-bold mt-0.5">{summary?.active_level_crossings ?? 0}</div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                  <div className="text-[11px] text-slate-400">At-Risk / Closed</div>
                  <div className="text-lg font-bold text-amber-400 mt-0.5">{summary?.at_risk_crossings ?? 0}</div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                  <div className="text-[11px] text-slate-400">Delay Saved</div>
                  <div className="text-lg font-bold text-emerald-400 mt-0.5">
                    {Math.round((summary?.total_time_saved_sec ?? 0) / 60)}m
                  </div>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
                  <div className="text-[11px] text-slate-400">Verified Geo</div>
                  <div className="text-lg font-bold text-sky-400 mt-0.5">{summary?.verified_crossings_pct ?? 100}%</div>
                </div>
              </div>

              {/* Driver Emergency Alarms */}
              <div className="bg-slate-900 border border-red-500/30 rounded-xl p-4 space-y-2">
                <h2 className="text-sm font-semibold text-red-200 flex items-center gap-2">
                  <Siren className="w-4 h-4 text-red-400" />
                  Incoming Driver Emergency Alarms ({alarms.length})
                </h2>
                {alarms.length === 0 ? (
                  <p className="text-xs text-slate-400">No emergency alarms sent yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                    {alarms.slice(0, 5).map((al) => (
                      <div key={al.id} className="bg-red-950/30 border border-red-500/30 rounded-lg p-2">
                        <div className="flex justify-between font-semibold text-red-200">
                          <span>
                            {al.callsign} • {al.alarm_type}
                          </span>
                          <span className="text-[11px] text-red-300">
                            {new Date(al.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="text-slate-200 mt-0.5">{al.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Trains, Matching & Live Delay Simulator */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Train className="w-4 h-4 text-sky-400" />
                  Tracked Trains &amp; Crossing Matching
                </h2>
                {trains.map((t) => (
                  <div key={t.train_id} className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">
                        {t.train_number} {t.train_name}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        Delay: {t.delay_minutes >= 0 ? `+${t.delay_minutes}m` : `${t.delay_minutes}m`}
                      </span>
                    </div>
                    <div className="text-slate-400">
                      {t.direction} • Matched to {t.matched_crossings.length} crossings
                    </div>
                    <div className="flex gap-1.5 pt-0.5">
                      <button
                        onClick={() => handleTrainDelayChange(t.train_id, t.delay_minutes + 5)}
                        className="px-2 py-1 rounded bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30"
                      >
                        +5m Delay
                      </button>
                      <button
                        onClick={() => handleTrainDelayChange(t.train_id, Math.max(0, t.delay_minutes - 5))}
                        className="px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30"
                      >
                        -5m Earlier
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Approaching Trains & Predictions */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Train className="w-4 h-4 text-amber-400" />
                  Approaching Trains &amp; Predicted Closures
                </h2>
                {predictions.map((p) => (
                  <div key={p.prediction_id} className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span>
                        {p.train_number} {p.train_name}
                      </span>
                      <span className={p.is_stale ? 'text-purple-400' : 'text-amber-300'}>
                        {p.is_stale ? 'STALE DATA' : `${Math.round(p.confidence * 100)}% conf`}
                      </span>
                    </div>
                    <div className="text-slate-400 mt-0.5">{p.crossing_name}</div>
                    <div className="flex items-center gap-1 text-slate-300 mt-1">
                      <Clock className="w-3 h-3" />
                      Arrival: {new Date(p.estimated_arrival).toLocaleTimeString()} • Clearance:{' '}
                      {new Date(p.estimated_clearance).toLocaleTimeString()}
                    </div>
                  </div>
                ))}
              </div>

              {/* Route History */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
                <h2 className="text-sm font-semibold">Recent Route Recommendations ({routeHistory.length})</h2>
                <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                  {routeHistory.slice(0, 6).map((rh) => (
                    <div key={rh.route_id} className="bg-slate-950 p-2 rounded border border-slate-800">
                      <div className="flex justify-between font-medium">
                        <span>{rh.ambulance_id}</span>
                        <span className="text-emerald-400">
                          {rh.time_saved_sec > 0 ? `Saved ${Math.round(rh.time_saved_sec / 60)}m` : 'Clear'}
                        </span>
                      </div>
                      <div className="text-slate-400 mt-0.5">{rh.recommendation_reason}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Live WebSocket Event Feed */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
                <h2 className="text-sm font-semibold">Live Event Stream</h2>
                {liveFeed.length === 0 ? (
                  <p className="text-xs text-slate-400">Listening for live crossing, GPS, and reroute events...</p>
                ) : (
                  <div className="space-y-1 max-h-48 overflow-y-auto text-xs font-mono text-slate-300">
                    {liveFeed.map((item, idx) => (
                      <div key={idx} className="bg-slate-950 px-2 py-1 rounded border border-slate-800">
                        {item}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'admin' && (
            <>
              {/* Real Data Connectors (OSM + Live Train API) */}
              <div className="bg-slate-900 border border-sky-500/30 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-sky-200">Real Data Connectors</h2>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded border ${
                      feedConfigured
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                    }`}
                  >
                    {feedMode}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Import real Meerut level crossings from OpenStreetMap Overpass API, or sync authorized live train
                  data (configure keys in <code className="text-slate-300">backend/.env</code>).
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <button
                    onClick={handleSyncOsm}
                    disabled={syncingOsm}
                    className="py-2 px-3 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 disabled:opacity-50 text-sky-200 border border-sky-500/40 font-medium"
                  >
                    {syncingOsm ? 'Syncing OSM...' : 'Sync Meerut OSM Crossings'}
                  </button>
                  <button
                    onClick={handleSyncLiveTrains}
                    disabled={syncingTrains}
                    className="py-2 px-3 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-50 text-emerald-200 border border-emerald-500/40 font-medium"
                  >
                    {syncingTrains ? 'Syncing Trains...' : 'Sync Live Train API'}
                  </button>
                </div>
              </div>

              {/* Demo Scenario Controls */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                <h2 className="text-sm font-semibold">MVP Demo Scenario Controls</h2>
                <p className="text-xs text-slate-400">
                  Simulate live railway events to test predictions, verified operator overrides, and stale-data safety.
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    onClick={() => handleScenario('approaching_train')}
                    className="py-2 px-3 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 text-amber-200 border border-amber-500/40 font-medium"
                  >
                    Trigger Approaching Train
                  </button>
                  <button
                    onClick={() => handleScenario('verified_closed')}
                    className="py-2 px-3 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-200 border border-red-500/40 font-medium"
                  >
                    Verify Gate Closed (LC-30)
                  </button>
                  <button
                    onClick={() => handleScenario('stale_data')}
                    className="py-2 px-3 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 text-purple-200 border border-purple-500/40 font-medium"
                  >
                    Simulate Stale Feed
                  </button>
                  <button
                    onClick={() => handleScenario('reset')}
                    className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium"
                  >
                    Reset Demo State
                  </button>
                </div>
              </div>

              {/* Register New Crossing */}
              <form onSubmit={handleCreateCrossing} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <Plus className="w-4 h-4 text-sky-400" />
                    Register Meerut Crossing
                  </h2>
                  <button
                    type="button"
                    onClick={() => setMapClickMode(mapClickMode === 'new_crossing' ? 'none' : 'new_crossing')}
                    className="text-xs px-2 py-1 rounded bg-slate-800 border border-slate-700 text-slate-200"
                  >
                    {mapClickMode === 'new_crossing' ? 'Click Map...' : 'Pick Coords on Map'}
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="Crossing Name (e.g., Sakoti Level Crossing)"
                  value={newCrossingName}
                  onChange={(e) => setNewCrossingName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs"
                  required
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={newCrossingLat}
                    onChange={(e) => setNewCrossingLat(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs"
                    placeholder="Lat"
                  />
                  <input
                    type="text"
                    value={newCrossingLng}
                    onChange={(e) => setNewCrossingLng(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs"
                    placeholder="Lng"
                  />
                  <select
                    value={newCrossingType}
                    onChange={(e) => setNewCrossingType(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs"
                  >
                    <option value="level_crossing">Level Crossing</option>
                    <option value="overbridge">Overbridge</option>
                    <option value="underpass">Underpass</option>
                  </select>
                </div>
                <button type="submit" className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold">
                  Add Crossing to Database
                </button>
              </form>

              {/* Crossing Verification Inventory */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <h2 className="text-sm font-semibold">Crossing Inventory &amp; Operator Verification</h2>
                <div className="space-y-2">
                  {crossings.map((c) => (
                    <div key={c.crossing_id} className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{c.name}</span>
                        <span className="text-[11px] text-slate-400">{c.crossing_id}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <span className={`px-2 py-0.5 rounded border text-[11px] ${statusBadgeClass(c.status?.predicted_status || 'Unknown')}`}>
                          Pred: {c.status?.predicted_status || 'Unknown'}
                        </span>
                        <span className={`px-2 py-0.5 rounded border text-[11px] ${statusBadgeClass(c.status?.verified_status || 'Unverified')}`}>
                          Ver: {c.status?.verified_status || 'Unverified'}
                        </span>
                      </div>
                      {c.crossing_type === 'level_crossing' && (
                        <div className="flex gap-1.5 pt-1">
                          <button
                            onClick={() => handleVerify(c.crossing_id, 'Verified Open')}
                            className="px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30"
                          >
                            Verify Open
                          </button>
                          <button
                            onClick={() => handleVerify(c.crossing_id, 'Verified Closed')}
                            className="px-2 py-1 rounded bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/30"
                          >
                            Verify Closed
                          </button>
                          <button
                            onClick={() => handleVerify(c.crossing_id, 'Unverified')}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                          >
                            Clear Verification
                          </button>
                          <button
                            onClick={() => handleToggleCrossingActive(c)}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 ml-auto"
                          >
                            {c.operational_status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Audit Trail */}
              {summary && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Audit Trail (SHA-256 Hash Chain)
                  </h2>
                  <div className="text-xs text-slate-400">Source Health: {summary.data_source_health}</div>
                  <div className="space-y-1 max-h-40 overflow-y-auto text-[11px] font-mono">
                    {summary.recent_audit_events.map((ev) => (
                      <div key={ev.id} className="bg-slate-950 p-2 rounded border border-slate-800 flex justify-between">
                        <span>
                          {ev.event_type} ({ev.entity_id})
                        </span>
                        <span className="text-slate-500">{ev.record_hash}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
        )}

        {/* Dedicated Full-Screen Map Page */}
        {activeTab === 'map' && (
        <section className="lg:col-span-12 flex flex-col gap-2 min-h-[540px] lg:h-[calc(100vh-130px)]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-900 border border-slate-800 rounded-xl px-3 py-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-medium text-slate-200">Meerut Live Map — Full Page View</span>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={activeAmbulanceId}
                  onChange={(e) => handleSelectAmbulance(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-[11px] font-medium text-slate-100"
                >
                  {ambulances.length === 0 ? (
                    <option value="AMB-MRT-01">108-MEERUT-01</option>
                  ) : (
                    ambulances.map((a) => (
                      <option key={a.ambulance_id} value={a.ambulance_id}>
                        {a.callsign}
                      </option>
                    ))
                  )}
                </select>
                <select
                  value={selectedHospitalIdx}
                  onChange={(e) => setSelectedHospitalIdx(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-[11px] text-slate-100"
                >
                  {MEERUT_HOSPITALS.map((h, i) => (
                    <option key={h.name} value={i}>
                      {h.name}
                    </option>
                  ))}
                </select>
                <button
                  onClick={handleToggleLiveGps}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border ${
                    isLiveGpsTracking
                      ? 'bg-emerald-600 text-white border-emerald-400'
                      : 'bg-sky-600/20 hover:bg-sky-600/30 text-sky-200 border-sky-500/40'
                  }`}
                >
                  <LocateFixed className="w-3 h-3" />
                  {isLiveGpsTracking ? 'GPS Live' : 'Live GPS'}
                </button>
                <button
                  onClick={() => handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId)}
                  disabled={routingLoading}
                  className="px-2.5 py-1 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${routingLoading ? 'animate-spin' : ''}`} />
                  Route
                </button>
                <button
                  onClick={() => setIsSimulatingDrive((v) => !v)}
                  disabled={!routeResult}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border ${
                    isSimulatingDrive
                      ? 'bg-red-600/20 text-red-300 border-red-500/40'
                      : 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/40'
                  }`}
                >
                  {isSimulatingDrive ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  {isSimulatingDrive ? 'Stop' : 'Drive'}
                </button>
                <button
                  onClick={handleSendEmergencyAlarm}
                  disabled={alarmSending}
                  className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white text-[11px] font-bold flex items-center gap-1"
                >
                  <Siren className="w-3 h-3" />
                  Alarm
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Clear / Open
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Train Approaching
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" /> Closure / Closed
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-500 inline-block" /> Stale / Unknown
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" /> Overbridge
              </span>
              <button
                onClick={() => setActiveTab('ambulance')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700"
                title="Back to Ambulance Navigation"
              >
                <Minimize2 className="w-3 h-3" />
                Back
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-[440px]">
            <MeerutMap
              crossings={crossings}
              sections={sections}
              ambulances={ambulances}
              activeAmbulanceId={activeAmbulanceId}
              ambulancePos={ambPos}
              destinationPos={[destination.lat, destination.lng]}
              destinationName={destination.name}
              routeResult={routeResult}
              alarmActive={Boolean(activeAlarmBanner)}
              isDriving={isSimulatingDrive || isLiveGpsTracking}
              onMapClick={mapClickMode !== 'none' ? handleMapClick : undefined}
            />
          </div>
        </section>
        )}
      </main>
    </div>
  );
}

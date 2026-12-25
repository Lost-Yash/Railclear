import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  LocateFixed,
  Lock,
  LogOut,
  Map as MapIcon,
  MapPin,
  Minimize2,
  Navigation,
  Play,
  Plus,
  RefreshCw,
  Siren,
  Square,
  Train,
  User,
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
import { DriveSheet } from './components/DriveSheet';
import { NavigationOverlay } from './components/NavigationOverlay';
import { FatakStatusPanel, getFatakCounts } from './components/FatakStatusPanel';
import { RoutePlannerPanel, reverseGeocode, type RoutePlace } from './components/RoutePlannerPanel';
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
  { name: 'Nutema Hospital, Garh Road', lat: 28.9651, lng: 77.7385 },
  { name: 'Lokpriya Hospital, Samrat Palace', lat: 28.9628, lng: 77.7215 },
  { name: 'KMC Hospital, Baghpat Road', lat: 28.9675, lng: 77.6592 },
  { name: 'Santosh Hospital, Modipuram', lat: 29.0642, lng: 77.7018 },
];

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function statusBadgeClass(status: string): string {
  if (status.includes('Closed') || status.includes('Expected Closure')) {
    return 'bg-[#FF4057]/15 text-[#FF7A8A] border-[#5F1D2B]';
  }
  if (status.includes('Approaching')) {
    return 'bg-[#FFB020]/15 text-[#FFB020] border-[#6B4E16]';
  }
  if (status.includes('Stale') || status.includes('Unknown')) {
    return 'bg-[#1E293B] text-[#D4D4D8] border-[#3F3F46]';
  }
  if (status.includes('Open') || status.includes('Clear')) {
    return 'bg-[#00D6A0]/15 text-[#00D6A0] border-[#0B3A33]';
  }
  return 'bg-[#1E293B] text-[#94A3B8] border-[#3F3F46]';
}

export default function App() {
  const [viewMode, setViewMode] = useState<'landing' | 'app'>('landing');
  const [activeTab, setActiveTab] = useState<Tab>('map');
  const [driverAuthed, setDriverAuthed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem('rc_driver_authed') === '1';
    } catch {
      return false;
    }
  });
  const [adminAuthed, setAdminAuthed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem('rc_admin_authed') === '1';
    } catch {
      return false;
    }
  });
  const [driverPinInput, setDriverPinInput] = useState('');
  const [adminPassInput, setAdminPassInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<Date>(new Date());
  const [showNotifMenu, setShowNotifMenu] = useState(false);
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
  const lastRoutedAtRef = useRef<number>(0);
  const handleCalculateRouteRef = useRef<
    (startLat?: number, startLng?: number, ambId?: string, destOverride?: { name: string; lat: number; lng: number }) => Promise<void>
  >(async () => {});
  const [selectedHospitalIdx, setSelectedHospitalIdx] = useState<number>(0);
  const [customDest, setCustomDest] = useState<{ name: string; lat: number; lng: number } | null>(null);
  const [plannerOpen, setPlannerOpen] = useState<boolean>(true);
  const [driveSheetOpen, setDriveSheetOpen] = useState<boolean>(false);
  const [navModeOpen, setNavModeOpen] = useState<boolean>(false);
  const [fatakPanelOpen, setFatakPanelOpen] = useState<boolean>(false);
  const [plannerActiveField, setPlannerActiveField] = useState<'start' | 'dest'>('start');
  const [startLabelOverride, setStartLabelOverride] = useState<string | null>(null);
  const [destLabelOverride, setDestLabelOverride] = useState<string | null>(null);
  const lastGeocodedPosRef = useRef<[number, number] | null>(null);
  const [routeResult, setRouteResult] = useState<RouteCalculateResponse | null>(null);
  const [routingLoading, setRoutingLoading] = useState(false);
  const [mapClickMode, setMapClickMode] = useState<'none' | 'ambulance' | 'new_crossing'>('none');

  // 15-second "Simulate Crossing Trap" demo state
  const [trapPhase, setTrapPhase] = useState<'idle' | 'warning' | 'rerouted' | 'done'>('idle');
  const [trapCountdownSec, setTrapCountdownSec] = useState<number>(135); // 02:15
  const trapTimersRef = useRef<number[]>([]);
  const [crossingAlertOverride, setCrossingAlertOverride] = useState<{
    crossingId: string;
    state: 'open' | 'warning' | 'closed';
    countdownLabel?: string;
  } | null>(null);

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

  const destination = customDest ?? MEERUT_HOSPITALS[selectedHospitalIdx];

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
      setLastSyncAt(new Date());
    } catch (err) {
      console.error('Failed to load RailClear data', err);
    }
  }, []);

  const handleCalculateRoute = useCallback(
    async (
      startLat = ambPos[0],
      startLng = ambPos[1],
      ambId = activeAmbulanceId,
      destOverride?: { name: string; lat: number; lng: number }
    ) => {
      const targetDest = destOverride ?? destination;
      setRoutingLoading(true);
      try {
        const res = await calculateRoute({
          ambulance_id: ambId,
          start_lat: startLat,
          start_lng: startLng,
          dest_lat: targetDest.lat,
          dest_lng: targetDest.lng,
          dest_name: targetDest.name,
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

  // Keep ref in sync so watchPosition never restarts on every GPS update (fixes live GPS glitch)
  useEffect(() => {
    handleCalculateRouteRef.current = handleCalculateRoute;
  }, [handleCalculateRoute]);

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

        // Reverse-geocode live GPS position into a readable address if moved > ~150m
        const lastGeo = lastGeocodedPosRef.current;
        if (!lastGeo || Math.abs(lat - lastGeo[0]) > 0.0014 || Math.abs(lng - lastGeo[1]) > 0.0014) {
          lastGeocodedPosRef.current = [lat, lng];
          reverseGeocode(lat, lng).then((place) => {
            setStartLabelOverride(place.name);
          });
        }

        // Auto-recalculate best crossing-aware route if moved > ~60m (0.00055 deg) and at least 6s elapsed
        const prev = lastRoutedPosRef.current;
        const movedEnough =
          !prev ||
          Math.abs(lat - prev[0]) > 0.00055 ||
          Math.abs(lng - prev[1]) > 0.00055;
        if (movedEnough && nowMs - lastRoutedAtRef.current >= 6000) {
          lastRoutedPosRef.current = [lat, lng];
          lastRoutedAtRef.current = nowMs;
          handleCalculateRouteRef.current(lat, lng, activeAmbulanceId);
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
        maximumAge: 4000,
        timeout: 15000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [isLiveGpsTracking, activeAmbulanceId]);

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

  const stopTrapTimers = () => {
    trapTimersRef.current.forEach((id) => window.clearTimeout(id));
    trapTimersRef.current = [];
  };

  useEffect(() => {
    return () => stopTrapTimers();
  }, []);

  // Countdown tick during WARNING phase of Crossing Trap demo
  useEffect(() => {
    if (trapPhase !== 'warning') return;
    const id = window.setInterval(() => {
      setTrapCountdownSec((prev) => {
        const next = Math.max(0, prev - 1);
        const mm = String(Math.floor(next / 60)).padStart(2, '0');
        const ss = String(next % 60).padStart(2, '0');
        setCrossingAlertOverride({
          crossingId: 'LC-MRT-03',
          state: 'warning',
          countdownLabel: `${mm}:${ss}`,
        });
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [trapPhase]);

  const handleSimulateCrossingTrap = async () => {
    stopTrapTimers();
    setIsLiveGpsTracking(false);
    setIsSimulatingDrive(false);

    // Phase 0: Start ambulance approaching Baghpat Road Crossing (LC-MRT-03) on direct route
    const startPt: [number, number] = [28.948, 77.648];
    const warnPt: [number, number] = [28.951, 77.657];
    const bypassPt1: [number, number] = [28.969, 77.674]; // Delhi Road Flyover (ROB-MRT-01)
    const bypassPt2: [number, number] = [28.966, 77.708];
    const endPt: [number, number] = [destination.lat, destination.lng];

    setAmbPos(startPt);
    setStartLabelOverride('Partapur Approach Rd');
    setGpsSource('Simulated GPS');
    setGpsUpdatedAt(new Date());
    setTrapCountdownSec(135); // 02:15
    setTrapPhase('warning');
    setCrossingAlertOverride({
      crossingId: 'LC-MRT-03',
      state: 'warning',
      countdownLabel: '02:15',
    });

    // Try real backend calculation; fall back seamlessly if offline
    handleCalculateRoute(startPt[0], startPt[1], activeAmbulanceId).catch(() => {});
    setRouteResult((prev) => {
      if (prev && prev.recommended_route) return prev;
      return {
        ambulance_id: activeAmbulanceId,
        primary_route: {
          geometry: [startPt, warnPt, [28.954, 77.6665], [28.956, 77.705], endPt],
          distance_m: 9800,
          duration_sec: 1080,
          estimated_delay_sec: 660,
          effective_duration_sec: 1740,
          is_osrm: false,
          crossings_encountered: [
            {
              crossing_id: 'LC-MRT-03',
              name: 'Baghpat Road Crossing (LC-30)',
              latitude: 28.954,
              longitude: 77.6665,
              predicted_status: 'Expected Closure (Predicted)',
              verified_status: 'Verified Closed',
              eta_seconds: 180,
              risk_level: 'high',
              reason: '12017 Dehradun Shatabdi crossing window overlaps ambulance ETA (~11m delay).',
            },
          ],
        },
        recommended_route: {
          geometry: [startPt, [28.956, 77.658], bypassPt1, bypassPt2, endPt],
          distance_m: 11200,
          duration_sec: 1200,
          estimated_delay_sec: 0,
          effective_duration_sec: 1200,
          is_osrm: false,
          crossings_encountered: [],
        },
        reroute_recommended: true,
        recommendation_reason:
          'Baghpat Road Crossing (LC-30) CLOSED — Safe bypass via Delhi Road Flyover saves 9 mins.',
        alerts: [
          {
            severity: 'critical',
            label: 'VERIFIED',
            crossing_id: 'LC-MRT-03',
            title: 'LC-30 CLOSED — Rerouted via Flyover',
            message: 'RailClear switched to the safe overpass bypass saving ~9 mins.',
          },
        ],
        advisory_notice: 'ADVISORY ONLY: Follow railway signals and barriers.',
      };
    });

    // Step 1 (t=2s): Ambulance moves toward LC-MRT-03 along direct route
    trapTimersRef.current.push(
      window.setTimeout(() => {
        setAmbPos(warnPt);
        setGpsUpdatedAt(new Date());
      }, 2000)
    );

    // Step 2 (t=4.5s): Crossing gate flips to CLOSED (Red) & UI flashes TRAPPED / REROUTED
    trapTimersRef.current.push(
      window.setTimeout(() => {
        setTrapPhase('rerouted');
        setCrossingAlertOverride({
          crossingId: 'LC-MRT-03',
          state: 'closed',
        });
        setToast('LC-30 CLOSED — Ambulance automatically rerouted via Delhi Road Flyover (Saves 9 mins)!');
      }, 4500)
    );

    // Step 3 (t=7.5s): Ambulance smoothly moves onto RailClear Safe Bypass Route
    trapTimersRef.current.push(
      window.setTimeout(() => {
        setAmbPos([28.956, 77.658]);
        setGpsUpdatedAt(new Date());
      }, 7500)
    );

    // Step 4 (t=10.5s): Crossing the Delhi Road Flyover safely above tracks
    trapTimersRef.current.push(
      window.setTimeout(() => {
        setAmbPos(bypassPt1);
        setGpsUpdatedAt(new Date());
      }, 10500)
    );

    // Step 5 (t=13s): Continuing along clear corridor
    trapTimersRef.current.push(
      window.setTimeout(() => {
        setAmbPos(bypassPt2);
        setGpsUpdatedAt(new Date());
      }, 13000)
    );

    // Step 6 (t=15s): Complete demo sequence at hospital corridor
    trapTimersRef.current.push(
      window.setTimeout(() => {
        setTrapPhase('done');
        setAmbPos(endPt);
        setGpsUpdatedAt(new Date());
        setToast('Safe Route complete — Bypassed closed LC-30 and saved 9 mins.');
      }, 15000)
    );
  };

  const handleSelectNearestHospital = async () => {
    let nearestIdx = 0;
    let bestKm = Infinity;
    MEERUT_HOSPITALS.forEach((h, idx) => {
      const km = haversineKm(ambPos[0], ambPos[1], h.lat, h.lng);
      if (km < bestKm) {
        bestKm = km;
        nearestIdx = idx;
      }
    });
    const nearest = MEERUT_HOSPITALS[nearestIdx];
    setCustomDest(null);
    setDestLabelOverride(nearest.name);
    setSelectedHospitalIdx(nearestIdx);
    setToast(`Nearest Hospital: ${nearest.name} (${bestKm.toFixed(1)} km away)`);
    await handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId, nearest);
  };

  const handleSelectHospitalPoint = async (hospital: { name: string; lat: number; lng: number }) => {
    const idx = MEERUT_HOSPITALS.findIndex((h) => h.name === hospital.name);
    setCustomDest(null);
    setDestLabelOverride(hospital.name);
    if (idx >= 0) setSelectedHospitalIdx(idx);
    await handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId, hospital);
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

  const handlePlannerSelectStart = async (place: RoutePlace) => {
    setIsLiveGpsTracking(false);
    setAmbPos([place.lat, place.lng]);
    setStartLabelOverride(place.name);
    setGpsSource('Simulated GPS');
    setGpsUpdatedAt(new Date());
    await updateAmbulanceLocation({ ambulance_id: activeAmbulanceId, latitude: place.lat, longitude: place.lng });
    await handleCalculateRoute(place.lat, place.lng, activeAmbulanceId);
  };

  const handlePlannerSelectDest = async (place: RoutePlace) => {
    const nextDest = { name: place.name, lat: place.lat, lng: place.lng };
    setCustomDest(nextDest);
    setDestLabelOverride(place.name);
    await handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId, nextDest);
  };

  const handleSwapLocations = async () => {
    setIsLiveGpsTracking(false);
    const newStart: [number, number] = [destination.lat, destination.lng];
    const newDest = { name: startLabelOverride || `${ambPos[0].toFixed(4)}, ${ambPos[1].toFixed(4)}`, lat: ambPos[0], lng: ambPos[1] };
    setAmbPos(newStart);
    setCustomDest(newDest);
    setStartLabelOverride(destination.name);
    setDestLabelOverride(newDest.name);
    setGpsUpdatedAt(new Date());
    await updateAmbulanceLocation({ ambulance_id: activeAmbulanceId, latitude: newStart[0], longitude: newStart[1] });
    await handleCalculateRoute(newStart[0], newStart[1], activeAmbulanceId, newDest);
  };

  const handleMapClick = async (lat: number, lng: number) => {
    if (mapClickMode === 'new_crossing') {
      setNewCrossingLat(String(lat));
      setNewCrossingLng(String(lng));
      setMapClickMode('none');
      return;
    }

    if (mapClickMode === 'ambulance' || (activeTab === 'map' && plannerActiveField === 'start')) {
      setIsLiveGpsTracking(false);
      setAmbPos([lat, lng]);
      setGpsSource('Simulated GPS');
      setGpsUpdatedAt(new Date());
      setMapClickMode('none');
      const place = await reverseGeocode(lat, lng);
      setStartLabelOverride(place.name);
      await updateAmbulanceLocation({ ambulance_id: activeAmbulanceId, latitude: lat, longitude: lng });
      await handleCalculateRoute(lat, lng, activeAmbulanceId);
      return;
    }

    if (activeTab === 'map' && plannerActiveField === 'dest') {
      const place = await reverseGeocode(lat, lng);
      const nextDest = { name: place.name, lat, lng };
      setCustomDest(nextDest);
      setDestLabelOverride(place.name);
      await handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId, nextDest);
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
    <div className="min-h-screen flex flex-col bg-[#070B16] text-[#F8FAFC] overflow-x-hidden">
      {/* Command Centre Navigation Bar */}
      <header className="sticky top-0 z-[1100] border-b border-[#1E293B] bg-[#0B1220]/95 backdrop-blur-md px-3 sm:px-4 py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2">
        {/* Left: Brand Logo */}
        <button
          onClick={() => setViewMode('landing')}
          className="flex items-center gap-2 text-left group cursor-pointer focus:outline-none shrink-0"
          title="Back to RailClear Home"
        >
          <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-lg bg-[#101A2C] border border-[#1E293B] flex items-center justify-center shadow-[0_0_16px_rgba(0,214,160,0.15)]">
            <svg viewBox="0 0 28 28" className="w-5 h-5" fill="none" aria-hidden="true">
              <path d="M5 22L10 6H18L23 22" stroke="#00D6A0" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M8 15H20M6.5 19H21.5M9.5 11H18.5" stroke="#94A3B8" strokeWidth="1.8" strokeLinecap="round" />
              <circle cx="14" cy="4" r="1.5" fill="#299CFF" />
            </svg>
          </div>
          <div>
            <div className="text-xs sm:text-sm font-bold tracking-[0.08em] text-[#F8FAFC] leading-none group-hover:text-[#00D6A0] transition">
              RAILCLEAR
            </div>
            <div className="hidden sm:block text-[9px] font-semibold tracking-[0.16em] text-[#94A3B8] mt-1">
              EMERGENCY INTELLIGENCE
            </div>
          </div>
        </button>

        {/* Clean 3-Tab Role Navigation: Public (Open), Ambulance (Protected), Admin (Protected) */}
        <nav className="order-3 lg:order-2 w-full lg:w-auto grid grid-cols-3 lg:flex items-center gap-1 bg-[#070B16] p-1 rounded-xl border border-[#1E293B]">
          {(
            [
              ['map', 'Public', MapIcon, false],
              ['ambulance', 'Ambulance', Siren, !driverAuthed],
              ['admin', 'Admin', Activity, !adminAuthed],
            ] as const
          ).map(([tab, label, Icon, isLocked]) => {
            const active = activeTab === tab || (tab === 'admin' && activeTab === 'coordinator');
            return (
              <button
                key={tab}
                onClick={() => {
                  setAuthError(null);
                  setActiveTab(tab);
                }}
                className={`flex items-center justify-center gap-1.5 px-3 sm:px-5 py-2 rounded-lg text-xs font-bold tracking-wide transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#00D6A0] text-[#052E24] shadow-[0_0_20px_rgba(0,214,160,0.3)]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#101A2C]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {label}
                {isLocked && <Lock className="w-3 h-3 opacity-75 shrink-0" />}
              </button>
            );
          })}
        </nav>

        {/* Right: Live Indicator, Notifications, Profile */}
        <div className="order-2 lg:order-3 flex items-center gap-2 text-xs relative shrink-0">
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium ${
              wsConnected
                ? 'bg-[#00D6A0]/10 text-[#00D6A0] border-[#00D6A0]/30'
                : 'bg-[#FF4057]/10 text-[#FF4057] border-[#FF4057]/30'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-[#00D6A0] animate-pulse' : 'bg-[#FF4057]'}`} />
            {wsConnected ? 'Live System' : 'Reconnecting'}
          </span>

          <button
            onClick={() => setFatakPanelOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#00D6A0]/15 hover:bg-[#00D6A0]/25 border border-[#00D6A0]/40 text-[#00D6A0] text-[11px] font-bold cursor-pointer whitespace-nowrap"
            title="See which fataks (railway crossings) are open"
          >
            <span className="w-2 h-2 rounded-full bg-[#00D6A0]" />
            {(() => {
              const fc = getFatakCounts(crossings);
              return `${fc.open}/${fc.total} Open`;
            })()}
          </button>

          <button
            onClick={() => setShowNotifMenu((v) => !v)}
            className="relative p-2 rounded-lg bg-[#101A2C] border border-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
            title="Notifications & Alarms"
          >
            <Bell className="w-4 h-4" />
            {(alarms.length > 0 || activeAlarmBanner) && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#FF4057] text-white text-[9px] font-bold flex items-center justify-center">
                {activeAlarmBanner ? alarms.length + 1 : Math.min(9, alarms.length)}
              </span>
            )}
          </button>

          {showNotifMenu && (
            <div className="absolute right-0 top-11 w-72 rounded-xl bg-[#0B1220] border border-[#1E293B] shadow-2xl p-3 z-[1200] space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#F8FAFC]">
                <span>System Alerts</span>
                <button onClick={() => setShowNotifMenu(false)} className="text-[#94A3B8] hover:text-white cursor-pointer">
                  Close
                </button>
              </div>
              {liveFeed.length === 0 && alarms.length === 0 ? (
                <div className="text-[11px] text-[#94A3B8] py-2">No active notifications.</div>
              ) : (
                <div className="max-h-48 overflow-y-auto space-y-1.5 text-[11px]">
                  {alarms.slice(0, 3).map((al) => (
                    <div key={al.id} className="p-2 rounded-lg bg-[#101A2C] border border-[#FF4057]/35 text-[#F8FAFC]">
                      <div className="font-semibold text-[#FF4057]">{al.callsign} • Emergency Alarm</div>
                      <div className="text-[#94A3B8] mt-0.5">{al.message}</div>
                    </div>
                  ))}
                  {liveFeed.slice(0, 3).map((line, i) => (
                    <div key={i} className="p-2 rounded-lg bg-[#101A2C] border border-[#1E293B] text-[#94A3B8]">
                      {line}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="hidden md:flex items-center gap-2 pl-2 pr-3 py-1 rounded-full bg-[#101A2C] border border-[#1E293B]">
            <span className="w-6 h-6 rounded-full bg-[#299CFF]/20 border border-[#299CFF]/40 flex items-center justify-center">
              <User className="w-3.5 h-3.5 text-[#299CFF]" />
            </span>
            <span className="text-[11px] font-medium text-[#F8FAFC]">Dispatcher</span>
          </div>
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
      <div className="bg-[#16130C] border-b border-[#6B4E16] px-4 py-1.5 text-xs text-[#FFB020] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-3.5 h-3.5 text-[#FFB020] shrink-0" />
          <span className="sm:hidden truncate">
            <strong>Advisory only</strong> — obey railway signals &amp; gates.
          </span>
          <span className="hidden sm:inline">
            <strong>ADVISORY ONLY:</strong> RailClear distinguishes <em>Predicted</em> train windows from{' '}
            <em>Verified</em> gate states. Railway signals, barriers, and authorized railway instructions always take
            priority.
          </span>
        </div>
        {toast && (
          <button
            onClick={() => setToast(null)}
            className="bg-[#101A2C] border border-[#1E293B] px-2 py-0.5 rounded text-[#F8FAFC] shrink-0 cursor-pointer"
          >
            {toast} ×
          </button>
        )}
      </div>

      {/* Main Workspace */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
        {/* Emergency Response Command Centre Header & 4 KPI Cards (only when Driver is signed in) */}
        {activeTab === 'ambulance' && driverAuthed && (
          <div className="lg:col-span-12 space-y-4">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#F8FAFC]">
                  Emergency Response Command Centre
                </h1>
                <p className="text-sm text-[#94A3B8] mt-1">
                  Real-time railway crossing intelligence and ambulance route optimization.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#101A2C] border border-[#1E293B] text-[#F8FAFC]">
                  <MapPin className="w-3.5 h-3.5 text-[#00D6A0]" />
                  Meerut, Uttar Pradesh
                </span>
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#101A2C] border border-[#1E293B] text-[#94A3B8] font-mono">
                  <Clock className="w-3.5 h-3.5 text-[#299CFF]" />
                  {new Date().toLocaleDateString()} • {new Date().toLocaleTimeString()}
                </span>
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#101A2C] border border-[#1E293B] text-[#94A3B8]">
                  Synced {lastSyncAt.toLocaleTimeString()}
                </span>
              </div>
            </div>

            {/* Four Premium Statistic Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rc-glass rounded-xl p-4 hover:border-[#299CFF]/50 transition">
                <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-[#94A3B8] uppercase">
                  <span>Monitored Crossings</span>
                  <MapPin className="w-4 h-4 text-[#299CFF]" />
                </div>
                <div className="text-3xl font-bold text-[#F8FAFC] mt-2">
                  {crossings.filter((c) => c.crossing_type === 'level_crossing').length || summary?.active_level_crossings || 7}
                </div>
                <div className="text-[11px] text-[#94A3B8] mt-1">Active level crossings</div>
              </div>

              <div className="rc-glass rounded-xl p-4 hover:border-[#00D6A0]/50 transition">
                <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-[#94A3B8] uppercase">
                  <span>Open Crossings</span>
                  <CheckCircle2 className="w-4 h-4 text-[#00D6A0]" />
                </div>
                <div className="text-3xl font-bold text-[#00D6A0] mt-2">
                  {liveLandingMetrics.openCrossings}
                </div>
                <div className="text-[11px] text-[#94A3B8] mt-1">Predicted or verified clear</div>
              </div>

              <div className="rc-glass rounded-xl p-4 hover:border-[#FF4057]/50 transition">
                <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-[#94A3B8] uppercase">
                  <span>Blocked Crossings</span>
                  <AlertTriangle className="w-4 h-4 text-[#FF4057]" />
                </div>
                <div className="text-3xl font-bold text-[#FF4057] mt-2">
                  {trapPhase === 'rerouted' ? Math.max(1, liveLandingMetrics.closedCrossings) : liveLandingMetrics.closedCrossings}
                </div>
                <div className="text-[11px] text-[#94A3B8] mt-1">Closed or expected closure</div>
              </div>

              <div className="rc-glass rounded-xl p-4 hover:border-[#FFB020]/50 transition">
                <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-[#94A3B8] uppercase">
                  <span>Active Ambulances</span>
                  <Siren className="w-4 h-4 text-[#FFB020]" />
                </div>
                <div className="text-3xl font-bold text-[#F8FAFC] mt-2">
                  {ambulances.length || 3}
                </div>
                <div className="text-[11px] text-[#00D6A0] mt-1">Live corridor tracking</div>
              </div>
            </div>
          </div>
        )}

        {/* Live Crossing-on-Route Alert Banner (only when Driver is signed in) */}
        {activeTab === 'ambulance' && driverAuthed && (() => {
          const riskCrossing = routeResult?.primary_route.crossings_encountered.find(
            (c) =>
              c.verified_status === 'Verified Closed' ||
              c.predicted_status === 'Expected Closure (Predicted)' ||
              c.predicted_status === 'Train Approaching (Predicted)'
          );
          const savedMins = routeResult?.recommended_route
            ? Math.max(
                1,
                Math.round(
                  (routeResult.primary_route.effective_duration_sec -
                    routeResult.recommended_route.effective_duration_sec) /
                    60
                )
              )
            : 9;
          const mm = String(Math.floor(trapCountdownSec / 60)).padStart(2, '0');
          const ss = String(trapCountdownSec % 60).padStart(2, '0');

          if (trapPhase === 'rerouted' || trapPhase === 'done' || (riskCrossing && routeResult?.reroute_recommended)) {
            const name =
              trapPhase !== 'idle'
                ? 'Baghpat Road Crossing (LC-30)'
                : riskCrossing?.name || 'Level Crossing';
            return (
              <div
                className={`lg:col-span-12 rounded-lg border border-[#5F1D2B] border-l-4 border-l-[#FF4057] bg-[#101A2C] px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                  trapPhase === 'rerouted' ? 'animate-pulse' : ''
                }`}
              >
                <div className="flex items-center gap-3">
                  <AlertTriangle className="w-5 h-5 text-[#FF4057] shrink-0" />
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#FF7A8A]">
                      TRAPPED / REROUTED
                    </div>
                    <div className="text-sm font-semibold text-[#F8FAFC]">
                      {name} CLOSED — Ambulance automatically rerouted (Saves {savedMins} mins)
                    </div>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-md bg-[#299CFF] text-white text-xs font-bold">
                  Saves {savedMins} mins
                </span>
              </div>
            );
          }

          if (trapPhase === 'warning' || (riskCrossing && riskCrossing.predicted_status === 'Train Approaching (Predicted)')) {
            const name =
              trapPhase === 'warning'
                ? 'Baghpat Road Crossing (LC-30)'
                : riskCrossing?.name || 'Level Crossing';
            return (
              <div className="lg:col-span-12 rounded-lg border border-[#6B4E16] border-l-4 border-l-[#FFB020] bg-[#16130C] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Clock className="w-5 h-5 text-[#FFB020] shrink-0" />
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#FFB020]">
                      WARNING — TRAIN APPROACHING
                    </div>
                    <div className="text-sm font-semibold text-[#F8FAFC]">
                      Train Approaching {name} — Gate closes in {trapPhase === 'warning' ? `${mm}:${ss}` : '02:15'}
                    </div>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-md bg-[#6B4E16] text-[#FFB020] text-xs font-mono font-bold">
                  {trapPhase === 'warning' ? `${mm}:${ss}` : '02:15'}
                </span>
              </div>
            );
          }

          return (
            <div className="lg:col-span-12 rounded-lg border border-[#0B3A33] border-l-4 border-l-[#00D6A0] bg-[#101A2C] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#00D6A0] shrink-0" />
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#00D6A0]">
                    CLEAR
                  </div>
                  <div className="text-sm font-semibold text-[#F8FAFC]">
                    0 Blocked Crossings on Route — Direct Path Clear
                  </div>
                </div>
              </div>
              <span className="px-3 py-1 rounded-md bg-[#0B3A33]/40 border border-[#00D6A0]/50 text-[#00D6A0] text-xs font-semibold">
                Direct Path Clear
              </span>
            </div>
          );
        })()}

        {/* Role-Specific Content Pages (split-screen with map on Ambulance view, full centered on Coordinator/Admin) */}
        {activeTab !== 'map' && (
        <section
          className={
            activeTab === 'ambulance'
              ? driverAuthed
                ? 'lg:col-span-5 flex flex-col gap-4 lg:max-h-[calc(100vh-205px)] lg:overflow-y-auto pr-1'
                : 'lg:col-span-12 max-w-5xl mx-auto w-full flex flex-col gap-4'
              : 'lg:col-span-12 max-w-5xl mx-auto w-full flex flex-col gap-4'
          }
        >
          {/* Role-Gated Ambulance Driver Login */}
          {activeTab === 'ambulance' && !driverAuthed && (
            <div className="max-w-md mx-auto w-full my-8 bg-[#101A2C] border border-[#1E293B] rounded-2xl p-6 space-y-4 shadow-xl">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FF4057]/15 border border-[#FF4057]/40 flex items-center justify-center">
                  <Siren className="w-5 h-5 text-[#FF4057]" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#F8FAFC]">Ambulance Driver Access</h2>
                  <p className="text-xs text-[#94A3B8]">Authorized 108 emergency unit login</p>
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (driverPinInput.trim() === '108') {
                    setDriverAuthed(true);
                    setAuthError(null);
                    setDriverPinInput('');
                    try {
                      window.sessionStorage.setItem('rc_driver_authed', '1');
                    } catch {
                      // ignore
                    }
                  } else {
                    setAuthError('Invalid Driver PIN. Demo PIN: 108');
                  }
                }}
                className="space-y-3"
              >
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#94A3B8]">Unit Callsign</label>
                  <select
                    value={activeAmbulanceId}
                    onChange={(e) => setActiveAmbulanceId(e.target.value)}
                    className="w-full bg-[#0B1220] border border-[#1E293B] rounded-lg px-3 py-2 text-sm text-[#F8FAFC]"
                  >
                    <option value="AMB-MRT-01">108-MEERUT-01</option>
                    <option value="AMB-MRT-02">108-MEERUT-02</option>
                    <option value="AMB-MRT-03">108-MEERUT-03</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#94A3B8]">Driver Access PIN</label>
                  <input
                    type="password"
                    value={driverPinInput}
                    onChange={(e) => setDriverPinInput(e.target.value)}
                    placeholder="Enter Driver PIN (demo: 108)"
                    className="w-full bg-[#0B1220] border border-[#1E293B] focus:border-[#00D6A0] outline-none rounded-lg px-3 py-2 text-sm text-[#F8FAFC]"
                    required
                  />
                </div>
                {authError && (
                  <div className="text-xs text-[#FF7A8A] bg-[#FF4057]/10 border border-[#5F1D2B] rounded-lg px-3 py-2">
                    {authError}
                  </div>
                )}
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#00D6A0] hover:bg-[#00BD8D] text-[#052E24] font-bold text-sm cursor-pointer"
                >
                  Unlock Ambulance Console
                </button>
              </form>
              <p className="text-[11px] text-[#94A3B8] text-center">
                MVP demo gate (PIN: <code className="text-[#F8FAFC]">108</code>) — public commuters can use the{' '}
                <button onClick={() => setActiveTab('map')} className="text-[#299CFF] underline cursor-pointer">
                  Public
                </button>{' '}
                tab with no login.
              </p>
            </div>
          )}

          {activeTab === 'ambulance' && driverAuthed && (
            <>
              <div className="flex items-center justify-between bg-[#101A2C] border border-[#1E293B] rounded-lg px-3 py-2 text-xs">
                <span className="text-[#00D6A0] font-semibold">Signed in as Driver ({activeAmbulanceId})</span>
                <button
                  onClick={() => {
                    setDriverAuthed(false);
                    try {
                      window.sessionStorage.removeItem('rc_driver_authed');
                    } catch {
                      // ignore
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" /> Lock
                </button>
              </div>
              {/* Ambulance GPS & Destination Card */}
              <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Navigation className="w-4 h-4 text-red-400" />
                    <select
                      value={activeAmbulanceId}
                      onChange={(e) => handleSelectAmbulance(e.target.value)}
                      className="bg-[#0B1220] border border-[#1E293B] focus:border-[#F8FAFC] outline-none rounded-md px-2 py-1 text-xs font-semibold text-[#F8FAFC]"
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
                  <div className="text-xs bg-[#101A2C] border border-[#5F1D2B] text-[#FF7A8A] rounded-lg px-2.5 py-1.5">
                    {gpsError}
                  </div>
                )}

                <div className="text-xs text-[#94A3B8] flex flex-wrap items-center gap-2">
                  <span className="hidden sm:inline">
                    Coords: {ambPos[0]}, {ambPos[1]}
                  </span>
                  <button
                    onClick={handleToggleLiveGps}
                    className={`w-full sm:w-auto justify-center px-2.5 py-1.5 sm:py-1 rounded border font-semibold flex items-center gap-1 cursor-pointer ${
                      isLiveGpsTracking
                        ? 'bg-emerald-600 text-white border-emerald-400'
                        : 'bg-sky-600/20 hover:bg-sky-600/30 text-sky-200 border-sky-500/40'
                    }`}
                  >
                    <LocateFixed className={`w-3.5 h-3.5 ${isLiveGpsTracking ? 'animate-spin' : ''}`} />
                    {isLiveGpsTracking ? 'Live GPS ON (Stop)' : 'Start Live GPS'}
                  </button>
                  <button
                    onClick={handleUseBrowserGps}
                    className="hidden sm:inline-flex px-2 py-1 rounded bg-[#101A2C] hover:bg-[#1E293B] text-[#F8FAFC] border border-[#1E293B] cursor-pointer"
                  >
                    One-Time GPS
                  </button>
                  <button
                    onClick={() => {
                      setMapClickMode(mapClickMode === 'ambulance' ? 'none' : 'ambulance');
                      if (mapClickMode !== 'ambulance') setActiveTab('map');
                    }}
                    className={`hidden sm:inline-flex px-2 py-1 rounded border cursor-pointer ${
                      mapClickMode === 'ambulance'
                        ? 'bg-[#299CFF] text-white border-[#299CFF]'
                        : 'bg-[#101A2C] hover:bg-[#1E293B] text-[#F8FAFC] border-[#1E293B]'
                    }`}
                  >
                    {mapClickMode === 'ambulance' ? 'Click Map Now...' : 'Move on Map'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-medium text-[#D4D4D8]">Destination Hospital</label>
                    <button
                      type="button"
                      onClick={handleSelectNearestHospital}
                      className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#00D6A0]/15 hover:bg-[#00D6A0]/25 text-[#00D6A0] border border-[#00D6A0]/40 cursor-pointer"
                    >
                      Nearest Hospital
                    </button>
                  </div>
                  <select
                    value={selectedHospitalIdx}
                    onChange={(e) => {
                      setCustomDest(null);
                      setDestLabelOverride(null);
                      setSelectedHospitalIdx(Number(e.target.value));
                    }}
                    className="w-full bg-[#0B1220] border border-[#1E293B] focus:border-[#F8FAFC] outline-none rounded-lg px-3 py-2 text-sm text-[#F8FAFC]"
                  >
                    {MEERUT_HOSPITALS.map((h, i) => (
                      <option key={h.name} value={i}>
                        {h.name} ({haversineKm(ambPos[0], ambPos[1], h.lat, h.lng).toFixed(1)} km)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    onClick={() => handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId)}
                    disabled={routingLoading}
                    className="py-2.5 px-3 rounded-md bg-[#299CFF] hover:bg-[#1D84E8] disabled:opacity-50 font-semibold text-xs text-white flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${routingLoading ? 'animate-spin' : ''}`} />
                    {routingLoading ? 'Calculating...' : 'Recalculate'}
                  </button>
                  <button
                    onClick={() => setIsSimulatingDrive((v) => !v)}
                    disabled={!routeResult}
                    className={`py-2.5 px-3 rounded-md font-semibold text-xs flex items-center justify-center gap-1.5 border cursor-pointer ${
                      isSimulatingDrive
                        ? 'bg-[#FF4057]/20 text-[#FF7A8A] border-[#5F1D2B]'
                        : 'bg-[#00D6A0]/15 hover:bg-[#00D6A0]/25 text-[#00D6A0] border-[#0B3A33]'
                    }`}
                  >
                    {isSimulatingDrive ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {isSimulatingDrive ? 'Stop Drive' : 'Simulate Drive'}
                  </button>
                  <button
                    onClick={handleSimulateCrossingTrap}
                    className="py-2.5 px-3 rounded-md font-semibold text-xs flex items-center justify-center gap-1.5 bg-[#FF4057] hover:bg-[#E03248] text-white cursor-pointer"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {trapPhase === 'warning' || trapPhase === 'rerouted' ? 'Trap Active...' : 'Simulate Crossing Trap'}
                  </button>
                </div>

                {/* "Trapped vs. RailClear" Side-by-Side Route Comparison Cards */}
                {(() => {
                  const hasBlocked = Boolean(
                    routeResult?.reroute_recommended || trapPhase === 'rerouted' || trapPhase === 'done'
                  );
                  const primaryDist = routeResult ? (routeResult.primary_route.distance_m / 1000).toFixed(1) : '9.8';
                  const primaryDriveMins = routeResult ? Math.round(routeResult.primary_route.duration_sec / 60) : 18;
                  const delayMins =
                    routeResult && routeResult.primary_route.estimated_delay_sec > 0
                      ? Math.round(routeResult.primary_route.estimated_delay_sec / 60)
                      : 11;
                  const safeDist = routeResult?.recommended_route
                    ? (routeResult.recommended_route.distance_m / 1000).toFixed(1)
                    : primaryDist;
                  const safeMins = routeResult?.recommended_route
                    ? Math.round(routeResult.recommended_route.effective_duration_sec / 60)
                    : primaryDriveMins;
                  const savedMins = Math.max(1, primaryDriveMins + delayMins - safeMins);

                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      {/* Card 1: Standard Shortest Route (Red Accent) */}
                      <div className="rounded-lg bg-[#0B1220] border border-[#5F1D2B] border-l-4 border-l-[#FF4057] p-3 space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#FF7A8A]">
                          Standard Shortest Route
                        </div>
                        <div className="flex items-baseline justify-between">
                          <span className="text-lg font-bold text-[#F8FAFC]">
                            {hasBlocked ? `${primaryDriveMins + delayMins} min` : `${primaryDriveMins} min`}
                          </span>
                          <span className="text-xs text-[#94A3B8]">{primaryDist} km</span>
                        </div>
                        <div className="inline-flex items-center px-2 py-0.5 rounded bg-[#FF4057]/20 border border-[#5F1D2B] text-[10px] font-semibold text-[#FF7A8A]">
                          {hasBlocked
                            ? `+${delayMins} min Railway Gate Delay (Blocked)`
                            : 'Direct via Level Crossing'}
                        </div>
                      </div>

                      {/* Card 2: RailClear Safe Route (Green/Blue Accent, Active) */}
                      <div className="rounded-lg bg-[#0B1220] border border-[#299CFF] border-l-4 border-l-[#00D6A0] p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#00D6A0]">
                            RailClear Safe Route
                          </span>
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#299CFF] text-white">
                            Active
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between">
                          <span className="text-lg font-bold text-[#F8FAFC]">{safeMins} min</span>
                          <span className="text-xs text-[#94A3B8]">{safeDist} km</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-semibold text-[#00D6A0]">0 Blocked Crossings</span>
                          {hasBlocked && (
                            <span className="px-2 py-0.5 rounded bg-[#00D6A0] text-[#052E16] text-[10px] font-bold">
                              Saves {savedMins} mins
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Driver Emergency Alarm Card */}
              <div className="bg-[#101A2C] border border-[#5F1D2B] border-l-4 border-l-[#FF4057] rounded-lg p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <Siren className="w-4 h-4 text-[#FF4057]" />
                    Driver Emergency Alarm
                  </h2>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-[#0B1220] text-[#FF7A8A] border border-[#5F1D2B]">
                    Alerts Coordinator &amp; Map
                  </span>
                </div>
                <select
                  value={alarmType}
                  onChange={(e) => setAlarmType(e.target.value)}
                  className="w-full bg-[#0B1220] border border-[#1E293B] focus:border-[#F8FAFC] outline-none rounded-md px-3 py-1.5 text-xs text-[#F8FAFC]"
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
                  className="w-full bg-[#0B1220] border border-[#1E293B] focus:border-[#F8FAFC] outline-none rounded-md px-3 py-1.5 text-xs text-[#F8FAFC] placeholder-[#94A3B8]"
                />
                <button
                  onClick={handleSendEmergencyAlarm}
                  disabled={alarmSending}
                  className="w-full py-2.5 rounded-md bg-[#FF4057] hover:bg-[#E03248] disabled:opacity-50 text-white font-bold text-xs tracking-wide flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <BellRing className="w-4 h-4" />
                  {alarmSending ? 'SENDING EMERGENCY ALARM...' : 'SEND EMERGENCY ALARM'}
                </button>
              </div>

              {/* Route Recommendation & Alerts */}
              {routeResult && (
                <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-4 space-y-3">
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

                  <p className="text-xs text-[#F8FAFC] bg-[#0B1220] border border-[#1E293B] rounded-lg p-2.5">
                    {routeResult.recommendation_reason}
                  </p>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-[#0B1220] border border-[#1E293B] rounded-lg p-2.5">
                      <div className="text-[#94A3B8]">Primary Route</div>
                      <div className="text-base font-bold mt-0.5">
                        {Math.round(routeResult.primary_route.effective_duration_sec / 60)} min
                      </div>
                      <div className="text-[#94A3B8]">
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
                      <div className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">Active Alerts</div>
                      {routeResult.alerts.map((a, idx) => (
                        <div
                          key={idx}
                          className={`p-2.5 rounded-lg border text-xs ${
                            a.severity === 'critical'
                              ? 'bg-[#101A2C] border-[#5F1D2B] text-[#FF7A8A]'
                              : a.severity === 'warning'
                              ? 'bg-[#18181B] border-[#3F3F46] text-[#D4D4D8]'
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
                    <div className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">
                      Crossings on Primary Route ({routeResult.primary_route.crossings_encountered.length})
                    </div>
                    {routeResult.primary_route.crossings_encountered.length === 0 ? (
                      <div className="text-xs text-[#94A3B8]">No active level crossings intersected on this route.</div>
                    ) : (
                      routeResult.primary_route.crossings_encountered.map((c) => (
                        <div key={c.crossing_id} className="bg-[#0B1220] border border-[#1E293B] rounded-lg p-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#F8FAFC]">{c.name}</span>
                            <span className="text-[#94A3B8]">ETA {Math.round(c.eta_seconds / 60)}m</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            <span className={`px-2 py-0.5 rounded border text-[11px] ${statusBadgeClass(c.predicted_status)}`}>
                              Predicted: {c.predicted_status}
                            </span>
                            <span className={`px-2 py-0.5 rounded border text-[11px] ${statusBadgeClass(c.verified_status)}`}>
                              Verified: {c.verified_status}
                            </span>
                          </div>
                          <p className="text-[#94A3B8] mt-1">{c.reason}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Role-Gated Admin / Coordinator Login */}
          {(activeTab === 'admin' || activeTab === 'coordinator') && !adminAuthed && (
            <div className="max-w-md mx-auto w-full my-8 bg-[#101A2C] border border-[#1E293B] rounded-2xl p-6 space-y-4 shadow-xl">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#299CFF]/15 border border-[#299CFF]/40 flex items-center justify-center">
                  <Lock className="w-5 h-5 text-[#299CFF]" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#F8FAFC]">Administrator Access</h2>
                  <p className="text-xs text-[#94A3B8]">Restricted to authorized railway &amp; system admins</p>
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (adminPassInput.trim() === 'admin123') {
                    setAdminAuthed(true);
                    setAuthError(null);
                    setAdminPassInput('');
                    try {
                      window.sessionStorage.setItem('rc_admin_authed', '1');
                    } catch {
                      // ignore
                    }
                  } else {
                    setAuthError('Invalid admin password. Demo password: admin123');
                  }
                }}
                className="space-y-3"
              >
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#94A3B8]">Admin Password</label>
                  <input
                    type="password"
                    value={adminPassInput}
                    onChange={(e) => setAdminPassInput(e.target.value)}
                    placeholder="Enter admin password (demo: admin123)"
                    className="w-full bg-[#0B1220] border border-[#1E293B] focus:border-[#00D6A0] outline-none rounded-lg px-3 py-2 text-sm text-[#F8FAFC]"
                    required
                  />
                </div>
                {authError && (
                  <div className="text-xs text-[#FF7A8A] bg-[#FF4057]/10 border border-[#5F1D2B] rounded-lg px-3 py-2">
                    {authError}
                  </div>
                )}
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#299CFF] hover:bg-[#1D84E8] text-white font-bold text-sm cursor-pointer"
                >
                  Unlock Admin Console
                </button>
              </form>
              <p className="text-[11px] text-[#94A3B8] text-center">
                MVP demo gate (Password: <code className="text-[#F8FAFC]">admin123</code>) — connect backend JWT auth
                before production deployment.
              </p>
            </div>
          )}

          {(activeTab === 'admin' || activeTab === 'coordinator') && adminAuthed && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex-1 grid grid-cols-2 gap-1.5 bg-[#0B1220] p-1 rounded-xl border border-[#1E293B]">
                <button
                  onClick={() => setActiveTab('admin')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    activeTab === 'admin'
                      ? 'bg-[#101A2C] text-[#00D6A0] border border-[#00D6A0]/35'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  Crossings &amp; Live APIs
                </button>
                <button
                  onClick={() => setActiveTab('coordinator')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    activeTab === 'coordinator'
                      ? 'bg-[#101A2C] text-[#00D6A0] border border-[#00D6A0]/35'
                      : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  Trains, Alarms &amp; Logs
                </button>
              </div>
              <button
                onClick={() => {
                  setAdminAuthed(false);
                  try {
                    window.sessionStorage.removeItem('rc_admin_authed');
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#101A2C] border border-[#1E293B] text-xs text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> Lock Admin
              </button>
            </div>
          )}

          {activeTab === 'coordinator' && adminAuthed && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-3">
                  <div className="text-[11px] text-[#94A3B8]">Active Crossings</div>
                  <div className="text-lg font-bold mt-0.5">{summary?.active_level_crossings ?? 0}</div>
                </div>
                <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-3">
                  <div className="text-[11px] text-[#94A3B8]">At-Risk / Closed</div>
                  <div className="text-lg font-bold text-amber-400 mt-0.5">{summary?.at_risk_crossings ?? 0}</div>
                </div>
                <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-3">
                  <div className="text-[11px] text-[#94A3B8]">Delay Saved</div>
                  <div className="text-lg font-bold text-emerald-400 mt-0.5">
                    {Math.round((summary?.total_time_saved_sec ?? 0) / 60)}m
                  </div>
                </div>
                <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-3">
                  <div className="text-[11px] text-[#94A3B8]">Verified Geo</div>
                  <div className="text-lg font-bold text-sky-400 mt-0.5">{summary?.verified_crossings_pct ?? 100}%</div>
                </div>
              </div>

              {/* Driver Emergency Alarms */}
              <div className="bg-[#101A2C] border border-[#5F1D2B] border-l-4 border-l-[#FF4057] rounded-lg p-4 space-y-2">
                <h2 className="text-sm font-semibold text-red-200 flex items-center gap-2">
                  <Siren className="w-4 h-4 text-red-400" />
                  Incoming Driver Emergency Alarms ({alarms.length})
                </h2>
                {alarms.length === 0 ? (
                  <p className="text-xs text-[#94A3B8]">No emergency alarms sent yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                    {alarms.slice(0, 5).map((al) => (
                      <div key={al.id} className="bg-[#101A2C] border border-[#5F1D2B] border-l-4 border-l-[#FF4057] rounded-lg p-2">
                        <div className="flex justify-between font-semibold text-red-200">
                          <span>
                            {al.callsign} • {al.alarm_type}
                          </span>
                          <span className="text-[11px] text-red-300">
                            {new Date(al.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="text-[#F8FAFC] mt-0.5">{al.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Trains, Matching & Live Delay Simulator */}
              <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-4 space-y-2.5">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Train className="w-4 h-4 text-sky-400" />
                  Tracked Trains &amp; Crossing Matching
                </h2>
                {trains.map((t) => (
                  <div key={t.train_id} className="bg-[#0B1220] border border-[#1E293B] rounded-lg p-2.5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">
                        {t.train_number} {t.train_name}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#101A2C] text-[#D4D4D8]">
                        Delay: {t.delay_minutes >= 0 ? `+${t.delay_minutes}m` : `${t.delay_minutes}m`}
                      </span>
                    </div>
                    <div className="text-[#94A3B8]">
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
              <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-4 space-y-2.5">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Train className="w-4 h-4 text-amber-400" />
                  Approaching Trains &amp; Predicted Closures
                </h2>
                {predictions.map((p) => (
                  <div key={p.prediction_id} className="bg-[#0B1220] border border-[#1E293B] rounded-lg p-2.5 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span>
                        {p.train_number} {p.train_name}
                      </span>
                      <span className={p.is_stale ? 'text-[#94A3B8]' : 'text-amber-300'}>
                        {p.is_stale ? 'STALE DATA' : `${Math.round(p.confidence * 100)}% conf`}
                      </span>
                    </div>
                    <div className="text-[#94A3B8] mt-0.5">{p.crossing_name}</div>
                    <div className="flex items-center gap-1 text-[#D4D4D8] mt-1">
                      <Clock className="w-3 h-3" />
                      Arrival: {new Date(p.estimated_arrival).toLocaleTimeString()} • Clearance:{' '}
                      {new Date(p.estimated_clearance).toLocaleTimeString()}
                    </div>
                  </div>
                ))}
              </div>

              {/* Route History */}
              <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-4 space-y-2">
                <h2 className="text-sm font-semibold">Recent Route Recommendations ({routeHistory.length})</h2>
                <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                  {routeHistory.slice(0, 6).map((rh) => (
                    <div key={rh.route_id} className="bg-[#0B1220] p-2 rounded border border-[#1E293B]">
                      <div className="flex justify-between font-medium">
                        <span>{rh.ambulance_id}</span>
                        <span className="text-emerald-400">
                          {rh.time_saved_sec > 0 ? `Saved ${Math.round(rh.time_saved_sec / 60)}m` : 'Clear'}
                        </span>
                      </div>
                      <div className="text-[#94A3B8] mt-0.5">{rh.recommendation_reason}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Live WebSocket Event Feed */}
              <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-4 space-y-2">
                <h2 className="text-sm font-semibold">Live Event Stream</h2>
                {liveFeed.length === 0 ? (
                  <p className="text-xs text-[#94A3B8]">Listening for live crossing, GPS, and reroute events...</p>
                ) : (
                  <div className="space-y-1 max-h-48 overflow-y-auto text-xs font-mono text-[#D4D4D8]">
                    {liveFeed.map((item, idx) => (
                      <div key={idx} className="bg-[#0B1220] px-2 py-1 rounded border border-[#1E293B]">
                        {item}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'admin' && adminAuthed && (
            <>
              {/* Real Data Connectors (OSM + Live Train API) */}
              <div className="bg-[#101A2C] border border-[#1E293B] rounded-lg p-4 space-y-3">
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
                <p className="text-xs text-[#94A3B8]">
                  Import real Meerut level crossings from OpenStreetMap Overpass API, or sync authorized live train
                  data (configure keys in <code className="text-[#D4D4D8]">backend/.env</code>).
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
              <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-4 space-y-3">
                <h2 className="text-sm font-semibold">MVP Demo Scenario Controls</h2>
                <p className="text-xs text-[#94A3B8]">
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
                    className="py-2 px-3 rounded-lg bg-[#101A2C] hover:bg-[#1E293B] text-[#F8FAFC] border border-[#3F3F46] font-medium"
                  >
                    Simulate Stale Feed
                  </button>
                  <button
                    onClick={() => handleScenario('reset')}
                    className="py-2 px-3 rounded-lg bg-[#101A2C] hover:bg-[#1E293B] text-[#F8FAFC] border border-[#1E293B] font-medium"
                  >
                    Reset Demo State
                  </button>
                </div>
              </div>

              {/* Register New Crossing */}
              <form onSubmit={handleCreateCrossing} className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <Plus className="w-4 h-4 text-sky-400" />
                    Register Meerut Crossing
                  </h2>
                  <button
                    type="button"
                    onClick={() => setMapClickMode(mapClickMode === 'new_crossing' ? 'none' : 'new_crossing')}
                    className="text-xs px-2 py-1 rounded bg-[#101A2C] border border-[#1E293B] text-[#F8FAFC]"
                  >
                    {mapClickMode === 'new_crossing' ? 'Click Map...' : 'Pick Coords on Map'}
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="Crossing Name (e.g., Sakoti Level Crossing)"
                  value={newCrossingName}
                  onChange={(e) => setNewCrossingName(e.target.value)}
                  className="w-full bg-[#0B1220] border border-[#1E293B] focus:border-[#F8FAFC] outline-none rounded-lg px-3 py-1.5 text-xs"
                  required
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={newCrossingLat}
                    onChange={(e) => setNewCrossingLat(e.target.value)}
                    className="bg-[#0B1220] border border-[#1E293B] focus:border-[#F8FAFC] outline-none rounded-lg px-2 py-1.5 text-xs"
                    placeholder="Lat"
                  />
                  <input
                    type="text"
                    value={newCrossingLng}
                    onChange={(e) => setNewCrossingLng(e.target.value)}
                    className="bg-[#0B1220] border border-[#1E293B] focus:border-[#F8FAFC] outline-none rounded-lg px-2 py-1.5 text-xs"
                    placeholder="Lng"
                  />
                  <select
                    value={newCrossingType}
                    onChange={(e) => setNewCrossingType(e.target.value)}
                    className="bg-[#0B1220] border border-[#1E293B] focus:border-[#F8FAFC] outline-none rounded-lg px-2 py-1.5 text-xs"
                  >
                    <option value="level_crossing">Level Crossing</option>
                    <option value="overbridge">Overbridge</option>
                    <option value="underpass">Underpass</option>
                  </select>
                </div>
                <button type="submit" className="w-full py-2 rounded-lg bg-[#299CFF] hover:bg-[#1D84E8] text-xs font-semibold">
                  Add Crossing to Database
                </button>
              </form>

              {/* Crossing Verification Inventory */}
              <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-4 space-y-2.5">
                <h2 className="text-sm font-semibold">Crossing Inventory &amp; Operator Verification</h2>
                <div className="space-y-2">
                  {crossings.map((c) => (
                    <div key={c.crossing_id} className="bg-[#0B1220] border border-[#1E293B] rounded-lg p-2.5 text-xs space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{c.name}</span>
                        <span className="text-[11px] text-[#94A3B8]">{c.crossing_id}</span>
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
                            className="px-2 py-1 rounded bg-[#101A2C] hover:bg-[#1E293B] text-[#D4D4D8] border border-[#1E293B]"
                          >
                            Clear Verification
                          </button>
                          <button
                            onClick={() => handleToggleCrossingActive(c)}
                            className="px-2 py-1 rounded bg-[#101A2C] hover:bg-[#1E293B] text-[#D4D4D8] border border-[#1E293B] ml-auto"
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
                <div className="bg-[#101A2C] border border-[#1E293B] rounded-xl p-4 space-y-2">
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Audit Trail (SHA-256 Hash Chain)
                  </h2>
                  <div className="text-xs text-[#94A3B8]">Source Health: {summary.data_source_health}</div>
                  <div className="space-y-1 max-h-40 overflow-y-auto text-[11px] font-mono">
                    {summary.recent_audit_events.map((ev) => (
                      <div key={ev.id} className="bg-[#0B1220] p-2 rounded border border-[#1E293B] flex justify-between">
                        <span>
                          {ev.event_type} ({ev.entity_id})
                        </span>
                        <span className="text-[#94A3B8]">{ev.record_hash}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
        )}

        {/* Split-Screen Live Map alongside Ambulance Navigation Controls (only when Driver is signed in) */}
        {activeTab === 'ambulance' && driverAuthed && (
          <section className="lg:col-span-7 flex flex-col gap-2 min-h-[460px] lg:h-[calc(100vh-205px)]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#101A2C] border border-[#1E293B] rounded-lg px-3 py-2">
              <span className="font-medium text-[#F8FAFC]">Live Crossing &amp; Bypass Map</span>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#94A3B8]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-4 h-0.5 bg-[#FF4057] inline-block border-t border-dashed border-[#FF4057]" /> Blocked Direct
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-4 h-1 bg-[#00D6A0] inline-block rounded" /> RailClear Safe Route
                </span>
                <button
                  onClick={() => setActiveTab('map')}
                  className="px-2 py-0.5 rounded bg-[#101A2C] hover:bg-[#1E293B] text-[#F8FAFC] border border-[#1E293B] cursor-pointer"
                >
                  Full Map
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-[400px]">
              <MeerutMap
                crossings={crossings}
                sections={sections}
                ambulances={ambulances}
                predictions={predictions}
                hospitals={MEERUT_HOSPITALS}
                activeAmbulanceId={activeAmbulanceId}
                ambulancePos={ambPos}
                destinationPos={[destination.lat, destination.lng]}
                destinationName={destination.name}
                routeResult={routeResult}
                alarmActive={Boolean(activeAlarmBanner) || trapPhase === 'rerouted'}
                isDriving={isSimulatingDrive || isLiveGpsTracking || trapPhase === 'warning' || trapPhase === 'rerouted'}
                isLiveGps={isLiveGpsTracking}
                gpsAccuracyM={gpsAccuracyM}
                crossingAlertOverride={crossingAlertOverride}
                onSelectHospital={handleSelectHospitalPoint}
                onMapClick={handleMapClick}
              />
            </div>
          </section>
        )}

        {/* Dedicated Full-Screen Map Page */}
        {activeTab === 'map' && (
        <section className="lg:col-span-12 flex flex-col gap-2 min-h-[540px] lg:h-[calc(100vh-130px)]">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 text-xs bg-[#101A2C] border border-[#1E293B] rounded-xl px-3 py-2">
            <div className="flex items-center justify-between sm:justify-start gap-3">
              <span className="font-medium text-[#F8FAFC]">
                <span className="sm:hidden">Public Crossing Map</span>
                <span className="hidden sm:inline">Public Live Crossing Map — Meerut (Open Access)</span>
              </span>
              <button
                onClick={() => setActiveTab('ambulance')}
                className="sm:hidden flex items-center gap-1 px-2 py-1 rounded bg-[#0B1220] hover:bg-[#1E293B] text-[#F8FAFC] border border-[#1E293B] text-[11px]"
              >
                <Minimize2 className="w-3 h-3" />
                Driver
              </button>
            </div>
            <div className={`${driverAuthed ? 'grid-cols-5' : 'grid-cols-4'} grid sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2`}>
              <select
                value={activeAmbulanceId}
                onChange={(e) => handleSelectAmbulance(e.target.value)}
                className="hidden sm:block bg-[#0B1220] border border-[#1E293B] focus:border-[#F8FAFC] outline-none rounded-md px-2 py-1 text-[11px] font-medium text-[#F8FAFC]"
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
                onChange={(e) => {
                  setCustomDest(null);
                  setDestLabelOverride(null);
                  setSelectedHospitalIdx(Number(e.target.value));
                }}
                className="hidden sm:block bg-[#0B1220] border border-[#1E293B] focus:border-[#F8FAFC] outline-none rounded-md px-2 py-1 text-[11px] text-[#F8FAFC]"
              >
                {MEERUT_HOSPITALS.map((h, i) => (
                  <option key={h.name} value={i}>
                    {h.name}
                  </option>
                ))}
              </select>
              <button
                onClick={handleSelectNearestHospital}
                className="justify-center px-2 py-1.5 sm:py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 bg-[#00D6A0]/15 hover:bg-[#00D6A0]/25 text-[#00D6A0] border border-[#00D6A0]/40 cursor-pointer"
                title="Route to nearest Meerut hospital"
              >
                <MapPin className="w-3 h-3" />
                Nearest
              </button>
              <button
                onClick={handleToggleLiveGps}
                className={`justify-center px-2 py-1.5 sm:py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border cursor-pointer ${
                  isLiveGpsTracking
                    ? 'bg-emerald-600 text-white border-emerald-400'
                    : 'bg-sky-600/20 hover:bg-sky-600/30 text-sky-200 border-sky-500/40'
                }`}
              >
                <LocateFixed className="w-3 h-3" />
                {isLiveGpsTracking ? 'GPS ON' : 'GPS'}
              </button>
              <button
                onClick={() => handleCalculateRoute(ambPos[0], ambPos[1], activeAmbulanceId)}
                disabled={routingLoading}
                className="justify-center px-2 py-1.5 sm:py-1 rounded-md bg-[#299CFF] hover:bg-[#1D84E8] disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${routingLoading ? 'animate-spin' : ''}`} />
                Route
              </button>
              <button
                onClick={() => setDriveSheetOpen((v) => !v)}
                className={`justify-center px-2 py-1.5 sm:py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 border cursor-pointer ${
                  driveSheetOpen || isSimulatingDrive
                    ? 'bg-[#00D6A0] text-[#052E24] border-[#00D6A0]'
                    : 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/40'
                }`}
              >
                {isSimulatingDrive ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {isSimulatingDrive ? 'Stop' : 'Drive'}
              </button>
              {driverAuthed && (
                <button
                  onClick={handleSendEmergencyAlarm}
                  disabled={alarmSending}
                  className="justify-center px-2 py-1.5 sm:py-1 rounded-md bg-red-600 hover:bg-red-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Siren className="w-3 h-3" />
                  Alarm
                </button>
              )}
            </div>
            <div className="hidden sm:flex flex-wrap items-center gap-3 text-[11px] text-[#D4D4D8]">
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
                <span className="w-2.5 h-2.5 rounded-full bg-[#94A3B8] inline-block" /> Stale / Unknown
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" /> Overbridge
              </span>
              <button
                onClick={() => setActiveTab('ambulance')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-[#101A2C] hover:bg-[#1E293B] text-[#F8FAFC] border border-[#1E293B] cursor-pointer"
                title="Back to Ambulance Navigation"
              >
                <Minimize2 className="w-3 h-3" />
                Back
              </button>
            </div>
          </div>

          <div className="flex flex-col lg:block lg:relative flex-1 gap-2.5 lg:gap-0">
            {/* Route Planner Panel: Google Maps-style pinned AT TOP on mobile (no scrolling!), floating OVER top-left on laptops */}
            {plannerOpen ? (
              <div className="w-full lg:w-auto lg:absolute lg:top-3 lg:left-3 lg:z-[500]">
                <RoutePlannerPanel
                  startPos={ambPos}
                  destPos={[destination.lat, destination.lng]}
                  destName={destination.name}
                  startLabelOverride={startLabelOverride}
                  destLabelOverride={destLabelOverride}
                  isLiveGpsTracking={isLiveGpsTracking}
                  gpsAccuracyM={gpsAccuracyM}
                  gpsError={gpsError}
                  activeField={plannerActiveField}
                  onActiveFieldChange={setPlannerActiveField}
                  routeResult={routeResult}
                  routingLoading={routingLoading}
                  onSelectStart={handlePlannerSelectStart}
                  onSelectDest={handlePlannerSelectDest}
                  onSwapLocations={handleSwapLocations}
                  onUsePreciseLocation={handleToggleLiveGps}
                  onClose={() => setPlannerOpen(false)}
                />
              </div>
            ) : (
              <div className="lg:absolute lg:top-3 lg:left-3 lg:z-[500]">
                <button
                  onClick={() => setPlannerOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white text-zinc-900 hover:bg-zinc-100 border border-zinc-300 shadow-md text-xs font-semibold cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5 text-blue-600" />
                  Choose Location / Directions
                </button>
              </div>
            )}

            <div className="w-full h-[55vh] min-h-[340px] lg:h-[calc(100vh-190px)] lg:min-h-[500px]">
              <MeerutMap
                crossings={crossings}
                sections={sections}
                ambulances={ambulances}
                predictions={predictions}
                hospitals={MEERUT_HOSPITALS}
                activeAmbulanceId={activeAmbulanceId}
                ambulancePos={ambPos}
                destinationPos={[destination.lat, destination.lng]}
                destinationName={destination.name}
                routeResult={routeResult}
                alarmActive={Boolean(activeAlarmBanner)}
                isDriving={isSimulatingDrive || isLiveGpsTracking}
                isLiveGps={isLiveGpsTracking}
                gpsAccuracyM={gpsAccuracyM}
                crossingAlertOverride={crossingAlertOverride}
                onSelectHospital={handleSelectHospitalPoint}
                onMapClick={handleMapClick}
              />
            </div>
          </div>
        </section>
        )}
      </main>

      {/* Fatak (Railway Crossing) Open/Closed List Modal */}
      <FatakStatusPanel
        open={fatakPanelOpen}
        crossings={crossings}
        onClose={() => setFatakPanelOpen(false)}
        onViewOnMap={(c) => {
          setActiveTab('map');
          setToast(`${c.name} — ${c.status?.predicted_status || 'Unknown'}`);
        }}
      />

      {/* Full-Screen Turn-by-Turn Ambulance Navigation Mode */}
      <NavigationOverlay
        open={navModeOpen}
        destinationName={destination.name}
        routeResult={routeResult}
        crossings={crossings}
        initialPos={ambPos}
        isLiveGps={isLiveGpsTracking}
        onExit={() => {
          setNavModeOpen(false);
          setIsSimulatingDrive(false);
        }}
      />

      {/* Google Maps-style Drive Bottom Sheet */}
      <DriveSheet
        open={driveSheetOpen}
        destinationName={destination.name}
        routeResult={routeResult}
        isDriving={isSimulatingDrive || isLiveGpsTracking}
        onStartDrive={() => {
          setDriveSheetOpen(false);
          setNavModeOpen(true);
        }}
        onStopDrive={() => {
          setIsSimulatingDrive(false);
          setIsLiveGpsTracking(false);
        }}
        onNearestHospital={handleSelectNearestHospital}
        onClose={() => setDriveSheetOpen(false)}
      />
    </div>
  );
}

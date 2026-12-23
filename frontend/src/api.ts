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

const RAW_API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') || '';
export const API_BASE = RAW_API_URL ? `${RAW_API_URL}/api` : '/api';

export function getWebSocketUrl(): string {
  if (RAW_API_URL) {
    const wsBase = RAW_API_URL.replace(/^http/i, 'ws');
    return `${wsBase}/ws`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const fetchCrossings = () => request<Crossing[]>('/crossings');
export const fetchSections = () => request<RailwaySection[]>('/sections');
export const fetchPredictions = () => request<TrainPrediction[]>('/predictions');
export const fetchTrains = () => request<TrainInfo[]>('/trains');
export const fetchAmbulances = () => request<Ambulance[]>('/ambulances');
export const fetchRouteHistory = () => request<RouteHistoryItem[]>('/routes/history');
export const fetchDashboardSummary = () => request<DashboardSummary>('/dashboard/summary');

export const calculateRoute = (payload: {
  ambulance_id: string;
  start_lat: number;
  start_lng: number;
  dest_lat: number;
  dest_lng: number;
  dest_name: string;
}) =>
  request<RouteCalculateResponse>('/ambulance/route', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const updateAmbulanceLocation = (payload: {
  ambulance_id: string;
  latitude: number;
  longitude: number;
  gps_status?: string;
}) =>
  request('/ambulance/location', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const triggerScenario = (scenario: 'approaching_train' | 'verified_closed' | 'stale_data' | 'reset') =>
  request<{ scenario: string; message: string }>(`/simulate/${scenario}`, {
    method: 'POST',
  });

export const createCrossing = (payload: {
  name: string;
  latitude: number;
  longitude: number;
  railway_section_id: string;
  adjacent_stations: string;
  crossing_type: string;
  verification_source: string;
}) =>
  request<Crossing>('/crossings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const verifyCrossing = (
  crossingId: string,
  payload: { verified_status: 'Verified Open' | 'Verified Closed' | 'Unverified'; source: string; verification_details?: string }
) =>
  request<Crossing>(`/crossings/${crossingId}/verify`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const updateCrossingStatus = (crossingId: string, operationalStatus: 'active' | 'inactive') =>
  request<Crossing>(`/crossings/${crossingId}`, {
    method: 'PUT',
    body: JSON.stringify({ operational_status: operationalStatus }),
  });

export const updateTrainDelay = (trainId: string, delayMinutes: number) =>
  request<{ status: string; train_id: string; delay_minutes: number }>(`/trains/${trainId}/delay`, {
    method: 'POST',
    body: JSON.stringify({ delay_minutes: delayMinutes }),
  });

export const sendAmbulanceAlarm = (payload: {
  ambulance_id: string;
  alarm_type: string;
  message: string;
  latitude: number;
  longitude: number;
}) =>
  request<AmbulanceAlarm>('/ambulance/alarm', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const fetchAmbulanceAlarms = () => request<AmbulanceAlarm[]>('/ambulance/alarms');

export const syncOsmCrossings = () =>
  request<{ status: string; imported: number; skipped: number; message: string }>('/crossings/sync-osm', {
    method: 'POST',
  });

export const fetchTrainFeedStatus = () =>
  request<{
    live_api_configured: boolean;
    mode: string;
    section_speed_kmph: number;
    clearance_buffer_minutes: number;
  }>('/trains/feed-status');

export const syncLiveTrains = () =>
  request<{ status: string; updated: number; message: string }>('/trains/sync-live', {
    method: 'POST',
  });

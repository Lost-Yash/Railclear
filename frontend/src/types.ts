export interface CrossingStatus {
  status_id: string;
  predicted_status: string;
  verified_status: string;
  source: string;
  timestamp: string;
  verification_details?: string | null;
}

export interface Crossing {
  crossing_id: string;
  name: string;
  latitude: number;
  longitude: number;
  railway_section_id?: string | null;
  adjacent_stations?: string | null;
  crossing_type: string;
  operational_status: string;
  verification_source?: string | null;
  last_verified_at?: string | null;
  status?: CrossingStatus | null;
}

export interface RailwaySection {
  section_id: string;
  section_name: string;
  start_station: string;
  end_station: string;
  track_geometry: [number, number][];
}

export interface TrainPrediction {
  prediction_id: string;
  train_id: string;
  train_number: string;
  train_name: string;
  crossing_id: string;
  crossing_name: string;
  estimated_arrival: string;
  estimated_clearance: string;
  confidence: number;
  source_timestamp: string;
  is_stale: boolean;
}

export interface CrossingRiskItem {
  crossing_id: string;
  name: string;
  latitude: number;
  longitude: number;
  predicted_status: string;
  verified_status: string;
  eta_seconds: number;
  risk_level: 'high' | 'medium' | 'low' | 'unknown';
  reason: string;
  predicted_closure_start?: string | null;
  predicted_closure_end?: string | null;
}

export interface RouteOption {
  geometry: [number, number][];
  distance_m: number;
  duration_sec: number;
  crossings_encountered: CrossingRiskItem[];
  estimated_delay_sec: number;
  effective_duration_sec: number;
  is_osrm: boolean;
}

export interface RouteAlert {
  severity: 'critical' | 'warning' | 'info';
  label: string;
  crossing_id?: string;
  title: string;
  message: string;
}

export interface RouteCalculateResponse {
  ambulance_id: string;
  primary_route: RouteOption;
  recommended_route?: RouteOption | null;
  reroute_recommended: boolean;
  recommendation_reason: string;
  alerts: RouteAlert[];
  advisory_notice: string;
}

export interface Ambulance {
  ambulance_id: string;
  callsign: string;
  driver_name?: string | null;
  current_lat: number;
  current_lng: number;
  destination_name?: string | null;
  destination_lat?: number | null;
  destination_lng?: number | null;
  location_timestamp: string;
  gps_status: string;
}

export interface TrainInfo {
  train_id: string;
  train_number: string;
  train_name: string;
  train_type: string;
  direction: string;
  active_status: boolean;
  source_name: string;
  last_updated_at: string;
  delay_minutes: number;
  matched_crossings: {
    crossing_id: string;
    match_basis: string;
    confidence: number;
  }[];
}

export interface RouteHistoryItem {
  route_id: string;
  ambulance_id: string;
  estimated_time: number;
  time_saved_sec: number;
  recommendation_reason: string;
  created_at: string;
}

export interface AmbulanceAlarm {
  id: number;
  ambulance_id: string;
  callsign: string;
  driver_name?: string | null;
  alarm_type: string;
  message: string;
  latitude: number;
  longitude: number;
  destination_name?: string | null;
  timestamp: string;
}

export interface DashboardSummary {
  total_crossings: number;
  active_level_crossings: number;
  at_risk_crossings: number;
  stale_crossings: number;
  active_trains: number;
  verified_crossings_pct?: number;
  routes_calculated_count?: number;
  total_time_saved_sec?: number;
  data_source_health: string;
  recent_audit_events: {
    id: number;
    event_type: string;
    entity_id: string;
    actor: string;
    record_hash: string;
    created_at: string;
  }[];
}

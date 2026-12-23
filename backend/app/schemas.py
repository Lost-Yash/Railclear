"""Pydantic schemas for RailClear API requests and responses."""

from datetime import datetime
from typing import Any, List, Optional
from pydantic import BaseModel, Field


class CrossingStatusOut(BaseModel):
    status_id: str
    predicted_status: str
    verified_status: str
    source: str
    timestamp: datetime
    verification_details: Optional[str] = None

    class Config:
        from_attributes = True


class CrossingBase(BaseModel):
    name: str
    latitude: float
    longitude: float
    railway_section_id: Optional[str] = None
    adjacent_stations: Optional[str] = None
    crossing_type: str = "level_crossing"
    operational_status: str = "active"
    verification_source: Optional[str] = None


class CrossingCreate(CrossingBase):
    crossing_id: Optional[str] = None


class CrossingUpdate(BaseModel):
    name: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    railway_section_id: Optional[str] = None
    adjacent_stations: Optional[str] = None
    crossing_type: Optional[str] = None
    operational_status: Optional[str] = None
    verification_source: Optional[str] = None


class CrossingVerifyRequest(BaseModel):
    verified_status: str = Field(..., pattern="^(Verified Open|Verified Closed|Unverified)$")
    source: str = "Authorized Railway Operator"
    verification_details: Optional[str] = None


class CrossingOut(CrossingBase):
    crossing_id: str
    last_verified_at: Optional[datetime] = None
    status: Optional[CrossingStatusOut] = None

    class Config:
        from_attributes = True


class TrainPredictionOut(BaseModel):
    prediction_id: str
    train_id: str
    train_number: str
    train_name: str
    crossing_id: str
    crossing_name: str
    estimated_arrival: datetime
    estimated_clearance: datetime
    confidence: float
    source_timestamp: datetime
    is_stale: bool


class AmbulanceLocationUpdate(BaseModel):
    ambulance_id: str = "AMB-MRT-01"
    latitude: float
    longitude: float
    gps_status: str = "active"


class RouteCalculateRequest(BaseModel):
    ambulance_id: str = "AMB-MRT-01"
    start_lat: float
    start_lng: float
    dest_lat: float
    dest_lng: float
    dest_name: str = "Destination Hospital"


class CrossingRiskItem(BaseModel):
    crossing_id: str
    name: str
    latitude: float
    longitude: float
    predicted_status: str
    verified_status: str
    eta_seconds: float
    risk_level: str  # "high", "medium", "low", "unknown"
    reason: str
    predicted_closure_start: Optional[datetime] = None
    predicted_closure_end: Optional[datetime] = None


class RouteOption(BaseModel):
    geometry: List[List[float]]  # [[lat, lng], ...]
    distance_m: float
    duration_sec: float
    crossings_encountered: List[CrossingRiskItem]
    estimated_delay_sec: float
    effective_duration_sec: float
    is_osrm: bool = True


class RouteCalculateResponse(BaseModel):
    ambulance_id: str
    primary_route: RouteOption
    recommended_route: Optional[RouteOption] = None
    reroute_recommended: bool
    recommendation_reason: str
    alerts: List[dict[str, Any]]
    advisory_notice: str = (
        "ADVISORY ONLY: RailClear is not an official railway signalling or gate-control system. "
        "Railway signals, barriers, and authorized railway instructions always take priority."
    )


class AmbulanceAlarmRequest(BaseModel):
    ambulance_id: str = "AMB-MRT-01"
    alarm_type: str = "CRITICAL_CROSSING_DELAY"
    message: str = "Emergency ambulance requesting priority route clearance"
    latitude: Optional[float] = None
    longitude: Optional[float] = None


class TrainIngestRequest(BaseModel):
    train_number: str
    delay_minutes: int = 0
    source_name: str = "Authorized Train Feed"
    source_timestamp: Optional[datetime] = None
    train_name: Optional[str] = None
    direction: Optional[str] = None
    eta_minutes_by_crossing: Optional[dict[str, float]] = None

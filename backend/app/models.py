"""SQLAlchemy ORM models for RailClear (matching PRD Section 8)."""

from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class RailwaySection(Base):
    __tablename__ = "railway_sections"

    section_id = Column(String(64), primary_key=True)
    section_name = Column(String(128), nullable=False)
    start_station = Column(String(128), nullable=False)
    end_station = Column(String(128), nullable=False)
    track_geometry = Column(JSON, nullable=False, default=list)  # list of [lat, lng]

    crossings = relationship("Crossing", back_populates="section")


class Crossing(Base):
    __tablename__ = "crossings"

    crossing_id = Column(String(64), primary_key=True)
    name = Column(String(128), nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    railway_section_id = Column(String(64), ForeignKey("railway_sections.section_id"), nullable=True)
    adjacent_stations = Column(String(256), nullable=True)
    # "level_crossing", "overbridge", "underpass"
    crossing_type = Column(String(32), nullable=False, default="level_crossing")
    # "active", "inactive", "candidate"
    operational_status = Column(String(32), nullable=False, default="active")
    verification_source = Column(String(128), nullable=True)
    last_verified_at = Column(DateTime(timezone=True), nullable=True)

    section = relationship("RailwaySection", back_populates="crossings")
    status = relationship("CrossingStatus", back_populates="crossing", uselist=False, cascade="all, delete-orphan")
    predictions = relationship("TrainPrediction", back_populates="crossing", cascade="all, delete-orphan")
    matches = relationship("TrainCrossingMatch", back_populates="crossing", cascade="all, delete-orphan")


class Train(Base):
    __tablename__ = "trains"

    train_id = Column(String(64), primary_key=True)
    train_number = Column(String(32), nullable=False, unique=True)
    train_name = Column(String(128), nullable=False)
    train_type = Column(String(32), nullable=False, default="Express")
    direction = Column(String(32), nullable=False, default="UP")
    active_status = Column(Boolean, nullable=False, default=True)
    source_name = Column(String(128), nullable=False, default="Sample Timetable Feed")
    last_updated_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    delay_minutes = Column(Integer, nullable=False, default=0)

    routes = relationship("TrainRoute", back_populates="train", cascade="all, delete-orphan", order_by="TrainRoute.sequence_number")
    predictions = relationship("TrainPrediction", back_populates="train", cascade="all, delete-orphan")
    matches = relationship("TrainCrossingMatch", back_populates="train", cascade="all, delete-orphan")


class TrainRoute(Base):
    __tablename__ = "train_routes"

    id = Column(Integer, primary_key=True, autoincrement=True)
    train_id = Column(String(64), ForeignKey("trains.train_id"), nullable=False)
    station_id = Column(String(32), nullable=False)
    station_name = Column(String(128), nullable=False)
    sequence_number = Column(Integer, nullable=False)
    arrival_time = Column(String(16), nullable=True)  # HH:MM
    departure_time = Column(String(16), nullable=True)  # HH:MM
    distance_from_origin = Column(Float, nullable=False, default=0.0)  # km

    train = relationship("Train", back_populates="routes")


class TrainCrossingMatch(Base):
    __tablename__ = "train_crossing_matches"

    id = Column(Integer, primary_key=True, autoincrement=True)
    train_id = Column(String(64), ForeignKey("trains.train_id"), nullable=False)
    crossing_id = Column(String(64), ForeignKey("crossings.crossing_id"), nullable=False)
    match_basis = Column(String(128), nullable=False)
    confidence = Column(Float, nullable=False, default=0.9)
    distance_from_prev_station_km = Column(Float, nullable=False, default=2.5)
    prev_station_id = Column(String(32), nullable=False)
    next_station_id = Column(String(32), nullable=False)

    train = relationship("Train", back_populates="matches")
    crossing = relationship("Crossing", back_populates="matches")


class TrainPrediction(Base):
    __tablename__ = "train_predictions"

    prediction_id = Column(String(64), primary_key=True)
    train_id = Column(String(64), ForeignKey("trains.train_id"), nullable=False)
    crossing_id = Column(String(64), ForeignKey("crossings.crossing_id"), nullable=False)
    estimated_arrival = Column(DateTime(timezone=True), nullable=False)
    estimated_clearance = Column(DateTime(timezone=True), nullable=False)
    confidence = Column(Float, nullable=False, default=0.8)
    source_timestamp = Column(DateTime(timezone=True), nullable=False)
    is_stale = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    train = relationship("Train", back_populates="predictions")
    crossing = relationship("Crossing", back_populates="predictions")


class CrossingStatus(Base):
    __tablename__ = "crossing_status"

    status_id = Column(String(64), primary_key=True)
    crossing_id = Column(String(64), ForeignKey("crossings.crossing_id"), nullable=False, unique=True)
    # Predicted states: "Train Approaching (Predicted)", "Expected Closure (Predicted)", "Clear (Predicted)", "Stale Data", "Unknown"
    predicted_status = Column(String(64), nullable=False, default="Unknown")
    # Verified states: "Verified Open", "Verified Closed", "Unverified"
    verified_status = Column(String(64), nullable=False, default="Unverified")
    source = Column(String(128), nullable=False, default="Prediction Engine")
    timestamp = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    verification_details = Column(Text, nullable=True)

    crossing = relationship("Crossing", back_populates="status")


class Ambulance(Base):
    __tablename__ = "ambulances"

    ambulance_id = Column(String(64), primary_key=True)
    callsign = Column(String(64), nullable=False)
    driver_name = Column(String(128), nullable=True)
    current_lat = Column(Float, nullable=False)
    current_lng = Column(Float, nullable=False)
    destination_name = Column(String(128), nullable=True)
    destination_lat = Column(Float, nullable=True)
    destination_lng = Column(Float, nullable=True)
    current_route = Column(JSON, nullable=True)
    location_timestamp = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    gps_status = Column(String(32), nullable=False, default="active")


class RouteHistory(Base):
    __tablename__ = "route_history"

    route_id = Column(String(64), primary_key=True)
    ambulance_id = Column(String(64), ForeignKey("ambulances.ambulance_id"), nullable=False)
    original_route = Column(JSON, nullable=False)
    recommended_route = Column(JSON, nullable=True)
    estimated_time = Column(Float, nullable=False)  # seconds
    time_saved_sec = Column(Float, nullable=False, default=0.0)
    recommendation_reason = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class AuditEvent(Base):
    __tablename__ = "audit_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    event_type = Column(String(64), nullable=False)
    entity_type = Column(String(64), nullable=False)
    entity_id = Column(String(64), nullable=False)
    actor = Column(String(128), nullable=False, default="system")
    details = Column(JSON, nullable=False, default=dict)
    record_hash = Column(String(128), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

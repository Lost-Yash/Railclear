"""FastAPI application entrypoint for RailClear MVP."""

from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List
import json

from fastapi import Depends, FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from .database import Base, SessionLocal, engine, get_db
from .models import (
    Ambulance,
    AuditEvent,
    Crossing,
    CrossingStatus,
    RailwaySection,
    RouteHistory,
    Train,
    TrainCrossingMatch,
    TrainPrediction,
)
from .schemas import (
    AmbulanceAlarmRequest,
    AmbulanceLocationUpdate,
    CrossingCreate,
    CrossingOut,
    CrossingUpdate,
    CrossingVerifyRequest,
    RouteCalculateRequest,
    RouteCalculateResponse,
    TrainIngestRequest,
)
from .seed import compute_hash, ensure_extra_ambulances, seed_database
from .services.osm_sync_service import sync_meerut_osm_crossings
from .services.prediction_service import refresh_crossing_predictions, run_demo_scenario
from .services.routing_service import calculate_ambulance_routes
from .services.train_feed_service import (
    apply_train_live_update,
    get_feed_configuration,
    sync_live_trains_from_api,
)


class ConnectionManager:
    """Manages active WebSocket clients for live crossing & alert broadcasts."""

    def __init__(self) -> None:
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, event: Dict[str, Any]) -> None:
        dead: List[WebSocket] = []
        payload = json.dumps(event, default=str)
        for conn in self.active_connections:
            try:
                await conn.send_text(payload)
            except Exception:
                dead.append(conn)
        for d in dead:
            self.disconnect(d)


ws_manager = ConnectionManager()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
        ensure_extra_ambulances(db)
        refresh_crossing_predictions(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="RailClear API",
    description="Intelligent Railway Crossing Monitoring & Emergency Ambulance Navigation System (Meerut MVP)",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check():
    return {"status": "ok", "service": "RailClear", "region": "Meerut, UP, India"}


@app.get("/api/sections")
def list_sections(db: Session = Depends(get_db)):
    return db.query(RailwaySection).all()


@app.get("/api/crossings", response_model=List[CrossingOut])
def list_crossings(db: Session = Depends(get_db)):
    refresh_crossing_predictions(db)
    return db.query(Crossing).all()


@app.post("/api/crossings", response_model=CrossingOut, status_code=201)
async def create_crossing(payload: CrossingCreate, db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    cid = payload.crossing_id or f"LC-MRT-{int(now.timestamp())}"
    if db.query(Crossing).filter(Crossing.crossing_id == cid).first():
        raise HTTPException(status_code=400, detail="Crossing ID already exists")

    crossing = Crossing(
        crossing_id=cid,
        name=payload.name,
        latitude=payload.latitude,
        longitude=payload.longitude,
        railway_section_id=payload.railway_section_id,
        adjacent_stations=payload.adjacent_stations,
        crossing_type=payload.crossing_type,
        operational_status=payload.operational_status,
        verification_source=payload.verification_source or "Admin Manual Entry",
        last_verified_at=now,
    )
    db.add(crossing)
    db.add(
        CrossingStatus(
            status_id=f"ST-{cid}",
            crossing_id=cid,
            predicted_status="Clear (Predicted)" if payload.crossing_type == "level_crossing" else "Clear (Predicted)",
            verified_status="Unverified",
            source="Admin Registration",
            timestamp=now,
        )
    )
    audit = {"action": "create_crossing", "crossing_id": cid, "name": payload.name}
    db.add(
        AuditEvent(
            event_type="CROSSING_CREATED",
            entity_type="Crossing",
            entity_id=cid,
            actor="admin",
            details=audit,
            record_hash=compute_hash(audit),
        )
    )
    db.commit()
    db.refresh(crossing)
    await ws_manager.broadcast({"type": "crossings_updated", "crossing_id": cid})
    return crossing


@app.put("/api/crossings/{crossing_id}", response_model=CrossingOut)
async def update_crossing(crossing_id: str, payload: CrossingUpdate, db: Session = Depends(get_db)):
    crossing = db.query(Crossing).filter(Crossing.crossing_id == crossing_id).first()
    if not crossing:
        raise HTTPException(status_code=404, detail="Crossing not found")

    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(crossing, field, val)
    crossing.last_verified_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(crossing)
    await ws_manager.broadcast({"type": "crossings_updated", "crossing_id": crossing_id})
    return crossing


@app.post("/api/crossings/{crossing_id}/verify", response_model=CrossingOut)
async def verify_crossing_status(crossing_id: str, payload: CrossingVerifyRequest, db: Session = Depends(get_db)):
    crossing = db.query(Crossing).filter(Crossing.crossing_id == crossing_id).first()
    if not crossing:
        raise HTTPException(status_code=404, detail="Crossing not found")

    now = datetime.now(timezone.utc)
    st = db.query(CrossingStatus).filter(CrossingStatus.crossing_id == crossing_id).first()
    if st:
        st.verified_status = payload.verified_status
        st.source = payload.source
        st.verification_details = payload.verification_details
        st.timestamp = now

    crossing.last_verified_at = now
    crossing.verification_source = payload.source
    audit = {"crossing_id": crossing_id, "verified_status": payload.verified_status, "source": payload.source}
    db.add(
        AuditEvent(
            event_type="CROSSING_VERIFIED",
            entity_type="Crossing",
            entity_id=crossing_id,
            actor=payload.source,
            details=audit,
            record_hash=compute_hash(audit),
        )
    )
    db.commit()
    db.refresh(crossing)
    await ws_manager.broadcast(
        {
            "type": "status_verified",
            "crossing_id": crossing_id,
            "verified_status": payload.verified_status,
            "message": f"VERIFIED: {crossing.name} marked {payload.verified_status} by {payload.source}",
        }
    )
    return crossing


@app.get("/api/trains")
def list_trains(db: Session = Depends(get_db)):
    trains = db.query(Train).all()
    result = []
    for t in trains:
        result.append(
            {
                "train_id": t.train_id,
                "train_number": t.train_number,
                "train_name": t.train_name,
                "train_type": t.train_type,
                "direction": t.direction,
                "active_status": t.active_status,
                "source_name": t.source_name,
                "last_updated_at": t.last_updated_at,
                "delay_minutes": t.delay_minutes,
                "matched_crossings": [
                    {
                        "crossing_id": m.crossing_id,
                        "match_basis": m.match_basis,
                        "confidence": m.confidence,
                    }
                    for m in t.matches
                ],
            }
        )
    return result


@app.post("/api/trains/{train_id}/delay")
async def update_train_delay(train_id: str, payload: Dict[str, int], db: Session = Depends(get_db)):
    train = db.query(Train).filter(Train.train_id == train_id).first()
    if not train:
        raise HTTPException(status_code=404, detail="Train not found")

    delay_minutes = int(payload.get("delay_minutes", 0))
    delta = delay_minutes - train.delay_minutes
    now = datetime.now(timezone.utc)
    train.delay_minutes = delay_minutes
    train.last_updated_at = now

    preds = db.query(TrainPrediction).filter(TrainPrediction.train_id == train_id).all()
    if preds:
        for p in preds:
            p.estimated_arrival = p.estimated_arrival + timedelta(minutes=delta)
            p.estimated_clearance = p.estimated_clearance + timedelta(minutes=delta)
            p.source_timestamp = now
            p.is_stale = False
    else:
        for idx, m in enumerate(train.matches):
            arr = now + timedelta(minutes=max(2, 4 + idx * 3 + delay_minutes))
            db.add(
                TrainPrediction(
                    prediction_id=f"PRD-{train.train_number}-{idx}-{int(now.timestamp())}",
                    train_id=train.train_id,
                    crossing_id=m.crossing_id,
                    estimated_arrival=arr,
                    estimated_clearance=arr + timedelta(minutes=5),
                    confidence=round(m.confidence * 0.92, 2),
                    source_timestamp=now,
                    is_stale=False,
                )
            )

    audit = {"train_id": train_id, "delay_minutes": delay_minutes}
    db.add(
        AuditEvent(
            event_type="TRAIN_DELAY_UPDATED",
            entity_type="Train",
            entity_id=train_id,
            actor="operator",
            details=audit,
            record_hash=compute_hash(audit),
        )
    )
    db.commit()
    refresh_crossing_predictions(db)
    await ws_manager.broadcast(
        {
            "type": "train_delay_updated",
            "train_id": train_id,
            "delay_minutes": delay_minutes,
            "message": f"Train {train.train_number} ({train.train_name}) delay updated to {delay_minutes}m.",
        }
    )
    return {"status": "updated", "train_id": train_id, "delay_minutes": delay_minutes}


@app.post("/api/crossings/sync-osm")
async def sync_osm_crossings(db: Session = Depends(get_db)):
    result = await sync_meerut_osm_crossings(db)
    await ws_manager.broadcast({"type": "crossings_updated", "message": result.get("message", "OSM sync complete")})
    return result


@app.get("/api/trains/feed-status")
def train_feed_status():
    return get_feed_configuration()


@app.post("/api/trains/sync-live")
async def sync_live_trains(db: Session = Depends(get_db)):
    result = await sync_live_trains_from_api(db)
    await ws_manager.broadcast({"type": "train_feed_synced", "message": result.get("message", "Live train sync complete")})
    return result


@app.post("/api/trains/ingest")
async def ingest_train_update(payload: TrainIngestRequest, db: Session = Depends(get_db)):
    result = apply_train_live_update(
        db,
        train_number=payload.train_number,
        delay_minutes=payload.delay_minutes,
        source_name=payload.source_name,
        source_timestamp=payload.source_timestamp,
        eta_minutes_override=payload.eta_minutes_by_crossing,
        train_name=payload.train_name,
        direction=payload.direction,
    )
    refresh_crossing_predictions(db)
    await ws_manager.broadcast(
        {
            "type": "train_feed_ingested",
            "train_number": payload.train_number,
            "message": f"Ingested live update for Train {payload.train_number} (delay {payload.delay_minutes}m) from {payload.source_name}.",
        }
    )
    return result


@app.get("/api/predictions")
def list_predictions(db: Session = Depends(get_db)):
    refresh_crossing_predictions(db)
    preds = db.query(TrainPrediction).order_by(TrainPrediction.estimated_arrival.asc()).all()
    out = []
    for p in preds:
        out.append(
            {
                "prediction_id": p.prediction_id,
                "train_id": p.train_id,
                "train_number": p.train.train_number if p.train else "",
                "train_name": p.train.train_name if p.train else "",
                "crossing_id": p.crossing_id,
                "crossing_name": p.crossing.name if p.crossing else "",
                "estimated_arrival": p.estimated_arrival,
                "estimated_clearance": p.estimated_clearance,
                "confidence": p.confidence,
                "source_timestamp": p.source_timestamp,
                "is_stale": p.is_stale,
            }
        )
    return out


@app.post("/api/simulate/{scenario}")
async def trigger_scenario(scenario: str, db: Session = Depends(get_db)):
    try:
        result = run_demo_scenario(db, scenario)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await ws_manager.broadcast({"type": "scenario_triggered", **result})
    return result


@app.get("/api/ambulances")
def list_ambulances(db: Session = Depends(get_db)):
    return db.query(Ambulance).all()


@app.post("/api/ambulance/location")
async def update_ambulance_location(payload: AmbulanceLocationUpdate, db: Session = Depends(get_db)):
    amb = db.query(Ambulance).filter(Ambulance.ambulance_id == payload.ambulance_id).first()
    if not amb:
        raise HTTPException(status_code=404, detail="Ambulance not found")
    now = datetime.now(timezone.utc)
    amb.current_lat = payload.latitude
    amb.current_lng = payload.longitude
    amb.gps_status = payload.gps_status
    amb.location_timestamp = now
    db.commit()
    await ws_manager.broadcast(
        {
            "type": "ambulance_moved",
            "ambulance_id": amb.ambulance_id,
            "latitude": amb.current_lat,
            "longitude": amb.current_lng,
            "timestamp": now.isoformat(),
        }
    )
    return {"status": "updated", "ambulance_id": amb.ambulance_id, "timestamp": now}


@app.post("/api/ambulance/route", response_model=RouteCalculateResponse)
async def route_ambulance(payload: RouteCalculateRequest, db: Session = Depends(get_db)):
    refresh_crossing_predictions(db)
    result = await calculate_ambulance_routes(db, payload)
    await ws_manager.broadcast(
        {
            "type": "route_calculated",
            "ambulance_id": payload.ambulance_id,
            "reroute_recommended": result.reroute_recommended,
            "message": result.recommendation_reason,
        }
    )
    return result


@app.post("/api/ambulance/alarm")
async def send_ambulance_alarm(payload: AmbulanceAlarmRequest, db: Session = Depends(get_db)):
    amb = db.query(Ambulance).filter(Ambulance.ambulance_id == payload.ambulance_id).first()
    if not amb:
        raise HTTPException(status_code=404, detail="Ambulance not found")

    now = datetime.now(timezone.utc)
    lat = payload.latitude if payload.latitude is not None else amb.current_lat
    lng = payload.longitude if payload.longitude is not None else amb.current_lng

    alarm_details = {
        "ambulance_id": amb.ambulance_id,
        "callsign": amb.callsign,
        "driver_name": amb.driver_name,
        "alarm_type": payload.alarm_type,
        "message": payload.message,
        "latitude": lat,
        "longitude": lng,
        "destination_name": amb.destination_name,
        "timestamp": now.isoformat(),
    }

    event = AuditEvent(
        event_type="AMBULANCE_EMERGENCY_ALARM",
        entity_type="Ambulance",
        entity_id=amb.ambulance_id,
        actor=amb.driver_name or amb.callsign,
        details=alarm_details,
        record_hash=compute_hash(alarm_details),
    )
    db.add(event)
    db.commit()
    db.refresh(event)

    await ws_manager.broadcast(
        {
            "type": "emergency_alarm",
            "id": event.id,
            **alarm_details,
        }
    )
    return {"status": "alarm_sent", "id": event.id, **alarm_details}


@app.get("/api/ambulance/alarms")
def list_ambulance_alarms(db: Session = Depends(get_db)):
    events = (
        db.query(AuditEvent)
        .filter(AuditEvent.event_type == "AMBULANCE_EMERGENCY_ALARM")
        .order_by(AuditEvent.id.desc())
        .limit(15)
        .all()
    )
    return [
        {
            "id": e.id,
            "created_at": e.created_at,
            **(e.details or {}),
        }
        for e in events
    ]


@app.get("/api/routes/history")
def get_route_history(db: Session = Depends(get_db)):
    return db.query(RouteHistory).order_by(RouteHistory.created_at.desc()).limit(20).all()


@app.get("/api/dashboard/summary")
def dashboard_summary(db: Session = Depends(get_db)):
    refresh_crossing_predictions(db)
    crossings = db.query(Crossing).all()
    level_crossings = [c for c in crossings if c.crossing_type == "level_crossing" and c.operational_status == "active"]
    stale_count = sum(1 for c in level_crossings if c.status and c.status.predicted_status == "Stale Data")
    risk_count = sum(
        1
        for c in level_crossings
        if c.status
        and (
            c.status.verified_status == "Verified Closed"
            or c.status.predicted_status in ("Train Approaching (Predicted)", "Expected Closure (Predicted)")
        )
    )
    trains = db.query(Train).all()
    routes = db.query(RouteHistory).all()
    total_time_saved = sum(r.time_saved_sec for r in routes)
    verified_count = sum(1 for c in crossings if c.verification_source)
    verified_pct = round((verified_count / len(crossings)) * 100.0, 1) if crossings else 0.0
    audit_events = db.query(AuditEvent).order_by(AuditEvent.id.desc()).limit(15).all()
    return {
        "total_crossings": len(crossings),
        "active_level_crossings": len(level_crossings),
        "at_risk_crossings": risk_count,
        "stale_crossings": stale_count,
        "active_trains": len(trains),
        "verified_crossings_pct": verified_pct,
        "routes_calculated_count": len(routes),
        "total_time_saved_sec": round(total_time_saved, 1),
        "data_source_health": "Stale / Degraded" if stale_count > 0 else "Healthy (Sample Timetable Feed)",
        "recent_audit_events": [
            {
                "id": e.id,
                "event_type": e.event_type,
                "entity_id": e.entity_id,
                "actor": e.actor,
                "record_hash": e.record_hash[:16] + "...",
                "created_at": e.created_at,
            }
            for e in audit_events
        ],
    }


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)

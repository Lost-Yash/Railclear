"""Pluggable live train-running data adapter for RailClear.

Supports:
1. Authorized third-party live train status API (e.g., RapidAPI IRCTC / IndianRailAPI)
   configured via environment variables in `backend/.env`.
2. Direct push ingestion via `POST /api/trains/ingest` for NTES/CRIS/partner webhooks
   or local testing scripts.

All ingested train timings strictly update PREDICTED crossing windows only — never
VERIFIED gate status — per RailClear PRD safety requirements (FR-02, FR-05).
"""

import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
import httpx
from sqlalchemy.orm import Session

from ..models import AuditEvent, Train, TrainPrediction
from ..seed import compute_hash
from .prediction_service import refresh_crossing_predictions

# Configure via environment variables (see backend/.env.example)
LIVE_TRAIN_API_URL = os.getenv("RAILCLEAR_TRAIN_API_URL", "").strip()
LIVE_TRAIN_API_KEY = os.getenv("RAILCLEAR_TRAIN_API_KEY", "").strip()
LIVE_TRAIN_API_HOST = os.getenv("RAILCLEAR_TRAIN_API_HOST", "").strip()
DEFAULT_SECTION_SPEED_KMPH = float(os.getenv("RAILCLEAR_SECTION_SPEED_KMPH", "65"))
CLEARANCE_BUFFER_MINUTES = int(os.getenv("RAILCLEAR_CLEARANCE_BUFFER_MIN", "5"))


def get_feed_configuration() -> Dict[str, Any]:
    """Return non-secret status of the live train feed configuration."""
    configured = bool(LIVE_TRAIN_API_URL and LIVE_TRAIN_API_KEY)
    return {
        "live_api_configured": configured,
        "provider_url_set": bool(LIVE_TRAIN_API_URL),
        "api_key_set": bool(LIVE_TRAIN_API_KEY),
        "api_host": LIVE_TRAIN_API_HOST or None,
        "section_speed_kmph": DEFAULT_SECTION_SPEED_KMPH,
        "clearance_buffer_minutes": CLEARANCE_BUFFER_MINUTES,
        "mode": "Authorized Live API" if configured else "Sample Timetable / Push Ingest Ready",
    }


def apply_train_live_update(
    db: Session,
    train_number: str,
    delay_minutes: int,
    source_name: str,
    source_timestamp: Optional[datetime] = None,
    eta_minutes_override: Optional[Dict[str, float]] = None,
    train_name: Optional[str] = None,
    direction: Optional[str] = None,
) -> Dict[str, Any]:
    """Apply a live running update to a train and recompute its crossing predictions.

    Note: Does NOT alter any crossing's verified_status.
    """
    now = datetime.now(timezone.utc)
    src_ts = source_timestamp or now
    if src_ts.tzinfo is None:
        src_ts = src_ts.replace(tzinfo=timezone.utc)

    train = db.query(Train).filter(Train.train_number == train_number).first()
    if not train:
        # Unknown train number — do not invent route matches silently
        return {
            "train_number": train_number,
            "status": "skipped_unmatched",
            "reason": "Train number not registered in RailClear crossing matches.",
        }

    if train_name:
        train.train_name = train_name
    if direction:
        train.direction = direction

    old_delay = train.delay_minutes
    delay_delta = delay_minutes - old_delay
    train.delay_minutes = delay_minutes
    train.source_name = source_name
    train.last_updated_at = src_ts

    updated_predictions = 0
    existing_preds = db.query(TrainPrediction).filter(TrainPrediction.train_id == train.train_id).all()

    if eta_minutes_override:
        # Replace predictions for explicitly supplied crossing ETAs
        for crossing_id, eta_min in eta_minutes_override.items():
            est_arr = src_ts + timedelta(minutes=max(0.0, float(eta_min)))
            est_clr = est_arr + timedelta(minutes=CLEARANCE_BUFFER_MINUTES)
            pred = next((p for p in existing_preds if p.crossing_id == crossing_id), None)
            if pred:
                pred.estimated_arrival = est_arr
                pred.estimated_clearance = est_clr
                pred.source_timestamp = src_ts
                pred.is_stale = False
            else:
                db.add(
                    TrainPrediction(
                        prediction_id=f"PRD-LIVE-{train.train_number}-{crossing_id}-{int(now.timestamp())}",
                        train_id=train.train_id,
                        crossing_id=crossing_id,
                        estimated_arrival=est_arr,
                        estimated_clearance=est_clr,
                        confidence=0.90,
                        source_timestamp=src_ts,
                        is_stale=False,
                    )
                )
            updated_predictions += 1
    elif existing_preds:
        for pred in existing_preds:
            pred.estimated_arrival = pred.estimated_arrival + timedelta(minutes=delay_delta)
            pred.estimated_clearance = pred.estimated_clearance + timedelta(minutes=delay_delta)
            pred.source_timestamp = src_ts
            pred.is_stale = False
            updated_predictions += 1
    else:
        # Compute travel time from matched distance_from_prev_station_km using section speed
        for idx, match in enumerate(train.matches):
            travel_min = (match.distance_from_prev_station_km / max(DEFAULT_SECTION_SPEED_KMPH, 10.0)) * 60.0
            est_arr = src_ts + timedelta(minutes=max(1.0, travel_min + delay_minutes + idx * 2.0))
            est_clr = est_arr + timedelta(minutes=CLEARANCE_BUFFER_MINUTES)
            db.add(
                TrainPrediction(
                    prediction_id=f"PRD-LIVE-{train.train_number}-{idx}-{int(now.timestamp())}",
                    train_id=train.train_id,
                    crossing_id=match.crossing_id,
                    estimated_arrival=est_arr,
                    estimated_clearance=est_clr,
                    confidence=round(match.confidence * 0.92, 2),
                    source_timestamp=src_ts,
                    is_stale=False,
                )
            )
            updated_predictions += 1

    audit_payload = {
        "train_number": train.train_number,
        "delay_minutes": delay_minutes,
        "source_name": source_name,
        "updated_predictions": updated_predictions,
        "source_timestamp": src_ts.isoformat(),
    }
    db.add(
        AuditEvent(
            event_type="TRAIN_FEED_INGEST",
            entity_type="Train",
            entity_id=train.train_id,
            actor=source_name,
            details=audit_payload,
            record_hash=compute_hash(audit_payload),
        )
    )
    db.commit()
    return {"train_number": train.train_number, "status": "updated", **audit_payload}


async def sync_live_trains_from_api(db: Session) -> Dict[str, Any]:
    """Pull live status for tracked trains from the configured external API."""
    if not LIVE_TRAIN_API_URL or not LIVE_TRAIN_API_KEY:
        return {
            "status": "not_configured",
            "updated": 0,
            "message": (
                "No live train API key configured. Set RAILCLEAR_TRAIN_API_URL and "
                "RAILCLEAR_TRAIN_API_KEY in backend/.env (see backend/.env.example), "
                "or push updates to POST /api/trains/ingest."
            ),
        }

    headers: Dict[str, str] = {"x-rapidapi-key": LIVE_TRAIN_API_KEY}
    if LIVE_TRAIN_API_HOST:
        headers["x-rapidapi-host"] = LIVE_TRAIN_API_HOST

    trains = db.query(Train).filter(Train.active_status == True).all()
    results: List[Dict[str, Any]] = []
    errors: List[str] = []

    async with httpx.AsyncClient(timeout=10.0) as client:
        for train in trains:
            url = LIVE_TRAIN_API_URL.replace("{train_number}", train.train_number)
            try:
                resp = await client.get(url, headers=headers)
                resp.raise_for_status()
                body = resp.json()
                # Support common response shapes (RapidAPI IRCTC / custom JSON)
                data = body.get("data", body) if isinstance(body, dict) else {}
                delay = int(
                    data.get("delay_minutes")
                    or data.get("delay")
                    or data.get("late_mins")
                    or 0
                )
                results.append(
                    apply_train_live_update(
                        db,
                        train_number=train.train_number,
                        delay_minutes=delay,
                        source_name="Authorized Live Train API",
                    )
                )
            except Exception as exc:
                errors.append(f"{train.train_number}: {exc}")

    refresh_crossing_predictions(db)
    return {
        "status": "ok" if not errors else "partial",
        "updated": len(results),
        "errors": errors,
        "results": results,
        "message": (
            f"Synced {len(results)} train(s) from live API."
            + (f" ({len(errors)} failed)" if errors else "")
        ),
    }

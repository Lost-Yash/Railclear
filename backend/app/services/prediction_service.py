"""Prediction, staleness detection, and scenario simulation service."""

from datetime import datetime, timedelta, timezone
from typing import List
from sqlalchemy.orm import Session

from ..models import AuditEvent, Crossing, CrossingStatus, Train, TrainPrediction
from ..seed import compute_hash

STALE_THRESHOLD_MINUTES = 15
CLOSURE_LEAD_MINUTES = 3


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def refresh_crossing_predictions(db: Session) -> List[CrossingStatus]:
    """Recompute predicted_status for every active level crossing from TrainPrediction records."""
    now = datetime.now(timezone.utc)
    crossings = db.query(Crossing).filter(Crossing.operational_status == "active").all()
    updated_statuses: List[CrossingStatus] = []

    for crossing in crossings:
        status = db.query(CrossingStatus).filter(CrossingStatus.crossing_id == crossing.crossing_id).first()
        if not status:
            continue

        if crossing.crossing_type != "level_crossing":
            status.predicted_status = "Clear (Predicted)"
            status.timestamp = now
            updated_statuses.append(status)
            continue

        preds = (
            db.query(TrainPrediction)
            .filter(TrainPrediction.crossing_id == crossing.crossing_id)
            .order_by(TrainPrediction.estimated_arrival.asc())
            .all()
        )

        if not preds:
            status.predicted_status = "Clear (Predicted)"
            status.source = "Prediction Engine (No active train window)"
            status.timestamp = now
            updated_statuses.append(status)
            continue

        # Check staleness of newest prediction
        newest_source_ts = max(ensure_utc(p.source_timestamp) for p in preds)
        age_minutes = (now - newest_source_ts).total_seconds() / 60.0

        if age_minutes > STALE_THRESHOLD_MINUTES:
            for p in preds:
                p.is_stale = True
            status.predicted_status = "Stale Data"
            status.source = f"Prediction Engine (Source aged {int(age_minutes)}m)"
            status.timestamp = now
            updated_statuses.append(status)
            continue

        # Evaluate active or approaching windows
        new_pred_state = "Clear (Predicted)"
        for p in preds:
            p.is_stale = False
            arr = ensure_utc(p.estimated_arrival)
            clr = ensure_utc(p.estimated_clearance)
            gate_close_est = arr - timedelta(minutes=CLOSURE_LEAD_MINUTES)

            if gate_close_est <= now <= clr:
                new_pred_state = "Expected Closure (Predicted)"
                break
            if now < gate_close_est <= now + timedelta(minutes=12):
                new_pred_state = "Train Approaching (Predicted)"
                break

        status.predicted_status = new_pred_state
        status.source = "Sample Timetable Prediction Engine"
        status.timestamp = now
        updated_statuses.append(status)

    db.commit()
    return updated_statuses


def run_demo_scenario(db: Session, scenario: str) -> dict:
    """Trigger a controlled MVP demonstration scenario."""
    now = datetime.now(timezone.utc)

    if scenario == "approaching_train":
        # Clear old predictions for LC-MRT-02 / LC-MRT-03 and set fresh imminent window
        db.query(TrainPrediction).filter(TrainPrediction.crossing_id.in_(["LC-MRT-02", "LC-MRT-03"])).delete(synchronize_session=False)
        db.add_all(
            [
                TrainPrediction(
                    prediction_id=f"PRD-{int(now.timestamp())}-1",
                    train_id="TRN-12017",
                    crossing_id="LC-MRT-03",
                    estimated_arrival=now + timedelta(minutes=3),
                    estimated_clearance=now + timedelta(minutes=9),
                    confidence=0.91,
                    source_timestamp=now,
                    is_stale=False,
                ),
                TrainPrediction(
                    prediction_id=f"PRD-{int(now.timestamp())}-2",
                    train_id="TRN-12017",
                    crossing_id="LC-MRT-02",
                    estimated_arrival=now + timedelta(minutes=7),
                    estimated_clearance=now + timedelta(minutes=12),
                    confidence=0.89,
                    source_timestamp=now,
                    is_stale=False,
                ),
            ]
        )
        # Reset verified status on LC-MRT-03 to Unverified so prediction distinction is clear
        st = db.query(CrossingStatus).filter(CrossingStatus.crossing_id == "LC-MRT-03").first()
        if st:
            st.verified_status = "Unverified"
            st.verification_details = None
        msg = "Triggered Approaching Train scenario: 12017 Dehradun Shatabdi approaching LC-MRT-03 & LC-MRT-02."

    elif scenario == "verified_closed":
        st = db.query(CrossingStatus).filter(CrossingStatus.crossing_id == "LC-MRT-03").first()
        if st:
            st.verified_status = "Verified Closed"
            st.source = "Authorized Railway Operator (Gate Cabin LC-30)"
            st.verification_details = "Manual gate closure confirmed by authorized operator"
            st.timestamp = now
        msg = "Verified Gate Closure recorded on LC-MRT-03 (Baghpat Road Crossing)."

    elif scenario == "stale_data":
        stale_ts = now - timedelta(minutes=28)
        for p in db.query(TrainPrediction).all():
            p.source_timestamp = stale_ts
            p.is_stale = True
        msg = "Simulated train-feed outage: source timestamps aged by 28 minutes (Stale Data)."

    elif scenario == "reset":
        db.query(TrainPrediction).delete()
        db.add_all(
            [
                TrainPrediction(
                    prediction_id="PRD-001",
                    train_id="TRN-12017",
                    crossing_id="LC-MRT-02",
                    estimated_arrival=now + timedelta(minutes=6),
                    estimated_clearance=now + timedelta(minutes=11),
                    confidence=0.88,
                    source_timestamp=now,
                    is_stale=False,
                ),
                TrainPrediction(
                    prediction_id="PRD-002",
                    train_id="TRN-12017",
                    crossing_id="LC-MRT-03",
                    estimated_arrival=now + timedelta(minutes=3),
                    estimated_clearance=now + timedelta(minutes=9),
                    confidence=0.86,
                    source_timestamp=now,
                    is_stale=False,
                ),
            ]
        )
        for st in db.query(CrossingStatus).all():
            if st.crossing_id in ("LC-MRT-04", "ROB-MRT-01"):
                st.verified_status = "Verified Open"
            else:
                st.verified_status = "Unverified"
                st.verification_details = None
        msg = "Reset Meerut MVP demo state."

    else:
        raise ValueError(f"Unknown scenario: {scenario}")

    payload = {"scenario": scenario, "message": msg, "timestamp": now.isoformat()}
    db.add(
        AuditEvent(
            event_type="DEMO_SCENARIO",
            entity_type="System",
            entity_id=scenario,
            actor="admin",
            details=payload,
            record_hash=compute_hash(payload),
        )
    )
    db.commit()
    refresh_crossing_predictions(db)
    return payload

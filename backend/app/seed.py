"""Initial Meerut seed data for RailClear MVP."""

import hashlib
import json
from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session

from .models import (
    Ambulance,
    AuditEvent,
    Crossing,
    CrossingStatus,
    RailwaySection,
    Train,
    TrainCrossingMatch,
    TrainPrediction,
    TrainRoute,
)


def compute_hash(payload: dict) -> str:
    raw = json.dumps(payload, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def seed_database(db: Session) -> None:
    """Populate initial Meerut railway sections, crossings, trains, and ambulances if empty."""
    if db.query(Crossing).count() > 0:
        return

    now = datetime.now(timezone.utc)

    # 1. Railway Sections in Meerut
    sections = [
        RailwaySection(
            section_id="SEC-DEL-SRE",
            section_name="Delhi–Meerut–Saharanpur Main Line",
            start_station="Mohiuddinpur (MUZ)",
            end_station="Daurala (DRLA)",
            track_geometry=[
                [28.8640, 77.6190],
                [28.8980, 77.6380],
                [28.9380, 77.6580],
                [28.9722, 77.6754],
                [29.0168, 77.6845],
                [29.0510, 77.6940],
                [29.1150, 77.7020],
            ],
        ),
        RailwaySection(
            section_id="SEC-MTC-HPU",
            section_name="Meerut City–Hapur Branch Line",
            start_station="Meerut City (MTC)",
            end_station="Kharkhauda (KHKN)",
            track_geometry=[
                [28.9722, 77.6754],
                [28.9480, 77.6950],
                [28.9180, 77.7180],
                [28.8750, 77.7350],
                [28.8400, 77.7400],
            ],
        ),
    ]
    db.add_all(sections)

    # 2. Meerut Crossings (Level Crossings + Overbridges/Underpasses separated)
    crossings_data = [
        {
            "crossing_id": "LC-MRT-01",
            "name": "Mohiuddinpur Level Crossing (LC-24)",
            "latitude": 28.8685,
            "longitude": 77.6215,
            "railway_section_id": "SEC-DEL-SRE",
            "adjacent_stations": "Mohiuddinpur (MUZ) – Partapur (PRTP)",
            "crossing_type": "level_crossing",
            "operational_status": "active",
            "verification_source": "Meerut OpenStreetMap + Field Survey",
            "predicted_status": "Clear (Predicted)",
            "verified_status": "Unverified",
        },
        {
            "crossing_id": "LC-MRT-02",
            "name": "Partapur Industrial Crossing (LC-27)",
            "latitude": 28.9025,
            "longitude": 77.6405,
            "railway_section_id": "SEC-DEL-SRE",
            "adjacent_stations": "Partapur (PRTP) – Meerut City (MTC)",
            "crossing_type": "level_crossing",
            "operational_status": "active",
            "verification_source": "Meerut OpenStreetMap + Field Survey",
            "predicted_status": "Train Approaching (Predicted)",
            "verified_status": "Unverified",
        },
        {
            "crossing_id": "LC-MRT-03",
            "name": "Baghpat Road / Lisari Crossing (LC-30)",
            "latitude": 28.9540,
            "longitude": 77.6665,
            "railway_section_id": "SEC-DEL-SRE",
            "adjacent_stations": "Partapur (PRTP) – Meerut City (MTC)",
            "crossing_type": "level_crossing",
            "operational_status": "active",
            "verification_source": "Meerut OpenStreetMap + Field Survey",
            "predicted_status": "Expected Closure (Predicted)",
            "verified_status": "Unverified",
        },
        {
            "crossing_id": "LC-MRT-04",
            "name": "Kankar Khera / Rohta Road Crossing (LC-33)",
            "latitude": 28.9955,
            "longitude": 77.6805,
            "railway_section_id": "SEC-DEL-SRE",
            "adjacent_stations": "Meerut City (MTC) – Meerut Cantt (MUT)",
            "crossing_type": "level_crossing",
            "operational_status": "active",
            "verification_source": "Meerut OpenStreetMap + Field Survey",
            "predicted_status": "Clear (Predicted)",
            "verified_status": "Verified Open",
        },
        {
            "crossing_id": "LC-MRT-05",
            "name": "Modipuram / Pabli Khas Crossing (LC-37)",
            "latitude": 29.0545,
            "longitude": 77.6948,
            "railway_section_id": "SEC-DEL-SRE",
            "adjacent_stations": "Meerut Cantt (MUT) – Pabli Khas (PQY)",
            "crossing_type": "level_crossing",
            "operational_status": "active",
            "verification_source": "Meerut OpenStreetMap + Field Survey",
            "predicted_status": "Clear (Predicted)",
            "verified_status": "Unverified",
        },
        {
            "crossing_id": "LC-MRT-06",
            "name": "Nauchandi / Hapur Road Crossing (LC-04B)",
            "latitude": 28.9485,
            "longitude": 77.6955,
            "railway_section_id": "SEC-MTC-HPU",
            "adjacent_stations": "Meerut City (MTC) – Kharkhauda (KHKN)",
            "crossing_type": "level_crossing",
            "operational_status": "active",
            "verification_source": "Meerut OpenStreetMap + Field Survey",
            "predicted_status": "Clear (Predicted)",
            "verified_status": "Unverified",
        },
        {
            "crossing_id": "LC-MRT-07",
            "name": "Lohiya Nagar / Bijli Bamba Crossing (LC-08B)",
            "latitude": 28.9185,
            "longitude": 77.7175,
            "railway_section_id": "SEC-MTC-HPU",
            "adjacent_stations": "Meerut City (MTC) – Kharkhauda (KHKN)",
            "crossing_type": "level_crossing",
            "operational_status": "active",
            "verification_source": "Meerut OpenStreetMap + Field Survey",
            "predicted_status": "Clear (Predicted)",
            "verified_status": "Unverified",
        },
        {
            "crossing_id": "ROB-MRT-01",
            "name": "Delhi Road Flyover (Overbridge)",
            "latitude": 28.9690,
            "longitude": 77.6740,
            "railway_section_id": "SEC-DEL-SRE",
            "adjacent_stations": "Meerut City (MTC)",
            "crossing_type": "overbridge",
            "operational_status": "active",
            "verification_source": "Meerut Municipal Road Network",
            "predicted_status": "Clear (Predicted)",
            "verified_status": "Verified Open",
        },
    ]

    for item in crossings_data:
        crossing = Crossing(
            crossing_id=item["crossing_id"],
            name=item["name"],
            latitude=item["latitude"],
            longitude=item["longitude"],
            railway_section_id=item["railway_section_id"],
            adjacent_stations=item["adjacent_stations"],
            crossing_type=item["crossing_type"],
            operational_status=item["operational_status"],
            verification_source=item["verification_source"],
            last_verified_at=now,
        )
        db.add(crossing)
        db.add(
            CrossingStatus(
                status_id=f"ST-{item['crossing_id']}",
                crossing_id=item["crossing_id"],
                predicted_status=item["predicted_status"],
                verified_status=item["verified_status"],
                source="Sample Timetable Prediction Engine",
                timestamp=now,
                verification_details="Initial MVP seed state" if item["verified_status"] != "Unverified" else None,
            )
        )

    # 3. Sample Trains
    trains = [
        Train(
            train_id="TRN-12017",
            train_number="12017",
            train_name="Dehradun Shatabdi Express",
            train_type="Shatabdi",
            direction="UP (Delhi -> Saharanpur)",
            active_status=True,
            source_name="Sample Timetable Feed",
            last_updated_at=now,
            delay_minutes=4,
        ),
        Train(
            train_id="TRN-14511",
            train_number="14511",
            train_name="Nauchandi Express",
            train_type="Express",
            direction="UP (Hapur -> Meerut -> Saharanpur)",
            active_status=True,
            source_name="Sample Timetable Feed",
            last_updated_at=now,
            delay_minutes=0,
        ),
        Train(
            train_id="TRN-04403",
            train_number="04403",
            train_name="Delhi–Saharanpur MEMU",
            train_type="MEMU",
            direction="UP (Delhi -> Saharanpur)",
            active_status=True,
            source_name="Sample Timetable Feed",
            last_updated_at=now,
            delay_minutes=2,
        ),
    ]
    db.add_all(trains)

    # Train routes
    routes = [
        TrainRoute(train_id="TRN-12017", station_id="MUZ", station_name="Mohiuddinpur", sequence_number=1, arrival_time="07:45", departure_time="07:46", distance_from_origin=52.0),
        TrainRoute(train_id="TRN-12017", station_id="PRTP", station_name="Partapur", sequence_number=2, arrival_time="07:52", departure_time="07:53", distance_from_origin=58.0),
        TrainRoute(train_id="TRN-12017", station_id="MTC", station_name="Meerut City", sequence_number=3, arrival_time="08:02", departure_time="08:05", distance_from_origin=67.0),
        TrainRoute(train_id="TRN-12017", station_id="MUT", station_name="Meerut Cantt", sequence_number=4, arrival_time="08:11", departure_time="08:13", distance_from_origin=72.0),
        TrainRoute(train_id="TRN-14511", station_id="KHKN", station_name="Kharkhauda", sequence_number=1, arrival_time="08:30", departure_time="08:31", distance_from_origin=18.0),
        TrainRoute(train_id="TRN-14511", station_id="MTC", station_name="Meerut City", sequence_number=2, arrival_time="08:50", departure_time="08:55", distance_from_origin=35.0),
        TrainRoute(train_id="TRN-04403", station_id="PRTP", station_name="Partapur", sequence_number=1, arrival_time="09:10", departure_time="09:11", distance_from_origin=58.0),
        TrainRoute(train_id="TRN-04403", station_id="MTC", station_name="Meerut City", sequence_number=2, arrival_time="09:24", departure_time="09:26", distance_from_origin=67.0),
    ]
    db.add_all(routes)

    # 4. Train-to-Crossing Matches
    matches = [
        TrainCrossingMatch(train_id="TRN-12017", crossing_id="LC-MRT-01", match_basis="Section SEC-DEL-SRE station sequence", confidence=0.95, distance_from_prev_station_km=1.2, prev_station_id="MUZ", next_station_id="PRTP"),
        TrainCrossingMatch(train_id="TRN-12017", crossing_id="LC-MRT-02", match_basis="Section SEC-DEL-SRE station sequence", confidence=0.94, distance_from_prev_station_km=1.1, prev_station_id="PRTP", next_station_id="MTC"),
        TrainCrossingMatch(train_id="TRN-12017", crossing_id="LC-MRT-03", match_basis="Section SEC-DEL-SRE station sequence", confidence=0.93, distance_from_prev_station_km=6.8, prev_station_id="PRTP", next_station_id="MTC"),
        TrainCrossingMatch(train_id="TRN-12017", crossing_id="LC-MRT-04", match_basis="Section SEC-DEL-SRE station sequence", confidence=0.92, distance_from_prev_station_km=2.6, prev_station_id="MTC", next_station_id="MUT"),
        TrainCrossingMatch(train_id="TRN-14511", crossing_id="LC-MRT-07", match_basis="Section SEC-MTC-HPU branch sequence", confidence=0.90, distance_from_prev_station_km=9.0, prev_station_id="KHKN", next_station_id="MTC"),
        TrainCrossingMatch(train_id="TRN-14511", crossing_id="LC-MRT-06", match_basis="Section SEC-MTC-HPU branch sequence", confidence=0.91, distance_from_prev_station_km=13.5, prev_station_id="KHKN", next_station_id="MTC"),
        TrainCrossingMatch(train_id="TRN-04403", crossing_id="LC-MRT-02", match_basis="Section SEC-DEL-SRE station sequence", confidence=0.93, distance_from_prev_station_km=1.1, prev_station_id="PRTP", next_station_id="MTC"),
        TrainCrossingMatch(train_id="TRN-04403", crossing_id="LC-MRT-03", match_basis="Section SEC-DEL-SRE station sequence", confidence=0.93, distance_from_prev_station_km=6.8, prev_station_id="PRTP", next_station_id="MTC"),
    ]
    db.add_all(matches)

    # 5. Initial active predictions (so the demo immediately shows approaching train risk on LC-MRT-02 & LC-MRT-03)
    predictions = [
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
    db.add_all(predictions)

    # 6. Initial Ambulances (Multi-ambulance Meerut fleet)
    ambulances = [
        Ambulance(
            ambulance_id="AMB-MRT-01",
            callsign="108-MEERUT-01",
            driver_name="Rajesh Kumar",
            current_lat=28.9480,
            current_lng=77.6480,
            destination_name="LLRM Medical College, Garh Road",
            destination_lat=28.9606,
            destination_lng=77.7453,
            location_timestamp=now,
            gps_status="active",
        ),
        Ambulance(
            ambulance_id="AMB-MRT-02",
            callsign="108-MEERUT-02",
            driver_name="Amit Sharma",
            current_lat=29.0120,
            current_lng=77.6650,
            destination_name="PL Sharma District Hospital",
            destination_lat=28.9835,
            destination_lng=77.7061,
            location_timestamp=now,
            gps_status="active",
        ),
        Ambulance(
            ambulance_id="AMB-MRT-03",
            callsign="108-MEERUT-03",
            driver_name="Sandeep Verma",
            current_lat=28.9050,
            current_lng=77.7080,
            destination_name="Anand Hospital, Garh Road",
            destination_lat=28.9672,
            destination_lng=77.7346,
            location_timestamp=now,
            gps_status="active",
        ),
    ]
    db.add_all(ambulances)

    # 7. Audit event
    audit_payload = {"action": "seed_mvp", "crossings_count": len(crossings_data), "trains_count": len(trains)}
    db.add(
        AuditEvent(
            event_type="SYSTEM_SEED",
            entity_type="System",
            entity_id="MEERUT-MVP",
            actor="system",
            details=audit_payload,
            record_hash=compute_hash(audit_payload),
        )
    )

    db.commit()


def ensure_extra_ambulances(db: Session) -> None:
    """Ensure multi-ambulance fleet records exist even on pre-existing databases."""
    now = datetime.now(timezone.utc)
    extras = [
        ("AMB-MRT-02", "108-MEERUT-02", "Amit Sharma", 29.0120, 77.6650, "PL Sharma District Hospital", 28.9835, 77.7061),
        ("AMB-MRT-03", "108-MEERUT-03", "Sandeep Verma", 28.9050, 77.7080, "Anand Hospital, Garh Road", 28.9672, 77.7346),
    ]
    added = False
    for aid, callsign, driver, lat, lng, dname, dlat, dlng in extras:
        if not db.query(Ambulance).filter(Ambulance.ambulance_id == aid).first():
            db.add(
                Ambulance(
                    ambulance_id=aid,
                    callsign=callsign,
                    driver_name=driver,
                    current_lat=lat,
                    current_lng=lng,
                    destination_name=dname,
                    destination_lat=dlat,
                    destination_lng=dlng,
                    location_timestamp=now,
                    gps_status="active",
                )
            )
            added = True
    if added:
        db.commit()

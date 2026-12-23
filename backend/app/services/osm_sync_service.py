"""OpenStreetMap Overpass API importer for real Meerut railway level crossings."""

from datetime import datetime, timezone
from typing import Any, Dict, List
import httpx
from sqlalchemy.orm import Session

from ..models import AuditEvent, Crossing, CrossingStatus
from ..seed import compute_hash

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
# Meerut District / Corridor bounding box (south, west, north, east)
MEERUT_BBOX = (28.83, 77.58, 29.15, 77.78)


async def sync_meerut_osm_crossings(db: Session) -> Dict[str, Any]:
    """Fetch real railway=level_crossing nodes in Meerut from OpenStreetMap Overpass API."""
    south, west, north, east = MEERUT_BBOX
    query = f"""
    [out:json][timeout:15];
    (
      node["railway"="level_crossing"]({south},{west},{north},{east});
    );
    out body;
    """

    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
            resp = await client.post(OVERPASS_URL, data={"data": query})
            resp.raise_for_status()
            elements: List[Dict[str, Any]] = resp.json().get("elements", [])
    except Exception as exc:
        return {
            "status": "error",
            "imported": 0,
            "skipped": 0,
            "message": f"Could not reach Overpass API ({exc}). Existing verified crossings remain active.",
        }

    now = datetime.now(timezone.utc)
    imported = 0
    skipped = 0

    for el in elements:
        osm_id = el.get("id")
        lat = el.get("lat")
        lng = el.get("lon")
        if osm_id is None or lat is None or lng is None:
            continue

        cid = f"OSM-LC-{osm_id}"
        existing = db.query(Crossing).filter(Crossing.crossing_id == cid).first()
        if existing:
            skipped += 1
            continue

        # Skip if very close (< ~120m) to an already-seeded crossing
        near_existing = False
        for c in db.query(Crossing).all():
            if abs(c.latitude - lat) < 0.0011 and abs(c.longitude - lng) < 0.0011:
                near_existing = True
                break
        if near_existing:
            skipped += 1
            continue

        tags = el.get("tags", {})
        name = tags.get("name") or tags.get("ref") or f"Meerut OSM Level Crossing ({osm_id})"

        crossing = Crossing(
            crossing_id=cid,
            name=name,
            latitude=float(lat),
            longitude=float(lng),
            railway_section_id="SEC-DEL-SRE",
            adjacent_stations="Meerut Corridor (OSM Import)",
            crossing_type="level_crossing",
            operational_status="active",
            verification_source=f"OpenStreetMap Overpass (node/{osm_id})",
            last_verified_at=now,
        )
        db.add(crossing)
        db.add(
            CrossingStatus(
                status_id=f"ST-{cid}",
                crossing_id=cid,
                predicted_status="Clear (Predicted)",
                verified_status="Unverified",
                source="OpenStreetMap Overpass Import",
                timestamp=now,
            )
        )
        imported += 1

    payload = {"imported": imported, "skipped": skipped, "total_osm_nodes": len(elements)}
    db.add(
        AuditEvent(
            event_type="OSM_CROSSINGS_SYNC",
            entity_type="Crossing",
            entity_id="MEERUT-OSM",
            actor="admin",
            details=payload,
            record_hash=compute_hash(payload),
        )
    )
    db.commit()
    return {
        "status": "ok",
        **payload,
        "message": f"Synced {imported} new Meerut level crossings from OpenStreetMap ({skipped} already present/nearby).",
    }

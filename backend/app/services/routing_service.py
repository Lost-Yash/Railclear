"""Crossing-aware ambulance routing and alternative route recommendation service."""

import math
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
import httpx
from sqlalchemy.orm import Session

from ..models import Ambulance, Crossing, CrossingStatus, RouteHistory, TrainPrediction
from ..schemas import CrossingRiskItem, RouteCalculateRequest, RouteCalculateResponse, RouteOption
from .prediction_service import CLOSURE_LEAD_MINUTES, ensure_utc

OSRM_BASE_URL = "https://router.project-osrm.org/route/v1/driving"
CROSSING_MATCH_RADIUS_M = 140.0
MIN_TIME_SAVED_FOR_REROUTE_SEC = 45.0


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in meters between two WGS84 coordinates."""
    r = 6371000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlmb = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def point_to_segment_distance_m(
    p_lat: float, p_lng: float, a_lat: float, a_lng: float, b_lat: float, b_lng: float
) -> float:
    """Approximate minimum distance in meters from point P to segment AB."""
    # Local equirectangular projection around Meerut (~28.98N)
    lat_scale = 111320.0
    lng_scale = 111320.0 * math.cos(math.radians(p_lat))

    px, py = p_lng * lng_scale, p_lat * lat_scale
    ax, ay = a_lng * lng_scale, a_lat * lat_scale
    bx, by = b_lng * lng_scale, b_lat * lat_scale

    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)

    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    proj_x = ax + t * dx
    proj_y = ay + t * dy
    return math.hypot(px - proj_x, py - proj_y)


async def fetch_osrm_routes(
    start_lat: float, start_lng: float, dest_lat: float, dest_lng: float, via: Optional[Tuple[float, float]] = None
) -> List[Dict[str, Any]]:
    """Query OSRM driving routes (with alternatives). Returns empty list on failure."""
    coords = f"{start_lng},{start_lat}"
    if via is not None:
        coords += f";{via[1]},{via[0]}"
    coords += f";{dest_lng},{dest_lat}"

    url = f"{OSRM_BASE_URL}/{coords}?alternatives=true&overview=full&geometries=geojson"
    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(url)
            if resp.status_code == 200:
                data = resp.json()
                return data.get("routes", [])
    except Exception:
        return []
    return []


def build_fallback_route(
    start_lat: float, start_lng: float, dest_lat: float, dest_lng: float, detour_via: Optional[Tuple[float, float]] = None
) -> Dict[str, Any]:
    """Generate a fallback route when OSRM is unavailable."""
    points: List[List[float]] = [[start_lng, start_lat]]
    if detour_via:
        points.append([detour_via[1], detour_via[0]])
    else:
        # Midpoint that passes near Baghpat Road / Meerut City corridor if crossing central Meerut
        mid_lat = (start_lat + dest_lat) / 2.0
        mid_lng = (start_lng + dest_lng) / 2.0
        points.append([mid_lng, mid_lat])
    points.append([dest_lng, dest_lat])

    dist = 0.0
    for i in range(len(points) - 1):
        dist += haversine_m(points[i][1], points[i][0], points[i + 1][1], points[i + 1][0])
    # Average urban ambulance speed ~ 32 km/h (8.9 m/s)
    duration = dist / 8.9
    return {"geometry": {"coordinates": points}, "distance": dist, "duration": duration, "is_osrm": False}


def evaluate_route_crossings(
    db: Session,
    route_coords_lat_lng: List[List[float]],
    total_duration_sec: float,
    total_distance_m: float,
) -> Tuple[List[CrossingRiskItem], float]:
    """Identify level crossings along a route and estimate delay risk."""
    now = datetime.now(timezone.utc)
    crossings = (
        db.query(Crossing)
        .filter(Crossing.operational_status == "active", Crossing.crossing_type == "level_crossing")
        .all()
    )

    encountered: List[CrossingRiskItem] = []
    total_delay_sec = 0.0

    # Precompute cumulative distances along route
    cum_dist = [0.0]
    for i in range(len(route_coords_lat_lng) - 1):
        d = haversine_m(
            route_coords_lat_lng[i][0],
            route_coords_lat_lng[i][1],
            route_coords_lat_lng[i + 1][0],
            route_coords_lat_lng[i + 1][1],
        )
        cum_dist.append(cum_dist[-1] + d)
    route_len = max(cum_dist[-1], 1.0)

    for crossing in crossings:
        min_dist = float("inf")
        best_seg_idx = 0
        for i in range(len(route_coords_lat_lng) - 1):
            d = point_to_segment_distance_m(
                crossing.latitude,
                crossing.longitude,
                route_coords_lat_lng[i][0],
                route_coords_lat_lng[i][1],
                route_coords_lat_lng[i + 1][0],
                route_coords_lat_lng[i + 1][1],
            )
            if d < min_dist:
                min_dist = d
                best_seg_idx = i

        if min_dist > CROSSING_MATCH_RADIUS_M:
            continue

        frac = cum_dist[best_seg_idx] / route_len
        eta_sec = frac * total_duration_sec
        eta_dt = now + timedelta(seconds=eta_sec)

        status = db.query(CrossingStatus).filter(CrossingStatus.crossing_id == crossing.crossing_id).first()
        pred_status = status.predicted_status if status else "Unknown"
        ver_status = status.verified_status if status else "Unverified"

        risk_level = "low"
        reason = "No train closure predicted during ambulance ETA."
        closure_start = None
        closure_end = None

        if ver_status == "Verified Closed":
            risk_level = "high"
            reason = "VERIFIED CLOSED by authorized source."
            total_delay_sec += 360.0
        elif pred_status == "Stale Data":
            risk_level = "unknown"
            reason = "Train data is STALE; cannot confirm crossing clearance."
            total_delay_sec += 120.0
        else:
            preds = (
                db.query(TrainPrediction)
                .filter(TrainPrediction.crossing_id == crossing.crossing_id, TrainPrediction.is_stale == False)
                .all()
            )
            for p in preds:
                arr = ensure_utc(p.estimated_arrival)
                clr = ensure_utc(p.estimated_clearance)
                win_start = arr - timedelta(minutes=CLOSURE_LEAD_MINUTES)
                if win_start <= eta_dt <= clr:
                    risk_level = "high"
                    wait_sec = max(120.0, (clr - eta_dt).total_seconds())
                    total_delay_sec += wait_sec
                    closure_start = win_start
                    closure_end = clr
                    reason = (
                        f"PREDICTED CLOSURE: Ambulance ETA overlaps train window "
                        f"(~{int(wait_sec // 60)}m {int(wait_sec % 60)}s delay)."
                    )
                    break

        encountered.append(
            CrossingRiskItem(
                crossing_id=crossing.crossing_id,
                name=crossing.name,
                latitude=crossing.latitude,
                longitude=crossing.longitude,
                predicted_status=pred_status,
                verified_status=ver_status,
                eta_seconds=round(eta_sec, 1),
                risk_level=risk_level,
                reason=reason,
                predicted_closure_start=closure_start,
                predicted_closure_end=closure_end,
            )
        )

    encountered.sort(key=lambda c: c.eta_seconds)
    return encountered, total_delay_sec


def to_route_option(db: Session, raw_route: Dict[str, Any]) -> RouteOption:
    coords_lng_lat = raw_route["geometry"]["coordinates"]
    coords_lat_lng = [[pt[1], pt[0]] for pt in coords_lng_lat]
    dist_m = float(raw_route["distance"])
    dur_sec = float(raw_route["duration"])
    encountered, delay_sec = evaluate_route_crossings(db, coords_lat_lng, dur_sec, dist_m)
    return RouteOption(
        geometry=coords_lat_lng,
        distance_m=round(dist_m, 1),
        duration_sec=round(dur_sec, 1),
        crossings_encountered=encountered,
        estimated_delay_sec=round(delay_sec, 1),
        effective_duration_sec=round(dur_sec + delay_sec, 1),
        is_osrm=raw_route.get("is_osrm", True),
    )


async def calculate_ambulance_routes(db: Session, req: RouteCalculateRequest) -> RouteCalculateResponse:
    """Calculate primary route, check crossings, and find a faster alternative if delayed."""
    raw_routes = await fetch_osrm_routes(req.start_lat, req.start_lng, req.dest_lat, req.dest_lng)
    if not raw_routes:
        raw_routes = [build_fallback_route(req.start_lat, req.start_lng, req.dest_lat, req.dest_lng)]

    options = [to_route_option(db, r) for r in raw_routes]
    primary = options[0]

    has_risk = any(c.risk_level in ("high", "unknown") for c in primary.crossings_encountered)

    # If primary has risk and OSRM only gave 1 route, try routing via Delhi Road Flyover (ROB-MRT-01) or Garh Road
    if has_risk and len(options) == 1:
        flyover = db.query(Crossing).filter(Crossing.crossing_type == "overbridge").first()
        via_pt = (flyover.latitude, flyover.longitude) if flyover else (28.9690, 77.6740)
        detour_raw = await fetch_osrm_routes(req.start_lat, req.start_lng, req.dest_lat, req.dest_lng, via=via_pt)
        if detour_raw:
            options.append(to_route_option(db, detour_raw[0]))
        else:
            options.append(to_route_option(db, build_fallback_route(req.start_lat, req.start_lng, req.dest_lat, req.dest_lng, detour_via=via_pt)))

    best_alt: Optional[RouteOption] = None
    reroute_recommended = False
    reason = "Primary route is clear of predicted crossing delays."

    if has_risk and len(options) > 1:
        candidates = sorted(options[1:], key=lambda o: o.effective_duration_sec)
        candidate = candidates[0]
        time_saved = primary.effective_duration_sec - candidate.effective_duration_sec
        if time_saved >= MIN_TIME_SAVED_FOR_REROUTE_SEC:
            best_alt = candidate
            reroute_recommended = True
            reason = (
                f"Alternative route avoids crossing delay and saves ~{int(time_saved // 60)}m "
                f"{int(time_saved % 60)}s (effective ETA {int(candidate.effective_duration_sec // 60)}m)."
            )
        else:
            reason = "Crossing risk detected on primary route, but no faster alternative route is currently available."
    elif has_risk:
        reason = "Crossing risk detected on primary route, and no reliable alternative route is available."

    alerts: List[Dict[str, Any]] = []
    for c in primary.crossings_encountered:
        if c.risk_level == "high":
            label = "VERIFIED" if c.verified_status == "Verified Closed" else "PREDICTED"
            alerts.append(
                {
                    "severity": "critical",
                    "label": label,
                    "crossing_id": c.crossing_id,
                    "title": f"{label}: {c.name}",
                    "message": c.reason,
                }
            )
        elif c.risk_level == "unknown":
            alerts.append(
                {
                    "severity": "warning",
                    "label": "STALE DATA",
                    "crossing_id": c.crossing_id,
                    "title": f"STALE DATA: {c.name}",
                    "message": c.reason,
                }
            )

    if reroute_recommended:
        alerts.append(
            {
                "severity": "info",
                "label": "REROUTE",
                "title": "Faster Alternative Route Recommended",
                "message": reason,
            }
        )

    # Persist ambulance state and route history
    now = datetime.now(timezone.utc)
    amb = db.query(Ambulance).filter(Ambulance.ambulance_id == req.ambulance_id).first()
    if amb:
        amb.current_lat = req.start_lat
        amb.current_lng = req.start_lng
        amb.destination_name = req.dest_name
        amb.destination_lat = req.dest_lat
        amb.destination_lng = req.dest_lng
        amb.location_timestamp = now
        amb.current_route = (best_alt or primary).geometry

    db.add(
        RouteHistory(
            route_id=f"RT-{int(now.timestamp() * 1000)}",
            ambulance_id=req.ambulance_id,
            original_route=primary.geometry,
            recommended_route=best_alt.geometry if best_alt else None,
            estimated_time=(best_alt or primary).effective_duration_sec,
            time_saved_sec=max(0.0, primary.effective_duration_sec - (best_alt or primary).effective_duration_sec),
            recommendation_reason=reason,
        )
    )
    db.commit()

    return RouteCalculateResponse(
        ambulance_id=req.ambulance_id,
        primary_route=primary,
        recommended_route=best_alt,
        reroute_recommended=reroute_recommended,
        recommendation_reason=reason,
        alerts=alerts,
    )

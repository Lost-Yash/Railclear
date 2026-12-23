"""End-to-end API tests for RailClear Meerut MVP."""

from fastapi.testclient import TestClient
from app.main import app


def test_health_and_seeded_crossings():
    with TestClient(app) as client:
        res = client.get("/api/health")
        assert res.status_code == 200
        assert res.json()["status"] == "ok"

        crossings = client.get("/api/crossings")
        assert crossings.status_code == 200
        data = crossings.json()
        assert len(data) >= 8
        assert any(c["crossing_id"] == "LC-MRT-03" for c in data)


def test_scenario_stale_and_verify_distinction():
    with TestClient(app) as client:
        client.post("/api/simulate/reset")
        # Trigger stale data scenario
        stale_res = client.post("/api/simulate/stale_data")
        assert stale_res.status_code == 200

        crossings = client.get("/api/crossings").json()
        lc3 = next(c for c in crossings if c["crossing_id"] == "LC-MRT-03")
        assert lc3["status"]["predicted_status"] == "Stale Data"
        assert lc3["status"]["verified_status"] == "Unverified"

        # Reset and verify gate closed
        client.post("/api/simulate/reset")
        ver_res = client.post(
            "/api/crossings/LC-MRT-03/verify",
            json={"verified_status": "Verified Closed", "source": "Test Operator"},
        )
        assert ver_res.status_code == 200
        assert ver_res.json()["status"]["verified_status"] == "Verified Closed"


def test_ambulance_route_and_reroute():
    with TestClient(app) as client:
        client.post("/api/simulate/approaching_train")
        res = client.post(
            "/api/ambulance/route",
            json={
                "ambulance_id": "AMB-MRT-01",
                "start_lat": 28.948,
                "start_lng": 77.648,
                "dest_lat": 28.9606,
                "dest_lng": 77.7453,
                "dest_name": "LLRM Medical College, Garh Road",
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert "primary_route" in body
        assert "ADVISORY ONLY" in body["advisory_notice"]
        client.post("/api/simulate/reset")


def test_multi_ambulance_and_train_delay():
    with TestClient(app) as client:
        ambs = client.get("/api/ambulances")
        assert ambs.status_code == 200
        assert len(ambs.json()) >= 3

        delay_res = client.post("/api/trains/TRN-12017/delay", json={"delay_minutes": 10})
        assert delay_res.status_code == 200
        assert delay_res.json()["delay_minutes"] == 10

        summary = client.get("/api/dashboard/summary")
        assert summary.status_code == 200
        assert "verified_crossings_pct" in summary.json()

        alarm_res = client.post(
            "/api/ambulance/alarm",
            json={
                "ambulance_id": "AMB-MRT-01",
                "alarm_type": "CRITICAL_CROSSING_DELAY",
                "message": "Test SOS crossing blocked",
            },
        )
        assert alarm_res.status_code == 200
        assert alarm_res.json()["status"] == "alarm_sent"

        alarms = client.get("/api/ambulance/alarms")
        assert alarms.status_code == 200
        assert len(alarms.json()) >= 1
        client.post("/api/simulate/reset")


def test_train_feed_status_and_ingest():
    with TestClient(app) as client:
        status_res = client.get("/api/trains/feed-status")
        assert status_res.status_code == 200
        assert "live_api_configured" in status_res.json()

        ingest_res = client.post(
            "/api/trains/ingest",
            json={
                "train_number": "12017",
                "delay_minutes": 8,
                "source_name": "Test Partner Feed",
                "eta_minutes_by_crossing": {"LC-MRT-03": 4, "LC-MRT-02": 9},
            },
        )
        assert ingest_res.status_code == 200
        assert ingest_res.json()["status"] == "updated"

        # Ensure ingest never sets verified_status
        crossings = client.get("/api/crossings").json()
        lc3 = next(c for c in crossings if c["crossing_id"] == "LC-MRT-03")
        assert lc3["status"]["verified_status"] == "Unverified"

        sync_res = client.post("/api/trains/sync-live")
        assert sync_res.status_code == 200
        assert sync_res.json()["status"] in ("not_configured", "ok", "partial")
        client.post("/api/simulate/reset")

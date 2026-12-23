# RAILCLEAR — Intelligent Railway Crossing Monitoring & Emergency Ambulance Navigation System

**Initial Release:** Meerut Web MVP (`v1.0`)  
*Smarter Routes. Faster Emergencies. Safer Journeys.*

## Project Structure
- `backend/` — Python + FastAPI + SQLAlchemy (SQLite by default, PostgreSQL/PostGIS-ready) + WebSockets
  - `app/models.py` — PRD Section 8 entities (`Crossings`, `RailwaySections`, `Trains`, `TrainRoutes`, `TrainCrossingMatch`, `TrainPredictions`, `CrossingStatus`, `Ambulances`, `RouteHistory`, `AuditEvent`)
  - `app/seed.py` — Verified Meerut crossings, railway sections, sample trains, and initial ambulance
  - `app/services/prediction_service.py` — Arrival/closure window prediction, staleness detection (`Stale Data`), and MVP demo scenarios
  - `app/services/routing_service.py` — OSRM road routing (with offline fallback), crossing-on-route detection, and alternative route recommendation
  - `tests/test_api.py` — Pytest API verification suite
- `frontend/` — React + TypeScript + Tailwind CSS + Leaflet (OpenStreetMap)
  - Role views: **Ambulance Navigation**, **Coordinator Monitor**, and **Admin & Demo Controls**

## Running Locally

### 1. Start the Backend (FastAPI)
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

### 2. Start the Frontend (Vite + React)
```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173` in your browser.

## Safety Notice
RailClear is an **advisory information and navigation system**, not an official railway signalling or gate-control system. Predicted train windows are always displayed separately from verified gate statuses. Railway signals, barriers, and authorized railway instructions always take priority.

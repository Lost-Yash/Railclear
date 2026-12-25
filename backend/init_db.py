"""Initialize, seed, and inspect the RailClear database (SQLite or PostgreSQL).

Usage (from backend/):
    .\\.venv\\Scripts\\python.exe init_db.py
"""

from sqlalchemy import inspect, text

from app.database import Base, DATABASE_URL, SessionLocal, engine
from app.models import (  # noqa: F401
    Ambulance,
    AuditEvent,
    Crossing,
    CrossingStatus,
    RailwaySection,
    RouteHistory,
    Train,
    TrainCrossingMatch,
    TrainPrediction,
    TrainRoute,
)
from app.seed import ensure_extra_ambulances, seed_database
from app.services.prediction_service import refresh_crossing_predictions


def main() -> None:
    print(f"Initializing RailClear database: {DATABASE_URL}")
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        seed_database(db)
        ensure_extra_ambulances(db)
        refresh_crossing_predictions(db)

        inspector = inspect(engine)
        tables = sorted(inspector.get_table_names())
        print("\nTables and row counts:")
        for table in tables:
            count = db.execute(text(f"SELECT COUNT(*) FROM {table}")).scalar()
            print(f"  - {table:<26} {count} rows")
    finally:
        db.close()

    print("\nDatabase ready.")


if __name__ == "__main__":
    main()

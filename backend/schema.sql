-- RailClear Relational Schema (PostgreSQL + PostGIS)
-- Matches PRD Section 8 and backend/app/models.py

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS railway_sections (
    section_id      VARCHAR(64) PRIMARY KEY,
    section_name    VARCHAR(128) NOT NULL,
    start_station   VARCHAR(128) NOT NULL,
    end_station     VARCHAR(128) NOT NULL,
    track_geometry  JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS crossings (
    crossing_id           VARCHAR(64) PRIMARY KEY,
    name                  VARCHAR(128) NOT NULL,
    latitude              DOUBLE PRECISION NOT NULL,
    longitude             DOUBLE PRECISION NOT NULL,
    railway_section_id    VARCHAR(64) REFERENCES railway_sections(section_id),
    adjacent_stations     VARCHAR(256),
    crossing_type         VARCHAR(32) NOT NULL DEFAULT 'level_crossing',
    operational_status    VARCHAR(32) NOT NULL DEFAULT 'active',
    verification_source   VARCHAR(128),
    last_verified_at      TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_crossings_section ON crossings (railway_section_id);
CREATE INDEX IF NOT EXISTS idx_crossings_type_status ON crossings (crossing_type, operational_status);
CREATE INDEX IF NOT EXISTS idx_crossings_geom
    ON crossings USING GIST (ST_SetSRID(ST_MakePoint(longitude, latitude), 4326));

CREATE TABLE IF NOT EXISTS trains (
    train_id         VARCHAR(64) PRIMARY KEY,
    train_number     VARCHAR(32) NOT NULL UNIQUE,
    train_name       VARCHAR(128) NOT NULL,
    train_type       VARCHAR(32) NOT NULL DEFAULT 'Express',
    direction        VARCHAR(32) NOT NULL DEFAULT 'UP',
    active_status    BOOLEAN NOT NULL DEFAULT TRUE,
    source_name      VARCHAR(128) NOT NULL DEFAULT 'Sample Timetable Feed',
    last_updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    delay_minutes    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS train_routes (
    id                    SERIAL PRIMARY KEY,
    train_id              VARCHAR(64) NOT NULL REFERENCES trains(train_id) ON DELETE CASCADE,
    station_id            VARCHAR(32) NOT NULL,
    station_name          VARCHAR(128) NOT NULL,
    sequence_number       INTEGER NOT NULL,
    arrival_time          VARCHAR(16),
    departure_time        VARCHAR(16),
    distance_from_origin  DOUBLE PRECISION NOT NULL DEFAULT 0.0
);

CREATE INDEX IF NOT EXISTS idx_train_routes_train_seq ON train_routes (train_id, sequence_number);

CREATE TABLE IF NOT EXISTS train_crossing_matches (
    id                             SERIAL PRIMARY KEY,
    train_id                       VARCHAR(64) NOT NULL REFERENCES trains(train_id) ON DELETE CASCADE,
    crossing_id                    VARCHAR(64) NOT NULL REFERENCES crossings(crossing_id) ON DELETE CASCADE,
    match_basis                    VARCHAR(128) NOT NULL,
    confidence                     DOUBLE PRECISION NOT NULL DEFAULT 0.9,
    distance_from_prev_station_km  DOUBLE PRECISION NOT NULL DEFAULT 2.5,
    prev_station_id                VARCHAR(32) NOT NULL,
    next_station_id                VARCHAR(32) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tcm_train ON train_crossing_matches (train_id);
CREATE INDEX IF NOT EXISTS idx_tcm_crossing ON train_crossing_matches (crossing_id);

CREATE TABLE IF NOT EXISTS train_predictions (
    prediction_id        VARCHAR(64) PRIMARY KEY,
    train_id             VARCHAR(64) NOT NULL REFERENCES trains(train_id) ON DELETE CASCADE,
    crossing_id          VARCHAR(64) NOT NULL REFERENCES crossings(crossing_id) ON DELETE CASCADE,
    estimated_arrival    TIMESTAMPTZ NOT NULL,
    estimated_clearance  TIMESTAMPTZ NOT NULL,
    confidence           DOUBLE PRECISION NOT NULL DEFAULT 0.8,
    source_timestamp     TIMESTAMPTZ NOT NULL,
    is_stale             BOOLEAN NOT NULL DEFAULT FALSE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_predictions_crossing_eta ON train_predictions (crossing_id, estimated_arrival);

CREATE TABLE IF NOT EXISTS crossing_status (
    status_id             VARCHAR(64) PRIMARY KEY,
    crossing_id           VARCHAR(64) NOT NULL UNIQUE REFERENCES crossings(crossing_id) ON DELETE CASCADE,
    predicted_status      VARCHAR(64) NOT NULL DEFAULT 'Unknown',
    verified_status       VARCHAR(64) NOT NULL DEFAULT 'Unverified',
    source                VARCHAR(128) NOT NULL DEFAULT 'Prediction Engine',
    timestamp             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    verification_details  TEXT
);

CREATE TABLE IF NOT EXISTS ambulances (
    ambulance_id        VARCHAR(64) PRIMARY KEY,
    callsign            VARCHAR(64) NOT NULL,
    driver_name         VARCHAR(128),
    current_lat         DOUBLE PRECISION NOT NULL,
    current_lng         DOUBLE PRECISION NOT NULL,
    destination_name    VARCHAR(128),
    destination_lat     DOUBLE PRECISION,
    destination_lng     DOUBLE PRECISION,
    current_route       JSONB,
    location_timestamp  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    gps_status          VARCHAR(32) NOT NULL DEFAULT 'active'
);

CREATE INDEX IF NOT EXISTS idx_ambulances_geom
    ON ambulances USING GIST (ST_SetSRID(ST_MakePoint(current_lng, current_lat), 4326));

CREATE TABLE IF NOT EXISTS route_history (
    route_id               VARCHAR(64) PRIMARY KEY,
    ambulance_id           VARCHAR(64) NOT NULL REFERENCES ambulances(ambulance_id) ON DELETE CASCADE,
    original_route         JSONB NOT NULL,
    recommended_route      JSONB,
    estimated_time         DOUBLE PRECISION NOT NULL,
    time_saved_sec         DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    recommendation_reason  TEXT NOT NULL,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_events (
    id           SERIAL PRIMARY KEY,
    event_type   VARCHAR(64) NOT NULL,
    entity_type  VARCHAR(64) NOT NULL,
    entity_id    VARCHAR(64) NOT NULL,
    actor        VARCHAR(128) NOT NULL DEFAULT 'system',
    details      JSONB NOT NULL DEFAULT '{}'::jsonb,
    record_hash  VARCHAR(128) NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON audit_events (created_at DESC);

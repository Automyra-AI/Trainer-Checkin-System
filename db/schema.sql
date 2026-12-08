-- Neon (Postgres) schema for the Trainer Check-in System.
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS clients (
  client_id          TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  qr_url             TEXT NOT NULL DEFAULT '',
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled', 'deleted')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  total_sessions     INTEGER NOT NULL DEFAULT 0 CHECK (total_sessions >= 0),
  remaining_sessions INTEGER NOT NULL DEFAULT 0 CHECK (remaining_sessions >= 0)
);

CREATE TABLE IF NOT EXISTS check_ins (
  id                 BIGSERIAL PRIMARY KEY,
  client_id          TEXT NOT NULL REFERENCES clients (client_id),
  name               TEXT NOT NULL DEFAULT '',
  "timestamp"        TIMESTAMPTZ NOT NULL,
  date               DATE NOT NULL,
  manual_override    BOOLEAN NOT NULL DEFAULT false,
  type               TEXT NOT NULL CHECK (type IN ('qr_checkin', 'manual_session', 'late_cancel', 'no_show')),
  sessions_remaining INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS check_ins_client_time_idx ON check_ins (client_id, "timestamp");
CREATE INDEX IF NOT EXISTS check_ins_date_idx ON check_ins (date);

-- Admin accounts for the dashboard login. Passwords are scrypt hashes, never plain text.
CREATE TABLE IF NOT EXISTS admin_users (
  id               BIGSERIAL PRIMARY KEY,
  email            TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  name             TEXT NOT NULL DEFAULT '',
  password_hash    TEXT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT true,
  failed_attempts  INTEGER NOT NULL DEFAULT 0,
  locked_until     TIMESTAMPTZ,
  session_version  INTEGER NOT NULL DEFAULT 1,
  last_login_at    TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

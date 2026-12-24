CREATE TABLE IF NOT EXISTS rima_admin_access (
  email TEXT PRIMARY KEY,
  password_hash TEXT,
  revision INTEGER NOT NULL DEFAULT 0,
  recovery_digest TEXT,
  recovery_expires INTEGER NOT NULL DEFAULT 0,
  recovery_next INTEGER NOT NULL DEFAULT 0
);

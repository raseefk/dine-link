-- V3: Staff Users mapped strictly to a single restaurant tenant + user-bound sessions

CREATE TABLE IF NOT EXISTS staff_users (
  id VARCHAR(64) PRIMARY KEY,
  email VARCHAR(160) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  role VARCHAR(24) NOT NULL DEFAULT 'owner',
  tenant_slug VARCHAR(64) NOT NULL REFERENCES tenants(slug) ON DELETE CASCADE,
  password_hash VARCHAR(120) NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_staff_users_tenant ON staff_users (tenant_slug);
CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_users_email_lower ON staff_users (LOWER(email));

ALTER TABLE staff_sessions
  ADD COLUMN IF NOT EXISTS user_id VARCHAR(64) NULL,
  ADD COLUMN IF NOT EXISTS user_email VARCHAR(160) NULL,
  ADD COLUMN IF NOT EXISTS user_name VARCHAR(120) NULL,
  ADD COLUMN IF NOT EXISTS user_role VARCHAR(24) NULL;

CREATE INDEX IF NOT EXISTS idx_staff_sessions_user ON staff_sessions (user_id);

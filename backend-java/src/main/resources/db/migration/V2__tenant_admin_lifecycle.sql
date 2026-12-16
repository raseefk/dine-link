-- DineLink V2: System Admin Control Plane & Tenant Subscription Lifecycle

ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS owner_name       VARCHAR(120) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS owner_email      VARCHAR(160) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS owner_phone      VARCHAR(48)  NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS city             VARCHAR(80)  NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS country          VARCHAR(80)  NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS address          VARCHAR(255) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS tax_id           VARCHAR(80)  NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS plan             VARCHAR(24)  NOT NULL DEFAULT 'trial',
    ADD COLUMN IF NOT EXISTS billing_cycle    VARCHAR(24)  NOT NULL DEFAULT 'monthly',
    ADD COLUMN IF NOT EXISTS status           VARCHAR(24)  NOT NULL DEFAULT 'active',
    ADD COLUMN IF NOT EXISTS expires_at       BIGINT,
    ADD COLUMN IF NOT EXISTS max_zones        INTEGER      NOT NULL DEFAULT 4,
    ADD COLUMN IF NOT EXISTS max_tables       INTEGER      NOT NULL DEFAULT 40,
    ADD COLUMN IF NOT EXISTS notes            VARCHAR(600) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS suspended_reason VARCHAR(255) NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS suspended_at     BIGINT;

CREATE TABLE IF NOT EXISTS system_admin_config (
    id              SMALLINT PRIMARY KEY CHECK (id = 1),
    passcode_hash   VARCHAR(120) NOT NULL,
    created_at      BIGINT NOT NULL,
    updated_at      BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS system_admin_sessions (
    token_hash      VARCHAR(64) PRIMARY KEY,
    expires_at      BIGINT NOT NULL,
    created_at      BIGINT NOT NULL
);

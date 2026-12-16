-- DineLink Multi-Tenant PostgreSQL Schema
-- Every operational record is strictly isolated by tenant_slug (foreign key to tenants).

CREATE TABLE IF NOT EXISTS tenants (
    slug            VARCHAR(64) PRIMARY KEY,
    name            VARCHAR(120) NOT NULL,
    tagline         VARCHAR(255),
    currency_symbol VARCHAR(8) NOT NULL DEFAULT '₹',
    passcode_hash   VARCHAR(120),
    state_json      JSONB NOT NULL,
    created_at      BIGINT NOT NULL,
    updated_at      BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_sessions (
    token_hash      VARCHAR(64) PRIMARY KEY,
    tenant_slug     VARCHAR(64) NOT NULL REFERENCES tenants(slug) ON DELETE CASCADE,
    expires_at      BIGINT NOT NULL,
    created_at      BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_staff_sessions_tenant
    ON staff_sessions (tenant_slug, expires_at);

CREATE TABLE IF NOT EXISTS tenant_orders (
    id              VARCHAR(80) PRIMARY KEY,
    tenant_slug     VARCHAR(64) NOT NULL REFERENCES tenants(slug) ON DELETE CASCADE,
    ticket_number   VARCHAR(32) NOT NULL,
    zone_id         VARCHAR(64) NOT NULL,
    table_id        VARCHAR(64) NOT NULL,
    table_code      VARCHAR(32) NOT NULL,
    stage           VARCHAR(32) NOT NULL,
    payment_status  VARCHAR(32) NOT NULL,
    payment_method  VARCHAR(32),
    total_amount    INTEGER NOT NULL,
    items_json      JSONB NOT NULL,
    created_at      BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tenant_orders_tenant_created
    ON tenant_orders (tenant_slug, created_at DESC);

CREATE TABLE IF NOT EXISTS tenant_audit_events (
    id              BIGSERIAL PRIMARY KEY,
    tenant_slug     VARCHAR(64) NOT NULL REFERENCES tenants(slug) ON DELETE CASCADE,
    direction       VARCHAR(16) NOT NULL,
    summary         VARCHAR(255) NOT NULL,
    payload_json    JSONB NOT NULL,
    created_at      BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tenant_audit_tenant
    ON tenant_audit_events (tenant_slug, created_at DESC);

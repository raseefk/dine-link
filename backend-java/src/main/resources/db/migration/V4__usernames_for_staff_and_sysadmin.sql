-- V4: Add username + password authentication support for both restaurant staff users and system admin

ALTER TABLE staff_users
    ADD COLUMN IF NOT EXISTS username VARCHAR(64);

UPDATE staff_users
SET username = LOWER(COALESCE(NULLIF(email, ''), tenant_slug || '_owner'))
WHERE username IS NULL;

ALTER TABLE staff_users
    ALTER COLUMN username SET NOT NULL;

ALTER TABLE staff_users
    ALTER COLUMN email DROP NOT NULL;

ALTER TABLE staff_users
    DROP CONSTRAINT IF EXISTS staff_users_email_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_users_username_lower
    ON staff_users (LOWER(username));

ALTER TABLE staff_sessions
    ADD COLUMN IF NOT EXISTS user_username VARCHAR(64);

ALTER TABLE system_admin_config
    ADD COLUMN IF NOT EXISTS username VARCHAR(64) NOT NULL DEFAULT 'sysadmin';

ALTER TABLE system_admin_sessions
    ADD COLUMN IF NOT EXISTS username VARCHAR(64) NOT NULL DEFAULT 'sysadmin';

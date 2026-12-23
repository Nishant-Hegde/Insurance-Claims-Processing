-- Migration 006: First-login mandatory password setup support.
-- Apply after 001_user_session_auth.sql (and 005_db_roles.sql if using claimguard_app):
--   psql -v ON_ERROR_STOP=1 -d <db> -f database/migrations/006_first_login_password_setup.sql
--
-- Changes:
--   1. Adds app_user.must_change_password (boolean NOT NULL DEFAULT false) so existing
--      accounts keep working unchanged while newly provisioned or flagged accounts
--      require a password update on first login.
--   2. Adds app_user.password_updated_at (timestamptz) to record when a user updates
--      their password hash.
--   3. Updates fn_session_principal(char(64)) to return must_change_password so every
--      server-side page and API route enforces the gate from the database.
BEGIN;

ALTER TABLE app_user
    ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS password_updated_at  timestamptz;

DROP FUNCTION IF EXISTS fn_session_principal(char(64));

CREATE FUNCTION fn_session_principal(p_token_hash char(64))
RETURNS TABLE (
    session_id           uuid,
    user_id              uuid,
    email                varchar,
    full_name            varchar,
    role_name            varchar,
    must_change_password boolean
)
LANGUAGE sql STABLE AS $$
    SELECT s.session_id, u.user_id, u.email, u.full_name, r.role_name, u.must_change_password
    FROM   user_session s
    JOIN   app_user u ON u.user_id = s.user_id
    JOIN   app_role r ON r.role_id = u.role_id
    WHERE  s.token_hash = p_token_hash
      AND  s.revoked_at IS NULL
      AND  s.expires_at > now()
      AND  u.is_active;
$$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'claimguard_app') THEN
        EXECUTE 'GRANT EXECUTE ON FUNCTION fn_session_principal(char(64)) TO claimguard_app';
    END IF;
END $$;

COMMIT;

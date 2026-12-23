-- Migration 007: Public policyholder registration & email verification.
-- Apply after 006_first_login_password_setup.sql:
--   psql -v ON_ERROR_STOP=1 -d <db> -f database/migrations/007_public_signup_email_verification.sql
--
-- Changes:
--   1. Adds app_user.email_verified (boolean NOT NULL DEFAULT true) and
--      app_user.email_verified_at (timestamptz) so existing provisioned/seeded
--      accounts remain verified while new public registrations start unverified.
--   2. Creates email_verification_token storing only SHA-256 token hashes with
--      expiration and single-use tracking (used_at).
--   3. Updates fn_session_principal(char(64)) to require u.email_verified = true,
--      blocking unverified accounts at the database session layer.
BEGIN;

ALTER TABLE app_user
    ADD COLUMN IF NOT EXISTS email_verified    boolean     NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'app_user'::regclass
          AND conname = 'ck_app_user_email_verified_at'
    ) THEN
        ALTER TABLE app_user
            ADD CONSTRAINT ck_app_user_email_verified_at
            CHECK (email_verified_at IS NULL OR email_verified = true);
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS email_verification_token (
    token_id    uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid         NOT NULL REFERENCES app_user (user_id) ON DELETE RESTRICT,
    token_hash  char(64)     NOT NULL UNIQUE,
    created_at  timestamptz  NOT NULL DEFAULT now(),
    expires_at  timestamptz  NOT NULL,
    used_at     timestamptz,
    CONSTRAINT ck_verify_token_hash   CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_verify_token_expiry CHECK (expires_at > created_at
                                             AND expires_at <= created_at + interval '7 days'),
    CONSTRAINT ck_verify_token_used   CHECK (used_at IS NULL OR used_at >= created_at)
);

CREATE INDEX IF NOT EXISTS ix_email_verify_user
    ON email_verification_token (user_id);
CREATE INDEX IF NOT EXISTS ix_email_verify_unused
    ON email_verification_token (expires_at) WHERE used_at IS NULL;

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
      AND  u.is_active
      AND  u.email_verified;
$$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'claimguard_app') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE ON email_verification_token TO claimguard_app';
        EXECUTE 'GRANT EXECUTE ON FUNCTION fn_session_principal(char(64)) TO claimguard_app';
    END IF;
END $$;

COMMIT;

-- Migration 008: Distributed PostgreSQL-backed auth rate limiting for Vercel serverless.
-- Apply after 007_public_signup_email_verification.sql:
--   psql -v ON_ERROR_STOP=1 -d <db> -f database/migrations/008_distributed_rate_limit.sql
--
-- Keeps zero-cost ₹0/month architecture while sharing rate-limit counters across
-- all serverless instances (falling back to per-instance memory only if DB fails).
BEGIN;

CREATE TABLE IF NOT EXISTS auth_rate_limit (
    bucket_key    text         PRIMARY KEY,
    window_start  timestamptz  NOT NULL DEFAULT now(),
    hit_count     integer      NOT NULL DEFAULT 1,
    CONSTRAINT ck_auth_rate_limit_hits CHECK (hit_count >= 1)
);

CREATE INDEX IF NOT EXISTS ix_auth_rate_limit_window
    ON auth_rate_limit (window_start);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'claimguard_app') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON auth_rate_limit TO claimguard_app';
    END IF;
END $$;

COMMIT;

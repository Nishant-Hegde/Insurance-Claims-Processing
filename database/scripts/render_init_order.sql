-- =============================================================================
-- ClaimGuard — Render PostgreSQL Initialisation Script
-- =============================================================================
-- Run this ONCE against the brand-new Render managed database, as the
-- database owner (the credentials on the Render "claimguard-db" connection
-- string page).  This script is SAFE to run only on an empty database.
--
-- DO NOT run this against your local Docker database.
--
-- Steps encoded here (run in this exact order):
--   1. Enable pgvector extension
--   2. Apply base schema (claimguard_schema_v4.sql)
--   3. Apply migrations 001 → 005
--   4. Create the limited login role used by the web app
--   5. Apply reference-case seed data
--   6. Apply demo user seed data (passwords)
--   7. Apply main demo seed (policies, claims, screenings…)
--
-- See RENDER_DEPLOYMENT_GUIDE.md §4-5 for the exact psql command sequence.
-- =============================================================================

-- Step 1: pgvector (must be first; schema references vector type)
CREATE EXTENSION IF NOT EXISTS vector;

-- Remaining steps are run as separate files via psql -f; see the guide.
-- This file exists only to document the initialisation order and can be used
-- as a checklist.  Run each file individually so errors are easy to isolate.

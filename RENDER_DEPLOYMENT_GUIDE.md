# ClaimGuard — Render Deployment Guide

> **Status:** Pre-deployment configuration complete. No cloud resources have been created yet.  
> Follow this guide step-by-step to deploy the shared GitHub repository to Render.

---

## Table of Contents

1. [Architecture overview](#1-architecture-overview)
2. [Prerequisites](#2-prerequisites)
3. [Connecting the GitHub repository to Render](#3-connecting-the-github-repository-to-render)
4. [Blueprint deployment](#4-blueprint-deployment)
5. [PostgreSQL provisioning](#5-postgresql-provisioning)
6. [pgvector initialization](#6-pgvector-initialization)
7. [Database migration and seed execution](#7-database-migration-and-seed-execution)
8. [Embedding service deployment](#8-embedding-service-deployment)
9. [Next.js deployment](#9-nextjs-deployment)
10. [Environment variable configuration](#10-environment-variable-configuration)
11. [Public URL and HTTPS setup](#11-public-url-and-https-setup)
12. [Post-deployment verification](#12-post-deployment-verification)
13. [Troubleshooting](#13-troubleshooting)
14. [Rollback procedure](#14-rollback-procedure)

---

## 1. Architecture overview

```
Internet (HTTPS)
       │
       ▼
┌─────────────────────────────┐
│  claimguard-web             │  Render Web Service — Next.js 16
│  (public, port 443/80)      │  rootDir: backend/
└────────────┬────────────────┘
             │ private network (Render internal)
             ▼
┌─────────────────────────────┐
│  claimguard-embedding       │  Render Private Service — FastAPI
│  (private, port $PORT)      │  rootDir: embedding-service/
└────────────┬────────────────┘
             │ private network (Render internal)
             ▼
┌─────────────────────────────┐
│  claimguard-db              │  Render Managed PostgreSQL 16
│  (private, port 5432)       │  pgvector extension required
└─────────────────────────────┘
```

**Key networking rules:**
- The embedding service is a **Private Service** — it has no public URL and is unreachable from the internet.
- The web app reaches it via Render's internal hostname (auto-wired by `render.yaml`).
- The database is reachable only from services in the same Render project.

---

## 2. Prerequisites

| Requirement | Detail |
|-------------|--------|
| Render account | [render.com](https://render.com) — free tier supports all three services |
| GitHub access | Write access to `Nishant-Hegde/Insurance-Claims-Processing` (to allow Render to watch for pushes) |
| `psql` client | PostgreSQL 16 client on your local machine — used for DB initialisation only |
| Project files | `render.yaml`, updated `app.py`, `backend/.env.example` committed to `main` |

> [!IMPORTANT]
> `render.yaml` must be committed and pushed to the **root** of the repository before proceeding. The blueprint deploy step reads it from GitHub.

---

## 3. Connecting the GitHub repository to Render

1. Log in to [dashboard.render.com](https://dashboard.render.com).
2. Click **New** → **Blueprint**.
3. Under **Connect a repository**, click **Configure GitHub App** (first time only).
4. Grant Render access to the `Nishant-Hegde/Insurance-Claims-Processing` repository.
5. Select the repository and click **Continue**.

> [!NOTE]
> You are connecting the **shared** repository — do not fork it.

---

## 4. Blueprint deployment

Render reads `render.yaml` from the repository root and proposes creating:

| Resource | Type | Plan |
|----------|------|------|
| `claimguard-db` | Managed PostgreSQL 16 | Starter |
| `claimguard-embedding` | Private Service (Python) | Starter |
| `claimguard-web` | Web Service (Node) | Starter |

**Steps:**

1. After connecting the repo (step 3), Render shows a preview of the blueprint resources.
2. Review the proposed services and plans.
3. Click **Apply** / **Create Resources**.
4. Render starts provisioning all three resources in parallel.

> [!WARNING]
> Do **not** send traffic to `claimguard-web` until:
> - The database schema and seed data are loaded (steps 6–7).
> - The embedding service has fully started and loaded the model (step 8).

---

## 5. PostgreSQL provisioning

Render provisions the managed database automatically from the blueprint.

**To confirm it is ready:**

1. Dashboard → `claimguard-db` → **Info** tab.
2. Wait for status **Available**.
3. Note the **External Database URL** shown on the Info page — you will need it for the `psql` commands below.

**Copy the connection string:**

```
# It looks like:
postgresql://claimguard_demo_user:RANDOMPASSWORD@dpg-XXXX.oregon-postgres.render.com/claimguard_demo
```

> [!CAUTION]
> This is the **owner** connection string. Use it only for schema and migration commands. The web app will use the limited `claimguard_web` login role created in step 7.

---

## 6. pgvector initialization

The schema requires the `vector` extension. Enable it before running the schema file.

```bash
# Replace <OWNER_URL> with the External Database URL from step 5.
psql "<OWNER_URL>" -c "CREATE EXTENSION IF NOT EXISTS vector;"

# Confirm:
psql "<OWNER_URL>" -c "SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';"
```

Expected output:
```
 extname | extversion
---------+------------
 vector  | 0.6.0
```

> [!IMPORTANT]
> If `CREATE EXTENSION` fails with "extension not available", contact Render support — pgvector is included in Render's PostgreSQL 16 images but must be explicitly enabled.

---

## 7. Database migration and seed execution

Run each file in this **exact** dependency order (matching `README.md`). Each command must exit with code 0 before proceeding.

### 7a. Base schema and initial seed

```bash
psql -v ON_ERROR_STOP=1 "<OWNER_URL>" \
  -f database/schema/claimguard_schema_v4.sql

psql -v ON_ERROR_STOP=1 "<OWNER_URL>" \
  -f database/seed/claimguard_seed_v1.sql
```

### 7b. Auth migration and demo login passwords

```bash
psql -v ON_ERROR_STOP=1 "<OWNER_URL>" \
  -f database/migrations/001_user_session_auth.sql

psql -v ON_ERROR_STOP=1 "<OWNER_URL>" \
  -f database/seed/claimguard_demo_passwords_v1.sql
```

### 7c. Migrations 002 → 004, real-embedding reference cases, and DB roles (005)

```bash
psql -v ON_ERROR_STOP=1 "<OWNER_URL>" \
  -f database/migrations/002_risk_rule_fk_and_procedure.sql

psql -v ON_ERROR_STOP=1 "<OWNER_URL>" \
  -f database/migrations/003_reference_case_versioning.sql

psql -v ON_ERROR_STOP=1 "<OWNER_URL>" \
  -f database/migrations/004_workflow_guards.sql

psql -v ON_ERROR_STOP=1 "<OWNER_URL>" \
  -f database/seed/claimguard_reference_cases_v2.sql

psql -v ON_ERROR_STOP=1 "<OWNER_URL>" \
  -f database/migrations/005_db_roles.sql
```

### 7d. Create the limited login role for the web app

```bash
# Choose a strong password and record it — you will enter it in Render.
# Never commit this command or password to the repository.
psql -v ON_ERROR_STOP=1 "<OWNER_URL>" -c "
  CREATE ROLE claimguard_web LOGIN PASSWORD '<your-strong-password>'
  IN ROLE claimguard_app;
"
```

> [!IMPORTANT]
> Save the password you choose here. You will need it in step 10 to override `DATABASE_URL` in Render with the `claimguard_web` credentials.

### 7e. Verify row counts and extensions

```bash
psql "<OWNER_URL>" -c "
  SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';
  SELECT
    (SELECT count(*) FROM app_user)             AS users,
    (SELECT count(*) FROM policy)               AS policies,
    (SELECT count(*) FROM claim)                AS claims,
    (SELECT count(*) FROM reference_fraud_case) AS ref_cases,
    (SELECT count(*) FROM embedding_model)      AS embedding_models;
"
```

> [!NOTE]
> Your local Docker database (`claimguard-db16`, port 5433) is completely untouched by these commands — the `psql` calls use the Render **External** URL only.

---

## 8. Embedding service deployment

The blueprint creates `claimguard-embedding` automatically. Monitor its startup:

1. Dashboard → `claimguard-embedding` → **Logs** tab.
2. Wait for a log line containing `Application startup complete`.
3. The first start downloads the Sentence Transformers model (~90 MB). Allow **2–5 minutes**.
4. The model is cached between deploys as long as the service is not suspended.

**Health check (from Render shell or after enabling public access temporarily):**

The embedding service is a **Private Service** — it has no public URL.  
To check its health, use the Render **Shell** tab on the `claimguard-web` service:

```bash
# From the claimguard-web Render Shell:
curl http://<embedding-internal-hostname>/health
# Expected: {"status":"ok","model_name":"sentence-transformers/all-MiniLM-L6-v2",...}
```

The internal hostname is shown in the `claimguard-embedding` service → **Info** tab.

---

## 9. Next.js deployment

The blueprint creates `claimguard-web` automatically.

**Build command:** `npm ci && npm run build`  
**Start command:** `npm run start` (runs `next start`, which reads `$PORT`)

Monitor the build:

1. Dashboard → `claimguard-web` → **Logs** tab.
2. Wait for `Listening on port XXXXX` or `Ready`.

> [!NOTE]
> `next build` does **not** require a live database — the pool is created lazily on first query. The build should succeed even if the database is still being initialised.

---

## 10. Environment variable configuration

After blueprint deployment, verify or override these variables in the Render dashboard for each service.

### `claimguard-web` — Environment tab

| Variable | Auto-wired? | Action required |
|----------|-------------|-----------------|
| `DATABASE_URL` | ✅ Yes (owner string) | **Override** with the `claimguard_web` user URL (see note below) |
| `EMBEDDING_SERVICE_HOST` | ✅ Yes (`hostname:port`) | No action — application code prepends `http://` automatically |
| `NODE_ENV` | ✅ Yes (`production`) | No action |
| `NEXT_PUBLIC_APP_URL` | ❌ Manual | Enter your Render public URL (e.g. `https://claimguard-web.onrender.com`) |

> [!NOTE]
> **`EMBEDDING_SERVICE_URL` does not need to be set on Render.** The application resolves the embedding endpoint with this priority:
> 1. `EMBEDDING_SERVICE_URL` if explicitly set (useful for local overrides)
> 2. `http://${EMBEDDING_SERVICE_HOST}` — auto-wired from the pserv private service
> 3. `http://127.0.0.1:8001` — local development fallback
>
> On Render, only `EMBEDDING_SERVICE_HOST` is set (by `render.yaml`); the application constructs the full URL with the correct scheme automatically.

> [!IMPORTANT]
> **Override `DATABASE_URL`** with the limited login role credentials:
> ```
> postgresql://claimguard_web:<your-strong-password>@<render-db-host>/claimguard_demo
> ```
> Do **not** run the application as the database owner.  
> The internal DB hostname (ending in `.internal`) is shown on the `claimguard-db` → Info page.

### `claimguard-embedding` — Environment tab

| Variable | Auto-wired? | Action required |
|----------|-------------|-----------------|
| `EMBEDDING_HF_MODEL` | ✅ Yes | No action |
| `EMBEDDING_MODEL_NAME` | ✅ Yes | No action |
| `EMBEDDING_MODEL_VERSION` | ✅ Yes | No action |
| `PYTHON_VERSION` | ✅ Yes | No action |

---

## 11. Public URL and HTTPS setup

Render automatically provisions a TLS certificate for every Web Service.

1. Dashboard → `claimguard-web` → **Settings** → note the auto-assigned URL:  
   `https://claimguard-web.onrender.com` (or similar)
2. Set `NEXT_PUBLIC_APP_URL` to this URL (step 10).
3. HTTPS is enforced automatically — no additional configuration required.
4. **Custom domain** (optional): Settings → Custom Domains → Add Domain → follow DNS instructions.

**Secure cookies** are already handled correctly:  
`auth.ts` sets `secure: process.env.NODE_ENV === "production"`, which is `true` on Render.

---

## 12. Post-deployment verification

Run these checks in order after all services are live.

### 12a. Next.js health check

```bash
# Public endpoint — no auth required:
curl https://claimguard-web.onrender.com/api/health
```
✅ Expected: `{"status":"ok"}` with HTTP 200

### 12b. Embedding service health

```bash
# From claimguard-web Render Shell (pserv has no public URL):
curl http://$EMBEDDING_SERVICE_HOST/health
```
✅ Expected: `"status":"ok"`, `"error":null`

### 12c. Database connectivity

```bash
# From claimguard-web Render Shell:
node -e "
const { Pool } = require('pg');
const p = new Pool({ connectionString: process.env.DATABASE_URL });
p.query('SELECT current_user, current_database()').then(r => { console.log(r.rows); p.end(); });
"
```
✅ Expected: `claimguard_web` as user, `claimguard_demo` as database.

### 12d. Application smoke tests

| URL | Expected |
|-----|----------|
| `https://claimguard-web.onrender.com/api/health` | `200 {"status":"ok"}` |
| `https://claimguard-web.onrender.com/` | Redirect to `/login` |
| `https://claimguard-web.onrender.com/login` | Login form renders |
| `https://claimguard-web.onrender.com/api/auth/me` | `401 {"error":"Please sign in."}` |
| Login with a seeded user | Dashboard renders with correct role |
| Submit a new claim | Screening runs; similarity score appears |

### 12d. pgvector connectivity

```bash
# From claimguard-web Render Shell or psql:
psql "<claimguard_web connection string>" -c "
  SELECT count(*) FROM reference_fraud_case WHERE embedding IS NOT NULL;
"
```
✅ Expected: non-zero count matching your seed data.

---

## 13. Troubleshooting

### Embedding service stuck at "unavailable"

- Check **Logs** for download errors — Hugging Face may be rate-limiting.
- The free Starter plan has 512 MB RAM; PyTorch + sentence-transformers needs ~350–400 MB. If OOM-killed, upgrade to Standard (1 GB).
- Redeploy with **Manual Deploy** → "Clear build cache & deploy".

### `DATABASE_URL` connection errors in Next.js

- Confirm `DATABASE_URL` has been overridden with the `claimguard_web` credentials (not the owner string).
- Confirm the internal hostname ends with `.internal` (Render's private network), not the external hostname.
- Confirm migration 005 ran successfully and the `claimguard_web` role was created.

### `pgvector` extension not found

```
ERROR: type "vector" does not exist
```
Run: `psql "<OWNER_URL>" -c "CREATE EXTENSION IF NOT EXISTS vector;"` and re-run the schema file.

### Next.js build fails: "DATABASE_URL is not set"

This is a false alarm — the pool is created lazily. If you see this during `next build`, check that the error is not from a file that calls `pool` at module-load time (it should not in this codebase).

### Cookie/session not persisting

- Verify `NODE_ENV=production` is set in the Render environment.
- Verify `NEXT_PUBLIC_APP_URL` matches the actual URL the user is accessing (no trailing slash).
- Confirm HTTPS is active (cookie `Secure` flag requires HTTPS).

### Health check failing for `claimguard-web`

The health check path is `/api/auth/me`, which returns `401` when unauthenticated — that is intentional and healthy. If Render marks it as unhealthy, confirm it is not expecting a `200` specifically. Render's health check considers any non-5xx response as healthy.

---

## 14. Rollback procedure

### Application rollback (Next.js or embedding service)

1. Dashboard → service → **Deploys** tab.
2. Click the previous successful deploy → **Rollback to this deploy**.
3. Render redeploys the previous Docker image immediately.

### Database rollback

> [!CAUTION]
> There are no automated down-migrations. The schema is append-only and idempotent. For destructive schema issues, restore from a Render automatic backup.

**Render automatic backups** (Starter plan: 7-day rolling backups):

1. Dashboard → `claimguard-db` → **Backups** tab.
2. Select the backup point → **Restore**.
3. A new database instance is created; update `DATABASE_URL` in `claimguard-web` to point to it.

**Re-run seed only (non-destructive, if schema is intact):**

The seed files use fixed UUIDs and are idempotent — re-running them on a schema that already has data will fail on the first duplicate key. Use `ON CONFLICT DO NOTHING` queries manually or restore from backup.

---

## Appendix A — Recommended Render instance sizes

| Service | Minimum | Recommended (production) | Reason |
|---------|---------|--------------------------|--------|
| `claimguard-db` | Starter (1 GB RAM, 10 GB) | Standard (4 GB RAM, 100 GB) | HNSW index builds, concurrent connections |
| `claimguard-embedding` | Starter (512 MB) | Standard (1 GB) | PyTorch + sentence-transformers peak ~400 MB |
| `claimguard-web` | Starter (512 MB) | Standard (1 GB) | pg connection pool, Next.js runtime |

**Estimated monthly costs (Render pricing, as of 2024):**

| Service | Starter | Standard |
|---------|---------|----------|
| `claimguard-db` | \$7/mo | \$20/mo |
| `claimguard-embedding` | \$7/mo | \$25/mo |
| `claimguard-web` | \$7/mo | \$25/mo |
| **Total** | **~\$21/mo** | **~\$70/mo** |

> Starter services spin down after 15 minutes of inactivity (free tier) or stay always-on (\$7/mo paid). The embedding service takes 2–5 minutes to warm up after a cold start. For production use, the paid Starter or Standard tier is strongly recommended.

---

## Appendix B — Deployment order

Execute in this exact sequence:

```
1.  Commit deployment changes on main branch and push to GitHub
2.  Connect GitHub repo to Render (step 3)
3.  Deploy blueprint → all three resources provisioned (step 4)
4.  Wait for claimguard-db status: Available (step 5)
5.  Enable pgvector extension (step 6)
6.  Run schema + seed_v1 + 001 + demo_passwords_v1 (steps 7a-7b)
7.  Run migrations 002-004 + reference_cases_v2 + 005 (step 7c)
8.  Create claimguard_web login role (step 7d)
9.  Wait for claimguard-embedding: model loaded (step 8)
10. Override DATABASE_URL in claimguard-web with claimguard_web credentials (step 10)
11. Set NEXT_PUBLIC_APP_URL (step 10)
12. Trigger manual redeploy of claimguard-web to pick up new env vars (step 9)
13. Run post-deployment verification (step 12)
14. Share the public URL
```

---

## Appendix C — Files created or modified

| File | Action | Purpose |
|------|--------|---------|
| `render.yaml` | **Created/Updated** | Render Blueprint — all three services + CPU PyTorch build + HF cache |
| `backend/proxy.ts` | **Updated** | Added `/api/health` to `PUBLIC_PATHS` |
| `backend/app/api/health/route.ts` | **Created** | Unauthenticated `GET /api/health` returning `200 {"status":"ok"}` |
| `backend/app/lib/embedding.ts` | **Updated** | Priority resolution: `EMBEDDING_SERVICE_URL` → `http://$EMBEDDING_SERVICE_HOST` → `127.0.0.1:8001` |
| `backend/app/db/pool.ts` | **Updated** | Conditional TLS (`rejectUnauthorized: false`) for Render Managed PostgreSQL |
| `backend/.env.example` | **Updated** | Full variable reference with Render annotations |
| `embedding-service/app.py` | **Updated** | Added `0.0.0.0` bind support for Render (`$PORT`) |
| `database/scripts/render_init_order.sql` | **Created** | Documents safe DB initialisation order |
| `RENDER_DEPLOYMENT_GUIDE.md` | **Created/Updated** | This guide |

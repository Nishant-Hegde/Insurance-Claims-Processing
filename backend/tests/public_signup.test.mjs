import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { checkDistributedRateLimit, createRateLimiter } from "../app/lib/rateLimit.mjs";

const backendDir = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  ".."
);
const repoDir = path.resolve(backendDir, "..");

test("rate limiter enforces sliding window limit and returns positive retryAfterSec", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, maxAttempts: 3 });
  assert.equal(limiter.check("ip:1.2.3.4", 1_000).allowed, true);
  assert.equal(limiter.check("ip:1.2.3.4", 2_000).allowed, true);
  assert.equal(limiter.check("ip:1.2.3.4", 3_000).allowed, true);

  const blocked = limiter.check("ip:1.2.3.4", 4_000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSec >= 56);

  // Separate key is unaffected; expired window resets cleanly.
  assert.equal(limiter.check("ip:5.6.7.8", 4_000).allowed, true);
  assert.equal(limiter.check("ip:1.2.3.4", 65_000).allowed, true);
});

test("migration 007 preserves 006, adds email verification schema, and gates fn_session_principal", () => {
  const m6 = fs.readFileSync(
    path.join(repoDir, "database/migrations/006_first_login_password_setup.sql"),
    "utf8"
  );
  assert.match(m6, /must_change_password boolean NOT NULL DEFAULT false/i);

  const m7 = fs.readFileSync(
    path.join(repoDir, "database/migrations/007_public_signup_email_verification.sql"),
    "utf8"
  );
  assert.match(m7, /ADD COLUMN IF NOT EXISTS email_verified\s+boolean\s+NOT NULL DEFAULT true/i);
  assert.match(m7, /CREATE TABLE IF NOT EXISTS email_verification_token/i);
  assert.match(m7, /token_hash\s+char\(64\)\s+NOT NULL UNIQUE/i);
  assert.match(m7, /used_at\s+timestamptz/i);
  assert.match(m7, /AND\s+u\.email_verified/i);
  assert.match(m7, /GRANT SELECT, INSERT, UPDATE ON email_verification_token TO claimguard_app/i);
});

test("register, login, verify-email, resend-verification, and proxy enforce security invariants", () => {
  const registerTs = fs.readFileSync(
    path.join(backendDir, "app/api/auth/register/route.ts"),
    "utf8"
  );
  assert.match(registerTs, /hasForbiddenRegistrationFields/);
  assert.match(registerTs, /WHERE role_name = 'POLICYHOLDER'/);
  assert.match(registerTs, /SELECT role_id, \$1, \$2, \$3, true, false, false/);
  assert.match(registerTs, /bcrypt\.hash\(password, BCRYPT_COST\)/);
  assert.match(registerTs, /ON CONFLICT \(\(lower\(email\)\)\) DO NOTHING/);
  assert.match(registerTs, /status: 202/);

  const verifyHelperTs = fs.readFileSync(
    path.join(backendDir, "app/lib/verification.ts"),
    "utf8"
  );
  for (const field of ["role_name", "role_id", "is_admin", "permissions"]) {
    assert.ok(verifyHelperTs.includes(`"${field}"`), `Expected ${field} in FORBIDDEN_REGISTRATION_FIELDS`);
  }
  assert.match(verifyHelperTs, /hashToken\(rawToken\)/);

  const verifyTs = fs.readFileSync(
    path.join(backendDir, "app/api/auth/verify-email/route.ts"),
    "utf8"
  );
  assert.match(verifyTs, /row\.used_at !== null/);
  assert.match(verifyTs, /row\.expires_at\.getTime\(\) <= Date\.now\(\)/);
  assert.match(verifyTs, /SET used_at = now\(\)/);
  assert.match(verifyTs, /SET email_verified = true/);

  const loginTs = fs.readFileSync(
    path.join(backendDir, "app/api/auth/login/route.ts"),
    "utf8"
  );
  assert.match(loginTs, /if \(!user\.email_verified\)/);
  assert.match(loginTs, /emailVerificationRequired: true/);

  const proxyTs = fs.readFileSync(path.join(backendDir, "proxy.ts"), "utf8");
  for (const route of ["/register", "/verify-email", "/api/auth/register", "/api/auth/verify-email", "/api/auth/resend-verification"]) {
    assert.ok(proxyTs.includes(`"${route}"`), `Expected ${route} in PUBLIC_PATHS`);
  }
});

test("distributed rate limiter uses PostgreSQL auth_rate_limit and falls back gracefully on DB failure", async () => {
  const m8 = fs.readFileSync(
    path.join(repoDir, "database/migrations/008_distributed_rate_limit.sql"),
    "utf8"
  );
  assert.match(m8, /CREATE TABLE IF NOT EXISTS auth_rate_limit/i);
  assert.match(m8, /GRANT SELECT, INSERT, UPDATE, DELETE ON auth_rate_limit TO claimguard_app/i);

  const fallback = createRateLimiter({ windowMs: 60_000, maxAttempts: 2 });
  const mockDb = {
    async query() {
      return { rows: [{ hit_count: 3, retry_after_sec: 42 }] };
    },
  };
  const dbBlocked = await checkDistributedRateLimit(mockDb, fallback, {
    key: "k1",
    windowMs: 60_000,
    maxAttempts: 2,
  });
  assert.equal(dbBlocked.allowed, false);
  assert.equal(dbBlocked.retryAfterSec, 42);

  const failingDb = {
    async query() {
      throw new Error("relation auth_rate_limit does not exist");
    },
  };
  const fb1 = await checkDistributedRateLimit(failingDb, fallback, {
    key: "k2",
    windowMs: 60_000,
    maxAttempts: 2,
  });
  assert.equal(fb1.allowed, true);
  const fb2 = await checkDistributedRateLimit(failingDb, fallback, {
    key: "k2",
    windowMs: 60_000,
    maxAttempts: 2,
  });
  assert.equal(fb2.allowed, true);
  const fb3 = await checkDistributedRateLimit(failingDb, fallback, {
    key: "k2",
    windowMs: 60_000,
    maxAttempts: 2,
  });
  assert.equal(fb3.allowed, false);
});

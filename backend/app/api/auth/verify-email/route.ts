import { NextResponse } from "next/server";
import pool from "@/app/db/pool";
import { hashToken } from "@/app/lib/auth";
import { jsonError, readJsonObject } from "@/app/lib/http";
import { checkDistributedRateLimit, clientIp, createRateLimiter } from "@/app/lib/rateLimit.mjs";

const VERIFY_WINDOW_MS = 15 * 60 * 1000;
const VERIFY_MAX_ATTEMPTS = 20;
const verifyLimiter = createRateLimiter({ windowMs: VERIFY_WINDOW_MS, maxAttempts: VERIFY_MAX_ATTEMPTS });

/**
 * POST /api/auth/verify-email
 * Consumes a single-use verification token (stored only as SHA-256 hash)
 * and marks the policyholder account email_verified = true.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const rate = await checkDistributedRateLimit(pool, verifyLimiter, {
    key: `verify:${clientIp(request)}`,
    windowMs: VERIFY_WINDOW_MS,
    maxAttempts: VERIFY_MAX_ATTEMPTS,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many verification attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const body = await readJsonObject(request);
  const rawToken = typeof body?.token === "string" ? body.token.trim() : "";
  if (!rawToken || rawToken.length < 16 || rawToken.length > 256) {
    return jsonError(400, "This verification link is invalid or has expired.");
  }

  const tokenHash = hashToken(rawToken);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{
      token_id: string;
      user_id: string;
      expires_at: Date;
      used_at: Date | null;
      is_active: boolean;
    }>(
      `SELECT t.token_id, t.user_id, t.expires_at, t.used_at, u.is_active
       FROM email_verification_token t
       JOIN app_user u ON u.user_id = t.user_id
       WHERE t.token_hash = $1
       FOR UPDATE OF t, u`,
      [tokenHash]
    );
    const row = rows[0];
    if (!row || !row.is_active || row.used_at !== null || row.expires_at.getTime() <= Date.now()) {
      await client.query("ROLLBACK");
      return jsonError(400, "This verification link is invalid or has expired.");
    }

    await client.query(
      `UPDATE email_verification_token SET used_at = now() WHERE token_id = $1`,
      [row.token_id]
    );
    await client.query(
      `UPDATE app_user
       SET email_verified = true,
           email_verified_at = COALESCE(email_verified_at, now())
       WHERE user_id = $1`,
      [row.user_id]
    );
    await client.query("COMMIT");

    return NextResponse.json({
      ok: true,
      message: "Your email address is verified. You can now sign in.",
    });
  } catch (err: unknown) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[/api/auth/verify-email]", err instanceof Error ? err.message : err);
    return jsonError(503, "Verification is unavailable right now.");
  } finally {
    client.release();
  }
}

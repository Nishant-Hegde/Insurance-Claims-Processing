import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import pool from "@/app/db/pool";
import { BCRYPT_COST, validateNewPassword } from "@/app/lib/password_core.mjs";
import { cleanText, jsonError, readJsonObject } from "@/app/lib/http";
import { checkDistributedRateLimit, clientIp, createRateLimiter } from "@/app/lib/rateLimit.mjs";
import { isEmailDeliveryConfigured } from "@/app/lib/email";
import {
  deliverVerificationLink,
  hasForbiddenRegistrationFields,
  isValidEmail,
  issueVerificationToken,
} from "@/app/lib/verification";

const REGISTER_WINDOW_MS = 15 * 60 * 1000;
const REGISTER_MAX_ATTEMPTS = 10;
const registerLimiter = createRateLimiter({
  windowMs: REGISTER_WINDOW_MS,
  maxAttempts: REGISTER_MAX_ATTEMPTS,
});

const GENERIC_REGISTER_MESSAGE =
  "If your email is eligible, your account registration has been recorded. Please verify your email before signing in.";

/**
 * POST /api/auth/register
 * Public policyholder self-registration.
 * - Strictly rejects role/permission injection attempts.
 * - Always assigns role_name = 'POLICYHOLDER' on the server.
 * - Uses a non-enumerating response so callers cannot probe whether an email exists.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const body = await readJsonObject(request);
  if (!body) return jsonError(400, "Invalid request.");

  if (hasForbiddenRegistrationFields(body)) {
    return jsonError(400, "Role or privilege fields are not accepted during registration.");
  }

  const fullName = cleanText(body.fullName, 2, 120);
  const emailRaw = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";

  if (!fullName) {
    return jsonError(400, "Enter your full name (2 to 120 characters).");
  }
  if (!isValidEmail(emailRaw)) {
    return jsonError(400, "Enter a valid email address.");
  }
  const pwCheck = validateNewPassword(password, confirmPassword, emailRaw);
  if (!pwCheck.valid) {
    return jsonError(400, pwCheck.error ?? "Invalid password.");
  }

  const rate = await checkDistributedRateLimit(pool, registerLimiter, {
    key: `register:${clientIp(request)}`,
    windowMs: REGISTER_WINDOW_MS,
    maxAttempts: REGISTER_MAX_ATTEMPTS,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many registration attempts. Please try again later." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  const client = await pool.connect();
  let rawToken: string | null = null;
  let targetName = fullName;

  try {
    await client.query("BEGIN");

    const existingRes = await client.query<{
      user_id: string;
      full_name: string;
      email_verified: boolean;
      is_active: boolean;
    }>(
      `SELECT user_id, full_name, email_verified, is_active
       FROM app_user
       WHERE lower(email) = lower($1)
       FOR UPDATE`,
      [emailRaw]
    );

    if (existingRes.rows.length === 0) {
      const inserted = await client.query<{ user_id: string }>(
        `INSERT INTO app_user (role_id, email, password_hash, full_name, is_active, must_change_password, email_verified)
         SELECT role_id, $1, $2, $3, true, false, false
         FROM app_role
         WHERE role_name = 'POLICYHOLDER'
         ON CONFLICT ((lower(email))) DO NOTHING
         RETURNING user_id`,
        [emailRaw, passwordHash, fullName]
      );
      if (inserted.rows.length > 0) {
        rawToken = await issueVerificationToken(client, inserted.rows[0].user_id);
      }
    } else if (!existingRes.rows[0].email_verified && existingRes.rows[0].is_active) {
      // Unverified duplicate: issue a fresh verification token without overwriting existing credentials.
      targetName = existingRes.rows[0].full_name;
      rawToken = await issueVerificationToken(client, existingRes.rows[0].user_id);
    }
    // Existing verified accounts remain untouched and receive the same non-enumerating response.

    await client.query("COMMIT");
  } catch (err: unknown) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[/api/auth/register]", err instanceof Error ? err.message : err);
    return jsonError(503, "Registration is unavailable right now.");
  } finally {
    client.release();
  }

  let delivery = { configured: isEmailDeliveryConfigured(), delivered: false };
  if (rawToken) {
    delivery = await deliverVerificationLink({
      request,
      toEmail: emailRaw,
      fullName: targetName,
      rawToken,
    });
  }

  return NextResponse.json(
    {
      ok: true,
      message: GENERIC_REGISTER_MESSAGE,
      emailDeliveryConfigured: delivery.configured,
      emailDelivered: delivery.delivered,
    },
    { status: 202 }
  );
}

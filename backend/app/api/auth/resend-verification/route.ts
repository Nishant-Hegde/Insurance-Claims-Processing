import { NextResponse } from "next/server";
import pool from "@/app/db/pool";
import { jsonError, readJsonObject } from "@/app/lib/http";
import { checkDistributedRateLimit, clientIp, createRateLimiter } from "@/app/lib/rateLimit.mjs";
import { isEmailDeliveryConfigured } from "@/app/lib/email";
import {
  deliverVerificationLink,
  isValidEmail,
  issueVerificationToken,
} from "@/app/lib/verification";

const RESEND_WINDOW_MS = 15 * 60 * 1000;
const RESEND_IP_MAX = 5;
const RESEND_EMAIL_MAX = 3;
const resendIpLimiter = createRateLimiter({ windowMs: RESEND_WINDOW_MS, maxAttempts: RESEND_IP_MAX });
const resendEmailLimiter = createRateLimiter({ windowMs: RESEND_WINDOW_MS, maxAttempts: RESEND_EMAIL_MAX });

const GENERIC_RESEND_MESSAGE =
  "If an unverified account exists for that email address, a new verification email has been prepared.";

/**
 * POST /api/auth/resend-verification
 * Rate-limited, non-enumerating verification resend endpoint.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const body = await readJsonObject(request);
  const emailRaw = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!isValidEmail(emailRaw)) {
    return jsonError(400, "Enter a valid email address.");
  }

  const ipRate = await checkDistributedRateLimit(pool, resendIpLimiter, {
    key: `resend-ip:${clientIp(request)}`,
    windowMs: RESEND_WINDOW_MS,
    maxAttempts: RESEND_IP_MAX,
  });
  if (!ipRate.allowed) {
    return NextResponse.json(
      { error: "Too many resend requests. Please wait before trying again." },
      { status: 429, headers: { "Retry-After": String(ipRate.retryAfterSec) } }
    );
  }
  const emailRate = await checkDistributedRateLimit(pool, resendEmailLimiter, {
    key: `resend-email:${emailRaw}`,
    windowMs: RESEND_WINDOW_MS,
    maxAttempts: RESEND_EMAIL_MAX,
  });
  if (!emailRate.allowed) {
    return NextResponse.json(
      { error: "Too many resend requests for this email. Please wait before trying again." },
      { status: 429, headers: { "Retry-After": String(emailRate.retryAfterSec) } }
    );
  }

  const client = await pool.connect();
  let rawToken: string | null = null;
  let fullName = "";

  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{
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
    const user = rows[0];
    if (user && user.is_active && !user.email_verified) {
      fullName = user.full_name;
      rawToken = await issueVerificationToken(client, user.user_id);
    }
    await client.query("COMMIT");
  } catch (err: unknown) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[/api/auth/resend-verification]", err instanceof Error ? err.message : err);
    return jsonError(503, "Verification resend is unavailable right now.");
  } finally {
    client.release();
  }

  let delivery = { configured: isEmailDeliveryConfigured(), delivered: false };
  if (rawToken) {
    delivery = await deliverVerificationLink({
      request,
      toEmail: emailRaw,
      fullName,
      rawToken,
    });
  }

  return NextResponse.json({
    ok: true,
    message: GENERIC_RESEND_MESSAGE,
    emailDeliveryConfigured: delivery.configured,
    emailDelivered: delivery.delivered,
  });
}

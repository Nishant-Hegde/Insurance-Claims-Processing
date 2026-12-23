import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { hashToken } from "@/app/lib/auth";
import {
  isEmailDeliveryConfigured,
  resolveAppBaseUrl,
  sendVerificationEmail,
  type EmailDeliveryResult,
} from "@/app/lib/email";

export const VERIFICATION_TOKEN_HOURS = 24;

export const FORBIDDEN_REGISTRATION_FIELDS = [
  "role",
  "role_name",
  "roleName",
  "role_id",
  "roleId",
  "is_admin",
  "isAdmin",
  "permissions",
  "is_active",
  "isActive",
  "email_verified",
  "emailVerified",
] as const;

export function hasForbiddenRegistrationFields(body: Record<string, unknown>): boolean {
  return FORBIDDEN_REGISTRATION_FIELDS.some((k) => k in body && body[k] !== undefined);
}

export function isValidEmail(email: string): boolean {
  return (
    email.length >= 5 &&
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
}

/**
 * Invalidates prior unused verification tokens for `userId`, creates a new
 * cryptographic token (storing only its SHA-256 hash), and returns the raw
 * token for outbound email delivery only. Never log or persist the raw token.
 */
export async function issueVerificationToken(
  client: Pick<PoolClient, "query">,
  userId: string
): Promise<string> {
  await client.query(
    `UPDATE email_verification_token
     SET used_at = now()
     WHERE user_id = $1 AND used_at IS NULL`,
    [userId]
  );

  const rawToken = randomBytes(32).toString("base64url");
  await client.query(
    `INSERT INTO email_verification_token (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(hours => $3))`,
    [userId, hashToken(rawToken), VERIFICATION_TOKEN_HOURS]
  );
  return rawToken;
}

export async function deliverVerificationLink(params: {
  request: Request;
  toEmail: string;
  fullName: string;
  rawToken: string;
}): Promise<EmailDeliveryResult> {
  if (!isEmailDeliveryConfigured()) {
    return { configured: false, delivered: false };
  }
  const baseUrl = resolveAppBaseUrl(params.request);
  const verifyUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(params.rawToken)}`;
  return sendVerificationEmail({
    toEmail: params.toEmail,
    fullName: params.fullName,
    verifyUrl,
  });
}

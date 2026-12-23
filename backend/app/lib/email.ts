/**
 * Transactional email delivery for ClaimGuard (server-only).
 *
 * Uses Resend's HTTPS API when RESEND_API_KEY and EMAIL_FROM are configured.
 * When email delivery is not configured, returns { configured: false, delivered: false }
 * so callers never pretend a verification email was sent.
 */
export interface EmailDeliveryResult {
  configured: boolean;
  delivered: boolean;
  error?: string;
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());
}

export function resolveAppBaseUrl(request: Request): string {
  const explicit =
    process.env.APP_BASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (host) return `${proto}://${host}`;
  return "http://localhost:3000";
}

export async function sendVerificationEmail(params: {
  toEmail: string;
  fullName: string;
  verifyUrl: string;
}): Promise<EmailDeliveryResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) {
    return { configured: false, delivered: false };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.toEmail],
        subject: "Verify your ClaimGuard email address",
        text:
          `Hello ${params.fullName},\n\n` +
          `Confirm your ClaimGuard policyholder account by opening the link below (expires in 24 hours):\n\n` +
          `${params.verifyUrl}\n\n` +
          `If you did not create this account, you can ignore this message.`,
      }),
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        configured: true,
        delivered: false,
        error: `Email provider returned HTTP ${res.status}`,
      };
    }
    return { configured: true, delivered: true };
  } catch (err) {
    return {
      configured: true,
      delivered: false,
      error: err instanceof Error ? err.message : "Email request failed",
    };
  }
}

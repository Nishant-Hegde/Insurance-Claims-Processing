import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import pool from "@/app/db/pool";
import { createSession, homePathFor } from "@/app/lib/auth";
import { checkDistributedRateLimit, clientIp, createRateLimiter } from "@/app/lib/rateLimit.mjs";
import type { Role } from "@/app/types";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 30;
const loginLimiter = createRateLimiter({ windowMs: LOGIN_WINDOW_MS, maxAttempts: LOGIN_MAX_ATTEMPTS });

// Compared against when the email is unknown, so a wrong email and a wrong
// password take the same time and return the same message.
const DUMMY_HASH =
  "$2b$12$UIVMhVRLT9oWqmNTKCrvbOObWuhpcOFrQ7XG1JptSM8HRZWzXrbCm";

export async function POST(request: Request): Promise<NextResponse> {
  let email = "";
  let password = "";
  try {
    const body = (await request.json()) as { email?: unknown; password?: unknown };
    email = typeof body.email === "string" ? body.email.trim() : "";
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!email || !password || email.length > 254 || password.length > 200) {
    return NextResponse.json(
      { error: "Enter your email and password." },
      { status: 400 }
    );
  }

  const rate = await checkDistributedRateLimit(pool, loginLimiter, {
    key: `login:${clientIp(request)}:${email.toLowerCase()}`,
    windowMs: LOGIN_WINDOW_MS,
    maxAttempts: LOGIN_MAX_ATTEMPTS,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many sign-in attempts. Please wait and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  try {
    const { rows } = await pool.query<{
      user_id: string;
      password_hash: string;
      is_active: boolean;
      role_name: Role;
      must_change_password: boolean;
      email_verified: boolean;
    }>(
      `SELECT u.user_id, u.password_hash, u.is_active, r.role_name,
              u.must_change_password, u.email_verified
       FROM app_user u JOIN app_role r ON r.role_id = u.role_id
       WHERE lower(u.email) = lower($1)`,
      [email]
    );
    const user = rows[0];
    const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);

    if (!user || !ok || !user.is_active) {
      return NextResponse.json(
        { error: "Incorrect email or password." },
        { status: 401 }
      );
    }

    if (!user.email_verified) {
      return NextResponse.json(
        {
          error: "Please verify your email address before signing in.",
          emailVerificationRequired: true,
        },
        { status: 403 }
      );
    }

    await createSession(user.user_id, request.headers.get("user-agent"));
    return NextResponse.json({
      redirectTo: user.must_change_password ? "/login" : homePathFor(user.role_name),
      mustChangePassword: Boolean(user.must_change_password),
    });
  } catch (err: unknown) {
    console.error("[/api/auth/login]", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Sign-in is unavailable right now." },
      { status: 503 }
    );
  }
}

import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import pool from "@/app/db/pool";
import { createSession, getSessionUser, homePathFor } from "@/app/lib/auth";
import { BCRYPT_COST, validateNewPassword } from "@/app/lib/password_core.mjs";
import { readJsonObject } from "@/app/lib/http";
import type { Role } from "@/app/types";

/**
 * POST /api/auth/change-password
 * Updates the signed-in user's password hash, clears must_change_password,
 * revokes all existing sessions, and issues a fresh rotated session cookie.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const sessionUser = await getSessionUser();
  if (!sessionUser) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }

  const body = await readJsonObject(request);
  if (!body) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";
  const check = validateNewPassword(newPassword, confirmPassword, sessionUser.email);
  if (!check.valid) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{
      password_hash: string;
      is_active: boolean;
      role_name: Role;
    }>(
      `SELECT u.password_hash, u.is_active, r.role_name
       FROM app_user u
       JOIN app_role r ON r.role_id = u.role_id
       WHERE u.user_id = $1
       FOR UPDATE OF u`,
      [sessionUser.userId]
    );
    const row = rows[0];
    if (!row || !row.is_active) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Account is not active." }, { status: 403 });
    }

    const reused = await bcrypt.compare(newPassword, row.password_hash);
    if (reused) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: "New password must be different from your current password." },
        { status: 400 }
      );
    }

    const newHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    await client.query(
      `UPDATE app_user
       SET password_hash = $1,
           must_change_password = false,
           password_updated_at = now()
       WHERE user_id = $2`,
      [newHash, sessionUser.userId]
    );

    // Rotate sessions: revoke all prior active sessions before issuing the new one.
    await client.query(
      `UPDATE user_session
       SET revoked_at = now()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [sessionUser.userId]
    );
    await createSession(sessionUser.userId, request.headers.get("user-agent"), client);
    await client.query("COMMIT");

    return NextResponse.json({
      ok: true,
      redirectTo: homePathFor(row.role_name),
    });
  } catch (err: unknown) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("[/api/auth/change-password]", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "Could not update password right now." },
      { status: 503 }
    );
  } finally {
    client.release();
  }
}

/**
 * GET /api/health
 *
 * Lightweight liveness probe used by Render's health check system.
 * Returns HTTP 200 when the Next.js process is running and able to serve
 * requests.  Does not touch the database or any external service — this
 * keeps the check fast, unauthenticated, and always available even during
 * migrations or embedding-service cold starts.
 *
 * Response body is intentionally minimal; it must not expose any internal
 * details, credentials, or environment values.
 */
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic"; // never cache; always a live check

export function GET(): NextResponse {
  return NextResponse.json({ status: "ok" }, { status: 200 });
}

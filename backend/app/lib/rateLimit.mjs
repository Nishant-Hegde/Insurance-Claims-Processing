const DEFAULT_MAX_BUCKETS = 5000;

/**
 * Creates an in-memory sliding-window rate limiter keyed by arbitrary string.
 * Used as fallback when PostgreSQL is unavailable and in unit tests.
 */
export function createRateLimiter({ windowMs, maxAttempts, maxBuckets = DEFAULT_MAX_BUCKETS }) {
  const hits = new Map();

  function prune(now) {
    if (hits.size < maxBuckets) return;
    const cutoff = now - windowMs;
    for (const [k, stamps] of hits.entries()) {
      const fresh = stamps.filter((t) => t > cutoff);
      if (fresh.length === 0) hits.delete(k);
      else hits.set(k, fresh);
    }
  }

  return {
    check(key, now = Date.now()) {
      prune(now);
      const cutoff = now - windowMs;
      const existing = (hits.get(key) ?? []).filter((t) => t > cutoff);
      if (existing.length >= maxAttempts) {
        hits.set(key, existing);
        const oldest = existing[0];
        const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        return { allowed: false, remaining: 0, retryAfterSec };
      }
      existing.push(now);
      hits.set(key, existing);
      return { allowed: true, remaining: maxAttempts - existing.length, retryAfterSec: 0 };
    },
    reset() {
      hits.clear();
    },
  };
}

/**
 * Distributed fixed-window rate limiter backed by PostgreSQL (`auth_rate_limit`),
 * safe across multi-instance Vercel serverless functions. Falls back to the
 * provided in-memory limiter if the DB query fails.
 */
export async function checkDistributedRateLimit(db, fallbackLimiter, { key, windowMs, maxAttempts }) {
  const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
  try {
    const { rows } = await db.query(
      `INSERT INTO auth_rate_limit (bucket_key, window_start, hit_count)
       VALUES ($1, now(), 1)
       ON CONFLICT (bucket_key) DO UPDATE
         SET window_start = CASE
               WHEN auth_rate_limit.window_start + make_interval(secs => $2) <= now() THEN now()
               ELSE auth_rate_limit.window_start
             END,
             hit_count = CASE
               WHEN auth_rate_limit.window_start + make_interval(secs => $2) <= now() THEN 1
               ELSE auth_rate_limit.hit_count + 1
             END
       RETURNING hit_count,
                 GREATEST(1, CEIL(EXTRACT(EPOCH FROM (window_start + make_interval(secs => $2) - now()))))::int AS retry_after_sec`,
      [key, windowSec]
    );
    const row = rows[0];
    const allowed = row.hit_count <= maxAttempts;
    return {
      allowed,
      remaining: Math.max(0, maxAttempts - row.hit_count),
      retryAfterSec: allowed ? 0 : row.retry_after_sec,
    };
  } catch {
    return fallbackLimiter.check(key);
  }
}

export function clientIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

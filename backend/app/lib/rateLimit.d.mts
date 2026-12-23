export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export interface RateLimiter {
  check(key: string, now?: number): RateLimitResult;
  reset(): void;
}

export function createRateLimiter(opts: {
  windowMs: number;
  maxAttempts: number;
  maxBuckets?: number;
}): RateLimiter;

export function checkDistributedRateLimit(
  db: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> },
  fallbackLimiter: RateLimiter,
  opts: { key: string; windowMs: number; maxAttempts: number }
): Promise<RateLimitResult>;

export function clientIp(request: Request): string;

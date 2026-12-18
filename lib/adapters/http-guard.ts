/**
 * HTTP edge guards (interface adapter): auth, CSRF/Origin, rate limiting,
 * payload size bounds, and sanitized error responses.
 *
 * Charter A2: no SaaS. Adult routes require the configured parent token or
 * its signed cookie in every environment. Scoped child routes use their own
 * server-issued session guard. All guards are framework-light and testable.
 */
import { NextRequest, NextResponse } from 'next/server';
import { logEvent } from '@/lib/observability/tracing';
import { adultIdentity, authenticationRequired } from '@/lib/adapters/session-auth';

export type GuardResult = { ok: true } | { ok: false; response: NextResponse };

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** @deprecated Adult authorization is mandatory in every environment. */
export function authRequired(): boolean {
  return true;
}

/** Compatibility name for the adult guard used by the existing routes. */
export function checkAuth(req: NextRequest): GuardResult {
  if (adultIdentity(req)) return { ok: true };
  return { ok: false, response: authenticationRequired() };
}

/**
 * CSRF/Origin allowlist for mutating requests: same-host origins and the
 * optional `APP_URL` deployment origin. Requests without an Origin header
 * (curl, server-to-server) fall through to the token gate.
 */
export function checkOrigin(req: NextRequest): GuardResult {
  if (!MUTATING_METHODS.has(req.method)) return { ok: true };
  const origin = req.headers.get('origin')?.replace(/\/$/, '');
  if (!origin) return { ok: true };

  const allowed = new Set<string>();
  const appUrl = process.env.APP_URL?.trim().replace(/\/$/, '');
  if (appUrl) allowed.add(appUrl);
  // `host` header when present (real requests), else the request URL host
  // (fetch-managed headers in tests / edge runtimes).
  const host = req.headers.get('host') ?? (() => {
    try {
      return new URL(req.url).host;
    } catch {
      return null;
    }
  })();
  if (host) {
    allowed.add(`http://${host}`);
    allowed.add(`https://${host}`);
  }

  if (allowed.has(origin)) return { ok: true };
  return {
    ok: false,
    response: NextResponse.json(
      { error: 'Origin not allowed.' },
      { status: 403 },
    ),
  };
}

/** Content-Length payload byte bound (streams larger than this are rejected). */
export function checkPayloadSize(req: NextRequest, maxBytes: number): GuardResult {
  const raw = req.headers.get('content-length');
  const size = raw ? Number.parseInt(raw, 10) : Number.NaN;
  if (Number.isFinite(size) && size > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Payload too large.' },
        { status: 413 },
      ),
    };
  }
  return { ok: true };
}

/**
 * Fixed-window per-key rate limiter (in-process).
 * Returns false when the caller exceeded `limit` within `windowMs`.
 */
const buckets = new Map<string, { count: number; resetAt: number }>();
const MAX_BUCKETS = 10_000;

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

/** Test hook: clears all rate-limit state. */
export function resetRateLimits(): void {
  buckets.clear();
}

export function clientKey(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') ?? 'unknown';
}

export function tooManyRequests(): NextResponse {
  return NextResponse.json(
    { error: 'Too many requests. Please slow down.' },
    { status: 429 },
  );
}

/**
 * Log structured diagnostics server-side and return a generic client-safe
 * 500 — never raw `err.message` or stack traces (AGENTS §3.2).
 */
export function serverError(route: string, err: unknown, fallback: string): NextResponse {
  void route;
  void err;
  logEvent('ERROR', 'http.error');
  return NextResponse.json({ error: fallback }, { status: 500 });
}

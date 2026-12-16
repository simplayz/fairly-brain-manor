/**
 * HTTP edge guards (interface adapter): auth, CSRF/Origin, rate limiting,
 * payload size bounds, and sanitized error responses.
 *
 * Charter A2: no SaaS. Auth is env-gated (`MANOR_API_TOKEN`), dev stays open
 * via `ALLOW_LOCAL_NO_AUTH=true`, production fails closed unless explicitly
 * opted out. All guards are framework-light and unit-testable.
 */
import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

export type GuardResult = { ok: true } | { ok: false; response: NextResponse };

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isLocalNoAuthOptOut(): boolean {
  return process.env.ALLOW_LOCAL_NO_AUTH === 'true';
}

/** True when this deployment must reject unauthenticated requests. */
export function authRequired(): boolean {
  if (process.env.MANOR_API_TOKEN?.trim()) return true;
  if (process.env.NODE_ENV === 'production' && !isLocalNoAuthOptOut()) return true;
  return false;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Bearer-token check. Dev default (no token, non-production) passes. */
export function checkAuth(req: NextRequest): GuardResult {
  const token = process.env.MANOR_API_TOKEN?.trim();
  if (!token) {
    if (authRequired()) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Authentication required.' },
          { status: 401 },
        ),
      };
    }
    return { ok: true };
  }
  const header = req.headers.get('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (provided && safeEqual(provided, token)) return { ok: true };
  return {
    ok: false,
    response: NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 },
    ),
  };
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
  if (err instanceof Error) {
    console.error(`[${route}] ${err.name}: ${err.message}`, err.stack);
  } else {
    console.error(`[${route}]`, err);
  }
  return NextResponse.json({ error: fallback }, { status: 500 });
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, type NextResponse } from 'next/server';
import {
  ADULT_SESSION_COOKIE,
  ADULT_SESSION_TTL_MS,
  CHILD_SESSION_COOKIE,
  CHILD_SESSION_TTL_MS,
  adultIdentity,
  childIdentity,
  issueSession,
  sessionCookieHeader,
  verifySessionValue,
} from '@/lib/adapters/session-auth';

const mocks = vi.hoisted(() => ({ cleanup: vi.fn() }));
vi.mock('@/lib/application/child-request', () => ({
  CHILD_DELETION_CAVEAT: 'live rows only; other copies may remain',
  cleanupChildSessionsBestEffort: mocks.cleanup,
}));

const parentRoute = await import('@/app/api/parent/session/route');
const sessionRoute = await import('@/app/api/session/route');
const childSessionRoute = await import('@/app/api/child/session/route');
const { resetRateLimits } = await import('@/lib/adapters/http-guard');

function responseCookies(response: Response) {
  return (response as NextResponse).cookies;
}

function cookieExpiryMs(cookie: { expires?: number | Date } | undefined): number {
  expect(cookie?.expires).toBeDefined();
  return cookie!.expires instanceof Date
    ? cookie!.expires.getTime()
    : Number(cookie!.expires);
}

function request(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

beforeEach(() => {
  resetRateLimits();
  vi.stubEnv('MANOR_API_TOKEN', 'test-secret');
  vi.stubEnv('ALLOW_LOCAL_NO_AUTH', 'true');
  mocks.cleanup.mockReset();
  mocks.cleanup.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('signed session credentials', () => {
  it('uses the approved fixed adult and child lifetimes with unique session IDs', () => {
    const now = 1_800_000_000_000;
    const adult = issueSession('adult', now);
    const child = issueSession('child', now);
    const anotherChild = issueSession('child', now);

    expect(adult.claims.expiresAt - adult.claims.issuedAt).toBe(ADULT_SESSION_TTL_MS);
    expect(child.claims.expiresAt - child.claims.issuedAt).toBe(CHILD_SESSION_TTL_MS);
    expect(ADULT_SESSION_TTL_MS).toBe(8 * 60 * 60 * 1000);
    expect(CHILD_SESSION_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(child.claims.sessionId).not.toBe(anotherChild.claims.sessionId);
    expect(verifySessionValue(adult.value, 'adult', now + 1000).claims?.sessionId)
      .toBe(adult.claims.sessionId);
    expect(verifySessionValue(child.value, 'child', now + 1000).claims?.sessionId)
      .toBe(child.claims.sessionId);
  });

  it('rejects tampering, role substitution, malformed values, and expiry', () => {
    const now = 1_800_000_000_000;
    const child = issueSession('child', now);
    const adult = issueSession('adult', now);
    const [payload, signature] = child.value.split('.');
    const replacement = signature[0] === 'A' ? 'B' : 'A';
    const tampered = `${payload}.${replacement}${signature.slice(1)}`;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
    const changedPayload = Buffer.from(JSON.stringify({ ...claims, role: 'adult' })).toString('base64url');

    expect(verifySessionValue(tampered, 'child', now).claims).toBeNull();
    expect(verifySessionValue(`${changedPayload}.${signature}`, 'adult', now).claims).toBeNull();
    expect(verifySessionValue(child.value, 'adult', now).claims).toBeNull();
    expect(verifySessionValue(adult.value, 'child', now).claims).toBeNull();
    expect(verifySessionValue('not-a-session', 'child', now).claims).toBeNull();
    expect(verifySessionValue(`${payload}.`, 'child', now).claims).toBeNull();

    const beforeExpiry = verifySessionValue(child.value, 'child', child.claims.expiresAt - 1);
    const atExpiry = verifySessionValue(child.value, 'child', child.claims.expiresAt);
    expect(beforeExpiry.claims?.sessionId).toBe(child.claims.sessionId);
    expect(beforeExpiry.expired).toBe(false);
    expect(atExpiry.claims?.sessionId).toBe(child.claims.sessionId);
    expect(atExpiry.expired).toBe(true);
  });

  it('does not allow either cookie role to authenticate the other role', () => {
    const adult = issueSession('adult');
    const child = issueSession('child');
    const adultRequest = request('/api/manor', { cookie: sessionCookieHeader('adult', adult.value) });
    const childRequest = request('/api/child/agent', { cookie: sessionCookieHeader('child', child.value) });
    const crossedAdult = request('/api/manor', { cookie: sessionCookieHeader('adult', child.value) });
    const crossedChild = request('/api/child/agent', { cookie: sessionCookieHeader('child', adult.value) });

    expect(adultIdentity(adultRequest)?.claims?.role).toBe('adult');
    expect(childIdentity(childRequest)?.role).toBe('child');
    expect(adultIdentity(crossedAdult)).toBeNull();
    expect(childIdentity(crossedChild)).toBeNull();
  });
});

describe('session HTTP routes', () => {
  it('verifies the parent token and sets an eight-hour HttpOnly Secure SameSite=Strict cookie', async () => {
    const rejected = await parentRoute.POST(request('/api/parent/session', {
      method: 'POST',
      body: { token: 'wrong-secret' },
    }));
    expect(rejected.status).toBe(401);
    expect(await rejected.json()).toEqual({ error: 'Parent token was not accepted.' });
    expect(responseCookies(rejected).get(ADULT_SESSION_COOKIE)).toBeUndefined();

    const response = await parentRoute.POST(request('/api/parent/session', {
      method: 'POST',
      body: { token: 'test-secret' },
    }));
    expect(response.status).toBe(200);
    const cookie = responseCookies(response).get(ADULT_SESSION_COOKIE);
    expect(cookie).toBeDefined();
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.secure).toBe(true);
    expect(cookie?.sameSite).toBe('strict');
    expect(cookie?.path).toBe('/');
    const inspection = verifySessionValue(cookie?.value, 'adult');
    expect(inspection.claims?.expiresAt! - inspection.claims?.issuedAt!).toBe(ADULT_SESSION_TTL_MS);
    // Next normalizes Expires from floor-second Max-Age; allow that <1s
    // serialization difference while the signed claims remain authoritative.
    expect(Math.abs(cookieExpiryMs(cookie) - inspection.claims!.expiresAt)).toBeLessThanOrEqual(1000);
    expect(JSON.stringify(await response.json())).not.toContain('test-secret');
  });

  it('clears only the adult cookie on parent logout', async () => {
    const response = await parentRoute.DELETE(request('/api/parent/session', { method: 'DELETE' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ adultAuthenticated: false });
    const adult = responseCookies(response).get(ADULT_SESSION_COOKIE);
    expect(adult?.value).toBe('');
    expect(adult?.maxAge).toBe(0);
    expect(cookieExpiryMs(adult)).toBe(0);
    expect(responseCookies(response).get(CHILD_SESSION_COOKIE)).toBeUndefined();
  });

  it('issues and reuses a seven-day child session without renewing its fixed expiry', async () => {
    const issued = await childSessionRoute.POST(request('/api/child/session', {
      method: 'POST',
      body: {},
    }));
    expect(issued.status).toBe(200);
    const cookie = responseCookies(issued).get(CHILD_SESSION_COOKIE);
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.secure).toBe(true);
    expect(cookie?.sameSite).toBe('strict');
    const first = verifySessionValue(cookie?.value, 'child').claims;
    expect(first).not.toBeNull();
    expect(first!.expiresAt - first!.issuedAt).toBe(CHILD_SESSION_TTL_MS);
    expect((await issued.json()).childSession.expiresAt).toBe(first!.expiresAt);

    const cookieHeader = sessionCookieHeader('child', cookie!.value);
    const reused = await sessionRoute.GET(request('/api/session', { cookie: cookieHeader }));
    expect(reused.status).toBe(200);
    expect((await reused.json()).childSession.expiresAt).toBe(first!.expiresAt);
    expect(responseCookies(reused).get(CHILD_SESSION_COOKIE)).toBeUndefined();

    const adult = issueSession('adult');
    const both = await sessionRoute.GET(request('/api/session', {
      cookie: `${cookieHeader}; ${sessionCookieHeader('adult', adult.value)}`,
    }));
    expect((await both.json()).adultAuthenticated).toBe(true);
    expect(responseCookies(both).get(CHILD_SESSION_COOKIE)).toBeUndefined();
  });

  it('bootstraps a child session without reading adult manor data and fails closed without configuration', async () => {
    const response = await sessionRoute.GET(request('/api/session'));
    expect(response.status).toBe(200);
    expect((await response.json()).adultAuthenticated).toBe(false);
    expect(responseCookies(response).get(CHILD_SESSION_COOKIE)?.value).toBeTruthy();
    expect(mocks.cleanup).toHaveBeenCalled();

    vi.stubEnv('MANOR_API_TOKEN', '');
    const unconfigured = await sessionRoute.GET(request('/api/session'));
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toEqual({ error: 'Session authentication is not configured.' });
    expect(responseCookies(unconfigured).get(CHILD_SESSION_COOKIE)).toBeUndefined();
  });
});

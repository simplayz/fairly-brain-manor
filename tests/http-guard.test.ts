import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import {
  checkAuth,
  checkOrigin,
  checkPayloadSize,
  clientKey,
  rateLimit,
  resetRateLimits,
} from '@/lib/adapters/http-guard';

const originalEnv = { ...process.env };

function req(
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
): NextRequest {
  return new NextRequest(input, init);
}

beforeEach(() => {
  resetRateLimits();
  delete process.env.MANOR_API_TOKEN;
  delete process.env.APP_URL;
  process.env.ALLOW_LOCAL_NO_AUTH = 'true';
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe('checkAuth (Charter A2)', () => {
  it('rejects dev requests with no token even when local no-auth is requested', () => {
    const r = req('http://localhost/api/manor', { method: 'PUT' });
    expect(checkAuth(r).ok).toBe(false);
  });

  it('rejects missing bearer token when MANOR_API_TOKEN is set', () => {
    process.env.MANOR_API_TOKEN = 'secret-token';
    const r = req('http://localhost/api/manor', { method: 'PUT' });
    const result = checkAuth(r);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it('rejects a wrong bearer token', () => {
    process.env.MANOR_API_TOKEN = 'secret-token';
    const r = req('http://localhost/api/manor', {
      method: 'PUT',
      headers: { authorization: 'Bearer wrong-token' },
    });
    const result = checkAuth(r);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it('accepts the correct bearer token', () => {
    process.env.MANOR_API_TOKEN = 'secret-token';
    const r = req('http://localhost/api/manor', {
      method: 'PUT',
      headers: { authorization: 'Bearer secret-token' },
    });
    expect(checkAuth(r).ok).toBe(true);
  });

  it('fails closed in production without a token even when opted out', () => {
    Object.assign(process.env, { NODE_ENV: 'production', ALLOW_LOCAL_NO_AUTH: 'true' });
    const r = req('http://localhost/api/manor', { method: 'PUT' });
    const result = checkAuth(r);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });
});

describe('checkOrigin (CSRF)', () => {
  it('passes requests without an Origin header (non-browser clients)', () => {
    const r = req('http://localhost/api/manor', { method: 'PUT' });
    expect(checkOrigin(r).ok).toBe(true);
  });

  it('passes same-host origins', () => {
    const r = req('http://localhost:3000/api/manor', {
      method: 'PUT',
      headers: { origin: 'http://localhost:3000' },
    });
    expect(checkOrigin(r).ok).toBe(true);
  });

  it('passes the configured APP_URL origin', () => {
    process.env.APP_URL = 'https://manor.example.com';
    const r = req('https://proxy.example.com/api/manor', {
      method: 'PUT',
      headers: { origin: 'https://manor.example.com' },
    });
    expect(checkOrigin(r).ok).toBe(true);
  });

  it('rejects a foreign origin on mutating requests', () => {
    const r = req('http://localhost:3000/api/manor', {
      method: 'PUT',
      headers: { origin: 'https://evil.example.com' },
    });
    const result = checkOrigin(r);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(403);
  });

  it('ignores origin on safe methods', () => {
    const r = req('http://localhost:3000/api/manor', {
      method: 'GET',
      headers: { origin: 'https://evil.example.com' },
    });
    expect(checkOrigin(r).ok).toBe(true);
  });
});

describe('checkPayloadSize', () => {
  it('rejects payloads over the byte bound with 413', () => {
    const r = req('http://localhost/api/manor', {
      method: 'PUT',
      headers: { 'content-length': String(6_000_000) },
    });
    const result = checkPayloadSize(r, 5_000_000);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(413);
  });

  it('passes payloads within the bound', () => {
    const r = req('http://localhost/api/manor', {
      method: 'PUT',
      headers: { 'content-length': '1000' },
    });
    expect(checkPayloadSize(r, 5_000_000).ok).toBe(true);
  });
});

describe('rateLimit', () => {
  it('allows up to the limit then blocks', () => {
    for (let i = 0; i < 3; i++) {
      expect(rateLimit('ip-1', 3, 60_000)).toBe(true);
    }
    expect(rateLimit('ip-1', 3, 60_000)).toBe(false);
  });

  it('tracks keys independently', () => {
    for (let i = 0; i < 3; i++) rateLimit('ip-a', 3, 60_000);
    expect(rateLimit('ip-a', 3, 60_000)).toBe(false);
    expect(rateLimit('ip-b', 3, 60_000)).toBe(true);
  });

  it('resets after the window elapses', async () => {
    expect(rateLimit('ip-w', 1, 60)).toBe(true);
    expect(rateLimit('ip-w', 1, 60)).toBe(false);
    await new Promise((r) => setTimeout(r, 90));
    expect(rateLimit('ip-w', 1, 60)).toBe(true);
  });

  it('derives a stable client key', () => {
    const r = req('http://localhost/api/manor', {
      headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' },
    });
    expect(clientKey(r)).toBe('203.0.113.7');
  });
});

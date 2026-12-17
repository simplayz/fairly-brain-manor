import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { hydrate } = vi.hoisted(() => ({ hydrate: vi.fn() }));
vi.mock('@/lib/application/manor-use-cases', () => ({ hydrateManor: hydrate, resetManor: vi.fn(), saveManor: vi.fn() }));
const route = await import('@/app/api/manor/route');

function get(authorization?: string) {
  return new NextRequest('http://localhost/api/manor', { headers: authorization ? { authorization } : {} });
}
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('MANOR_API_TOKEN', 'test-secret');
  vi.stubEnv('ALLOW_LOCAL_NO_AUTH', 'false');
  hydrate.mockReset();
  hydrate.mockResolvedValue({ manorName: 'Private manor', rooms: [{ notes: ['private note'] }] });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe('manor GET authentication and caching', () => {
  it('rejects missing and invalid tokens before reading private manor data', async () => {
    for (const authorization of [undefined, 'Bearer incorrect', 'Basic test-secret']) {
      const res = await route.GET(get(authorization));
      expect(res.status).toBe(401);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.text()).not.toContain('private note');
    }
    expect(hydrate).not.toHaveBeenCalled();
  });

  it('permits a valid token and prohibits caching the private response', async () => {
    const res = await route.GET(get('Bearer test-secret'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await res.json()).manorName).toBe('Private manor');
    expect(hydrate).toHaveBeenCalledOnce();
  });

  it('fails closed without a token in production unless local opt-out is explicit', async () => {
    vi.stubEnv('MANOR_API_TOKEN', '');
    const denied = await route.GET(get());
    expect(denied.status).toBe(401);
    expect(hydrate).not.toHaveBeenCalled();
    vi.stubEnv('ALLOW_LOCAL_NO_AUTH', 'true');
    expect((await route.GET(get())).status).toBe(200);
    expect(hydrate).toHaveBeenCalledOnce();
  });

  it('marks write, reset and error responses as no-store', async () => {
    for (const method of ['PUT', 'POST'] as const) {
      const denied = await route[method](new NextRequest('http://localhost/api/manor', { method }));
      expect(denied.status).toBe(401);
      expect(denied.headers.get('cache-control')).toBe('no-store');
    }
    hydrate.mockRejectedValue(new Error('private internal message'));
    const failure = await route.GET(get('Bearer test-secret'));
    expect(failure.status).toBe(500);
    expect(failure.headers.get('cache-control')).toBe('no-store');
    expect(await failure.text()).not.toContain('private internal message');
  });
});

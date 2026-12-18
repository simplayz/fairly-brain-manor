import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';

// Deterministic guard state for this isolated test worker.
delete process.env.OPENCODE_API_KEY;
process.env.MANOR_API_TOKEN = 'test-secret';
process.env.ALLOW_LOCAL_NO_AUTH = 'true';

const agentRoute = await import('@/app/api/agent/route');
const { resetRateLimits } = await import('@/lib/adapters/http-guard');

const validPayload = {
  goal: 'Plan my week',
  fairy: {
    ...DEFAULT_MANOR_STATE.fairy,
    name: 'Fern',
    persona: 'warm supervisor',
  },
  rooms: [{
    ...DEFAULT_MANOR_STATE.rooms[0],
    id: 'library',
    name: 'Library Hall',
  }],
  workflow: {
    ...DEFAULT_MANOR_STATE.workflow,
    id: 'wf',
    nodes: [{ ...DEFAULT_MANOR_STATE.workflow.nodes[0], id: 'n1' }],
    edges: [],
  },
  mode: 'intake' as const,
};

function post(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/agent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-secret' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  resetRateLimits();
});

afterEach(() => {
  resetRateLimits();
});

describe('POST /api/agent (F-04)', () => {
  it('returns 400 for malformed JSON — never 500', async () => {
    const res = await agentRoute.POST(post('{oops'));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Malformed JSON body.');
  });

  it('returns 400 for a payload missing required fields', async () => {
    const res = await agentRoute.POST(post({ hello: 'world' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Invalid agent request payload.');
    expect(Array.isArray(body.issues)).toBe(true);
  });

  it('returns 400 for an empty goal even when otherwise valid', async () => {
    const res = await agentRoute.POST(post({ ...validPayload, goal: '   ' }));
    expect(res.status).toBe(400);
  });

  it('returns 400 for an unknown mode', async () => {
    const res = await agentRoute.POST(post({ ...validPayload, mode: 'root' }));
    expect(res.status).toBe(400);
  });

  it('returns a config 500 (no key) for a valid payload without leaking internals', async () => {
    const res = await agentRoute.POST(post(validPayload));
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).toContain('OPENCODE_API_KEY');
    expect(text).not.toContain('at Object');
    expect(text).not.toContain(process.cwd());
  });

  it('rate limits bursts with 429', async () => {
    let saw429 = false;
    // Budget: 20 requests/min per key — hammer until the limiter trips.
    for (let i = 0; i < 25 && !saw429; i++) {
      const res = await agentRoute.POST(post({ goal: `burst ${i}` }));
      if (res.status === 429) saw429 = true;
      else expect([400, 500]).toContain(res.status);
    }
    expect(saw429).toBe(true);
  });

  it('rejects foreign origins on mutating requests', async () => {
    const req = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer test-secret',
        origin: 'https://evil.example.com',
      },
      body: JSON.stringify(validPayload),
    });
    const res = await agentRoute.POST(req);
    expect(res.status).toBe(403);
  });
});

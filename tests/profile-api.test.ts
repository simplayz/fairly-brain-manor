import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manor-profile-api-'));
process.env.DATABASE_URL = `file:${path.join(dir, 'manor.db')}`;
process.env.ALLOW_LOCAL_NO_AUTH = 'true';
process.env.MANOR_API_TOKEN = 'test-secret';
const route = await import('@/app/api/profile/route');
const { resetRateLimits } = await import('@/lib/adapters/http-guard');
const { getLibsqlClient, ensureManorDb } = await import('@/lib/db');
const { profileProposals } = await import('@/lib/db/schema');

function post(payload: unknown, headers: Record<string, string> = {}, authenticated = true) {
  const authorization: Record<string, string> = authenticated && !Object.hasOwn(headers, 'authorization')
    ? { authorization: 'Bearer test-secret' }
    : {};
  return new NextRequest('http://localhost/api/profile', { method: 'POST', headers: { 'content-type': 'application/json', ...authorization, ...headers }, body: JSON.stringify(payload) });
}
function get(headers: Record<string, string> = {}, authenticated = true) {
  const authorization: Record<string, string> = authenticated && !Object.hasOwn(headers, 'authorization')
    ? { authorization: 'Bearer test-secret' }
    : {};
  return new NextRequest('http://localhost/api/profile', { headers: { ...authorization, ...headers } });
}
beforeEach(() => { resetRateLimits(); process.env.MANOR_API_TOKEN = 'test-secret'; });
afterAll(() => { getLibsqlClient().close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('profile API', () => {
  it('requires configured auth for reads and changes and applies origin checks', async () => {
    process.env.MANOR_API_TOKEN = 'test-secret';
    expect((await route.GET(get({}, false))).status).toBe(401);
    expect((await route.POST(post({ action: 'propose', key: 'goal', value: 'x' }, {}, false))).status).toBe(401);
    expect((await route.GET(get({ authorization: 'Bearer test-secret' }))).status).toBe(200);
    expect((await route.POST(post({ action: 'propose', key: 'goal', value: 'x' }, { authorization: 'Bearer test-secret', origin: 'https://attacker.test' }))).status).toBe(403);
  });

  it('prevents source spoofing, validates input, and bounds body bytes even without Content-Length', async () => {
    expect((await route.POST(post({ action: 'propose', key: 'goal', value: 'x', source: 'assistant' }))).status).toBe(400);
    expect((await route.POST(post({ action: 'propose', key: '../escape', value: 'x' }))).status).toBe(400);
    expect((await route.POST(post({ action: 'propose', key: 'goal', value: 'x'.repeat(17_000) }))).status).toBe(413);
    expect((await route.POST(post({ action: 'forget', key: 'goal' }))).status).toBe(400);
  });

  it('allows explicit review, protects stale changes, and forgets values and proposal history', async () => {
    const a = await route.POST(post({ action: 'propose', key: 'goal', value: 'A private goal' }));
    expect(a.status).toBe(201);
    const aBody = await a.json();
    expect(aBody.proposal.source).toBe('user');
    const b = await route.POST(post({ action: 'propose', key: 'goal', value: 'A newer goal' }));
    const bBody = await b.json();
    const prior = await (await route.GET(get())).json();
    expect(prior.entries).toEqual([]);
    expect(prior.proposals).toHaveLength(2);
    expect((await route.POST(post({ action: 'decide', id: bBody.proposal.id, decision: 'approve' }))).status).toBe(200);
    expect((await route.POST(post({ action: 'decide', id: aBody.proposal.id, decision: 'approve' }))).status).toBe(409);
    expect((await route.POST(post({ action: 'decide', id: bBody.proposal.id, decision: 'approve' }))).status).toBe(409);
    expect((await route.POST(post({ action: 'forget', key: 'goal', confirmation: 'DELETE' }))).status).toBe(200);
    const afterRes = await route.GET(get());
    expect(afterRes.headers.get('cache-control')).toBe('no-store');
    const after = await afterRes.json();
    expect(after.entries).toEqual([]);
    expect(after.proposals).toEqual([]);
    const db = await ensureManorDb();
    expect(await db.select().from(profileProposals).where(eq(profileProposals.key, 'goal'))).toEqual([]);
  });
});

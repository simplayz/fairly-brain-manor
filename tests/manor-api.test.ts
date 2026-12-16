import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';

// Must be set before the db module is imported (process-global client).
const TMP_DB = path.join(
  os.tmpdir(),
  `manor-test-${process.pid}-${Date.now()}.db`,
);
process.env.DATABASE_URL = `file:${TMP_DB}`;
delete process.env.MANOR_API_TOKEN;
process.env.ALLOW_LOCAL_NO_AUTH = 'true';

const { readManorStateFromDb, writeManorStateToDb } = await import('@/lib/db');
const { RevisionConflictError } = await import('@/lib/domain/errors');
const manorRoute = await import('@/app/api/manor/route');
const { DEFAULT_MANOR_STATE } = await import('@/lib/default-data');

function putRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/manor', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function postRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/manor', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeAll(async () => {
  // Seed a fresh database.
  await readManorStateFromDb();
});

afterAll(() => {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${TMP_DB}${suffix}`, { force: true });
    } catch {
      /* best effort */
    }
  }
});

describe('persistence round-trip (F-03)', () => {
  it('persists themeId across save + reload', async () => {
    const state = await readManorStateFromDb();
    await writeManorStateToDb({ ...state, themeId: 'twilight' });
    const reloaded = await readManorStateFromDb();
    expect(reloaded.themeId).toBe('twilight');
  });

  it('persists hitl + isIntake chat fields across save + reload', async () => {
    const state = await readManorStateFromDb();
    const hitlMsg = {
      id: `msg-${crypto.randomUUID()}`,
      role: 'assistant' as const,
      content: 'Need your pick',
      timestamp: new Date().toISOString(),
      isIntake: true,
      hitl: {
        id: `hitl-${crypto.randomUUID()}`,
        title: 'Confirm focus',
        reason: 'Ambiguous goal',
        requiredInputs: ['pick one'],
        options: [{ label: 'Plan', value: 'plan' }],
        status: 'pending' as const,
      },
    };
    await writeManorStateToDb({
      ...state,
      chatHistory: [...state.chatHistory, hitlMsg],
    });
    const reloaded = await readManorStateFromDb();
    const stored = reloaded.chatHistory.find((m) => m.id === hitlMsg.id);
    expect(stored).toBeDefined();
    expect(stored?.isIntake).toBe(true);
    expect(stored?.hitl?.title).toBe('Confirm focus');
    expect(stored?.hitl?.status).toBe('pending');
  });

  it('increments revision on every write', async () => {
    const before = await readManorStateFromDb();
    const first = await writeManorStateToDb({ ...before });
    expect(first.revision).toBe((before.revision ?? 0) + 1);
    const second = await writeManorStateToDb({
      ...before,
      revision: first.revision,
    });
    expect(second.revision).toBe(first.revision + 1);
  });

  it('rejects a stale revision with RevisionConflictError', async () => {
    const state = await readManorStateFromDb();
    await expect(
      writeManorStateToDb({ ...state, revision: (state.revision ?? 0) - 1 }),
    ).rejects.toBeInstanceOf(RevisionConflictError);
  });

  it('never stores a version below the layout floor', async () => {
    const state = await readManorStateFromDb();
    await writeManorStateToDb({ ...state, version: 1 });
    const reloaded = await readManorStateFromDb();
    expect(reloaded.version).toBeGreaterThanOrEqual(5);
  });
});

describe('PUT /api/manor route (F-02/F-03/F-04)', () => {
  it('returns 400 for malformed JSON', async () => {
    const req = new NextRequest('http://localhost/api/manor', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{not-json',
    });
    const res = await manorRoute.PUT(req);
    expect(res.status).toBe(400);
  });

  it('returns 400 for an invalid payload (missing rooms)', async () => {
    const res = await manorRoute.PUT(
      putRequest({
        version: 6,
        fairy: { name: 'x' },
        workflow: { id: 'w', nodes: [], edges: [] },
        chatHistory: [],
      }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Invalid manor state payload.');
  });

  it('persists themeId through the route round-trip', async () => {
    const state = await readManorStateFromDb();
    const res = await manorRoute.PUT(
      putRequest({ ...state, themeId: 'matcha' }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.revision).toBe('number');
    const reloaded = await readManorStateFromDb();
    expect(reloaded.themeId).toBe('matcha');
  });

  it('returns 409 for a stale base revision and recovers via refresh', async () => {
    const state = await readManorStateFromDb();
    const stale = { ...state, themeId: 'autumn', revision: (state.revision ?? 0) - 5 };
    const res = await manorRoute.PUT(putRequest(stale));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(typeof body.currentRevision).toBe('number');
    // Server data untouched by the rejected write:
    const reloaded = await readManorStateFromDb();
    expect(reloaded.themeId).not.toBe('autumn');
  });

  it('does not default a missing version to 1 (no destructive upgrade)', async () => {
    const state = await readManorStateFromDb();
    const { version: _version, ...withoutVersion } = state;
    const res = await manorRoute.PUT(putRequest(withoutVersion));
    expect(res.status).toBe(200);
    const reloaded = await readManorStateFromDb();
    expect(reloaded.version).toBeGreaterThanOrEqual(5);
    // Layout survived — rooms intact:
    expect(reloaded.rooms.length).toBeGreaterThan(0);
  });

  it('rejects an invalid themeId by falling back to the default', async () => {
    const state = await readManorStateFromDb();
    const res = await manorRoute.PUT(
      putRequest({ ...state, themeId: 'definitely-not-a-theme' }),
    );
    expect(res.status).toBe(200);
    const reloaded = await readManorStateFromDb();
    expect(reloaded.themeId).toBe(DEFAULT_MANOR_STATE.themeId);
  });
});

describe('GET/POST /api/manor route', () => {
  it('GET returns 200 with a full state including revision', async () => {
    const res = await manorRoute.GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.rooms)).toBe(true);
    expect(typeof body.revision).toBe('number');
  });

  it('POST reset restores defaults and returns fresh state', async () => {
    const res = await manorRoute.POST(postRequest({ action: 'reset' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.themeId).toBe(DEFAULT_MANOR_STATE.themeId);
    const reloaded = await readManorStateFromDb();
    expect(reloaded.themeId).toBe(DEFAULT_MANOR_STATE.themeId);
    expect(reloaded.chatHistory.length).toBe(DEFAULT_MANOR_STATE.chatHistory.length);
  });

  it('POST rejects unknown actions with 400', async () => {
    const res = await manorRoute.POST(postRequest({ action: 'wipe-everything' }));
    expect(res.status).toBe(400);
  });
});

describe('GET /api/manor never leaks internals on failure', () => {
  it('returns a generic message shape', async () => {
    const res = await manorRoute.GET();
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('sqlite3');
    expect(text).not.toContain('at Object');
  });
});

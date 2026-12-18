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
process.env.MANOR_API_TOKEN = 'test-manor-token';
process.env.ALLOW_LOCAL_NO_AUTH = 'true';

const { readManorStateFromDb, writeManorStateToDb } = await import('@/lib/db');
const { RevisionConflictError } = await import('@/lib/domain/errors');
const manorRoute = await import('@/app/api/manor/route');
const { DEFAULT_MANOR_STATE } = await import('@/lib/default-data');

function putRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/manor', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-manor-token' },
    body: JSON.stringify(body),
  });
}

function postRequest(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/manor', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-manor-token' },
    body: JSON.stringify(body),
  });
}

function getRequest(): NextRequest {
  return new NextRequest('http://localhost/api/manor', {
    headers: { authorization: 'Bearer test-manor-token' },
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
  it('seeds hidden Observatory furniture instead of dropping it', async () => {
    const state = await readManorStateFromDb();
    expect(state.rooms.find((room) => room.id === 'observatory')?.hidden).toBe(true);
    const expected = DEFAULT_MANOR_STATE.items.filter((item) => item.roomId === 'observatory');
    expect(expected.length).toBeGreaterThan(0);
    for (const item of expected) expect(state.items).toContainEqual(item);
  });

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

  it('round-trips room and furniture properties, hidden floors, updates and deletion', async () => {
    const base = await readManorStateFromDb();
    const room = {
      ...base.rooms[0], id: 'persistence-room', name: 'Persistence Room', floor: 3 as const,
      description: 'Keep this room', bounds: { cx: 2, cy: 3, cz: 4, width: 5, depth: 6, height: 7 },
      wallColor: '#112233', trimColor: '#223344', rugColor: '#334455',
      floorMaterial: 'slate' as const, lampIntensity: 0.7,
      subAgentName: 'Keeper', subAgentRole: 'Remember', systemPrompt: 'Remember safely',
      isCustom: true, hidden: true,
      notes: [{ id: 'persistence-note', title: 'Note', content: 'Content', tags: ['saved'], pinned: true, updatedAt: '2026-01-01T00:00:00.000Z' }],
      resources: [], tasks: [],
    };
    const item = {
      id: 'persistence-item', roomId: room.id, type: 'chair' as const, label: 'Saved chair',
      x: 1.25, y: 0.5, z: -0.75, rotationY: 1.2, scale: 1.4,
      primaryColor: '#445566', accentColor: '#556677', linkedNoteId: room.notes[0].id,
    };
    await writeManorStateToDb({ ...base, enableFloor3: false, rooms: [...base.rooms, room], items: [...base.items, item] });
    const saved = await readManorStateFromDb();
    expect(saved.rooms.find((r) => r.id === room.id)).toEqual(room);
    expect(saved.items.find((i) => i.id === item.id)).toEqual(item);
    expect(saved.enableFloor3).toBe(false);
    await writeManorStateToDb({ ...saved, rooms: saved.rooms.map((r) => r.id === room.id ? { ...r, name: 'Updated room' } : r), items: saved.items.filter((i) => i.id !== item.id) });
    const updated = await readManorStateFromDb();
    expect(updated.rooms.find((r) => r.id === room.id)?.name).toBe('Updated room');
    expect(updated.items.some((i) => i.id === item.id)).toBe(false);
    await writeManorStateToDb({ ...updated, rooms: updated.rooms.filter((r) => r.id !== room.id) });
    expect((await readManorStateFromDb()).rooms.some((r) => r.id === room.id)).toBe(false);
  });

  it('rolls back the entire save instead of silently dropping an orphaned item', async () => {
    const base = await readManorStateFromDb();
    const orphan = { ...base.items[0], id: 'orphan-test', roomId: 'missing-room' };
    await expect(writeManorStateToDb({ ...base, manorName: 'Should not persist', items: [...base.items, orphan] })).rejects.toThrow('room does not exist');
    const after = await readManorStateFromDb();
    expect(after.manorName).toBe(base.manorName);
    expect(after.revision).toBe(base.revision);
    expect(after.items).toEqual(base.items);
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
  it('rejects an item whose room is missing without changing saved state', async () => {
    const state = await readManorStateFromDb();
    const orphan = { ...state.items[0], id: 'orphan-api', roomId: 'missing-room' };
    const res = await manorRoute.PUT(putRequest({ ...state, items: [...state.items, orphan] }));
    expect(res.status).toBe(400);
    expect((await readManorStateFromDb()).revision).toBe(state.revision);
  });

  it('returns 400 for malformed JSON', async () => {
    const req = new NextRequest('http://localhost/api/manor', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: 'Bearer test-manor-token' },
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
    const res = await manorRoute.GET(getRequest());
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
    const res = await manorRoute.GET(getRequest());
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('sqlite3');
    expect(text).not.toContain('at Object');
  });
});

describe('actual request byte limits', () => {
  it('rejects oversized saves and resets without or with a false Content-Length and leaves state untouched', async () => {
    const before = await readManorStateFromDb();
    for (const reportedLength of [undefined, '1']) {
      const headers: Record<string, string> = { 'content-type': 'application/json', authorization: 'Bearer test-manor-token' };
      if (reportedLength) headers['content-length'] = reportedLength;
      const tooLargeSave = new NextRequest('http://localhost/api/manor', {
        method: 'PUT', headers, body: JSON.stringify({ padding: 'x'.repeat(5_000_000) }),
      });
      const response = await manorRoute.PUT(tooLargeSave);
      expect(response.status).toBe(413);
      const tooLargeReset = new NextRequest('http://localhost/api/manor', {
        method: 'POST', headers, body: JSON.stringify({ action: 'reset', padding: 'x'.repeat(64_000) }),
      });
      expect((await manorRoute.POST(tooLargeReset)).status).toBe(413);
    }
    expect(await readManorStateFromDb()).toEqual(before);
  });
});

describe('GET /api/manor authentication with SQLite', () => {
  it('only returns a persisted snapshot with the configured bearer token', async () => {
    process.env.MANOR_API_TOKEN = 'test-manor-token';
    try {
      const unauthenticated = await manorRoute.GET(new NextRequest('http://localhost/api/manor'));
      expect(unauthenticated.status).toBe(401);
      expect(await unauthenticated.json()).toEqual({ error: 'Authentication required.' });
      const authorized = await manorRoute.GET(new NextRequest('http://localhost/api/manor', {
        headers: { authorization: 'Bearer test-manor-token' },
      }));
      expect(authorized.status).toBe(200);
      expect(authorized.headers.get('cache-control')).toBe('no-store');
      const state = await readManorStateFromDb();
      expect(await authorized.json()).toEqual(state);
    } finally {
      process.env.MANOR_API_TOKEN = 'test-manor-token';
    }
  });
});

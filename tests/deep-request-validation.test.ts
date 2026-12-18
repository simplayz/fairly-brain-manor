import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  agentRequestPayloadSchema,
  manorStatePayloadSchema,
  parseWorkflowImport,
  MAX_CHAT_MESSAGES,
} from '@/lib/application/dto/schemas';
import {
  MAX_VALIDATION_ISSUES,
  MAX_VALIDATION_PATH_CHARS,
} from '@/lib/application/dto/validation-issues';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import {
  agentDirectOnlyInvalidCases,
  agentInvalidCases,
  manorInvalidCases,
  validAgentPayload as validMatrixAgentPayload,
  validManorPayload as validMatrixManorPayload,
  type UnknownRecord,
} from './deep-request-cases';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'manor-deep-validation-'));
const TMP_DB = path.join(TMP_DIR, 'manor.db');
process.env.DATABASE_URL = `file:${TMP_DB}`;
process.env.MANOR_API_TOKEN = 'test-secret';
process.env.ALLOW_LOCAL_NO_AUTH = 'true';

const db = await import('@/lib/db');
const useCases = await import('@/lib/application/manor-use-cases');
const writeSpy = vi.spyOn(db, 'writeManorStateToDb');
const saveSpy = vi.spyOn(useCases, 'saveManor');
const manorRoute = await import('@/app/api/manor/route');

function validState() {
  return structuredClone(DEFAULT_MANOR_STATE);
}

function validAgentPayload() {
  const state = validState();
  return {
    goal: 'Help me plan one small next step',
    activeRoomId: 'library',
    allowConfirmedProfile: false,
    allowProfileProposals: false,
    kidMode: false,
    fairy: state.fairy,
    rooms: state.rooms,
    workflow: state.workflow,
    mode: 'workflow' as const,
  };
}

function put(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/manor', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-secret' },
    body: JSON.stringify(body),
  });
}

async function expectBounded400(response: Response, error: string) {
  expect(response.status).toBe(400);
  expect(response.headers.get('content-type')).toContain('application/json');
  const body = await response.json() as {
    error?: string;
    issues?: { path?: string; message?: string }[];
  };
  expect(body.error).toBe(error);
  expect(Array.isArray(body.issues)).toBe(true);
  expect(body.issues!.length).toBeGreaterThan(0);
  expect(body.issues!.length).toBeLessThanOrEqual(MAX_VALIDATION_ISSUES);
  for (const issue of body.issues!) {
    expect(issue.path!.length).toBeLessThanOrEqual(MAX_VALIDATION_PATH_CHARS);
    expect(typeof issue.message).toBe('string');
  }
  expect(JSON.stringify(body)).not.toContain('unknown-sentinel');
  expect(JSON.stringify(body)).not.toContain('stack');
  return body;
}

function expectNoManorWrite() {
  expect(saveSpy).not.toHaveBeenCalled();
  expect(writeSpy).not.toHaveBeenCalled();
}

beforeAll(async () => {
  const initial = await db.readManorStateFromDb();
  await db.writeManorStateToDb({ ...initial, manorName: 'Prior revision sentinel' });
});

beforeEach(async () => {
  await db.readManorStateFromDb();
  writeSpy.mockClear();
  saveSpy.mockClear();
});

afterAll(() => {
  writeSpy.mockRestore();
  saveSpy.mockRestore();
  db.getLibsqlClient().close();
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

describe('R-01 reviewed nested regressions (red before the fix)', () => {
  it('rejects agent workflow.nodes=[null] at the shared boundary', () => {
    const payload = validAgentPayload() as unknown as Record<string, unknown>;
    payload.workflow = { ...(payload.workflow as Record<string, unknown>), nodes: [null] };
    expect(agentRequestPayloadSchema.safeParse(payload).success).toBe(false);
  });

  it('rejects agent rooms[0].notes=null at the shared boundary', () => {
    const payload = validAgentPayload() as unknown as Record<string, unknown>;
    const rooms = structuredClone(payload.rooms) as Record<string, unknown>[];
    rooms[0].notes = null;
    payload.rooms = rooms;
    expect(agentRequestPayloadSchema.safeParse(payload).success).toBe(false);
  });

  it('returns 400 for a manor room with missing notes and preserves the prior snapshot', async () => {
    const before = await db.readManorStateFromDb();
    const payload = validState() as unknown as Record<string, unknown>;
    const rooms = structuredClone(payload.rooms) as Record<string, unknown>[];
    delete rooms[0].notes;
    payload.rooms = rooms;

    const response = await manorRoute.PUT(put(payload));
    await expectBounded400(response, 'Invalid manor state payload.');
    expectNoManorWrite();
    expect(await db.readManorStateFromDb()).toEqual(before);
  });

  it('retains the existing 500-chat boundary without truncating history', async () => {
    const before = await db.readManorStateFromDb();
    const payload = validState();
    const template = payload.chatHistory[0];
    payload.chatHistory = Array.from({ length: MAX_CHAT_MESSAGES + 1 }, (_, index) => ({
      ...template,
      id: `msg-cap-${index}`,
      content: `message ${index}`,
    }));

    const response = await manorRoute.PUT(put(payload));
    await expectBounded400(response, 'Invalid manor state payload.');
    expectNoManorWrite();
    const after = await db.readManorStateFromDb();
    expect(after).toEqual(before);
    expect(after.chatHistory).toHaveLength(before.chatHistory.length);
  });
});

describe('R-01 compatibility and explicit unknowns (red before the fix)', () => {
  it('round-trips the complete default manor without omission', () => {
    const state = validState();
    const result = manorStatePayloadSchema.safeParse(state);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(state);
  });

  it('round-trips the current full browser agent shape', () => {
    const payload = validAgentPayload();
    const result = agentRequestPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(payload);
  });

  it('rejects rather than silently strips an unknown persisted nested field', () => {
    const state = validState() as unknown as Record<string, unknown>;
    const rooms = structuredClone(state.rooms) as Record<string, unknown>[];
    rooms[0].futurePersistedField = 'must not disappear';
    state.rooms = rooms;
    expect(manorStatePayloadSchema.safeParse(state).success).toBe(false);
  });

  it('round-trips every optional agent/HITL/image field in the matrix control', () => {
    const payload = validMatrixAgentPayload();
    const result = agentRequestPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(payload);
  });

  it('round-trips steps, suggestions, updates, receipts, and HITL in the matrix control', () => {
    const payload = validMatrixManorPayload();
    const result = manorStatePayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(payload);
  });

  it('preserves omitted optional fields and nullable image/GLB values distinctly', () => {
    const payload = validMatrixAgentPayload();
    for (const key of [
      'activeRoomId', 'allowConfirmedProfile', 'allowProfileProposals', 'kidMode',
      'mode', 'threadId', 'resume', 'hitlContext', 'image',
    ]) delete payload[key];
    const omitted = agentRequestPayloadSchema.safeParse(payload);
    expect(omitted.success).toBe(true);
    if (omitted.success) expect(omitted.data).toEqual(payload);

    const nullable = validMatrixAgentPayload();
    nullable.image = null;
    (nullable.fairy as UnknownRecord).customGlbName = null;
    const nullableResult = agentRequestPayloadSchema.safeParse(nullable);
    expect(nullableResult.success).toBe(true);
    if (nullableResult.success) expect(nullableResult.data).toEqual(nullable);
  });

  it('retains the stale active-room contextual fallback', () => {
    const payload = validMatrixAgentPayload();
    payload.activeRoomId = 'deleted-room';
    expect(agentRequestPayloadSchema.safeParse(payload).success).toBe(true);
  });

  it('round-trips representative legacy defaults, no-op updates, receipts, and historical room links', () => {
    const legacy = validState() as unknown as UnknownRecord;
    delete legacy.version;
    delete legacy.revision;
    legacy.themeId = 'legacy-theme-not-registered';
    const rooms = legacy.rooms as UnknownRecord[];
    for (const room of rooms) {
      delete room.isCustom;
      delete room.hidden;
      for (const task of room.tasks as UnknownRecord[]) delete task.dueDate;
    }
    for (const item of legacy.items as UnknownRecord[]) delete item.linkedNoteId;
    const workflow = legacy.workflow as UnknownRecord;
    for (const node of workflow.nodes as UnknownRecord[]) delete node.roomId;
    for (const edge of workflow.edges as UnknownRecord[]) {
      delete edge.label;
      delete edge.isConditional;
    }
    legacy.chatHistory = [{
      id: 'legacy-message',
      role: 'assistant',
      content: 'Legacy receipt fixture',
      timestamp: '2026-01-01T00:00:00.000Z',
      visitedRooms: ['deleted-room'],
      steps: [{
        nodeId: 'old-node', nodeLabel: 'Old node', nodeType: 'subagent',
        roomId: 'deleted-room', summary: 'Historical step', output: 'Historical output',
        durationMs: 0,
        suggestedTasks: [{ title: 'Old task', priority: 'low', roomId: 'deleted-room' }],
      }],
      suggestedTasks: [{ title: 'Old task', priority: 'low', roomId: 'deleted-room', accepted: true }],
      suggestedNote: { title: 'Old note', content: '', roomId: 'deleted-room', accepted: true },
      suggestedTaskUpdates: [{ roomId: 'deleted-room', title: 'Missing task', accepted: true }],
      suggestedNoteUpdates: [{ roomId: 'deleted-room', title: 'Missing note', accepted: false }],
      hitl: {
        id: 'legacy-hitl', title: 'Legacy question', reason: 'Legacy reason',
        requiredInputs: [], options: [{ label: 'OK', value: 'ok' }],
        status: 'pending', targetRoomId: 'deleted-room',
      },
    }];

    const result = manorStatePayloadSchema.safeParse(legacy);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(legacy);
  });

  it('preserves legacy empty route stateFields while retaining the stricter import contract', () => {
    const manor = validMatrixManorPayload();
    (manor.workflow as UnknownRecord).stateFields = [];
    const manorResult = manorStatePayloadSchema.safeParse(manor);
    expect(manorResult.success).toBe(true);
    if (manorResult.success) expect(manorResult.data).toEqual(manor);

    const agent = validMatrixAgentPayload();
    (agent.workflow as UnknownRecord).stateFields = [];
    const agentResult = agentRequestPayloadSchema.safeParse(agent);
    expect(agentResult.success).toBe(true);
    if (agentResult.success) expect(agentResult.data).toEqual(agent);

    expect(parseWorkflowImport(JSON.stringify(agent.workflow)).ok).toBe(false);
  });

  it('keeps import updatedAt optional and documents envelope metadata as non-persisted', () => {
    const workflow = structuredClone(DEFAULT_MANOR_STATE.workflow) as unknown as UnknownRecord;
    delete workflow.updatedAt;
    const bare = parseWorkflowImport(JSON.stringify(workflow));
    expect(bare.ok).toBe(true);
    if (bare.ok) expect(bare.workflow).toEqual(workflow);

    const wrapped = parseWorkflowImport(JSON.stringify({
      schema: 'langgraph.stategraph/v1',
      exportedAt: '2026-12-18T00:00:00.000Z',
      rooms: [{ id: 'metadata-only', futureMetadata: 'not persisted by the existing importer' }],
      workflow,
    }));
    expect(wrapped.ok).toBe(true);
    if (wrapped.ok) {
      expect(wrapped.workflow).toEqual(workflow);
      expect(wrapped.workflow).not.toHaveProperty('schema');
      expect(wrapped.workflow).not.toHaveProperty('rooms');
    }

    expect(parseWorkflowImport(JSON.stringify({
      workflow,
      futureEnvelopeField: 'reject-unknown-envelope-keys',
    })).ok).toBe(false);

    (workflow.nodes as UnknownRecord[])[0].futureField = 'reject-me';
    expect(parseWorkflowImport(JSON.stringify(workflow)).ok).toBe(false);
  });
});

describe('R-01 shared adversarial schema matrix', () => {
  it('accepts both unmodified matrix controls (guards against false-positive rejections)', () => {
    expect(agentRequestPayloadSchema.safeParse(validMatrixAgentPayload()).success).toBe(true);
    expect(manorStatePayloadSchema.safeParse(validMatrixManorPayload()).success).toBe(true);
  });

  it.each([...agentInvalidCases, ...agentDirectOnlyInvalidCases])('agent schema rejects $name', ({ mutate }) => {
    const payload = validMatrixAgentPayload();
    mutate(payload);
    expect(agentRequestPayloadSchema.safeParse(payload).success).toBe(false);
  });

  it.each(manorInvalidCases)('manor schema rejects $name', ({ mutate }) => {
    const payload = validMatrixManorPayload();
    mutate(payload);
    expect(manorStatePayloadSchema.safeParse(payload).success).toBe(false);
  });
});

describe('R-01 manor route matrix and persistence proof', () => {
  it.each(manorInvalidCases)('returns 400 with zero writes and preserves every prior field for $name', async ({ mutate }) => {
    const before = await db.readManorStateFromDb();
    expect(before.revision).toBeGreaterThan(0);
    const payload = validMatrixManorPayload();
    payload.revision = before.revision;
    mutate(payload);

    const response = await manorRoute.PUT(put(payload));
    await expectBounded400(response, 'Invalid manor state payload.');
    expectNoManorWrite();
    const after = await db.readManorStateFromDb();
    expect(after.revision).toBe(before.revision);
    expect(after).toEqual(before);
  });

  it('bounds issue count/path and does not echo raw identifiers or refinement messages', async () => {
    const before = await db.readManorStateFromDb();
    const payload = validMatrixManorPayload();
    payload.revision = before.revision;
    const rooms = payload.rooms as UnknownRecord[];
    for (const room of rooms) {
      room.notes = null;
      room.resources = null;
      room.tasks = null;
      room.bounds = null;
      room.floor = 99;
    }
    rooms[0].id = 'sensitive-raw-identifier';
    rooms[1].id = 'sensitive-raw-identifier';

    const response = await manorRoute.PUT(put(payload));
    const body = await expectBounded400(response, 'Invalid manor state payload.');
    expect(body.issues).toHaveLength(MAX_VALIDATION_ISSUES);
    expect(JSON.stringify(body)).not.toContain('sensitive-raw-identifier');
    expect(JSON.stringify(body)).not.toContain('duplicate room id');
    expectNoManorWrite();
    expect(await db.readManorStateFromDb()).toEqual(before);
  });

  it('accepts exactly 500 chats without truncation and restores the prior fixture afterward', async () => {
    const before = await db.readManorStateFromDb();
    const payload = validState();
    payload.revision = before.revision;
    const template = payload.chatHistory[0];
    payload.chatHistory = Array.from({ length: MAX_CHAT_MESSAGES }, (_, index) => ({
      ...template,
      id: `msg-exact-cap-${index}`,
      content: `message ${index}`,
    }));

    try {
      const response = await manorRoute.PUT(put(payload));
      expect(response.status).toBe(200);
      const saved = await db.readManorStateFromDb();
      expect(saved.chatHistory).toHaveLength(MAX_CHAT_MESSAGES);
      expect(saved.chatHistory[0].id).toBe('msg-exact-cap-0');
      expect(saved.chatHistory[MAX_CHAT_MESSAGES - 1].id).toBe('msg-exact-cap-499');
      expect(saved.chatHistory[MAX_CHAT_MESSAGES - 1].content).toBe('message 499');
    } finally {
      const current = await db.readManorStateFromDb();
      await db.writeManorStateToDb({ ...before, revision: current.revision });
    }
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, type NextResponse } from 'next/server';
import { Command } from '@langchain/langgraph';
import type { WorkflowEvent } from '@/lib/application/workflow/state';
import type { CompileManorWorkflowOptions } from '@/lib/application/workflow/compile';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'child-agent-route-'));
process.env.DATABASE_URL = `file:${path.join(TMP, 'manor.db')}`;
process.env.MANOR_CHECKPOINT_DB = `file:${path.join(TMP, 'langgraph.db')}`;
process.env.MANOR_API_TOKEN = 'test-secret';
process.env.OPENCODE_API_KEY = 'test-key';

const mocks = vi.hoisted(() => ({
  compile: vi.fn(),
  createChatModel: vi.fn(() => ({ scripted: true })),
  deleteThread: vi.fn(),
  options: [] as CompileManorWorkflowOptions[],
  streamInputs: [] as unknown[],
}));

vi.mock('@/lib/application/workflow/compile', () => ({
  compileManorWorkflow: mocks.compile,
}));
vi.mock('@/lib/ai/model', () => ({
  createChatModel: mocks.createChatModel,
}));
vi.mock('@/lib/ai/checkpointer', () => ({
  getManorCheckpointer: () => ({ deleteThread: mocks.deleteThread }),
}));

const agentRoute = await import('@/app/api/child/agent/route');
const childSessionRoute = await import('@/app/api/child/session/route');
const { resetRateLimits } = await import('@/lib/adapters/http-guard');
const {
  issueSession,
  sessionCookieHeader,
  CHILD_SESSION_COOKIE,
} = await import('@/lib/adapters/session-auth');
const { ensureManorDb } = await import('@/lib/db');
const schema = await import('@/lib/db/schema');
const {
  findChildThread,
  insertChildThread,
} = await import('@/lib/db/child-threads');
const {
  cleanupExpiredChildThreads,
} = await import('@/lib/application/child-session-store');
const { createChildScope } = await import('@/lib/application/workflow/child-scope');

interface SseEvent {
  type: string;
  data: Record<string, unknown>;
}

function responseCookies(response: Response) {
  return (response as NextResponse).cookies;
}

function request(
  pathName: string,
  body: unknown,
  cookie?: string,
  method = 'POST',
): NextRequest {
  return new NextRequest(`http://localhost${pathName}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

function childCookie(session = issueSession('child')) {
  return { session, header: sessionCookieHeader('child', session.value) };
}

function parseSse(text: string): SseEvent[] {
  const events: SseEvent[] = [];
  for (const frame of text.split('\n\n')) {
    if (!frame.trim()) continue;
    let type = 'message';
    let data = '';
    for (const line of frame.split('\n')) {
      if (line.startsWith('event: ')) type = line.slice(7).trim();
      else if (line.startsWith('data: ')) data += line.slice(6);
    }
    events.push({ type, data: data ? JSON.parse(data) : {} });
  }
  return events;
}

function scriptGraph(
  events: (options: CompileManorWorkflowOptions) => WorkflowEvent[] = (options) => [
    {
      type: 'node_start',
      nodeId: 'child-room',
      nodeLabel: 'Internal node label',
      nodeType: 'subagent',
      roomId: options.rooms[0].id,
      ts: 123,
      summary: 'internal-node-field',
    } as WorkflowEvent,
    {
      type: 'node_end',
      nodeId: 'child-room',
      nodeLabel: 'Internal node label',
      nodeType: 'subagent',
      roomId: options.rooms[0].id,
      durationMs: 5,
      summary: 'internal-summary-must-not-leak',
      ts: 124,
    },
    { type: 'token', text: 'partial-token-must-not-leak', ts: 125 },
  ],
  chunks: unknown[] = [],
  finalPlan = 'A safe answer.',
  pendingInterrupt: { id: string; value: unknown } | null = null,
) {
  mocks.compile.mockImplementation((options: CompileManorWorkflowOptions) => {
    mocks.options.push(options);
    return {
      stream: async (input: unknown) => {
        mocks.streamInputs.push(input);
        for (const event of events(options)) options.onEvent?.(event);
        return (async function* () {
          for (const chunk of chunks) yield chunk;
        })();
      },
      getState: async () => ({
        values: { finalPlan },
        ...(pendingInterrupt
          ? { tasks: [{ interrupts: [pendingInterrupt] }] }
          : {}),
      }),
    };
  });
}

beforeEach(async () => {
  resetRateLimits();
  mocks.compile.mockReset();
  mocks.createChatModel.mockClear();
  mocks.deleteThread.mockReset();
  mocks.deleteThread.mockResolvedValue(undefined);
  mocks.options.length = 0;
  mocks.streamInputs.length = 0;
  scriptGraph();
  const db = await ensureManorDb();
  await db.delete(schema.childThreads);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
});

describe('child agent HTTP and SSE boundary', () => {
  it('rejects anonymous, adult-only, and client-expanded requests before graph or metadata side effects', async () => {
    const valid = { goal: 'Help me learn', roomId: 'library' };
    const anonymous = await agentRoute.POST(request('/api/child/agent', valid));
    expect(anonymous.status).toBe(401);

    const adult = issueSession('adult');
    const adultOnly = await agentRoute.POST(request(
      '/api/child/agent',
      valid,
      sessionCookieHeader('adult', adult.value),
    ));
    expect(adultOnly.status).toBe(401);

    const child = childCookie();
    const expanded = await agentRoute.POST(request('/api/child/agent', {
      ...valid,
      roomId: 'observatory',
      workflow: { nodes: [] },
      kidMode: false,
      allowConfirmedProfile: true,
      threadId: crypto.randomUUID(),
    }, child.header));
    expect(expanded.status).toBe(400);
    expect(mocks.compile).not.toHaveBeenCalled();
    expect(mocks.createChatModel).not.toHaveBeenCalled();
    const db = await ensureManorDb();
    expect(await db.select().from(schema.childThreads)).toHaveLength(0);
  });

  it('requires a valid adult credential before accepting a picture, even with a child cookie', async () => {
    const child = childCookie();
    const payload = {
      goal: 'Describe this drawing',
      image: { dataUrl: 'data:image/png;base64,aGVsbG8=', name: 'drawing.png' },
    };
    const denied = await agentRoute.POST(request('/api/child/agent', payload, child.header));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({
      error: 'Parent approval is required before sharing a picture.',
    });
    expect(mocks.compile).not.toHaveBeenCalled();
    const db = await ensureManorDb();
    expect(await db.select().from(schema.childThreads)).toHaveLength(0);

    const adult = issueSession('adult');
    const approved = await agentRoute.POST(request(
      '/api/child/agent',
      payload,
      `${child.header}; ${sessionCookieHeader('adult', adult.value)}`,
    ));
    expect(approved.status).toBe(200);
    await approved.text();
    expect(mocks.compile).toHaveBeenCalledTimes(1);
  });

  it('emits only projected progress and a minimal done event, not compiler summaries or tokens', async () => {
    const child = childCookie();
    const response = await agentRoute.POST(request('/api/child/agent', {
      goal: 'Help me learn',
      roomId: 'library',
    }, child.header));
    const raw = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const events = parseSse(raw);
    expect(events.map((event) => event.type)).toEqual(['node_start', 'done']);
    expect(events[0].data).toEqual({ nodeId: 'child-room', roomId: 'library', ts: 123 });
    expect(events[1].data).toMatchObject({
      finalResponse: 'A safe answer.',
      steps: [],
      visitedRooms: ['library'],
      suggestedTasks: [],
    });
    expect(events[1].data.threadId).toEqual(expect.any(String));
    expect(raw).not.toContain('internal-summary-must-not-leak');
    expect(raw).not.toContain('partial-token-must-not-leak');
    expect(raw).not.toContain('internal-node-field');
    expect(raw).not.toContain('Internal node label');

    expect(mocks.options).toHaveLength(1);
    const options = mocks.options[0];
    expect(options.strictToolAllowlist).toBe(true);
    expect(options.suggestionsEnabled).toBe(false);
    expect(options.rooms.map((room) => room.id)).toEqual(['library']);
    expect(options.toolAllowlist).toEqual([
      'route_classifier',
      'search_room_notes',
      'read_resources',
      'list_tasks',
    ]);
    const record = await findChildThread(String(events[1].data.threadId));
    expect(record).toMatchObject({
      sessionId: child.session.claims.sessionId,
      roomId: 'library',
      expiresAt: child.session.claims.expiresAt,
    });
  });

  it('resumes only the same session and never accepts a client-selected fresh thread', async () => {
    const pendingInterrupt = {
      id: 'interrupt-resume',
      value: {
        kind: 'supervisor',
        hitlRequest: {
          title: 'Choose a hint',
          reason: 'Which would you like?',
          requiredInputs: ['Your choice'],
          options: [
            { label: 'One', value: 'one' },
            { label: 'Two', value: 'two' },
          ],
        },
      },
    };
    scriptGraph(() => [], [{ __interrupt__: [pendingInterrupt] }], 'Unused', pendingInterrupt);
    const first = childCookie();
    const initialResponse = await agentRoute.POST(request('/api/child/agent', {
      goal: 'Help me learn',
      roomId: 'parlor',
    }, first.header));
    const initialEvents = parseSse(await initialResponse.text());
    const threadId = String(initialEvents.find((event) => event.type === 'interrupt')?.data.threadId);

    scriptGraph(() => [], [], 'Resumed answer.', pendingInterrupt);
    const resumed = await agentRoute.POST(request('/api/child/agent', {
      threadId,
      resume: { kind: 'supervisor', reply: 'My attempt', selectedOption: 'hint' },
    }, first.header));
    expect(resumed.status).toBe(200);
    const resumedEvents = parseSse(await resumed.text());
    expect(resumedEvents.at(-1)?.data.finalResponse).toBe('Resumed answer.');
    // One compile inspects the checkpoint and one executes the accepted resume.
    expect(mocks.compile).toHaveBeenCalledTimes(3);
    expect(mocks.streamInputs[1]).toBeInstanceOf(Command);
    expect(mocks.options.at(-1)?.rooms.map((room) => room.id)).toEqual(['parlor']);
    expect(mocks.options.at(-1)?.supervisorResumeInterrupt).toEqual(pendingInterrupt.value);

    const other = childCookie();
    const crossSession = await agentRoute.POST(request('/api/child/agent', {
      threadId,
      resume: { kind: 'supervisor', reply: 'Not my thread' },
    }, other.header));
    expect(crossSession.status).toBe(404);
    expect(mocks.compile).toHaveBeenCalledTimes(3);

    const freshClientThread = await agentRoute.POST(request('/api/child/agent', {
      goal: 'Help me learn',
      threadId: crypto.randomUUID(),
    }, other.header));
    expect(freshClientThread.status).toBe(400);
    expect(mocks.compile).toHaveBeenCalledTimes(3);
  });

  it('rejects missing, malformed, and wrong-kind checkpoint state without streaming a resume', async () => {
    const child = childCookie();
    const created = await agentRoute.POST(request('/api/child/agent', {
      goal: 'Help me learn',
      roomId: 'library',
    }, child.header));
    const createdEvents = parseSse(await created.text());
    const threadId = String(createdEvents.find((event) => event.type === 'done')?.data.threadId);
    const resume = { kind: 'supervisor', reply: 'My attempt' } as const;

    const wrongRequestKind = await agentRoute.POST(request('/api/child/agent', {
      threadId,
      resume: { kind: 'review', action: 'approve' },
    }, child.header));
    expect(wrongRequestKind.status).toBe(400);
    expect(mocks.compile).toHaveBeenCalledTimes(1);

    const invalidSnapshots: ({ id: string; value: unknown } | null)[] = [
      null,
      {
        id: 'malformed-supervisor',
        value: { kind: 'supervisor', hitlRequest: { title: 'Incomplete' } },
      },
      {
        id: 'wrong-kind-review',
        value: { kind: 'review', title: 'Adult review', plan: 'Private' },
      },
    ];
    for (const pendingInterrupt of invalidSnapshots) {
      mocks.compile.mockClear();
      mocks.options.length = 0;
      mocks.streamInputs.length = 0;
      scriptGraph(() => [], [], 'Must not complete', pendingInterrupt);

      const resumed = await agentRoute.POST(request('/api/child/agent', {
        threadId,
        resume,
      }, child.header));
      expect(resumed.status).toBe(200);
      expect(parseSse(await resumed.text())).toEqual([{
        type: 'error',
        data: { error: 'Agent workflow execution failed.' },
      }]);
      // The only compile is the checkpoint inspection; no resumed graph stream
      // or second compile with client/supplied interrupt data is permitted.
      expect(mocks.compile).toHaveBeenCalledTimes(1);
      expect(mocks.streamInputs).toHaveLength(0);
      expect(mocks.options[0].supervisorResumeInterrupt).toBeUndefined();
    }
  });

  it('whitelists supervisor interrupt fields and fails closed on review or malformed interrupts', async () => {
    const child = childCookie();
    scriptGraph(() => [], [{
      __interrupt__: [{
        id: 'interrupt-1',
        value: {
          kind: 'supervisor',
          internal: 'must-not-leak',
          hitlRequest: {
            title: 'Choose a hint',
            reason: 'Which would you like?',
            requiredInputs: ['Your choice'],
            options: [
              { label: 'One', value: 'one', internal: 'must-not-leak' },
              { label: 'Two', value: 'two', description: 'A second hint' },
            ],
            approvalLabel: 'Continue',
            targetRoomId: 'observatory',
          },
        },
      }],
    }]);
    const response = await agentRoute.POST(request('/api/child/agent', {
      goal: 'Help me learn',
    }, child.header));
    const raw = await response.text();
    const events = parseSse(raw);
    expect(events.map((event) => event.type)).toEqual(['interrupt']);
    expect(events[0].data.payload).toEqual({
      kind: 'supervisor',
      hitlRequest: {
        title: 'Choose a hint',
        reason: 'Which would you like?',
        requiredInputs: ['Your choice'],
        options: [
          { label: 'One', value: 'one' },
          { label: 'Two', value: 'two', description: 'A second hint' },
        ],
        approvalLabel: 'Continue',
      },
    });
    expect(raw).not.toContain('must-not-leak');
    expect(raw).not.toContain('observatory');

    scriptGraph(() => [], [{
      __interrupt__: [{
        id: 'interrupt-2',
        value: { kind: 'review', title: 'Internal review', plan: 'must-not-leak' },
      }],
    }]);
    const review = await agentRoute.POST(request('/api/child/agent', {
      goal: 'Help me learn',
    }, child.header));
    const reviewRaw = await review.text();
    expect(parseSse(reviewRaw).map((event) => event.type)).toEqual(['done']);
    expect(reviewRaw).not.toContain('must-not-leak');
    expect(reviewRaw).not.toContain('Internal review');
  });

  it('keeps metadata and the cookie after failed deletion, then retries checkpoint and row deletion', async () => {
    const child = childCookie();
    const created = await agentRoute.POST(request('/api/child/agent', {
      goal: 'Help me learn',
    }, child.header));
    const events = parseSse(await created.text());
    const threadId = String(events.find((event) => event.type === 'done')?.data.threadId);

    mocks.deleteThread.mockRejectedValueOnce(new Error('checkpoint store unavailable'));
    const failed = await childSessionRoute.DELETE(request(
      '/api/child/session',
      {},
      child.header,
      'DELETE',
    ));
    expect(failed.status).toBe(500);
    expect(await failed.json()).toMatchObject({ ok: false, failedCount: 1 });
    expect(responseCookies(failed).get(CHILD_SESSION_COOKIE)).toBeUndefined();
    expect(await findChildThread(threadId)).not.toBeNull();

    const retried = await childSessionRoute.DELETE(request(
      '/api/child/session',
      {},
      child.header,
      'DELETE',
    ));
    expect(retried.status).toBe(200);
    expect(await retried.json()).toMatchObject({ ok: true, deletedCount: 1, failedCount: 0 });
    expect(responseCookies(retried).get(CHILD_SESSION_COOKIE)?.value).toBe('');
    expect(await findChildThread(threadId)).toBeNull();
    expect(mocks.deleteThread).toHaveBeenCalledWith(threadId);
  });
});

describe('child thread retention', () => {
  it('deletes only expired rows and retains metadata when checkpoint deletion fails', async () => {
    const now = 1_800_000_000_000;
    const scope = createChildScope('atelier');
    const base = {
      roomId: scope.roomId,
      scopeVersion: scope.scopeVersion,
      scopeFingerprint: scope.fingerprint,
      createdAt: now - 10_000,
    };
    await insertChildThread({
      ...base,
      threadId: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      expiresAt: now - 1,
    });
    const liveId = crypto.randomUUID();
    await insertChildThread({
      ...base,
      threadId: liveId,
      sessionId: crypto.randomUUID(),
      expiresAt: now + 10_000,
    });
    const expired = (await ensureManorDb()).select().from(schema.childThreads);
    const expiredRows = await expired;
    const expiredId = expiredRows.find((row) => row.threadId !== liveId)!.threadId;

    mocks.deleteThread.mockRejectedValueOnce(new Error('unavailable'));
    const failed = await cleanupExpiredChildThreads(now);
    expect(failed.failedThreadIds).toEqual([expiredId]);
    expect(await findChildThread(expiredId)).not.toBeNull();
    expect(await findChildThread(liveId)).not.toBeNull();

    const retried = await cleanupExpiredChildThreads(now);
    expect(retried).toEqual({ deletedThreadIds: [expiredId], failedThreadIds: [] });
    expect(await findChildThread(expiredId)).toBeNull();
    expect(await findChildThread(liveId)).not.toBeNull();
  });
});

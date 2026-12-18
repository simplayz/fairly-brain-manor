import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { NextRequest } from 'next/server';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'child-graph-integration-'));
process.env.DATABASE_URL = `file:${path.join(TMP, 'manor.db')}`;
process.env.MANOR_CHECKPOINT_DB = `file:${path.join(TMP, 'langgraph.db')}`;
process.env.MANOR_API_TOKEN = 'test-secret';
process.env.OPENCODE_API_KEY = 'test-key';
delete process.env.MULTIMODAL_MODEL;

const SENTINEL = 'PRIVATE-SAVED-MANOR-SENTINEL-7f3a';
const ANSWER = 'Try one small step: read a shipped library note.';
const mocks = vi.hoisted(() => ({
  routerDecisions: [] as Record<string, unknown>[],
  routerInputs: [] as unknown[],
  subagentInputs: [] as unknown[],
  synthesizerInputs: [] as BaseMessage[][],
  boundTools: [] as string[][],
}));

vi.mock('@/lib/ai/model', async () => {
  const { AIMessage } = await import('@langchain/core/messages');
  return {
    createChatModel: () => {
      const invokeSubagent = async (input: unknown) => {
        mocks.subagentInputs.push(input);
        return new AIMessage({ content: '- Default library finding only.' });
      };
      const model = {
        getName: () => 'ChatOpenAI',
        _streamResponseChunks: async function* () {},
        withStructuredOutput: (_schema: unknown, options?: { name?: string }) => ({
          invoke: async (input: unknown) => {
            if (options?.name !== 'router_decision') {
              throw new Error(`Unexpected structured call: ${String(options?.name)}`);
            }
            mocks.routerInputs.push(input);
            const decision = mocks.routerDecisions.shift();
            if (!decision) throw new Error('Scripted router decision queue exhausted.');
            return decision;
          },
        }),
        bindTools: (tools: { name?: string }[]) => {
          mocks.boundTools.push(tools.map((tool) => tool.name ?? ''));
          return { invoke: invokeSubagent };
        },
        invoke: invokeSubagent,
        stream: async (messages: BaseMessage[]) => {
          mocks.synthesizerInputs.push(messages);
          return (async function* () {
            yield { content: 'Try one small step:' };
            yield { content: ' read a shipped library note.' };
          })();
        },
      } as unknown as BaseChatModel;
      return model;
    },
  };
});

const agentRoute = await import('@/app/api/child/agent/route');
const {
  issueSession,
  sessionCookieHeader,
} = await import('@/lib/adapters/session-auth');
const {
  ensureManorDb,
  readManorStateFromDb,
  writeManorStateToDb,
  getLibsqlClient,
} = await import('@/lib/db');
const schema = await import('@/lib/db/schema');
const { findChildThread } = await import('@/lib/db/child-threads');
const {
  getCheckpointClient,
  getManorCheckpointer,
} = await import('@/lib/ai/checkpointer');
const { resetRateLimits } = await import('@/lib/adapters/http-guard');

function request(body: unknown, cookie: string): NextRequest {
  return new NextRequest('http://localhost/api/child/agent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
}

function parseSse(text: string) {
  return text.split('\n\n').filter((frame) => frame.trim()).map((frame) => {
    let type = 'message';
    let data = '';
    for (const line of frame.split('\n')) {
      if (line.startsWith('event: ')) type = line.slice(7).trim();
      else if (line.startsWith('data: ')) data += line.slice(6);
    }
    return { type, data: data ? JSON.parse(data) as Record<string, unknown> : {} };
  });
}

function childRequest(body: unknown) {
  const session = issueSession('child');
  return {
    session,
    call: () => agentRoute.POST(request(body, sessionCookieHeader('child', session.value))),
  };
}

beforeEach(async () => {
  resetRateLimits();
  mocks.routerDecisions.length = 0;
  mocks.routerInputs.length = 0;
  mocks.subagentInputs.length = 0;
  mocks.synthesizerInputs.length = 0;
  mocks.boundTools.length = 0;
  const db = await ensureManorDb();
  await db.delete(schema.childThreads);
});

afterAll(async () => {
  await getLibsqlClient().close();
  await getCheckpointClient().close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

// Seed once after the temporary schema exists. Every test proves this saved
// value is still present in the adult store but absent from the child boundary.
{
  const db = await ensureManorDb();
  const saved = await readManorStateFromDb();
  const privateState = structuredClone(saved);
  privateState.chatHistory = [{
    id: 'private-chat-sentinel',
    role: 'user',
    content: SENTINEL,
    timestamp: new Date().toISOString(),
  }];
  privateState.rooms[0].notes.push({
    id: 'private-note-sentinel',
    title: SENTINEL,
    content: SENTINEL,
    tags: ['private'],
    pinned: false,
    updatedAt: new Date().toISOString(),
  });
  await writeManorStateToDb(privateState);
  expect(JSON.stringify(await readManorStateFromDb())).toContain(SENTINEL);
  await db.delete(schema.childThreads);
}

describe('real compiled child graph and SSE integration', () => {
  it('executes the fixed graph without saved-manor data in model calls, SSE, or checkpoints', async () => {
    mocks.routerDecisions.push({ needsHumanInput: false, route: 'chat' });
    const child = childRequest({ goal: 'Help me learn', roomId: 'library' });
    const response = await child.call();
    const raw = await response.text();
    expect(response.status).toBe(200);
    const events = parseSse(raw);
    expect(events.map((event) => event.type)).toEqual([
      'node_start', 'node_start', 'node_start', 'node_start', 'done',
    ]);
    expect(events.slice(0, -1).map((event) => event.data.nodeId)).toEqual([
      'start', 'router', 'child-room', 'synthesizer',
    ]);
    const done = events.at(-1)?.data;
    expect(done).toMatchObject({
      finalResponse: ANSWER,
      steps: [],
      visitedRooms: ['library'],
      suggestedTasks: [],
    });
    const threadId = String(done?.threadId);
    expect(threadId).toMatch(/^[0-9a-f-]{36}$/);
    expect(raw).not.toContain(SENTINEL);
    expect(raw).not.toContain('node_end');
    expect(raw).not.toContain('event: token');
    expect(raw).not.toContain('nodeLabel');
    expect(raw).not.toContain('durationMs');
    expect(raw).not.toContain('toolCalls');

    const modelInput = JSON.stringify({
      router: mocks.routerInputs,
      subagent: mocks.subagentInputs,
      synthesizer: mocks.synthesizerInputs,
    });
    expect(modelInput).not.toContain(SENTINEL);
    expect(modelInput).toContain('Second Brain Architecture');
    const parlorNote = DEFAULT_MANOR_STATE.rooms.find((room) => room.id === 'parlor')?.notes[0]?.title;
    if (parlorNote) expect(modelInput).not.toContain(parlorNote);
    expect(mocks.routerInputs).toHaveLength(1);
    expect(mocks.subagentInputs).toHaveLength(1);
    expect(mocks.synthesizerInputs).toHaveLength(1);
    expect(mocks.boundTools.length).toBeGreaterThan(0);
    for (const tools of mocks.boundTools) {
      expect([...tools].sort()).toEqual(['list_tasks', 'read_resources', 'search_room_notes']);
    }

    const record = await findChildThread(threadId);
    expect(record).toMatchObject({
      threadId,
      sessionId: child.session.claims.sessionId,
      roomId: 'library',
      expiresAt: child.session.claims.expiresAt,
    });
    const checkpointer = getManorCheckpointer();
    let checkpointCount = 0;
    const checkpointText: string[] = [];
    for await (const tuple of checkpointer.list(
      { configurable: { thread_id: threadId } },
      { limit: 100 },
    )) {
      checkpointCount += 1;
      checkpointText.push(JSON.stringify(tuple));
    }
    expect(checkpointCount).toBeGreaterThan(0);
    expect(checkpointText.join('\n')).not.toContain(SENTINEL);
    expect(JSON.stringify(await readManorStateFromDb())).toContain(SENTINEL);
  });

  it('rejects a completed thread resume before any additional model invocation', async () => {
    mocks.routerDecisions.push({ needsHumanInput: false, route: 'chat' });
    const session = issueSession('child');
    const cookie = sessionCookieHeader('child', session.value);
    const first = await agentRoute.POST(request({ goal: 'Help me learn', roomId: 'library' }, cookie));
    const firstEvents = parseSse(await first.text());
    const threadId = String(firstEvents.at(-1)?.data.threadId);
    expect(firstEvents.at(-1)?.type).toBe('done');
    expect(mocks.routerInputs).toHaveLength(1);
    expect(mocks.subagentInputs).toHaveLength(1);
    expect(mocks.synthesizerInputs).toHaveLength(1);

    const resumed = await agentRoute.POST(request({
      threadId,
      resume: { kind: 'supervisor', reply: 'Too late' },
    }, cookie));
    const events = parseSse(await resumed.text());
    expect(events).toEqual([{
      type: 'error',
      data: { error: 'Agent workflow execution failed.' },
    }]);
    expect(mocks.routerInputs).toHaveLength(1);
    expect(mocks.subagentInputs).toHaveLength(1);
    expect(mocks.synthesizerInputs).toHaveLength(1);
  });

  it('persists a sanitized supervisor interrupt and resumes the real graph in the same scope', async () => {
    mocks.routerDecisions.push({
      needsHumanInput: true,
      route: 'chat',
      hitlRequest: {
        title: 'Choose an activity',
        reason: 'Pick one small next step.',
        requiredInputs: ['choice'],
        options: [
          { label: 'Reading', value: 'reading' },
          { label: 'Riddle', value: 'riddle' },
        ],
        approvalLabel: 'Continue',
        targetRoomId: 'observatory',
      },
    });
    const session = issueSession('child');
    const cookie = sessionCookieHeader('child', session.value);
    const first = await agentRoute.POST(request({ goal: 'Help me choose', roomId: 'library' }, cookie));
    const firstRaw = await first.text();
    const firstEvents = parseSse(firstRaw);
    expect(firstEvents.map((event) => event.type)).toEqual([
      'node_start', 'node_start', 'interrupt',
    ]);
    const interrupt = firstEvents.at(-1)?.data;
    expect(interrupt?.payload).toEqual({
      kind: 'supervisor',
      hitlRequest: {
        title: 'Choose an activity',
        reason: 'Pick one small next step.',
        requiredInputs: ['choice'],
        options: [
          { label: 'Reading', value: 'reading' },
          { label: 'Riddle', value: 'riddle' },
        ],
        approvalLabel: 'Continue',
      },
    });
    expect(firstRaw).not.toContain('observatory');
    expect(firstRaw).not.toContain('targetRoomId');
    const threadId = String(interrupt?.threadId);
    expect(mocks.subagentInputs).toHaveLength(0);

    mocks.routerDecisions.push({ needsHumanInput: false, route: 'chat' });
    const resumed = await agentRoute.POST(request({
      threadId,
      resume: {
        kind: 'supervisor',
        reply: 'Proceed with: Reading',
        selectedOption: 'Reading',
      },
    }, cookie));
    const resumedRaw = await resumed.text();
    const resumedEvents = parseSse(resumedRaw);
    expect(resumedEvents.at(-1)?.type).toBe('done');
    expect(resumedEvents.at(-1)?.data).toMatchObject({
      finalResponse: ANSWER,
      threadId,
      visitedRooms: ['library'],
    });
    expect(resumedEvents.some((event) => event.type === 'interrupt' || event.type === 'error')).toBe(false);
    expect(mocks.routerInputs).toHaveLength(2);
    expect(JSON.stringify(mocks.routerInputs[1])).toContain('Proceed with: Reading');
    expect(mocks.subagentInputs).toHaveLength(1);
    expect(mocks.synthesizerInputs).toHaveLength(1);
    expect(await findChildThread(threadId)).toMatchObject({
      sessionId: session.claims.sessionId,
      roomId: 'library',
    });
    expect(resumedRaw).not.toContain(SENTINEL);
  });
});

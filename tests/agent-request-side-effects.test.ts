import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import { MAX_AGENT_POST_BYTES } from '@/lib/application/dto/schemas';
import {
  MAX_VALIDATION_ISSUES,
  MAX_VALIDATION_PATH_CHARS,
} from '@/lib/application/dto/validation-issues';
import {
  agentInvalidCases,
  validAgentPayload as validMatrixAgentPayload,
} from './deep-request-cases';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-deep-validation-'));
process.env.DATABASE_URL = `file:${path.join(TMP_DIR, 'manor.db')}`;
process.env.MANOR_CHECKPOINT_DB = `file:${path.join(TMP_DIR, 'checkpoints.db')}`;
process.env.ALLOW_LOCAL_NO_AUTH = 'true';
process.env.MANOR_API_TOKEN = 'test-secret';
delete process.env.MULTIMODAL_MODEL;

const mocks = vi.hoisted(() => ({
  createChatModel: vi.fn(),
  compile: vi.fn(),
  createReader: vi.fn(),
  getCheckpointer: vi.fn(),
  createRoomTools: vi.fn(),
  createProfileTool: vi.fn(),
  createProposalTool: vi.fn(),
  modelStream: vi.fn(),
  modelInvoke: vi.fn(),
  structuredInvoke: vi.fn(),
  readerListNotes: vi.fn(),
  readerListResources: vi.fn(),
  readerListTasks: vi.fn(),
  readerSearch: vi.fn(),
  toolInvoke: vi.fn(),
  createEventStream: vi.fn(),
  graphStream: vi.fn(),
  nodeStart: vi.fn(),
  withStructuredOutput: vi.fn(),
}));

vi.mock('@/lib/adapters/agent-event-stream', () => ({
  createAgentEventStream: mocks.createEventStream,
}));
vi.mock('@/lib/ai/model', () => ({ createChatModel: mocks.createChatModel }));
vi.mock('@/lib/application/workflow/compile', () => ({
  compileManorWorkflow: mocks.compile,
}));
vi.mock('@/lib/adapters/knowledge-reader', () => ({
  createKnowledgeReader: mocks.createReader,
}));
vi.mock('@/lib/ai/checkpointer', () => ({
  getManorCheckpointer: mocks.getCheckpointer,
}));
vi.mock('@/lib/adapters/vfs/workflow-tools', () => ({
  createRoomVfsTools: mocks.createRoomTools,
}));
vi.mock('@/lib/adapters/vfs/profile-tool', () => ({
  createConfirmedProfileTool: mocks.createProfileTool,
}));
vi.mock('@/lib/adapters/vfs/profile-proposal-tool', () => ({
  createProfileProposalTool: mocks.createProposalTool,
}));

const agentRoute = await import('@/app/api/agent/route');
const { resetRateLimits } = await import('@/lib/adapters/http-guard');
const db = await import('@/lib/db');
const dbClient = db.getLibsqlClient();
const dbExecuteSpy = vi.spyOn(dbClient, 'execute');
const dbWriteSpy = vi.spyOn(db, 'writeManorStateToDb');
const OriginalReadableStream = globalThis.ReadableStream;

function validPayload() {
  const state = structuredClone(DEFAULT_MANOR_STATE);
  return {
    goal: 'Help me choose one next step',
    fairy: state.fairy,
    rooms: state.rooms,
    workflow: state.workflow,
    mode: 'workflow' as const,
  };
}

function post(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/agent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer test-secret' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

beforeEach(() => {
  resetRateLimits();
  process.env.OPENCODE_API_KEY = 'dummy-test-key';
  for (const spy of Object.values(mocks)) spy.mockReset();
  dbExecuteSpy.mockClear();
  dbWriteSpy.mockClear();

  mocks.createEventStream.mockImplementation(
    (source: UnderlyingSource<Uint8Array>) => new OriginalReadableStream(source),
  );
  mocks.withStructuredOutput.mockReturnValue({ invoke: mocks.structuredInvoke });
  mocks.createChatModel.mockReturnValue({
    stream: mocks.modelStream,
    invoke: mocks.modelInvoke,
    withStructuredOutput: mocks.withStructuredOutput,
  });
  mocks.createReader.mockReturnValue({
    listNotes: mocks.readerListNotes,
    listResources: mocks.readerListResources,
    listTasks: mocks.readerListTasks,
    searchKnowledge: mocks.readerSearch,
  });
  mocks.getCheckpointer.mockReturnValue({});
  mocks.createRoomTools.mockReturnValue({ selected_tool: { invoke: mocks.toolInvoke } });
  mocks.createProfileTool.mockReturnValue({ invoke: mocks.toolInvoke });
  mocks.createProposalTool.mockReturnValue({ invoke: mocks.toolInvoke });
  mocks.modelStream.mockImplementation(async () => (async function* () {})());
  mocks.modelInvoke.mockResolvedValue({ content: 'model' });
  mocks.structuredInvoke.mockResolvedValue({ suggestedTasks: [] });
  mocks.toolInvoke.mockResolvedValue('tool result');

  // If the old boundary is broken, this fake graph makes every prohibited
  // downstream seam observable while still allowing the response to drain.
  mocks.compile.mockImplementation((options: Record<string, unknown>) => {
    mocks.graphStream.mockImplementation(async () => {
      const onEvent = options.onEvent as ((event: unknown) => void) | undefined;
      const event = {
        type: 'node_start',
        nodeId: 'start',
        nodeLabel: 'START',
        nodeType: 'start',
        ts: Date.now(),
      };
      mocks.nodeStart(event);
      onEvent?.(event);
      const roomTools = options.roomTools as ((roomId: string) => unknown) | undefined;
      roomTools?.('library');
      await mocks.toolInvoke();
      await mocks.modelInvoke();
      await mocks.modelStream();
      return (async function* () {})();
    });
    return {
      stream: mocks.graphStream,
      getState: async () => ({ values: { finalPlan: 'ok', runLog: [] } }),
    };
  });
});

afterEach(() => {
  resetRateLimits();
});

afterAll(() => {
  dbExecuteSpy.mockRestore();
  dbWriteSpy.mockRestore();
  dbClient.close();
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

function expectNoSideEffects() {
  expect(dbExecuteSpy).not.toHaveBeenCalled();
  expect(dbWriteSpy).not.toHaveBeenCalled();
  expect(mocks.createChatModel).not.toHaveBeenCalled();
  expect(mocks.createReader).not.toHaveBeenCalled();
  expect(mocks.getCheckpointer).not.toHaveBeenCalled();
  expect(mocks.compile).not.toHaveBeenCalled();
  expect(mocks.graphStream).not.toHaveBeenCalled();
  expect(mocks.nodeStart).not.toHaveBeenCalled();
  expect(mocks.createRoomTools).not.toHaveBeenCalled();
  expect(mocks.createProfileTool).not.toHaveBeenCalled();
  expect(mocks.createProposalTool).not.toHaveBeenCalled();
  expect(mocks.modelStream).not.toHaveBeenCalled();
  expect(mocks.modelInvoke).not.toHaveBeenCalled();
  expect(mocks.structuredInvoke).not.toHaveBeenCalled();
  expect(mocks.withStructuredOutput).not.toHaveBeenCalled();
  expect(mocks.readerListNotes).not.toHaveBeenCalled();
  expect(mocks.readerListResources).not.toHaveBeenCalled();
  expect(mocks.readerListTasks).not.toHaveBeenCalled();
  expect(mocks.readerSearch).not.toHaveBeenCalled();
  expect(mocks.toolInvoke).not.toHaveBeenCalled();
  expect(mocks.createEventStream).not.toHaveBeenCalled();
}

async function expectBoundedAgent400(response: Response) {
  expect(response.status).toBe(400);
  expect(response.headers.get('content-type')).toContain('application/json');
  const body = await response.json() as {
    error?: string;
    issues?: { path?: string; message?: string }[];
  };
  expect(body.error).toBe('Invalid agent request payload.');
  expect(Array.isArray(body.issues)).toBe(true);
  expect(body.issues!.length).toBeGreaterThan(0);
  expect(body.issues!.length).toBeLessThanOrEqual(MAX_VALIDATION_ISSUES);
  for (const issue of body.issues!) {
    expect(issue.path!.length).toBeLessThanOrEqual(MAX_VALIDATION_PATH_CHARS);
    expect(typeof issue.message).toBe('string');
  }
  expect(JSON.stringify(body)).not.toContain('unknown-sentinel');
  expect(JSON.stringify(body)).not.toContain('stack');
}

describe('R-01 agent fail-closed route boundary', () => {
  it.each(agentInvalidCases)('returns bounded 400 JSON with zero side effects for $name', async ({ mutate }) => {
    const payload = validMatrixAgentPayload();
    mutate(payload);
    const response = await agentRoute.POST(post(payload));
    await expectBoundedAgent400(response);
    expectNoSideEffects();
  });

  it('returns 400 for malformed nested input even without a provider key', async () => {
    delete process.env.OPENCODE_API_KEY;
    const payload = asRecord(validPayload());
    asRecord(payload.workflow).nodes = [null];
    const response = await agentRoute.POST(post(payload));
    await expectBoundedAgent400(response);
    expectNoSideEffects();
  });

  it('retains 413 for a declared byte-cap violation before reading or constructing downstream work', async () => {
    const request = new NextRequest('http://localhost/api/agent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer test-secret',
        'content-length': String(MAX_AGENT_POST_BYTES + 1),
      },
      body: JSON.stringify(validPayload()),
    });
    const response = await agentRoute.POST(request);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: 'Payload too large.' });
    expectNoSideEffects();
  });

  it('retains 413 for a streamed byte-cap violation with zero model/stream construction', async () => {
    const payload = { ...validPayload(), padding: 'x'.repeat(2_000_000) };
    const response = await agentRoute.POST(post(payload));
    const text = await response.text();
    expect(response.status).toBe(413);
    expect(JSON.parse(text)).toEqual({ error: 'Payload too large.' });
    expectNoSideEffects();
  });
});

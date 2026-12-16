import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { generateContentMock } = vi.hoisted(() => ({
  generateContentMock: vi.fn(),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = {
      generateContent: (...args: unknown[]) => generateContentMock(...args),
    };
  },
  Type: {
    OBJECT: 'OBJECT',
    STRING: 'STRING',
    BOOLEAN: 'BOOLEAN',
    ARRAY: 'ARRAY',
  },
}));

process.env.GEMINI_API_KEY = 'test-key';
process.env.GEMINI_MODEL = 'test-model-2026';
delete process.env.MANOR_API_TOKEN;
process.env.ALLOW_LOCAL_NO_AUTH = 'true';

const agentRoute = await import('@/app/api/agent/route');
const { resetRateLimits } = await import('@/lib/adapters/http-guard');

const basePayload = {
  goal: 'Plan my week, ask me first',
  fairy: { name: 'Pip', persona: 'archivist' },
  rooms: [
    {
      id: 'library',
      name: 'Library Hall',
      floor: 1,
      notes: [],
      resources: [],
      tasks: [],
      subAgentName: 'Librarian',
      subAgentRole: 'research',
      systemPrompt: 'be exact',
    },
  ],
  workflow: {
    id: 'wf',
    name: 'wf',
    nodes: [
      { id: 'start', type: 'start' },
      { id: 'router', type: 'router' },
      { id: 'librarian', type: 'subagent' },
      { id: 'end', type: 'end' },
    ],
    edges: [],
  },
  mode: 'intake',
};

function post(payload: unknown): NextRequest {
  return new NextRequest('http://localhost/api/agent', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

function mockModelJson(obj: unknown) {
  generateContentMock.mockResolvedValue({
    text: JSON.stringify(obj),
  });
}

beforeEach(() => {
  generateContentMock.mockReset();
  resetRateLimits();
});

describe('POST /api/agent F-06 contract (mocked model)', () => {
  it('enforces HITL gating: paused runs carry zero suggestions', async () => {
    mockModelJson({
      needsHumanInput: true,
      hitlRequest: {
        title: 'Confirm your weekly focus',
        reason: 'Goal is broad.',
        requiredInputs: ['Priority?'],
        options: [
          { label: 'Deep work', value: 'deep' },
          { label: 'Admin', value: 'admin' },
        ],
      },
      finalResponse: 'Which first?',
      steps: [{ nodeId: 'router', nodeLabel: 'Triage Router', summary: 's', output: 'o' }],
      // Model misbehaves and returns suggestions during a pause:
      suggestedTasks: [{ title: 'Sneaky task', priority: 'high', roomId: 'library' }],
      suggestedNote: { title: 'Sneaky note', content: 'c', roomId: 'library' },
    });

    const res = await agentRoute.POST(post(basePayload));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.needsHumanInput).toBe(true);
    expect(body.suggestedTasks).toEqual([]);
    expect(body.suggestedNote).toBeUndefined();
    expect(body.hitlRequest.options.length).toBeGreaterThanOrEqual(2);
  });

  it('preserves suggestions on a completed run', async () => {
    mockModelJson({
      needsHumanInput: false,
      finalResponse: '## Plan\n- go',
      steps: [
        { nodeId: 'router', nodeLabel: 'Router', summary: 'r', output: 'o' },
        {
          nodeId: 'librarian',
          nodeLabel: 'Librarian',
          roomId: 'library',
          summary: 'l',
          output: 'o',
        },
      ],
      suggestedTasks: [
        { title: 'Read more', priority: 'low', roomId: 'library' },
      ],
    });

    const res = await agentRoute.POST(post(basePayload));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.needsHumanInput).toBe(false);
    expect(body.suggestedTasks).toHaveLength(1);
    expect(body.steps).toHaveLength(2);
    expect(body.steps[0].nodeType).toBe('router');
    expect(body.steps[1].roomId).toBe('library');
  });

  it('drops steps referencing unknown nodeIds', async () => {
    mockModelJson({
      needsHumanInput: false,
      finalResponse: 'ok',
      steps: [
        { nodeId: 'router', nodeLabel: 'Router', summary: 'r', output: 'o' },
        { nodeId: 'ghost-node', nodeLabel: 'Ghost', summary: 'g', output: 'o' },
      ],
    });

    const res = await agentRoute.POST(post(basePayload));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.steps).toHaveLength(1);
    expect(body.steps[0].nodeId).toBe('router');
  });

  it('calls the model with GEMINI_MODEL, temperature, token cap, and timeout signal', async () => {
    mockModelJson({
      needsHumanInput: false,
      finalResponse: 'ok',
      steps: [],
    });

    await agentRoute.POST(post(basePayload));
    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const call = generateContentMock.mock.calls[0][0] as {
      model: string;
      config: {
        temperature: number;
        maxOutputTokens: number;
        abortSignal: AbortSignal;
      };
    };
    expect(call.model).toBe('test-model-2026');
    expect(call.config.temperature).toBeCloseTo(0.2);
    expect(call.config.maxOutputTokens).toBe(1600);
    expect(call.config.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it('returns a sanitized 500 for non-JSON model output', async () => {
    generateContentMock.mockResolvedValue({ text: 'sorry, I got truncated...' });
    const res = await agentRoute.POST(post(basePayload));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe('Agent workflow execution failed.');
    expect(JSON.stringify(body)).not.toContain('truncated');
    expect(JSON.stringify(body)).not.toContain('at Object');
  });

  it('returns a sanitized 500 when output fails zod validation', async () => {
    mockModelJson({
      needsHumanInput: false,
      finalResponse: 'ok',
      steps: [],
      suggestedTasks: [{ title: 'bad', priority: 'urgent', roomId: 'library' }],
    });
    const res = await agentRoute.POST(post(basePayload));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe('Agent workflow execution failed.');
  });

  it('delimits room data as untrusted in the outgoing prompt', async () => {
    mockModelJson({ needsHumanInput: false, finalResponse: 'ok', steps: [] });
    await agentRoute.POST(post(basePayload));
    const call = generateContentMock.mock.calls[0][0] as {
      contents: string;
      config: { systemInstruction: string };
    };
    expect(call.contents).toContain('<untrusted_room_data room_id="library">');
    expect(call.contents).toContain('USER GOAL / MESSAGE');
    expect(call.config.systemInstruction).toContain(
      '<untrusted_user_data field="persona">',
    );
  });
});

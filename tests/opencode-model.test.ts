import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createChatModel, DEFAULT_OPENCODE_BASE_URL, DEFAULT_OPENCODE_MODEL } from '@/lib/ai/model';

const originalKey = process.env.OPENCODE_API_KEY;
const originalModel = process.env.OPENCODE_MODEL;
const originalBase = process.env.OPENCODE_BASE_URL;
afterEach(() => {
  for (const [key, value] of Object.entries({ OPENCODE_API_KEY: originalKey, OPENCODE_MODEL: originalModel, OPENCODE_BASE_URL: originalBase })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('OpenCode Go model', () => {
  it('uses a bounded, streaming default and configurable endpoint', () => {
    process.env.OPENCODE_API_KEY = 'test-only';
    delete process.env.OPENCODE_MODEL;
    delete process.env.OPENCODE_BASE_URL;
    const model = createChatModel();
    expect(model.model).toBe(DEFAULT_OPENCODE_MODEL);
    expect(model.streaming).toBe(true);
    expect(model.timeout).toBe(30_000);
    expect((model.caller as unknown as { maxRetries: number }).maxRetries).toBe(0);
    expect(model.clientConfig.baseURL).toBe(DEFAULT_OPENCODE_BASE_URL);
    expect((model.clientConfig.defaultHeaders as Record<string, string>)['x-opencode-session']).toBeTruthy();
    process.env.OPENCODE_MODEL = 'example-model';
    process.env.OPENCODE_BASE_URL = 'https://example.test/v1';
    const configured = createChatModel();
    expect(configured.model).toBe('example-model');
    expect(configured.clientConfig.baseURL).toBe('https://example.test/v1');
    expect((configured.clientConfig.defaultHeaders as Record<string, string>)['x-opencode-session']).not.toBe((model.clientConfig.defaultHeaders as Record<string, string>)['x-opencode-session']);
  });

  it('sends structured output as a named function call and parses the result', async () => {
    let requestBody: Record<string, unknown> | undefined;
    const fetchMock: typeof fetch = async (_input, init) => {
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        id: 'test', object: 'chat.completion', created: 1, model: DEFAULT_OPENCODE_MODEL,
        choices: [{ index: 0, message: { role: 'assistant', content: null, tool_calls: [{
          id: 'call-1', type: 'function', function: { name: 'test_result', arguments: '{"answer":"ok"}' },
        }] }, finish_reason: 'tool_calls' }],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const model = createChatModel({
      apiKey: 'test-only', streaming: false,
      configuration: { baseURL: 'https://example.test/v1', fetch: fetchMock },
    });
    const result = await model.withStructuredOutput(z.object({ answer: z.string() }), {
      name: 'test_result', method: 'functionCalling',
    }).invoke('Respond via the tool');
    expect(result).toEqual({ answer: 'ok' });
    expect(requestBody?.tool_choice).toEqual({ type: 'function', function: { name: 'test_result' } });
  });
});

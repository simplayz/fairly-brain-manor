import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { invoke, createModel } = vi.hoisted(() => ({ invoke: vi.fn(), createModel: vi.fn() }));
vi.mock('@/lib/ai/model', () => ({ createChatModel: createModel }));
const { POST } = await import('@/app/api/planning/route');
const { resetRateLimits } = await import('@/lib/adapters/http-guard');

function request(body: string, headers: Record<string, string> = {}) {
  const authorization: Record<string, string> = Object.hasOwn(headers, 'authorization')
    ? {}
    : { authorization: 'Bearer test-secret' };
  return new NextRequest('http://localhost/api/planning', { method: 'POST', headers: { 'content-type': 'application/json', ...authorization, ...headers }, body });
}
beforeEach(() => {
  resetRateLimits();
  vi.clearAllMocks();
  process.env.OPENCODE_API_KEY = 'test-key';
  process.env.MANOR_API_TOKEN = 'test-secret';
  process.env.ALLOW_LOCAL_NO_AUTH = 'true';
  createModel.mockReturnValue({ invoke });
  invoke.mockResolvedValue({ content: 'Plan: take one step.' });
});

describe('selected-only planning API', () => {
  it('sends exactly one reviewed message and fixed system instruction to a tool-free model', async () => {
    const res = await POST(request(JSON.stringify({ message: 'Approved excerpt only' })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ response: 'Plan: take one step.' });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(createModel).toHaveBeenCalledWith();
    expect(invoke).toHaveBeenCalledOnce();
    const [messages] = invoke.mock.calls[0];
    expect(messages).toHaveLength(2);
    expect(messages[0]._getType()).toBe('system');
    expect(messages[1]._getType()).toBe('human');
    expect(messages[1].content).toBe('Approved excerpt only');
    expect(messages[0].content).toContain('no access to other personal information');
  });

  it('rejects extra context, thread or permissions, bad JSON, empty and oversized input before model access', async () => {
    for (const value of [
      { message: 'x', rooms: [{ notes: ['secret'] }] },
      { message: 'x', threadId: 'previous' },
      { message: 'x', allowConfirmedProfile: true },
      { message: 'x', workflow: {} },
      { message: ' '.repeat(3) },
      { message: 'x'.repeat(4001) },
    ]) expect((await POST(request(JSON.stringify(value)))).status).toBe(400);
    expect((await POST(request('{'))).status).toBe(400);
    expect((await POST(request(JSON.stringify({ message: 'x'.repeat(25000) })))).status).toBe(413);
    expect(createModel).not.toHaveBeenCalled();
  });

  it('enforces origin and authorization and masks provider errors', async () => {
    expect((await POST(request('{"message":"x"}', { origin: 'https://evil.example' }))).status).toBe(403);
    process.env.MANOR_API_TOKEN = 'required';
    expect((await POST(request('{"message":"x"}', { authorization: 'Bearer wrong' }))).status).toBe(401);
    process.env.MANOR_API_TOKEN = 'test-secret';
    invoke.mockRejectedValue(new Error('provider secret and private prompt'));
    const res = await POST(request('{"message":"x"}'));
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('secret');
  });

  it('caps output and fails closed on non-text or empty output', async () => {
    invoke.mockResolvedValueOnce({ content: 'a'.repeat(6000) }).mockResolvedValueOnce({ content: [{ text: 'unhandled' }] }).mockResolvedValueOnce({ content: '' });
    const res = await POST(request('{"message":"x"}'));
    expect((await res.json()).response).toHaveLength(4000);
    expect((await POST(request('{"message":"x"}'))).status).toBe(502);
    expect((await POST(request('{"message":"x"}'))).status).toBe(502);
  });
});

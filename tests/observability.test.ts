import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { logEvent, tracedProviderFetch, withHttpTrace, withSpan } from '@/lib/observability/tracing';

const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
const manager = new AsyncLocalStorageContextManager();

beforeAll(() => {
  context.setGlobalContextManager(manager.enable());
  trace.setGlobalTracerProvider(provider);
});
afterAll(async () => {
  trace.disable();
  context.disable();
  manager.disable();
  await provider.shutdown();
});

describe('trace context and structured logs', () => {
  it('connects an inbound trace to workflow and provider calls without recording private content', async () => {
    exporter.reset();
    const secret = 'private-content-never-log';
    const incomingTrace = '1234567890abcdef1234567890abcdef';
    const parentSpan = '1234567890abcdef';
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok', { status: 200 }));
    try {
      const req = new Request('https://example.test/api/agent', {
        headers: { traceparent: `00-${incomingTrace}-${parentSpan}-01`, authorization: `Bearer ${secret}` },
      });
      const response = await withHttpTrace(req, 'POST', '/api/agent', () => withSpan('agent.workflow', async () => {
        logEvent('INFO', 'workflow.warning');
        await tracedProviderFetch('https://provider.test/v1', { method: 'POST', body: secret, headers: { authorization: `Bearer ${secret}` } });
        return new Response('ok');
      }));
      expect(response.status).toBe(200);
      const spans = exporter.getFinishedSpans();
      const server = spans.find((span) => span.name === 'POST /api/agent');
      const workflow = spans.find((span) => span.name === 'agent.workflow');
      const client = spans.find((span) => span.name === 'gen_ai.request');
      expect(server?.spanContext().traceId).toBe(incomingTrace);
      expect(server?.parentSpanContext?.spanId).toBe(parentSpan);
      expect(workflow?.parentSpanContext?.spanId).toBe(server?.spanContext().spanId);
      expect(client?.parentSpanContext?.spanId).toBe(workflow?.spanContext().spanId);
      const sentHeaders = new Headers(fetchMock.mock.calls[0][1]?.headers);
      expect(sentHeaders.get('traceparent')).toBe(`00-${incomingTrace}-${client?.spanContext().spanId}-01`);
      const logs = log.mock.calls.map(([line]) => JSON.parse(String(line)));
      expect(logs).toEqual(expect.arrayContaining([expect.objectContaining({ body: 'http.request', trace_id: incomingTrace, status_code: 200 })]));
      expect(JSON.stringify({ logs, spans: spans.map((s) => ({ name: s.name, attributes: s.attributes, events: s.events, status: s.status })) })).not.toContain(secret);
    } finally {
      fetchMock.mockRestore();
      log.mockRestore();
    }
  });

  it('marks failing spans without storing error messages or stacks', async () => {
    exporter.reset();
    const secret = 'sensitive-error-body';
    await expect(withSpan('agent.workflow', async () => { throw new Error(secret); })).rejects.toThrow(secret);
    const spans = exporter.getFinishedSpans();
    expect(spans[0].status.code).toBe(2);
    expect(JSON.stringify(spans.map((s) => ({ name: s.name, attributes: s.attributes, events: s.events, status: s.status })))).not.toContain(secret);
  });
});

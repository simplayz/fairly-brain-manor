import { context, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, type Context, type Span } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';

const propagator = new W3CTraceContextPropagator();
const tracer = () => trace.getTracer('storybook-manor');

/** Fixed event names only: never log prompts, user content, tokens, or exceptions. */
export function logEvent(
  severity: 'INFO' | 'WARN' | 'ERROR',
  event: 'http.request' | 'http.error' | 'agent.stream.error' | 'agent.output.invalid' | 'workflow.warning' | 'child.session.cleanup',
  fields: { route?: string; method?: string; status_code?: number; duration_ms?: number } = {},
): void {
  const spanContext = trace.getSpan(context.active())?.spanContext();
  console.log(JSON.stringify({
    timestamp: new Date().toISOString(), severity_text: severity, body: event,
    ...(spanContext && trace.isSpanContextValid(spanContext)
      ? { trace_id: spanContext.traceId, span_id: spanContext.spanId, trace_flags: spanContext.traceFlags }
      : {}),
    ...fields,
  }));
}

export async function withSpan<T>(
  name: string,
  fn: (span: Span) => Promise<T>,
  options: { kind?: SpanKind; parent?: Context; expectedError?: (error: unknown) => boolean } = {},
): Promise<T> {
  const parent = options.parent ?? context.active();
  return tracer().startActiveSpan(name, { kind: options.kind ?? SpanKind.INTERNAL }, parent, async (span) => {
    try {
      return await fn(span);
    } catch (error) {
      if (!options.expectedError?.(error)) span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}

/** Extract only W3C trace context; never accept baggage or request content. */
export async function withHttpTrace<T extends Response>(
  request: Request | undefined,
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  route: '/api/manor' | '/api/agent' | '/api/profile' | '/api/planning' | '/api/session' | '/api/parent/session' | '/api/child/session' | '/api/child/agent' | '/api/video/library' | '/api/child/video',
  handler: () => Promise<T>,
): Promise<T> {
  const carrier = { traceparent: request?.headers.get('traceparent') ?? '', tracestate: request?.headers.get('tracestate') ?? '' };
  const parent = propagator.extract(ROOT_CONTEXT, carrier, { get: (obj, key) => obj[key as keyof typeof obj], keys: (obj) => Object.keys(obj) });
  const start = Date.now();
  return withSpan(`${method} ${route}`, async (span) => {
    span.setAttribute('http.request.method', method);
    span.setAttribute('http.route', route);
    try {
      const response = await handler();
      span.setAttribute('http.response.status_code', response.status);
      if (response.status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
      logEvent('INFO', 'http.request', { route, method, status_code: response.status, duration_ms: Date.now() - start });
      return response;
    } catch (error) {
      logEvent('ERROR', 'http.error', { route, method, duration_ms: Date.now() - start });
      throw error;
    }
  }, { kind: SpanKind.SERVER, parent });
}

/** Inject trace headers on provider requests; do not record URL, body or response. */
export const tracedProviderFetch: typeof fetch = async (input, init) => withSpan('gen_ai.request', async (span) => {
  span.setAttribute('gen_ai.system', 'opencode');
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  const carrier: Record<string, string> = {};
  propagator.inject(context.active(), carrier, { set: (target, key, value) => { target[key] = value; } });
  for (const [key, value] of Object.entries(carrier)) headers.set(key, value);
  const response = await fetch(input, { ...init, headers });
  span.setAttribute('http.response.status_code', response.status);
  if (response.status >= 400) span.setStatus({ code: SpanStatusCode.ERROR });
  return response;
}, { kind: SpanKind.CLIENT });

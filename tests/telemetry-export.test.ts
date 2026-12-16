import { createServer } from 'node:http';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { startTelemetry } from '@/lib/observability/bootstrap';
import { withHttpTrace } from '@/lib/observability/tracing';

describe('OTLP trace export', () => {
  const original = process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;
  afterAll(() => {
    if (original === undefined) delete process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;
    else process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT = original;
  });

  it('exports configured traces to a local OTLP HTTP collector without request content', async () => {
    const received: { path?: string; body: string }[] = [];
    const collector = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        received.push({ path: req.url, body: Buffer.concat(chunks).toString('utf8') });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
      });
    });
    await new Promise<void>((resolve) => collector.listen(0, '127.0.0.1', resolve));
    const address = collector.address();
    if (!address || typeof address === 'string') throw new Error('Collector failed to bind');
    process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT = `http://127.0.0.1:${address.port}/v1/traces`;
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const sdk = startTelemetry();
    try {
      const request = new Request('http://localhost/api/manor', { headers: { authorization: 'Bearer private-test-secret' } });
      await withHttpTrace(request, 'GET', '/api/manor', async () => new Response('private-test-response'));
      await sdk.shutdown();
      expect(received).toHaveLength(1);
      expect(received[0].path).toBe('/v1/traces');
      expect(received[0].body).toContain('GET /api/manor');
      expect(received[0].body).not.toContain('private-test-secret');
      expect(received[0].body).not.toContain('private-test-response');
    } finally {
      log.mockRestore();
      await new Promise<void>((resolve, reject) => collector.close((error) => error ? reject(error) : resolve()));
    }
  });
});

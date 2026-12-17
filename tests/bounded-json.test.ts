import { describe, expect, it, vi } from 'vitest';
import { readBoundedJson, RequestBodyTooLargeError } from '@/lib/adapters/bounded-json';

function streamed(chunks: Uint8Array[], cancel?: () => void): Request {
  return new Request('http://localhost/', {
    method: 'POST',
    body: new ReadableStream({
      pull(controller) {
        const chunk = chunks.shift();
        if (chunk) controller.enqueue(chunk); else controller.close();
      },
      cancel,
    }),
    // Node requires duplex for a streaming request body.
    duplex: 'half',
  } as RequestInit);
}

describe('bounded JSON stream reader', () => {
  it('allows an exact byte budget and decodes multibyte characters across chunks', async () => {
    const bytes = new TextEncoder().encode('{"name":"☀"}');
    const request = streamed([bytes.slice(0, 10), bytes.slice(10, 11), bytes.slice(11)]);
    expect(await readBoundedJson(request, bytes.length)).toEqual({ name: '☀' });
  });

  it('rejects oversized streams without trusting a length header and cancels the source', async () => {
    const cancel = vi.fn();
    const request = streamed([new TextEncoder().encode('{"a":'), new TextEncoder().encode('"long"}')], cancel);
    await expect(readBoundedJson(request, 10)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('rejects malformed JSON, invalid UTF-8 and missing bodies', async () => {
    await expect(readBoundedJson(streamed([new TextEncoder().encode('{')]), 10)).rejects.toThrow();
    await expect(readBoundedJson(streamed([new Uint8Array([0x7b, 0xff, 0x7d])]), 10)).rejects.toThrow();
    await expect(readBoundedJson(new Request('http://localhost/'), 10)).rejects.toThrow();
  });
});

/** Raised when a request stream exceeds its actual-byte budget. */
export class RequestBodyTooLargeError extends Error {
  constructor() {
    super('Payload too large.');
    this.name = 'RequestBodyTooLargeError';
  }
}

/** Parse UTF-8 JSON while enforcing the limit independently of Content-Length. */
export async function readBoundedJson(request: Request, maxBytes: number): Promise<unknown> {
  if (!request.body) throw new SyntaxError('Missing JSON body.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        // Cancel promptly without trusting the sender to complete the stream.
        void reader.cancel().catch(() => {});
        throw new RequestBodyTooLargeError();
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } finally {
    reader.releaseLock();
  }
}

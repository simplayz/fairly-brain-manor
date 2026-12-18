/** Small composition seam for proving validation happens before SSE creation. */
export function createAgentEventStream(
  source: UnderlyingSource<Uint8Array>,
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>(source);
}

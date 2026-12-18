import { NextRequest, NextResponse } from 'next/server';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { z } from 'zod';
import { createChatModel } from '@/lib/ai/model';
import { checkOrigin, checkPayloadSize, clientKey, rateLimit, tooManyRequests } from '@/lib/adapters/http-guard';
import { anySessionIdentity, authenticationRequired } from '@/lib/adapters/session-auth';
import { withHttpTrace, withSpan } from '@/lib/observability/tracing';
import { buildPlanningSystemInstruction, PLANNING_PROMPT_META } from '@/lib/prompts/planning.v1';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_BODY_BYTES = 24_000;
const inputSchema = z.strictObject({ message: z.string().trim().min(1).max(4000) });

/** Enforce actual bytes even when Content-Length is absent or dishonest. */
async function readBounded(request: NextRequest): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let result = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) { await reader.cancel(); return null; }
      result += decoder.decode(value, { stream: true });
    }
    return result + decoder.decode();
  } finally { reader.releaseLock(); }
}

async function handlePost(request: NextRequest) {
  const origin = checkOrigin(request); if (!origin.ok) return origin.response;
  if (!anySessionIdentity(request)) return authenticationRequired('A valid adult or child session is required.');
  const size = checkPayloadSize(request, MAX_BODY_BYTES); if (!size.ok) return size.response;
  if (!rateLimit(`agent:${clientKey(request)}`, 20, 60_000)) return tooManyRequests();
  let raw: unknown;
  try {
    const text = await readBounded(request);
    if (text === null) return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
    raw = JSON.parse(text);
  } catch { return NextResponse.json({ error: 'Malformed JSON body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid planning request.' }, { status: 400 });
  if (!process.env.OPENCODE_API_KEY) return NextResponse.json({ error: 'OPENCODE_API_KEY is not configured.' }, { status: 500 });
  try {
    // Deliberately no DB, profile, workflow, tools, checkpoint or history.
    const result = await withSpan('planning.model', () => createChatModel().invoke([
      new SystemMessage(buildPlanningSystemInstruction()),
      new HumanMessage(parsed.data.message),
    ]));
    if (typeof result.content !== 'string' || !result.content.trim()) throw new Error('invalid model output');
    return NextResponse.json({ response: result.content.slice(0, PLANNING_PROMPT_META.maxResponseChars) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Planning request failed.' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function POST(request: NextRequest) {
  return withHttpTrace(request, 'POST', '/api/planning', () => handlePost(request));
}

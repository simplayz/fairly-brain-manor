import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkAuth, checkOrigin, checkPayloadSize, clientKey, rateLimit, serverError, tooManyRequests } from '@/lib/adapters/http-guard';
import { profileKeySchema, ProfileProposalError } from '@/lib/application/profile/contracts';
import { decideProfileProposal, forgetProfileKey, listPendingProfileProposals, proposeProfileChange, readConfirmedProfile } from '@/lib/db/profile';
import { withHttpTrace } from '@/lib/observability/tracing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_BYTES = 16_000;
const actionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('propose'), key: profileKeySchema, value: z.string().trim().min(1).max(4000) }),
  z.strictObject({ action: z.literal('decide'), id: z.uuid(), decision: z.enum(['approve', 'reject']) }),
  z.strictObject({ action: z.literal('forget'), key: profileKeySchema, confirmation: z.literal('DELETE') }),
]);

// Unlike Content-Length alone, this also bounds chunked or dishonest requests.
async function readBoundedJson(req: NextRequest): Promise<unknown> {
  if (!req.body) throw new Error('Invalid body');
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        throw new RangeError('Payload too large');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } finally {
    reader.releaseLock();
  }
}

function guard(req: NextRequest) {
  const auth = checkAuth(req);
  if (!auth.ok) return auth.response;
  if (!rateLimit(`profile:${clientKey(req)}`, 60, 60_000)) return tooManyRequests();
  return null;
}

async function handleGet(req: NextRequest) {
  const denied = guard(req);
  if (denied) return denied;
  try {
    const [entries, proposals] = await Promise.all([readConfirmedProfile(), listPendingProfileProposals()]);
    return NextResponse.json({ entries, proposals }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return serverError('api/profile GET', err, 'Failed to load profile.');
  }
}

async function handlePost(req: NextRequest) {
  const origin = checkOrigin(req);
  if (!origin.ok) return origin.response;
  const denied = guard(req);
  if (denied) return denied;
  const size = checkPayloadSize(req, MAX_BYTES);
  if (!size.ok) return size.response;
  if (!/^application\/json(?:\s*;|\s*$)/i.test(req.headers.get('content-type') ?? '')) {
    return NextResponse.json({ error: 'Expected application/json.' }, { status: 415 });
  }
  let raw: unknown;
  try {
    raw = await readBoundedJson(req);
  } catch (err) {
    return NextResponse.json({ error: err instanceof RangeError ? 'Payload too large.' : 'Invalid JSON body.' }, { status: err instanceof RangeError ? 413 : 400 });
  }
  const parsed = actionSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid profile request.' }, { status: 400 });
  try {
    const action = parsed.data;
    if (action.action === 'propose') {
      const proposal = await proposeProfileChange({ key: action.key, value: action.value, operation: 'set', reason: 'User-entered profile update', source: 'user' });
      return NextResponse.json({ proposal }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
    }
    if (action.action === 'forget') {
      await forgetProfileKey(action.key);
      return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const result = await decideProfileProposal(action.id, action.decision);
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof ProfileProposalError) {
      const status = err.code === 'not_found' ? 404 : err.code === 'limit' ? 429 : 409;
      return NextResponse.json({ error: err.code }, { status, headers: { 'Cache-Control': 'no-store' } });
    }
    return serverError('api/profile POST', err, 'Failed to update profile.');
  }
}

export async function GET(req: NextRequest) {
  const response = await withHttpTrace(req, 'GET', '/api/profile', () => handleGet(req));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
export async function POST(req: NextRequest) {
  const response = await withHttpTrace(req, 'POST', '/api/profile', () => handlePost(req));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

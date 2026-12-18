import { NextRequest, NextResponse } from 'next/server';
import {
  readBoundedJson,
  RequestBodyTooLargeError,
} from '@/lib/adapters/bounded-json';
import {
  checkOrigin,
  checkPayloadSize,
  clientKey,
  rateLimit,
  tooManyRequests,
} from '@/lib/adapters/http-guard';
import {
  clearSessionCookie,
  issueSession,
  setSessionCookie,
  verifyParentToken,
  authenticationRequired,
} from '@/lib/adapters/session-auth';
import {
  parentLoginSchema,
} from '@/lib/application/dto/schemas';
import { withHttpTrace } from '@/lib/observability/tracing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_LOGIN_BYTES = 8_192;

async function handlePost(req: NextRequest) {
  const origin = checkOrigin(req);
  if (!origin.ok) return origin.response;
  const size = checkPayloadSize(req, MAX_LOGIN_BYTES);
  if (!size.ok) return size.response;
  if (!rateLimit(`parent-login:${clientKey(req)}`, 10, 60_000)) {
    return tooManyRequests();
  }
  let raw: unknown;
  try {
    raw = await readBoundedJson(req, MAX_LOGIN_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
    }
    return NextResponse.json({ error: 'Malformed JSON body.' }, { status: 400 });
  }
  const parsed = parentLoginSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid parent login.' }, { status: 400 });
  }
  if (!verifyParentToken(parsed.data.token)) {
    return authenticationRequired('Parent token was not accepted.');
  }
  const session = issueSession('adult');
  const response = NextResponse.json(
    { adultAuthenticated: true, expiresAt: session.claims.expiresAt },
    { headers: { 'Cache-Control': 'no-store' } },
  );
  setSessionCookie(response, 'adult', session);
  return response;
}

async function handleDelete(req: NextRequest) {
  const origin = checkOrigin(req);
  if (!origin.ok) return origin.response;
  const response = NextResponse.json(
    { adultAuthenticated: false },
    { headers: { 'Cache-Control': 'no-store' } },
  );
  clearSessionCookie(response, 'adult');
  return response;
}

export async function POST(req: NextRequest) {
  return withHttpTrace(req, 'POST', '/api/parent/session', () => handlePost(req));
}

export async function DELETE(req: NextRequest) {
  return withHttpTrace(req, 'DELETE', '/api/parent/session', () => handleDelete(req));
}

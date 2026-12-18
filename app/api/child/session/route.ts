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
  authenticationRequired,
  childIdentity,
  clearSessionCookie,
  inspectRequestSession,
  issueSession,
  SessionConfigurationError,
  sessionConfigurationRequired,
  setSessionCookie,
} from '@/lib/adapters/session-auth';
import {
  CHILD_DELETION_CAVEAT,
  cleanupChildSessionsBestEffort,
} from '@/lib/application/child-request';
import { deleteChildSession } from '@/lib/application/child-session-store';
import { emptySessionActionSchema } from '@/lib/application/dto/schemas';
import { withHttpTrace } from '@/lib/observability/tracing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_SESSION_BYTES = 1_024;

async function parseEmptyAction(req: NextRequest): Promise<Response | null> {
  if (!req.body) return null;
  try {
    const raw = await readBoundedJson(req, MAX_SESSION_BYTES);
    if (!emptySessionActionSchema.safeParse(raw).success) {
      return NextResponse.json({ error: 'Invalid session action.' }, { status: 400 });
    }
    return null;
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
    }
    return NextResponse.json({ error: 'Malformed JSON body.' }, { status: 400 });
  }
}

async function handlePost(req: NextRequest) {
  const origin = checkOrigin(req);
  if (!origin.ok) return origin.response;
  const size = checkPayloadSize(req, MAX_SESSION_BYTES);
  if (!size.ok) return size.response;
  if (!rateLimit(`child-session:${clientKey(req)}`, 60, 60_000)) {
    return tooManyRequests();
  }
  const invalid = await parseEmptyAction(req);
  if (invalid) return invalid;
  await cleanupChildSessionsBestEffort();
  let child = childIdentity(req);
  let issued: ReturnType<typeof issueSession> | null = null;
  if (!child) {
    try {
      issued = issueSession('child');
      child = issued.claims;
    } catch (error) {
      if (error instanceof SessionConfigurationError) {
        return sessionConfigurationRequired();
      }
      throw error;
    }
  }
  const response = NextResponse.json(
    { childSession: { expiresAt: child!.expiresAt } },
    { headers: { 'Cache-Control': 'no-store' } },
  );
  if (issued) setSessionCookie(response, 'child', issued);
  return response;
}

async function handleDelete(req: NextRequest) {
  const origin = checkOrigin(req);
  if (!origin.ok) return origin.response;
  const inspected = inspectRequestSession(req, 'child');
  if (!inspected.claims) {
    const response = authenticationRequired('A valid child session is required.');
    clearSessionCookie(response, 'child');
    return response;
  }
  await cleanupChildSessionsBestEffort();
  let result: Awaited<ReturnType<typeof deleteChildSession>>;
  try {
    result = await deleteChildSession(inspected.claims.sessionId);
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: 'Child session data could not be deleted. Please retry.',
        caveat: CHILD_DELETION_CAVEAT,
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  if (result.failedThreadIds.length > 0) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Some child session data could not be deleted. Please retry.',
        deletedCount: result.deletedThreadIds.length,
        failedCount: result.failedThreadIds.length,
        caveat: CHILD_DELETION_CAVEAT,
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const response = NextResponse.json(
    {
      ok: true,
      deletedCount: result.deletedThreadIds.length,
      failedCount: 0,
      caveat: CHILD_DELETION_CAVEAT,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
  clearSessionCookie(response, 'child');
  return response;
}

export async function POST(req: NextRequest) {
  return withHttpTrace(req, 'POST', '/api/child/session', () => handlePost(req));
}

export async function DELETE(req: NextRequest) {
  return withHttpTrace(req, 'DELETE', '/api/child/session', () => handleDelete(req));
}

import { NextRequest, NextResponse } from 'next/server';
import {
  adultIdentity,
  childIdentity,
  issueSession,
  SessionConfigurationError,
  sessionConfigurationRequired,
  setSessionCookie,
} from '@/lib/adapters/session-auth';
import { cleanupChildSessionsBestEffort } from '@/lib/application/child-request';
import { withHttpTrace } from '@/lib/observability/tracing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGet(req: NextRequest) {
  // Session cleanup is lazy and must not prevent a stateless session hint from
  // being returned when the metadata DB is temporarily unavailable.
  await cleanupChildSessionsBestEffort();
  const adult = adultIdentity(req);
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
    {
      adultAuthenticated: Boolean(adult),
      childSession: child ? { expiresAt: child.expiresAt } : null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
  if (issued) setSessionCookie(response, 'child', issued);
  return response;
}

export async function GET(req: NextRequest) {
  return withHttpTrace(req, 'GET', '/api/session', () => handleGet(req));
}

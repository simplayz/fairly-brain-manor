import { NextRequest, NextResponse } from 'next/server';
import {
  readBoundedJson,
  RequestBodyTooLargeError,
} from '@/lib/adapters/bounded-json';
import {
  checkAuth,
  checkOrigin,
  checkPayloadSize,
  clientKey,
  rateLimit,
  serverError,
  tooManyRequests,
} from '@/lib/adapters/http-guard';
import {
  videoLibraryInputSchema,
} from '@/lib/application/video/contracts';
import {
  readVideoLibrary,
  saveVideoLibrary,
  VideoRevisionConflictError,
} from '@/lib/db/video';
import { withHttpTrace } from '@/lib/observability/tracing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_LIBRARY_BYTES = 192_000;

function guard(req: NextRequest): NextResponse | null {
  const auth = checkAuth(req);
  if (!auth.ok) return auth.response;
  if (!rateLimit(`video-library:${clientKey(req)}`, 60, 60_000)) {
    return tooManyRequests();
  }
  return null;
}

async function handleGet(req: NextRequest) {
  const denied = guard(req);
  if (denied) return denied;
  try {
    const library = await readVideoLibrary();
    return NextResponse.json(library, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return serverError('api/video/library GET', error, 'Failed to load video settings.');
  }
}

async function handlePut(req: NextRequest) {
  const origin = checkOrigin(req);
  if (!origin.ok) return origin.response;
  const denied = guard(req);
  if (denied) return denied;
  const size = checkPayloadSize(req, MAX_LIBRARY_BYTES);
  if (!size.ok) return size.response;
  if (!/^application\/json(?:\s*;|\s*$)/i.test(req.headers.get('content-type') ?? '')) {
    return NextResponse.json({ error: 'Expected application/json.' }, { status: 415 });
  }

  let raw: unknown;
  try {
    raw = await readBoundedJson(req, MAX_LIBRARY_BYTES);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof RequestBodyTooLargeError ? 'Payload too large.' : 'Invalid JSON body.' },
      { status: error instanceof RequestBodyTooLargeError ? 413 : 400 },
    );
  }
  const parsed = videoLibraryInputSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid video library or settings.' }, { status: 400 });
  }

  try {
    const library = await saveVideoLibrary(parsed.data);
    return NextResponse.json(library, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof VideoRevisionConflictError) {
      return NextResponse.json(
        { error: 'Video settings changed in another tab. Reload before saving.', currentRevision: error.currentRevision },
        { status: 409, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    return serverError('api/video/library PUT', error, 'Failed to save video settings.');
  }
}

export async function GET(req: NextRequest) {
  const response = await withHttpTrace(req, 'GET', '/api/video/library', () => handleGet(req));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export async function PUT(req: NextRequest) {
  const response = await withHttpTrace(req, 'PUT', '/api/video/library', () => handlePut(req));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

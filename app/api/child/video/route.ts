import { NextRequest, NextResponse } from 'next/server';
import {
  readBoundedJson,
  RequestBodyTooLargeError,
} from '@/lib/adapters/bounded-json';
import { requestVideoAiDecision, videoAiConfigured } from '@/lib/adapters/video-ai';
import {
  checkOrigin,
  checkPayloadSize,
  clientKey,
  rateLimit,
  serverError,
  tooManyRequests,
} from '@/lib/adapters/http-guard';
import {
  authenticationRequired,
  childIdentity,
  clearSessionCookie,
  inspectRequestSession,
} from '@/lib/adapters/session-auth';
import { loadYouTubeChannelCandidates } from '@/lib/adapters/youtube-feed';
import {
  childVideoRequestSchema,
  youtubeEmbedUrl,
  youtubeWatchUrl,
  type ChildVideoResponse,
} from '@/lib/application/video/contracts';
import { selectChildVideo } from '@/lib/application/video/service';
import { readVideoLibrary } from '@/lib/db/video';
import { withHttpTrace } from '@/lib/observability/tracing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_REQUEST_BYTES = 1_024;

async function handlePost(req: NextRequest) {
  const origin = checkOrigin(req);
  if (!origin.ok) return origin.response;
  const size = checkPayloadSize(req, MAX_REQUEST_BYTES);
  if (!size.ok) return size.response;

  const inspected = inspectRequestSession(req, 'child');
  if (!inspected.claims || inspected.expired) {
    const response = authenticationRequired(
      inspected.expired ? 'Child session expired.' : 'A valid child session is required.',
    );
    clearSessionCookie(response, 'child');
    return response;
  }
  const claims = inspected.claims;
  if (!rateLimit(`child-video:${clientKey(req)}:${claims.sessionId}`, 30, 60_000)) {
    return tooManyRequests();
  }
  if (!/^application\/json(?:\s*;|\s*$)/i.test(req.headers.get('content-type') ?? '')) {
    return NextResponse.json({ error: 'Expected application/json.' }, { status: 415 });
  }

  let raw: unknown;
  try {
    raw = await readBoundedJson(req, MAX_REQUEST_BYTES);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof RequestBodyTooLargeError ? 'Payload too large.' : 'Invalid JSON body.' },
      { status: error instanceof RequestBodyTooLargeError ? 413 : 400 },
    );
  }
  const parsed = childVideoRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid video request.' }, { status: 400 });
  }
  if (!childIdentity(req)) {
    const response = authenticationRequired('Child session expired.');
    clearSessionCookie(response, 'child');
    return response;
  }

  try {
    const library = await readVideoLibrary();
    const result = await selectChildVideo(
      library,
      parsed.data.currentVideoId,
      {
        aiConfigured: videoAiConfigured(),
        loadChannel: loadYouTubeChannelCandidates,
        selectWithAi: requestVideoAiDecision,
      },
    );
    let responseBody: ChildVideoResponse;
    if (result.status === 'ready') {
      const embedUrl = youtubeEmbedUrl(result.video.videoId);
      const watchUrl = youtubeWatchUrl(result.video.videoId);
      // selectChildVideo only returns validated approved IDs; retain a final
      // adapter-boundary check before either URL crosses into the browser.
      if (!embedUrl || !watchUrl) throw new Error('Invalid selected video ID.');
      responseBody = { ...result, embedUrl, watchUrl };
    } else {
      responseBody = result;
    }
    return NextResponse.json(responseBody, {
      status: result.status === 'unavailable' ? 503 : 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return serverError('api/child/video POST', error, 'Video selection is unavailable.');
  }
}

export async function POST(req: NextRequest) {
  const response = await withHttpTrace(req, 'POST', '/api/child/video', () => handlePost(req));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

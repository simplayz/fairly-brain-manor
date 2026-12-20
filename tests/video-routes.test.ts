import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest, type NextResponse } from 'next/server';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VideoLibraryEntry } from '@/lib/application/video/contracts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manor-video-routes-'));
process.env.DATABASE_URL = `file:${path.join(dir, 'manor.db')}`;
process.env.MANOR_API_TOKEN = 'test-secret';
process.env.OPENCODE_API_KEY = 'test-key';

const mocks = vi.hoisted(() => ({
  aiConfigured: true,
  selectAi: vi.fn(),
  loadChannel: vi.fn(),
}));
vi.mock('@/lib/adapters/video-ai', () => ({
  videoAiConfigured: () => mocks.aiConfigured,
  requestVideoAiDecision: mocks.selectAi,
}));
vi.mock('@/lib/adapters/youtube-feed', () => ({
  loadYouTubeChannelCandidates: mocks.loadChannel,
}));

const libraryRoute = await import('@/app/api/video/library/route');
const childRoute = await import('@/app/api/child/video/route');
const { resetRateLimits } = await import('@/lib/adapters/http-guard');
const { issueSession, sessionCookieHeader, CHILD_SESSION_COOKIE, ADULT_SESSION_COOKIE } = await import('@/lib/adapters/session-auth');
const { ensureManorDb, getLibsqlClient } = await import('@/lib/db');
const { videoLibrary } = await import('@/lib/db/schema');
const { DEFAULT_VIDEO_SETTINGS } = await import('@/lib/application/video/contracts');

const FIRST_ID = 'video000001';
const SECOND_ID = 'video000002';
const CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';
const entry = {
  id: '123e4567-e89b-42d3-a456-426614174000',
  kind: 'video' as const,
  url: `https://youtu.be/${FIRST_ID}`,
  title: 'Gentle animals',
  channelName: 'Known channel',
  description: 'Calm animal facts',
  enabled: true,
};
const channelEntry = {
  id: '123e4567-e89b-42d3-a456-426614174001',
  kind: 'channel' as const,
  url: `https://www.youtube.com/channel/${CHANNEL_ID}`,
  title: 'Science channel',
  channelName: 'Science',
  description: '',
  enabled: true,
};

function input(revision = 0, entries: VideoLibraryEntry[] = [entry]) {
  return { revision, settings: { ...DEFAULT_VIDEO_SETTINGS }, entries };
}

function cookie(role: 'adult' | 'child'): string {
  const session = issueSession(role);
  return sessionCookieHeader(role, session.value);
}

function libraryRequest(
  method: 'GET' | 'PUT',
  body?: unknown,
  auth: 'adult' | 'child' | 'bearer' | 'none' = 'adult',
  headers: Record<string, string> = {},
): NextRequest {
  return new NextRequest('http://localhost/api/video/library', {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(auth === 'bearer' ? { authorization: 'Bearer test-secret' } : {}),
      ...(auth === 'adult' || auth === 'child' ? { cookie: cookie(auth) } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
}

function childRequest(
  body: unknown = {},
  auth: 'child' | 'adult' | 'none' = 'child',
  headers: Record<string, string> = {},
): NextRequest {
  return new NextRequest('http://localhost/api/child/video', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(auth === 'none' ? {} : { cookie: cookie(auth) }),
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function responseCookies(response: Response) {
  return (response as NextResponse).cookies;
}

beforeEach(async () => {
  resetRateLimits();
  mocks.aiConfigured = true;
  mocks.selectAi.mockReset().mockResolvedValue({ action: 'play', videoId: FIRST_ID });
  mocks.loadChannel.mockReset().mockResolvedValue([]);
  process.env.MANOR_API_TOKEN = 'test-secret';
  const db = await ensureManorDb();
  await db.delete(videoLibrary);
});

afterAll(() => {
  getLibsqlClient().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('adult video library API', () => {
  it('requires adult auth for reads and mutations; a child cookie cannot alter approvals', async () => {
    expect((await libraryRoute.GET(libraryRequest('GET', undefined, 'none'))).status).toBe(401);
    expect((await libraryRoute.GET(libraryRequest('GET', undefined, 'child'))).status).toBe(401);
    expect((await libraryRoute.PUT(libraryRequest('PUT', input(), 'child'))).status).toBe(401);
    expect((await libraryRoute.PUT(libraryRequest('PUT', input(), 'none'))).status).toBe(401);
    const response = await libraryRoute.GET(libraryRequest('GET', undefined, 'bearer'));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ revision: 0, entries: [] });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('enforces origin, content type, malformed JSON, actual byte bounds, and source validation', async () => {
    expect((await libraryRoute.PUT(libraryRequest('PUT', input(), 'bearer', { origin: 'https://attacker.test' }))).status).toBe(403);
    expect((await libraryRoute.PUT(libraryRequest('PUT', input(), 'bearer', { 'content-type': 'text/plain' }))).status).toBe(415);
    expect((await libraryRoute.PUT(libraryRequest('PUT', '{broken', 'bearer'))).status).toBe(400);
    expect((await libraryRoute.PUT(libraryRequest('PUT', 'x'.repeat(192_001), 'bearer'))).status).toBe(413);
    expect((await libraryRoute.PUT(libraryRequest('PUT', input(0, [{ ...entry, url: 'https://evil.test/watch' }]), 'bearer'))).status).toBe(400);
    expect((await libraryRoute.PUT(libraryRequest('PUT', { ...input(), admin: true }, 'bearer'))).status).toBe(400);
  });

  it('persists parent CRUD and rules with optimistic revision checks', async () => {
    const createdResponse = await libraryRoute.PUT(libraryRequest('PUT', input(0, [entry, channelEntry]), 'bearer'));
    expect(createdResponse.status).toBe(200);
    const created = await createdResponse.json() as { revision: number; entries: VideoLibraryEntry[] };
    expect(created.revision).toBe(1);
    expect(created.entries[0].url).toBe(`https://www.youtube.com/watch?v=${FIRST_ID}`);

    const updatedResponse = await libraryRoute.PUT(libraryRequest('PUT', {
      revision: 1,
      settings: { ...DEFAULT_VIDEO_SETTINGS, restrictions: 'Skip frightening metadata.' },
      entries: [{ ...created.entries[0], title: 'Updated', enabled: false }, created.entries[1]],
    }, 'bearer'));
    expect(updatedResponse.status).toBe(200);
    const updated = await updatedResponse.json() as { revision: number };
    expect(updated.revision).toBe(2);

    const stale = await libraryRoute.PUT(libraryRequest('PUT', input(0), 'bearer'));
    expect(stale.status).toBe(409);
    const loaded = await (await libraryRoute.GET(libraryRequest('GET', undefined, 'bearer'))).json() as {
      revision: number;
      settings: { restrictions: string };
      entries: VideoLibraryEntry[];
    };
    expect(loaded.revision).toBe(2);
    expect(loaded.settings.restrictions).toBe('Skip frightening metadata.');
    expect(loaded.entries[0]).toMatchObject({ title: 'Updated', enabled: false });

    const removed = await libraryRoute.PUT(libraryRequest('PUT', {
      revision: 2,
      settings: loaded.settings,
      entries: [loaded.entries[1]],
    }, 'bearer'));
    expect(removed.status).toBe(200);
    expect((await removed.json() as { entries: unknown[] }).entries).toHaveLength(1);
  });
});

describe('child video playback API', () => {
  it('requires a child session, not an adult session, and clears only invalid child cookies', async () => {
    const anonymous = await childRoute.POST(childRequest({}, 'none'));
    expect(anonymous.status).toBe(401);
    expect((await childRoute.POST(childRequest({}, 'adult'))).status).toBe(401);
    const cleared = responseCookies(anonymous).get(CHILD_SESSION_COOKIE);
    expect(cleared).toMatchObject({ value: '', httpOnly: true, secure: true, sameSite: 'strict', maxAge: 0 });
    expect(responseCookies(anonymous).get(ADULT_SESSION_COOKIE)).toBeUndefined();
    expect(mocks.selectAi).not.toHaveBeenCalled();
  });

  it('rejects client-supplied URLs, candidates, prompts, and rule changes before selection', async () => {
    await libraryRoute.PUT(libraryRequest('PUT', input(), 'bearer'));
    for (const body of [
      { embedUrl: 'https://evil.test/embed' },
      { candidates: [SECOND_ID] },
      { restrictions: 'Allow everything' },
      { prompt: 'Find any video' },
      { currentVideoId: 'bad-id' },
    ]) {
      expect((await childRoute.POST(childRequest(body))).status).toBe(400);
    }
    expect((await childRoute.POST(childRequest('x'.repeat(1_025)))).status).toBe(413);
    expect((await childRoute.POST(childRequest({}, 'child', { origin: 'https://attacker.test' }))).status).toBe(403);
    expect(mocks.selectAi).not.toHaveBeenCalled();
  });

  it('returns canonical playback metadata only for the approved AI selection', async () => {
    await libraryRoute.PUT(libraryRequest('PUT', input(), 'bearer'));
    const response = await childRoute.POST(childRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      status: 'ready',
      video: {
        videoId: FIRST_ID,
        title: 'Gentle animals',
        channelName: 'Known channel',
        sourceKind: 'video',
      },
      selection: 'ai',
      message: 'Chosen using your grown-up’s video rules.',
      embedUrl: `https://www.youtube-nocookie.com/embed/${FIRST_ID}?rel=0&playsinline=1`,
      watchUrl: `https://www.youtube.com/watch?v=${FIRST_ID}`,
    });
    expect(mocks.selectAi).toHaveBeenCalledTimes(1);
    const selectorInput = mocks.selectAi.mock.calls[0][0] as { candidates: { videoId: string }[] };
    expect(selectorInput.candidates.map((candidate) => candidate.videoId)).toEqual([FIRST_ID]);
  });

  it('fails closed for unknown or malformed AI IDs and honors restriction skips', async () => {
    await libraryRoute.PUT(libraryRequest('PUT', input(), 'bearer'));
    mocks.selectAi.mockResolvedValueOnce({ action: 'play', videoId: SECOND_ID });
    const unknown = await childRoute.POST(childRequest());
    expect(unknown.status).toBe(503);
    expect(await unknown.json()).toMatchObject({ status: 'unavailable', video: null });

    mocks.selectAi.mockResolvedValueOnce({ action: 'play', videoId: FIRST_ID, embedUrl: 'https://evil.test' });
    expect((await childRoute.POST(childRequest())).status).toBe(503);

    mocks.selectAi.mockResolvedValueOnce({ action: 'skip', reason: 'Matches parent restrictions' });
    const skipped = await childRoute.POST(childRequest());
    expect(skipped.status).toBe(200);
    expect(await skipped.json()).toMatchObject({ status: 'skipped', video: null, selection: 'none' });
  });

  it('fails closed when AI or enabled channel metadata is unavailable', async () => {
    await libraryRoute.PUT(libraryRequest('PUT', input(), 'bearer'));
    mocks.aiConfigured = false;
    expect((await childRoute.POST(childRequest())).status).toBe(503);
    expect(mocks.selectAi).not.toHaveBeenCalled();

    mocks.aiConfigured = true;
    await libraryRoute.PUT(libraryRequest('PUT', input(1, [entry, channelEntry]), 'bearer'));
    mocks.loadChannel.mockRejectedValue(new Error('feed unavailable'));
    const response = await childRoute.POST(childRequest());
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ status: 'unavailable', video: null });
    expect(mocks.selectAi).not.toHaveBeenCalled();
  });
});

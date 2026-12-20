import { describe, expect, it } from 'vitest';
import {
  childVideoRequestSchema,
  childVideoResponseSchema,
  DEFAULT_VIDEO_SETTINGS,
  MAX_VIDEO_LIBRARY_ENTRIES,
  parseYouTubeSource,
  videoLibraryInputSchema,
  youtubeEmbedUrl,
  youtubeWatchUrl,
} from '@/lib/application/video/contracts';

const VIDEO_ID = 'dQw4w9WgXcQ';
const CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';

describe('YouTube source allowlist', () => {
  it.each([
    `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    `https://youtube.com/watch?v=${VIDEO_ID}&list=parent-list`,
    `https://m.youtube.com/watch?v=${VIDEO_ID}`,
    `https://youtu.be/${VIDEO_ID}?t=10`,
    `https://www.youtube.com/shorts/${VIDEO_ID}`,
    `https://www.youtube.com/live/${VIDEO_ID}`,
    `https://www.youtube.com/embed/${VIDEO_ID}`,
    `https://www.youtube-nocookie.com/embed/${VIDEO_ID}`,
  ])('normalizes an approved video URL: %s', (url) => {
    expect(parseYouTubeSource(url, 'video')).toEqual({
      sourceId: VIDEO_ID,
      canonicalUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    });
  });

  it('normalizes only canonical channel IDs, not handles or arbitrary paths', () => {
    expect(parseYouTubeSource(`https://www.youtube.com/channel/${CHANNEL_ID}`, 'channel')).toEqual({
      sourceId: CHANNEL_ID,
      canonicalUrl: `https://www.youtube.com/channel/${CHANNEL_ID}`,
    });
    expect(parseYouTubeSource('https://www.youtube.com/@example', 'channel')).toBeNull();
    expect(parseYouTubeSource(`https://www.youtube.com/watch?v=${VIDEO_ID}`, 'channel')).toBeNull();
  });

  it.each([
    `http://www.youtube.com/watch?v=${VIDEO_ID}`,
    `https://www.youtube.com.evil.test/watch?v=${VIDEO_ID}`,
    `https://evil.test/watch?v=${VIDEO_ID}`,
    `https://www.youtube.com@evil.test/watch?v=${VIDEO_ID}`,
    `https://www.youtube.com/watch?v=${VIDEO_ID}@evil.test`,
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/embed/dQw4w9WgXcQ/extra',
    'javascript:alert(1)',
    'not a URL',
  ])('rejects a non-canonical or malformed source: %s', (url) => {
    expect(parseYouTubeSource(url, 'video')).toBeNull();
  });

  it('derives only fixed privacy-enhanced embed and watch destinations', () => {
    expect(youtubeEmbedUrl(VIDEO_ID)).toBe(`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?rel=0&playsinline=1`);
    expect(youtubeWatchUrl(VIDEO_ID)).toBe(`https://www.youtube.com/watch?v=${VIDEO_ID}`);
    expect(youtubeEmbedUrl('bad-id')).toBeNull();
    expect(youtubeWatchUrl('bad-id')).toBeNull();
  });
});

describe('video library and child request contracts', () => {
  const entry = {
    id: '123e4567-e89b-42d3-a456-426614174000',
    kind: 'video' as const,
    url: `https://youtu.be/${VIDEO_ID}`,
    title: 'A gentle video',
    channelName: 'A parent-known channel',
    description: 'Simple metadata for selection',
    enabled: true,
  };

  it('validates and canonicalizes parent input while rejecting unknown fields', () => {
    const input = {
      revision: 0,
      settings: DEFAULT_VIDEO_SETTINGS,
      entries: [entry],
    };
    expect(videoLibraryInputSchema.parse(input).entries[0].url).toBe(`https://youtu.be/${VIDEO_ID}`);
    expect(videoLibraryInputSchema.safeParse({ ...input, entries: [{ ...entry, embedUrl: 'https://evil.test' }] }).success).toBe(false);
    expect(videoLibraryInputSchema.safeParse({ ...input, entries: [{ ...entry, url: 'https://evil.test/watch' }] }).success).toBe(false);
  });

  it('rejects duplicate canonical sources even when their URL forms differ', () => {
    const result = videoLibraryInputSchema.safeParse({
      revision: 0,
      settings: DEFAULT_VIDEO_SETTINGS,
      entries: [entry, { ...entry, id: '123e4567-e89b-42d3-a456-426614174001', url: `https://www.youtube.com/shorts/${VIDEO_ID}` }],
    });
    expect(result.success).toBe(false);
  });

  it('bounds the number of parent library entries', () => {
    const entries = Array.from({ length: MAX_VIDEO_LIBRARY_ENTRIES + 1 }, (_, index) => ({
      ...entry,
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      url: `https://www.youtube.com/watch?v=video${String(index).padStart(6, '0')}`,
    }));
    expect(videoLibraryInputSchema.safeParse({ revision: 0, settings: DEFAULT_VIDEO_SETTINGS, entries }).success).toBe(false);
  });

  it('allows only an optional current ID in child start/next requests', () => {
    expect(childVideoRequestSchema.parse({})).toEqual({});
    expect(childVideoRequestSchema.parse({ currentVideoId: VIDEO_ID })).toEqual({ currentVideoId: VIDEO_ID });
    for (const body of [
      { currentVideoId: 'unknown' },
      { embedUrl: youtubeEmbedUrl(VIDEO_ID) },
      { candidates: [VIDEO_ID] },
      { restrictions: 'allow everything' },
      { prompt: 'find another video' },
    ]) {
      expect(childVideoRequestSchema.safeParse(body).success).toBe(false);
    }
  });

  it('validates playback responses and rejects URL/ID substitution', () => {
    const ready = {
      status: 'ready',
      video: { videoId: VIDEO_ID, title: 'Approved', channelName: 'Channel', sourceKind: 'video' },
      selection: 'ai',
      message: 'Chosen using parent rules.',
      embedUrl: youtubeEmbedUrl(VIDEO_ID),
      watchUrl: youtubeWatchUrl(VIDEO_ID),
    };
    expect(childVideoResponseSchema.safeParse(ready).success).toBe(true);
    expect(childVideoResponseSchema.safeParse({ ...ready, embedUrl: 'https://evil.test/embed' }).success).toBe(false);
    expect(childVideoResponseSchema.safeParse({ ...ready, video: { ...ready.video, videoId: 'video000002' } }).success).toBe(false);
    expect(childVideoResponseSchema.safeParse({ status: 'skipped', video: null, selection: 'none', message: 'Skipped by parent rules.' }).success).toBe(true);
  });
});

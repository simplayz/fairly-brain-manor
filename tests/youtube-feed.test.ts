import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearYouTubeFeedCache,
  loadYouTubeChannelCandidates,
  parseYouTubeChannelFeed,
} from '@/lib/adapters/youtube-feed';
import type { VideoLibraryEntry } from '@/lib/application/video/contracts';

const CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';
const VIDEO_ID = 'dQw4w9WgXcQ';
const channel: VideoLibraryEntry = {
  id: '123e4567-e89b-42d3-a456-426614174000',
  kind: 'channel',
  url: `https://www.youtube.com/channel/${CHANNEL_ID}`,
  title: 'Approved channel',
  channelName: 'Approved channel',
  description: '',
  enabled: true,
};

function feed(entries: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
      <title>Approved channel</title>${entries}
    </feed>`;
}

function entry(videoId = VIDEO_ID, channelId = CHANNEL_ID, title = 'A gentle lesson'): string {
  return `<entry>
    <yt:videoId>${videoId}</yt:videoId><yt:channelId>${channelId}</yt:channelId>
    <title>${title}</title><author><name>Channel &amp; friends</name></author>
    <media:group><media:description>A calm description</media:description></media:group>
  </entry>`;
}

beforeEach(() => {
  clearYouTubeFeedCache();
  vi.restoreAllMocks();
});

describe('bounded YouTube channel feed parsing', () => {
  it('extracts only expected metadata and decodes XML text as data', () => {
    expect(parseYouTubeChannelFeed(feed(entry()), CHANNEL_ID)).toEqual([{
      videoId: VIDEO_ID,
      title: 'A gentle lesson',
      channelName: 'Channel & friends',
      description: 'A calm description',
      sourceKind: 'channel',
      sourceId: CHANNEL_ID,
    }]);
  });

  it('skips wrong-channel, malformed, duplicate, and untitled entries', () => {
    const xml = feed([
      entry(VIDEO_ID, 'UCAAAAAAAAAAAAAAAAAAAAAA'),
      entry('bad-id'),
      entry(VIDEO_ID),
      entry(VIDEO_ID),
      entry('video000002', CHANNEL_ID, ''),
      entry('video000002', CHANNEL_ID, 'Second video'),
    ].join(''));
    expect(parseYouTubeChannelFeed(xml, CHANNEL_ID).map((candidate) => candidate.videoId))
      .toEqual([VIDEO_ID, 'video000002']);
  });

  it('rejects doctypes, entities, malformed XML, and oversized documents', () => {
    expect(() => parseYouTubeChannelFeed('<!DOCTYPE feed [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>' + feed(entry()), CHANNEL_ID)).toThrow();
    expect(() => parseYouTubeChannelFeed(feed(entry()).replace('</feed>', ''), CHANNEL_ID)).toThrow();
    expect(() => parseYouTubeChannelFeed('x'.repeat(1_000_001), CHANNEL_ID)).toThrow();
  });

  it('caps parsed entries at fifteen per feed', () => {
    const entries = Array.from({ length: 20 }, (_, index) => entry(`video${String(index).padStart(6, '0')}`)).join('');
    expect(parseYouTubeChannelFeed(feed(entries), CHANNEL_ID)).toHaveLength(15);
  });
});

describe('channel feed fetch boundary', () => {
  it('uses the fixed YouTube feed endpoint, rejects redirects, and caches briefly', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(feed(entry()), {
      status: 200,
      headers: { 'content-type': 'application/atom+xml' },
    }));
    const first = await loadYouTubeChannelCandidates(channel, fetchMock);
    const second = await loadYouTubeChannelCandidates(channel, fetchMock);
    expect(first).toHaveLength(1);
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`);
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('fails closed for HTTP errors, redirects, and dishonest or chunked oversized bodies', async () => {
    const httpError = vi.fn<typeof fetch>().mockResolvedValue(new Response('no', { status: 503 }));
    await expect(loadYouTubeChannelCandidates(channel, httpError)).rejects.toThrow('unavailable');

    clearYouTubeFeedCache();
    const declaredOversize = vi.fn<typeof fetch>().mockResolvedValue(new Response(feed(entry()), {
      status: 200,
      headers: { 'content-length': '1000001' },
    }));
    await expect(loadYouTubeChannelCandidates(channel, declaredOversize)).rejects.toThrow('unavailable');

    clearYouTubeFeedCache();
    const chunkedOversize = vi.fn<typeof fetch>().mockResolvedValue(new Response('x'.repeat(1_000_001), { status: 200 }));
    await expect(loadYouTubeChannelCandidates(channel, chunkedOversize)).rejects.toThrow('too large');
  });

  it('does not cache failed responses', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('no', { status: 500 }))
      .mockResolvedValueOnce(new Response(feed(entry()), { status: 200 }));
    await expect(loadYouTubeChannelCandidates(channel, fetchMock)).rejects.toThrow();
    await expect(loadYouTubeChannelCandidates(channel, fetchMock)).resolves.toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

import { XMLParser, XMLValidator } from 'fast-xml-parser';
import {
  parseYouTubeSource,
  YOUTUBE_VIDEO_ID_PATTERN,
  type VideoCandidate,
  type VideoLibraryEntry,
} from '@/lib/application/video/contracts';

const MAX_FEED_BYTES = 1_000_000;
const MAX_FEED_ENTRIES = 15;
const MAX_CHANNEL_CANDIDATES = 3;
const FEED_CACHE_TTL_MS = 5 * 60_000;
const FEED_CACHE_MAX = 50;

const feedCache = new Map<string, { expiresAt: number; candidates: VideoCandidate[] }>();

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  const nested = record(value);
  return nested && ('#text' in nested) ? text(nested['#text']) : '';
}

function array(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Parse only data from the expected channel feed. XML is data, never instructions. */
export function parseYouTubeChannelFeed(
  xml: string,
  expectedChannelId: string,
): VideoCandidate[] {
  if (xml.length > MAX_FEED_BYTES || /<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new Error('Invalid YouTube feed.');
  }
  if (XMLValidator.validate(xml) !== true) throw new Error('Invalid YouTube feed XML.');

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    removeNSPrefix: true,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
  });
  const parsed = record(parser.parse(xml) as unknown);
  const feed = record(parsed?.feed);
  if (!feed) throw new Error('Invalid YouTube feed document.');

  const candidates: VideoCandidate[] = [];
  const seen = new Set<string>();
  for (const value of array(feed.entry).slice(0, MAX_FEED_ENTRIES)) {
    const entry = record(value);
    if (!entry) continue;
    const videoId = text(entry.videoId);
    const channelId = text(entry.channelId);
    if (
      !YOUTUBE_VIDEO_ID_PATTERN.test(videoId) ||
      channelId !== expectedChannelId ||
      seen.has(videoId)
    ) {
      continue;
    }
    const group = record(entry.group);
    const author = record(entry.author);
    const title = (text(entry.title) || text(group?.title)).slice(0, 200);
    if (!title) continue;
    seen.add(videoId);
    candidates.push({
      videoId,
      title,
      channelName: text(author?.name).slice(0, 200),
      description: text(group?.description).slice(0, 1_000),
      sourceKind: 'channel',
      sourceId: expectedChannelId,
    });
  }
  return candidates;
}

async function readBoundedText(response: Response): Promise<string> {
  if (!response.body) throw new Error('Empty YouTube feed.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_FEED_BYTES) {
        void reader.cancel().catch(() => {});
        throw new Error('YouTube feed is too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return decoder.decode(bytes);
}

async function fetchChannelCandidates(
  channel: VideoLibraryEntry,
  fetchImpl: typeof fetch,
): Promise<VideoCandidate[]> {
  const source = parseYouTubeSource(channel.url, 'channel');
  if (!source) throw new Error('Invalid approved channel.');
  const endpoint = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(source.sourceId)}`;
  const response = await fetchImpl(endpoint, {
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
    headers: { accept: 'application/atom+xml, application/xml;q=0.9, text/xml;q=0.8' },
  });
  const declaredSize = Number(response.headers.get('content-length') ?? '');
  if (!response.ok || (Number.isFinite(declaredSize) && declaredSize > MAX_FEED_BYTES)) {
    throw new Error('YouTube channel feed is unavailable.');
  }
  const xml = await readBoundedText(response);
  return parseYouTubeChannelFeed(xml, source.sourceId).slice(0, MAX_CHANNEL_CANDIDATES);
}

export async function loadYouTubeChannelCandidates(
  channel: VideoLibraryEntry,
  fetchImpl: typeof fetch = fetch,
): Promise<VideoCandidate[]> {
  const source = parseYouTubeSource(channel.url, 'channel');
  if (!source) throw new Error('Invalid approved channel.');
  const cached = feedCache.get(source.sourceId);
  if (cached && cached.expiresAt > Date.now()) return cached.candidates;
  if (cached) feedCache.delete(source.sourceId);

  const candidates = await fetchChannelCandidates(channel, fetchImpl);
  if (feedCache.size >= FEED_CACHE_MAX) {
    const oldestKey = feedCache.keys().next().value;
    if (oldestKey) feedCache.delete(oldestKey);
  }
  feedCache.set(source.sourceId, {
    expiresAt: Date.now() + FEED_CACHE_TTL_MS,
    candidates,
  });
  return candidates;
}

export function clearYouTubeFeedCache(): void {
  feedCache.clear();
}

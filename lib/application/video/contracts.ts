import { z } from 'zod';

export const YOUTUBE_VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
export const YOUTUBE_CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{22}$/;
export const MAX_VIDEO_LIBRARY_ENTRIES = 24;

export const youtubeVideoIdSchema = z.string().regex(YOUTUBE_VIDEO_ID_PATTERN);

export type VideoSourceKind = 'video' | 'channel';

export interface ParsedYouTubeSource {
  sourceId: string;
  canonicalUrl: string;
}

function youtubeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

function validYoutubeUrl(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      (url.port && url.port !== '443')
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

/** Parse only canonical YouTube destinations; arbitrary iframe URLs are never accepted. */
export function parseYouTubeSource(
  value: string,
  kind: VideoSourceKind,
): ParsedYouTubeSource | null {
  const url = validYoutubeUrl(value);
  if (!url) return null;
  const hostname = youtubeHostname(url.hostname);
  const isYoutube = hostname === 'youtube.com' || hostname === 'm.youtube.com';
  const isShort = hostname === 'youtu.be';
  const isNoCookie = hostname === 'youtube-nocookie.com';

  if (kind === 'channel') {
    if (!isYoutube) return null;
    const match = /^\/channel\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname);
    const sourceId = match?.[1] ?? '';
    if (!YOUTUBE_CHANNEL_ID_PATTERN.test(sourceId)) return null;
    return {
      sourceId,
      canonicalUrl: `https://www.youtube.com/channel/${sourceId}`,
    };
  }

  let sourceId = '';
  if (isShort) {
    const match = /^\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname);
    sourceId = match?.[1] ?? '';
  } else if (isYoutube || isNoCookie) {
    if (isYoutube && url.pathname === '/watch') {
      sourceId = url.searchParams.get('v') ?? '';
    } else {
      const match = /^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname);
      sourceId = match?.[1] ?? '';
    }
  }
  if (!YOUTUBE_VIDEO_ID_PATTERN.test(sourceId)) return null;
  return {
    sourceId,
    canonicalUrl: `https://www.youtube.com/watch?v=${sourceId}`,
  };
}

export function youtubeWatchUrl(videoId: string): string | null {
  return YOUTUBE_VIDEO_ID_PATTERN.test(videoId)
    ? `https://www.youtube.com/watch?v=${videoId}`
    : null;
}

export function youtubeEmbedUrl(videoId: string): string | null {
  return YOUTUBE_VIDEO_ID_PATTERN.test(videoId)
    ? `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&playsinline=1`
    : null;
}

export const videoSkillSettingsSchema = z.strictObject({
  skillName: z.string().trim().min(1).max(80),
  instructions: z.string().trim().min(1).max(4_000),
  preferredTopics: z.string().trim().max(2_000),
  restrictions: z.string().trim().min(1).max(4_000),
});

export const videoLibraryEntrySchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum(['video', 'channel']),
  url: z.string().trim().min(1).max(2_048),
  title: z.string().trim().min(1).max(200),
  channelName: z.string().trim().max(200),
  description: z.string().trim().max(4_000),
  enabled: z.boolean(),
}).superRefine((entry, context) => {
  if (!parseYouTubeSource(entry.url, entry.kind)) {
    context.addIssue({
      code: 'custom',
      path: ['url'],
      message: entry.kind === 'channel'
        ? 'Use an HTTPS YouTube channel URL containing /channel/UC….'
        : 'Use a valid HTTPS YouTube watch, share, shorts, live, or embed URL.',
    });
  }
});

export const videoLibraryEntriesSchema = z.array(videoLibraryEntrySchema)
  .max(MAX_VIDEO_LIBRARY_ENTRIES)
  .superRefine((entries, context) => {
    const ids = new Set<string>();
    const sources = new Set<string>();
    entries.forEach((entry, index) => {
      if (ids.has(entry.id)) {
        context.addIssue({ code: 'custom', path: [index, 'id'], message: 'Duplicate library entry ID.' });
      }
      ids.add(entry.id);
      const source = parseYouTubeSource(entry.url, entry.kind);
      const key = source ? `${entry.kind}:${source.sourceId}` : `invalid:${index}`;
      if (sources.has(key)) {
        context.addIssue({ code: 'custom', path: [index, 'url'], message: 'This video or channel is already in the library.' });
      }
      sources.add(key);
    });
  });

export const videoLibraryInputSchema = z.strictObject({
  revision: z.number().int().nonnegative().max(1_000_000_000),
  settings: videoSkillSettingsSchema,
  entries: videoLibraryEntriesSchema,
});

export const videoLibrarySchema = videoLibraryInputSchema.extend({
  updatedAt: z.string().max(40),
});

export const childVideoRequestSchema = z.strictObject({
  currentVideoId: youtubeVideoIdSchema.optional(),
});

export type VideoSkillSettings = z.infer<typeof videoSkillSettingsSchema>;
export type VideoLibraryEntry = z.infer<typeof videoLibraryEntrySchema>;
export type VideoLibraryInput = z.infer<typeof videoLibraryInputSchema>;
export type VideoLibrary = z.infer<typeof videoLibrarySchema>;
export type ChildVideoRequest = z.infer<typeof childVideoRequestSchema>;

export const DEFAULT_VIDEO_SETTINGS: VideoSkillSettings = {
  skillName: 'Gentle learning guide',
  instructions: 'Choose one calm, age-appropriate video from the approved candidates. Prefer variety and avoid repeating the current video when another suitable choice exists. Skip when the available metadata is insufficient to apply the grown-up rules.',
  preferredTopics: '',
  restrictions: 'Skip violence, frightening content, hate, sexual content, dangerous challenges, and excessive advertising.',
};

export interface VideoCandidate {
  videoId: string;
  title: string;
  channelName: string;
  description: string;
  sourceKind: VideoSourceKind;
  sourceId: string;
}

export interface ChildVideoDetails {
  videoId: string;
  title: string;
  channelName: string;
  sourceKind: VideoSourceKind;
}

export type ChildVideoSelectionResult =
  | {
      status: 'ready';
      video: ChildVideoDetails;
      selection: 'ai';
      message: string;
    }
  | {
      status: 'empty' | 'skipped' | 'unavailable';
      video: null;
      selection: 'none';
      message: string;
    };

const childVideoDetailsSchema = z.strictObject({
  videoId: youtubeVideoIdSchema,
  title: z.string().trim().min(1).max(200),
  channelName: z.string().trim().max(200),
  sourceKind: z.enum(['video', 'channel']),
});

const childVideoMessageSchema = z.string().trim().min(1).max(500);
const childVideoReadyResponseSchema = z.strictObject({
  status: z.literal('ready'),
  video: childVideoDetailsSchema,
  selection: z.literal('ai'),
  message: childVideoMessageSchema,
  embedUrl: z.string().max(2_048),
  watchUrl: z.string().max(2_048),
}).superRefine((response, context) => {
  if (response.embedUrl !== youtubeEmbedUrl(response.video.videoId)) {
    context.addIssue({ code: 'custom', path: ['embedUrl'], message: 'Embed URL does not match the approved video.' });
  }
  if (response.watchUrl !== youtubeWatchUrl(response.video.videoId)) {
    context.addIssue({ code: 'custom', path: ['watchUrl'], message: 'Watch URL does not match the approved video.' });
  }
});

const childVideoEmptyResponseSchema = z.strictObject({
  status: z.enum(['empty', 'skipped', 'unavailable']),
  video: z.null(),
  selection: z.literal('none'),
  message: childVideoMessageSchema,
});

export const childVideoResponseSchema = z.union([
  childVideoReadyResponseSchema,
  z.strictObject({ ...childVideoEmptyResponseSchema.shape, status: z.literal('empty') }),
  z.strictObject({ ...childVideoEmptyResponseSchema.shape, status: z.literal('skipped') }),
  z.strictObject({ ...childVideoEmptyResponseSchema.shape, status: z.literal('unavailable') }),
]);

export type ChildVideoResponse = z.infer<typeof childVideoResponseSchema>;

export function normalizeVideoLibraryInput(input: VideoLibraryInput): VideoLibraryInput {
  return {
    ...input,
    entries: input.entries.map((entry) => ({
      ...entry,
      url: parseYouTubeSource(entry.url, entry.kind)?.canonicalUrl ?? entry.url,
    })),
  };
}

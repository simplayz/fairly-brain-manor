import {
  parseYouTubeSource,
  YOUTUBE_VIDEO_ID_PATTERN,
  type ChildVideoSelectionResult,
  type VideoCandidate,
  type VideoLibrary,
  type VideoLibraryEntry,
} from './contracts';
import {
  validateVideoAiDecision,
  type VideoAiInput,
} from './selection';

const MAX_CANDIDATES = 60;

export interface VideoSelectionDependencies {
  aiConfigured: boolean;
  loadChannel: (channel: VideoLibraryEntry) => Promise<VideoCandidate[]>;
  selectWithAi: (input: VideoAiInput) => Promise<unknown>;
}

function publicVideo(candidate: VideoCandidate) {
  return {
    videoId: candidate.videoId,
    title: candidate.title,
    channelName: candidate.channelName,
    sourceKind: candidate.sourceKind,
  };
}

function ready(candidate: VideoCandidate): ChildVideoSelectionResult {
  return {
    status: 'ready',
    video: publicVideo(candidate),
    selection: 'ai',
    message: 'Chosen using your grown-up’s video rules.',
  };
}

function unavailable(): ChildVideoSelectionResult {
  return {
    status: 'unavailable',
    video: null,
    selection: 'none',
    message: 'A safe video choice is unavailable right now. Please try again or ask a grown-up.',
  };
}

function directCandidate(entry: VideoLibraryEntry): VideoCandidate | null {
  const source = parseYouTubeSource(entry.url, 'video');
  if (!source) return null;
  return {
    videoId: source.sourceId,
    title: entry.title.slice(0, 200),
    channelName: entry.channelName.slice(0, 200),
    description: entry.description.slice(0, 1_000),
    sourceKind: 'video',
    sourceId: source.sourceId,
  };
}

function approvedChannelCandidates(
  channel: VideoLibraryEntry,
  candidates: VideoCandidate[],
): VideoCandidate[] {
  const source = parseYouTubeSource(channel.url, 'channel');
  if (!source) return [];
  return candidates.filter((candidate) =>
    candidate.sourceKind === 'channel' &&
    candidate.sourceId === source.sourceId &&
    YOUTUBE_VIDEO_ID_PATTERN.test(candidate.videoId) &&
    candidate.title.trim().length > 0,
  ).map((candidate) => ({
    ...candidate,
    title: candidate.title.slice(0, 200),
    channelName: candidate.channelName.slice(0, 200),
    description: candidate.description.slice(0, 1_000),
    sourceKind: 'channel' as const,
    sourceId: source.sourceId,
  }));
}

export async function selectChildVideo(
  library: VideoLibrary,
  currentVideoId: string | undefined,
  dependencies: VideoSelectionDependencies,
): Promise<ChildVideoSelectionResult> {
  const enabled = library.entries.filter((entry) => entry.enabled);
  // Do not fetch channel metadata when no AI decision can be made. A truly
  // empty library still reaches the helpful empty state below.
  if (!dependencies.aiConfigured && enabled.length > 0) return unavailable();
  const direct = enabled
    .filter((entry) => entry.kind === 'video')
    .map(directCandidate)
    .filter((candidate): candidate is VideoCandidate => candidate !== null);
  const channels = enabled.filter((entry) => entry.kind === 'channel');
  const feeds = await Promise.all(channels.map(async (channel) => {
    try {
      return {
        candidates: approvedChannelCandidates(channel, await dependencies.loadChannel(channel)),
        failed: false,
      };
    } catch {
      return { candidates: [] as VideoCandidate[], failed: true };
    }
  }));

  const candidates: VideoCandidate[] = [];
  const seen = new Set<string>();
  for (const candidate of [...direct, ...feeds.flatMap((feed) => feed.candidates)]) {
    if (seen.has(candidate.videoId)) continue;
    seen.add(candidate.videoId);
    candidates.push(candidate);
    if (candidates.length >= MAX_CANDIDATES) break;
  }

  // A failed enabled-channel feed must not be silently ignored: its unseen
  // uploads cannot be checked against the parent's restrictions.
  if (feeds.some((feed) => feed.failed)) return unavailable();
  if (candidates.length === 0) {
    return {
      status: 'empty',
      video: null,
      selection: 'none',
      message: 'No approved videos are available. Ask a grown-up to add videos or channels in Video settings.',
    };
  }

  const selectable = currentVideoId && candidates.length > 1
    ? candidates.filter((candidate) => candidate.videoId !== currentVideoId)
    : candidates;
  if (selectable.length === 0) return unavailable();

  let rawDecision: unknown;
  try {
    rawDecision = await dependencies.selectWithAi({
      settings: library.settings,
      candidates: selectable,
      ...(currentVideoId ? { currentVideoId } : {}),
    });
  } catch {
    return unavailable();
  }
  const decision = validateVideoAiDecision(rawDecision, selectable);
  if (!decision) return unavailable();
  if (decision.kind === 'skip') {
    return {
      status: 'skipped',
      video: null,
      selection: 'none',
      message: 'No approved video matches the current grown-up rules right now.',
    };
  }
  return ready(decision.candidate);
}

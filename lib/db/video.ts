import { and, eq } from 'drizzle-orm';
import { ensureManorDb } from '@/lib/db';
import { videoLibrary } from '@/lib/db/schema';
import {
  DEFAULT_VIDEO_SETTINGS,
  normalizeVideoLibraryInput,
  videoLibraryInputSchema,
  videoLibrarySchema,
  type VideoLibrary,
  type VideoLibraryInput,
} from '@/lib/application/video/contracts';

const VIDEO_LIBRARY_ID = 'default';

export class VideoRevisionConflictError extends Error {
  readonly currentRevision: number;

  constructor(currentRevision: number) {
    super('The video library changed in another tab. Reload it before saving.');
    this.name = 'VideoRevisionConflictError';
    this.currentRevision = currentRevision;
  }
}

export function emptyVideoLibrary(): VideoLibrary {
  return {
    revision: 0,
    settings: { ...DEFAULT_VIDEO_SETTINGS },
    entries: [],
    updatedAt: '',
  };
}

function parseStoredLibrary(row: {
  revision: number;
  settingsJson: string;
  entriesJson: string;
  updatedAt: string;
}): VideoLibrary {
  let raw: unknown;
  try {
    raw = {
      revision: row.revision,
      settings: JSON.parse(row.settingsJson) as unknown,
      entries: JSON.parse(row.entriesJson) as unknown,
      updatedAt: row.updatedAt,
    };
  } catch {
    throw new Error('Stored video library is not valid JSON.');
  }
  const parsed = videoLibrarySchema.safeParse(raw);
  if (!parsed.success) throw new Error('Stored video library failed validation.');
  return parsed.data;
}

export async function readVideoLibrary(): Promise<VideoLibrary> {
  const db = await ensureManorDb();
  const [row] = await db.select().from(videoLibrary)
    .where(eq(videoLibrary.id, VIDEO_LIBRARY_ID)).limit(1);
  return row ? parseStoredLibrary(row) : emptyVideoLibrary();
}

export async function saveVideoLibrary(input: VideoLibraryInput): Promise<VideoLibrary> {
  const parsed = videoLibraryInputSchema.parse(input);
  const normalized = normalizeVideoLibraryInput(parsed);
  const db = await ensureManorDb();
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(videoLibrary)
      .where(eq(videoLibrary.id, VIDEO_LIBRARY_ID)).limit(1);
    const currentRevision = current?.revision ?? 0;
    if (currentRevision !== normalized.revision) {
      throw new VideoRevisionConflictError(currentRevision);
    }
    const next: VideoLibrary = {
      ...normalized,
      revision: currentRevision + 1,
      updatedAt: new Date().toISOString(),
    };
    const values = {
      id: VIDEO_LIBRARY_ID,
      revision: next.revision,
      settingsJson: JSON.stringify(next.settings),
      entriesJson: JSON.stringify(next.entries),
      updatedAt: next.updatedAt,
    };
    if (!current) {
      const inserted = await tx.insert(videoLibrary).values(values)
        .onConflictDoNothing()
        .returning({ revision: videoLibrary.revision });
      if (inserted.length !== 1) {
        const [latest] = await tx.select({ revision: videoLibrary.revision }).from(videoLibrary)
          .where(eq(videoLibrary.id, VIDEO_LIBRARY_ID)).limit(1);
        throw new VideoRevisionConflictError(latest?.revision ?? 1);
      }
    } else {
      const updated = await tx.update(videoLibrary).set(values)
        .where(and(
          eq(videoLibrary.id, VIDEO_LIBRARY_ID),
          eq(videoLibrary.revision, currentRevision),
        ))
        .returning({ revision: videoLibrary.revision });
      if (updated.length !== 1) {
        const [latest] = await tx.select({ revision: videoLibrary.revision }).from(videoLibrary)
          .where(eq(videoLibrary.id, VIDEO_LIBRARY_ID)).limit(1);
        throw new VideoRevisionConflictError(latest?.revision ?? currentRevision + 1);
      }
    }
    return next;
  });
}

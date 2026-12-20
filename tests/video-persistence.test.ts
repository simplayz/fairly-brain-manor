import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { VideoLibraryEntry } from '@/lib/application/video/contracts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manor-video-persistence-'));
process.env.DATABASE_URL = `file:${path.join(dir, 'manor.db')}`;
const {
  emptyVideoLibrary,
  readVideoLibrary,
  saveVideoLibrary,
  VideoRevisionConflictError,
} = await import('@/lib/db/video');
const { ensureManorDb, getLibsqlClient, readManorStateFromDb, writeManorStateToDb } = await import('@/lib/db');
const { videoLibrary } = await import('@/lib/db/schema');
const { DEFAULT_VIDEO_SETTINGS } = await import('@/lib/application/video/contracts');

const VIDEO_ID = 'dQw4w9WgXcQ';
const CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';
const videoEntry = {
  id: '123e4567-e89b-42d3-a456-426614174000',
  kind: 'video' as const,
  url: `https://youtu.be/${VIDEO_ID}`,
  title: 'Gentle animals',
  channelName: 'Known channel',
  description: 'Calm facts',
  enabled: true,
};
const channelEntry = {
  id: '123e4567-e89b-42d3-a456-426614174001',
  kind: 'channel' as const,
  url: `https://www.youtube.com/channel/${CHANNEL_ID}`,
  title: 'Science channel',
  channelName: 'Science',
  description: 'Recent uploads only',
  enabled: true,
};

function input(revision: number, entries: VideoLibraryEntry[] = [videoEntry]) {
  return { revision, settings: { ...DEFAULT_VIDEO_SETTINGS }, entries };
}

beforeEach(async () => {
  const db = await ensureManorDb();
  await db.delete(videoLibrary);
});

afterAll(() => {
  getLibsqlClient().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('parent video library persistence', () => {
  it('starts empty and persists canonical parent CRUD and rules independently', async () => {
    expect(await readVideoLibrary()).toEqual(emptyVideoLibrary());
    const created = await saveVideoLibrary(input(0, [videoEntry, channelEntry]));
    expect(created.revision).toBe(1);
    expect(created.entries[0].url).toBe(`https://www.youtube.com/watch?v=${VIDEO_ID}`);
    expect(created.updatedAt).not.toBe('');

    const updated = await saveVideoLibrary({
      ...input(1, [
        { ...created.entries[0], title: 'Updated title', enabled: false },
        created.entries[1],
      ]),
      settings: { ...DEFAULT_VIDEO_SETTINGS, restrictions: 'Skip all frightening metadata.' },
    });
    expect(updated.revision).toBe(2);
    const removed = await saveVideoLibrary({
      ...input(2, [updated.entries[1]]),
      settings: updated.settings,
    });
    expect(removed.entries).toHaveLength(1);
    expect(removed.entries[0].kind).toBe('channel');

    const stored = await readVideoLibrary();
    expect(stored).toEqual(removed);
    expect(stored.settings.restrictions).toBe('Skip all frightening metadata.');
  });

  it('rejects stale writes without overwriting newer parent rules', async () => {
    const first = await saveVideoLibrary(input(0));
    const newer = await saveVideoLibrary({
      ...input(1),
      settings: { ...DEFAULT_VIDEO_SETTINGS, skillName: 'Newer rules' },
    });
    await expect(saveVideoLibrary({
      ...input(first.revision),
      settings: { ...DEFAULT_VIDEO_SETTINGS, skillName: 'Stale rules' },
    })).rejects.toBeInstanceOf(VideoRevisionConflictError);
    expect(await readVideoLibrary()).toEqual(newer);
  });

  it('allows only one concurrent write at the same revision', async () => {
    const results = await Promise.allSettled([
      saveVideoLibrary(input(0)),
      saveVideoLibrary({ ...input(0), settings: { ...DEFAULT_VIDEO_SETTINGS, skillName: 'Concurrent' } }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await readVideoLibrary()).revision).toBe(1);
  });

  it('survives whole-manor snapshot writes', async () => {
    const saved = await saveVideoLibrary(input(0));
    const manor = await readManorStateFromDb();
    await writeManorStateToDb({ ...manor, manorName: 'Video-safe snapshot' });
    expect(await readVideoLibrary()).toEqual(saved);
  });

  it('fails closed when persisted JSON is corrupted', async () => {
    await saveVideoLibrary(input(0));
    const db = await ensureManorDb();
    await db.update(videoLibrary).set({ entriesJson: '{broken' }).where(eq(videoLibrary.id, 'default'));
    await expect(readVideoLibrary()).rejects.toThrow('not valid JSON');
  });
});

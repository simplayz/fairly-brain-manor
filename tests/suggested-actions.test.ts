import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import { applySuggestedAction, taskSuggestionDone, noteSuggestionDone } from '@/lib/application/actions/suggestions';
import type { ManorState } from '@/lib/types';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manor-actions-'));
process.env.DATABASE_URL = `file:${path.join(dir, 'manor.db')}`;
const { readManorStateFromDb, writeManorStateToDb, getLibsqlClient } = await import('@/lib/db');
afterAll(() => { getLibsqlClient().close(); fs.rmSync(dir, { recursive: true, force: true }); });
const taskId = 'task-12345678-1234-4234-8234-123456789abc';
const otherTaskId = 'task-12345678-1234-4234-8234-123456789abd';
const noteId = 'note-12345678-1234-4234-8234-123456789abc';
const when = '2026-12-16T00:00:00.000Z';
function sample(state: ManorState = structuredClone(DEFAULT_MANOR_STATE)): ManorState {
  return { ...state, chatHistory: [{ id: 'message-1', role: 'assistant', content: 'Review these', timestamp: when,
    suggestedTasks: [{ title: 'Plan next week', priority: 'high', roomId: 'library', accepted: false }, { title: 'Plan next week', priority: 'high', roomId: 'library', accepted: false }],
    suggestedNote: { title: 'Plan', content: '<script>no execution</script>', roomId: 'library', accepted: false },
  }] };
}

describe('suggestion action receipts', () => {
  it('applies a task once, keeps independent identical suggestions distinct, and preserves receipt after deletion', () => {
    const original = sample();
    const action = { type: 'task' as const, messageId: 'message-1', index: 0 };
    const once = applySuggestedAction(original, action, taskId, when);
    expect(once.chatHistory[0].suggestedTasks?.[0].accepted).toBe(true);
    expect(once.rooms.find((room) => room.id === 'library')?.tasks.filter((task) => task.id === taskId)).toHaveLength(1);
    expect(applySuggestedAction(once, action, otherTaskId, when)).toBe(once);
    const twice = applySuggestedAction(once, { ...action, index: 1 }, otherTaskId, when);
    expect(twice.rooms.find((room) => room.id === 'library')?.tasks.filter((task) => task.title === 'Plan next week')).toHaveLength(2);
    const deleted = { ...once, rooms: once.rooms.map((room) => ({ ...room, tasks: room.tasks.filter((task) => task.id !== taskId) })) };
    expect(applySuggestedAction(deleted, action, otherTaskId, when)).toBe(deleted);
    expect(original.chatHistory[0].suggestedTasks?.[0].accepted).toBe(false);
  });

  it('adds a note and receipt in one update and rejects invalid, unknown or non-assistant actions', () => {
    const original = sample();
    const action = { type: 'note' as const, messageId: 'message-1' };
    const once = applySuggestedAction(original, action, noteId, when);
    expect(once.chatHistory[0].suggestedNote?.accepted).toBe(true);
    expect(once.rooms.find((room) => room.id === 'library')?.notes.find((note) => note.id === noteId)?.content).toBe('<script>no execution</script>');
    expect(applySuggestedAction(once, action, 'note-12345678-1234-4234-8234-123456789abd', when)).toBe(once);
    expect(applySuggestedAction(original, { type: 'task', messageId: 'message-1', index: 100 }, taskId, when)).toBe(original);
    expect(applySuggestedAction(original, action, 'bad-id', when)).toBe(original);
    expect(applySuggestedAction(original, { type: 'delete', messageId: 'message-1' } as never, noteId, when)).toBe(original);
    const user = { ...original, chatHistory: [{ ...original.chatHistory[0], role: 'user' as const }] };
    expect(applySuggestedAction(user, action, noteId, when)).toBe(user);
    const missing = sample(); missing.chatHistory[0].suggestedNote!.roomId = 'missing';
    expect(applySuggestedAction(missing, action, noteId, when)).toBe(missing);
    const invalid = sample(); invalid.chatHistory[0].suggestedNote!.title = ' '.repeat(2);
    expect(applySuggestedAction(invalid, action, noteId, when)).toBe(invalid);
  });

  it('handles legacy receipts conservatively using exact same-room content, not title elsewhere', () => {
    const state = sample();
    const task = { title: 'Existing', roomId: 'library', priority: 'high' as const };
    const note = { title: 'Existing', roomId: 'library', content: 'Body' };
    state.rooms.find((room) => room.id === 'parlor')!.tasks.push({ id: 'elsewhere', title: 'Existing', priority: 'high', completed: false });
    expect(taskSuggestionDone(state, task)).toBe(false);
    state.rooms.find((room) => room.id === 'library')!.tasks.push({ id: 'same', title: 'Existing', priority: 'high', completed: false });
    state.rooms.find((room) => room.id === 'library')!.notes.push({ id: 'same-note', title: 'Existing', content: 'Body', tags: [], pinned: false, updatedAt: when });
    expect(taskSuggestionDone(state, task)).toBe(true);
    expect(taskSuggestionDone(state, { ...task, accepted: false })).toBe(false);
    expect(noteSuggestionDone(state, note)).toBe(true);
    expect(noteSuggestionDone(state, { ...note, content: 'Different' })).toBe(false);
  });

  it('round-trips receipt and action atomically and rejects stale snapshot retries', async () => {
    const initial = sample(await readManorStateFromDb());
    await writeManorStateToDb(initial);
    const base = await readManorStateFromDb();
    const applied = applySuggestedAction(base, { type: 'task', messageId: 'message-1', index: 0 }, taskId, when);
    await writeManorStateToDb(applied);
    await expect(writeManorStateToDb(applied)).rejects.toMatchObject({ name: 'RevisionConflictError' });
    const reloaded = await readManorStateFromDb();
    expect(reloaded.chatHistory[0].suggestedTasks?.[0].accepted).toBe(true);
    expect(reloaded.rooms.find((room) => room.id === 'library')?.tasks.filter((task) => task.id === taskId)).toHaveLength(1);
    expect(applySuggestedAction(reloaded, { type: 'task', messageId: 'message-1', index: 0 }, otherTaskId, when)).toBe(reloaded);
  });
});

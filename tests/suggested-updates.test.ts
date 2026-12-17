import { describe, expect, it } from 'vitest';
import {
  applySuggestedUpdate,
  parseSuggestedNoteUpdate,
  parseSuggestedTaskUpdate,
} from '@/lib/application/actions/suggestions';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import type { ManorState } from '@/lib/types';

const when = '2026-12-17T00:00:00.000Z';

function sample(): ManorState {
  const state = structuredClone(DEFAULT_MANOR_STATE);
  const library = state.rooms.find((room) => room.id === 'library');
  if (!library) throw new Error('library room required');
  library.tasks.push({ id: 'task-existing', title: 'Slice2 weekly plan', priority: 'medium', completed: false });
  library.tasks.push({ id: 'task-duplicate', title: 'Ambiguous plan', priority: 'low', completed: false });
  library.tasks.push({ id: 'task-duplicate-2', title: 'Ambiguous plan', priority: 'high', completed: false });
  library.notes.push({ id: 'note-existing', title: 'Slice2 focus note', content: 'Old content', tags: [], pinned: false, updatedAt: when });
  state.chatHistory = [
    {
      id: 'message-1',
      role: 'assistant',
      content: 'Suggested edits:',
      timestamp: when,
      suggestedTaskUpdates: [
        { roomId: 'library', title: 'Slice2 weekly plan', newTitle: 'Weekly plan v2', priority: 'high', accepted: false },
        { roomId: 'library', title: 'Ambiguous plan', priority: 'low', accepted: false },
        { roomId: 'library', title: 'No such task', newTitle: 'x', accepted: false },
        { roomId: 'library', title: 'Slice2 weekly plan', accepted: false },
      ],
      suggestedNoteUpdates: [
        { roomId: 'library', title: 'Slice2 focus note', content: 'New content', accepted: false },
        { roomId: 'library', title: 'Slice2 focus note', newTitle: 'Focus note v2', accepted: false },
      ],
    },
  ];
  return state;
}

describe('suggested task/note update parsing', () => {
  it('requires at least one real change', () => {
    expect(parseSuggestedTaskUpdate({ roomId: 'library', title: 'x' }).success).toBe(false);
    expect(parseSuggestedTaskUpdate({ roomId: 'library', title: 'x', priority: 'urgent' }).success).toBe(false);
    expect(parseSuggestedTaskUpdate({ roomId: 'library', title: 'x', newTitle: 'y' }).success).toBe(true);
    expect(parseSuggestedTaskUpdate({ roomId: 'library', title: 'x', priority: 'low' }).success).toBe(true);
    expect(parseSuggestedNoteUpdate({ roomId: 'library', title: 'x' }).success).toBe(false);
    expect(parseSuggestedNoteUpdate({ roomId: 'library', title: 'x', content: '' }).success).toBe(true);
    expect(parseSuggestedNoteUpdate(null).success).toBe(false);
  });
});

describe('applySuggestedUpdate (reviewed, target-matched edits)', () => {
  it('applies a task title+priority edit once and writes the receipt', () => {
    const original = sample();
    const action = { type: 'taskUpdate' as const, messageId: 'message-1', index: 0 };
    const next = applySuggestedUpdate(original, action, when);
    const task = next.rooms.find((room) => room.id === 'library')?.tasks.find((entry) => entry.id === 'task-existing');
    expect(task).toMatchObject({ title: 'Weekly plan v2', priority: 'high' });
    expect(next.chatHistory[0].suggestedTaskUpdates?.[0].accepted).toBe(true);
    expect(applySuggestedUpdate(next, action, when)).toBe(next);
    expect(original.rooms.find((room) => room.id === 'library')?.tasks.find((entry) => entry.id === 'task-existing'))
      .toMatchObject({ title: 'Slice2 weekly plan', priority: 'medium' });
  });

  it('applies note title/content edits and stamps updatedAt', () => {
    const original = sample();
    const contentEdit = applySuggestedUpdate(original, { type: 'noteUpdate', messageId: 'message-1', index: 0 }, when);
    const note = contentEdit.rooms.find((room) => room.id === 'library')?.notes.find((entry) => entry.id === 'note-existing');
    expect(note).toMatchObject({ content: 'New content', updatedAt: when });
    expect(contentEdit.chatHistory[0].suggestedNoteUpdates?.[0].accepted).toBe(true);
    const titleEdit = applySuggestedUpdate(contentEdit, { type: 'noteUpdate', messageId: 'message-1', index: 1 }, when);
    const renamed = titleEdit.rooms.find((room) => room.id === 'library')?.notes.find((entry) => entry.id === 'note-existing');
    expect(renamed?.title).toBe('Focus note v2');
    expect(titleEdit.chatHistory[0].suggestedNoteUpdates?.[1].accepted).toBe(true);
  });

  it('no-ops on ambiguous, missing, malformed, accepted or replayed edits', () => {
    const original = sample();
    // Ambiguous: two live tasks share the target title.
    expect(applySuggestedUpdate(original, { type: 'taskUpdate', messageId: 'message-1', index: 1 }, when)).toBe(original);
    // Missing target title.
    expect(applySuggestedUpdate(original, { type: 'taskUpdate', messageId: 'message-1', index: 2 }, when)).toBe(original);
    // Empty-change suggestion never parsed (index 3): no-op.
    expect(applySuggestedUpdate(original, { type: 'taskUpdate', messageId: 'message-1', index: 3 }, when)).toBe(original);
    // Out-of-range / bad message / bad timestamp / bad action type.
    expect(applySuggestedUpdate(original, { type: 'taskUpdate', messageId: 'message-1', index: 99 }, when)).toBe(original);
    expect(applySuggestedUpdate(original, { type: 'taskUpdate', messageId: 'missing', index: 0 }, when)).toBe(original);
    expect(applySuggestedUpdate(original, { type: 'taskUpdate', messageId: 'message-1', index: 0 }, 'not-a-date')).toBe(original);
    expect(applySuggestedUpdate(original, { type: 'delete', messageId: 'message-1', index: 0 } as never, when)).toBe(original);
    const user = { ...original, chatHistory: [{ ...original.chatHistory[0], role: 'user' as const }] };
    expect(applySuggestedUpdate(user, { type: 'taskUpdate', messageId: 'message-1', index: 0 }, when)).toBe(user);
  });
});

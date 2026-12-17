import { z } from 'zod';
import type { ChatMessage, ManorState } from '@/lib/types';

const taskSchema = z.object({ title: z.string().trim().min(1).max(200), priority: z.enum(['low', 'medium', 'high']), roomId: z.string().min(1).max(80), accepted: z.boolean().optional() });
const noteSchema = z.object({ title: z.string().trim().min(1).max(200), content: z.string().max(20_000), roomId: z.string().min(1).max(80), accepted: z.boolean().optional() });
export const parseSuggestedTask = (value: unknown) => taskSchema.safeParse(value);
export const parseSuggestedNote = (value: unknown) => noteSchema.safeParse(value);

/** Legacy suggestions lacked a receipt; only treat an exact match in the target room as already present. */
export function taskSuggestionDone(state: Pick<ManorState, 'rooms'>, task: z.infer<typeof taskSchema>): boolean {
  if (task.accepted !== undefined) return task.accepted;
  return state.rooms.some((room) => room.id === task.roomId && room.tasks.some((existing) => existing.title === task.title && existing.priority === task.priority));
}
export function noteSuggestionDone(state: Pick<ManorState, 'rooms'>, note: z.infer<typeof noteSchema>): boolean {
  if (note.accepted !== undefined) return note.accepted;
  return state.rooms.some((room) => room.id === note.roomId && room.notes.some((existing) => existing.title === note.title && existing.content === note.content));
}

type Action = { type: 'task'; messageId: string; index: number } | { type: 'note'; messageId: string };
/** Pure atomic snapshot update; caller supplies a fresh UUID and timestamp outside React's updater. */
export function applySuggestedAction(state: ManorState, action: Action, entityId: string, timestamp: string): ManorState {
  const message = state.chatHistory.find((entry) => entry.id === action.messageId);
  if (!message || message.role !== 'assistant') return state;
  if (!/^(?:task|note)-[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(entityId) || !Number.isFinite(Date.parse(timestamp))) return state;
  if (state.rooms.some((room) => room.tasks.some((task) => task.id === entityId) || room.notes.some((note) => note.id === entityId))) return state;
  if (action.type === 'task') {
    if (!Number.isInteger(action.index) || action.index < 0 || !Array.isArray(message.suggestedTasks)) return state;
    const parsed = parseSuggestedTask(message.suggestedTasks[action.index]);
    if (!parsed.success || !entityId.startsWith('task-') || taskSuggestionDone(state, parsed.data) || !state.rooms.some((room) => room.id === parsed.data.roomId)) return state;
    const task = parsed.data;
    return {
      ...state,
      rooms: state.rooms.map((room) => room.id === task.roomId ? { ...room, tasks: [{ id: entityId, title: task.title, priority: task.priority, completed: false }, ...room.tasks] } : room),
      chatHistory: state.chatHistory.map((entry) => entry.id === message.id ? { ...entry, suggestedTasks: entry.suggestedTasks!.map((value, i) => i === action.index ? { ...value, accepted: true } : value) } : entry),
    };
  }
  if (action.type !== 'note') return state;
  const parsed = parseSuggestedNote(message.suggestedNote);
  if (!parsed.success || !entityId.startsWith('note-') || noteSuggestionDone(state, parsed.data) || !state.rooms.some((room) => room.id === parsed.data.roomId)) return state;
  const note = parsed.data;
  return {
    ...state,
    rooms: state.rooms.map((room) => room.id === note.roomId ? { ...room, notes: [{ id: entityId, title: note.title, content: note.content, tags: ['agent'], pinned: false, updatedAt: timestamp }, ...room.notes] } : room),
    chatHistory: state.chatHistory.map((entry): ChatMessage => entry.id === message.id ? { ...entry, suggestedNote: { ...entry.suggestedNote!, accepted: true } } : entry),
  };
}

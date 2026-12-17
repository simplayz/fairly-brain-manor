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

const taskUpdateSchema = z.object({ roomId: z.string().min(1).max(80), title: z.string().trim().min(1).max(200), newTitle: z.string().trim().min(1).max(200).optional(), priority: z.enum(['low', 'medium', 'high']).optional(), accepted: z.boolean().optional() }).refine((value) => value.newTitle !== undefined || value.priority !== undefined, { message: 'Update must change at least one field' });
const noteUpdateSchema = z.object({ roomId: z.string().min(1).max(80), title: z.string().trim().min(1).max(200), newTitle: z.string().trim().min(1).max(200).optional(), content: z.string().max(20_000).optional(), accepted: z.boolean().optional() }).refine((value) => value.newTitle !== undefined || value.content !== undefined, { message: 'Update must change at least one field' });
export const parseSuggestedTaskUpdate = (value: unknown) => taskUpdateSchema.safeParse(value);
export const parseSuggestedNoteUpdate = (value: unknown) => noteUpdateSchema.safeParse(value);

type UpdateAction = { type: 'taskUpdate'; messageId: string; index: number } | { type: 'noteUpdate'; messageId: string; index: number };
/**
 * Applies a reviewed task/note edit (no new entity ids - existing task/note
 * are mutated). No-op unless the target resolves to exactly one live entity,
 * so missing/ambiguous targets never touch data. The receipt flips to
 * `accepted` so replaying the click is idempotent.
 */
export function applySuggestedUpdate(state: ManorState, action: UpdateAction, timestamp: string): ManorState {
  if (!Number.isInteger(action.index) || action.index < 0 || !Number.isFinite(Date.parse(timestamp))) return state;
  const message = state.chatHistory.find((entry) => entry.id === action.messageId);
  if (!message || message.role !== 'assistant') return state;
  if (action.type === 'taskUpdate') {
    const raw = Array.isArray(message.suggestedTaskUpdates) ? message.suggestedTaskUpdates[action.index] : undefined;
    const parsed = parseSuggestedTaskUpdate(raw);
    if (!parsed.success || parsed.data.accepted === true) return state;
    const update = parsed.data;
    const room = state.rooms.find((entry) => entry.id === update.roomId);
    if (!room) return state;
    const targets = room.tasks.filter((task) => task.title === update.title);
    if (targets.length !== 1) return state;
    const target = targets[0];
    return {
      ...state,
      rooms: state.rooms.map((entry) => entry.id === update.roomId ? { ...entry, tasks: entry.tasks.map((task) => task.id === target.id ? { ...task, title: update.newTitle ?? task.title, priority: update.priority ?? task.priority } : task) } : entry),
      chatHistory: state.chatHistory.map((entry) => entry.id === message.id ? { ...entry, suggestedTaskUpdates: entry.suggestedTaskUpdates!.map((value, i) => i === action.index ? { ...value, accepted: true } : value) } : entry),
    };
  }
  if (action.type !== 'noteUpdate') return state;
  const raw = Array.isArray(message.suggestedNoteUpdates) ? message.suggestedNoteUpdates[action.index] : undefined;
  const parsed = parseSuggestedNoteUpdate(raw);
  if (!parsed.success || parsed.data.accepted === true) return state;
  const update = parsed.data;
  const room = state.rooms.find((entry) => entry.id === update.roomId);
  if (!room) return state;
  const targets = room.notes.filter((note) => note.title === update.title);
  if (targets.length !== 1) return state;
  const target = targets[0];
  return {
    ...state,
    rooms: state.rooms.map((entry) => entry.id === update.roomId ? { ...entry, notes: entry.notes.map((note) => note.id === target.id ? { ...note, title: update.newTitle ?? note.title, content: update.content ?? note.content, updatedAt: timestamp } : note) } : entry),
    chatHistory: state.chatHistory.map((entry) => entry.id === message.id ? { ...entry, suggestedNoteUpdates: entry.suggestedNoteUpdates!.map((value, i) => i === action.index ? { ...value, accepted: true } : value) } : entry),
  };
}

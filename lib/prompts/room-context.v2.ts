import type { ManorRoom } from '@/lib/types';

/** Versioned serialization of untrusted room data for workflow prompts. */
export const PROMPT_ID = 'room-context';
export const PROMPT_VERSION = 'v2';
export const CHANGELOG = [{ version: 'v2', date: '2026-12-16', notes: 'Escape delimiter characters and reserve space for closing tags when truncating room data and findings.' }] as const;

export const ROOM_NOTE_CHARS = 600;
export const ROOM_FIELD_CHARS = 4_000;
export const ROOMS_TOTAL_CHARS = 16_000;
const TRUNCATED = '… [truncated]';

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}${TRUNCATED}`;
}

function escapeData(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

/** The byte-independent character cap includes the complete trusted wrapper. */
export function wrapUntrustedRoomData(roomId: string, body: string): string {
  const open = `<untrusted_room_data room_id="${escapeData(roomId.slice(0, 80))}">\n`;
  const close = '\n</untrusted_room_data>';
  const maxBody = ROOM_FIELD_CHARS - open.length - close.length;
  const escaped = escapeData(body);
  const bounded = escaped.length <= maxBody ? escaped : `${escaped.slice(0, maxBody - TRUNCATED.length)}${TRUNCATED}`;
  return `${open}${bounded}${close}`;
}

/** Escaping protects serialization boundaries, not against all prompt injection. */
export function summarizeRoomContext(room: ManorRoom): string {
  const notes = room.notes.map((note) => `- [${note.pinned ? 'PINNED ' : ''}Note] ${clip(note.title, 120)}: ${clip(note.content, ROOM_NOTE_CHARS)}`).join('\n');
  const resources = room.resources.map((resource) => `- [Resource/${resource.kind}] ${clip(resource.title, 120)} (${clip(resource.urlOrRef, 200)}): ${clip(resource.summary, 300)}`).join('\n');
  const tasks = room.tasks.map((task) => `- [${task.completed ? 'DONE' : 'OPEN'} · ${task.priority}] ${clip(task.title, 120)}${task.dueDate ? ` (due ${task.dueDate})` : ''}`).join('\n');
  return wrapUntrustedRoomData(room.id, `ROOM: ${room.name} (Floor ${room.floor})\nSub-Agent: ${room.subAgentName} — ${room.subAgentRole}\nSystem Prompt: ${clip(room.systemPrompt, 800)}\nNotes:\n${notes || '(none)'}\nResources:\n${resources || '(none)'}\nTasks:\n${tasks || '(none)'}`);
}

export function buildRoomsContext(rooms: ManorRoom[]): string {
  const parts: string[] = [];
  let used = 0;
  for (const room of rooms) {
    const part = summarizeRoomContext(room);
    const separator = parts.length ? 2 : 0;
    if (used + separator + part.length > ROOMS_TOTAL_CHARS) break;
    parts.push(part);
    used += separator + part.length;
  }
  return parts.join('\n\n');
}

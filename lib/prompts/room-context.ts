/**
 * Bounded, delimiter-wrapped room context (F-06 budgets, shared by the
 * supervisor route and the F-01 graph node executors).
 *
 * Untrusted-data boundaries: every room's contents are wrapped in
 * <untrusted_room_data> tags and clipped to fixed budgets so saved notes
 * cannot blow the prompt or smuggle instructions past the delimiters.
 */
import type { ManorRoom } from '@/lib/types';

/** Per-field character budgets for room context (F-06: bounded input). */
export const ROOM_NOTE_CHARS = 600;
export const ROOM_FIELD_CHARS = 4_000;
export const ROOMS_TOTAL_CHARS = 16_000;

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}… [truncated]`;
}

/** Bounded, delimiter-wrapped room summary (untrusted data — F-06). */
export function summarizeRoomContext(room: ManorRoom): string {
  const notesText = room.notes
    .map(
      (n) =>
        `- [${n.pinned ? 'PINNED ' : ''}Note] ${clip(n.title, 120)}: ${clip(n.content, ROOM_NOTE_CHARS)}`,
    )
    .join('\n');
  const resText = room.resources
    .map(
      (r) =>
        `- [Resource/${r.kind}] ${clip(r.title, 120)} (${clip(r.urlOrRef, 200)}): ${clip(r.summary, 300)}`,
    )
    .join('\n');
  const taskText = room.tasks
    .map(
      (t) =>
        `- [${t.completed ? 'DONE' : 'OPEN'} · ${t.priority}] ${clip(t.title, 120)}${
          t.dueDate ? ` (due ${t.dueDate})` : ''
        }`,
    )
    .join('\n');
  return clip(
    `<untrusted_room_data room_id="${room.id}">
ROOM: ${room.name} (Floor ${room.floor})
Sub-Agent: ${room.subAgentName} — ${room.subAgentRole}
System Prompt: ${clip(room.systemPrompt, 800)}
Notes:\n${notesText || '(none)'}
Resources:\n${resText || '(none)'}
Tasks:\n${taskText || '(none)'}
</untrusted_room_data>`,
    ROOM_FIELD_CHARS,
  );
}

/** Rooms joined under a hard total budget (F-06: bounded context). */
export function buildRoomsContext(rooms: ManorRoom[]): string {
  const parts: string[] = [];
  let used = 0;
  for (const room of rooms) {
    const part = summarizeRoomContext(room);
    if (used + part.length > ROOMS_TOTAL_CHARS) break;
    parts.push(part);
    used += part.length;
  }
  if (parts.length === 0 && rooms.length > 0) {
    parts.push(summarizeRoomContext(rooms[0]).slice(0, ROOMS_TOTAL_CHARS));
  }
  return parts.join('\n\n');
}

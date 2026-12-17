import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { ManorRoom } from '@/lib/types';

/**
 * Type-erased tool handle: keeps the registry a homogeneous record without
 * losing the concrete (schema-typed) tool objects at runtime.
 */
export interface AnyTool {
  name: string;
  description?: string;
  invoke(input: unknown, config?: unknown): Promise<unknown>;
}

/**
 * Real knowledge tools for workflow nodes (F-01).
 *
 * The review required `tool` nodes to be "backed by real SQLite VFS queries".
 * A `KnowledgeReader` port keeps the application layer storage-agnostic (CCA):
 * `lib/db` implements it with drizzle against `knowledge_notes`,
 * `knowledge_resources` and `room_tasks`; tests supply an in-memory reader.
 */
export interface KnowledgeReader {
  listNotes(roomId: string): Promise<
    { title: string; content: string; pinned: boolean }[]
  >;
  listResources(roomId: string): Promise<
    { title: string; summary: string; urlOrRef: string; kind: string }[]
  >;
  listTasks(
    roomId: string,
    opts?: { openOnly?: boolean },
  ): Promise<{ title: string; priority: string; completed: boolean }[]>;
  searchKnowledge(
    query: string,
    limit?: number,
  ): Promise<{ roomId: string; title: string; excerpt: string }[]>;
}

const CLAMP = 600;

function clamp(text: string, max = CLAMP): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

/**
 * Registry factory: resolves `node.tools` names against the room context.
 * `rooms` supplies sub-agent roles for `route_classifier` (payload data);
 * everything else reads through the `KnowledgeReader` (SQLite-backed).
 */
export function createManorTools(
  reader: KnowledgeReader,
  rooms: ManorRoom[],
): Record<string, AnyTool> {
  const searchRoomNotes = tool(
    async ({ roomId, query }) => {
      const notes = await reader.listNotes(roomId);
      const q = query.toLowerCase();
      const hits = notes.filter(
        (n) =>
          !q ||
          n.title.toLowerCase().includes(q) ||
          n.content.toLowerCase().includes(q),
      );
      if (hits.length === 0) return `No notes matched in room "${roomId}".`;
      return hits
        .slice(0, 5)
        .map((n) => `- ${n.title}${n.pinned ? ' (pinned)' : ''}: ${clamp(n.content)}`)
        .join('\n');
    },
    {
      name: 'search_room_notes',
      description:
        'Search notes in one manor room by substring. Returns up to 5 matching notes with clamped content.',
      schema: z.object({
        roomId: z.string().describe('Room id, e.g. "library"'),
        query: z.string().describe('Substring to search for; empty lists all'),
      }),
    },
  );

  const readResources = tool(
    async ({ roomId }) => {
      const resources = await reader.listResources(roomId);
      if (resources.length === 0) return `Room "${roomId}" has no resources.`;
      return resources
        .slice(0, 6)
        .map(
          (r) =>
            `- [${r.kind}] ${r.title} (${r.urlOrRef}): ${clamp(r.summary, 300)}`,
        )
        .join('\n');
    },
    {
      name: 'read_resources',
      description: 'List saved resources (links, books, snippets) for a room.',
      schema: z.object({ roomId: z.string() }),
    },
  );

  const listTasks = tool(
    async ({ roomId, openOnly }) => {
      const tasks = await reader.listTasks(roomId, { openOnly });
      if (tasks.length === 0) return `No tasks in room "${roomId}".`;
      return tasks
        .slice(0, 8)
        .map(
          (t) =>
            `- [${t.completed ? 'DONE' : 'OPEN'} · ${t.priority}] ${clamp(t.title, 120)}`,
        )
        .join('\n');
    },
    {
      name: 'list_tasks',
      description: 'List tasks for a room, optionally only open ones.',
      schema: z.object({
        roomId: z.string(),
        openOnly: z
          .boolean()
          .optional()
          .describe('When true, exclude completed tasks'),
      }),
    },
  );

  const prioritizeMatrix = tool(
    async ({ roomId }) => {
      const tasks = await reader.listTasks(roomId, { openOnly: true });
      if (tasks.length === 0) return 'No open tasks to prioritize.';
      const rank = { high: 0, medium: 1, low: 2 } as const;
      const sorted = [...tasks].sort(
        (a, b) =>
          (rank[a.priority as keyof typeof rank] ?? 3) -
          (rank[b.priority as keyof typeof rank] ?? 3),
      );
      return sorted
        .slice(0, 8)
        .map((t, i) => `${i + 1}. [${t.priority}] ${clamp(t.title, 120)}`)
        .join('\n');
    },
    {
      name: 'prioritize_matrix',
      description:
        'Return open tasks for a room ordered high → medium → low priority.',
      schema: z.object({ roomId: z.string() }),
    },
  );

  const scanInbox = tool(
    async ({ roomId }) => {
      const resources = await reader.listResources(roomId);
      const recent = resources.slice(0, 6);
      if (recent.length === 0) return `Inbox for "${roomId}" is empty.`;
      return recent
        .map((r) => `- ${r.title} → ${r.urlOrRef}`)
        .join('\n');
    },
    {
      name: 'scan_inbox',
      description: 'List the newest captured links/snippets awaiting filing.',
      schema: z.object({ roomId: z.string() }),
    },
  );

  const tagResources = tool(
    async ({ roomId, tag }) => {
      const resources = await reader.listResources(roomId);
      const hits = resources.filter((r) =>
        `${r.title} ${r.summary}`.toLowerCase().includes(tag.toLowerCase()),
      );
      if (hits.length === 0) return `No resources match tag "${tag}".`;
      return `Tagged ${hits.length} resource(s) as "${tag}": ${hits
        .map((r) => r.title)
        .join(', ')}`;
    },
    {
      name: 'tag_resources',
      description: 'Match room resources against a proposed filing tag.',
      schema: z.object({ roomId: z.string(), tag: z.string() }),
    },
  );

  const manorIndex = tool(
    async ({ query }) => {
      const hits = await reader.searchKnowledge(query, 6);
      if (hits.length === 0) return `No knowledge matched "${query}".`;
      return hits
        .map((h) => `- [${h.roomId}] ${h.title}: ${clamp(h.excerpt, 300)}`)
        .join('\n');
    },
    {
      name: 'manor_index',
      description:
        'Full-text-ish search across every room\'s notes, resources, and tasks.',
      schema: z.object({ query: z.string() }),
    },
  );

  const routeClassifier = tool(
    async () => {
      if (rooms.length === 0) return 'No rooms registered.';
      return rooms
        .map(
          (r) =>
            `- room "${r.id}" (${r.name}, floor ${r.floor}): sub-agent ${r.subAgentName} specializes in ${r.subAgentRole}`,
        )
        .join('\n');
    },
    {
      name: 'route_classifier',
      description:
        'List manor rooms with their sub-agent roles so the router can classify intent.',
      schema: z.object({}),
    },
  );

  return {
    search_room_notes: searchRoomNotes,
    read_resources: readResources,
    list_tasks: listTasks,
    prioritize_matrix: prioritizeMatrix,
    scan_inbox: scanInbox,
    tag_resources: tagResources,
    manor_index: manorIndex,
    route_classifier: routeClassifier,
    ...(Object.fromEntries(
      rooms.map((r) => [
        `room_info_${r.id}`,
        tool(
          async () =>
            `${r.name} (floor ${r.floor}) — ${r.subAgentName}: ${r.subAgentRole}. Tasks open: ${r.tasks.filter((t) => !t.completed).length}, notes: ${r.notes.length}, resources: ${r.resources.length}.`,
          {
            name: `room_info_${r.id}`,
            description: `Static facts about the room "${r.name}".`,
            schema: z.object({}),
          },
        ),
      ]),
    ) as Record<string, AnyTool>),
  } as unknown as Record<string, AnyTool>;
}

/** Resolve `node.tools` names to tools; unknown names are skipped (logged). */
export function selectTools(
  registry: Record<string, AnyTool>,
  names: string[],
): { selected: AnyTool[]; missing: string[] } {
  const selected: AnyTool[] = [];
  const missing: string[] = [];
  for (const name of names) {
    const t = Object.hasOwn(registry, name) ? registry[name] : undefined;
    if (t) selected.push(t);
    else missing.push(name);
  }
  return { selected, missing };
}

export type ManorToolRegistry = ReturnType<typeof createManorTools>;

import { createHash } from 'node:crypto';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import type { ManorRoom, StateGraphWorkflow } from '@/lib/types';
import type { KnowledgeReader } from '@/lib/application/workflow/tools';
import {
  CHILD_DEFAULT_ROOM_ID,
  CHILD_ROOM_IDS,
  CHILD_SCOPE_VERSION,
  isChildRoomId,
  type ChildRoomId,
} from '@/lib/application/child-scope-contract';

export const CHILD_TOOL_ALLOWLIST = [
  'route_classifier',
  'search_room_notes',
  'read_resources',
  'list_tasks',
] as const;

export class ChildScopeError extends Error {
  constructor() {
    super('The requested child scope is not allowed.');
    this.name = 'ChildScopeError';
  }
}

export interface ChildScope {
  roomId: ChildRoomId;
  room: ManorRoom;
  rooms: ManorRoom[];
  workflow: StateGraphWorkflow;
  reader: KnowledgeReader;
  toolAllowlist: readonly string[];
  scopeVersion: number;
  fingerprint: string;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function assertRoom(roomId: string, expected: ChildRoomId): void {
  if (roomId !== expected || !isChildRoomId(roomId)) throw new ChildScopeError();
}

/**
 * A KnowledgeReader backed only by one cloned, shipped default room. It has
 * no import or call path to manor.db, profile storage, or saved chat history.
 */
export function createDefaultChildKnowledgeReader(room: ManorRoom): KnowledgeReader {
  const expected = room.id as ChildRoomId;
  const snapshot = clone(room);
  return {
    async listNotes(roomId) {
      assertRoom(roomId, expected);
      return clone(snapshot.notes).map(({ title, content, pinned }) => ({
        title,
        content,
        pinned,
      }));
    },
    async listResources(roomId) {
      assertRoom(roomId, expected);
      return clone(snapshot.resources).map(
        ({ title, summary, urlOrRef, kind }) => ({
          title,
          summary,
          urlOrRef,
          kind,
        }),
      );
    },
    async listTasks(roomId, opts) {
      assertRoom(roomId, expected);
      return clone(snapshot.tasks)
        .filter((task) => !opts?.openOnly || !task.completed)
        .map(({ title, priority, completed }) => ({ title, priority, completed }));
    },
    async searchKnowledge(query, limit = 6) {
      // Even the legacy cross-room-shaped port is confined to this one room.
      const q = query.toLowerCase();
      const maximum = Math.max(0, Math.min(6, Math.floor(limit)));
      const hits = [
        ...snapshot.notes.map((note) => ({
          roomId: snapshot.id,
          title: note.title,
          excerpt: note.content,
          haystack: `${note.title}\n${note.content}`,
        })),
        ...snapshot.resources.map((resource) => ({
          roomId: snapshot.id,
          title: resource.title,
          excerpt: resource.summary,
          haystack: `${resource.title}\n${resource.summary}`,
        })),
        ...snapshot.tasks.map((task) => ({
          roomId: snapshot.id,
          title: task.title,
          excerpt: task.title,
          haystack: task.title,
        })),
      ];
      return hits
        .filter((hit) => !q || hit.haystack.toLowerCase().includes(q))
        .slice(0, maximum)
        .map(({ roomId, title, excerpt }) => ({ roomId, title, excerpt }));
    },
  };
}

/** Build the only graph a child run may execute. No client JSON is accepted. */
export function createChildWorkflow(room: ManorRoom): StateGraphWorkflow {
  const roomId = room.id;
  return {
    id: 'wf-child-scoped-pip-v1',
    name: 'Scoped Pip chat',
    description: '',
    stateFields: clone(DEFAULT_MANOR_STATE.workflow.stateFields),
    nodes: [
      {
        id: 'start',
        label: 'START',
        type: 'start',
        description: '',
        systemPrompt: '',
        tools: [],
        x: 0,
        y: 0,
      },
      {
        id: 'router',
        label: 'Pip guide',
        type: 'router',
        roomId,
        description: '',
        systemPrompt: '',
        tools: ['route_classifier'],
        x: 0,
        y: 0,
      },
      {
        id: 'child-room',
        label: room.subAgentName,
        type: 'subagent',
        roomId,
        description: '',
        // This is shipped default room content, not a saved/custom prompt.
        systemPrompt: room.systemPrompt,
        tools: ['search_room_notes', 'read_resources', 'list_tasks'],
        x: 0,
        y: 0,
      },
      {
        id: 'synthesizer',
        label: 'Pip answer',
        type: 'synthesizer',
        roomId,
        description: '',
        systemPrompt: '',
        tools: [],
        x: 0,
        y: 0,
      },
      {
        id: 'end',
        label: 'END',
        type: 'end',
        description: '',
        systemPrompt: '',
        tools: [],
        x: 0,
        y: 0,
      },
    ],
    edges: [
      { id: 'child-start-router', source: 'start', target: 'router' },
      {
        id: 'child-router-room',
        source: 'router',
        target: 'child-room',
        label: 'chat',
        isConditional: true,
      },
      { id: 'child-room-synthesizer', source: 'child-room', target: 'synthesizer' },
      { id: 'child-synthesizer-end', source: 'synthesizer', target: 'end' },
    ],
    updatedAt: '2026-12-18T00:00:00.000Z',
  };
}

export function createChildScope(roomId: string = CHILD_DEFAULT_ROOM_ID): ChildScope {
  if (!isChildRoomId(roomId)) throw new ChildScopeError();
  const source = DEFAULT_MANOR_STATE.rooms.find(
    (room) => room.id === roomId && !room.hidden,
  );
  if (!source || !CHILD_ROOM_IDS.includes(roomId)) throw new ChildScopeError();
  const room = clone(source);
  const workflow = createChildWorkflow(room);
  const toolAllowlist = [...CHILD_TOOL_ALLOWLIST];
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({
      scopeVersion: CHILD_SCOPE_VERSION,
      room,
      workflow,
      toolAllowlist,
    }))
    .digest('hex');
  return {
    roomId,
    room,
    rooms: [room],
    workflow,
    reader: createDefaultChildKnowledgeReader(room),
    toolAllowlist,
    scopeVersion: CHILD_SCOPE_VERSION,
    fingerprint,
  };
}

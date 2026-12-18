import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import type { ChatMessage } from '@/lib/types';
import {
  MAX_CHAT_MESSAGES,
  MAX_ITEMS,
  MAX_ROOMS,
  MAX_WORKFLOW_EDGES,
  MAX_WORKFLOW_NODES,
} from '@/lib/application/dto/schemas';
import {
  MAX_CHAT_STEPS,
  MAX_HITL_OPTIONS,
  MAX_HITL_REQUIRED_INPUTS,
  MAX_NOTES_PER_ROOM,
  MAX_RESOURCES_PER_ROOM,
  MAX_SUGGESTED_NOTE_UPDATES,
  MAX_SUGGESTED_TASKS,
  MAX_SUGGESTED_TASK_UPDATES,
  MAX_TAGS_PER_NOTE,
  MAX_TASKS_PER_ROOM,
  MAX_TOOL_CALLS_PER_STEP,
} from '@/lib/application/dto/manor-state';

export type UnknownRecord = Record<string, unknown>;
export type Path = readonly (string | number)[];
export type Mutator = (payload: UnknownRecord) => void;
export interface InvalidCase {
  name: string;
  mutate: Mutator;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function valueAt(root: UnknownRecord, path: Path): unknown {
  let current: unknown = root;
  for (const segment of path) {
    if (typeof segment === 'number') {
      if (!Array.isArray(current)) throw new Error(`Invalid test array path: ${path.join('.')}`);
      current = current[segment];
    } else {
      if (!isRecord(current)) throw new Error(`Invalid test object path: ${path.join('.')}`);
      current = current[segment];
    }
  }
  return current;
}

export function recordAt(root: UnknownRecord, path: Path): UnknownRecord {
  const value = valueAt(root, path);
  if (!isRecord(value)) throw new Error(`Expected record at ${path.join('.')}`);
  return value;
}

export function arrayAt(root: UnknownRecord, path: Path): unknown[] {
  const value = valueAt(root, path);
  if (!Array.isArray(value)) throw new Error(`Expected array at ${path.join('.')}`);
  return value;
}

export function setAt(root: UnknownRecord, path: Path, value: unknown): void {
  const key = path[path.length - 1];
  const parent = valueAt(root, path.slice(0, -1));
  if (typeof key === 'number') {
    if (!Array.isArray(parent)) throw new Error(`Invalid test array path: ${path.join('.')}`);
    parent[key] = value;
  } else {
    if (!isRecord(parent)) throw new Error(`Invalid test object path: ${path.join('.')}`);
    parent[key] = value;
  }
}

export function deleteAt(root: UnknownRecord, path: Path): void {
  const key = path[path.length - 1];
  const parent = valueAt(root, path.slice(0, -1));
  if (typeof key === 'number') {
    if (!Array.isArray(parent)) throw new Error(`Invalid test array path: ${path.join('.')}`);
    parent.splice(key, 1);
  } else {
    if (!isRecord(parent)) throw new Error(`Invalid test object path: ${path.join('.')}`);
    delete parent[key];
  }
}

const set = (name: string, path: Path, value: unknown): InvalidCase => ({
  name,
  mutate: (payload) => setAt(payload, path, value),
});
const missing = (name: string, path: Path): InvalidCase => ({
  name,
  mutate: (payload) => deleteAt(payload, path),
});
const unknown = (name: string, path: Path): InvalidCase =>
  set(`${name}: unknown key rejected`, [...path, 'futureField'], 'unknown-sentinel');
const duplicate = (name: string, path: Path): InvalidCase => ({
  name,
  mutate: (payload) => {
    const entries = arrayAt(payload, path);
    entries.push(structuredClone(entries[0]));
  },
});

export function validManorPayload(): UnknownRecord {
  const state = structuredClone(DEFAULT_MANOR_STATE);
  const library = state.rooms.find((room) => room.id === 'library');
  if (!library) throw new Error('Default library room required');
  const item = state.items.find((entry) => entry.roomId === 'library') ?? state.items[0];
  item.roomId = library.id;
  item.linkedNoteId = library.notes[0].id;

  const message: ChatMessage = {
    id: 'msg-deep-matrix',
    role: 'assistant',
    content: 'Complete nested compatibility fixture',
    timestamp: '2026-12-18T00:00:00.000Z',
    steps: [{
      nodeId: 'librarian',
      nodeLabel: 'Research Librarian',
      nodeType: 'subagent',
      roomId: library.id,
      roomName: library.name,
      summary: 'Searched notes',
      output: 'Found one note',
      suggestedTasks: [{ title: 'Step task', priority: 'low', roomId: library.id }],
      suggestedNote: { title: 'Step note', content: 'Step content', roomId: library.id },
      durationMs: 12.5,
      toolCalls: [{ name: 'search_room_notes', args: '{"query":"focus"}', result: 'one result' }],
    }],
    visitedRooms: [library.id],
    suggestedTasks: [{ title: 'Suggested task', priority: 'medium', roomId: library.id, accepted: false }],
    suggestedNote: { title: 'Suggested note', content: 'Suggested content', roomId: library.id, accepted: false },
    suggestedTaskUpdates: [{
      roomId: library.id,
      title: library.tasks[0].title,
      newTitle: 'Updated task',
      priority: 'high',
      accepted: false,
    }],
    suggestedNoteUpdates: [{
      roomId: library.id,
      title: library.notes[0].title,
      newTitle: 'Updated note',
      content: 'Updated content',
      accepted: false,
    }],
    hitl: {
      id: 'hitl-deep-matrix',
      title: 'Choose one option',
      reason: 'A choice is required',
      requiredInputs: ['pick one'],
      options: [
        { label: 'One', value: 'one', description: 'First option' },
        { label: 'Two', value: 'two' },
      ],
      approvalLabel: 'Continue',
      targetRoomId: library.id,
      status: 'resolved',
      resolution: 'one',
      kind: 'supervisor',
      threadId: 'deep-validation-thread',
    },
    isIntake: true,
    threadId: 'deep-validation-thread',
  };
  state.chatHistory.push(message);
  return state as unknown as UnknownRecord;
}

export function validAgentPayload(): UnknownRecord {
  const state = structuredClone(DEFAULT_MANOR_STATE);
  return {
    goal: 'Help me choose one next step',
    activeRoomId: 'library',
    allowConfirmedProfile: true,
    allowProfileProposals: false,
    kidMode: true,
    fairy: state.fairy,
    rooms: state.rooms,
    workflow: state.workflow,
    mode: 'hitl_reply',
    threadId: 'deep-validation-thread',
    resume: {
      kind: 'review',
      reply: 'Looks good',
      selectedOption: 'approve',
      action: 'approve',
      note: 'Reviewer note',
    },
    hitlContext: {
      questionTitle: 'Review plan',
      userReply: 'Looks good',
      selectedOption: 'approve',
    },
    image: { dataUrl: 'data:image/png;base64,aGVsbG8=', name: 'drawing.png' },
  } satisfies UnknownRecord;
}

const room = ['rooms', 0] as const;
const note = [...room, 'notes', 0] as const;
const resource = [...room, 'resources', 0] as const;
const task = [...room, 'tasks', 0] as const;
const fairy = ['fairy'] as const;
const workflow = ['workflow'] as const;
const node = [...workflow, 'nodes', 0] as const;
const edge = [...workflow, 'edges', 0] as const;
const message = ['chatHistory', 1] as const;
const step = [...message, 'steps', 0] as const;
const toolCall = [...step, 'toolCalls', 0] as const;
const suggestedTask = [...message, 'suggestedTasks', 0] as const;
const suggestedNote = [...message, 'suggestedNote'] as const;
const taskUpdate = [...message, 'suggestedTaskUpdates', 0] as const;
const noteUpdate = [...message, 'suggestedNoteUpdates', 0] as const;
const hitl = [...message, 'hitl'] as const;
const hitlOption = [...hitl, 'options', 0] as const;

function appendClones(name: string, path: Path, maximum: number, initialize?: Mutator): InvalidCase {
  return {
    name,
    mutate: (payload) => {
      initialize?.(payload);
      const entries = arrayAt(payload, path);
      const template = structuredClone(entries[0]) as UnknownRecord;
      while (entries.length <= maximum) {
        const copy = structuredClone(template);
        if (typeof copy.id === 'string') copy.id = `${copy.id}-extra-${entries.length}`;
        entries.push(copy);
      }
    },
  };
}

const agentTopLevelInvalidCases: InvalidCase[] = [
  set('goal: null', ['goal'], null),
  missing('goal: missing', ['goal']),
  set('goal: wrong type', ['goal'], 7),
  set('goal: blank', ['goal'], '   '),
  set('goal: string bound', ['goal'], 'x'.repeat(4_001)),
  set('activeRoomId: optional is not nullable', ['activeRoomId'], null),
  set('allowConfirmedProfile: wrong type', ['allowConfirmedProfile'], 'true'),
  set('allowProfileProposals: wrong type', ['allowProfileProposals'], 'true'),
  set('kidMode: wrong type', ['kidMode'], 'yes'),
  set('mode: wrong enum', ['mode'], 'root'),
  set('threadId: wrong format', ['threadId'], 'not a thread!'),
  set('threadId: optional is not nullable', ['threadId'], null),
  set('top-level: unknown key rejected', ['futureField'], 'unknown-sentinel'),
  {
    name: 'allowProfileProposals: stable threadId required',
    mutate: (payload) => {
      payload.allowProfileProposals = true;
      delete payload.threadId;
    },
  },
];

/** Nested contracts shared by agent POST and manor PUT, with identical paths. */
export const sharedNestedInvalidCases: InvalidCase[] = [
  set('fairy: null', fairy, null),
  missing('fairy: missing greeting', [...fairy, 'greeting']),
  set('fairy: name bound', [...fairy, 'name'], 'x'.repeat(81)),
  set('fairy: hairStyle enum', [...fairy, 'hairStyle'], 'long'),
  set('fairy: wingStyle enum', [...fairy, 'wingStyle'], 'dragon'),
  set('fairy: wandStyle enum', [...fairy, 'wandStyle'], 'sword'),
  set('fairy: voxelDetail enum', [...fairy, 'voxelDetail'], 'ultra'),
  set('fairy: scale non-finite', [...fairy, 'scale'], Number.NaN),
  set('fairy: hoverSpeed non-finite', [...fairy, 'hoverSpeed'], Number.POSITIVE_INFINITY),
  set('fairy: scale wrong type', [...fairy, 'scale'], '1'),
  set('fairy: sparkleTrail wrong type', [...fairy, 'sparkleTrail'], 'true'),
  set('fairy: customGlbName wrong type', [...fairy, 'customGlbName'], 7),
  set('fairy: customGlbName bound', [...fairy, 'customGlbName'], 'x'.repeat(256)),
  unknown('fairy', fairy),

  set('room: null', [...room.slice(0, -1), 0], null),
  missing('room: missing notes', [...room, 'notes']),
  set('room: notes null', [...room, 'notes'], null),
  set('room: notes wrong type', [...room, 'notes'], {}),
  missing('room: missing resources', [...room, 'resources']),
  set('room: tasks null', [...room, 'tasks'], null),
  set('room: floor enum', [...room, 'floor'], 4),
  set('room: floorMaterial enum', [...room, 'floorMaterial'], 'marble'),
  set('room: lampIntensity non-finite', [...room, 'lampIntensity'], Number.NaN),
  set('room: wallColor wrong type', [...room, 'wallColor'], 7),
  set('room: systemPrompt bound', [...room, 'systemPrompt'], 'x'.repeat(40_001)),
  unknown('room', room),
  set('room bounds: null', [...room, 'bounds'], null),
  missing('room bounds: missing width', [...room, 'bounds', 'width']),
  set('room bounds: non-finite cx', [...room, 'bounds', 'cx'], Number.POSITIVE_INFINITY),
  set('room bounds: width wrong type', [...room, 'bounds', 'width'], '5'),
  unknown('room bounds', [...room, 'bounds']),
  duplicate('room: duplicate ID', ['rooms']),
  {
    name: 'room: collection bound',
    mutate: (payload) => {
      const rooms = arrayAt(payload, ['rooms']);
      const template = { ...structuredClone(recordAt(payload, room)), notes: [], resources: [], tasks: [] };
      while (rooms.length <= MAX_ROOMS) {
        rooms.push({ ...structuredClone(template), id: `extra-room-${rooms.length}` });
      }
    },
  },

  set('note: null', note, null),
  missing('note: missing tags', [...note, 'tags']),
  missing('note: missing updatedAt', [...note, 'updatedAt']),
  set('note: pinned wrong type', [...note, 'pinned'], 'false'),
  set('note: title bound', [...note, 'title'], 'x'.repeat(201)),
  set('note: content bound', [...note, 'content'], 'x'.repeat(100_001)),
  set('note: tag bound', [...note, 'tags', 0], 'x'.repeat(121)),
  set('note: tags collection bound', [...note, 'tags'], Array.from({ length: MAX_TAGS_PER_NOTE + 1 }, () => 'tag')),
  unknown('note', note),
  duplicate('note: duplicate ID', [...room, 'notes']),
  appendClones('note: collection bound', [...room, 'notes'], MAX_NOTES_PER_ROOM),

  set('resource: null', resource, null),
  set('resource: kind enum', [...resource, 'kind'], 'video'),
  missing('resource: missing urlOrRef', [...resource, 'urlOrRef']),
  set('resource: summary wrong type', [...resource, 'summary'], 7),
  set('resource: urlOrRef bound', [...resource, 'urlOrRef'], 'x'.repeat(4_001)),
  unknown('resource', resource),
  duplicate('resource: duplicate ID', [...room, 'resources']),
  appendClones('resource: collection bound', [...room, 'resources'], MAX_RESOURCES_PER_ROOM),

  set('task: null', task, null),
  missing('task: missing completed', [...task, 'completed']),
  set('task: priority enum', [...task, 'priority'], 'urgent'),
  set('task: dueDate optional is not nullable', [...task, 'dueDate'], null),
  set('task: title bound', [...task, 'title'], 'x'.repeat(201)),
  unknown('task', task),
  duplicate('task: duplicate ID', [...room, 'tasks']),
  appendClones('task: collection bound', [...room, 'tasks'], MAX_TASKS_PER_ROOM),

  set('workflow: null', workflow, null),
  missing('workflow: missing stateFields', [...workflow, 'stateFields']),
  missing('workflow: missing updatedAt', [...workflow, 'updatedAt']),
  unknown('workflow', workflow),
  set('state field: null', [...workflow, 'stateFields', 0], null),
  missing('state field: missing reducer', [...workflow, 'stateFields', 0, 'reducer']),
  set('state field: name bound', [...workflow, 'stateFields', 0, 'name'], 'x'.repeat(81)),
  unknown('state field', [...workflow, 'stateFields', 0]),
  appendClones('state field: collection bound', [...workflow, 'stateFields'], 100),
  set('workflow nodes: null', [...workflow, 'nodes'], null),
  set('workflow nodes: empty', [...workflow, 'nodes'], []),
  set('workflow node: null (reviewed regression)', [...workflow, 'nodes'], [null]),
  missing('workflow node: missing tools', [...node, 'tools']),
  set('workflow node: type enum', [...node, 'type'], 'warp_drive'),
  set('workflow node: x non-finite', [...node, 'x'], Number.NaN),
  set('workflow node: y non-finite', [...node, 'y'], Number.POSITIVE_INFINITY),
  set('workflow node: roomId optional is not nullable', [...node, 'roomId'], null),
  set('workflow node: tool empty', [...node, 'tools', 0], ''),
  set('workflow node: tools collection bound', [...node, 'tools'], Array.from({ length: 51 }, (_, i) => `tool-${i}`)),
  unknown('workflow node', node),
  duplicate('workflow node: duplicate ID', [...workflow, 'nodes']),
  set('workflow node: dangling room reference', [...workflow, 'nodes', 1, 'roomId'], 'missing-room'),
  {
    name: 'workflow nodes: collection bound',
    mutate: (payload) => {
      const nodes = arrayAt(payload, [...workflow, 'nodes']);
      const template = { ...structuredClone(recordAt(payload, node)), type: 'end' };
      while (nodes.length <= MAX_WORKFLOW_NODES) {
        nodes.push({ ...structuredClone(template), id: `extra-node-${nodes.length}` });
      }
    },
  },
  set('workflow edges: null', [...workflow, 'edges'], null),
  set('workflow edge: null', [...workflow, 'edges', 0], null),
  missing('workflow edge: missing source', [...edge, 'source']),
  set('workflow edge: dangling source', [...edge, 'source'], 'missing-node'),
  set('workflow edge: dangling target', [...edge, 'target'], 'missing-node'),
  set('workflow edge: isConditional wrong type', [...edge, 'isConditional'], 'yes'),
  set('workflow edge: label optional is not nullable', [...edge, 'label'], null),
  unknown('workflow edge', edge),
  duplicate('workflow edge: duplicate ID', [...workflow, 'edges']),
  {
    name: 'workflow edges: collection bound',
    mutate: (payload) => {
      const edges = arrayAt(payload, [...workflow, 'edges']);
      while (edges.length <= MAX_WORKFLOW_EDGES) {
        edges.push({ id: `extra-edge-${edges.length}`, source: 'start', target: 'router' });
      }
    },
  },
];

const agentSpecificInvalidCases: InvalidCase[] = [
  set('resume: optional is not nullable', ['resume'], null),
  set('resume: kind enum', ['resume', 'kind'], 'other'),
  set('resume: action enum', ['resume', 'action'], 'maybe'),
  set('resume: reply bound', ['resume', 'reply'], 'x'.repeat(4_001)),
  set('resume: selectedOption optional is not nullable', ['resume', 'selectedOption'], null),
  unknown('resume', ['resume']),
  set('hitlContext: optional is not nullable', ['hitlContext'], null),
  missing('hitlContext: missing questionTitle', ['hitlContext', 'questionTitle']),
  set('hitlContext: userReply optional is not nullable', ['hitlContext', 'userReply'], null),
  unknown('hitlContext', ['hitlContext']),
  set('image: wrong type', ['image'], 7),
  set('image: dataUrl format', ['image', 'dataUrl'], 'data:text/plain;base64,aGVsbG8='),
  missing('image: missing name', ['image', 'name']),
  unknown('image', ['image']),
];

export const agentInvalidCases: InvalidCase[] = [
  ...agentTopLevelInvalidCases,
  ...sharedNestedInvalidCases,
  ...agentSpecificInvalidCases,
];

/** Bounds that cannot be exceeded while remaining below the whole-POST cap. */
export const agentDirectOnlyInvalidCases: InvalidCase[] = [
  set('image: dataUrl bound (transport cap dominates at route)', ['image', 'dataUrl'], `data:image/png;base64,${'x'.repeat(2_000_000)}`),
];

const item = ['items', 0] as const;

export const manorInvalidCases: InvalidCase[] = [
  set('manor version: null', ['version'], null),
  set('manor version: non-integer', ['version'], 1.5),
  set('manor version: lower bound', ['version'], 0),
  set('manor revision: negative bound', ['revision'], -1),
  set('manor revision: non-integer', ['revision'], 1.5),
  set('manor revision: upper bound', ['revision'], 1_000_000_001),
  set('manor roofColor: optional is not nullable', ['roofColor'], null),
  set('manor themeId: optional is not nullable', ['themeId'], null),
  set('manor enableFloor3: wrong type', ['enableFloor3'], 'false'),
  set('manor items: null', ['items'], null),
  missing('manor items: missing', ['items']),
  set('manor chatHistory: null', ['chatHistory'], null),
  missing('manor chatHistory: missing', ['chatHistory']),
  unknown('manor', []),

  ...sharedNestedInvalidCases,

  set('item: null', item, null),
  missing('item: missing roomId', [...item, 'roomId']),
  set('item: type enum', [...item, 'type'], 'warp_drive'),
  set('item: x non-finite', [...item, 'x'], Number.NaN),
  set('item: z non-finite', [...item, 'z'], Number.POSITIVE_INFINITY),
  set('item: rotationY wrong type', [...item, 'rotationY'], '1'),
  set('item: scale non-finite', [...item, 'scale'], Number.NaN),
  set('item: linkedNoteId optional is not nullable', [...item, 'linkedNoteId'], null),
  set('item: dangling room reference', [...item, 'roomId'], 'missing-room'),
  set('item: dangling note reference', [...item, 'linkedNoteId'], 'missing-note'),
  set('item: label bound', [...item, 'label'], 'x'.repeat(201)),
  unknown('item', item),
  duplicate('item: duplicate ID', ['items']),
  appendClones('item: collection bound', ['items'], MAX_ITEMS),

  set('chat message: null', message, null),
  missing('chat message: missing timestamp', [...message, 'timestamp']),
  set('chat message: role enum', [...message, 'role'], 'system'),
  set('chat message: content bound', [...message, 'content'], 'x'.repeat(100_001)),
  set('chat message: threadId optional is not nullable', [...message, 'threadId'], null),
  set('chat message: threadId format', [...message, 'threadId'], 'bad thread!'),
  set('chat message: isIntake wrong type', [...message, 'isIntake'], 'true'),
  set('chat message: steps optional is not nullable', [...message, 'steps'], null),
  set('chat message: visitedRooms optional is not nullable', [...message, 'visitedRooms'], null),
  set('chat message: suggestedTasks optional is not nullable', [...message, 'suggestedTasks'], null),
  set('chat message: suggestedNote optional is not nullable', [...message, 'suggestedNote'], null),
  set('chat message: hitl optional is not nullable', [...message, 'hitl'], null),
  unknown('chat message', message),
  duplicate('chat message: duplicate ID', ['chatHistory']),
  appendClones('chat message: collection bound', ['chatHistory'], MAX_CHAT_MESSAGES),
  set('visited room: wrong type', [...message, 'visitedRooms', 0], 7),
  set('visited rooms: collection bound', [...message, 'visitedRooms'], Array.from({ length: MAX_ROOMS + 1 }, (_, i) => `room-${i}`)),

  set('run step: null', step, null),
  missing('run step: missing durationMs', [...step, 'durationMs']),
  set('run step: nodeType enum', [...step, 'nodeType'], 'warp_drive'),
  set('run step: durationMs non-finite', [...step, 'durationMs'], Number.NaN),
  set('run step: durationMs lower bound', [...step, 'durationMs'], -1),
  set('run step: output wrong type', [...step, 'output'], 7),
  set('run step: roomId optional is not nullable', [...step, 'roomId'], null),
  set('run step: roomName optional is not nullable', [...step, 'roomName'], null),
  set('run step: toolCalls optional is not nullable', [...step, 'toolCalls'], null),
  set('run step: suggestedTasks optional is not nullable', [...step, 'suggestedTasks'], null),
  set('run step: suggestedNote optional is not nullable', [...step, 'suggestedNote'], null),
  unknown('run step', step),
  appendClones('run step: collection bound', [...message, 'steps'], MAX_CHAT_STEPS),

  set('tool call: null', toolCall, null),
  missing('tool call: missing args', [...toolCall, 'args']),
  set('tool call: result wrong type', [...toolCall, 'result'], 7),
  set('tool call: empty name', [...toolCall, 'name'], ''),
  set('tool call: args bound', [...toolCall, 'args'], 'x'.repeat(401)),
  set('tool call: result bound', [...toolCall, 'result'], 'x'.repeat(501)),
  unknown('tool call', toolCall),
  appendClones('tool call: collection bound', [...step, 'toolCalls'], MAX_TOOL_CALLS_PER_STEP),

  set('suggested task: null', suggestedTask, null),
  missing('suggested task: missing priority', [...suggestedTask, 'priority']),
  set('suggested task: priority enum', [...suggestedTask, 'priority'], 'urgent'),
  set('suggested task: blank title', [...suggestedTask, 'title'], '   '),
  set('suggested task: roomId wrong type', [...suggestedTask, 'roomId'], 7),
  set('suggested task: accepted optional is not nullable', [...suggestedTask, 'accepted'], null),
  set('suggested task: accepted wrong type', [...suggestedTask, 'accepted'], 'false'),
  unknown('suggested task', suggestedTask),
  appendClones('suggested task: collection bound', [...message, 'suggestedTasks'], MAX_SUGGESTED_TASKS),

  set('suggested note: null', suggestedNote, null),
  missing('suggested note: missing content', [...suggestedNote, 'content']),
  set('suggested note: content wrong type', [...suggestedNote, 'content'], 7),
  set('suggested note: blank title', [...suggestedNote, 'title'], '   '),
  set('suggested note: content bound', [...suggestedNote, 'content'], 'x'.repeat(20_001)),
  set('suggested note: accepted wrong type', [...suggestedNote, 'accepted'], 'false'),
  unknown('suggested note', suggestedNote),

  set('task update: null', taskUpdate, null),
  missing('task update: missing title', [...taskUpdate, 'title']),
  set('task update: priority enum', [...taskUpdate, 'priority'], 'urgent'),
  set('task update: newTitle optional is not nullable', [...taskUpdate, 'newTitle'], null),
  set('task update: blank newTitle', [...taskUpdate, 'newTitle'], '   '),
  set('task update: accepted wrong type', [...taskUpdate, 'accepted'], 'false'),
  unknown('task update', taskUpdate),
  appendClones('task update: collection bound', [...message, 'suggestedTaskUpdates'], MAX_SUGGESTED_TASK_UPDATES),

  set('note update: null', noteUpdate, null),
  missing('note update: missing title', [...noteUpdate, 'title']),
  set('note update: newTitle optional is not nullable', [...noteUpdate, 'newTitle'], null),
  set('note update: content optional is not nullable', [...noteUpdate, 'content'], null),
  set('note update: content bound', [...noteUpdate, 'content'], 'x'.repeat(20_001)),
  set('note update: accepted wrong type', [...noteUpdate, 'accepted'], 'false'),
  unknown('note update', noteUpdate),
  appendClones('note update: collection bound', [...message, 'suggestedNoteUpdates'], MAX_SUGGESTED_NOTE_UPDATES),

  set('HITL: null', hitl, null),
  missing('HITL: missing id', [...hitl, 'id']),
  set('HITL: blank title', [...hitl, 'title'], '   '),
  set('HITL: reason wrong type', [...hitl, 'reason'], 7),
  set('HITL: requiredInputs null', [...hitl, 'requiredInputs'], null),
  set('HITL: required input wrong type', [...hitl, 'requiredInputs', 0], 7),
  set('HITL: requiredInputs bound', [...hitl, 'requiredInputs'], Array.from({ length: MAX_HITL_REQUIRED_INPUTS + 1 }, (_, i) => `input-${i}`)),
  set('HITL: options null', [...hitl, 'options'], null),
  set('HITL: options bound', [...hitl, 'options'], Array.from({ length: MAX_HITL_OPTIONS + 1 }, (_, i) => ({ label: `Option ${i}`, value: `option-${i}` }))),
  set('HITL: status enum', [...hitl, 'status'], 'unknown'),
  set('HITL: kind enum', [...hitl, 'kind'], 'other'),
  set('HITL: approvalLabel optional is not nullable', [...hitl, 'approvalLabel'], null),
  set('HITL: targetRoomId optional is not nullable', [...hitl, 'targetRoomId'], null),
  set('HITL: resolution optional is not nullable', [...hitl, 'resolution'], null),
  set('HITL: threadId format', [...hitl, 'threadId'], 'bad thread!'),
  unknown('HITL', hitl),
  set('HITL option: null', hitlOption, null),
  missing('HITL option: missing value', [...hitlOption, 'value']),
  set('HITL option: blank label', [...hitlOption, 'label'], '   '),
  set('HITL option: description optional is not nullable', [...hitlOption, 'description'], null),
  unknown('HITL option', hitlOption),
];

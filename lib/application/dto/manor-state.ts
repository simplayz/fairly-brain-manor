/**
 * Deep, side-effect-free runtime contracts for persisted manor data and the
 * workflow/room snapshots accepted by the agent route.
 *
 * Every object is strict: an additive field must be added to this versioned
 * contract deliberately. In particular, Zod must never silently strip a field
 * that the relational persistence layer would otherwise drop.
 */
import { z } from 'zod';
import type {
  AgentRunStep,
  ChatMessage,
  FairyCustomization,
  HitlRequirement,
  KnowledgeNote,
  KnowledgeResource,
  ManorRoom,
  ManorState,
  RoomItem,
  RoomTask,
  StateGraphEdge,
  StateGraphNode,
  StateGraphWorkflow,
} from '@/lib/types';

export const MAX_ROOMS = 200;
export const MAX_ITEMS = 2_000;
export const MAX_CHAT_MESSAGES = 500;
export const MAX_WORKFLOW_NODES = 300;
export const MAX_WORKFLOW_EDGES = 600;

// Collection bounds not previously expressed by the shallow route DTOs. They
// are deliberately above the prompt/reader projection limits: validation must
// not truncate persisted knowledge merely because a prompt displays less.
export const MAX_NOTES_PER_ROOM = 1_000;
export const MAX_RESOURCES_PER_ROOM = 1_000;
export const MAX_TASKS_PER_ROOM = 1_000;
export const MAX_TAGS_PER_NOTE = 100;
export const MAX_CHAT_STEPS = 20;
export const MAX_SUGGESTED_TASKS = 8;
export const MAX_SUGGESTED_TASK_UPDATES = 6;
export const MAX_SUGGESTED_NOTE_UPDATES = 4;
export const MAX_HITL_OPTIONS = 6;
export const MAX_HITL_REQUIRED_INPUTS = 5;
export const MAX_TOOL_CALLS_PER_STEP = 50;

const MAX_TIMESTAMP_CHARS = 40;
const MAX_COLOR_CHARS = 40;
const MAX_NOTE_CONTENT_CHARS = 100_000;
const MAX_RESOURCE_SUMMARY_CHARS = 20_000;
const MAX_SYSTEM_PROMPT_CHARS = 40_000;

const finite = () => z.number().finite();
const timestamp = () => z.string().max(MAX_TIMESTAMP_CHARS);
const identifier = (max = 120) => z.string().min(1).max(max);
const optionalIdentifier = (max = 120) => identifier(max).optional();
const color = () => z.string().max(MAX_COLOR_CHARS);
const priority = z.enum(['low', 'medium', 'high']);
const threadId = z
  .string()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'threadId must be url-safe.');

/** A non-blank string without a transform, so valid input round-trips exactly. */
function nonBlank(max: number) {
  return z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value.trim().length > 0, 'Value must not be blank.');
}

export const graphNodeTypeSchema = z.enum([
  'start',
  'router',
  'subagent',
  'tool',
  'review',
  'synthesizer',
  'end',
]);

export const knowledgeNoteSchema = z.strictObject({
  id: identifier(),
  title: z.string().max(200),
  content: z.string().max(MAX_NOTE_CONTENT_CHARS),
  tags: z.array(z.string().max(120)).max(MAX_TAGS_PER_NOTE),
  pinned: z.boolean(),
  updatedAt: timestamp(),
});

export const knowledgeResourceSchema = z.strictObject({
  id: identifier(),
  title: z.string().max(200),
  kind: z.enum(['link', 'doc', 'snippet', 'book']),
  urlOrRef: z.string().max(4_000),
  summary: z.string().max(MAX_RESOURCE_SUMMARY_CHARS),
});

export const roomTaskSchema = z.strictObject({
  id: identifier(),
  title: z.string().max(200),
  completed: z.boolean(),
  priority,
  dueDate: z.string().max(MAX_TIMESTAMP_CHARS).optional(),
});

export const roomBoundsSchema = z.strictObject({
  cx: finite(),
  cy: finite(),
  cz: finite(),
  width: finite(),
  depth: finite(),
  height: finite(),
});

export const manorRoomSchema = z.strictObject({
  id: identifier(80),
  name: z.string().max(120),
  floor: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  description: z.string().max(4_000),
  bounds: roomBoundsSchema,
  wallColor: color(),
  trimColor: color(),
  rugColor: color(),
  floorMaterial: z.enum(['oak', 'terracotta', 'moss_stone', 'birch', 'slate']),
  lampIntensity: finite(),
  subAgentName: z.string().max(200),
  subAgentRole: z.string().max(4_000),
  systemPrompt: z.string().max(MAX_SYSTEM_PROMPT_CHARS),
  notes: z.array(knowledgeNoteSchema).max(MAX_NOTES_PER_ROOM),
  resources: z.array(knowledgeResourceSchema).max(MAX_RESOURCES_PER_ROOM),
  tasks: z.array(roomTaskSchema).max(MAX_TASKS_PER_ROOM),
  isCustom: z.boolean().optional(),
  hidden: z.boolean().optional(),
});

export const roomItemSchema = z.strictObject({
  id: identifier(80),
  roomId: identifier(80),
  type: z.enum([
    'bookshelf',
    'round_table',
    'worktable',
    'sofa',
    'chair',
    'stool',
    'lantern',
    'floor_lamp',
    'plant_pot',
    'crystal_orb',
    'scroll_rack',
    'tea_table',
    'chest',
    'easel',
    'mushroom_lamp',
    'globe',
  ]),
  label: z.string().max(200),
  x: finite(),
  y: finite(),
  z: finite(),
  rotationY: finite(),
  scale: finite(),
  primaryColor: color(),
  accentColor: color(),
  linkedNoteId: optionalIdentifier(),
});

export const fairyCustomizationSchema = z.strictObject({
  name: z.string().max(80),
  persona: z.string().max(4_000),
  greeting: z.string().max(4_000),
  skinColor: color(),
  hairColor: color(),
  hairStyle: z.enum(['buns', 'bob', 'pixie', 'crown']),
  dressColor: color(),
  accentColor: color(),
  wingColor: color(),
  wingStyle: z.enum(['butterfly', 'moth', 'leaf', 'starlight']),
  wandStyle: z.enum(['star', 'acorn', 'crystal', 'quill']),
  scale: finite(),
  voxelDetail: z.enum(['chunky', 'fine']),
  hoverSpeed: finite(),
  sparkleTrail: z.boolean(),
  customGlbName: z.string().max(255).nullable().optional(),
  pixelizeCustomGlb: z.boolean(),
});

export const workflowStateFieldSchema = z.strictObject({
  name: z.string().min(1).max(80),
  type: z.string().min(1).max(200),
  reducer: z.string().min(1).max(80),
});

export const stateGraphNodeSchema = z.strictObject({
  id: identifier(),
  label: z.string().max(200),
  type: graphNodeTypeSchema,
  roomId: z.string().max(120).optional(),
  description: z.string().max(4_000),
  systemPrompt: z.string().max(MAX_SYSTEM_PROMPT_CHARS),
  tools: z.array(z.string().min(1).max(80)).max(50),
  x: finite(),
  y: finite(),
});

export const stateGraphEdgeSchema = z.strictObject({
  id: identifier(240),
  source: identifier(),
  target: identifier(),
  label: z.string().max(200).optional(),
  isConditional: z.boolean().optional(),
});

const workflowStateFieldsSchema = z.array(workflowStateFieldSchema).max(100);

export const stateGraphWorkflowBaseSchema = z.strictObject({
  id: identifier(),
  name: z.string().max(200),
  description: z.string().max(4_000),
  // Empty metadata arrays were accepted by the legacy manor/agent routes and
  // are not consumed by the compiler. Preserve them on those round-trips;
  // workflowImportSchema below retains F-11's stricter non-empty import rule.
  stateFields: workflowStateFieldsSchema,
  nodes: z.array(stateGraphNodeSchema).min(1).max(MAX_WORKFLOW_NODES),
  edges: z.array(stateGraphEdgeSchema).max(MAX_WORKFLOW_EDGES),
  updatedAt: timestamp(),
});

const suggestedTaskFields = {
  title: nonBlank(200),
  priority,
  roomId: identifier(80),
};
const suggestedNoteFields = {
  title: nonBlank(200),
  content: z.string().max(MAX_RESOURCE_SUMMARY_CHARS),
  roomId: identifier(80),
};

export const agentStepSuggestedTaskSchema = z.strictObject(suggestedTaskFields);
export const agentStepSuggestedNoteSchema = z.strictObject(suggestedNoteFields);
export const chatSuggestedTaskSchema = z.strictObject({
  ...suggestedTaskFields,
  accepted: z.boolean().optional(),
});
export const chatSuggestedNoteSchema = z.strictObject({
  ...suggestedNoteFields,
  accepted: z.boolean().optional(),
});

const taskUpdateFields = {
  roomId: identifier(80),
  title: nonBlank(200),
  newTitle: nonBlank(200).optional(),
  priority: priority.optional(),
};
const noteUpdateFields = {
  roomId: identifier(80),
  title: nonBlank(200),
  newTitle: nonBlank(200).optional(),
  content: z.string().max(MAX_RESOURCE_SUMMARY_CHARS).optional(),
};

// Empty-change updates are retained as historical no-op suggestions. The
// action-layer parser decides whether an update is actionable; request
// validation must not rewrite or reject an otherwise intact persisted receipt.
export const chatSuggestedTaskUpdateSchema = z.strictObject({
  ...taskUpdateFields,
  accepted: z.boolean().optional(),
});

export const chatSuggestedNoteUpdateSchema = z.strictObject({
  ...noteUpdateFields,
  accepted: z.boolean().optional(),
});

export const toolCallRecordSchema = z.strictObject({
  name: z.string().min(1).max(80),
  args: z.string().max(400),
  result: z.string().max(500),
});

export const agentRunStepSchema = z.strictObject({
  nodeId: identifier(),
  nodeLabel: z.string().max(120),
  nodeType: graphNodeTypeSchema,
  roomId: z.string().max(80).optional(),
  roomName: z.string().max(120).optional(),
  summary: z.string().max(1_000),
  output: z.string().max(4_000),
  suggestedTasks: z.array(agentStepSuggestedTaskSchema).max(MAX_SUGGESTED_TASKS).optional(),
  suggestedNote: agentStepSuggestedNoteSchema.optional(),
  durationMs: finite().min(0),
  toolCalls: z.array(toolCallRecordSchema).max(MAX_TOOL_CALLS_PER_STEP).optional(),
});

export const hitlOptionSchema = z.strictObject({
  label: nonBlank(80),
  value: nonBlank(80),
  description: z.string().max(300).optional(),
});

export const hitlRequirementSchema = z.strictObject({
  id: identifier(),
  title: nonBlank(200),
  reason: z.string().max(4_000),
  requiredInputs: z.array(z.string().min(1).max(200)).max(MAX_HITL_REQUIRED_INPUTS),
  options: z.array(hitlOptionSchema).max(MAX_HITL_OPTIONS),
  approvalLabel: z.string().max(60).optional(),
  targetRoomId: z.string().max(80).optional(),
  status: z.enum(['pending', 'resolved', 'dismissed']),
  resolution: z.string().max(4_000).optional(),
  kind: z.enum(['supervisor', 'review']).optional(),
  threadId: threadId.optional(),
});

export const chatMessageSchema = z.strictObject({
  id: identifier(),
  role: z.enum(['user', 'assistant']),
  content: z.string().max(100_000),
  timestamp: timestamp(),
  steps: z.array(agentRunStepSchema).max(MAX_CHAT_STEPS).optional(),
  visitedRooms: z.array(identifier(80)).max(MAX_ROOMS).optional(),
  suggestedTasks: z.array(chatSuggestedTaskSchema).max(MAX_SUGGESTED_TASKS).optional(),
  suggestedNote: chatSuggestedNoteSchema.optional(),
  suggestedTaskUpdates: z.array(chatSuggestedTaskUpdateSchema).max(MAX_SUGGESTED_TASK_UPDATES).optional(),
  suggestedNoteUpdates: z.array(chatSuggestedNoteUpdateSchema).max(MAX_SUGGESTED_NOTE_UPDATES).optional(),
  hitl: hitlRequirementSchema.optional(),
  isIntake: z.boolean().optional(),
  threadId: threadId.optional(),
});

type UnknownRecord = Record<string, unknown>;
type IssuePath = (string | number)[];

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function issue(ctx: z.RefinementCtx, path: IssuePath, message: string) {
  ctx.addIssue({ code: 'custom', path, message });
}

function refineWorkflow(value: unknown, ctx: z.RefinementCtx): void {
  if (!isRecord(value) || !Array.isArray(value.nodes)) return;
  const nodes = value.nodes;
  const nodeIds = new Set<string>();
  let hasExecutable = false;
  for (const [index, node] of nodes.entries()) {
    if (!isRecord(node)) continue;
    if (node.type !== 'end') hasExecutable = true;
    if (typeof node.id !== 'string') continue;
    if (nodeIds.has(node.id)) {
      issue(ctx, ['nodes', index, 'id'], `duplicate node id "${node.id}"`);
    }
    nodeIds.add(node.id);
  }
  if (!hasExecutable) {
    issue(ctx, ['nodes'], 'workflow has no executable nodes (every node is type "end")');
  }
  if (!Array.isArray(value.edges)) return;
  const edgeIds = new Set<string>();
  for (const [index, edge] of value.edges.entries()) {
    if (!isRecord(edge)) continue;
    if (typeof edge.id === 'string') {
      if (edgeIds.has(edge.id)) {
        issue(ctx, ['edges', index, 'id'], `duplicate edge id "${edge.id}"`);
      }
      edgeIds.add(edge.id);
    }
    if (typeof edge.source === 'string' && !nodeIds.has(edge.source)) {
      issue(ctx, ['edges', index, 'source'], `edge source "${edge.source}" does not exist`);
    }
    if (typeof edge.target === 'string' && !nodeIds.has(edge.target)) {
      issue(ctx, ['edges', index, 'target'], `edge target "${edge.target}" does not exist`);
    }
  }
}

export const stateGraphWorkflowSchema = stateGraphWorkflowBaseSchema.superRefine(
  (workflow, ctx) => refineWorkflow(workflow, ctx),
);

export const workflowImportSchema = stateGraphWorkflowBaseSchema
  .extend({
    stateFields: workflowStateFieldsSchema.min(1),
    updatedAt: z.string().max(MAX_TIMESTAMP_CHARS).optional(),
  })
  .superRefine((workflow, ctx) => refineWorkflow(workflow, ctx));

export type WorkflowImport = z.infer<typeof workflowImportSchema>;

/** Room/entity identity and room-linked workflow references shared by routes. */
export function refineRoomsAndWorkflow(value: unknown, ctx: z.RefinementCtx): void {
  if (!isRecord(value)) return;
  const roomIds = new Set<string>();
  const noteIds = new Set<string>();
  const resourceIds = new Set<string>();
  const taskIds = new Set<string>();
  const rooms = Array.isArray(value.rooms) ? value.rooms : [];

  for (const [roomIndex, room] of rooms.entries()) {
    if (!isRecord(room)) continue;
    if (typeof room.id === 'string') {
      if (roomIds.has(room.id)) {
        issue(ctx, ['rooms', roomIndex, 'id'], `duplicate room id "${room.id}"`);
      }
      roomIds.add(room.id);
    }
    const collections = [
      ['notes', noteIds, 'note'],
      ['resources', resourceIds, 'resource'],
      ['tasks', taskIds, 'task'],
    ] as const;
    for (const [key, ids, label] of collections) {
      const entries = room[key];
      if (!Array.isArray(entries)) continue;
      for (const [entryIndex, entry] of entries.entries()) {
        if (!isRecord(entry) || typeof entry.id !== 'string') continue;
        if (ids.has(entry.id)) {
          issue(ctx, ['rooms', roomIndex, key, entryIndex, 'id'], `duplicate ${label} id "${entry.id}"`);
        }
        ids.add(entry.id);
      }
    }
  }

  if (isRecord(value.workflow) && Array.isArray(value.workflow.nodes)) {
    for (const [nodeIndex, node] of value.workflow.nodes.entries()) {
      if (!isRecord(node) || typeof node.roomId !== 'string' || node.roomId.length === 0) continue;
      if (!roomIds.has(node.roomId)) {
        issue(ctx, ['workflow', 'nodes', nodeIndex, 'roomId'], 'Node room does not exist.');
      }
    }
  }
}

function refineManorState(value: unknown, ctx: z.RefinementCtx): void {
  if (!isRecord(value)) return;
  refineRoomsAndWorkflow(value, ctx);
  const roomIds = new Set<string>();
  const noteIds = new Set<string>();
  const rooms = Array.isArray(value.rooms) ? value.rooms : [];
  for (const room of rooms) {
    if (!isRecord(room)) continue;
    if (typeof room.id === 'string') roomIds.add(room.id);
    if (!Array.isArray(room.notes)) continue;
    for (const note of room.notes) {
      if (isRecord(note) && typeof note.id === 'string') noteIds.add(note.id);
    }
  }

  const itemIds = new Set<string>();
  const items = Array.isArray(value.items) ? value.items : [];
  for (const [index, item] of items.entries()) {
    if (!isRecord(item)) continue;
    if (typeof item.id === 'string') {
      if (itemIds.has(item.id)) {
        issue(ctx, ['items', index, 'id'], `duplicate item id "${item.id}"`);
      }
      itemIds.add(item.id);
    }
    if (typeof item.roomId === 'string' && !roomIds.has(item.roomId)) {
      issue(ctx, ['items', index, 'roomId'], 'Item room does not exist.');
    }
    if (typeof item.linkedNoteId === 'string' && !noteIds.has(item.linkedNoteId)) {
      issue(ctx, ['items', index, 'linkedNoteId'], 'Item linked note does not exist.');
    }
  }

  const chatIds = new Set<string>();
  const chat = Array.isArray(value.chatHistory) ? value.chatHistory : [];
  for (const [index, message] of chat.entries()) {
    if (!isRecord(message) || typeof message.id !== 'string') continue;
    if (chatIds.has(message.id)) {
      issue(ctx, ['chatHistory', index, 'id'], `duplicate chat message id "${message.id}"`);
    }
    chatIds.add(message.id);
  }
}

const manorStateFields = {
  manorName: z.string().max(120),
  themeId: z.string().max(40).optional(),
  roofColor: z.string().max(20),
  roofAccentColor: z.string().max(20),
  exteriorWallColor: z.string().max(20),
  shutterColor: z.string().max(20),
  enableFloor3: z.boolean(),
  rooms: z.array(manorRoomSchema).max(MAX_ROOMS),
  items: z.array(roomItemSchema).max(MAX_ITEMS),
  fairy: fairyCustomizationSchema,
  workflow: stateGraphWorkflowSchema,
  chatHistory: z.array(chatMessageSchema).max(MAX_CHAT_MESSAGES),
  revision: z.number().int().min(0).max(1_000_000_000).optional(),
};

export const manorStateBaseSchema = z.strictObject({
  version: z.number().int().min(1).max(100_000),
  ...manorStateFields,
});

export const manorStateSchema = manorStateBaseSchema.superRefine(
  (state, ctx) => refineManorState(state, ctx),
);

/** PUT retains its legacy optional top-level defaults, but not shallow nesting. */
export const manorStatePayloadBaseSchema = z.strictObject({
  version: z.number().int().min(1).max(100_000).optional(),
  manorName: manorStateFields.manorName.optional(),
  themeId: manorStateFields.themeId,
  roofColor: manorStateFields.roofColor.optional(),
  roofAccentColor: manorStateFields.roofAccentColor.optional(),
  exteriorWallColor: manorStateFields.exteriorWallColor.optional(),
  shutterColor: manorStateFields.shutterColor.optional(),
  enableFloor3: manorStateFields.enableFloor3.optional(),
  rooms: manorStateFields.rooms,
  items: manorStateFields.items,
  fairy: manorStateFields.fairy,
  workflow: manorStateFields.workflow,
  chatHistory: manorStateFields.chatHistory,
  revision: manorStateFields.revision,
});

export const manorStatePayloadSchema = manorStatePayloadBaseSchema.superRefine(
  (state, ctx) => refineManorState(state, ctx),
);

export type ManorStatePayload = z.infer<typeof manorStatePayloadSchema>;

/*
 * Practical bidirectional compile-time checks: neither the inferred DTO nor
 * the domain interface may silently drift to a richer/different shape.
 */
type Extends<A, B> = A extends B ? true : false;
type Assert<T extends true> = T;
type Contract<O, D> = Extends<O, D> extends true
  ? Extends<D, O> extends true
    ? true
    : false
  : false;

export type DomainContractChecks = [
  Assert<Contract<z.infer<typeof knowledgeNoteSchema>, KnowledgeNote>>,
  Assert<Contract<z.infer<typeof knowledgeResourceSchema>, KnowledgeResource>>,
  Assert<Contract<z.infer<typeof roomTaskSchema>, RoomTask>>,
  Assert<Contract<z.infer<typeof manorRoomSchema>, ManorRoom>>,
  Assert<Contract<z.infer<typeof roomItemSchema>, RoomItem>>,
  Assert<Contract<z.infer<typeof fairyCustomizationSchema>, FairyCustomization>>,
  Assert<Contract<z.infer<typeof stateGraphNodeSchema>, StateGraphNode>>,
  Assert<Contract<z.infer<typeof stateGraphEdgeSchema>, StateGraphEdge>>,
  Assert<Contract<z.infer<typeof stateGraphWorkflowSchema>, StateGraphWorkflow>>,
  Assert<Contract<z.infer<typeof agentRunStepSchema>, AgentRunStep>>,
  Assert<Contract<z.infer<typeof hitlRequirementSchema>, HitlRequirement>>,
  Assert<Contract<z.infer<typeof chatMessageSchema>, ChatMessage>>,
  Assert<Contract<z.infer<typeof manorStateSchema>, ManorState>>,
];

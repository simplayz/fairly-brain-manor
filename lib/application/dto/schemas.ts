/**
 * Application-layer DTO validation schemas (interface contracts for API input).
 * Layer: Application — may import domain only; zod is a leaf utility dependency.
 *
 * Schemas validate *structure and bounds*, not deep semantics: the route
 * sanitizer remains the single place that copies fields into a ManorState.
 */
import { z } from 'zod';

/** Payload byte bounds (checked against Content-Length before parsing). */
export const MAX_MANOR_PUT_BYTES = 5_000_000;
export const MAX_AGENT_POST_BYTES = 2_000_000;

/** Collection bounds — keep whole-state saves bounded and predictable. */
export const MAX_ROOMS = 200;
export const MAX_ITEMS = 2_000;
export const MAX_CHAT_MESSAGES = 500;
export const MAX_WORKFLOW_NODES = 300;
export const MAX_WORKFLOW_EDGES = 600;
export const MAX_GOAL_CHARS = 4_000;
export const MAX_HITL_REPLY_CHARS = 4_000;

/** Loose nested records: deep semantics are owned by the sanitizer/domain. */
const roomEntrySchema = z.looseObject({
  id: z.string().min(1).max(80),
  name: z.string().max(120),
});

const itemEntrySchema = z.looseObject({
  id: z.string().min(1).max(80),
  roomId: z.string().min(1).max(80),
});

const chatEntrySchema = z.looseObject({
  id: z.string().min(1).max(120),
  role: z.enum(['user', 'assistant']),
  content: z.string().max(100_000),
});

const workflowEntrySchema = z.looseObject({
  id: z.string().min(1).max(120),
  nodes: z.array(z.unknown()).max(MAX_WORKFLOW_NODES),
  edges: z.array(z.unknown()).max(MAX_WORKFLOW_EDGES),
});

const fairyEntrySchema = z.looseObject({
  name: z.string().max(80),
});

/**
 * F-11 — strict validation for WorkflowDrawer JSON imports. The previous
 * handler parsed without validating, so an unknown `node.type` crashed
 * `NODE_COLORS[node.type]` and missing `name`/`description`/`stateFields`
 * broke NOT NULL persistence. Every field the editor and the SQLite write
 * path rely on is required here; failures surface as an inline drawer error.
 */
const graphNodeTypeSchema = z.enum([
  'start',
  'router',
  'subagent',
  'tool',
  'review',
  'synthesizer',
  'end',
]);

const workflowImportNodeSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().max(200),
  type: graphNodeTypeSchema,
  roomId: z.string().max(120).optional(),
  description: z.string().max(4_000),
  systemPrompt: z.string().max(40_000),
  tools: z.array(z.string().min(1).max(80)).max(50),
  x: z.number().finite(),
  y: z.number().finite(),
});

const workflowImportEdgeSchema = z.object({
  id: z.string().min(1).max(240),
  source: z.string().min(1).max(120),
  target: z.string().min(1).max(120),
  label: z.string().max(200).optional(),
  isConditional: z.boolean().optional(),
});

export const workflowImportSchema = z
  .object({
    id: z.string().min(1).max(120),
    name: z.string().max(200),
    description: z.string().max(4_000),
    stateFields: z
      .array(
        z.object({
          name: z.string().min(1).max(80),
          type: z.string().min(1).max(200),
          reducer: z.string().min(1).max(80),
        }),
      )
      .min(1)
      .max(100),
    nodes: z.array(workflowImportNodeSchema).min(1).max(MAX_WORKFLOW_NODES),
    edges: z.array(workflowImportEdgeSchema).max(MAX_WORKFLOW_EDGES),
    updatedAt: z.string().max(40).optional(),
  })
  .superRefine((wf, ctx) => {
    const ids = new Set<string>();
    for (const [i, node] of wf.nodes.entries()) {
      if (ids.has(node.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `duplicate node id "${node.id}"`,
          path: ['nodes', i, 'id'],
        });
      }
      ids.add(node.id);
    }
    if (!wf.nodes.some((n) => n.type !== 'end')) {
      ctx.addIssue({
        code: 'custom',
        message: 'workflow has no executable nodes (every node is type "end")',
        path: ['nodes'],
      });
    }
    for (const [i, edge] of wf.edges.entries()) {
      if (!ids.has(edge.source)) {
        ctx.addIssue({
          code: 'custom',
          message: `edge source "${edge.source}" does not exist`,
          path: ['edges', i, 'source'],
        });
      }
      if (!ids.has(edge.target)) {
        ctx.addIssue({
          code: 'custom',
          message: `edge target "${edge.target}" does not exist`,
          path: ['edges', i, 'target'],
        });
      }
    }
  });

export type WorkflowImport = z.infer<typeof workflowImportSchema>;

/**
 * Parse a WorkflowDrawer import file: accepts either the exported wrapper
 * (`{ workflow: … }`) or a bare workflow object, validates it, and returns
 * a human-readable inline error instead of throwing (F-11).
 */
export function parseWorkflowImport(
  text: string,
):
  | { ok: true; workflow: WorkflowImport }
  | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Import failed: file is not valid JSON.' };
  }
  const candidate =
    parsed !== null && typeof parsed === 'object' && 'workflow' in parsed
      ? (parsed as { workflow: unknown }).workflow
      : parsed;
  const result = workflowImportSchema.safeParse(candidate);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path =
      issue && issue.path.length > 0 ? issue.path.join('.') : 'workflow';
    return {
      ok: false,
      error: `Import failed: ${path} — ${issue?.message ?? 'invalid workflow'}`,
    };
  }
  return { ok: true, workflow: result.data };
}

/** PUT /api/manor request body. */
export const manorStatePayloadSchema = z.looseObject({
  version: z.number().int().min(1).max(100_000).optional(),
  manorName: z.string().max(120).optional(),
  themeId: z.string().max(40).optional(),
  roofColor: z.string().max(20).optional(),
  roofAccentColor: z.string().max(20).optional(),
  exteriorWallColor: z.string().max(20).optional(),
  shutterColor: z.string().max(20).optional(),
  enableFloor3: z.boolean().optional(),
  rooms: z.array(roomEntrySchema).max(MAX_ROOMS),
  items: z.array(itemEntrySchema).max(MAX_ITEMS),
  fairy: fairyEntrySchema,
  workflow: workflowEntrySchema,
  chatHistory: z.array(chatEntrySchema).max(MAX_CHAT_MESSAGES),
  /** Optimistic-concurrency base revision (absent on first save). */
  revision: z.number().int().min(0).max(1_000_000_000).optional(),
}).superRefine((state, ctx) => {
  const roomIds = new Set(state.rooms.map((room) => room.id));
  for (const [index, item] of state.items.entries()) {
    if (!roomIds.has(item.roomId)) {
      ctx.addIssue({ code: 'custom', path: ['items', index, 'roomId'], message: 'Item room does not exist.' });
    }
  }
});

export type ManorStatePayload = z.infer<typeof manorStatePayloadSchema>;

/** POST /api/manor { action: 'reset' }. */
export const resetActionSchema = z.looseObject({
  action: z.literal('reset'),
});

/** POST /api/agent request body. */
export const agentRequestPayloadSchema = z
  .looseObject({
    goal: z.string().min(1).max(MAX_GOAL_CHARS),
    activeRoomId: z.string().max(80).optional(),
    allowConfirmedProfile: z.boolean().optional(),
    allowProfileProposals: z.boolean().optional(),
    /** When true, apply the child-friendly instruction layer + output guard. */
    kidMode: z.boolean().optional(),
    fairy: fairyEntrySchema,
    rooms: z.array(roomEntrySchema).min(1).max(MAX_ROOMS),
    workflow: workflowEntrySchema,
    mode: z.enum(['chat', 'workflow', 'intake', 'hitl_reply']).optional(),
    /** Checkpointer thread for HITL interrupt/resume (F-01). */
    threadId: z
      .string()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/, 'threadId must be url-safe.')
      .optional(),
    /** Resume payload paired with `threadId` (F-01 Command({ resume })). */
    resume: z
      .looseObject({
        kind: z.enum(['supervisor', 'review']).optional(),
        reply: z.string().max(MAX_HITL_REPLY_CHARS).optional(),
        selectedOption: z.string().max(200).optional(),
        action: z.enum(['approve', 'reject']).optional(),
        note: z.string().max(MAX_HITL_REPLY_CHARS).optional(),
      })
      .optional(),
    hitlContext: z
      .looseObject({
        questionTitle: z.string().max(200),
        userReply: z.string().max(MAX_HITL_REPLY_CHARS).optional(),
        selectedOption: z.string().max(200).optional(),
      })
      .optional(),
    /**
     * P9 — child drawing/photo input. A data-URL snapshot of an image the
     * child shared (PNG/JPG/WebP/SVG, client-bounded to 5 MB). The whole
     * agent POST is already bounded by MAX_AGENT_POST_BYTES, so an oversized
     * attachment fails fast as a 413 before this field is reached.
     */
    image: z
      .looseObject({
        dataUrl: z
          .string()
          .max(2_000_000)
          .regex(/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/, 'image must be a base64 data URL'),
        name: z.string().max(200),
      })
      .optional(),
  })
  .refine((v) => !v.allowProfileProposals || Boolean(v.threadId), {
    message: 'A stable threadId is required when allowing profile proposals.',
    path: ['threadId'],
  })
  .refine((v) => v.goal.trim().length > 0, {
    message: 'Goal must contain non-whitespace characters.',
    path: ['goal'],
  });

export type AgentRequestPayload = z.infer<typeof agentRequestPayloadSchema>;

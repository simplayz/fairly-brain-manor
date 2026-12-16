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
  })
  .refine((v) => v.goal.trim().length > 0, {
    message: 'Goal must contain non-whitespace characters.',
    path: ['goal'],
  });

export type AgentRequestPayload = z.infer<typeof agentRequestPayloadSchema>;

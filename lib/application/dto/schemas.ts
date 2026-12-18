/**
 * Application-layer DTO validation schemas (interface contracts for API input).
 * Layer: Application — may import domain only; zod is a leaf utility dependency.
 *
 * Nested manor/workflow/chat contracts live in ./manor-state so every route
 * uses the same deep, strict, side-effect-free definitions.
 */
import { z } from 'zod';
import {
  fairyCustomizationSchema,
  manorRoomSchema,
  manorStatePayloadSchema,
  refineRoomsAndWorkflow,
  stateGraphWorkflowSchema,
  workflowImportSchema,
  MAX_CHAT_MESSAGES,
  MAX_ITEMS,
  MAX_ROOMS,
  MAX_WORKFLOW_EDGES,
  MAX_WORKFLOW_NODES,
} from './manor-state';
import type { WorkflowImport } from './manor-state';
import { CHILD_ROOM_IDS } from '@/lib/application/child-scope-contract';

export {
  manorStatePayloadSchema,
  workflowImportSchema,
  MAX_CHAT_MESSAGES,
  MAX_ITEMS,
  MAX_ROOMS,
  MAX_WORKFLOW_EDGES,
  MAX_WORKFLOW_NODES,
};
export type { ManorStatePayload, WorkflowImport } from './manor-state';

/** Payload byte bounds (checked against Content-Length before parsing). */
export const MAX_MANOR_PUT_BYTES = 5_000_000;
export const MAX_AGENT_POST_BYTES = 2_000_000;
export const MAX_GOAL_CHARS = 4_000;
export const MAX_HITL_REPLY_CHARS = 4_000;

/**
 * Export-envelope keys are explicit. The declared rooms/schema/exportedAt
 * values are transport metadata, not persisted workflow data; unknown envelope
 * keys and unknown keys inside the workflow itself are rejected.
 */
const workflowImportEnvelopeSchema = z.strictObject({
  schema: z.string().max(200).optional(),
  exportedAt: z.string().max(200).optional(),
  workflow: z.unknown(),
  rooms: z.array(z.unknown()).optional(),
});

/**
 * Parse a WorkflowDrawer import file: accepts either the exported wrapper
 * (`{ workflow: … }`) or a bare workflow object, validates it, and returns
 * a human-readable inline error instead of throwing (F-11).
 */
export function parseWorkflowImport(
  text: string,
): { ok: true; workflow: WorkflowImport } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Import failed: file is not valid JSON.' };
  }
  let candidate = parsed;
  if (parsed !== null && typeof parsed === 'object' && 'workflow' in parsed) {
    const envelope = workflowImportEnvelopeSchema.safeParse(parsed);
    if (!envelope.success) {
      const issue = envelope.error.issues[0];
      const path = issue && issue.path.length > 0 ? issue.path.join('.') : 'envelope';
      return {
        ok: false,
        error: `Import failed: ${path} — ${issue?.message ?? 'invalid export envelope'}`,
      };
    }
    candidate = envelope.data.workflow;
  }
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

/** POST /api/manor { action: 'reset' }. This action has no persisted input fields. */
export const resetActionSchema = z.strictObject({
  action: z.literal('reset'),
});

const resumeSchema = z.strictObject({
  kind: z.enum(['supervisor', 'review']).optional(),
  reply: z.string().max(MAX_HITL_REPLY_CHARS).optional(),
  selectedOption: z.string().max(200).optional(),
  action: z.enum(['approve', 'reject']).optional(),
  note: z.string().max(MAX_HITL_REPLY_CHARS).optional(),
});

const hitlContextSchema = z.strictObject({
  questionTitle: z.string().max(200),
  userReply: z.string().max(MAX_HITL_REPLY_CHARS).optional(),
  selectedOption: z.string().max(200).optional(),
});

const imageSchema = z.strictObject({
  dataUrl: z
    .string()
    .max(2_000_000)
    .regex(/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/, 'image must be a base64 data URL'),
  name: z.string().max(200),
});

/** POST /api/agent request body. All parsing finishes before route side effects. */
export const agentRequestPayloadSchema = z
  .strictObject({
    goal: z
      .string()
      .min(1)
      .max(MAX_GOAL_CHARS)
      .refine((value) => value.trim().length > 0, 'Goal must contain non-whitespace characters.'),
    activeRoomId: z.string().max(80).optional(),
    allowConfirmedProfile: z.boolean().optional(),
    allowProfileProposals: z.boolean().optional(),
    /** When true, apply the child-friendly instruction layer + output guard. */
    kidMode: z.boolean().optional(),
    fairy: fairyCustomizationSchema,
    rooms: z.array(manorRoomSchema).min(1).max(MAX_ROOMS),
    workflow: stateGraphWorkflowSchema,
    mode: z.enum(['chat', 'workflow', 'intake', 'hitl_reply']).optional(),
    /** Checkpointer thread for HITL interrupt/resume (F-01). */
    threadId: z
      .string()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/, 'threadId must be url-safe.')
      .optional(),
    /** Resume payload paired with `threadId` (F-01 Command({ resume })). */
    resume: resumeSchema.optional(),
    hitlContext: hitlContextSchema.optional(),
    /** P9 — optional child drawing/photo input; null is the client's no-image value. */
    image: imageSchema.optional().nullable(),
  })
  .superRefine((value, ctx) => {
    refineRoomsAndWorkflow(value, ctx);

    if (value.allowProfileProposals === true && !value.threadId) {
      ctx.addIssue({
        code: 'custom',
        message: 'A stable threadId is required when allowing profile proposals.',
        path: ['threadId'],
      });
    }

    // activeRoomId is contextual, not a persisted foreign key. A stale value
    // retains the route's existing manor-overview fallback.
  });

export type AgentRequestPayload = z.infer<typeof agentRequestPayloadSchema>;

/**
 * POST /api/child/agent is deliberately not the adult payload with a kidMode
 * flag. The server derives the role and supplies every room/workflow/tool
 * choice; these strict shapes keep those authorities out of the browser.
 */
const childGoalSchema = z
  .string()
  .min(1)
  .max(MAX_GOAL_CHARS)
  .refine((value) => value.trim().length > 0, 'Goal must contain non-whitespace characters.');

const childFreshRequestSchema = z.strictObject({
  goal: childGoalSchema,
  roomId: z.enum(CHILD_ROOM_IDS).optional(),
  image: imageSchema.optional().nullable(),
});

const childSupervisorResumeSchema = z.strictObject({
  kind: z.literal('supervisor'),
  reply: z.string().max(MAX_HITL_REPLY_CHARS).optional(),
  selectedOption: z.string().max(200).optional(),
}).refine(
  (value) => value.reply !== undefined || value.selectedOption !== undefined,
  'A supervisor reply or selected option is required.',
);

const childResumeRequestSchema = z.strictObject({
  threadId: z.uuid(),
  resume: childSupervisorResumeSchema,
});

export const childAgentRequestPayloadSchema = z.union([
  childFreshRequestSchema,
  childResumeRequestSchema,
]);

export type ChildAgentRequestPayload = z.infer<typeof childAgentRequestPayloadSchema>;
export type ChildFreshAgentRequest = z.infer<typeof childFreshRequestSchema>;
export type ChildResumeAgentRequest = z.infer<typeof childResumeRequestSchema>;

export const parentLoginSchema = z.strictObject({
  token: z.string().min(1).max(4096),
});

export const emptySessionActionSchema = z.strictObject({});

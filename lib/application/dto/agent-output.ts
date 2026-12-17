/**
 * Application DTO: strict contract for the supervisor model's JSON output.
 * Post-validation replaces bare `JSON.parse(...) as T` (F-06) — truncated or
 * schema-drifted responses fail loudly server-side instead of leaking
 * malformed shapes to the client.
 */
import { z } from 'zod';

export const agentOutputSchema = z.object({
  needsHumanInput: z.boolean(),
  hitlRequest: z
    .object({
      title: z.string().min(1).max(120),
      reason: z.string().min(1).max(400),
      requiredInputs: z.array(z.string().min(1).max(200)).min(1).max(5),
      options: z
        .array(
          z.object({
            label: z.string().min(1).max(80),
            value: z.string().min(1).max(80),
            description: z.string().max(300).optional(),
          }),
        )
        .min(2)
        .max(6),
      approvalLabel: z.string().max(60).optional(),
      targetRoomId: z.string().max(80).optional(),
    })
    .optional(),
  finalResponse: z.string().max(20_000),
  steps: z
    .array(
      z.object({
        nodeId: z.string().min(1).max(120),
        nodeLabel: z.string().max(120),
        roomId: z.string().max(80).optional(),
        summary: z.string().max(1_000),
        output: z.string().max(4_000),
      }),
    )
    .max(20),
  suggestedTasks: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        priority: z.enum(['low', 'medium', 'high']),
        roomId: z.string().min(1).max(80),
      }),
    )
    .max(6)
    .optional(),
  suggestedNote: z
    .object({
      title: z.string().min(1).max(200),
      content: z.string().max(20_000),
      roomId: z.string().min(1).max(80),
    })
    .optional(),
  suggestedTaskUpdates: z
    .array(
      z.object({
        roomId: z.string().min(1).max(80),
        title: z.string().min(1).max(200),
        newTitle: z.string().min(1).max(200).optional(),
        priority: z.enum(['low', 'medium', 'high']).optional(),
      }),
    )
    .max(6)
    .optional(),
  suggestedNoteUpdates: z
    .array(
      z.object({
        roomId: z.string().min(1).max(80),
        title: z.string().min(1).max(200),
        newTitle: z.string().min(1).max(200).optional(),
        content: z.string().max(20_000).optional(),
      }),
    )
    .max(4)
    .optional(),
});

export type AgentOutput = z.infer<typeof agentOutputSchema>;

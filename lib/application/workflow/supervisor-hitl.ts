import { z } from 'zod';

export const HITL_MAX_OPTIONS = 4;

/** Keep this schema aligned with the established supervisor router contract. */
export const supervisorHitlRequestSchema = z.object({
  title: z.string(),
  reason: z.string(),
  requiredInputs: z.array(z.string()),
  options: z
    .array(
      z.object({
        label: z.string(),
        value: z.string(),
        description: z.string().optional(),
      }),
    )
    .min(2)
    .max(HITL_MAX_OPTIONS),
  approvalLabel: z.string().optional(),
  targetRoomId: z.string().optional(),
});

export const supervisorInterruptSchema = z.object({
  kind: z.literal('supervisor'),
  hitlRequest: supervisorHitlRequestSchema,
});

export type SupervisorHitlRequest = z.infer<typeof supervisorHitlRequestSchema>;
export type SupervisorInterruptValue = z.infer<typeof supervisorInterruptSchema>;

/**
 * Read the persisted supervisor pause from a LangGraph state snapshot.
 * Unknown/malformed values are not a valid resume point and fail closed.
 */
export function findPendingSupervisorInterrupt(
  snapshot: unknown,
): SupervisorInterruptValue | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const tasks = (snapshot as { tasks?: unknown }).tasks;
  if (!Array.isArray(tasks)) return null;
  for (const task of tasks) {
    if (!task || typeof task !== 'object') continue;
    const interrupts = (task as { interrupts?: unknown }).interrupts;
    if (!Array.isArray(interrupts)) continue;
    for (const item of interrupts) {
      if (!item || typeof item !== 'object') continue;
      const parsed = supervisorInterruptSchema.safeParse(
        (item as { value?: unknown }).value,
      );
      if (parsed.success) return parsed.data;
    }
  }
  return null;
}

import { z } from 'zod';

/** Keys are identifiers, not paths; never interpret them as instructions. */
export const profileKeySchema = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
const common = {
  key: profileKeySchema,
  reason: z.string().trim().min(1).max(500),
  source: z.enum(['assistant', 'user']),
};

/** A proposal is data only; creating it never changes confirmed profile facts. */
export const profileProposalInputSchema = z.discriminatedUnion('operation', [
  z.strictObject({ ...common, operation: z.literal('set'), value: z.string().trim().min(1).max(4000) }),
  z.strictObject({ ...common, operation: z.literal('delete') }),
]);
export type ProfileProposalInput = z.infer<typeof profileProposalInputSchema>;

export class ProfileProposalError extends Error {
  constructor(readonly code: 'not_found' | 'already_decided' | 'stale' | 'limit') {
    super(`Profile proposal ${code}.`);
    this.name = 'ProfileProposalError';
  }
}

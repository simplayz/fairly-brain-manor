import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import type { AnyTool } from '@/lib/application/workflow/tools';
import { profileKeySchema } from '@/lib/application/profile/contracts';
import { proposeAssistantProfileChange } from '@/lib/db/profile';

/** This tool only creates pending proposals; the user alone can review them. */
export function createProfileProposalTool(threadId: string): AnyTool {
  const common = { key: profileKeySchema, reason: z.string().trim().min(1).max(500) };
  return tool(async (input) => {
    try {
      const result = await proposeAssistantProfileChange(input, threadId);
      if (result.status === 'created' || result.status === 'already_recorded') {
        return 'Proposal recorded for user review. It has not been applied. Open Profile to approve or reject it.';
      }
      if (result.status === 'already_decided') return 'This proposal was already reviewed. No new change was applied.';
      return 'A proposal for this key was already attempted in this thread. Start a new conversation for another proposal.';
    } catch {
      return 'Proposal could not be recorded. No profile change was applied.';
    }
  }, {
    name: 'profile_propose',
    description: 'Propose a profile fact or deletion for user review only; never claims the change is approved. Use only when the user asks.',
    // Use an object root for OpenAI-compatible function calling. The database
    // revalidates the operation-specific shape before writing anything.
    schema: z.strictObject({ ...common, operation: z.enum(['set', 'delete']), value: z.string().trim().min(1).max(4000).optional() }),
  });
}

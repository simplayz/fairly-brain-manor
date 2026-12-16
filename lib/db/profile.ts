import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { ensureManorDb } from '@/lib/db';
import { profileEntries, profileProposals } from '@/lib/db/schema';
import { profileKeySchema, profileProposalInputSchema, ProfileProposalError } from '@/lib/application/profile/contracts';

const MAX_PROFILE_KEYS = 200;
const MAX_PENDING_PROPOSALS = 200;
const MAX_TOTAL_PROPOSALS = 5000;
const proposalIdSchema = z.uuid();

/** Confirmed facts only. Pending proposals are never included in agent context. */
export async function readConfirmedProfile() {
  const db = await ensureManorDb();
  return db.select().from(profileEntries).where(isNotNull(profileEntries.value)).orderBy(asc(profileEntries.key));
}

export async function listPendingProfileProposals() {
  const db = await ensureManorDb();
  return db.select().from(profileProposals).where(eq(profileProposals.status, 'pending')).orderBy(asc(profileProposals.createdAt));
}

/** Accept untrusted data, not instructions. Does not approve or apply a change. */
export async function proposeProfileChange(input: unknown) {
  const parsed = profileProposalInputSchema.parse(input);
  const db = await ensureManorDb();
  return db.transaction(async (tx) => {
    const [{ pending }] = await tx.select({ pending: count() }).from(profileProposals).where(eq(profileProposals.status, 'pending'));
    const [{ total }] = await tx.select({ total: count() }).from(profileProposals);
    const [{ keys }] = await tx.select({ keys: count() }).from(profileEntries);
    const [current] = await tx.select().from(profileEntries).where(eq(profileEntries.key, parsed.key)).limit(1);
    if (pending >= MAX_PENDING_PROPOSALS || total >= MAX_TOTAL_PROPOSALS || (!current && keys >= MAX_PROFILE_KEYS)) {
      throw new ProfileProposalError('limit');
    }
    const proposal = {
      id: randomUUID(), key: parsed.key, operation: parsed.operation,
      proposedValue: parsed.operation === 'set' ? parsed.value : null,
      reason: parsed.reason, source: parsed.source, baseRevision: current?.revision ?? 0,
      status: 'pending', createdAt: new Date().toISOString(), decidedAt: null,
    };
    await tx.insert(profileProposals).values(proposal);
    return proposal;
  });
}

/**
 * Apply exactly one proposal atomically. Callers must authenticate and obtain
 * explicit user approval before invoking this function; no agent can call it.
 * Revisions on tombstones prevent stale proposals from resurrecting data.
 */
export async function decideProfileProposal(id: string, decision: 'approve' | 'reject') {
  proposalIdSchema.parse(id);
  z.enum(['approve', 'reject']).parse(decision);
  const db = await ensureManorDb();
  return db.transaction(async (tx) => {
    const [proposal] = await tx.select().from(profileProposals).where(eq(profileProposals.id, id)).limit(1);
    if (!proposal) throw new ProfileProposalError('not_found');
    if (proposal.status !== 'pending') throw new ProfileProposalError('already_decided');
    const now = new Date().toISOString();
    if (decision === 'approve') {
      const [current] = await tx.select().from(profileEntries).where(eq(profileEntries.key, proposal.key)).limit(1);
      if ((current?.revision ?? 0) !== proposal.baseRevision) throw new ProfileProposalError('stale');
      // Revalidate persisted proposals in case the database was edited externally.
      const stored = profileProposalInputSchema.safeParse({
        key: proposal.key, operation: proposal.operation, reason: proposal.reason, source: proposal.source,
        ...(proposal.operation === 'set' ? { value: proposal.proposedValue } : {}),
      });
      if (!stored.success) throw new Error('Invalid stored profile proposal.');
      if (!current) {
        const [{ keys }] = await tx.select({ keys: count() }).from(profileEntries);
        if (keys >= MAX_PROFILE_KEYS) throw new ProfileProposalError('limit');
      }
      const entry = {
        key: proposal.key, value: proposal.operation === 'set' ? proposal.proposedValue : null,
        revision: proposal.baseRevision + 1, updatedAt: now, sourceProposalId: proposal.id,
      };
      await tx.insert(profileEntries).values(entry).onConflictDoUpdate({
        target: profileEntries.key,
        set: { value: entry.value, revision: entry.revision, updatedAt: now, sourceProposalId: proposal.id },
      });
    }
    await tx.update(profileProposals).set({ status: decision === 'approve' ? 'approved' : 'rejected', decidedAt: now })
      .where(and(eq(profileProposals.id, id), eq(profileProposals.status, 'pending')));
    return { id, status: decision === 'approve' ? 'approved' as const : 'rejected' as const };
  });
}

/**
 * Explicitly remove a key's fact and all proposal history in one transaction.
 * Deleted bytes may still exist in SQLite WAL files, backups, or replicas.
 */
export async function forgetProfileKey(key: string): Promise<void> {
  profileKeySchema.parse(key);
  const db = await ensureManorDb();
  await db.transaction(async (tx) => {
    await tx.delete(profileProposals).where(eq(profileProposals.key, key));
    await tx.delete(profileEntries).where(eq(profileEntries.key, key));
  });
}

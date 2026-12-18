import { getManorCheckpointer } from '@/lib/ai/checkpointer';
import {
  deleteChildThreadRecord,
  findChildThread,
  insertChildThread,
  listChildThreadsForSession,
  listExpiredChildThreads,
  type ChildThreadRecord,
} from '@/lib/db/child-threads';

export type CheckpointDeleter = (threadId: string) => Promise<void>;

export interface ChildCleanupResult {
  deletedThreadIds: string[];
  failedThreadIds: string[];
}

async function deleteRows(
  rows: ChildThreadRecord[],
  deleter?: CheckpointDeleter,
): Promise<ChildCleanupResult> {
  const result: ChildCleanupResult = { deletedThreadIds: [], failedThreadIds: [] };
  if (rows.length === 0) return result;
  // Construct the checkpointer only when there is actual checkpoint work.
  const deleteCheckpoint = deleter ?? ((threadId: string) =>
    getManorCheckpointer().deleteThread(threadId));
  for (const row of rows) {
    try {
      // Checkpoint deletion is idempotent. If the metadata delete then fails,
      // a later retry can safely repeat the checkpoint delete.
      await deleteCheckpoint(row.threadId);
      await deleteChildThreadRecord(row.threadId);
      result.deletedThreadIds.push(row.threadId);
    } catch {
      // Keep the metadata row when possible so a later child request can
      // retry. Never turn this into a claim that all copies were erased.
      result.failedThreadIds.push(row.threadId);
    }
  }
  return result;
}

/** Lazy, request-driven expiry; there is intentionally no background job. */
export async function cleanupExpiredChildThreads(
  now = Date.now(),
  deleter?: CheckpointDeleter,
): Promise<ChildCleanupResult> {
  const rows = await listExpiredChildThreads(now);
  return deleteRows(rows, deleter);
}

/** Explicit live-row deletion for one authenticated child session. */
export async function deleteChildSession(
  sessionId: string,
  deleter?: CheckpointDeleter,
): Promise<ChildCleanupResult> {
  const rows = await listChildThreadsForSession(sessionId);
  return deleteRows(rows, deleter);
}

export async function registerChildThread(
  record: ChildThreadRecord,
): Promise<void> {
  await insertChildThread(record);
}

export type ChildThreadLookup =
  | { status: 'ok'; record: ChildThreadRecord }
  | { status: 'not_found' | 'expired' | 'wrong_session'; record?: ChildThreadRecord };

export async function lookupChildThreadForSession(
  threadId: string,
  sessionId: string,
  now = Date.now(),
): Promise<ChildThreadLookup> {
  const record = await findChildThread(threadId);
  if (!record) return { status: 'not_found' };
  if (record.sessionId !== sessionId) return { status: 'wrong_session', record };
  if (record.expiresAt <= Math.floor(now)) return { status: 'expired', record };
  return { status: 'ok', record };
}

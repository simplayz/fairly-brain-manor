import { eq, lte } from 'drizzle-orm';
import { ensureManorDb } from '@/lib/db';
import * as schema from '@/lib/db/schema';

export interface ChildThreadRecord {
  threadId: string;
  sessionId: string;
  roomId: string;
  scopeVersion: number;
  scopeFingerprint: string;
  createdAt: number;
  expiresAt: number;
}

export async function insertChildThread(record: ChildThreadRecord): Promise<void> {
  const db = await ensureManorDb();
  await db.insert(schema.childThreads).values(record);
}

export async function findChildThread(
  threadId: string,
): Promise<ChildThreadRecord | null> {
  const db = await ensureManorDb();
  const rows = await db
    .select()
    .from(schema.childThreads)
    .where(eq(schema.childThreads.threadId, threadId))
    .limit(1);
  return rows[0] ?? null;
}

export async function listChildThreadsForSession(
  sessionId: string,
): Promise<ChildThreadRecord[]> {
  const db = await ensureManorDb();
  return db
    .select()
    .from(schema.childThreads)
    .where(eq(schema.childThreads.sessionId, sessionId));
}

export async function listExpiredChildThreads(
  now: number,
): Promise<ChildThreadRecord[]> {
  const db = await ensureManorDb();
  return db
    .select()
    .from(schema.childThreads)
    .where(lte(schema.childThreads.expiresAt, Math.floor(now)));
}

export async function deleteChildThreadRecord(threadId: string): Promise<void> {
  const db = await ensureManorDb();
  await db
    .delete(schema.childThreads)
    .where(eq(schema.childThreads.threadId, threadId));
}

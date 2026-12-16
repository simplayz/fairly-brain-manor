import { desc, eq, like, or, sql } from 'drizzle-orm';
import { ensureManorDb } from '@/lib/db';
import * as schema from '@/lib/db/schema';
import type { KnowledgeReader } from '@/lib/application/workflow/tools';

/**
 * SQLite-backed implementation of the `KnowledgeReader` port (F-01).
 * Layer: Adapters — drizzle queries over `knowledge_notes`,
 * `knowledge_resources`, and `room_tasks` (the "real SQLite VFS queries"
 * the review asked tool nodes to execute).
 */
export function createKnowledgeReader(): KnowledgeReader {
  return {
    async listNotes(roomId) {
      const db = await ensureManorDb();
      const rows = await db
        .select({
          title: schema.knowledgeNotes.title,
          content: schema.knowledgeNotes.content,
          pinned: schema.knowledgeNotes.pinned,
        })
        .from(schema.knowledgeNotes)
        .where(eq(schema.knowledgeNotes.roomId, roomId))
        .orderBy(
          desc(schema.knowledgeNotes.pinned),
          desc(schema.knowledgeNotes.updatedAt),
        )
        .limit(50);
      return rows.map((r) => ({
        title: r.title,
        content: r.content,
        pinned: r.pinned === 1,
      }));
    },

    async listResources(roomId) {
      const db = await ensureManorDb();
      const rows = await db
        .select({
          title: schema.knowledgeResources.title,
          summary: schema.knowledgeResources.summary,
          urlOrRef: schema.knowledgeResources.urlOrRef,
          kind: schema.knowledgeResources.kind,
        })
        .from(schema.knowledgeResources)
        .where(eq(schema.knowledgeResources.roomId, roomId))
        .orderBy(desc(schema.knowledgeResources.updatedAt))
        .limit(50);
      return rows;
    },

    async listTasks(roomId, opts) {
      const db = await ensureManorDb();
      const where = opts?.openOnly
        ? sql`${schema.roomTasks.roomId} = ${roomId} AND ${schema.roomTasks.completed} = 0`
        : eq(schema.roomTasks.roomId, roomId);
      const rows = await db
        .select({
          title: schema.roomTasks.title,
          priority: schema.roomTasks.priority,
          completed: schema.roomTasks.completed,
        })
        .from(schema.roomTasks)
        .where(where)
        .orderBy(desc(schema.roomTasks.updatedAt))
        .limit(50);
      return rows.map((r) => ({
        title: r.title,
        priority: r.priority,
        completed: r.completed === 1,
      }));
    },

    async searchKnowledge(query, limit = 6) {
      const db = await ensureManorDb();
      const q = `%${query.replace(/[%_]/g, ' ')}%`;
      const notes = await db
        .select({
          roomId: schema.knowledgeNotes.roomId,
          title: schema.knowledgeNotes.title,
          excerpt: schema.knowledgeNotes.content,
        })
        .from(schema.knowledgeNotes)
        .where(
          or(
            like(schema.knowledgeNotes.title, q),
            like(schema.knowledgeNotes.content, q),
          ),
        )
        .orderBy(desc(schema.knowledgeNotes.updatedAt))
        .limit(limit);
      const resources = await db
        .select({
          roomId: schema.knowledgeResources.roomId,
          title: schema.knowledgeResources.title,
          excerpt: schema.knowledgeResources.summary,
        })
        .from(schema.knowledgeResources)
        .where(
          or(
            like(schema.knowledgeResources.title, q),
            like(schema.knowledgeResources.summary, q),
          ),
        )
        .orderBy(desc(schema.knowledgeResources.updatedAt))
        .limit(limit);
      const tasks = await db
        .select({
          roomId: schema.roomTasks.roomId,
          title: schema.roomTasks.title,
          excerpt: schema.roomTasks.title,
        })
        .from(schema.roomTasks)
        .where(like(schema.roomTasks.title, q))
        .orderBy(desc(schema.roomTasks.updatedAt))
        .limit(limit);
      return [...notes, ...resources, ...tasks].slice(0, limit);
    },
  };
}

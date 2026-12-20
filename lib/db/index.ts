import fs from 'fs';
import path from 'path';
import { createClient, Client } from '@libsql/client';
import { asc, eq } from 'drizzle-orm';
import { drizzle, LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { DEFAULT_MANOR_STATE } from '../default-data';
import { RevisionConflictError } from '../domain/errors';
import {
  ChatMessage,
  FairyCustomization,
  FloorMaterialId,
  KnowledgeNote,
  KnowledgeResource,
  ManorRoom,
  ManorState,
  RoomItem,
  RoomTask,
  StateGraphWorkflow,
} from '../types';
import * as schema from './schema';

const globalForDb = globalThis as unknown as {
  manorLibsqlClient?: Client;
  manorDrizzleDb?: LibSQLDatabase;
  manorDbInitPromise?: Promise<void>;
  /** True once bootstrap (PRAGMAs + versioned migrations) has completed. */
  manorSchemaReady?: boolean;
};

/** Versioned drizzle-kit migrations (F-09) — generated into `drizzle/`. */
const MIGRATIONS_FOLDER = path.resolve(process.cwd(), 'drizzle');

/**
 * Current persisted layout version. v6 adds additive columns
 * (`manor_settings.revision`, `chat_messages.hitl_json`/`is_intake`/`thread_id`)
 * and never re-triggers the destructive `< 5` upgrades (AGENTS §3.1).
 */
const SCHEMA_LAYOUT_VERSION = 6;

function resolveDatabaseUrl(): string {
  const configured = process.env.DATABASE_URL?.trim();
  if (configured && configured.length > 0) {
    // Preserve in-memory URLs untouched (AGENTS §3.1) — never path.resolve them.
    if (configured === 'file::memory:' || configured === ':memory:') {
      return 'file::memory:';
    }
    if (configured.startsWith('file:')) {
      const filePart = configured.slice('file:'.length);
      const absPath = path.isAbsolute(filePart)
        ? filePart
        : path.resolve(process.cwd(), filePart);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      return `file:${absPath}`;
    }
    return configured;
  }
  const defaultPath = path.resolve(process.cwd(), 'data', 'manor.db');
  fs.mkdirSync(path.dirname(defaultPath), { recursive: true });
  return `file:${defaultPath}`;
}

export function getLibsqlClient(): Client {
  if (!globalForDb.manorLibsqlClient) {
    const url = resolveDatabaseUrl();
    const authToken = process.env.LIBSQL_AUTH_TOKEN?.trim() || undefined;
    globalForDb.manorLibsqlClient = createClient({
      url,
      ...(authToken ? { authToken } : {}),
      // F-09: `timeout` is the busy timeout for local `file:` databases
      // (ignored remotely, AGENTS §3.1), and `concurrency: 1` gives the
      // pool a single connection so connection-level PRAGMAs (foreign_keys,
      // busy_timeout) apply to every operation — the pool default (20)
      // hands out fresh connections that never saw them.
      timeout: 5_000,
      concurrency: 1,
    });
  }
  return globalForDb.manorLibsqlClient;
}

export function getDb(): LibSQLDatabase {
  if (!globalForDb.manorDrizzleDb) {
    // Plain `select()` queries only — this drizzle-rc's libsql driver omits
    // the relational `schema` config (Omit<DrizzleConfig, 'schema'>), and
    // `db.query` is never used.
    globalForDb.manorDrizzleDb = drizzle({ client: getLibsqlClient() });
  }
  return globalForDb.manorDrizzleDb;
}

/**
 * One-time schema bootstrap (F-09):
 *  1. PRAGMAs — FKs always; WAL for local files only (preserves
 *     `file::memory:` and remote libSQL URLs, AGENTS §3.1). The busy
 *     timeout comes from the client itself (`timeout: 5000`).
 *  2. Versioned drizzle-kit migrations from `drizzle/` (journaled once —
 *     no more throwing DDL on every save).
 *  3. Guarded additive ALTERs for pre-journal legacy databases.
 */
async function bootstrapSchema(client: Client, db: LibSQLDatabase): Promise<void> {
  await client.execute('PRAGMA foreign_keys = ON;');
  const url = resolveDatabaseUrl();
  const isLocalFile =
    url.startsWith('file:') &&
    url !== 'file::memory:' &&
    !url.endsWith(':memory:');
  if (isLocalFile) {
    await client.execute('PRAGMA journal_mode = WAL;');
  }

  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

  // Safe additive migrations for pre-existing manor.db files (AGENTS §3.1).
  const additiveMigrations = [
    `ALTER TABLE manor_settings ADD COLUMN theme_id TEXT NOT NULL DEFAULT 'rosewater';`,
    `ALTER TABLE manor_settings ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;`,
    `ALTER TABLE chat_messages ADD COLUMN hitl_json TEXT;`,
    `ALTER TABLE chat_messages ADD COLUMN is_intake INTEGER NOT NULL DEFAULT 0;`,
    `ALTER TABLE chat_messages ADD COLUMN thread_id TEXT;`,
    `ALTER TABLE chat_messages ADD COLUMN suggested_task_updates_json TEXT;`,
    `ALTER TABLE chat_messages ADD COLUMN suggested_note_updates_json TEXT;`,
    `CREATE TABLE IF NOT EXISTS child_threads (
      thread_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      room_id TEXT NOT NULL,
      scope_version INTEGER NOT NULL,
      scope_fingerprint TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );`,
    `CREATE INDEX IF NOT EXISTS idx_child_threads_session ON child_threads (session_id);`,
    `CREATE INDEX IF NOT EXISTS idx_child_threads_expiry ON child_threads (expires_at);`,
    `CREATE TABLE IF NOT EXISTS video_library (
      id TEXT PRIMARY KEY,
      revision INTEGER NOT NULL DEFAULT 0,
      settings_json TEXT NOT NULL,
      entries_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
  ];
  for (const migration of additiveMigrations) {
    try {
      await client.execute(migration);
    } catch {
      // Column already exists — additive migrations are idempotent.
    }
  }
}

export async function ensureManorDb(): Promise<LibSQLDatabase> {
  const client = getLibsqlClient();
  const db = getDb();

  if (!globalForDb.manorDbInitPromise) {
    globalForDb.manorDbInitPromise = (async () => {
      await bootstrapSchema(client, db);
      globalForDb.manorSchemaReady = true;
      const existing = await db
        .select({ id: schema.manorSettings.id })
        .from(schema.manorSettings)
        .where(eq(schema.manorSettings.id, 'default'))
        .limit(1);

      if (existing.length === 0) {
        await writeManorStateToDb(DEFAULT_MANOR_STATE);
      }
    })();
    // Clear the cached promise on rejection so one transient failure does
    // not poison the process forever (AGENTS §3.1).
    globalForDb.manorDbInitPromise.catch(() => {
      globalForDb.manorDbInitPromise = undefined;
    });
  }

  await globalForDb.manorDbInitPromise;
  return db;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function readManorStateFromDb(): Promise<ManorState> {
  const db = await ensureManorDb();

  const [settingsRow] = await db
    .select()
    .from(schema.manorSettings)
    .where(eq(schema.manorSettings.id, 'default'))
    .limit(1);

  if (!settingsRow) {
    await writeManorStateToDb(DEFAULT_MANOR_STATE);
    return DEFAULT_MANOR_STATE;
  }

  const [
    roomRows,
    itemRows,
    noteRows,
    resourceRows,
    taskRows,
    workflowRows,
    chatRows,
  ] = await Promise.all([
    db.select().from(schema.rooms).orderBy(asc(schema.rooms.sortOrder)),
    db.select().from(schema.roomItems),
    db.select().from(schema.knowledgeNotes),
    db.select().from(schema.knowledgeResources),
    db.select().from(schema.roomTasks),
    db.select().from(schema.workflows).where(eq(schema.workflows.isActive, 1)).limit(1),
    db.select().from(schema.chatMessages).orderBy(asc(schema.chatMessages.sortOrder)),
  ]);

  const notesByRoom = new Map<string, KnowledgeNote[]>();
  for (const n of noteRows) {
    const arr = notesByRoom.get(n.roomId) ?? [];
    arr.push({
      id: n.id,
      title: n.title,
      content: n.content,
      tags: safeJsonParse<string[]>(n.tagsJson, []),
      pinned: n.pinned === 1,
      updatedAt: n.updatedAt,
    });
    notesByRoom.set(n.roomId, arr);
  }

  const resourcesByRoom = new Map<string, KnowledgeResource[]>();
  for (const r of resourceRows) {
    const arr = resourcesByRoom.get(r.roomId) ?? [];
    arr.push({
      id: r.id,
      title: r.title,
      kind: r.kind as KnowledgeResource['kind'],
      urlOrRef: r.urlOrRef,
      summary: r.summary,
    });
    resourcesByRoom.set(r.roomId, arr);
  }

  const tasksByRoom = new Map<string, RoomTask[]>();
  for (const t of taskRows) {
    const arr = tasksByRoom.get(t.roomId) ?? [];
    arr.push({
      id: t.id,
      title: t.title,
      completed: t.completed === 1,
      priority: t.priority as RoomTask['priority'],
      ...(t.dueDate ? { dueDate: t.dueDate } : {}),
    });
    tasksByRoom.set(t.roomId, arr);
  }

  const storedVersion = settingsRow.version ?? 1;
  // Earlier layout upgrades replaced saved room bounds and item transforms
  // with defaults. Preserve user data for all versions instead; version
  // advancement below remains transactional and does not alter the layout.
  const needsV4FloorAlignment = storedVersion < 5;

  const parsedRooms: ManorRoom[] = roomRows.map((row) => {
    const storedBounds = safeJsonParse(row.boundsJson, {
      cx: 0,
      cy: 0.95,
      cz: 0,
      width: 4.5,
      depth: 4.2,
      height: 3.4,
    });
    return {
      id: row.id,
      name: row.name,
      floor: (row.floor === 3 ? 3 : row.floor === 2 ? 2 : 1) as 1 | 2 | 3,
      description: row.description,
      bounds: storedBounds,
      wallColor: row.wallColor,
      trimColor: row.trimColor,
      rugColor: row.rugColor,
      floorMaterial: row.floorMaterial as FloorMaterialId,
      lampIntensity: row.lampIntensity,
      subAgentName: row.subAgentName,
      subAgentRole: row.subAgentRole,
      systemPrompt: row.systemPrompt,
      notes: notesByRoom.get(row.id) ?? [],
      resources: resourcesByRoom.get(row.id) ?? [],
      tasks: tasksByRoom.get(row.id) ?? [],
      isCustom: row.isCustom === 1,
      hidden: row.hidden === 1,
    };
  });

  const parsedItems: RoomItem[] = itemRows.map((row) => {
    return {
      id: row.id,
      roomId: row.roomId,
      type: row.type as RoomItem['type'],
      label: row.label,
      x: row.x,
      y: row.y,
      z: row.z,
      rotationY: row.rotationY,
      scale: row.scale,
      primaryColor: row.primaryColor,
      accentColor: row.accentColor,
      ...(row.linkedNoteId ? { linkedNoteId: row.linkedNoteId } : {}),
    };
  });

  const wfRow = workflowRows[0];
  const parsedWorkflow: StateGraphWorkflow = wfRow
    ? {
        id: wfRow.id,
        name: wfRow.name,
        description: wfRow.description,
        stateFields: safeJsonParse(
          wfRow.stateFieldsJson,
          DEFAULT_MANOR_STATE.workflow.stateFields,
        ),
        nodes: safeJsonParse(wfRow.nodesJson, DEFAULT_MANOR_STATE.workflow.nodes),
        edges: safeJsonParse(wfRow.edgesJson, DEFAULT_MANOR_STATE.workflow.edges),
        updatedAt: wfRow.updatedAt,
      }
    : DEFAULT_MANOR_STATE.workflow;

  const parsedChat: ChatMessage[] = chatRows.map((row) => ({
    id: row.id,
    role: row.role === 'user' ? 'user' : 'assistant',
    content: row.content,
    timestamp: row.timestamp,
    ...(row.stepsJson
      ? { steps: safeJsonParse<ChatMessage['steps']>(row.stepsJson, undefined) }
      : {}),
    ...(row.visitedRoomsJson
      ? {
          visitedRooms: safeJsonParse<string[]>(
            row.visitedRoomsJson,
            [],
          ),
        }
      : {}),
    ...(row.suggestedTasksJson
      ? {
          suggestedTasks: safeJsonParse<ChatMessage['suggestedTasks']>(
            row.suggestedTasksJson,
            undefined,
          ),
        }
      : {}),
    ...(row.suggestedNoteJson
      ? {
          suggestedNote: safeJsonParse<ChatMessage['suggestedNote']>(
            row.suggestedNoteJson,
            undefined,
          ),
        }
      : {}),
    ...(row.suggestedTaskUpdatesJson
      ? {
          suggestedTaskUpdates: safeJsonParse<ChatMessage['suggestedTaskUpdates']>(
            row.suggestedTaskUpdatesJson,
            undefined,
          ),
        }
      : {}),
    ...(row.suggestedNoteUpdatesJson
      ? {
          suggestedNoteUpdates: safeJsonParse<ChatMessage['suggestedNoteUpdates']>(
            row.suggestedNoteUpdatesJson,
            undefined,
          ),
        }
      : {}),
    ...(row.hitlJson
      ? {
          hitl: safeJsonParse<ChatMessage['hitl']>(row.hitlJson, undefined),
        }
      : {}),
    ...(row.isIntake === 1 ? { isIntake: true } : {}),
    ...(row.threadId ? { threadId: row.threadId } : {}),
  }));

  const result: ManorState = {
    version: Math.max(
      needsV4FloorAlignment ? 5 : settingsRow.version,
      SCHEMA_LAYOUT_VERSION,
    ),
    manorName: settingsRow.manorName,
    themeId: settingsRow.themeId || 'rosewater',
    revision: settingsRow.revision ?? 0,
    roofColor: settingsRow.roofColor,
    roofAccentColor: settingsRow.roofAccentColor,
    exteriorWallColor: settingsRow.exteriorWallColor,
    shutterColor: settingsRow.shutterColor,
    enableFloor3: settingsRow.enableFloor3 === 1,
    rooms: parsedRooms,
    items: parsedItems,
    fairy: safeJsonParse<FairyCustomization>(
      settingsRow.fairyJson,
      DEFAULT_MANOR_STATE.fairy,
    ),
    workflow: parsedWorkflow,
    chatHistory: parsedChat,
  };

  if (needsV4FloorAlignment) {
    try {
      await writeManorStateToDb(result);
    } catch (err) {
      // A concurrent writer may have won the alignment race — the additive
      // migration already ran, so the read result is still valid.
      if (!(err instanceof RevisionConflictError)) throw err;
    }
  }
  return result;
}

export async function writeManorStateToDb(
  state: ManorState,
): Promise<{ savedAt: string; revision: number }> {
  const db = getDb();
  const now = new Date().toISOString();

  // F-09: schema bootstrap runs exactly once per process — writes never
  // re-execute DDL. (Re-entrancy safe: the seed write inside ensureManorDb
  // sees manorSchemaReady already set, so no deadlock.)
  if (!globalForDb.manorSchemaReady) {
    await ensureManorDb();
  }

  const result = await db.transaction(async (tx) => {
    // Optimistic concurrency: state.revision (when present) must match the
    // stored revision; stale writers get a RevisionConflictError → 409.
    const [settingsRow] = await tx
      .select({ revision: schema.manorSettings.revision })
      .from(schema.manorSettings)
      .where(eq(schema.manorSettings.id, 'default'))
      .limit(1);
    const currentRevision = settingsRow?.revision ?? 0;
    if (
      typeof state.revision === 'number' &&
      state.revision !== currentRevision
    ) {
      throw new RevisionConflictError(currentRevision);
    }
    const nextRevision = currentRevision + 1;

    // Upsert settings
    await tx
      .insert(schema.manorSettings)
      .values({
        id: 'default',
        version: Math.max(state.version ?? SCHEMA_LAYOUT_VERSION, SCHEMA_LAYOUT_VERSION),
        manorName: state.manorName,
        themeId: state.themeId ?? 'rosewater',
        roofColor: state.roofColor,
        roofAccentColor: state.roofAccentColor,
        exteriorWallColor: state.exteriorWallColor,
        shutterColor: state.shutterColor,
        enableFloor3: state.enableFloor3 ? 1 : 0,
        fairyJson: JSON.stringify(state.fairy),
        revision: nextRevision,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: schema.manorSettings.id,
        set: {
          version: Math.max(
            state.version ?? SCHEMA_LAYOUT_VERSION,
            SCHEMA_LAYOUT_VERSION,
          ),
          manorName: state.manorName,
          themeId: state.themeId ?? 'rosewater',
          roofColor: state.roofColor,
          roofAccentColor: state.roofAccentColor,
          exteriorWallColor: state.exteriorWallColor,
          shutterColor: state.shutterColor,
          enableFloor3: state.enableFloor3 ? 1 : 0,
          fairyJson: JSON.stringify(state.fairy),
          revision: nextRevision,
          updatedAt: now,
        },
      });

    // Clear child tables then parent rooms inside transaction
    await tx.delete(schema.roomItems);
    await tx.delete(schema.knowledgeNotes);
    await tx.delete(schema.knowledgeResources);
    await tx.delete(schema.roomTasks);
    await tx.delete(schema.rooms);
    await tx.delete(schema.workflows);
    await tx.delete(schema.chatMessages);

    const validRoomIds = new Set<string>();

    for (let i = 0; i < state.rooms.length; i++) {
      const r = state.rooms[i];
      validRoomIds.add(r.id);
      await tx.insert(schema.rooms).values({
        id: r.id,
        name: r.name,
        floor: r.floor,
        description: r.description,
        boundsJson: JSON.stringify(r.bounds),
        wallColor: r.wallColor,
        trimColor: r.trimColor,
        rugColor: r.rugColor,
        floorMaterial: r.floorMaterial,
        lampIntensity: r.lampIntensity,
        subAgentName: r.subAgentName,
        subAgentRole: r.subAgentRole,
        systemPrompt: r.systemPrompt,
        isCustom: r.isCustom ? 1 : 0,
        hidden: r.hidden ? 1 : 0,
        sortOrder: i,
        updatedAt: now,
      });

      for (const n of r.notes) {
        await tx.insert(schema.knowledgeNotes).values({
          id: n.id,
          roomId: r.id,
          title: n.title,
          content: n.content,
          tagsJson: JSON.stringify(n.tags ?? []),
          pinned: n.pinned ? 1 : 0,
          updatedAt: n.updatedAt || now,
        });
      }

      for (const res of r.resources) {
        await tx.insert(schema.knowledgeResources).values({
          id: res.id,
          roomId: r.id,
          title: res.title,
          kind: res.kind,
          urlOrRef: res.urlOrRef,
          summary: res.summary ?? '',
          updatedAt: now,
        });
      }

      for (const t of r.tasks) {
        await tx.insert(schema.roomTasks).values({
          id: t.id,
          roomId: r.id,
          title: t.title,
          completed: t.completed ? 1 : 0,
          priority: t.priority,
          dueDate: t.dueDate ?? null,
          updatedAt: now,
        });
      }
    }

    for (const item of state.items) {
      if (!validRoomIds.has(item.roomId)) {
        throw new Error('Cannot save an item whose room does not exist.');
      }
      await tx.insert(schema.roomItems).values({
        id: item.id,
        roomId: item.roomId,
        type: item.type,
        label: item.label,
        x: item.x,
        y: item.y,
        z: item.z,
        rotationY: item.rotationY,
        scale: item.scale,
        primaryColor: item.primaryColor,
        accentColor: item.accentColor,
        linkedNoteId: item.linkedNoteId ?? null,
        updatedAt: now,
      });
    }

    await tx.insert(schema.workflows).values({
      id: state.workflow.id,
      name: state.workflow.name,
      description: state.workflow.description,
      stateFieldsJson: JSON.stringify(state.workflow.stateFields),
      nodesJson: JSON.stringify(state.workflow.nodes),
      edgesJson: JSON.stringify(state.workflow.edges),
      isActive: 1,
      updatedAt: state.workflow.updatedAt || now,
    });

    // F-09: persist the FULL chat history — the old `slice(-80)` silently
    // discarded older conversations on every save.
    const persistedChat = state.chatHistory;
    for (let i = 0; i < persistedChat.length; i++) {
      const m = persistedChat[i];
      await tx.insert(schema.chatMessages).values({
        id: m.id,
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
        stepsJson: m.steps ? JSON.stringify(m.steps) : null,
        visitedRoomsJson: m.visitedRooms ? JSON.stringify(m.visitedRooms) : null,
        suggestedTasksJson: m.suggestedTasks
          ? JSON.stringify(m.suggestedTasks)
          : null,
        suggestedNoteJson: m.suggestedNote
          ? JSON.stringify(m.suggestedNote)
          : null,
        suggestedTaskUpdatesJson: m.suggestedTaskUpdates
          ? JSON.stringify(m.suggestedTaskUpdates)
          : null,
        suggestedNoteUpdatesJson: m.suggestedNoteUpdates
          ? JSON.stringify(m.suggestedNoteUpdates)
          : null,
        hitlJson: m.hitl ? JSON.stringify(m.hitl) : null,
        isIntake: m.isIntake ? 1 : 0,
        threadId: m.threadId ?? null,
        sortOrder: i,
      });
    }

    return { savedAt: now, revision: nextRevision };
  });

  return result;
}

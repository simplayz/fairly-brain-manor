import fs from 'fs';
import path from 'path';
import { createClient, Client } from '@libsql/client';
import { asc, eq } from 'drizzle-orm';
import { drizzle, LibSQLDatabase } from 'drizzle-orm/libsql';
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
};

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
    });
  }
  return globalForDb.manorLibsqlClient;
}

export function getDb(): LibSQLDatabase {
  if (!globalForDb.manorDrizzleDb) {
    globalForDb.manorDrizzleDb = drizzle({ client: getLibsqlClient() });
  }
  return globalForDb.manorDrizzleDb;
}

async function createTables(client: Client): Promise<void> {
  await client.execute('PRAGMA foreign_keys = ON;');
  await client.executeMultiple(`
    CREATE TABLE IF NOT EXISTS manor_settings (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL DEFAULT 1,
      manor_name TEXT NOT NULL,
      theme_id TEXT NOT NULL DEFAULT 'rosewater',
      roof_color TEXT NOT NULL,
      roof_accent_color TEXT NOT NULL,
      exterior_wall_color TEXT NOT NULL,
      shutter_color TEXT NOT NULL,
      enable_floor_3 INTEGER NOT NULL DEFAULT 0,
      fairy_json TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      floor INTEGER NOT NULL DEFAULT 1,
      description TEXT NOT NULL DEFAULT '',
      bounds_json TEXT NOT NULL,
      wall_color TEXT NOT NULL,
      trim_color TEXT NOT NULL,
      rug_color TEXT NOT NULL,
      floor_material TEXT NOT NULL DEFAULT 'oak',
      lamp_intensity REAL NOT NULL DEFAULT 1.4,
      sub_agent_name TEXT NOT NULL,
      sub_agent_role TEXT NOT NULL,
      system_prompt TEXT NOT NULL,
      is_custom INTEGER NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS room_items (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      type TEXT NOT NULL,
      label TEXT NOT NULL,
      x REAL NOT NULL DEFAULT 0,
      y REAL NOT NULL DEFAULT 0,
      z REAL NOT NULL DEFAULT 0,
      rotation_y REAL NOT NULL DEFAULT 0,
      scale REAL NOT NULL DEFAULT 1,
      primary_color TEXT NOT NULL,
      accent_color TEXT NOT NULL,
      linked_note_id TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS knowledge_notes (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      pinned INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS knowledge_resources (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'link',
      url_or_ref TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS room_tasks (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      title TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      priority TEXT NOT NULL DEFAULT 'medium',
      due_date TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS workflows (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      state_fields_json TEXT NOT NULL,
      nodes_json TEXT NOT NULL,
      edges_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      steps_json TEXT,
      visited_rooms_json TEXT,
      suggested_tasks_json TEXT,
      suggested_note_json TEXT,
      hitl_json TEXT,
      is_intake INTEGER NOT NULL DEFAULT 0,
      thread_id TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
  `);

  // Safe additive migrations for pre-existing manor.db files (AGENTS §3.1).
  const additiveMigrations = [
    `ALTER TABLE manor_settings ADD COLUMN theme_id TEXT NOT NULL DEFAULT 'rosewater';`,
    `ALTER TABLE manor_settings ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;`,
    `ALTER TABLE chat_messages ADD COLUMN hitl_json TEXT;`,
    `ALTER TABLE chat_messages ADD COLUMN is_intake INTEGER NOT NULL DEFAULT 0;`,
    `ALTER TABLE chat_messages ADD COLUMN thread_id TEXT;`,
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
      await createTables(client);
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
  const needsV2LayoutUpgrade = storedVersion < 2;
  const needsV3ParlorUpgrade = storedVersion < 3;
  const needsV4FloorAlignment = storedVersion < 5;
  const defaultRoomBoundsById = new Map(
    DEFAULT_MANOR_STATE.rooms.map((r) => [r.id, r.bounds]),
  );
  const defaultItemsById = new Map(
    DEFAULT_MANOR_STATE.items.map((it) => [it.id, it]),
  );

  const parsedRooms: ManorRoom[] = roomRows.map((row) => {
    const storedBounds = safeJsonParse(row.boundsJson, {
      cx: 0,
      cy: 0.95,
      cz: 0,
      width: 4.5,
      depth: 4.2,
      height: 3.4,
    });
    const upgradedBounds =
      (needsV2LayoutUpgrade || needsV4FloorAlignment) && row.isCustom === 0
        ? defaultRoomBoundsById.get(row.id) ?? storedBounds
        : storedBounds;
    const isOldTurretName =
      needsV4FloorAlignment && row.id === 'turret' && row.name === 'Garden Turret';
    return {
      id: row.id,
      name: isOldTurretName ? 'VFS Vault' : row.name,
      floor: (row.floor === 3 ? 3 : row.floor === 2 ? 2 : 1) as 1 | 2 | 3,
      description: isOldTurretName
        ? DEFAULT_MANOR_STATE.rooms.find((r) => r.id === 'turret')?.description ??
          row.description
        : row.description,
      bounds: upgradedBounds,
      wallColor: row.wallColor,
      trimColor: row.trimColor,
      rugColor: row.rugColor,
      floorMaterial: row.floorMaterial as FloorMaterialId,
      lampIntensity: row.lampIntensity,
      subAgentName: isOldTurretName ? 'VFS Curator' : row.subAgentName,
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
    const isParlorDefault = needsV3ParlorUpgrade && row.roomId === 'parlor';
    const isTurretV4Default = needsV4FloorAlignment && row.roomId === 'turret';
    const def =
      needsV2LayoutUpgrade || isParlorDefault || isTurretV4Default
        ? defaultItemsById.get(row.id)
        : undefined;
    return {
      id: row.id,
      roomId: row.roomId,
      type: row.type as RoomItem['type'],
      label: row.label,
      x: def ? def.x : row.x,
      y: def ? def.y : row.y,
      z: def ? def.z : row.z,
      rotationY: def ? def.rotationY : row.rotationY,
      scale: def ? def.scale : row.scale,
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
  const client = getLibsqlClient();
  const db = getDb();
  const now = new Date().toISOString();

  await createTables(client);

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
      if (!validRoomIds.has(item.roomId)) continue;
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

    const recentChat = state.chatHistory.slice(-80);
    for (let i = 0; i < recentChat.length; i++) {
      const m = recentChat[i];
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

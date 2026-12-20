import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'child-migration-'));
const GLOBAL_KEYS = [
  'manorLibsqlClient',
  'manorDrizzleDb',
  'manorDbInitPromise',
  'manorSchemaReady',
] as const;

async function loadFreshDbModule(databaseUrl: string) {
  const globals = globalThis as unknown as Record<string, unknown>;
  const previous = globals.manorLibsqlClient as Client | undefined;
  previous?.close();
  for (const key of GLOBAL_KEYS) delete globals[key];
  process.env.DATABASE_URL = databaseUrl;
  vi.resetModules();
  return import('@/lib/db');
}

async function tableNames(client: Client) {
  const rows = await client.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
  );
  return rows.rows.map((row) => String(row.name));
}

async function indexNames(client: Client) {
  const rows = await client.execute(
    "SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name",
  );
  return rows.rows.map((row) => String(row.name));
}

afterAll(() => {
  const globals = globalThis as unknown as Record<string, unknown>;
  (globals.manorLibsqlClient as Client | undefined)?.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

describe('child thread migration bootstrap', () => {
  it('applies cleanly to a fresh database and seeds the complete adult manor', async () => {
    const url = `file:${path.join(TMP, 'fresh.db')}`;
    const dbModule = await loadFreshDbModule(url);
    await dbModule.ensureManorDb();
    const client = dbModule.getLibsqlClient();

    expect(await tableNames(client)).toContain('child_threads');
    expect(await tableNames(client)).toContain('video_library');
    expect(await indexNames(client)).toEqual(expect.arrayContaining([
      'idx_child_threads_session',
      'idx_child_threads_expiry',
    ]));
    const migrations = await client.execute(
      'SELECT name FROM __drizzle_migrations ORDER BY name',
    );
    expect(migrations.rows).toHaveLength(6);
    expect(migrations.rows.map((row) => String(row.name))).toEqual(expect.arrayContaining([
      '20261218054617_child_session_threads',
      '20261218120000_parent_video_library',
    ]));

    const state = await dbModule.readManorStateFromDb();
    expect(state.rooms.some((room) => room.id === 'observatory' && room.hidden)).toBe(true);
    expect(state.manorName).toBe(DEFAULT_MANOR_STATE.manorName);

    // A second bootstrap in the same process is a no-op, not a DDL rerun.
    await dbModule.ensureManorDb();
    const repeated = await client.execute('SELECT name FROM __drizzle_migrations');
    expect(repeated.rows).toHaveLength(6);
  });

  it('upgrades the previous four-migration legacy schema without losing sentinel data', async () => {
    const migrationsRoot = path.resolve(process.cwd(), 'drizzle');
    const previousRoot = path.join(TMP, 'previous-migrations');
    fs.mkdirSync(previousRoot, { recursive: true });
    const previous = fs.readdirSync(migrationsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .slice(0, 4);
    expect(previous).toHaveLength(4);
    expect(previous).not.toContain('20261218054617_child_session_threads');
    for (const name of previous) {
      fs.cpSync(path.join(migrationsRoot, name), path.join(previousRoot, name), {
        recursive: true,
      });
    }

    const url = `file:${path.join(TMP, 'legacy.db')}`;
    const legacyClient = createClient({ url });
    await migrate(drizzle({ client: legacyClient }), {
      migrationsFolder: previousRoot,
    });
    const now = new Date().toISOString();
    await legacyClient.execute({
      sql: `INSERT INTO manor_settings (
        id, version, manor_name, theme_id, roof_color, roof_accent_color,
        exterior_wall_color, shutter_color, enable_floor_3, fairy_json,
        revision, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        'default', 6, 'Legacy sentinel manor', 'twilight', '#1', '#2', '#3',
        '#4', 1, JSON.stringify(DEFAULT_MANOR_STATE.fairy), 17, now,
      ],
    });
    await legacyClient.execute({
      sql: `INSERT INTO rooms (
        id, name, floor, description, bounds_json, wall_color, trim_color,
        rug_color, floor_material, lamp_intensity, sub_agent_name,
        sub_agent_role, system_prompt, is_custom, hidden, sort_order, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        'legacy-room', 'Legacy sentinel room', 1, 'keep me', '{}', '#1', '#2',
        '#3', 'oak', 1.4, 'Guide', 'reading', 'Be kind', 1, 0, 0, now,
      ],
    });
    await legacyClient.execute({
      sql: `INSERT INTO knowledge_notes (
        id, room_id, title, content, tags_json, pinned, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [
        'legacy-note', 'legacy-room', 'Legacy sentinel note',
        'This content must survive the child migration', '["legacy"]', 1, now,
      ],
    });
    expect(await tableNames(legacyClient)).not.toContain('child_threads');
    legacyClient.close();

    const dbModule = await loadFreshDbModule(url);
    await dbModule.ensureManorDb();
    const client = dbModule.getLibsqlClient();
    expect(await tableNames(client)).toContain('child_threads');
    expect(await tableNames(client)).toContain('video_library');
    expect(await indexNames(client)).toEqual(expect.arrayContaining([
      'idx_child_threads_session',
      'idx_child_threads_expiry',
    ]));
    const migrations = await client.execute(
      'SELECT name FROM __drizzle_migrations ORDER BY name',
    );
    expect(migrations.rows).toHaveLength(6);
    expect(migrations.rows.map((row) => String(row.name))).toContain('20261218120000_parent_video_library');

    const state = await dbModule.readManorStateFromDb();
    expect(state.manorName).toBe('Legacy sentinel manor');
    expect(state.revision).toBe(17);
    expect(state.themeId).toBe('twilight');
    expect(state.rooms).toHaveLength(1);
    expect(state.rooms[0]).toMatchObject({
      id: 'legacy-room',
      name: 'Legacy sentinel room',
      isCustom: true,
    });
    expect(state.rooms[0].notes[0]).toMatchObject({
      id: 'legacy-note',
      content: 'This content must survive the child migration',
      pinned: true,
    });
  });
});

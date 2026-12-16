import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manor-legacy-'));
const dbPath = path.join(dir, 'legacy.db');
process.env.DATABASE_URL = `file:${dbPath}`;

// Construct an unjournaled legacy SQLite layout, lacking the additive v6
// columns. The existing migration is IF NOT EXISTS and must not replace rows.
const client = createClient({ url: `file:${dbPath}` });
const migration = fs.readFileSync(
  path.join(process.cwd(), 'drizzle/20261216015924_familiar_preak/migration.sql'),
  'utf8',
).replace(/^\s*`(?:theme_id|revision|hitl_json|is_intake|thread_id)`[^\n]*\n/gm, '');
for (const statement of migration.split('--> statement-breakpoint')) {
  if (statement.trim()) await client.execute(statement);
}
await client.execute({
  sql: `INSERT INTO manor_settings (id, version, manor_name, roof_color, roof_accent_color,
    exterior_wall_color, shutter_color, enable_floor_3, fairy_json, updated_at)
    VALUES ('default', 5, 'Legacy Manor', '#111111', '#222222', '#333333', '#444444', 0, ?, '2026-01-01')`,
  args: [JSON.stringify({ name: 'Legacy Fairy' })],
});
await client.execute({
  sql: `INSERT INTO rooms (id,name,floor,description,bounds_json,wall_color,trim_color,rug_color,
    floor_material,lamp_intensity,sub_agent_name,sub_agent_role,system_prompt,is_custom,hidden,sort_order,updated_at)
    VALUES ('legacy-room','Hidden Room',3,'Preserve me',?,'#112233','#223344','#334455',
    'slate',0.75,'Agent','Role','Prompt',1,1,0,'2026-01-01')`,
  args: [JSON.stringify({ cx: 1, cy: 2, cz: 3, width: 4, depth: 5, height: 6 })],
});
await client.execute(`INSERT INTO room_items (id,room_id,type,label,x,y,z,rotation_y,scale,primary_color,accent_color,updated_at)
  VALUES ('legacy-chair','legacy-room','chair','Saved chair',1.2,0.3,-0.8,0.9,1.4,'#abcdef','#123456','2026-01-01')`);
client.close();

const { readManorStateFromDb, writeManorStateToDb, getLibsqlClient } = await import('@/lib/db');

afterAll(() => {
  getLibsqlClient().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('legacy SQLite persistence', () => {
  it('applies additive bootstrap without losing room and furniture data', async () => {
    const state = await readManorStateFromDb();
    expect(state.manorName).toBe('Legacy Manor');
    expect(state.themeId).toBe('rosewater');
    expect(state.rooms[0]).toMatchObject({ id: 'legacy-room', hidden: true, floor: 3, isCustom: true,
      bounds: { cx: 1, cy: 2, cz: 3, width: 4, depth: 5, height: 6 } });
    expect(state.items[0]).toMatchObject({ id: 'legacy-chair', roomId: 'legacy-room', x: 1.2,
      y: 0.3, z: -0.8, rotationY: 0.9, scale: 1.4, primaryColor: '#abcdef', accentColor: '#123456' });
    await writeManorStateToDb({ ...state, manorName: 'Updated Legacy Manor' });
    const reloaded = await readManorStateFromDb();
    expect(reloaded.manorName).toBe('Updated Legacy Manor');
    expect(reloaded.rooms[0]).toEqual(state.rooms[0]);
    expect(reloaded.items[0]).toEqual(state.items[0]);
  });
  it('preserves customized default room and item transforms when upgrading a pre-v5 layout', async () => {
    const { DEFAULT_MANOR_STATE } = await import('@/lib/default-data');
    const current = await readManorStateFromDb();
    const defaultItem = DEFAULT_MANOR_STATE.items.find((item) => item.roomId === 'turret');
    if (!defaultItem) throw new Error('Expected a turret fixture item');
    const room = {
      ...current.rooms[0], id: 'turret', name: 'Garden Turret', description: 'User description',
      isCustom: false, subAgentName: 'My agent', bounds: { cx: 12, cy: 13, cz: 14, width: 7, depth: 8, height: 9 },
    };
    const item = { ...defaultItem, x: 3.1, y: 0.4, z: -1.9, rotationY: 2.1, scale: 1.6, linkedNoteId: undefined };
    await writeManorStateToDb({ ...current, rooms: [room], items: [item] });
    await getLibsqlClient().execute("UPDATE manor_settings SET version = 1 WHERE id = 'default'");
    const upgraded = await readManorStateFromDb();
    expect(upgraded.version).toBeGreaterThanOrEqual(5);
    expect(upgraded.rooms[0]).toMatchObject({ name: 'Garden Turret', description: 'User description', subAgentName: 'My agent', bounds: room.bounds });
    expect(upgraded.items[0]).toMatchObject({ x: 3.1, y: 0.4, z: -1.9, rotationY: 2.1, scale: 1.6 });
    const reread = await readManorStateFromDb();
    expect(reread.rooms[0].bounds).toEqual(room.bounds);
    expect(reread.items[0]).toMatchObject({ x: 3.1, y: 0.4, z: -1.9, rotationY: 2.1, scale: 1.6 });
  });

});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// Isolated SQLite file — set before the db module loads (process-global client).
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'f09-db-'));
process.env.DATABASE_URL = `file:${path.join(TMP, 'manor.db')}`;

const {
  ensureManorDb,
  getLibsqlClient,
  readManorStateFromDb,
  writeManorStateToDb,
} = await import('@/lib/db');
const { DEFAULT_MANOR_STATE } = await import('@/lib/default-data');

describe('F-09 DB hardening', () => {
  it('clears the init promise on rejection so a transient failure recovers', async () => {
    const client = getLibsqlClient();
    const spy = vi
      .spyOn(client, 'execute')
      .mockRejectedValueOnce(new Error('transient disk hiccup'));

    await expect(ensureManorDb()).rejects.toThrow('transient disk hiccup');

    // The cached init promise must have been cleared — retry succeeds.
    await expect(ensureManorDb()).resolves.toBeDefined();
    const busyA = await client.execute('PRAGMA busy_timeout;');
    expect(Number(busyA.rows[0].timeout)).toBe(5000);
    const state = await readManorStateFromDb();
    // The busy timeout must survive subsequent operations: the client pools
    // connections, so a fresh pooled connection would reset it to 0.
    const busyB = await client.execute('PRAGMA busy_timeout;');
    expect(Number(busyB.rows[0].timeout)).toBe(5000);
    expect(state.manorName.length).toBeGreaterThan(0);
    spy.mockRestore();
  });

  it('enables WAL and a 5s busy_timeout on local files', async () => {
    await ensureManorDb();
    const client = getLibsqlClient();
    const wal = await client.execute('PRAGMA journal_mode;');
    expect(String(wal.rows[0].journal_mode).toLowerCase()).toBe('wal');
    const busy = await client.execute('PRAGMA busy_timeout;');
    expect(Number(busy.rows[0].timeout)).toBe(5000);
  });

  it('creates room_id indexes from the versioned migration', async () => {
    await ensureManorDb();
    const client = getLibsqlClient();
    const rows = (
      await client.execute(
        `SELECT name FROM sqlite_master
         WHERE type = 'index' AND name LIKE 'idx_%'`,
      )
    ).rows;
    const names = rows.map((r) => String(r.name));
    for (const expected of [
      'idx_room_items_room',
      'idx_knowledge_notes_room',
      'idx_knowledge_resources_room',
      'idx_room_tasks_room',
      'idx_chat_messages_sort',
    ]) {
      expect(names).toContain(expected);
    }
  });

  it('persists the full chat history (no silent 80-message truncation)', async () => {
    await ensureManorDb();
    const base = await readManorStateFromDb();
    const chat = Array.from({ length: 120 }, (_, i) => ({
      id: `m-${i}`,
      role: 'user' as const,
      content: `message ${i}`,
      timestamp: new Date(Date.now() + i).toISOString(),
    }));
    await writeManorStateToDb({ ...base, chatHistory: chat });

    const reread = await readManorStateFromDb();
    expect(reread.chatHistory).toHaveLength(120);
    expect(reread.chatHistory[0].content).toBe('message 0');
    expect(reread.chatHistory[119].content).toBe('message 119');
  });

  it('never re-runs DDL on writes after bootstrap', async () => {
    await ensureManorDb();
    const client = getLibsqlClient();
    const base = await readManorStateFromDb();

    const spy = vi.spyOn(client, 'execute');
    await writeManorStateToDb({ ...base, manorName: 'No-DDL Manor' });
    const ddlCalls = spy.mock.calls.filter(([sql]) =>
      /\b(CREATE|ALTER|PRAGMA)\b/i.test(String(sql)),
    );
    expect(ddlCalls).toHaveLength(0);
    spy.mockRestore();

    const reread = await readManorStateFromDb();
    expect(reread.manorName).toBe('No-DDL Manor');
  });

  it('keeps revision CAS semantics across the new write path', async () => {
    await ensureManorDb();
    const base = await readManorStateFromDb();
    const first = await writeManorStateToDb({
      ...base,
      revision: base.revision,
      manorName: 'CAS One',
    });
    expect(first.revision).toBe((base.revision ?? 0) + 1);

    await expect(
      writeManorStateToDb({
        ...base,
        revision: base.revision, // stale — CAS must 409
        manorName: 'Stale Write',
      }),
    ).rejects.toMatchObject({ currentRevision: first.revision });

    const reread = await readManorStateFromDb();
    expect(reread.manorName).toBe('CAS One');
    expect(DEFAULT_MANOR_STATE.manorName.length).toBeGreaterThan(0);
  });
});

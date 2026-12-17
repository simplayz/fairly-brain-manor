import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createDeepAgent } from 'deepagents';
import { FakeToolCallingModel } from 'langchain';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manor-vfs-'));
process.env.DATABASE_URL = `file:${path.join(dir, 'manor.db')}`;
const { ManorReadOnlyBackend, vfsId } = await import('@/lib/adapters/vfs/manor-backend');
const { readManorStateFromDb, writeManorStateToDb, getLibsqlClient } = await import('@/lib/db');
const { proposeProfileChange, decideProfileProposal, forgetProfileKey } = await import('@/lib/db/profile');

afterAll(() => { getLibsqlClient().close(); fs.rmSync(dir, { recursive: true, force: true }); });
const library = `/rooms/${vfsId('library')}`;
const notePath = `${library}/notes/${vfsId('note-lib-1')}.json`;
const parlorNote = `/rooms/${vfsId('parlor')}/notes/${vfsId('note-par-1')}.json`;

describe('scoped read-only Manor VFS', () => {
  it('lists and reads scoped room knowledge without exposing other rooms or profile by default', async () => {
    const backend = new ManorReadOnlyBackend({ roomIds: ['library'] });
    expect((await backend.ls('/')).files?.map((entry) => entry.path)).toEqual(['/rooms/']);
    expect((await backend.ls('/rooms')).files?.map((entry) => entry.path)).toEqual([`${library}/`]);
    const file = await backend.readRaw(notePath);
    expect(file.data?.content).toContain('Second Brain Architecture');
    expect((await backend.readRaw(parlorNote)).error).toBe('VFS file not found.');
    expect((await backend.ls('/profile')).error).toBe('VFS directory not found.');
    expect((await backend.glob('**/*.json')).files?.some((entry) => entry.path === parlorNote)).toBe(false);
  });

  it('reflects confirmed profile changes but never exposes pending proposals', async () => {
    const backend = new ManorReadOnlyBackend({ roomIds: [], includeProfile: true });
    const profilePath = `/profile/${vfsId('goal')}.json`;
    const proposal = await proposeProfileChange({ key: 'goal', value: 'Approved focus', operation: 'set', reason: 'Review', source: 'user' });
    expect((await backend.read(profilePath)).error).toBe('VFS file not found.');
    await decideProfileProposal(proposal.id, 'approve');
    expect((await backend.read(profilePath)).content).toContain('Approved focus');
    const pending = await proposeProfileChange({ key: 'goal', value: 'Unapproved private proposal', operation: 'set', reason: 'Review', source: 'assistant' });
    expect((await backend.read(profilePath)).content).not.toContain('Unapproved private proposal');
    expect((await backend.grep('Unapproved private proposal')).matches).toEqual([]);
    await decideProfileProposal(pending.id, 'reject');
    await forgetProfileKey('goal');
    expect((await backend.read(profilePath)).error).toBe('VFS file not found.');
  });

  it('rejects traversal, encoded traversal, writes, invalid search and unsupported patterns', async () => {
    const backend = new ManorReadOnlyBackend({ roomIds: ['library'] });
    for (const p of ['/rooms/../profile/x', '/rooms/%2e%2e/profile', '/rooms\\library', '//rooms', 'rooms', '/rooms/./x']) {
      expect((await backend.read(p)).error).toBeDefined();
      expect((await backend.ls(p)).error).toBeDefined();
    }
    expect((await backend.write(notePath, 'replace')).error).toContain('read-only');
    expect((await backend.edit(notePath, 'x', 'y')).error).toContain('read-only');
    expect((await backend.delete(notePath)).error).toContain('read-only');
    expect((await backend.glob('**/{foo,bar}')).error).toBeDefined();
    expect((await backend.grep('')).error).toBeDefined();
    expect((await backend.read(notePath, -1, 5)).error).toBeDefined();
    expect((await backend.read(notePath, 0, 0)).error).toBeDefined();
  });

  it('paginates reads, limits matches, and supports safe literal glob and search', async () => {
    const backend = new ManorReadOnlyBackend({ roomIds: ['library'] });
    const result = await backend.read(notePath, 0, 2);
    expect(result.startLine).toBe(1);
    expect(result.endLine).toBe(2);
    expect(result.nextOffset).toBe(2);
    expect((await backend.read(notePath, 2, 2)).startLine).toBe(3);
    expect((await backend.glob('**/*.json')).files?.some((entry) => entry.path === notePath)).toBe(true);
    expect((await backend.glob('*.json', `${library}/notes`)).files?.some((entry) => entry.path === notePath)).toBe(true);
    expect((await backend.grep('SECOND BRAIN', library, '*.json', 1, { ignoreCase: true })).matches?.[0].path).toBe(notePath);
    expect((await backend.grep('Second Brain', notePath)).matches?.[0].path).toBe(notePath);
  });

  it('uses encoded identifiers, returns live updates and flags truncated data', async () => {
    const base = await readManorStateFromDb();
    const note = { id: '../hostile', title: 'Traversal test', content: 'private '.repeat(3000), tags: [], pinned: false, updatedAt: '2026-01-01T00:00:00.000Z' };
    await writeManorStateToDb({ ...base, rooms: base.rooms.map((room) => room.id === 'library' ? { ...room, notes: [...room.notes, note] } : room) });
    const backend = new ManorReadOnlyBackend({ roomIds: ['library'] });
    const noteFile = `${library}/notes/${vfsId(note.id)}.json`;
    const raw = await backend.readRaw(noteFile);
    expect(raw.data?.content).toContain('truncated_fields');
    expect(raw.data?.content).toContain('Traversal test');
    expect(noteFile).not.toContain('..');
    expect((await backend.ls(`${library}/notes`)).files?.some((entry) => entry.path === noteFile)).toBe(true);
  });

  it('reflects deleted knowledge on a new backend instance', async () => {
    const before = await readManorStateFromDb();
    const file = `${library}/notes/${vfsId('../hostile')}.json`;
    await writeManorStateToDb({ ...before, rooms: before.rooms.map((room) => room.id === 'library' ? { ...room, notes: room.notes.filter((note) => note.id !== '../hostile') } : room) });
    const reloaded = new ManorReadOnlyBackend({ roomIds: ['library'] });
    expect((await reloaded.readRaw(file)).error).toBe('VFS file not found.');
  });

  it('fails closed rather than silently omitting files when scope exceeds its budget', async () => {
    const before = await readManorStateFromDb();
    const notes = Array.from({ length: 1001 }, (_, index) => ({ id: `budget-${index}`, title: 'Budget', content: 'x', tags: [], pinned: false, updatedAt: '2026-01-01T00:00:00.000Z' }));
    try {
      await writeManorStateToDb({ ...before, rooms: before.rooms.map((room) => room.id === 'library' ? { ...room, notes: [...room.notes, ...notes] } : room) });
      const backend = new ManorReadOnlyBackend({ roomIds: ['library'] });
      expect((await backend.ls('/')).error).toContain('file limit');
      expect((await backend.read(notePath)).error).toContain('file limit');
      expect((await backend.grep('Budget')).error).toContain('file limit');
    } finally {
      await writeManorStateToDb({ ...before, revision: (await readManorStateFromDb()).revision });
    }
  });

  it('works with DeepAgents filesystem tools while refusing mutations', async () => {
    const backend = new ManorReadOnlyBackend({ roomIds: ['library'] });
    const model = new FakeToolCallingModel({ toolCalls: [
      [{ name: 'read_file', args: { file_path: notePath }, id: 'read-1' }],
      [{ name: 'write_file', args: { file_path: notePath, content: 'overwrite' }, id: 'write-1' }],
      [],
    ] });
    const agent = createDeepAgent({ model, tools: [], backend, systemPrompt: 'Use tools only.' });
    const result = await agent.invoke({ messages: [{ role: 'user', content: 'read then write' }] }, { recursionLimit: 30 });
    const messages = result.messages.filter((message) => message._getType() === 'tool');
    expect(messages.some((message) => JSON.stringify(message.content).includes('Second Brain Architecture'))).toBe(true);
    expect(messages.some((message) => JSON.stringify(message.content).includes('read-only'))).toBe(true);
    expect((await backend.readRaw(notePath)).data?.content).toContain('Second Brain Architecture');
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'manor-profile-'));
process.env.DATABASE_URL = `file:${path.join(dir, 'manor.db')}`;
const { readConfirmedProfile, listPendingProfileProposals, proposeProfileChange, decideProfileProposal } = await import('@/lib/db/profile');
const { readManorStateFromDb, writeManorStateToDb, getLibsqlClient } = await import('@/lib/db');

afterAll(() => {
  getLibsqlClient().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const set = (key: string, value: string) => ({ key, value, operation: 'set' as const, reason: 'User review required', source: 'assistant' as const });

describe('profile proposal persistence and user control', () => {
  it('keeps proposed values separate until approval and records provenance', async () => {
    expect(await readConfirmedProfile()).toEqual([]);
    const proposal = await proposeProfileChange(set('focus', 'Creative work'));
    expect(await readConfirmedProfile()).toEqual([]);
    expect(await listPendingProfileProposals()).toContainEqual(proposal);
    expect(await decideProfileProposal(proposal.id, 'approve')).toEqual({ id: proposal.id, status: 'approved' });
    expect(await readConfirmedProfile()).toEqual([expect.objectContaining({ key: 'focus', value: 'Creative work', revision: 1, sourceProposalId: proposal.id })]);
    expect(await listPendingProfileProposals()).toEqual([]);
    await expect(decideProfileProposal(proposal.id, 'approve')).rejects.toMatchObject({ code: 'already_decided' });
  });

  it('rejects changes without updating facts, and stale proposals cannot overwrite newer facts', async () => {
    const stale = await proposeProfileChange(set('focus', 'Old suggestion'));
    const winner = await proposeProfileChange(set('focus', 'New focus'));
    await decideProfileProposal(winner.id, 'approve');
    await expect(decideProfileProposal(stale.id, 'approve')).rejects.toMatchObject({ code: 'stale' });
    expect((await readConfirmedProfile())[0]).toMatchObject({ value: 'New focus', revision: 2 });
    await decideProfileProposal(stale.id, 'reject');
    expect((await readConfirmedProfile())[0].value).toBe('New focus');
  });

  it('uses tombstone revisions to prevent deleted facts from being resurrected by stale proposals', async () => {
    const stale = await proposeProfileChange(set('focus', 'Stale resurrection'));
    const deletion = await proposeProfileChange({ key: 'focus', operation: 'delete', reason: 'Remove fact', source: 'user' });
    await decideProfileProposal(deletion.id, 'approve');
    expect(await readConfirmedProfile()).toEqual([]);
    await expect(decideProfileProposal(stale.id, 'approve')).rejects.toMatchObject({ code: 'stale' });
    await decideProfileProposal(stale.id, 'reject');
    const newValue = await proposeProfileChange(set('focus', 'Fresh focus'));
    expect(newValue.baseRevision).toBe(3);
    await decideProfileProposal(newValue.id, 'approve');
    expect((await readConfirmedProfile())[0]).toMatchObject({ value: 'Fresh focus', revision: 4 });
  });

  it('validates untrusted proposals and decisions without creating records', async () => {
    const before = await listPendingProfileProposals();
    for (const invalid of [
      set('../profile', 'x'), set('valid', ''), set('valid', 'x'.repeat(4001)),
      { ...set('valid', 'x'), admin: true }, { ...set('valid', 'x'), source: 'unknown' },
    ]) await expect(proposeProfileChange(invalid)).rejects.toThrow();
    await expect(decideProfileProposal('not-a-uuid', 'approve')).rejects.toThrow();
    expect(await listPendingProfileProposals()).toEqual(before);
  });

  it('does not erase confirmed profile during whole-manor snapshot writes', async () => {
    const state = await readManorStateFromDb();
    const profile = await readConfirmedProfile();
    await writeManorStateToDb({ ...state, manorName: 'Profile-safe save' });
    expect(await readConfirmedProfile()).toEqual(profile);
    expect((await readManorStateFromDb()).manorName).toBe('Profile-safe save');
  });

  it('allows only one of two concurrent decisions to apply', async () => {
    const proposal = await proposeProfileChange(set('concurrent', 'Once'));
    const results = await Promise.allSettled([
      decideProfileProposal(proposal.id, 'approve'),
      decideProfileProposal(proposal.id, 'approve'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect((await readConfirmedProfile()).find((entry) => entry.key === 'concurrent')).toMatchObject({ value: 'Once', revision: 1 });
  });
  it('retains confirmed facts and pending proposals after reopening the database', async () => {
    const pending = await proposeProfileChange(set('restart', 'Awaiting approval'));
    const confirmed = await readConfirmedProfile();
    getLibsqlClient().close();
    const globals = globalThis as unknown as {
      manorLibsqlClient?: unknown; manorDrizzleDb?: unknown;
      manorDbInitPromise?: unknown; manorSchemaReady?: boolean;
    };
    delete globals.manorLibsqlClient;
    delete globals.manorDrizzleDb;
    delete globals.manorDbInitPromise;
    delete globals.manorSchemaReady;
    expect(await readConfirmedProfile()).toEqual(confirmed);
    expect(await listPendingProfileProposals()).toContainEqual(pending);
    await decideProfileProposal(pending.id, 'reject');
  });

});

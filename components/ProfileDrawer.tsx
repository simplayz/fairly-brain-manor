'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';

type Entry = { key: string; value: string | null; revision: number };
type Proposal = { id: string; key: string; operation: string; proposedValue: string | null; reason: string; source: string; baseRevision: number };
type ProfileData = { entries: Entry[]; proposals: Proposal[] };

export function ProfileDrawer({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<ProfileData>({ entries: [], proposals: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');

  const load = useCallback(async () => {
    const response = await fetch('/api/profile', { cache: 'no-store' });
    if (!response.ok) throw new Error('Profile unavailable');
    setData(await response.json() as ProfileData);
  }, []);

  useEffect(() => {
    void load().catch(() => setError('Could not load your profile. Check access and try again.'))
      .finally(() => setLoading(false));
  }, [load]);

  const run = async (body: Record<string, unknown>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/profile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) {
        if (response.status === 409) {
          await load();
          throw new Error('This proposal is no longer current. Review or reject it and create a new one.');
        }
        throw new Error('Could not update your profile. Check your input and access, then try again.');
      }
      await load();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your profile.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const forget = (profileKey: string) => {
    if (!window.confirm(`Forget "${profileKey}" and all its proposal history? This cannot be undone.`)) return;
    void run({ action: 'forget', key: profileKey, confirmation: 'DELETE' });
  };

  return (
    <aside aria-label="Profile review" className="fixed top-4 right-4 bottom-24 w-[min(430px,calc(100vw-2rem))] bg-[var(--m-surface)] text-[var(--m-text)] border border-[var(--m-border)] rounded-2xl shadow-xl flex flex-col overflow-hidden z-40">
      <div className="px-5 py-4 border-b border-[var(--m-border)] flex items-center justify-between">
        <div><p className="text-xs text-[var(--m-text-muted)]">Personal context</p><h2 className="font-display text-xl font-semibold">Your profile</h2></div>
        <button onClick={onClose} aria-label="Close profile" className="p-2 rounded-lg hover:bg-[var(--m-surface-muted)]"><X className="w-4 h-4" /></button>
      </div>
      <div className="flex-1 overflow-y-auto manor-scroll p-4 space-y-5">
        <p className="text-xs text-[var(--m-text-muted)]">Only approved facts are confirmed. Review assistant proposals carefully; their stated reasons are not verified evidence. Profile records are separate from manor reset. Forgetting retains a pseudonymous replay marker for assistant proposals.</p>
        {error && <p role="alert" className="text-xs text-[#a84646]">{error}</p>}
        {loading ? <p>Loading profile…</p> : (
          <>
            <section aria-labelledby="profile-facts">
              <h3 id="profile-facts" className="font-semibold text-sm mb-2">Confirmed facts</h3>
              {data.entries.length === 0 && <p className="text-xs text-[var(--m-text-muted)]">No confirmed facts yet.</p>}
              <ul className="space-y-2">{data.entries.map((entry) => (
                <li key={entry.key} className="p-3 rounded-lg bg-[var(--m-surface-muted)] space-y-1">
                  <div className="flex justify-between items-start gap-2"><strong className="text-xs break-all">{entry.key}</strong><button disabled={busy} onClick={() => forget(entry.key)} className="text-xs underline shrink-0">Forget {entry.key}</button></div>
                  <p className="text-sm whitespace-pre-wrap break-words">{entry.value}</p>
                </li>
              ))}</ul>
            </section>
            <section aria-labelledby="profile-proposals">
              <h3 id="profile-proposals" className="font-semibold text-sm mb-2">Awaiting your review</h3>
              {data.proposals.length === 0 && <p className="text-xs text-[var(--m-text-muted)]">No pending proposals.</p>}
              <ul className="space-y-2">{data.proposals.map((proposal) => (
                <li key={proposal.id} className="p-3 rounded-lg border border-[var(--m-border)] space-y-2">
                  <strong className="text-xs break-all">{proposal.key}</strong>
                  <p className="text-sm whitespace-pre-wrap break-words">{proposal.operation === 'delete' ? 'Remove this fact' : proposal.proposedValue}</p>
                  <p className="text-xs text-[var(--m-text-muted)]">Source: {proposal.source} · {proposal.reason}</p>
                  <div className="flex gap-3 flex-wrap text-xs">
                    <button disabled={busy} onClick={() => void run({ action: 'decide', id: proposal.id, decision: 'approve' })} className="underline">Approve {proposal.key}</button>
                    <button disabled={busy} onClick={() => void run({ action: 'decide', id: proposal.id, decision: 'reject' })} className="underline">Reject {proposal.key}</button>
                    <button disabled={busy} onClick={() => forget(proposal.key)} className="underline">Forget all {proposal.key}</button>
                  </div>
                </li>
              ))}</ul>
            </section>
            <form onSubmit={(event) => { event.preventDefault(); void run({ action: 'propose', key, value }).then((ok) => { if (ok) { setKey(''); setValue(''); } }); }} className="space-y-2 border-t border-[var(--m-border)] pt-4">
              <h3 className="font-semibold text-sm">Propose a fact</h3>
              <label className="block text-xs">Key (lowercase letters, numbers, underscores, hyphens)
                <input required pattern="[a-z][a-z0-9_-]{0,63}" maxLength={64} value={key} onChange={(event) => setKey(event.target.value)} className="block w-full p-2 mt-1 bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg" />
              </label>
              <label className="block text-xs">Value
                <textarea required maxLength={4000} value={value} onChange={(event) => setValue(event.target.value)} className="block w-full p-2 mt-1 bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg" />
              </label>
              <button type="submit" disabled={busy} className="px-3 py-2 text-xs rounded-lg bg-[var(--m-accent)] text-[var(--m-accent-text)]">Propose for review</button>
            </form>
          </>
        )}
      </div>
    </aside>
  );
}

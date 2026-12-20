'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Save, Trash2, X, Youtube } from 'lucide-react';
import {
  MAX_VIDEO_LIBRARY_ENTRIES,
  parseYouTubeSource,
  videoLibraryInputSchema,
  type VideoLibrary,
  type VideoLibraryEntry,
  type VideoLibraryInput,
  type VideoSourceKind,
} from '@/lib/application/video/contracts';
import { createUUID } from '@/lib/application/uuid';

type Draft = VideoLibraryInput;
type NewSource = {
  kind: VideoSourceKind;
  url: string;
  title: string;
  channelName: string;
  description: string;
};

const EMPTY_SOURCE: NewSource = {
  kind: 'video',
  url: '',
  title: '',
  channelName: '',
  description: '',
};

function draftFromLibrary(library: VideoLibrary): Draft {
  return {
    revision: library.revision,
    settings: { ...library.settings },
    entries: library.entries.map((entry) => ({ ...entry })),
  };
}

export function VideoSettingsDrawer({ onClose }: { onClose: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [newSource, setNewSource] = useState<NewSource>(EMPTY_SOURCE);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/video/library', { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not load video settings. Parent access is required.');
      const library = await response.json() as VideoLibrary;
      setDraft(draftFromLibrary(library));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load video settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const updateSettings = (key: keyof Draft['settings'], value: string) => {
    setDraft((current) => current ? {
      ...current,
      settings: { ...current.settings, [key]: value },
    } : current);
    setNotice(null);
  };

  const updateEntry = (id: string, patch: Partial<VideoLibraryEntry>) => {
    setDraft((current) => current ? {
      ...current,
      entries: current.entries.map((entry) => entry.id === id ? { ...entry, ...patch } : entry),
    } : current);
    setNotice(null);
  };

  const addSource = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft || busy) return;
    setError(null);
    setNotice(null);
    const source = parseYouTubeSource(newSource.url, newSource.kind);
    if (!source) {
      setError(newSource.kind === 'channel'
        ? 'Enter a canonical HTTPS YouTube /channel/UC… URL.'
        : 'Enter a valid HTTPS YouTube watch, share, shorts, live, or embed URL.');
      return;
    }
    if (!newSource.title.trim()) {
      setError('Give this approved source a short title.');
      return;
    }
    if (draft.entries.length >= MAX_VIDEO_LIBRARY_ENTRIES) {
      setError(`The library can contain at most ${MAX_VIDEO_LIBRARY_ENTRIES} sources.`);
      return;
    }
    const entry: VideoLibraryEntry = {
      id: createUUID(),
      kind: newSource.kind,
      url: source.canonicalUrl,
      title: newSource.title.trim(),
      channelName: newSource.channelName.trim(),
      description: newSource.description.trim(),
      enabled: true,
    };
    setDraft({ ...draft, entries: [...draft.entries, entry] });
    setNewSource({ ...EMPTY_SOURCE, kind: newSource.kind });
  };

  const save = async () => {
    if (!draft || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const parsed = videoLibraryInputSchema.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the video settings and approved sources.');
      setBusy(false);
      return;
    }
    try {
      const response = await fetch('/api/video/library', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      if (response.status === 409) {
        await load();
        throw new Error('Another tab changed these settings. Review the reloaded library and save again.');
      }
      if (!response.ok) throw new Error('Could not save video settings. Check parent access and try again.');
      const library = await response.json() as VideoLibrary;
      setDraft(draftFromLibrary(library));
      setNotice('Video settings saved. Only enabled approved sources can be considered.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save video settings.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside
      role="dialog"
      aria-modal="true"
      aria-labelledby="video-settings-title"
      className="video-settings-drawer fixed top-20 right-4 bottom-24 z-40 flex w-[min(560px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-[var(--m-border)] bg-[var(--m-surface)] text-[var(--m-text)] shadow-xl"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--m-border)] px-5 py-4">
        <div className="flex items-center gap-3">
          <Youtube aria-hidden="true" className="h-6 w-6 shrink-0" />
          <div>
            <p className="text-xs text-[var(--m-text-muted)]">Parent-controlled AI skill</p>
            <h2 id="video-settings-title" className="font-display text-xl font-semibold">Video settings</h2>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close video settings" className="min-h-11 min-w-11 rounded-lg p-2 hover:bg-[var(--m-surface-muted)]">
          <X aria-hidden="true" className="mx-auto h-5 w-5" />
        </button>
      </div>

      <div className="manor-scroll flex-1 space-y-6 overflow-y-auto p-4">
        <p className="text-sm leading-relaxed text-[var(--m-text-muted)]">
          Add only videos and channels you trust, then write the rules the AI should apply to their metadata. The AI cannot discover arbitrary videos. It can still make mistakes and cannot watch a video, so preview content yourself; these rules are not a safety guarantee.
        </p>
        {error && <p role="alert" className="rounded-lg bg-[#f5e1e0] p-3 text-sm text-[#6e2d2b]">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-[var(--m-surface-muted)] p-3 text-sm">{notice}</p>}
        {loading || !draft ? <p className="text-sm">Loading video settings…</p> : (
          <>
            <section aria-labelledby="video-skill-heading" className="space-y-3">
              <h3 id="video-skill-heading" className="font-semibold">AI video skill</h3>
              <label className="block text-sm font-medium">Skill name
                <input value={draft.settings.skillName} onChange={(event) => updateSettings('skillName', event.target.value)} required maxLength={80} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-2 text-sm font-normal" />
              </label>
              <label className="block text-sm font-medium">Selection instructions
                <textarea value={draft.settings.instructions} onChange={(event) => updateSettings('instructions', event.target.value)} required maxLength={4000} rows={4} className="mt-1 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-2 text-sm font-normal" />
              </label>
              <label className="block text-sm font-medium">Preferred topics <span className="font-normal text-[var(--m-text-muted)]">(optional)</span>
                <textarea value={draft.settings.preferredTopics} onChange={(event) => updateSettings('preferredTopics', event.target.value)} maxLength={2000} rows={2} placeholder="For example: space, animals, and gentle music" className="mt-1 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-2 text-sm font-normal" />
              </label>
              <label className="block text-sm font-medium">Restrictions and skip rules
                <textarea value={draft.settings.restrictions} onChange={(event) => updateSettings('restrictions', event.target.value)} required maxLength={4000} rows={4} className="mt-1 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-2 text-sm font-normal" />
              </label>
            </section>

            <section aria-labelledby="approved-sources-heading" className="space-y-3 border-t border-[var(--m-border)] pt-5">
              <div>
                <h3 id="approved-sources-heading" className="font-semibold">Approved library</h3>
                <p className="text-xs text-[var(--m-text-muted)]">{draft.entries.length} / {MAX_VIDEO_LIBRARY_ENTRIES} sources. Disabled sources are not candidates.</p>
              </div>
              {draft.entries.length === 0 && <p className="rounded-lg bg-[var(--m-surface-muted)] p-3 text-sm">No sources yet. Add an individual video or a canonical YouTube channel below.</p>}
              <ul className="space-y-3">
                {draft.entries.map((entry, index) => (
                  <li key={entry.id} className="space-y-2 rounded-xl border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm">{entry.kind === 'channel' ? 'Channel' : 'Video'} {index + 1}</strong>
                      <button type="button" disabled={busy} onClick={() => updateEntry(entry.id, { enabled: !entry.enabled })} aria-pressed={entry.enabled} className="min-h-11 rounded-lg border border-[var(--m-border)] px-3 text-xs font-semibold">
                        {entry.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                    </div>
                    <label className="block text-xs font-medium">Title
                      <input value={entry.title} onChange={(event) => updateEntry(entry.id, { title: event.target.value })} required maxLength={200} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface)] p-2 text-sm font-normal" />
                    </label>
                    <label className="block text-xs font-medium">YouTube URL
                      <input type="url" value={entry.url} onChange={(event) => updateEntry(entry.id, { url: event.target.value })} required maxLength={2048} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface)] p-2 text-sm font-normal" />
                    </label>
                    <label className="block text-xs font-medium">Channel name <span className="font-normal">(optional)</span>
                      <input value={entry.channelName} onChange={(event) => updateEntry(entry.id, { channelName: event.target.value })} maxLength={200} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface)] p-2 text-sm font-normal" />
                    </label>
                    <label className="block text-xs font-medium">Notes for selection <span className="font-normal">(optional)</span>
                      <textarea value={entry.description} onChange={(event) => updateEntry(entry.id, { description: event.target.value })} maxLength={4000} rows={2} className="mt-1 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface)] p-2 text-sm font-normal" />
                    </label>
                    <button type="button" disabled={busy} onClick={() => {
                      setDraft((current) => current ? { ...current, entries: current.entries.filter((item) => item.id !== entry.id) } : current);
                      setNotice(null);
                    }} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-xs font-semibold text-[#8b3434] underline">
                      <Trash2 aria-hidden="true" className="h-4 w-4" /> Remove source
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <form onSubmit={addSource} className="space-y-3 border-t border-[var(--m-border)] pt-5">
              <h3 className="font-semibold">Add an approved source</h3>
              <label className="block text-sm font-medium">Source type
                <select value={newSource.kind} onChange={(event) => setNewSource({ ...newSource, kind: event.target.value as VideoSourceKind })} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-2 text-sm font-normal">
                  <option value="video">Individual video</option>
                  <option value="channel">Channel (recent uploads)</option>
                </select>
              </label>
              <label className="block text-sm font-medium">Canonical YouTube URL
                <input type="url" required value={newSource.url} onChange={(event) => setNewSource({ ...newSource, url: event.target.value })} maxLength={2048} placeholder={newSource.kind === 'channel' ? 'https://www.youtube.com/channel/UC…' : 'https://www.youtube.com/watch?v=…'} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-2 text-sm font-normal" />
              </label>
              <label className="block text-sm font-medium">Title
                <input required value={newSource.title} onChange={(event) => setNewSource({ ...newSource, title: event.target.value })} maxLength={200} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-2 text-sm font-normal" />
              </label>
              <label className="block text-sm font-medium">Channel name <span className="font-normal text-[var(--m-text-muted)]">(optional)</span>
                <input value={newSource.channelName} onChange={(event) => setNewSource({ ...newSource, channelName: event.target.value })} maxLength={200} className="mt-1 min-h-11 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-2 text-sm font-normal" />
              </label>
              <label className="block text-sm font-medium">Notes for selection <span className="font-normal text-[var(--m-text-muted)]">(optional)</span>
                <textarea value={newSource.description} onChange={(event) => setNewSource({ ...newSource, description: event.target.value })} maxLength={4000} rows={2} className="mt-1 w-full rounded-lg border border-[var(--m-border)] bg-[var(--m-surface-muted)] p-2 text-sm font-normal" />
              </label>
              <button type="submit" disabled={busy || draft.entries.length >= MAX_VIDEO_LIBRARY_ENTRIES} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--m-border)] px-4 text-sm font-semibold disabled:opacity-50">
                <Plus aria-hidden="true" className="h-4 w-4" /> Add to library
              </button>
              <p className="text-xs text-[var(--m-text-muted)]">Adding a source does not publish it until you save. Channel approvals consider recent feed uploads, not every video ever posted by that channel.</p>
            </form>
          </>
        )}
      </div>

      <div className="border-t border-[var(--m-border)] bg-[var(--m-surface)] p-4">
        <button type="button" disabled={!draft || loading || busy} onClick={() => void save()} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--m-accent)] px-4 text-sm font-bold text-[var(--m-accent-text)] disabled:opacity-50">
          <Save aria-hidden="true" className="h-5 w-5" /> {busy ? 'Saving…' : 'Save video settings'}
        </button>
      </div>
    </aside>
  );
}

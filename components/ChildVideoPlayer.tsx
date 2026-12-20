'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, RefreshCw, SkipForward, Youtube } from 'lucide-react';
import {
  childVideoResponseSchema,
  youtubeEmbedUrl,
  youtubeWatchUrl,
  type ChildVideoResponse,
} from '@/lib/application/video/contracts';

interface ChildVideoPlayerProps {
  onClose: () => void;
  onExternalLink: (href: string) => void;
}

export function ChildVideoPlayer({ onClose, onExternalLink }: ChildVideoPlayerProps) {
  const [result, setResult] = useState<ChildVideoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [embedError, setEmbedError] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  const closeRef = useRef<HTMLButtonElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const lastRequestVideoIdRef = useRef<string | undefined>(undefined);

  const load = useCallback(async (currentVideoId?: string) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    lastRequestVideoIdRef.current = currentVideoId;
    setLoading(true);
    setResult(null);
    setError(null);
    setEmbedError(false);
    try {
      const response = await fetch('/api/child/video', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(currentVideoId ? { currentVideoId } : {}),
        cache: 'no-store',
        signal: controller.signal,
      });
      const raw = await response.json().catch(() => null) as unknown;
      const parsed = childVideoResponseSchema.safeParse(raw);
      if (!parsed.success) {
        if (response.status === 401) throw new Error('Your video session expired. Please return to activities and try again.');
        throw new Error('The video service returned an invalid response. No video will be played.');
      }
      if (!response.ok && parsed.data.status !== 'unavailable') {
        throw new Error('Videos are unavailable right now. Please try again.');
      }
      if (controller.signal.aborted) return;
      // Validate the ID again and use only canonical derived URLs in the DOM.
      if (parsed.data.status === 'ready') {
        const embedUrl = youtubeEmbedUrl(parsed.data.video.videoId);
        const watchUrl = youtubeWatchUrl(parsed.data.video.videoId);
        if (!embedUrl || !watchUrl || embedUrl !== parsed.data.embedUrl || watchUrl !== parsed.data.watchUrl) {
          throw new Error('The selected video URL was invalid. No video will be played.');
        }
        setResult({
          ...parsed.data,
          embedUrl,
          watchUrl,
        });
      } else {
        setResult(parsed.data);
      }
    } catch (loadError) {
      if (controller.signal.aborted) return;
      setError(loadError instanceof Error ? loadError.message : 'Videos are unavailable right now.');
    } finally {
      if (requestRef.current === controller) {
        setLoading(false);
        requestRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => requestRef.current?.abort();
  }, [load]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      // A parent-check modal opened by the external-link fallback owns keyboard
      // interaction while it is present; never trap focus behind that modal.
      const anotherModal = Array.from(document.querySelectorAll('[aria-modal="true"]'))
        .some((element) => element !== dialogRef.current);
      if (anotherModal) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), iframe, a[href], [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getAttribute('aria-hidden') !== 'true');
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus();
    };
  }, []);

  const ready = result?.status === 'ready' ? result : null;

  return (
    <section
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="child-video-title"
      data-testid="child-video-player"
      className="child-video-player child-mode-surface fixed z-40 flex flex-col overflow-y-auto overscroll-contain rounded-3xl border bg-[var(--m-surface)] p-4 text-[var(--m-text)] shadow-2xl"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Youtube aria-hidden="true" className="h-8 w-8 shrink-0" />
          <div className="min-w-0">
            <h2 id="child-video-title" className="child-heading truncate font-bold">Video time</h2>
            <p className="child-copy truncate text-[var(--m-text-muted)]">Chosen from your grown-up’s approved library</p>
          </div>
        </div>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Back to activities" className="child-secondary inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--m-border)] px-3 font-bold">
          <ArrowLeft aria-hidden="true" size={22} /> <span className="child-video-back-label">Activities</span>
        </button>
      </div>

      <div aria-live="polite" aria-atomic="true">
        {loading && (
          <div className="flex min-h-52 flex-col items-center justify-center gap-3 rounded-2xl bg-[var(--m-surface-muted)] p-6 text-center">
            <RefreshCw aria-hidden="true" className="h-8 w-8 animate-spin" />
            <p className="child-copy font-semibold">Finding a video that follows your grown-up’s rules…</p>
          </div>
        )}
        {error && !loading && (
          <div role="alert" className="flex min-h-52 flex-col items-center justify-center gap-4 rounded-2xl bg-[var(--m-surface-muted)] p-6 text-center">
            <p className="child-copy font-semibold">{error}</p>
            <button type="button" onClick={() => void load(lastRequestVideoIdRef.current)} className="child-primary inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--m-accent)] px-4 font-bold text-[var(--m-accent-text)]">
              <RefreshCw aria-hidden="true" size={22} /> Try again
            </button>
          </div>
        )}
        {result && result.status !== 'ready' && !loading && (
          <div className="flex min-h-52 flex-col items-center justify-center gap-4 rounded-2xl bg-[var(--m-surface-muted)] p-6 text-center">
            <Youtube aria-hidden="true" className="h-10 w-10" />
            <p className="child-copy font-semibold">{result.message}</p>
            {result.status !== 'empty' && (
              <button type="button" onClick={() => void load(lastRequestVideoIdRef.current)} className="child-primary inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--m-accent)] px-4 font-bold text-[var(--m-accent-text)]">
                <RefreshCw aria-hidden="true" size={22} /> Try again
              </button>
            )}
          </div>
        )}
      </div>

      {ready && !loading && (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="min-w-0">
            <h3 className="child-heading break-words font-bold" data-testid="child-video-title">{ready.video.title}</h3>
            {ready.video.channelName && <p className="child-copy text-[var(--m-text-muted)]">{ready.video.channelName}</p>}
          </div>
          <div className="video-frame-wrap relative w-full overflow-hidden rounded-2xl bg-black">
            <iframe
              key={ready.video.videoId}
              data-testid="youtube-iframe"
              data-video-id={ready.video.videoId}
              src={ready.embedUrl}
              title={`${ready.video.title} — YouTube video player`}
              className="absolute inset-0 h-full w-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
              onError={() => setEmbedError(true)}
            />
          </div>
          <p className="child-copy text-[var(--m-text-muted)]">{ready.message} AI checks metadata, not the whole video.</p>
          {embedError && <p role="alert" className="child-copy rounded-xl bg-[var(--m-surface-muted)] p-3">The embedded player could not load. Ask a grown-up to use Watch on YouTube.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => onExternalLink(ready.watchUrl)} className="child-secondary inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--m-border)] px-3 font-bold">
              <ExternalLink aria-hidden="true" size={22} /> Watch on YouTube
            </button>
            <button type="button" onClick={() => void load(ready.video.videoId)} className="child-primary inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--m-accent)] px-3 font-bold text-[var(--m-accent-text)]">
              <SkipForward aria-hidden="true" size={22} /> Next video
            </button>
          </div>
          <p className="child-copy text-center text-[var(--m-text-muted)]">Watch on YouTube asks a grown-up first.</p>
        </div>
      )}
    </section>
  );
}

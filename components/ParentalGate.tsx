'use client';

import React, { useState } from 'react';
import { childAccentTextColor } from '@/lib/application/child-appearance';
import { PARENT_TOKEN_EXPLANATION } from '@/lib/application/child-privacy-copy';

interface ParentalGateProps {
  accent: string;
  onCancel: () => void;
  onSuccess: () => void | Promise<void>;
}

/** Server-token login for adult tools; this is not a child-safety guarantee. */
export function ParentalGate({ accent, onCancel, onSuccess }: ParentalGateProps) {
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token.trim() || submitting) {
      if (!token.trim()) setError('Enter the manor API token.');
      return;
    }
    setSubmitting(true);
    setError(null);
    let authenticated = false;
    try {
      const res = await fetch('/api/parent/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'The parent token was not accepted.');
        return;
      }
      authenticated = true;
      setToken('');
      await onSuccess();
    } catch {
      setError(
        authenticated
          ? 'The parent action could not be completed.'
          : 'Could not verify the parent token. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
      <section
        aria-label="Parent check"
        aria-modal="true"
        role="dialog"
        className="child-mode-surface w-full max-w-sm rounded-3xl border p-6 shadow-2xl"
        style={{
          backgroundColor: 'var(--m-surface, #fffaf0)',
          borderColor: 'var(--m-border, #c9bba9)',
          color: 'var(--m-text, #29231f)',
        }}
      >
        <h2 className="child-heading mb-2 font-bold">Grown-ups only</h2>
        <p className="child-copy mb-5">{PARENT_TOKEN_EXPLANATION}</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <label htmlFor="parent-gate-token" className="child-copy block font-semibold">
            Manor API token
          </label>
          <input
            id="parent-gate-token"
            aria-label="Manor API token"
            type="password"
            autoComplete="off"
            maxLength={4096}
            disabled={submitting}
            value={token}
            onChange={(event) => {
              setToken(event.target.value);
              setError(null);
            }}
            className="child-secondary w-full rounded-xl border px-4 py-3 text-base font-bold"
            style={{
              backgroundColor: 'var(--m-surface, #fffaf0)',
              borderColor: 'var(--m-border, #c9bba9)',
              color: 'var(--m-text, #29231f)',
            }}
          />
          <p className="child-copy text-xs">
            This form does not save the token in localStorage. The server sets a separate expiring HttpOnly session cookie.
          </p>
          {error && (
            <p role="alert" className="child-copy text-[#8c2f39]">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="child-primary w-full rounded-xl font-bold disabled:opacity-60"
            style={{ backgroundColor: accent, color: childAccentTextColor(accent) }}
          >
            {submitting ? 'Checking token…' : 'Unlock grown-up tools'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="child-secondary w-full rounded-xl font-semibold disabled:opacity-60"
          >
            Go back
          </button>
        </form>
      </section>
    </div>
  );
}

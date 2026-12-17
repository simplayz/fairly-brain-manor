'use client';

import React, { useState } from 'react';
import { childAccentTextColor } from '@/lib/application/child-appearance';

interface ParentalGateProps {
  accent: string;
  onCancel: () => void;
  onSuccess: () => void;
}

function makeChallenge() {
  const left = Math.floor(Math.random() * 90) + 10;
  const right = Math.floor(Math.random() * 90) + 10;
  return { left, right, answer: left + right };
}

/** A brief, non-urgent adult-presence check for grown-up controls. */
export function ParentalGate({ accent, onCancel, onSuccess }: ParentalGateProps) {
  const [challenge] = useState(makeChallenge);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState(false);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (Number(answer.trim()) === challenge.answer) {
      onSuccess();
      return;
    }
    setAnswer('');
    setError(true);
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
        <p className="child-copy mb-5">Ask a grown-up to solve this.</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <label htmlFor="parent-gate-answer" className="child-copy block font-semibold">
            What is {challenge.left} + {challenge.right}?
          </label>
          <input
            id="parent-gate-answer"
            aria-label="Answer to the parent check"
            inputMode="numeric"
            autoComplete="off"
            value={answer}
            onChange={(event) => {
              setAnswer(event.target.value.replace(/[^0-9]/g, '').slice(0, 3));
              setError(false);
            }}
            className="child-secondary w-full rounded-xl border px-4 text-center text-2xl font-bold"
            style={{
              backgroundColor: 'var(--m-surface, #fffaf0)',
              borderColor: 'var(--m-border, #c9bba9)',
              color: 'var(--m-text, #29231f)',
            }}
          />
          {error && (
            <p role="alert" className="child-copy text-[#8c2f39]">
              That answer isn&apos;t right. Ask a grown-up to try.
            </p>
          )}
          <button
            type="submit"
            className="child-primary w-full rounded-xl font-bold"
            style={{ backgroundColor: accent, color: childAccentTextColor(accent) }}
          >
            Unlock grown-up tools
          </button>
          <button type="button" onClick={onCancel} className="child-secondary w-full rounded-xl font-semibold">
            Go back
          </button>
        </form>
      </section>
    </div>
  );
}

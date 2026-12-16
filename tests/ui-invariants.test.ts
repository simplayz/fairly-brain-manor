import { describe, expect, it } from 'vitest';

import { shouldShowStarterPrompts } from '../lib/chat-prompts';
import { MANOR_THEMES } from '../lib/themes';

/** WCAG 2.1 relative luminance + contrast ratio (F-13 evidence). */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const chan = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * chan((n >> 16) & 255) +
    0.7152 * chan((n >> 8) & 255) +
    0.0722 * chan(n & 255)
  );
}

function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('hitlAccentText meets WCAG AA on hitlAccent (all themes)', () => {
  it.each(MANOR_THEMES.map((t) => [t.id, t.ui] as const))(
    '%s: AA contrast ≥ 4.5',
    (_id, ui) => {
      const ratio = contrastRatio(ui.hitlAccent, ui.hitlAccentText);
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe('shouldShowStarterPrompts (F-13)', () => {
  const user = { role: 'user' as const };
  const assistant = { role: 'assistant' as const };

  it('shows chips for an empty history', () => {
    expect(shouldShowStarterPrompts([], false)).toBe(true);
  });

  it('keeps chips after a greeting-only history (reload case)', () => {
    expect(shouldShowStarterPrompts([assistant], false)).toBe(true);
  });

  it('hides chips once the user has sent a message', () => {
    expect(shouldShowStarterPrompts([assistant, user], false)).toBe(false);
  });

  it('hides chips while a HITL decision is pending', () => {
    expect(shouldShowStarterPrompts([], true)).toBe(false);
  });
});

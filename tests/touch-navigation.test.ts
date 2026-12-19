import { describe, expect, it } from 'vitest';
import {
  detectTouchNavigation,
  TOUCH_DIRECTION_MOVEMENTS,
} from '@/lib/application/touch-navigation';

function media(matches: Record<string, boolean>) {
  return (query: string) => ({ matches: matches[query] ?? false });
}

describe('touch navigation detection', () => {
  it('maps six directions across all three world axes', () => {
    expect(TOUCH_DIRECTION_MOVEMENTS).toEqual([
      { id: 'left', axis: 'x', delta: -1 },
      { id: 'right', axis: 'x', delta: 1 },
      { id: 'down', axis: 'y', delta: -1 },
      { id: 'up', axis: 'y', delta: 1 },
      { id: 'forward', axis: 'z', delta: -1 },
      { id: 'backward', axis: 'z', delta: 1 },
    ]);
  });

  it('detects touch points even when pointer media queries are unavailable', () => {
    expect(detectTouchNavigation({ maxTouchPoints: 1 })).toBe(true);
    expect(detectTouchNavigation({ maxTouchPoints: 0 })).toBe(false);
    expect(detectTouchNavigation(null)).toBe(false);
  });

  it('detects current and any coarse pointers for hybrid devices', () => {
    expect(detectTouchNavigation(
      { maxTouchPoints: 0 },
      media({ '(pointer: coarse)': true }),
    )).toBe(true);
    expect(detectTouchNavigation(
      { maxTouchPoints: 0 },
      media({ '(any-pointer: coarse)': true }),
    )).toBe(true);
  });

  it('does not classify a fine-pointer desktop as touch', () => {
    expect(detectTouchNavigation(
      { maxTouchPoints: 0 },
      media({ '(pointer: fine)': true }),
    )).toBe(false);
  });
});

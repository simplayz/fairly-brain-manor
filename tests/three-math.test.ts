import { describe, expect, it } from 'vitest';
import { dampFactor, shortestArcDelta } from '@/lib/three/math-helpers';

/**
 * F-12 — numeric guards for the viewport/fairy math fixes: shortest-arc
 * yaw interpolation (no ~360° spins across the ±π seam) and
 * frame-rate-independent damping.
 */

describe('shortestArcDelta', () => {
  it('crosses the ±π seam the short way', () => {
    // 3.1 rad ≈ 177.6°, -3.1 rad ≈ -177.6° — linear delta would be -6.2
    // (a near-full spin backwards); the arc must be ≈ +0.183.
    const delta = shortestArcDelta(3.1, -3.1);
    expect(delta).toBeCloseTo(2 * Math.PI - 6.2, 5);
    expect(delta).toBeGreaterThan(0);
    expect(delta).toBeLessThan(0.2);
  });

  it('returns the plain difference when it fits within (−π, π]', () => {
    expect(shortestArcDelta(0, 1)).toBeCloseTo(1, 10);
    expect(shortestArcDelta(1.5, -1.5)).toBeCloseTo(-3, 10);
    expect(shortestArcDelta(Math.PI, -Math.PI)).toBeCloseTo(0, 10);
  });

  it('wraps steps larger than π to the equivalent short arc', () => {
    // -2 → 2 is a +4 rad step; the short way is 4 − 2π ≈ -2.283.
    expect(shortestArcDelta(-2, 2)).toBeCloseTo(4 - 2 * Math.PI, 10);
  });

  it('is zero for identical angles', () => {
    expect(shortestArcDelta(0.7, 0.7)).toBe(0);
    expect(shortestArcDelta(-Math.PI, -Math.PI)).toBe(0);
  });

  it('always lands within (−π, π]', () => {
    for (const [a, b] of [
      [0, 3.2],
      [3.2, -3.2],
      [-3.2, 3.19],
      [12.56, -12.56],
      [-0.001, Math.PI],
    ] as const) {
      const d = shortestArcDelta(a, b);
      expect(Math.abs(d)).toBeLessThanOrEqual(Math.PI + 1e-9);
    }
  });
});

describe('dampFactor', () => {
  it('is ~0 at dt=0 and grows monotonically below 1', () => {
    expect(dampFactor(9, 0)).toBe(0);
    const samples = [1 / 240, 1 / 120, 1 / 60, 1 / 30, 1 / 15].map((dt) =>
      dampFactor(9, dt),
    );
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]).toBeGreaterThan(samples[i - 1]);
      expect(samples[i]).toBeLessThan(1);
    }
  });

  it('matches the legacy 60fps lerp factors (0.14 → k9, 0.18 → k12)', () => {
    expect(dampFactor(9, 1 / 60)).toBeCloseTo(0.14, 2);
    expect(dampFactor(12, 1 / 60)).toBeCloseTo(0.18, 2);
  });

  it('clamps a stalled frame so a backgrounded tab cannot snap the rig', () => {
    expect(dampFactor(9, 5)).toBe(dampFactor(9, 0.1));
    expect(dampFactor(9, -1)).toBe(0);
  });

  it('is frame-rate independent: 2× frames ≈ same total easing', () => {
    // One 1/30s step should ease about as much as two 1/60s steps.
    const one = dampFactor(9, 1 / 30);
    const two = 1 - (1 - dampFactor(9, 1 / 60)) ** 2;
    expect(one).toBeCloseTo(two, 6);
  });
});

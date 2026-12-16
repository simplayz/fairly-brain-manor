/**
 * Small pure math helpers for the 3D adapters (F-12).
 * Kept dependency-free (no three import) so vitest can verify them
 * headlessly.
 */

/**
 * Signed shortest-arc delta from `from` to `to`, in radians, always in
 * (-π, π]. Plain `to - from` (or a linear lerp between the two angles)
 * spins the long way across the ±π seam — e.g. from 3.1 to -3.1 must be
 * +0.18, not -6.28.
 */
export function shortestArcDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/**
 * Frame-rate-independent damping factor: `1 - exp(-rate · dt)`.
 * Replaces per-frame lerp factors (a 0.14 lerp at 60fps ≈ rate 9).
 * `dt` is clamped to 100ms so a stalled tab doesn't snap.
 */
export function dampFactor(rate: number, dt: number): number {
  const clamped = Math.min(0.1, Math.max(0, dt));
  return 1 - Math.exp(-rate * clamped);
}

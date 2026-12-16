/**
 * Domain errors — pure TypeScript, zero framework imports.
 * Shared by application use cases and infrastructure drivers.
 */

/** Thrown when a optimistic-concurrency check fails (stale base revision). */
export class RevisionConflictError extends Error {
  readonly currentRevision: number;

  constructor(currentRevision: number) {
    super(`Manor state revision conflict: expected a different base revision.`);
    this.name = 'RevisionConflictError';
    this.currentRevision = currentRevision;
  }
}

/**
 * Application port: persistence boundary for manor state.
 * Implemented by the libSQL/Drizzle driver (`lib/db`), wired at the edge
 * (route handlers) — application code never imports the driver directly.
 */
import { ManorState } from '@/lib/types';

export interface SaveResult {
  /** ISO timestamp of the successful write. */
  savedAt: string;
  /** Monotonic revision after the write. */
  revision: number;
}

export interface ManorRepository {
  /** Load the full manor state (seeding defaults on first use). */
  read(): Promise<ManorState>;
  /**
   * Replace persisted manor state atomically.
   * When `state.revision` is present it acts as the expected base revision
   * and a mismatch raises RevisionConflictError (409 at the edge).
   */
  write(state: ManorState): Promise<SaveResult>;
}

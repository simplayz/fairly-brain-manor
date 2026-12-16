/**
 * Application use cases for manor persistence.
 * Layer: Application — depends only on domain and port interfaces.
 * The concrete ManorRepository implementation is injected by the adapter
 * (route handler), keeping framework drivers out of the use-case layer.
 */
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import { ManorState } from '@/lib/types';
import { ManorRepository, SaveResult } from './ports/manor-repository';

/** Hydrate the manor state from persistent storage. */
export async function hydrateManor(repo: ManorRepository): Promise<ManorState> {
  return repo.read();
}

/**
 * Persist a full manor state snapshot with optimistic concurrency.
 * Throws RevisionConflictError when `state.revision` is stale.
 */
export async function saveManor(
  repo: ManorRepository,
  state: ManorState,
): Promise<SaveResult> {
  return repo.write(state);
}

/** Reset persistent storage to the shipped defaults; returns the fresh state. */
export async function resetManor(repo: ManorRepository): Promise<ManorState> {
  const result = await repo.write(DEFAULT_MANOR_STATE);
  return { ...DEFAULT_MANOR_STATE, revision: result.revision };
}

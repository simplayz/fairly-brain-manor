import { cleanupExpiredChildThreads } from '@/lib/application/child-session-store';
import { logEvent } from '@/lib/observability/tracing';
export { CHILD_DELETION_CAVEAT } from '@/lib/application/child-privacy-copy';

/**
 * Expiry is request-driven, not a background retention guarantee. Cleanup
 * failures are deliberately not converted into a successful erasure claim.
 */
export async function cleanupChildSessionsBestEffort(): Promise<void> {
  try {
    const result = await cleanupExpiredChildThreads();
    if (result.failedThreadIds.length > 0) {
      logEvent('WARN', 'child.session.cleanup');
    }
  } catch {
    logEvent('WARN', 'child.session.cleanup');
  }
}

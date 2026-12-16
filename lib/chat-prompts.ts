/**
 * Pure chat-box predicates (F-13), kept outside the .tsx so node tests
 * can import them (the app tsconfig uses `jsx: preserve`, which the
 * vite transform cannot parse in tests).
 */

/**
 * Quick-intake chips stay reachable until the user has actually typed a
 * turn — the greeting is not a user message, so chips survive a reload
 * with restored history (F-13).
 */
export function shouldShowStarterPrompts(
  history: readonly { role: string }[],
  hasPendingHitl: boolean,
): boolean {
  return !history.some((m) => m.role === 'user') && !hasPendingHitl;
}

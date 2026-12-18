export type TouchNavigationDirection = 'up' | 'down' | 'left' | 'right';
export type NavigationVisibilityOverride = boolean | null;

/** Detect both modern pointer capabilities and older touch-only browsers. */
export function detectTouchNavigation(
  navigatorLike: Pick<Navigator, 'maxTouchPoints'> | null,
  matchMedia?: (query: string) => Pick<MediaQueryList, 'matches'>,
): boolean {
  return Boolean(
    (navigatorLike && navigatorLike.maxTouchPoints > 0) ||
    matchMedia?.('(pointer: coarse)').matches ||
    matchMedia?.('(any-pointer: coarse)').matches,
  );
}

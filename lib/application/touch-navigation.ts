export const TOUCH_DIRECTION_MOVEMENTS = [
  { id: 'left', axis: 'x', delta: -1 },
  { id: 'right', axis: 'x', delta: 1 },
  { id: 'down', axis: 'y', delta: -1 },
  { id: 'up', axis: 'y', delta: 1 },
  { id: 'forward', axis: 'z', delta: -1 },
  { id: 'backward', axis: 'z', delta: 1 },
] as const;

export type TouchNavigationDirection = typeof TOUCH_DIRECTION_MOVEMENTS[number]['id'];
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

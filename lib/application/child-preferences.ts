export type ChildAvatar = 'bunny' | 'fox' | 'owl' | 'cat';
export type ChildActivityId = 'homework' | 'fact' | 'story' | 'riddle' | 'video';

/** Local-only, non-identifying child preferences; never add these to ManorState. */
export interface ChildPreferences {
  soundEnabled: boolean;
  bigText: boolean;
  avatar: ChildAvatar;
  activityCounts: Partial<Record<ChildActivityId, number>>;
  privacyNoticeAcknowledged: boolean;
  /** Manual touch-pad choice; null follows automatic device detection. */
  navigationPadVisible: boolean | null;
}

export const CHILD_PREFERENCES_KEY = 'manor.childPrefs.v1';
export const DEFAULT_CHILD_PREFERENCES: ChildPreferences = {
  soundEnabled: true,
  bigText: false,
  avatar: 'owl',
  activityCounts: {},
  privacyNoticeAcknowledged: false,
  navigationPadVisible: null,
};

const AVATARS = new Set<ChildAvatar>(['bunny', 'fox', 'owl', 'cat']);
const ACTIVITIES: ChildActivityId[] = ['homework', 'fact', 'story', 'riddle', 'video'];

/** Parse only the small allow-listed preference shape from localStorage. */
export function parseChildPreferences(raw: string | null): ChildPreferences {
  if (!raw) return DEFAULT_CHILD_PREFERENCES;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return DEFAULT_CHILD_PREFERENCES;
    }
    const stored = value as Record<string, unknown>;
    const avatar = AVATARS.has(stored.avatar as ChildAvatar)
      ? (stored.avatar as ChildAvatar)
      : DEFAULT_CHILD_PREFERENCES.avatar;
    const activityCounts: ChildPreferences['activityCounts'] = {};
    if (stored.activityCounts && typeof stored.activityCounts === 'object' && !Array.isArray(stored.activityCounts)) {
      const counts = stored.activityCounts as Record<string, unknown>;
      for (const activity of ACTIVITIES) {
        const count = counts[activity];
        if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
          activityCounts[activity] = Math.min(Math.floor(count), 10_000);
        }
      }
    }
    return {
      soundEnabled: typeof stored.soundEnabled === 'boolean' ? stored.soundEnabled : true,
      bigText: typeof stored.bigText === 'boolean' ? stored.bigText : false,
      avatar,
      activityCounts,
      privacyNoticeAcknowledged: stored.privacyNoticeAcknowledged === true,
      navigationPadVisible:
        typeof stored.navigationPadVisible === 'boolean'
          ? stored.navigationPadVisible
          : null,
    };
  } catch {
    return DEFAULT_CHILD_PREFERENCES;
  }
}

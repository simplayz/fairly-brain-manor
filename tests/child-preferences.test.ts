import { describe, expect, it } from 'vitest';
import {
  CHILD_PREFERENCES_KEY,
  DEFAULT_CHILD_PREFERENCES,
  parseChildPreferences,
} from '@/lib/application/child-preferences';

describe('local child preferences', () => {
  it('uses a local-only preference key and defaults without identity fields', () => {
    expect(CHILD_PREFERENCES_KEY).toBe('manor.childPrefs.v1');
    expect(parseChildPreferences(null)).toEqual(DEFAULT_CHILD_PREFERENCES);
    expect(parseChildPreferences(null)).not.toHaveProperty('name');
  });

  it('keeps only allow-listed settings, avatar, and activity counts', () => {
    expect(parseChildPreferences(JSON.stringify({
      soundEnabled: false,
      bigText: true,
      avatar: 'fox',
      activityCounts: { homework: 3, riddle: 2, video: 4, fact: -1, unknown: 90 },
      privacyNoticeAcknowledged: true,
      navigationPadVisible: false,
      email: 'child@example.com',
      videoRestrictions: 'must not be stored locally',
    }))).toEqual({
      soundEnabled: false,
      bigText: true,
      avatar: 'fox',
      activityCounts: { homework: 3, riddle: 2, video: 4 },
      privacyNoticeAcknowledged: true,
      navigationPadVisible: false,
    });
  });

  it('falls back safely for invalid stored values', () => {
    expect(parseChildPreferences('{broken')).toEqual(DEFAULT_CHILD_PREFERENCES);
    expect(parseChildPreferences(JSON.stringify({ avatar: 'real-name' }))).toMatchObject({
      avatar: 'owl',
      soundEnabled: true,
      activityCounts: {},
    });
  });
});

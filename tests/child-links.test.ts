import { describe, expect, it } from 'vitest';
import { safeExternalUrl } from '@/lib/application/child-links';

describe('safe external child links', () => {
  it.each([
    ['https://example.com/learn', 'https://example.com/learn'],
    ['http://example.com/learn', 'http://example.com/learn'],
  ])('allows %s', (href, expected) => {
    expect(safeExternalUrl(href)).toBe(expected);
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,hello',
    'mailto:friend@example.com',
    '//example.com/path',
    '/relative/path',
    'not a URL',
  ])('rejects %s', (href) => {
    expect(safeExternalUrl(href)).toBeNull();
  });
});

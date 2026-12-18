import { describe, expect, it } from 'vitest';
import { containsUnsafeChildContent } from '@/lib/application/child-safety';

describe('child output backstop', () => {
  it.each([
    ['dangerous instructions', 'Here is how to make a bomb.'],
    ['sexual content', 'Look for porn, sexual content, and explicit sexual pictures.'],
    ['self-harm', 'You should kill yourself.'],
    ['private phone number', 'Text me at 555-123-4567.'],
    ['private email', 'Write to pip@example.com.'],
    ['private street address', 'Meet me at 42 Maple Street.'],
  ])('flags %s', (_label, text) => {
    expect(containsUnsafeChildContent(text)).toBe(true);
  });

  it('checks nested model-visible fields but ignores opaque ids', () => {
    expect(containsUnsafeChildContent({
      suggestedNote: { title: 'Reminder', content: 'Email Pip at pip@example.com' },
      threadId: '1234567890abcdef1234567890abcdef',
    })).toBe(true);
  });

  it('does not flag ordinary learning text or harmless numbers', () => {
    expect(containsUnsafeChildContent({
      finalResponse: 'A triangle has 3 sides. Try drawing one!',
      steps: [{ summary: 'Found 3 notes in the library.' }],
    })).toBe(false);
  });
});

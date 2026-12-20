import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUUID } from '@/lib/application/uuid';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createUUID', () => {
  it('uses native randomUUID when the secure-context API is available', () => {
    const native = '123e4567-e89b-42d3-a456-426614174000';
    const randomUUID = vi.fn(() => native);
    vi.stubGlobal('crypto', { randomUUID } as unknown as Crypto);

    expect(createUUID()).toBe(native);
    expect(randomUUID).toHaveBeenCalledOnce();
  });

  it('creates an RFC 4122 version 4 UUID with getRandomValues on insecure LAN pages', () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      bytes.set(Array.from({ length: 16 }, (_, index) => index));
      return bytes;
    });
    vi.stubGlobal('crypto', { getRandomValues } as unknown as Crypto);

    expect(createUUID()).toBe('00010203-0405-4607-8809-0a0b0c0d0e0f');
    expect(getRandomValues).toHaveBeenCalledOnce();
  });

  it('fails clearly instead of using predictable Math.random IDs', () => {
    vi.stubGlobal('crypto', {} as Crypto);
    expect(() => createUUID()).toThrow('Secure random UUID generation is unavailable');
  });
});

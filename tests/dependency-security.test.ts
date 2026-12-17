import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const rootRequire = createRequire(`${process.cwd()}/package.json`);

describe('dependency security overrides', () => {
  it('resolves Next’s PostCSS to the patched override', () => {
    const nextRequire = createRequire(rootRequire.resolve('next/package.json'));
    const pkg = nextRequire('postcss/package.json') as { version: string };
    expect(pkg.version).toBe('8.5.35');
  });
});

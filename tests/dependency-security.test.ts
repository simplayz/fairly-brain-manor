import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const rootRequire = createRequire(`${process.cwd()}/package.json`);

describe('dependency security overrides', () => {
  it('keeps Tailwind packages aligned without the vulnerable oxide tar dependency', () => {
    const oxide = rootRequire('@tailwindcss/oxide/package.json') as { version: string; dependencies?: Record<string, string> };
    const plugin = JSON.parse(readFileSync(path.resolve(path.dirname(rootRequire.resolve('@tailwindcss/postcss')), '../package.json'), 'utf8')) as { version: string };
    const tailwind = JSON.parse(readFileSync(path.resolve(path.dirname(rootRequire.resolve('tailwindcss')), '../package.json'), 'utf8')) as { version: string };
    expect(oxide.version).toBe('4.1.18');
    expect(plugin.version).toBe(oxide.version);
    expect(tailwind.version).toBe(oxide.version);
    expect(oxide.dependencies?.tar).toBeUndefined();
  });

  it('resolves Next’s PostCSS to the patched override', () => {
    const nextRequire = createRequire(rootRequire.resolve('next/package.json'));
    const pkg = nextRequire('postcss/package.json') as { version: string };
    expect(pkg.version).toBe('8.5.35');
  });
});

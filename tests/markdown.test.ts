import { describe, expect, it } from 'vitest';

import { parseInline, parseMarkdown } from '../lib/markdown';

describe('parseMarkdown — blocks', () => {
  it('renders bullet items as an unordered list', () => {
    const blocks = parseMarkdown('- alpha\n- beta\n- gamma');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ kind: 'list', ordered: false });
    if (blocks[0].kind === 'list') {
      expect(blocks[0].items).toHaveLength(3);
      expect(blocks[0].items[0][0]).toMatchObject({ kind: 'text', text: 'alpha' });
    }
  });

  it('renders numbered items as an ordered list (F-13: was a bullet)', () => {
    const blocks = parseMarkdown('1. first\n2. second');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ kind: 'list', ordered: true });
    if (blocks[0].kind === 'list') {
      expect(blocks[0].items).toHaveLength(2);
      expect(blocks[0].items[1][0]).toMatchObject({ text: 'second' });
    }
  });

  it('splits mixed markers into two lists', () => {
    const blocks = parseMarkdown('- a\n- b\n1. one\n2. two');
    expect(blocks.map((b) => (b.kind === 'list' ? b.ordered : b.kind))).toEqual([
      false,
      true,
    ]);
  });

  it('joins consecutive prose lines into one paragraph', () => {
    const blocks = parseMarkdown('line one\nline two\n\nsecond para');
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ kind: 'paragraph' });
    if (blocks[0].kind === 'paragraph' && blocks[1].kind === 'paragraph') {
      expect(blocks[0].spans[0]).toMatchObject({ text: 'line one line two' });
      expect(blocks[1].spans[0]).toMatchObject({ text: 'second para' });
    }
  });

  it('parses headings by marker level', () => {
    const blocks = parseMarkdown('# Top\n## Sub\n### Deep');
    expect(
      blocks.map((b) => (b.kind === 'heading' ? b.level : b.kind)),
    ).toEqual([1, 2, 3]);
  });

  it('captures fenced code blocks with their language', () => {
    const blocks = parseMarkdown('```ts\nconst x = 1;\n```');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      kind: 'code',
      lang: 'ts',
      text: 'const x = 1;',
    });
  });

  it('keeps a code fence from leaking into surrounding prose', () => {
    const blocks = parseMarkdown('before\n```\ncode\n```\nafter');
    expect(blocks.map((b) => b.kind)).toEqual(['paragraph', 'code', 'paragraph']);
  });
});

describe('parseInline — spans', () => {
  it('parses bold, italic, inline code and links', () => {
    const spans = parseInline('a **b** *c* `d` [e](https://example.com)');
    expect(spans.map((s) => s.kind)).toEqual([
      'text',
      'strong',
      'text',
      'em',
      'text',
      'code',
      'text',
      'link',
    ]);
    expect(spans[7]).toMatchObject({
      text: 'e',
      href: 'https://example.com',
    });
  });

  it('prefers bold over italic at the same position', () => {
    const spans = parseInline('**both**');
    expect(spans[0]).toMatchObject({ kind: 'strong', text: 'both' });
  });

  it('leaves unmatched markers as plain text', () => {
    const spans = parseInline('2 * 3 = 6');
    expect(spans).toEqual([{ kind: 'text', text: '2 * 3 = 6' }]);
  });

  it('round-trips plain chat text unchanged', () => {
    const spans = parseInline('just a sentence, no markup.');
    expect(spans).toEqual([
      { kind: 'text', text: 'just a sentence, no markup.' },
    ]);
  });
});


describe('untrusted markdown safety', () => {
  it('renders only absolute HTTP and HTTPS links as links', () => {
    for (const input of ['[bad](javascript:alert)', '[bad](data:text/html,x)', '[bad](//example.com)', '[bad](/relative)', '[bad](javascript%3Aalert)']) {
      expect(parseInline(input).every((span) => span.kind !== 'link')).toBe(true);
    }
    expect(parseInline('[safe](https://example.com)')[0]).toMatchObject({ kind: 'link', href: 'https://example.com' });
  });
  it('preserves whitespace in fenced source', () => {
    expect(parseMarkdown('```mermaid\nflowchart TD\n  A[Hello] --> B[World]\n```')[0]).toMatchObject({ kind: 'code', text: 'flowchart TD\n  A[Hello] --> B[World]' });
  });
});

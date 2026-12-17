/**
 * Lightweight markdown parser for chat notes (F-13). Pure and
 * dependency-free so it can be unit-tested in the node environment —
 * headings, paragraphs, bullet/ordered lists and fenced code blocks,
 * plus bold / italic / inline-code / link spans.
 */

export type InlineSpan =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; text: string }
  | { kind: 'em'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string };

export type MarkdownBlock =
  | { kind: 'heading'; level: number; spans: InlineSpan[] }
  | { kind: 'paragraph'; spans: InlineSpan[] }
  | { kind: 'list'; ordered: boolean; items: InlineSpan[][] }
  | { kind: 'code'; lang: string; text: string };

// Alternation order matters: fenced spans first, then bold (before the
// single-star rule can swallow '**'), then links, then italics.
const INLINE_RE =
  /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\[[^\]]+\]\([^)\s]+\))|(\*[^*\s][^*]*\*)|(_[^_\s][^_]*_)/g;

/** Parse inline markdown into a flat span list (plain text preserved). */
export function parseInline(text: string): InlineSpan[] {
  const spans: InlineSpan[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    const idx = m.index ?? 0;
    if (idx > last) spans.push({ kind: 'text', text: text.slice(last, idx) });
    const [full, code, strongA, strongB, link, emA, emB] = m;
    if (code) spans.push({ kind: 'code', text: full.slice(1, -1) });
    else if (strongA || strongB) spans.push({ kind: 'strong', text: full.slice(2, -2) });
    else if (link) {
      const close = full.indexOf(']');
      const label = full.slice(1, close);
      const href = full.slice(full.indexOf('(') + 1, -1);
      // No relative, protocol-relative, javascript, data or control-character URLs.
      try {
        const url = new URL(href);
        if ((url.protocol === 'http:' || url.protocol === 'https:') && !/[\x00-\x20\x7f]/.test(href)) spans.push({ kind: 'link', text: label, href });
        else spans.push({ kind: 'text', text: full });
      } catch { spans.push({ kind: 'text', text: full }); }
    } else if (emA || emB) spans.push({ kind: 'em', text: full.slice(1, -1) });
    last = idx + full.length;
  }
  if (last < text.length) spans.push({ kind: 'text', text: text.slice(last) });
  return spans;
}

/**
 * Parse markdown into blocks. Consecutive prose lines join into one
 * paragraph; blank lines separate blocks; list markers switch list kind
 * (ordered vs bullet) so mixed output stays two lists, not one.
 */
export function parseMarkdown(src: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[][] } | null = null;
  let code: { lang: string; lines: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    blocks.push({ kind: 'paragraph', spans: parseInline(paragraph.join(' ')) });
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    blocks.push({
      kind: 'list',
      ordered: list.ordered,
      items: list.items.map((item) => parseInline(item.join(' '))),
    });
    list = null;
  };
  const flushCode = () => {
    if (!code) return;
    blocks.push({ kind: 'code', lang: code.lang, text: code.lines.join('\n') });
    code = null;
  };

  for (const raw of src.split('\n')) {
    const line = raw.trim();
    if (code) {
      if (line.startsWith('```')) flushCode();
      else code.lines.push(raw.replace(/\r$/, ''));
      continue;
    }
    if (line.startsWith('```')) {
      flushParagraph();
      flushList();
      code = { lang: line.slice(3).trim(), lines: [] };
      continue;
    }
    if (!line) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({
        kind: 'heading',
        level: heading[1].length,
        spans: parseInline(heading[2]),
      });
      continue;
    }
    const orderedItem = /^\d+\.\s+(.*)$/.exec(line);
    const bulletItem = /^[-*]\s+(.*)$/.exec(line);
    const item = orderedItem ?? bulletItem;
    if (item) {
      flushParagraph();
      const ordered = Boolean(orderedItem);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push([item[1]]);
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  flushCode();
  return blocks;
}

/**
 * A deliberately small, bounded Mermaid flowchart subset. Do not broaden this
 * grammar without reviewing Mermaid directives, links, HTML, styles and URLs.
 * Unsupported input stays visible as plain code; it is never evaluated.
 *
 * Reviewed broadening (2026-12-17): node shapes `ID(label)` (rounded),
 * `ID((label))` (stadium) and `ID{{label}}` (hexagon), with label charsets
 * that exclude brackets, braces and slashes so shape delimiters stay
 * unambiguous (no `A([x])` parallelogram confusion), plus edge styles
 * `<-->`, `o-->`, `x-->`, `--o` and `--x`. Still rejected: subgraphs,
 * directives (`%%{…}%%`), `click`, HTML and `<`/`>` labels, links/URLs,
 * `style`/`classDef`, and text-labeled edges (`-- text -->`) whose mermaid
 * semantics cannot be verified here.
 */
const ID = String.raw`[A-Za-z][A-Za-z0-9_]{0,39}`;
/** `[label]` keeps the historic charset (parentheses allowed inside). */
const BOX_LABEL = String.raw`[A-Za-z0-9 ,.!?:()'_-]{1,120}`;
/** New shapes exclude their own delimiters plus brackets and slashes. */
const PLAIN_LABEL = String.raw`[A-Za-z0-9 ,.!?:'_-]{1,120}`;
const NODE = String.raw`${ID}(?:\[${BOX_LABEL}\]|\(\(${PLAIN_LABEL}\)\)|\(${PLAIN_LABEL}\)|\{\{${PLAIN_LABEL}\}\})?`;
const EDGE = String.raw`(?:<-->|o-->|x-->|-->|---|==>|-\.->|--o|--x)`;
const LINE = new RegExp(String.raw`^\s*${NODE}(?:\s*${EDGE}\s*${NODE})?\s*$`);
export function isSafeMermaidFlowchart(source: string): boolean {
  if (source.length === 0 || source.length > 8000 || source.includes('\r')) return false;
  const lines = source.split('\n');
  if (lines.length < 2 || lines.length > 100 || !/^\s*(?:flowchart|graph)\s+(?:TD|TB|BT|LR|RL)\s*$/i.test(lines[0])) return false;
  const statements = lines.slice(1).filter((line) => line.trim() !== '');
  return statements.length > 0 && statements.every((line) => line.length <= 300 && LINE.test(line));
}

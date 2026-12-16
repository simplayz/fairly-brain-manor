/**
 * A deliberately small, bounded Mermaid flowchart subset. Do not broaden this
 * grammar without reviewing Mermaid directives, links, HTML, styles and URLs.
 * Unsupported input stays visible as plain code; it is never evaluated.
 */
const NODE = String.raw`[A-Za-z][A-Za-z0-9_]{0,39}(?:\[[A-Za-z0-9 ,.!?:()'_-]{1,120}\])?`;
const LINE = new RegExp(String.raw`^\s*${NODE}(?:\s*(?:-->|---|==>|-\.->)\s*${NODE})?\s*$`);
export function isSafeMermaidFlowchart(source: string): boolean {
  if (source.length === 0 || source.length > 8000 || source.includes('\r')) return false;
  const lines = source.split('\n');
  if (lines.length < 2 || lines.length > 100 || !/^\s*(?:flowchart|graph)\s+(?:TD|TB|BT|LR|RL)\s*$/i.test(lines[0])) return false;
  const statements = lines.slice(1).filter((line) => line.trim() !== '');
  return statements.length > 0 && statements.every((line) => line.length <= 300 && LINE.test(line));
}

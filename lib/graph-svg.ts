/**
 * Deterministic SVG export for parsed xyflow graphs. Everything rendered is
 * generated from validated labels with XML escaping - no foreign input is
 * interpolated unescaped. Node placement is a fixed index grid so two
 * exports of the same graph are byte-identical.
 */

import type { SafeGraph } from '@/lib/xyflow-data';
import { MAX_EXPORT_DIMENSION } from '@/lib/diagram-export';

const NODE_WIDTH = 180;
const NODE_HEIGHT = 56;
const COLUMNS = 3;
const GAP_X = 40;
const GAP_Y = 54;
const PADDING = 24;
const MAX_EDGE_LABEL_CHARS = 24;
const MAX_LABEL_LINES = 3;
const MAX_LINE_CHARS = 22;

const COLORS = {
  background: '#f4ecdf',
  nodeFill: '#fffaf3',
  nodeStroke: '#a3907c',
  nodeText: '#2b241c',
  edge: '#6f5a48',
  edgeLabel: '#4a3d30',
} as const;

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLabel(label: string, maxChars: number, maxLines: number): string[] {
  const lines: string[] = [];
  let rest = label.trim();
  while (rest.length > 0 && lines.length < maxLines) {
    if (rest.length <= maxChars) {
      lines.push(rest);
      rest = '';
      break;
    }
    let cut = rest.lastIndexOf(' ', maxChars);
    if (cut < Math.floor(maxChars / 2)) cut = maxChars;
    lines.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest.length > 0 && lines.length > 0) {
    lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, Math.max(0, maxChars - 1))}…`;
  }
  return lines.length > 0 ? lines : [''];
}

function gridPosition(index: number): { x: number; y: number } {
  return {
    x: PADDING + (index % COLUMNS) * (NODE_WIDTH + GAP_X),
    y: PADDING + Math.floor(index / COLUMNS) * (NODE_HEIGHT + GAP_Y),
  };
}

/** Point where a ray from the node center toward (dx, dy) leaves the node box. */
function borderPoint(centerX: number, centerY: number, dx: number, dy: number): { x: number; y: number } {
  const stepX = Math.abs(dx) < 1e-9 ? Number.POSITIVE_INFINITY : (NODE_WIDTH / 2) / Math.abs(dx);
  const stepY = Math.abs(dy) < 1e-9 ? Number.POSITIVE_INFINITY : (NODE_HEIGHT / 2) / Math.abs(dy);
  const step = Math.min(stepX, stepY);
  return { x: centerX + dx * step, y: centerY + dy * step };
}

/** Renders a validated graph to a standalone SVG document string. */
export function graphToSvg(graph: SafeGraph): string {
  const rows = Math.max(1, Math.ceil(graph.nodes.length / COLUMNS));
  const width = Math.min(MAX_EXPORT_DIMENSION, PADDING * 2 + COLUMNS * NODE_WIDTH + (COLUMNS - 1) * GAP_X);
  const height = Math.min(MAX_EXPORT_DIMENSION, PADDING * 2 + rows * NODE_HEIGHT + (rows - 1) * GAP_Y);

  const centers = new Map<string, { x: number; y: number }>();
  graph.nodes.forEach((node, index) => {
    const position = gridPosition(index);
    centers.set(node.id, { x: position.x + NODE_WIDTH / 2, y: position.y + NODE_HEIGHT / 2 });
  });

  const edges: string[] = [];
  const edgeLabels: string[] = [];
  for (const edge of graph.edges) {
    const from = centers.get(edge.source);
    const to = centers.get(edge.target);
    if (!from || !to) continue;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) continue;
    const start = borderPoint(from.x, from.y, dx, dy);
    const end = borderPoint(to.x, to.y, -dx, -dy);
    edges.push(
      `<line x1="${start.x.toFixed(2)}" y1="${start.y.toFixed(2)}" x2="${end.x.toFixed(2)}" y2="${end.y.toFixed(2)}" stroke="${COLORS.edge}" stroke-width="2" marker-end="url(#graph-arrow)" />`,
    );
    if ((edge.label ?? '').trim().length > 0) {
      const label = xmlEscape(wrapLabel(edge.label ?? '', MAX_EDGE_LABEL_CHARS, 1)[0]);
      const midX = ((start.x + end.x) / 2).toFixed(2);
      const midY = ((start.y + end.y) / 2).toFixed(2);
      edgeLabels.push(
        `<text x="${midX}" y="${midY}" text-anchor="middle" dominant-baseline="middle" font-size="12" fill="${COLORS.edgeLabel}" stroke="${COLORS.background}" stroke-width="4" paint-order="stroke" font-family="system-ui, sans-serif">${label}</text>`,
      );
    }
  }

  const nodes: string[] = [];
  graph.nodes.forEach((node, index) => {
    const { x, y } = gridPosition(index);
    const lines = wrapLabel(node.label, MAX_LINE_CHARS, MAX_LABEL_LINES);
    const firstBaseline = y + NODE_HEIGHT / 2 - ((lines.length - 1) * 15) / 2 + 4;
    const text = lines
      .map(
        (line, lineIndex) =>
          `<text x="${x + NODE_WIDTH / 2}" y="${(firstBaseline + lineIndex * 15).toFixed(2)}" text-anchor="middle" font-size="13" fill="${COLORS.nodeText}" font-family="system-ui, sans-serif">${xmlEscape(line)}</text>`,
      )
      .join('');
    nodes.push(
      `<g><rect x="${x}" y="${y}" width="${NODE_WIDTH}" height="${NODE_HEIGHT}" rx="10" fill="${COLORS.nodeFill}" stroke="${COLORS.nodeStroke}" stroke-width="1.5" />${text}</g>`,
    );
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, sans-serif">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${COLORS.background}" />`,
    `<defs><marker id="graph-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${COLORS.edge}" /></marker></defs>`,
    edges.join(''),
    nodes.join(''),
    edgeLabels.join(''),
    '</svg>',
  ].join('');
}

import { describe, expect, it } from 'vitest';
import { parseSafeGraph } from '@/lib/xyflow-data';

describe('untrusted XYFlow data', () => {
  const graph = { nodes: [{ id: 'start', label: 'Start' }, { id: 'end', label: 'Finish' }], edges: [{ source: 'start', target: 'end', label: 'Next' }] };
  it('accepts only bounded node and edge data and preserves plain labels', () => {
    expect(parseSafeGraph(JSON.stringify(graph))).toEqual(graph);
    const text = '<img src=x onerror=alert(1)>';
    expect(parseSafeGraph(JSON.stringify({ nodes: [{ id: 'safe', label: text }], edges: [] }))?.nodes[0].label).toBe(text);
  });
  it('rejects unknown fields, custom components, styles, links, invalid identifiers and missing nodes', () => {
    for (const input of [
      { ...graph, onClick: 'alert(1)' },
      { ...graph, nodes: [{ id: 'start', label: 'x', type: 'custom' }] },
      { ...graph, nodes: [{ id: 'start', label: 'x', style: { color: 'red' } }] },
      { ...graph, nodes: [{ id: '../path', label: 'x' }] },
      { ...graph, nodes: [{ id: 'start', label: 'x' }, { id: 'start', label: 'y' }] },
      { ...graph, edges: [{ source: 'start', target: 'missing' }] },
      { ...graph, edges: [{ source: 'start', target: 'end', href: 'https://example.com' }] },
    ]) expect(parseSafeGraph(JSON.stringify(input))).toBeNull();
    expect(parseSafeGraph('{')).toBeNull();
  });
  it('enforces source, node, edge and label budgets', () => {
    expect(parseSafeGraph(' '.repeat(16001))).toBeNull();
    expect(parseSafeGraph(JSON.stringify({ nodes: [], edges: [] }))).toBeNull();
    expect(parseSafeGraph(JSON.stringify({ nodes: Array.from({ length: 41 }, (_, i) => ({ id: `n${i}`, label: 'x' })), edges: [] }))).toBeNull();
    expect(parseSafeGraph(JSON.stringify({ nodes: [{ id: 'a', label: 'a' }], edges: Array.from({ length: 81 }, () => ({ source: 'a', target: 'a' })) }))).toBeNull();
    expect(parseSafeGraph(JSON.stringify({ nodes: [{ id: 'a', label: 'x'.repeat(121) }], edges: [] }))).toBeNull();
  });
});

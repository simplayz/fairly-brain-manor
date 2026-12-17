import { describe, expect, it } from 'vitest';
import { graphToSvg } from '@/lib/graph-svg';
import { parseSafeGraph } from '@/lib/xyflow-data';

const source = JSON.stringify({
  nodes: [
    { id: 'a', label: 'Alpha & <Beta>' },
    { id: 'b', label: 'Second node' },
    { id: 'c', label: 'Third' },
  ],
  edges: [
    { source: 'a', target: 'b', label: 'next & <x>' },
    { source: 'b', target: 'c' },
  ],
});

describe('graphToSvg (xyflow export)', () => {
  const graph = parseSafeGraph(source);
  if (!graph) throw new Error('fixture must parse');

  it('emits a standalone SVG containing every node and edge', () => {
    const svg = graphToSvg(graph);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('viewBox="0 0');
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('Alpha &amp; &lt;Beta&gt;');
    expect(svg).toContain('Second node');
    expect(svg).toContain('Third');
    expect(svg.match(/<line /g)).toHaveLength(2);
    expect(svg).toContain('next &amp; &lt;x&gt;');
    expect(svg).not.toContain('<script');
  });

  it('is deterministic for the same graph', () => {
    const again = parseSafeGraph(source);
    if (!again) throw new Error('fixture must parse');
    expect(graphToSvg(again)).toBe(graphToSvg(graph));
  });

  it('XML-escapes hostile labels instead of interpolating them', () => {
    const hostile = JSON.stringify({
      nodes: [{ id: 'a', label: '</svg><script>alert(1)</script>' }],
      edges: [],
    });
    const parsed = parseSafeGraph(hostile);
    if (!parsed) throw new Error('fixture must parse');
    const svg = graphToSvg(parsed);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;/svg&gt;');
    expect(svg).not.toContain('<line ');
  });
});

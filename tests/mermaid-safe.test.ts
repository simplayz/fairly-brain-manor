import { describe, expect, it } from 'vitest';
import { isSafeMermaidFlowchart } from '@/lib/mermaid-safe';

describe('untrusted Mermaid flowcharts', () => {
  it('accepts a bounded simple flowchart', () => {
    expect(isSafeMermaidFlowchart('flowchart TD\n  A[Start here] --> B[Next step]\n  B --> C[Done]')).toBe(true);
    expect(isSafeMermaidFlowchart('graph LR\nA --- B\nB -.-> C')).toBe(true);
  });
  it('rejects directives, callbacks, styling, HTML, links and unsupported diagrams', () => {
    for (const value of [
      '%%{init: {"securityLevel":"loose"}}%%\nflowchart TD\nA --> B',
      'flowchart TD\nA --> B\nclick A "https://example.com"',
      'flowchart TD\nA[<img src=x onerror=alert(1)>] --> B',
      'flowchart TD\nA --> B\nstyle A fill:red',
      'flowchart TD\nA --> B\nA[https://example.com]',
      'sequenceDiagram\nA->>B: Hello',
      'flowchart TD\nA --> B; C --> D',
    ]) expect(isSafeMermaidFlowchart(value), value).toBe(false);
  });
  it('rejects oversized sources and excessive lines', () => {
    expect(isSafeMermaidFlowchart(`flowchart TD\n${'A --> B\n'.repeat(101)}`)).toBe(false);
    expect(isSafeMermaidFlowchart(`flowchart TD\nA[${'x'.repeat(8001)}]`)).toBe(false);
  });
  it('accepts the reviewed shape and edge broadening', () => {
    for (const value of [
      'flowchart TD\nA(Round label) --> B',
      'flowchart TD\nA((Stadium)) --> B{{Hex}}',
      'flowchart TD\nA <--> B\nB o--> C\nC x--> D',
      'flowchart TD\nA --o B\nB --x C',
      'flowchart TD\nA[Box (with parens)] --- B',
    ]) expect(isSafeMermaidFlowchart(value), value).toBe(true);
  });
  it('still rejects labeled edges, unambiguous-shape confusion and URLs in new shapes', () => {
    for (const value of [
      'flowchart TD\nA -- text --> B',
      'flowchart TD\nA((unbalanced) --> B',
      'flowchart TD\nA([parallelogram]) --> B',
      'flowchart TD\nA(my [bracket]) --> B',
      'flowchart TD\nA(https://example.com) --> B',
    ]) expect(isSafeMermaidFlowchart(value), value).toBe(false);
  });
});

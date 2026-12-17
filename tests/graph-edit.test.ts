import { describe, expect, it } from 'vitest';
import { applyGraphEdit } from '@/lib/application/actions/graph-edit';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import type { ManorState } from '@/lib/types';

const validA = JSON.stringify({
  nodes: [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' }],
  edges: [{ source: 'a', target: 'b' }],
});
const validB = JSON.stringify(
  {
    nodes: [{ id: 'a', label: 'Alpha v2' }, { id: 'b', label: 'Beta' }],
    edges: [{ source: 'a', target: 'b' }],
  },
  null,
  2,
);
const when = '2026-12-17T00:00:00.000Z';

function fenced(source: string): string {
  return `Here is the graph:\n\`\`\`xyflow\n${source}\n\`\`\`\nDone.`;
}

function sample(content: string): ManorState {
  return {
    ...structuredClone(DEFAULT_MANOR_STATE),
    chatHistory: [{ id: 'msg-1', role: 'assistant', content, timestamp: when }],
  };
}

describe('applyGraphEdit (diff-reviewed fence rewrite)', () => {
  it('rewrites exactly one fence and touches nothing else', () => {
    const original = sample(fenced(validA));
    const next = applyGraphEdit(original, { messageId: 'msg-1', originalSource: validA, newSource: validB });
    expect(next).not.toBe(original);
    expect(next.chatHistory[0].content).toContain('Alpha v2');
    expect(next.chatHistory[0].content).toContain('Here is the graph:');
    expect(next.chatHistory[0].content).toContain('Done.');
    expect(next.chatHistory[0].content).not.toContain(validA);
    expect(next.rooms).toEqual(original.rooms);
    expect(next.chatHistory[0].id).toBe('msg-1');
  });

  it('is naturally idempotent: replaying an applied edit is a no-op', () => {
    const original = sample(fenced(validA));
    const next = applyGraphEdit(original, { messageId: 'msg-1', originalSource: validA, newSource: validB });
    expect(applyGraphEdit(next, { messageId: 'msg-1', originalSource: validA, newSource: validB })).toBe(next);
    expect(applyGraphEdit(original, { messageId: 'msg-1', originalSource: validA, newSource: validA })).toBe(original);
  });

  it('no-ops on missing messages, stale sources, duplicates and invalid graphs', () => {
    const original = sample(fenced(validA));
    const args = { messageId: 'msg-1', originalSource: validA, newSource: validB };
    expect(applyGraphEdit(original, { ...args, messageId: 'missing' })).toBe(original);
    expect(applyGraphEdit(original, { ...args, originalSource: 'stale-source' })).toBe(original);
    expect(applyGraphEdit(original, { ...args, newSource: '{"nodes":[]}' })).toBe(original);
    expect(applyGraphEdit(original, { ...args, newSource: '{"nodes":[{"id":"a","label":"x"}],"edges":[{"source":"a","target":"zz"}]}' })).toBe(original);
    expect(applyGraphEdit(original, { ...args, originalSource: 'x'.repeat(16_001) })).toBe(original);
    expect(applyGraphEdit(original, { ...args, newSource: 'y'.repeat(16_001) })).toBe(original);
    const duplicate = sample(`${fenced(validA)}\n${fenced(validA)}`);
    expect(applyGraphEdit(duplicate, args)).toBe(duplicate);
    const userMessage: ManorState = {
      ...original,
      chatHistory: [{ ...original.chatHistory[0], role: 'user' }],
    };
    expect(applyGraphEdit(userMessage, args)).toBe(userMessage);
    const missingMessage = sample('nothing here');
    expect(applyGraphEdit(missingMessage, args)).toBe(missingMessage);
  });
});

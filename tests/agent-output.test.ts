import { describe, expect, it } from 'vitest';
import { agentOutputSchema } from '@/lib/application/dto/agent-output';

const validOutput = {
  needsHumanInput: false,
  finalResponse: '## Plan\n- Do the thing.',
  steps: [
    {
      nodeId: 'router',
      nodeLabel: 'Triage Router',
      summary: 'routed',
      output: 'route=research',
    },
  ],
  suggestedTasks: [
    { title: 'Order seeds', priority: 'medium', roomId: 'library' },
  ],
};

describe('agentOutputSchema (F-06 strict post-validation)', () => {
  it('accepts a valid direct-run output', () => {
    expect(agentOutputSchema.safeParse(validOutput).success).toBe(true);
  });

  it('accepts a valid HITL-pause output without suggestions', () => {
    const hitl = {
      needsHumanInput: true,
      hitlRequest: {
        title: 'Confirm focus',
        reason: 'The goal is broad.',
        requiredInputs: ['Pick a priority'],
        options: [
          { label: 'A', value: 'a' },
          { label: 'B', value: 'b' },
        ],
      },
      finalResponse: 'Which first?',
      steps: [],
    };
    expect(agentOutputSchema.safeParse(hitl).success).toBe(true);
  });

  it('rejects an invalid priority enum value', () => {
    const bad = {
      ...validOutput,
      suggestedTasks: [
        { title: 'x', priority: 'urgent', roomId: 'library' },
      ],
    };
    expect(agentOutputSchema.safeParse(bad).success).toBe(false);
  });

  it('rejects fewer than 2 HITL options', () => {
    const bad = {
      needsHumanInput: true,
      hitlRequest: {
        title: 'Pick',
        reason: 'r',
        requiredInputs: ['i'],
        options: [{ label: 'Only', value: 'one' }],
      },
      finalResponse: 'f',
      steps: [],
    };
    expect(agentOutputSchema.safeParse(bad).success).toBe(false);
  });

  it('rejects missing finalResponse', () => {
    const { finalResponse: _fr, ...rest } = validOutput;
    expect(agentOutputSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects non-object payloads', () => {
    expect(agentOutputSchema.safeParse('hello').success).toBe(false);
    expect(agentOutputSchema.safeParse(null).success).toBe(false);
  });

  it('accepts bounded task/note update suggestions', () => {
    const withUpdates = {
      ...validOutput,
      suggestedTaskUpdates: [
        { roomId: 'library', title: 'Old title', newTitle: 'New title', priority: 'high' },
      ],
      suggestedNoteUpdates: [
        { roomId: 'library', title: 'Old note', content: 'Fresh body' },
      ],
    };
    expect(agentOutputSchema.safeParse(withUpdates).success).toBe(true);
  });

  it('rejects malformed or oversized update suggestions', () => {
    expect(
      agentOutputSchema.safeParse({
        ...validOutput,
        suggestedTaskUpdates: [{ roomId: 'library', title: 'Old', priority: 'urgent' }],
      }).success,
    ).toBe(false);
    expect(
      agentOutputSchema.safeParse({ ...validOutput, suggestedTaskUpdates: [{ roomId: 'library' }] }).success,
    ).toBe(false);
    expect(
      agentOutputSchema.safeParse({
        ...validOutput,
        suggestedNoteUpdates: [{ roomId: 'library', title: 'N', content: 'x'.repeat(20_001) }],
      }).success,
    ).toBe(false);
    expect(
      agentOutputSchema.safeParse({
        ...validOutput,
        suggestedTaskUpdates: Array.from({ length: 7 }, () => ({ roomId: 'library', title: 'T', newTitle: 'N' })),
      }).success,
    ).toBe(false);
  });
});

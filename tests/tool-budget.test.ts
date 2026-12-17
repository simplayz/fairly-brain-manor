import { describe, expect, it } from 'vitest';
import { SubagentToolBudget, ToolCallBudgetExceeded, MAX_TOOL_CALLS_PER_ROUND, MAX_TOOL_CALLS_PER_SUBAGENT } from '@/lib/application/workflow/tool-budget';

describe('subagent tool-call budget', () => {
  it('accepts the inclusive per-round and total boundaries', () => {
    const budget = new SubagentToolBudget();
    expect(() => budget.claim(MAX_TOOL_CALLS_PER_ROUND)).not.toThrow();
    expect(() => budget.claim(MAX_TOOL_CALLS_PER_SUBAGENT - MAX_TOOL_CALLS_PER_ROUND)).not.toThrow();
    expect(() => budget.claim(1)).toThrow(ToolCallBudgetExceeded);
  });

  it('rejects oversized or invalid batches before reserving anything', () => {
    const budget = new SubagentToolBudget();
    for (const count of [MAX_TOOL_CALLS_PER_ROUND + 1, -1, NaN, 1.5, Infinity]) {
      expect(() => budget.claim(count)).toThrow(ToolCallBudgetExceeded);
    }
    expect(() => budget.claim(MAX_TOOL_CALLS_PER_ROUND)).not.toThrow();
  });
});

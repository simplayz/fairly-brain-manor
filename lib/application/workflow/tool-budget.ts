/** Limits apply per subagent execution, including denied tool requests. */
export const MAX_SUBAGENT_TOOL_ROUNDS = 2;
export const MAX_TOOL_CALLS_PER_ROUND = 8;
export const MAX_TOOL_CALLS_PER_SUBAGENT = 12;

export class ToolCallBudgetExceeded extends Error {
  constructor() {
    super('Subagent tool-call budget exceeded.');
    this.name = 'ToolCallBudgetExceeded';
  }
}

/** Claim a complete batch before running any of its calls. */
export class SubagentToolBudget {
  private used = 0;
  claim(count: number): void {
    if (!Number.isSafeInteger(count) || count < 0 || count > MAX_TOOL_CALLS_PER_ROUND || this.used + count > MAX_TOOL_CALLS_PER_SUBAGENT) {
      throw new ToolCallBudgetExceeded();
    }
    this.used += count;
  }
}

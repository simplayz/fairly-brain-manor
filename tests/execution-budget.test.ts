import { describe, expect, it } from 'vitest';
import { MAX_WORKFLOW_NODE_EXECUTIONS, WorkflowExecutionBudget } from '@/lib/application/workflow/execution-budget';

describe('workflow node execution budget', () => {
  it('permits exactly the limit, then fails closed', () => {
    const budget = new WorkflowExecutionBudget();
    for (let i = 0; i < MAX_WORKFLOW_NODE_EXECUTIONS; i++) budget.claimNode();
    expect(() => budget.claimNode()).toThrow('Workflow node-execution budget exceeded.');
    expect(() => budget.claimNode()).toThrow();
    expect(() => new WorkflowExecutionBudget().claimNode()).not.toThrow();
  });
});

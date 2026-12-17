/** Per API stream, including resumed streams and parallel graph branches. */
export const MAX_WORKFLOW_NODE_EXECUTIONS = 64;
export const MAX_WORKFLOW_GRAPH_STEPS = 100;

export class WorkflowExecutionBudget {
  private used = 0;

  claimNode(): void {
    if (this.used >= MAX_WORKFLOW_NODE_EXECUTIONS) {
      throw new Error('Workflow node-execution budget exceeded.');
    }
    this.used += 1;
  }
}

import type { WorkflowEvent } from '@/lib/application/workflow/state';
import type { ChildScope } from '@/lib/application/workflow/child-scope';

export interface ChildNodeStartProjection {
  nodeId: string;
  roomId?: string;
  ts: number;
}

/**
 * Project compiler diagnostics onto the minimal child progress contract.
 * Node summaries, model text, tool calls, and unknown/client-selected nodes
 * never cross this boundary. The fixed server scope is the source of truth.
 */
export function projectChildNodeStart(
  event: WorkflowEvent,
  scope: Pick<ChildScope, 'roomId' | 'workflow'>,
): ChildNodeStartProjection | null {
  if (event.type !== 'node_start' || !Number.isFinite(event.ts)) return null;
  const node = scope.workflow.nodes.find((candidate) => candidate.id === event.nodeId);
  if (!node || node.type !== event.nodeType) return null;
  if (node.roomId) {
    if (node.roomId !== scope.roomId || event.roomId !== scope.roomId) return null;
    return { nodeId: node.id, roomId: scope.roomId, ts: event.ts };
  }
  if (event.roomId !== undefined) return null;
  return { nodeId: node.id, ts: event.ts };
}

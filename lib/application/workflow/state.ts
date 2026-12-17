import { Annotation } from '@langchain/langgraph';
import { messagesStateReducer } from '@langchain/langgraph';
import type { BaseMessage } from '@langchain/core/messages';

/**
 * Runtime state of the compiled manor workflow (F-01).
 *
 * Mirrors the `stateFields` contract exported by `lib/langgraph-export.ts`
 * (F-05) so what the app executes and what the exporter emits stay aligned.
 */

export interface ToolCallRecord {
  name: string;
  /** JSON-serialized arguments actually passed to the tool. */
  args: string;
  /** Tool result, clamped for prompt/state budgets. */
  result: string;
}

export interface RunLogEntry {
  nodeId: string;
  nodeLabel: string;
  nodeType: string;
  roomId?: string;
  roomName?: string;
  summary: string;
  output: string;
  /** Real wall-clock duration measured around the node executor (F-01). */
  durationMs: number;
  /** Actual tool invocations performed by this node (F-01). */
  toolCalls?: ToolCallRecord[];
}

export interface TaskDraft {
  title: string;
  priority: 'low' | 'medium' | 'high';
  roomId: string;
}

export interface NoteDraft {
  title: string;
  content: string;
  roomId: string;
}

/** A model-proposed edit to one existing task (from suggestion_extract). */
export interface TaskUpdateDraft {
  roomId: string;
  /** Exact current title of the target task. */
  title: string;
  newTitle?: string;
  priority?: 'low' | 'medium' | 'high';
}

/** A model-proposed edit to one existing note (from suggestion_extract). */
export interface NoteUpdateDraft {
  roomId: string;
  /** Exact current title of the target note. */
  title: string;
  newTitle?: string;
  content?: string;
}

export const WorkflowState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),
  goal: Annotation<string>({ reducer: (a, b) => b ?? a, default: () => '' }),
  route: Annotation<string>({ reducer: (a, b) => b ?? a, default: () => '' }),
  roomFindings: Annotation<Record<string, string>>({
    reducer: (a, b) => ({ ...a, ...b }),
    default: () => ({}),
  }),
  suggestedTasks: Annotation<TaskDraft[]>({
    reducer: (a, b) => [...a, ...b],
    default: () => [],
  }),
  suggestedNote: Annotation<NoteDraft | null>({
    reducer: (a, b) => b ?? a,
    default: () => null,
  }),
  suggestedTaskUpdates: Annotation<TaskUpdateDraft[]>({
    reducer: (a, b) => [...a, ...b],
    default: () => [],
  }),
  suggestedNoteUpdates: Annotation<NoteUpdateDraft[]>({
    reducer: (a, b) => [...a, ...b],
    default: () => [],
  }),
  finalPlan: Annotation<string>({
    reducer: (a, b) => b ?? a,
    default: () => '',
  }),
  runLog: Annotation<RunLogEntry[]>({
    reducer: (a, b) => [...a, ...b],
    default: () => [],
  }),
});

export type WorkflowStateType = typeof WorkflowState.State;
export type WorkflowUpdate = typeof WorkflowState.Update;

/** Events emitted by node wrappers while a run streams (F-01 SSE). */
export type WorkflowEvent =
  | {
      type: 'node_start';
      nodeId: string;
      nodeLabel: string;
      nodeType: string;
      roomId?: string;
      ts: number;
    }
  | {
      type: 'node_end';
      nodeId: string;
      nodeLabel: string;
      nodeType: string;
      roomId?: string;
      durationMs: number;
      summary: string;
      ts: number;
    }
  | { type: 'token'; text: string; ts: number };

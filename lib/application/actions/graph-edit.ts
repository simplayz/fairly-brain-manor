/**
 * Explicit "rewrite a graph fence in an existing chat message" action.
 *
 * The client computes a fenced ```xyflow source diff, shows it to the user,
 * and only then calls this through the normal `onSyncManorState` autosave
 * path. Every edit is a no-op unless all invariants hold, so replaying an
 * edit (double-click, stale client) can never corrupt the stored chat.
 */

import type { ManorState } from '@/lib/types';
import { parseSafeGraph } from '@/lib/xyflow-data';

/** Persistence bound mirroring the chat entry schema (`content <= 100_000`). */
const MAX_CHAT_CONTENT_CHARS = 100_000;
/** Fence source bound mirroring `xyflow-data`'s parse limit. */
const MAX_GRAPH_SOURCE_CHARS = 16_000;

export interface GraphEditArgs {
  /** id of the assistant chat message containing the fence. */
  messageId: string;
  /** Exact current fence source (the ```xyflow block body) being replaced. */
  originalSource: string;
  /** Replacement fence source; must parse as a bounded SafeGraph. */
  newSource: string;
}

/**
 * Replaces exactly one occurrence of `originalSource` inside the target
 * assistant message. Returns the input state unchanged when the message is
 * missing, the original appears zero or multiple times, the replacement is
 * not a valid graph, or the result would exceed the persistence bound.
 */
export function applyGraphEdit(state: ManorState, args: GraphEditArgs): ManorState {
  const { messageId, originalSource, newSource } = args;
  if (originalSource.length === 0 || originalSource.length > MAX_GRAPH_SOURCE_CHARS) return state;
  if (newSource.length === 0 || newSource.length > MAX_GRAPH_SOURCE_CHARS) return state;
  if (originalSource === newSource) return state;
  if (parseSafeGraph(newSource) === null) return state;

  const message = state.chatHistory.find((entry) => entry.id === messageId);
  if (!message || message.role !== 'assistant') return state;

  const start = message.content.indexOf(originalSource);
  if (start < 0) return state;
  if (message.content.indexOf(originalSource, start + 1) >= 0) return state;
  const end = start + originalSource.length;
  const nextContent = `${message.content.slice(0, start)}${newSource}${message.content.slice(end)}`;
  if (nextContent.length > MAX_CHAT_CONTENT_CHARS) return state;

  return {
    ...state,
    chatHistory: state.chatHistory.map((entry) =>
      entry.id === messageId ? { ...entry, content: nextContent } : entry,
    ),
  };
}

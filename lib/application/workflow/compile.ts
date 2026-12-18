import {
  END,
  Send,
  START,
  StateGraph,
  interrupt,
  isGraphInterrupt,
} from '@langchain/langgraph';

import {
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from '@langchain/core/messages';
import type { BaseMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { createDeepAgent, GENERAL_PURPOSE_SUBAGENT, StateBackend } from 'deepagents';
import type { FilesystemPermission } from 'deepagents';
import { createMiddleware, type AgentMiddleware } from 'langchain';
import type { StructuredTool } from '@langchain/core/tools';
import { ManorReadOnlyBackend } from '@/lib/adapters/vfs/manor-backend';
import { createChatModel } from '@/lib/ai/model';
import { z } from 'zod';
import { withSpan, logEvent } from '@/lib/observability/tracing';
import { wrapToolResult } from '@/lib/application/workflow/tool-result';
import { MAX_SUBAGENT_TOOL_ROUNDS, SubagentToolBudget, ToolCallBudgetExceeded } from '@/lib/application/workflow/tool-budget';
import type { ManorRoom, StateGraphWorkflow, StateGraphNode } from '@/lib/types';
import {
  buildSupervisorSystemInstruction,
  buildSupervisorUserPrompt,
  SUPERVISOR_PROMPT_META,
} from '@/lib/prompts/supervisor.v3';
import {
  buildSubagentSystemInstruction,
  buildSubagentUserPrompt,
  SUBAGENT_PROMPT_META,
} from '@/lib/prompts/subagent.v2';
import {
  buildSuggestionExtractPrompt,
  buildSynthesizerSystemInstruction,
  buildSynthesizerUserPrompt,
  SYNTHESIZER_PROMPT_META,
} from '@/lib/prompts/synthesizer.v3';
import {
  buildRoomsContext,
  clip,
  summarizeRoomContext,
  wrapUntrustedRoomData,
} from '@/lib/prompts/room-context.v2';
import {
  createManorTools,
  selectTools,
  type KnowledgeReader,
  type AnyTool,
} from '@/lib/application/workflow/tools';
import {
  supervisorHitlRequestSchema,
  type SupervisorInterruptValue,
} from '@/lib/application/workflow/supervisor-hitl';
import {
  WorkflowState,
  type NoteDraft,
  type NoteUpdateDraft,
  type RunLogEntry,
  type TaskDraft,
  type TaskUpdateDraft,
  type ToolCallRecord,
  type WorkflowEvent,
  type WorkflowStateType,
} from '@/lib/application/workflow/state';

/**
 * compileManorWorkflow (F-01): builds a real LangGraph StateGraph from the
 * user-edited workflow instead of asking a single LLM call to pretend.
 *
 * - Node executors are selected by `GraphNodeType` (router / subagent / tool /
 *   review / synthesizer / start / end).
 * - Every node wraps its executor with wall-clock timing → `runLog` entries
 *   with real `durationMs` (the old fabricated division is gone).
 * - Review nodes pause via `interrupt()`; the route resumes with
 *   `Command({ resume })` against the persisted checkpointer thread.
 * - The supervisor/router pause (F-06 `needsHumanInput`) is also a persisted
 *   interrupt, so HITL survives a server restart (F-01 acceptance).
 * - `Send` fan-out runs when the router returns `route === 'all'` and the
 *   workflow has `all`-labeled edges.
 */

const routerDecisionSchema = z.object({
  needsHumanInput: z.boolean(),
  hitlRequest: supervisorHitlRequestSchema.optional(),
  route: z.string(),
});
type RouterDecision = z.infer<typeof routerDecisionSchema>;

const suggestionSchema = z.object({
  suggestedTasks: z.array(
    z.object({
      title: z.string(),
      priority: z.enum(['low', 'medium', 'high']),
      roomId: z.string(),
    }),
  ),
  suggestedNote: z
    .object({
      title: z.string(),
      content: z.string(),
      roomId: z.string(),
    })
    .optional(),
  suggestedTaskUpdates: z
    .array(
      z.object({
        roomId: z.string(),
        title: z.string(),
        newTitle: z.string().optional(),
        priority: z.enum(['low', 'medium', 'high']).optional(),
      }),
    )
    .optional(),
  suggestedNoteUpdates: z
    .array(
      z.object({
        roomId: z.string(),
        title: z.string(),
        newTitle: z.string().optional(),
        content: z.string().optional(),
      }),
    )
    .optional(),
});

export interface SupervisorResume {
  kind?: 'supervisor' | 'review';
  reply?: string;
  selectedOption?: string;
  action?: 'approve' | 'reject';
  note?: string;
}

export interface CompileManorWorkflowOptions {
  workflow: StateGraphWorkflow;
  rooms: ManorRoom[];
  /** LangChain chat model (mockable in tests) — built by `createChatModel`. */
  model: BaseChatModel;
  /** Port for real SQLite-backed knowledge tools. */
  reader: KnowledgeReader;
  /** Supervisor-mode context carried into the router node prompt. */
  promptContext: {
    fairyName: string;
    fairyPersona: string;
    mode: 'chat' | 'workflow' | 'intake' | 'hitl_reply';
    activeRoomLabel: string;
    /** Legacy prompt-level HITL context (fresh runs, no thread yet). */
    hitlContext?: {
      questionTitle: string;
      userReply?: string;
      selectedOption?: string;
    };
    /** When true, append the child-friendly instruction layer (MVP child mode). */
    kidMode?: boolean;
    /** P9 — child drawing/photo (data URL) forwarded to a vision-capable model. */
    image?: { dataUrl: string; name: string };
    /** P9 — model override used only when a vision model is enabled server-side. */
    multimodalModel?: string;
  };
  /** Trusted server factory creates tools scoped to the executing node’s room. */
  roomTools?: (roomId: string) => Record<string, AnyTool>;
  /** SSE/diagnostic emitter — called around each node execution. */
  onEvent?: (event: WorkflowEvent) => void;
  /** Persisted checkpointer — enables HITL interrupt/resume across restarts. */
  checkpointer?: BaseCheckpointSaver;
  /** Optional server-enforced ceiling on every registry/room tool name. */
  toolAllowlist?: readonly string[];
  /** Child scope disables mutation-suggestion extraction; adult default is true. */
  suggestionsEnabled?: boolean;
  /** Deny built-in/delegated tools too, not just unknown registry names. */
  strictToolAllowlist?: boolean;
  /**
   * Checkpoint-derived supervisor pause being resumed. Routes obtain this with
   * findPendingSupervisorInterrupt; it is never accepted from client JSON.
   */
  supervisorResumeInterrupt?: SupervisorInterruptValue;
}

type NodeExecution = {
  update: Partial<Record<keyof WorkflowStateType, unknown>>;
  summary: string;
  output?: string;
  toolCalls?: ToolCallRecord[];
};

type NodeExecutor = (state: WorkflowStateType) => Promise<NodeExecution>;

function clampToolResult(text: string, max = 500): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

function messageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        part && typeof part === 'object' && 'text' in part
          ? String((part as { text: unknown }).text ?? '')
          : '',
      )
      .join('');
  }
  return '';
}

/**
 * Recursion bound for one subagent node's DeepAgent graph. Tool rounds are
 * separately capped by MAX_SUBAGENT_TOOL_ROUNDS; this is the hard backstop
 * (DeepAgents' own default is 10000 steps).
 */
const SUBAGENT_DEEP_AGENT_RECURSION_LIMIT = 25;

/**
 * Built-in DeepAgents filesystem operations (ls/read_file/write_file/…) are
 * denied for every subagent node: `node.tools` stays the only permission
 * surface, and ManorReadOnlyBackend additionally refuses mutations.
 */
const MANOR_FILESYSTEM_DENY_RULES: FilesystemPermission[] = [
  { operations: ['read', 'write'], paths: ['/**'], mode: 'deny' },
];

type SubagentMiddlewareDeps = {
  toolBudget: SubagentToolBudget;
  toolCalls: ToolCallRecord[];
  selectedByName: Map<string, AnyTool>;
  strictToolAllowlist?: boolean;
};

/**
 * Re-enforces the Manor subagent contract inside DeepAgents' own agent loop:
 * `afterModel` claims each whole tool-call batch (including denied names)
 * before any tool runs and rejects a third tool-request round; `wrapToolCall`
 * records the raw audit log for `node.tools` executions, wraps every result in
 * untrusted data for the model, and returns the exact denial message for
 * names outside `node.tools`. Built-in `task`/filesystem tools pass through
 * the same wrapping; filesystem operations are denied by
 * MANOR_FILESYSTEM_DENY_RULES and `task` inherits this node's room scope.
 */
function createManorSubagentMiddleware({
  toolBudget,
  toolCalls,
  selectedByName,
  strictToolAllowlist = false,
}: SubagentMiddlewareDeps): AgentMiddleware {
  const claimedCallIds = new Set<string>();
  return {
    name: 'manorSubagentBudget',
    wrapModelCall: async (request, handler) => {
      if (!strictToolAllowlist) return handler(request);
      // DeepAgents adds filesystem, task and summarization capabilities after
      // the custom tool list is assembled. Filter the actual model request as
      // well as denying calls below; prompt instructions are not authorization.
      const tools = request.tools.filter((tool) => {
        const name = (tool as unknown as { name?: unknown }).name;
        return typeof name === 'string' && selectedByName.has(name);
      });
      return handler({ ...request, tools });
    },
    afterModel: async (state) => {
      const messages = Array.isArray(state?.messages) ? state.messages : [];
      let toolRounds = 0;
      for (const message of messages) {
        const calls = (message as { tool_calls?: unknown }).tool_calls;
        if (Array.isArray(calls) && calls.length > 0) toolRounds += 1;
      }
      if (toolRounds > MAX_SUBAGENT_TOOL_ROUNDS) throw new ToolCallBudgetExceeded();
      const last = messages.at(-1) as { tool_calls?: { id?: string }[] } | undefined;
      const batch = Array.isArray(last?.tool_calls) ? last.tool_calls : [];
      if (batch.length > 0) {
        // Validate the whole batch before executing any call, denied names included.
        toolBudget.claim(batch.length);
        for (const call of batch) if (call.id) claimedCallIds.add(call.id);
      }
    },
    wrapToolCall: async (request, handler) => {
      const call = request.toolCall;
      // DeepAgents adds task/filesystem tools outside the supplied registry.
      // In strict child scope, reject those calls before invoking any handler.
      if (strictToolAllowlist && !selectedByName.has(call.name)) {
        if (call.id && !claimedCallIds.has(call.id)) {
          toolBudget.claim(1);
          claimedCallIds.add(call.id);
        }
        return new ToolMessage({
          content: wrapToolResult('Tool is not available for this node.'),
          tool_call_id: call.id ?? `${call.name}-0`,
        });
      }
      if (request.tool === undefined) {
        if (call.id && !claimedCallIds.has(call.id)) {
          toolBudget.claim(1);
          claimedCallIds.add(call.id);
        }
        return new ToolMessage({
          content: wrapToolResult('Tool is not available for this node.'),
          tool_call_id: call.id ?? `${call.name}-0`,
        });
      }
      const message = await withSpan('workflow.tool', async () => handler(request));
      if (!ToolMessage.isInstance(message)) return message;
      const raw =
        typeof message.content === 'string'
          ? message.content
          : JSON.stringify(message.content);
      if (selectedByName.has(call.name)) {
        toolCalls.push({
          name: call.name,
          args: JSON.stringify(
            (call.args ?? {}) as Record<string, unknown>,
          ).slice(0, 400),
          result: clampToolResult(raw),
        });
      }
      return new ToolMessage({
        content: wrapToolResult(raw),
        tool_call_id: message.tool_call_id ?? call.id ?? `${call.name}-0`,
        ...(message.name ? { name: message.name } : {}),
        ...(message.status ? { status: message.status } : {}),
      });
    },
  };
}

export function compileManorWorkflow(options: CompileManorWorkflowOptions) {
  const {
    workflow,
    rooms,
    model,
    reader,
    promptContext,
    roomTools,
    onEvent,
    checkpointer,
    toolAllowlist,
    suggestionsEnabled = true,
    strictToolAllowlist = false,
    supervisorResumeInterrupt,
  } = options;
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const allowedToolNames = toolAllowlist ? new Set(toolAllowlist) : null;
  const restrictTools = (registry: Record<string, AnyTool>) =>
    allowedToolNames
      ? Object.fromEntries(
          Object.entries(registry).filter(([name]) => allowedToolNames.has(name)),
        )
      : registry;
  const toolRegistry = restrictTools(createManorTools(reader, rooms));
  const knownNodeIds = new Set(workflow.nodes.map((n) => n.id));

  const executableNodes = workflow.nodes.filter(
    (n) => n.type !== 'start' && n.type !== 'end',
  );
  const hasReviewNode = workflow.nodes.some((n) => n.type === 'review');
  const nodesManifest = executableNodes
    .map((n) => {
      const room = n.roomId ? roomMap.get(n.roomId) : undefined;
      return `Node "${n.id}" (${n.label}, type=${n.type}${
        room ? `, room="${room.id}" (${room.name})` : ''
      }): ${n.description}\nInstructions: ${n.systemPrompt}`;
    })
    .join('\n\n');
  const edgesManifest = workflow.edges
    .map(
      (e) => `${e.source} -> ${e.target}${e.label ? ` [when: ${e.label}]` : ''}`,
    )
    .join('\n');

  /** Conditional labels available per source node — the router's legal routes. */
  const routeKeysByNode = new Map<string, string[]>();
  for (const edge of workflow.edges) {
    if (!edge.isConditional || !knownNodeIds.has(edge.source)) continue;
    const key = edge.label?.trim();
    if (!key) continue;
    const keys = routeKeysByNode.get(edge.source) ?? [];
    if (!keys.includes(key)) keys.push(key);
    routeKeysByNode.set(edge.source, keys);
  }

  const buildSupervisorMessages = (
    goal: string,
    hitlContext?: (typeof promptContext)['hitlContext'],
  ) => {
    const systemInstruction = buildSupervisorSystemInstruction({
      fairyName: promptContext.fairyName,
      fairyPersona: promptContext.fairyPersona,
      mode: promptContext.mode,
      hasHitlReply: Boolean(hitlContext),
      hasReviewNode,
      kidMode: promptContext.kidMode,
    });
    const prompt = buildSupervisorUserPrompt({
      goal,
      ...(hitlContext ? { hitlContext } : {}),
      activeRoomLabel: promptContext.activeRoomLabel,
      workflowName: workflow.name,
      nodesManifest,
      edgesManifest,
      roomsContext: buildRoomsContext(rooms),
    });
    return [
      { role: 'system' as const, content: systemInstruction },
      { role: 'user' as const, content: prompt },
    ];
  };

  const executors = new Map<string, NodeExecutor>();

  const runNode = async (
    node: StateGraphNode,
    state: WorkflowStateType,
  ): Promise<Partial<WorkflowStateType> | Record<string, unknown>> => {
    const executor = executors.get(node.id);
    const startedAt = Date.now();
    onEvent?.({
      type: 'node_start',
      nodeId: node.id,
      nodeLabel: node.label,
      nodeType: node.type,
      ...(node.roomId ? { roomId: node.roomId } : {}),
      ts: startedAt,
    });
    if (!executor) {
      return {
        runLog: [
          {
            nodeId: node.id,
            nodeLabel: node.label,
            nodeType: node.type,
            summary: `No executor for "${node.id}"`,
            output: '',
            durationMs: 0,
          } satisfies RunLogEntry,
        ],
      };
    }
    try {
      const execution = await withSpan('workflow.node', async (span) => {
        span.setAttribute('manor.node.type', node.type);
        return executor(state);
      }, { expectedError: isGraphInterrupt });
      const durationMs = Date.now() - startedAt;
      onEvent?.({
        type: 'node_end',
        nodeId: node.id,
        nodeLabel: node.label,
        nodeType: node.type,
        ...(node.roomId ? { roomId: node.roomId } : {}),
        durationMs,
        summary: execution.summary,
        ts: Date.now(),
      });
      const room = node.roomId ? roomMap.get(node.roomId) : undefined;
      const entry: RunLogEntry = {
        nodeId: node.id,
        nodeLabel: node.label,
        nodeType: node.type,
        ...(node.roomId ? { roomId: node.roomId } : {}),
        ...(room ? { roomName: room.name } : {}),
        summary: execution.summary,
        output: clip(execution.output ?? execution.summary, 2_000),
        durationMs,
        ...(execution.toolCalls && execution.toolCalls.length > 0
          ? { toolCalls: execution.toolCalls }
          : {}),
      };
      return { ...execution.update, runLog: [entry] };
    } catch (err) {
      // HITL pauses unwind through GraphInterrupt — never treat as failure.
      if (isGraphInterrupt(err)) throw err;
      onEvent?.({
        type: 'node_end',
        nodeId: node.id,
        nodeLabel: node.label,
        nodeType: node.type,
        ...(node.roomId ? { roomId: node.roomId } : {}),
        durationMs: Date.now() - startedAt,
        summary: 'failed',
        ts: Date.now(),
      });
      throw err;
    }
  };

  // ---- start / end (noop bookends) --------------------------------------
  executors.set('start', async () => ({ update: {}, summary: 'Workflow started' }));
  for (const node of workflow.nodes) {
    if (node.type === 'end') {
      executors.set(node.id, async () => ({
        update: {},
        summary: 'Workflow completed',
      }));
    }
    if (node.type === 'start' && node.id !== 'start') {
      executors.set(node.id, async () => ({
        update: {},
        summary: 'Workflow started',
      }));
    }
  }

  // ---- router (supervisor + persisted HITL) ------------------------------
  for (const node of workflow.nodes) {
    if (node.type !== 'router') continue;
    executors.set(node.id, async (state) => {
      const allowedRoutes = routeKeysByNode.get(node.id) ?? [];
      const decide = async (
        hitlContext?: (typeof promptContext)['hitlContext'],
      ): Promise<RouterDecision> => {
        const structured = model.withStructuredOutput(routerDecisionSchema, {
          name: 'router_decision',
          method: 'functionCalling',
        });
        const raw = await structured.invoke(
          buildSupervisorMessages(state.goal, hitlContext),
          { signal: AbortSignal.timeout(SUPERVISOR_PROMPT_META.timeoutMs) },
        );
        return routerDecisionSchema.parse(raw);
      };

      let decision: RouterDecision;
      if (supervisorResumeInterrupt) {
        // A resumed node starts again from its beginning. Re-enter the same
        // interrupt BEFORE asking the model for a fresh decision; otherwise a
        // "no pause" answer would bypass interrupt() and discard the reply.
        const resume = interrupt<SupervisorInterruptValue, SupervisorResume>(
          supervisorResumeInterrupt,
        );
        decision = await decide({
          questionTitle: supervisorResumeInterrupt.hitlRequest.title,
          ...(resume?.reply ? { userReply: resume.reply } : {}),
          ...(resume?.selectedOption
            ? { selectedOption: resume.selectedOption }
            : {}),
        });
      } else {
        decision = await decide(promptContext.hitlContext);
        const hitlRequest = decision.hitlRequest;
        // Fresh supervisor HITL: interrupt() checkpoints the pause. On a later
        // resume the route supplies supervisorResumeInterrupt above.
        if (decision.needsHumanInput && hitlRequest?.title) {
          const resume = interrupt<SupervisorInterruptValue, SupervisorResume>({
            kind: 'supervisor',
            hitlRequest,
          });
          decision = await decide({
            questionTitle: hitlRequest.title,
            ...(resume?.reply ? { userReply: resume.reply } : {}),
            ...(resume?.selectedOption
              ? { selectedOption: resume.selectedOption }
              : {}),
          });
        }
      }

      const route =
        decision.route &&
        (allowedRoutes.length === 0 || allowedRoutes.includes(decision.route))
          ? decision.route
          : (allowedRoutes[0] ?? decision.route ?? '');

      return {
        update: { route },
        summary: `Routed to "${route || 'direct'}"`,
        output: `route=${route}`,
      };
    });
  }

  // ---- subagent (room-scoped, bounded tool loop) -------------------------
  for (const node of workflow.nodes) {
    if (node.type !== 'subagent') continue;
    executors.set(node.id, async (state) => {
      const room = node.roomId ? roomMap.get(node.roomId) : undefined;
      if (!room || !node.roomId) {
        return {
          update: {},
          summary: `Skipped "${node.label}" (unknown room)`,
          output: 'Skipped: unknown room',
        };
      }
      const scopedRegistry = restrictTools({
        ...toolRegistry,
        ...(roomTools?.(room.id) ?? {}),
      });
      const { selected, missing } = selectTools(scopedRegistry, node.tools);
      const selectedByName = new Map(selected.map((entry) => [entry.name, entry]));
      if (missing.length > 0) {
        logEvent('WARN', 'workflow.warning');
      }
      const promptInput = {
        roomName: room.name,
        subAgentName: room.subAgentName,
        subAgentRole: room.subAgentRole,
        nodeInstructions: node.systemPrompt,
        nodeDescription: node.description,
        goal: state.goal,
        roomContext: summarizeRoomContext(room),
        toolNames: selected.map((t) => t.name),
      };
      // DeepAgents runs its own bounded agent loop; room scoping, the node
      // tool allowlist, the audit log and the tool-call budgets are
      // re-enforced at the tool boundary below (never by model self-policing).
      const toolCalls: ToolCallRecord[] = [];
      const toolBudget = new SubagentToolBudget();
      const signal = AbortSignal.timeout(SUBAGENT_PROMPT_META.timeoutMs);
      const manorMiddleware = createManorSubagentMiddleware({
        toolBudget,
        toolCalls,
        selectedByName,
        strictToolAllowlist,
      });
      const agent = createDeepAgent({
        model,
        // AnyTool is the loose local view; runtime instances are StructuredTools.
        tools: selected as unknown as StructuredTool[],
        // Adult nodes retain their room-scoped read-only VFS. Strict child
        // nodes use only ephemeral agent state, so summarization/filesystem
        // middleware cannot query saved manor data through a side channel.
        backend: strictToolAllowlist
          ? new StateBackend()
          : new ManorReadOnlyBackend({ roomIds: [node.roomId] }),
        systemPrompt: { base: buildSubagentSystemInstruction(promptInput) },
        permissions: MANOR_FILESYSTEM_DENY_RULES,
        middleware: [manorMiddleware],
        // DeepAgents' auto-generated general-purpose subagent drops novel
        // custom middleware, so the `task` delegation target is declared
        // explicitly with the same tools, backend scope, permissions and the
        // same Manor budget/audit middleware as the parent node.
        subagents: [
          {
            ...GENERAL_PURPOSE_SUBAGENT,
            tools: selected as unknown as StructuredTool[],
            middleware: [manorMiddleware],
          },
        ],
      });
      const finalState = await agent.invoke(
        { messages: [new HumanMessage(buildSubagentUserPrompt(promptInput))] },
        { recursionLimit: SUBAGENT_DEEP_AGENT_RECURSION_LIMIT, signal },
      );
      const finalMessage = (finalState as { messages?: BaseMessage[] }).messages?.at(
        -1,
      );
      const findings = clip(
        messageText(finalMessage?.content) || '(no findings returned)',
        SUBAGENT_PROMPT_META.maxOutputChars,
      );
      return {
        update: { roomFindings: { [room.id]: findings } },
        summary: `Findings from ${room.name}`,
        output: findings,
        toolCalls,
      };
    });
  }

  // ---- tool nodes (real SQLite-backed tool execution, no LLM) ------------
  for (const node of workflow.nodes) {
    if (node.type !== 'tool') continue;
    executors.set(node.id, async () => {
      const roomId = node.roomId ?? '';
      const results: string[] = [];
      const toolCalls: ToolCallRecord[] = [];
      for (const name of node.tools) {
        const registered = Object.hasOwn(toolRegistry, name) ? toolRegistry[name] : undefined;
        if (!registered) continue;
        const args = defaultToolArgs(name, roomId);
        const result = String(await withSpan('workflow.tool', () => registered.invoke(args)));
        toolCalls.push({
          name,
          args: JSON.stringify(args),
          result: clampToolResult(result),
        });
        results.push(`## ${name}\n${clampToolResult(result, 800)}`);
      }
      const output = results.join('\n\n') || '(no tools executed)';
      const findingsTarget = node.roomId ?? node.id;
      return {
        update: { roomFindings: { [findingsTarget]: output } },
        summary: `Executed ${toolCalls.length} tool(s)`,
        output,
        toolCalls,
      };
    });
  }

  // ---- review (persisted interrupt) --------------------------------------
  for (const node of workflow.nodes) {
    if (node.type !== 'review') continue;
    executors.set(node.id, async (state) => {
      const decision = interrupt<
        {
          kind: 'review';
          type: 'review';
          title: string;
          plan: string;
          systemPrompt: string;
        },
        SupervisorResume
      >({
        kind: 'review',
        type: 'review',
        title: node.label,
        plan: state.finalPlan,
        systemPrompt: node.systemPrompt,
      });
      if (decision?.action === 'reject') {
        return {
          update: { finalPlan: '' },
          summary: 'Plan rejected at review gate',
          output: 'rejected',
        };
      }
      if (decision?.note) {
        const note = clip(decision.note, 500);
        return {
          update: {
            finalPlan: `${state.finalPlan}\n\nReviewer note: ${note}`,
          },
          summary: 'Plan approved with reviewer note',
          output: `note=${note}`,
        };
      }
      return {
        update: {},
        summary: 'Plan approved at review gate',
        output: 'approved',
      };
    });
  }

  // ---- synthesizer (streamed answer + structured suggestions) ------------
  for (const node of workflow.nodes) {
    if (node.type !== 'synthesizer') continue;
    executors.set(node.id, async (state) => {
      const findingsBlock = Object.entries(state.roomFindings)
        .map(([roomId, finding]) => {
          const room = roomMap.get(roomId);
          const label = room ? `${room.name} (${roomId})` : roomId;
          return wrapUntrustedRoomData(roomId, `ROOM: ${label}\nFINDINGS:\n${finding}`);
        })
        .join('\n\n');

      const userPrompt = buildSynthesizerUserPrompt({
        goal: state.goal,
        route: state.route,
        findingsBlock,
        roomNames: rooms.map((r) => r.name),
      });
      // P9 — when a child drawing/photo was shared and a vision model is
      // enabled, attach the image as a content part so the model can see it.
      // Text-only runs (the default) keep a plain string prompt.
      const userContent = promptContext.image
        ? [
            { type: 'text', text: userPrompt },
            {
              type: 'image_url',
              image_url: { url: promptContext.image.dataUrl },
            },
          ]
        : userPrompt;
      const messages: BaseMessage[] = [
        new SystemMessage(buildSynthesizerSystemInstruction(promptContext.kidMode)),
        new HumanMessage(userContent),
      ];

      // Phase 1: stream the markdown answer — real `token` events (F-01).
      // P9 — use the vision model override when one is configured for images.
      const synthModel =
        promptContext.multimodalModel && promptContext.image
          ? createChatModel({ model: promptContext.multimodalModel })
          : model;
      const signal = AbortSignal.timeout(SYNTHESIZER_PROMPT_META.timeoutMs);
      const stream = await synthModel.stream(messages, { signal });
      let answer = '';
      for await (const chunk of stream) {
        const text = messageText((chunk as { content?: unknown }).content);
        if (text) {
          answer += text;
          onEvent?.({ type: 'token', text, ts: Date.now() });
        }
      }
      answer = clip(
        answer.trim() || 'I assembled the plan from the room findings.',
        SYNTHESIZER_PROMPT_META.maxAnswerChars,
      );

      // Phase 2: structured suggestion extraction (separate pass so phase 1
      // can stream without wrapping tokens in JSON).
      const roomIds = new Set(roomMap.keys());
      let suggestedTasks: TaskDraft[] = [];
      let suggestedNote: NoteDraft | undefined;
      let taskUpdates: TaskUpdateDraft[] = [];
      let noteUpdates: NoteUpdateDraft[] = [];
      if (suggestionsEnabled) {
      try {
        const structured = model.withStructuredOutput(suggestionSchema, {
          name: 'suggestion_extract',
          method: 'functionCalling',
        });
        const extracted = suggestionSchema.parse(
          await structured.invoke(
            buildSuggestionExtractPrompt(
              answer,
              [...roomMap.values()].map((room) => ({
                id: room.id,
                name: room.name,
                tasks: room.tasks,
                notes: room.notes,
              })),
            ),
            {
              signal,
            },
          ),
        );
        suggestedTasks = extracted.suggestedTasks
          .filter((t) => t.title && roomIds.has(t.roomId))
          .slice(0, 8)
          .map((t) => ({
            title: t.title.slice(0, 120),
            priority: t.priority,
            roomId: t.roomId,
          }));
        if (
          extracted.suggestedNote &&
          extracted.suggestedNote.title &&
          roomIds.has(extracted.suggestedNote.roomId)
        ) {
          suggestedNote = {
            title: extracted.suggestedNote.title.slice(0, 120),
            content: clip(extracted.suggestedNote.content, 4_000),
            roomId: extracted.suggestedNote.roomId,
          };
        }
        // Edits to existing items: keep only edits the answer supports, only
        // for targets that exist in the room right now, and only when at
        // least one field actually changes (empty updates are dropped).
        taskUpdates = (extracted.suggestedTaskUpdates ?? [])
          .slice(0, 6)
          .filter((entry) => {
            const room = roomMap.get(entry.roomId);
            if (!room || !entry.title.trim()) return false;
            if (!entry.newTitle?.trim() && !entry.priority) return false;
            return room.tasks.some((task) => task.title === entry.title);
          })
          .map((entry) => ({
            roomId: entry.roomId,
            title: entry.title.slice(0, 200),
            ...(entry.newTitle?.trim() ? { newTitle: entry.newTitle.trim().slice(0, 200) } : {}),
            ...(entry.priority ? { priority: entry.priority } : {}),
          }));
        noteUpdates = (extracted.suggestedNoteUpdates ?? [])
          .slice(0, 4)
          .filter((entry) => {
            const room = roomMap.get(entry.roomId);
            if (!room || !entry.title.trim()) return false;
            if (!entry.newTitle?.trim() && entry.content === undefined) return false;
            return room.notes.some((note) => note.title === entry.title);
          })
          .map((entry) => ({
            roomId: entry.roomId,
            title: entry.title.slice(0, 200),
            ...(entry.newTitle?.trim() ? { newTitle: entry.newTitle.trim().slice(0, 200) } : {}),
            ...(entry.content !== undefined ? { content: clip(entry.content, 4_000) } : {}),
          }));
      } catch {
        // Suggestions are best-effort; do not log provider errors or content.
        logEvent('WARN', 'workflow.warning');
      }
      }

      return {
        update: {
          finalPlan: answer,
          ...(suggestedTasks.length > 0 ? { suggestedTasks } : {}),
          ...(suggestedNote ? { suggestedNote } : {}),
          ...(taskUpdates.length > 0 ? { suggestedTaskUpdates: taskUpdates } : {}),
          ...(noteUpdates.length > 0 ? { suggestedNoteUpdates: noteUpdates } : {}),
        },
        summary: 'Synthesized final answer',
        output: answer,
      };
    });
  }

  // ---- graph assembly ----------------------------------------------------
  // Node ids come from user data (string), so pin N=string explicitly —
  // addNode's incremental literal typing can't represent a runtime loop.
  type Builder = StateGraph<
    typeof WorkflowState,
    (typeof WorkflowState)['State'],
    (typeof WorkflowState)['Update'],
    string
  >;
  let builder = new StateGraph(WorkflowState) as unknown as Builder;

  const startNode = workflow.nodes.find((n) => n.type === 'start');
  const endNode = workflow.nodes.find((n) => n.type === 'end');
  const registered = new Set(
    workflow.nodes.filter((n) => n.type !== 'end').map((n) => n.id),
  );

  for (const node of workflow.nodes) {
    if (node.type === 'end') continue;
    builder = builder.addNode(
      node.id,
      (state: WorkflowStateType) => runNode(node, state),
    ) as Builder;
  }

  // Entry: START → start node (or the first executable node when the graph
  // omits an explicit start-type node).
  const entrypoint =
    startNode?.id ??
    workflow.nodes.find((n) => n.type !== 'end')?.id ??
    null;
  if (entrypoint === null) {
    throw new Error('Workflow has no executable nodes.');
  }
  builder.addEdge(START, entrypoint);

  const resolveSource = (id: string): string | null => {
    if (endNode && id === endNode.id) return null; // END has no outgoing edges
    return registered.has(id) ? id : null;
  };
  const resolveTarget = (id: string): string | null => {
    if (endNode && id === endNode.id) return END;
    if (startNode && id === startNode.id) return startNode.id;
    return registered.has(id) ? id : null;
  };

  // Plain + conditional edges (dangling/self edges dropped — F-05 parity).
  const groups = new Map<string, typeof workflow.edges>();
  let dropped = 0;
  for (const edge of workflow.edges) {
    const src = resolveSource(edge.source);
    const tgt = resolveTarget(edge.target);
    if (src === null || tgt === null || edge.source === edge.target) {
      dropped += 1;
      continue;
    }
    const list = groups.get(edge.source) ?? [];
    list.push(edge);
    groups.set(edge.source, list);
  }
  if (dropped > 0) {
    logEvent('WARN', 'workflow.warning');
  }

  for (const [source, edges] of groups) {
    const src = resolveSource(source);
    if (src === null) continue;
    const conditional = edges.filter((e) => e.isConditional);
    const plain = edges.filter((e) => !e.isConditional);

    if (conditional.length > 0) {
      const pathMap: Record<string, string> = {};
      const allTargets: string[] = [];
      for (const edge of conditional) {
        const tgt = resolveTarget(edge.target);
        if (tgt === null) continue;
        const key = edge.label?.trim() || 'default';
        if (key === 'all') {
          if (!allTargets.includes(tgt)) allTargets.push(tgt);
          continue;
        }
        if (!(key in pathMap)) pathMap[key] = tgt;
      }
      const keys = Object.keys(pathMap);
      if (keys.length === 0 && allTargets.length > 0) {
        builder.addConditionalEdges(
          src,
          (state: WorkflowStateType) =>
            state.route === 'all'
              ? allTargets.map((t) => new Send(t, state))
              : (allTargets[0] ?? END),
        );
      } else if (keys.length > 0 && allTargets.length > 0) {
        builder.addConditionalEdges(
          src,
          (state: WorkflowStateType): string | string[] | Send[] => {
            if (state.route === 'all') {
              return allTargets.map((t) => new Send(t, state));
            }
            const key =
              state.route && pathMap[state.route] ? state.route : keys[0];
            return pathMap[key];
          },
          pathMap,
        );
      } else if (keys.length > 0) {
        builder.addConditionalEdges(
          src,
          (state: WorkflowStateType) =>
            state.route && pathMap[state.route] ? state.route : keys[0],
          pathMap,
        );
      }
    }

    for (const edge of plain) {
      const tgt = resolveTarget(edge.target);
      if (tgt === null) continue;
      builder.addEdge(src, tgt);
    }
  }

  return builder.compile(checkpointer ? { checkpointer } : undefined);
}

/** Per-tool default arguments for `tool`-type nodes (args are recorded). */
function defaultToolArgs(
  name: string,
  roomId: string,
): Record<string, unknown> {
  switch (name) {
    case 'search_room_notes':
      return { roomId, query: '' };
    case 'list_tasks':
      return { roomId, openOnly: false };
    case 'tag_resources':
      return { roomId, tag: 'inbox' };
    case 'manor_index':
      return { query: '' };
    case 'route_classifier':
      return {};
    default:
      return roomId ? { roomId } : {};
  }
}

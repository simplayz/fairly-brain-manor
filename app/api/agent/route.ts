import { NextRequest, NextResponse } from 'next/server';
import { readBoundedJson, RequestBodyTooLargeError } from '@/lib/adapters/bounded-json';
import { Command } from '@langchain/langgraph';
import { SpanStatusCode } from '@opentelemetry/api';
import type {
  AgentRunStep,
  GraphNodeType,
  ManorRoom,
  StateGraphWorkflow,
} from '@/lib/types';
import {
  agentRequestPayloadSchema,
  MAX_AGENT_POST_BYTES,
} from '@/lib/application/dto/schemas';
import { agentOutputSchema } from '@/lib/application/dto/agent-output';
import { createChatModel } from '@/lib/ai/model';
import { CHILD_MODE_SAFE_REPLY } from '@/lib/prompts/child-mode.v2';
import { containsUnsafeChildContent } from '@/lib/application/child-safety';
import {
  CHILD_VISION_FALLBACK,
  buildChildVisionInstruction,
} from '@/lib/prompts/child-vision.v1';
import { withHttpTrace, withSpan, logEvent } from '@/lib/observability/tracing';
import { getManorCheckpointer } from '@/lib/ai/checkpointer';
import {
  compileManorWorkflow,
  type SupervisorResume,
} from '@/lib/application/workflow/compile';
import { MAX_WORKFLOW_GRAPH_STEPS, WorkflowExecutionBudget } from '@/lib/application/workflow/execution-budget';
import { createKnowledgeReader } from '@/lib/adapters/knowledge-reader';
import { createRoomVfsTools } from '@/lib/adapters/vfs/workflow-tools';
import { createConfirmedProfileTool } from '@/lib/adapters/vfs/profile-tool';
import { createProfileProposalTool } from '@/lib/adapters/vfs/profile-proposal-tool';
import type {
  RunLogEntry,
  WorkflowEvent,
} from '@/lib/application/workflow/state';
import {
  checkAuth,
  checkOrigin,
  checkPayloadSize,
  clientKey,
  rateLimit,
  serverError,
  tooManyRequests,
} from '@/lib/adapters/http-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Per-IP budget for LLM-backed calls (F-04). */
const AGENT_RATE_LIMIT = 20;
const AGENT_RATE_WINDOW_MS = 60_000;

const NODE_TYPES: GraphNodeType[] = [
  'start',
  'router',
  'subagent',
  'tool',
  'review',
  'synthesizer',
  'end',
];

interface AgentRequestPayload {
  goal: string;
  activeRoomId?: string;
  allowConfirmedProfile?: boolean;
  allowProfileProposals?: boolean;
  /** When true, apply the child-friendly instruction layer + output guard. */
  kidMode?: boolean;
  fairy: { name: string; persona: string };
  rooms: ManorRoom[];
  workflow: StateGraphWorkflow;
  mode?: 'chat' | 'workflow' | 'intake' | 'hitl_reply';
  threadId?: string;
  resume?: SupervisorResume;
  hitlContext?: {
    questionTitle: string;
    userReply?: string;
    selectedOption?: string;
  };
  /**
   * P9 — a drawing/photo the child shared (data-URL snapshot). Forwarded to a
   * vision-capable model only when MULTIMODAL_MODEL is configured; otherwise a
   * graceful, never-crash text fallback is used (the fairy asks the child to
   * describe the picture in words).
   */
  image?: { dataUrl: string; name: string } | null;
}

function toAgentRunStep(entry: RunLogEntry): AgentRunStep {
  const nodeType: GraphNodeType = NODE_TYPES.includes(
    entry.nodeType as GraphNodeType,
  )
    ? (entry.nodeType as GraphNodeType)
    : 'subagent';
  return {
    nodeId: entry.nodeId,
    nodeLabel: entry.nodeLabel,
    nodeType,
    ...(entry.roomId ? { roomId: entry.roomId } : {}),
    ...(entry.roomName ? { roomName: entry.roomName } : {}),
    summary: entry.summary.slice(0, 1_000),
    output: entry.output.slice(0, 4_000),
    durationMs: entry.durationMs,
    ...(entry.toolCalls && entry.toolCalls.length > 0
      ? { toolCalls: entry.toolCalls }
      : {}),
  };
}

function childSafeFallback(threadId: string) {
  return {
    needsHumanInput: false,
    finalResponse: CHILD_MODE_SAFE_REPLY,
    steps: [] as AgentRunStep[],
    visitedRooms: [] as string[],
    suggestedTasks: [],
    threadId,
  };
}

/**
 * POST /api/agent — executes the workflow as a real LangGraph StateGraph and
 * streams Server-Sent Events (F-01):
 *
 *   event: node_start  — {nodeId, nodeLabel, roomId?, ts}
 *   event: node_end    — {nodeId, durationMs, summary, ts}   (real timing)
 *   event: token       — {text}                              (synthesizer)
 *   event: interrupt   — {threadId, interruptId, payload}    (persisted HITL)
 *   event: done        — AgentResponse + threadId            (completed run)
 *   event: error       — {error}                             (sanitized)
 *
 * A run that pauses emits `interrupt` and closes; the client resumes with
 * `{mode:'hitl_reply', threadId, resume}` and receives a fresh stream that
 * continues from the persisted checkpoint (survives server restart — F-01).
 */
async function handlePost(req: NextRequest) {
  // ---- guards (unchanged F-04 order: origin → auth → size → parse) ------
  const origin = checkOrigin(req);
  if (!origin.ok) return origin.response;
  const auth = checkAuth(req);
  if (!auth.ok) return auth.response;
  const size = checkPayloadSize(req, MAX_AGENT_POST_BYTES);
  if (!size.ok) return size.response;
  if (
    !rateLimit(`agent:${clientKey(req)}`, AGENT_RATE_LIMIT, AGENT_RATE_WINDOW_MS)
  ) {
    return tooManyRequests();
  }

  // Validate BEFORE touching configuration: malformed/invalid payloads are
  // a client error (400) regardless of server key state (F-04 / D-007).
  let raw: unknown;
  try {
    raw = await readBoundedJson(req, MAX_AGENT_POST_BYTES);
  } catch (err) {
    if (err instanceof RequestBodyTooLargeError) return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
    return NextResponse.json({ error: 'Malformed JSON body.' }, { status: 400 });
  }

  const parsedPayload = agentRequestPayloadSchema.safeParse(raw);
  if (!parsedPayload.success) {
    return NextResponse.json(
      {
        error: 'Invalid agent request payload.',
        issues: parsedPayload.error.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      },
      { status: 400 },
    );
  }
  // zod owns structural validation; the interface below is the handler's
  // internal contract for the (already validated) payload.
  const body = parsedPayload.data as unknown as AgentRequestPayload;
  let goal = body.goal.trim();

  // ---- P9: child drawing / photo input (multimodal) -----------------------
  // A vision-capable model is opt-in via MULTIMODAL_MODEL. When it is unset we
  // NEVER try to "see" the picture and NEVER crash — we attach a gentle text
  // fallback and ask the child to describe it in words. When it is set, the
  // image is forwarded to the workflow so the synthesizer can include it.
  const multimodalEnabled = Boolean(process.env.MULTIMODAL_MODEL);
  let imageForModel: { dataUrl: string; name: string } | null = null;
  if (body.image && body.kidMode) {
    if (multimodalEnabled) {
      imageForModel = body.image;
      goal = buildChildVisionInstruction(goal, body.image.name);
    } else {
      goal = `${CHILD_VISION_FALLBACK}\n\n${buildChildVisionInstruction(goal, body.image.name)}`;
    }
  }

  const apiKey = process.env.OPENCODE_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          'OPENCODE_API_KEY is not configured. Please check your API key in Settings > Secrets.',
      },
      { status: 500 },
    );
  }

  const mode = body.mode ?? 'workflow';
  const isResume = Boolean(body.threadId && body.resume);
  const threadId = body.threadId ?? crypto.randomUUID();
  const roomMap = new Map(body.rooms.map((r) => [r.id, r]));
  const activeRoom = body.activeRoomId
    ? roomMap.get(body.activeRoomId)
    : undefined;

  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      return withSpan('agent.workflow', async (span) => {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        );
      };
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      try {
        const executionBudget = new WorkflowExecutionBudget();
        let childOutputBlocked = false;
        const graph = compileManorWorkflow({
          workflow: body.workflow,
          rooms: body.rooms,
          model: createChatModel(),
          reader: createKnowledgeReader(),
          roomTools: (roomId) => ({
            ...createRoomVfsTools(roomId),
            ...(body.allowConfirmedProfile === true ? { profile_read: createConfirmedProfileTool() } : {}),
            ...(body.allowProfileProposals === true ? { profile_propose: createProfileProposalTool(threadId) } : {}),
          }),
          // Persisted checkpointer — thread_id survives restarts (F-01).
          checkpointer: getManorCheckpointer(),
          promptContext: {
            fairyName: body.fairy.name.slice(0, 80),
            fairyPersona: body.fairy.persona.slice(0, 600),
            mode,
            activeRoomLabel: activeRoom
              ? `${activeRoom.name} (${activeRoom.id})`
              : 'Manor overview',
            ...(body.kidMode ? { kidMode: true } : {}),
            ...(imageForModel && multimodalEnabled
              ? {
                  image: imageForModel,
                  multimodalModel: process.env.MULTIMODAL_MODEL,
                }
              : {}),
            ...(body.hitlContext ? { hitlContext: body.hitlContext } : {}),
          },
          onEvent: (event: WorkflowEvent) => {
            if (event.type === 'node_start') executionBudget.claimNode();
            // Tokens are unvalidated partial model text. Never stream them to
            // child mode; validate complete summaries before forwarding too.
            if (body.kidMode && event.type === 'token') return;
            if (body.kidMode && containsUnsafeChildContent(event)) {
              childOutputBlocked = true;
              return;
            }
            send(event.type, event);
          },
        });

        const config = { configurable: { thread_id: threadId } };
        const input = (
          isResume
            ? new Command({ resume: body.resume as SupervisorResume })
            : { goal }
        ) as Parameters<typeof graph.stream>[0];

        // v1 stream API: options carry config + streamMode in one argument.
        const iterator = await graph.stream(input, {
          ...config,
          streamMode: 'updates',
          recursionLimit: MAX_WORKFLOW_GRAPH_STEPS,
        });

        let interrupted = false;
        const pendingInterrupts: { id: string; value: unknown }[] = [];
        for await (const chunk of iterator) {
          const interruptItems = (
            chunk as {
              __interrupt__?: { id: string; value: unknown }[];
            }
          ).__interrupt__;
          if (interruptItems && interruptItems.length > 0) {
            interrupted = true;
            pendingInterrupts.push(...interruptItems);
          }
        }

        // Inspect the complete HITL payload before exposing any of its fields.
        if (interrupted) {
          const unsafeInterrupt = pendingInterrupts.some((item) =>
            containsUnsafeChildContent(item.value),
          );
          if (body.kidMode && (childOutputBlocked || unsafeInterrupt)) {
            send('done', childSafeFallback(threadId));
          } else {
            for (const item of pendingInterrupts) {
              send('interrupt', {
                threadId,
                interruptId: item.id,
                payload: item.value,
              });
            }
          }
          close();
          return;
        }

        const snapshot = await graph.getState(config);
        const values = snapshot.values as {
          runLog?: RunLogEntry[];
          finalPlan?: string;
          suggestedTasks?: { title: string; priority: 'low' | 'medium' | 'high'; roomId: string }[];
          suggestedNote?: { title: string; content: string; roomId: string };
          suggestedTaskUpdates?: { roomId: string; title: string; newTitle?: string; priority?: 'low' | 'medium' | 'high' }[];
          suggestedNoteUpdates?: { roomId: string; title: string; newTitle?: string; content?: string }[];
        };

        const knownNodeIds = new Set(body.workflow.nodes.map((n) => n.id));
        const steps = (values.runLog ?? [])
          .filter((entry) => knownNodeIds.has(entry.nodeId))
          .slice(0, 20)
          .map(toAgentRunStep);
        const visitedRooms = Array.from(
          new Set(
            steps
              .map((s) => s.roomId)
              .filter((id): id is string => Boolean(id)),
          ),
        );

        const donePayload = {
          needsHumanInput: false,
          finalResponse:
            values.finalPlan?.trim() ||
            'I reviewed your manor rooms and assembled an action plan.',
          steps,
          visitedRooms,
          suggestedTasks: values.suggestedTasks ?? [],
          ...(values.suggestedNote
            ? { suggestedNote: values.suggestedNote }
            : {}),
          ...(values.suggestedTaskUpdates?.length
            ? { suggestedTaskUpdates: values.suggestedTaskUpdates }
            : {}),
          ...(values.suggestedNoteUpdates?.length
            ? { suggestedNoteUpdates: values.suggestedNoteUpdates }
            : {}),
          threadId,
        };

        // Defense-in-depth child screening covers every returned text field,
        // not only the final answer. If any step or suggestion is unsafe,
        // replace the entire child-visible result and discard related data.
        const outputPayload =
          body.kidMode &&
          (childOutputBlocked || containsUnsafeChildContent(donePayload))
            ? childSafeFallback(threadId)
            : donePayload;

        // Final contract validation (F-06 DTO) before anything reaches the
        // client — graph state is already clamped, so this must hold.
        const validated = agentOutputSchema.safeParse(outputPayload);
        if (!validated.success) {
          span.setStatus({ code: SpanStatusCode.ERROR });
          logEvent('ERROR', 'agent.output.invalid');
          send('error', { error: 'Agent workflow execution failed.' });
          close();
          return;
        }

        send('done', outputPayload);
        close();
      } catch (err) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        // Sanitized 500-equivalent over SSE (F-04: no raw err.message).
        serverError(
          'api/agent POST stream',
          err,
          'Agent workflow execution failed.',
        );
        send('error', { error: 'Agent workflow execution failed.' });
        close();
      }
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}

export async function POST(req: NextRequest) {
  return withHttpTrace(req, 'POST', '/api/agent', () => handlePost(req));
}

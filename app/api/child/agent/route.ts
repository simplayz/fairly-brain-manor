import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { Command } from '@langchain/langgraph';
import { SpanStatusCode } from '@opentelemetry/api';
import { z } from 'zod';
import {
  readBoundedJson,
  RequestBodyTooLargeError,
} from '@/lib/adapters/bounded-json';
import { createAgentEventStream } from '@/lib/adapters/agent-event-stream';
import {
  checkOrigin,
  checkPayloadSize,
  clientKey,
  rateLimit,
  serverError,
  tooManyRequests,
} from '@/lib/adapters/http-guard';
import {
  adultIdentity,
  authenticationRequired,
  clearSessionCookie,
  childIdentity,
  inspectRequestSession,
} from '@/lib/adapters/session-auth';
import {
  childAgentRequestPayloadSchema,
  MAX_AGENT_POST_BYTES,
} from '@/lib/application/dto/schemas';
import { boundedValidationIssues } from '@/lib/application/dto/validation-issues';
import { agentOutputSchema } from '@/lib/application/dto/agent-output';
import {
  CHILD_DELETION_CAVEAT,
  cleanupChildSessionsBestEffort,
} from '@/lib/application/child-request';
import {
  lookupChildThreadForSession,
  registerChildThread,
} from '@/lib/application/child-session-store';
import {
  createChildScope,
  ChildScopeError,
  type ChildScope,
} from '@/lib/application/workflow/child-scope';
import { CHILD_DEFAULT_ROOM_ID } from '@/lib/application/child-scope-contract';
import { createChatModel } from '@/lib/ai/model';
import { getManorCheckpointer } from '@/lib/ai/checkpointer';
import {
  compileManorWorkflow,
  type CompileManorWorkflowOptions,
  type SupervisorResume,
} from '@/lib/application/workflow/compile';
import { findPendingSupervisorInterrupt } from '@/lib/application/workflow/supervisor-hitl';
import {
  MAX_WORKFLOW_GRAPH_STEPS,
  WorkflowExecutionBudget,
} from '@/lib/application/workflow/execution-budget';
import type { WorkflowEvent } from '@/lib/application/workflow/state';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import { CHILD_MODE_SAFE_REPLY } from '@/lib/prompts/child-mode.v2';
import {
  CHILD_VISION_FALLBACK,
  buildChildVisionInstruction,
} from '@/lib/prompts/child-vision.v1';
import { containsUnsafeChildContent } from '@/lib/application/child-safety';
import { projectChildNodeStart } from '@/lib/application/child-event-projection';
import { withHttpTrace, withSpan, logEvent } from '@/lib/observability/tracing';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CHILD_AGENT_RATE_LIMIT = 20;
const CHILD_AGENT_RATE_WINDOW_MS = 60_000;

const childInterruptSchema = z.strictObject({
  kind: z.literal('supervisor'),
  hitlRequest: z.strictObject({
    title: z.string().min(1).max(120),
    reason: z.string().min(1).max(400),
    requiredInputs: z.array(z.string().min(1).max(200)).min(1).max(5),
    options: z.array(z.strictObject({
      label: z.string().min(1).max(80),
      value: z.string().min(1).max(80),
      description: z.string().max(300).optional(),
    })).min(2).max(6),
    approvalLabel: z.string().max(60).optional(),
  }),
});

/** Whitelist model-produced interrupt fields; never expose review/profile data. */
function sanitizeChildInterrupt(value: unknown): z.infer<typeof childInterruptSchema> | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as {
    kind?: unknown;
    hitlRequest?: {
      title?: unknown;
      reason?: unknown;
      requiredInputs?: unknown;
      options?: unknown;
      approvalLabel?: unknown;
    };
  };
  if (candidate.kind !== 'supervisor' || !candidate.hitlRequest) return null;
  const request = candidate.hitlRequest;
  const options = Array.isArray(request.options)
    ? request.options.map((option) => {
        if (!option || typeof option !== 'object') return option;
        const item = option as Record<string, unknown>;
        return {
          label: item.label,
          value: item.value,
          ...(item.description !== undefined ? { description: item.description } : {}),
        };
      })
    : request.options;
  const parsed = childInterruptSchema.safeParse({
    kind: 'supervisor',
    hitlRequest: {
      title: request.title,
      reason: request.reason,
      requiredInputs: request.requiredInputs,
      options,
      ...(request.approvalLabel !== undefined
        ? { approvalLabel: request.approvalLabel }
        : {}),
    },
  });
  return parsed.success ? parsed.data : null;
}

function childSafeFallback(threadId: string) {
  return {
    needsHumanInput: false,
    finalResponse: CHILD_MODE_SAFE_REPLY,
    steps: [],
    visitedRooms: [],
    suggestedTasks: [],
    threadId,
  };
}

function unavailableThread(status: string): NextResponse {
  return NextResponse.json(
    { error: 'This child chat thread is not available.' },
    { status: status === 'expired' ? 410 : 404, headers: { 'Cache-Control': 'no-store' } },
  );
}

async function handlePost(req: NextRequest) {
  const origin = checkOrigin(req);
  if (!origin.ok) return origin.response;
  const size = checkPayloadSize(req, MAX_AGENT_POST_BYTES);
  if (!size.ok) return size.response;
  if (!rateLimit(
    `child-agent:${clientKey(req)}`,
    CHILD_AGENT_RATE_LIMIT,
    CHILD_AGENT_RATE_WINDOW_MS,
  )) {
    return tooManyRequests();
  }

  const inspected = inspectRequestSession(req, 'child');
  if (!inspected.claims || inspected.expired) {
    if (inspected.expired) await cleanupChildSessionsBestEffort();
    const response = authenticationRequired(
      inspected.expired ? 'Child session expired.' : 'A valid child session is required.',
    );
    clearSessionCookie(response, 'child');
    return response;
  }
  const claims = inspected.claims;

  // Parse the minimal child contract before any model, graph, reader, or
  // checkpoint construction. Unknown adult/consent fields are rejected.
  let raw: unknown;
  try {
    raw = await readBoundedJson(req, MAX_AGENT_POST_BYTES);
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
    }
    return NextResponse.json({ error: 'Malformed JSON body.' }, { status: 400 });
  }
  const parsed = childAgentRequestPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Invalid child agent request payload.',
        issues: boundedValidationIssues(parsed.error.issues),
      },
      { status: 400 },
    );
  }
  const body = parsed.data;
  if ('image' in body && body.image && !adultIdentity(req)) {
    return NextResponse.json(
      { error: 'Parent approval is required before sharing a picture.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // This is the request-driven retention pass. It does not renew the fixed
  // session expiry and is not a background deletion guarantee.
  await cleanupChildSessionsBestEffort();
  if (!childIdentity(req)) {
    const response = authenticationRequired('Child session expired.');
    clearSessionCookie(response, 'child');
    return response;
  }

  if (!process.env.OPENCODE_API_KEY) {
    return NextResponse.json(
      { error: 'OPENCODE_API_KEY is not configured. Please check your API key in Settings > Secrets.' },
      { status: 500 },
    );
  }

  let scope: ChildScope;
  let threadId: string;
  let goal = '';
  let resume: SupervisorResume | undefined;
  let mode: 'chat' | 'hitl_reply' = 'chat';
  let image: { dataUrl: string; name: string } | null = null;
  const isResume = 'threadId' in body;

  if (isResume) {
    const lookup = await lookupChildThreadForSession(
      body.threadId,
      claims.sessionId,
    );
    if (lookup.status !== 'ok' || !lookup.record) {
      return unavailableThread(lookup.status);
    }
    const record = lookup.record;
    try {
      scope = createChildScope(record.roomId);
    } catch (error) {
      if (error instanceof ChildScopeError) return unavailableThread('expired');
      throw error;
    }
    if (
      record.expiresAt !== claims.expiresAt ||
      record.scopeVersion !== scope.scopeVersion ||
      record.scopeFingerprint !== scope.fingerprint
    ) {
      return NextResponse.json(
        { error: 'This child chat scope is no longer available.' },
        { status: 409, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    threadId = record.threadId;
    resume = body.resume;
    mode = 'hitl_reply';
  } else {
    scope = createChildScope(body.roomId ?? CHILD_DEFAULT_ROOM_ID);
    threadId = randomUUID();
    goal = body.goal.trim();
    image = body.image ?? null;
    const now = Date.now();
    if (claims.expiresAt <= now) {
      const response = authenticationRequired('Child session expired.');
      clearSessionCookie(response, 'child');
      return response;
    }
    await registerChildThread({
      threadId,
      sessionId: claims.sessionId,
      roomId: scope.roomId,
      scopeVersion: scope.scopeVersion,
      scopeFingerprint: scope.fingerprint,
      createdAt: now,
      expiresAt: claims.expiresAt,
    });
  }

  const multimodalEnabled = Boolean(process.env.MULTIMODAL_MODEL);
  let imageForModel: { dataUrl: string; name: string } | null = null;
  if (image && !isResume) {
    if (multimodalEnabled) {
      imageForModel = image;
      goal = buildChildVisionInstruction(goal, image.name);
    } else {
      goal = `${CHILD_VISION_FALLBACK}\n\n${buildChildVisionInstruction(goal, image.name)}`;
    }
  }

  const encoder = new TextEncoder();
  let closed = false;
  const stream = createAgentEventStream({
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
            // Already closed.
          }
        };
        try {
          const executionBudget = new WorkflowExecutionBudget();
          let childOutputBlocked = false;
          const graphOptions: CompileManorWorkflowOptions = {
            workflow: scope.workflow,
            rooms: scope.rooms,
            model: createChatModel(),
            reader: scope.reader,
            checkpointer: getManorCheckpointer(),
            toolAllowlist: scope.toolAllowlist,
            suggestionsEnabled: false,
            strictToolAllowlist: true,
            promptContext: {
              fairyName: DEFAULT_MANOR_STATE.fairy.name.slice(0, 80),
              fairyPersona: DEFAULT_MANOR_STATE.fairy.persona.slice(0, 600),
              mode,
              activeRoomLabel: `${scope.room.name} (${scope.room.id})`,
              kidMode: true,
              ...(imageForModel && multimodalEnabled
                ? {
                    image: imageForModel,
                    multimodalModel: process.env.MULTIMODAL_MODEL,
                  }
                : {}),
            },
            onEvent: (event: WorkflowEvent) => {
              if (event.type === 'node_start') executionBudget.claimNode();
              if (containsUnsafeChildContent(event)) {
                childOutputBlocked = true;
                return;
              }
              // Only fixed-scope progress is observable. In particular, never
              // forward node_end summaries, partial tokens, tool diagnostics,
              // or arbitrary event fields from the compiler/model boundary.
              if (event.type !== 'node_start') return;
              const projected = projectChildNodeStart(event, scope);
              if (!projected) {
                childOutputBlocked = true;
                return;
              }
              send('node_start', projected);
            },
          };
          let graph = compileManorWorkflow(graphOptions);
          const config = { configurable: { thread_id: threadId } };
          if (isResume) {
            const pendingSupervisor = findPendingSupervisorInterrupt(
              await graph.getState(config),
            );
            if (!pendingSupervisor) throw new Error('Supervisor resume point is unavailable.');
            graph = compileManorWorkflow({
              ...graphOptions,
              supervisorResumeInterrupt: pendingSupervisor,
            });
          }
          const input = (
            isResume
              ? new Command({ resume: resume as SupervisorResume })
              : { goal }
          ) as Parameters<typeof graph.stream>[0];
          const iterator = await graph.stream(input, {
            ...config,
            streamMode: 'updates',
            recursionLimit: MAX_WORKFLOW_GRAPH_STEPS,
          });
          let interrupted = false;
          const pendingInterrupts: { id: string; value: unknown }[] = [];
          for await (const chunk of iterator) {
            const items = (chunk as {
              __interrupt__?: { id: string; value: unknown }[];
            }).__interrupt__;
            if (items && items.length > 0) {
              interrupted = true;
              pendingInterrupts.push(...items);
            }
          }
          if (interrupted) {
            const sanitized = pendingInterrupts.map((item) => ({
              id: item.id,
              value: sanitizeChildInterrupt(item.value),
            }));
            const unsafe = sanitized.some((item) =>
              !item.value || containsUnsafeChildContent(item.value),
            );
            if (childOutputBlocked || unsafe) {
              send('done', childSafeFallback(threadId));
            } else {
              for (const item of sanitized) {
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
          const values = snapshot.values as { finalPlan?: string };
          const donePayload = {
            needsHumanInput: false,
            finalResponse:
              values.finalPlan?.trim() ||
              'I could not make an answer this time. Please try again.',
            // Child clients receive no mutation suggestions or internal trace.
            steps: [],
            visitedRooms: [scope.roomId],
            suggestedTasks: [],
            threadId,
          };
          const outputPayload =
            childOutputBlocked || containsUnsafeChildContent(donePayload)
              ? childSafeFallback(threadId)
              : donePayload;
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
        } catch (error) {
          span.setStatus({ code: SpanStatusCode.ERROR });
          serverError(
            'api/child/agent POST stream',
            error,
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
      'Cache-Control': 'no-store, no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      // This is a capability response, not an erasure receipt. Keep the
      // retention caveat available to direct API clients as well as the UI.
      'X-Manor-Child-Data-Caveat': CHILD_DELETION_CAVEAT,
    },
  });
}

export async function POST(req: NextRequest) {
  return withHttpTrace(req, 'POST', '/api/child/agent', () => handlePost(req));
}

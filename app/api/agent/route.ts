import { GoogleGenAI, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import {
  AgentRunStep,
  FairyCustomization,
  ManorRoom,
  StateGraphWorkflow,
} from '@/lib/types';
import {
  agentRequestPayloadSchema,
  MAX_AGENT_POST_BYTES,
} from '@/lib/application/dto/schemas';
import { agentOutputSchema } from '@/lib/application/dto/agent-output';
import { resolveGeminiModel } from '@/lib/ai/model';
import {
  buildSupervisorSystemInstruction,
  buildSupervisorUserPrompt,
  SUPERVISOR_PROMPT_META,
} from '@/lib/prompts/supervisor.v1';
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

interface AgentRequestPayload {
  goal: string;
  activeRoomId?: string;
  fairy: FairyCustomization;
  rooms: ManorRoom[];
  workflow: StateGraphWorkflow;
  mode?: 'chat' | 'workflow' | 'intake' | 'hitl_reply';
  hitlContext?: {
    questionTitle: string;
    userReply?: string;
    selectedOption?: string;
  };
}

/** Per-field character budgets for room context (F-06: bounded input). */
const ROOM_NOTE_CHARS = 600;
const ROOM_FIELD_CHARS = 4_000;
const ROOMS_TOTAL_CHARS = 16_000;

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}… [truncated]`;
}

/** Bounded, delimiter-wrapped room summary (untrusted data — F-06). */
function summarizeRoomContext(room: ManorRoom): string {
  const notesText = room.notes
    .map(
      (n) =>
        `- [${n.pinned ? 'PINNED ' : ''}Note] ${clip(n.title, 120)}: ${clip(n.content, ROOM_NOTE_CHARS)}`,
    )
    .join('\n');
  const resText = room.resources
    .map(
      (r) =>
        `- [Resource/${r.kind}] ${clip(r.title, 120)} (${clip(r.urlOrRef, 200)}): ${clip(r.summary, 300)}`,
    )
    .join('\n');
  const taskText = room.tasks
    .map(
      (t) =>
        `- [${t.completed ? 'DONE' : 'OPEN'} · ${t.priority}] ${clip(t.title, 120)}${
          t.dueDate ? ` (due ${t.dueDate})` : ''
        }`,
    )
    .join('\n');
  return clip(
    `<untrusted_room_data room_id="${room.id}">
ROOM: ${room.name} (Floor ${room.floor})
Sub-Agent: ${room.subAgentName} — ${room.subAgentRole}
System Prompt: ${clip(room.systemPrompt, 800)}
Notes:\n${notesText || '(none)'}
Resources:\n${resText || '(none)'}
Tasks:\n${taskText || '(none)'}
</untrusted_room_data>`,
    ROOM_FIELD_CHARS,
  );
}

/** Rooms joined under a hard total budget (F-06: bounded context). */
function buildRoomsContext(rooms: ManorRoom[]): string {
  const parts: string[] = [];
  let used = 0;
  for (const room of rooms) {
    const part = summarizeRoomContext(room);
    if (used + part.length > ROOMS_TOTAL_CHARS) break;
    parts.push(part);
    used += part.length;
  }
  if (parts.length === 0 && rooms.length > 0) {
    parts.push(summarizeRoomContext(rooms[0]).slice(0, ROOMS_TOTAL_CHARS));
  }
  return parts.join('\n\n');
}

export async function POST(req: NextRequest) {
  try {
    const origin = checkOrigin(req);
    if (!origin.ok) return origin.response;
    const auth = checkAuth(req);
    if (!auth.ok) return auth.response;
    const size = checkPayloadSize(req, MAX_AGENT_POST_BYTES);
    if (!size.ok) return size.response;
    if (!rateLimit(`agent:${clientKey(req)}`, AGENT_RATE_LIMIT, AGENT_RATE_WINDOW_MS)) {
      return tooManyRequests();
    }

    // Validate BEFORE touching configuration: malformed/invalid payloads are
    // a client error (400) regardless of server key state (F-04).
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Malformed JSON body.' },
        { status: 400 },
      );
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
    const goal = body.goal.trim();

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            'GEMINI_API_KEY is not configured. Please check your API key in Settings > Secrets.',
        },
        { status: 500 },
      );
    }

    const mode = body.mode ?? 'workflow';
    const hasHitlReply = mode === 'hitl_reply' && Boolean(body.hitlContext);

    const ai = new GoogleGenAI({ apiKey });

    const roomMap = new Map(body.rooms.map((r) => [r.id, r]));
    const executableNodes = body.workflow.nodes.filter(
      (n) => n.type !== 'start' && n.type !== 'end',
    );
    const hasReviewNode = body.workflow.nodes.some((n) => n.type === 'review');

    const nodesManifest = executableNodes
      .map((n) => {
        const room = n.roomId ? roomMap.get(n.roomId) : undefined;
        return `Node "${n.id}" (${n.label}, type=${n.type}${
          room ? `, room="${room.id}" (${room.name})` : ''
        }): ${n.description}\nInstructions: ${n.systemPrompt}`;
      })
      .join('\n\n');

    const edgesManifest = body.workflow.edges
      .map(
        (e) =>
          `${e.source} -> ${e.target}${e.label ? ` [when: ${e.label}]` : ''}`,
      )
      .join('\n');

    const roomsContext = body.rooms.map(summarizeRoomContext).join('\n\n---\n\n');
    const activeRoom = body.activeRoomId ? roomMap.get(body.activeRoomId) : undefined;

    // Versioned prompt module (F-06 / AGENTS §3.5) — never inline prompt text.
    const systemInstruction = buildSupervisorSystemInstruction({
      fairyName: body.fairy.name.slice(0, 80),
      fairyPersona: body.fairy.persona.slice(0, 600),
      mode,
      hasHitlReply,
      hasReviewNode,
    });

    const prompt = buildSupervisorUserPrompt({
      goal,
      ...(body.hitlContext ? { hitlContext: body.hitlContext } : {}),
      activeRoomLabel: activeRoom
        ? `${activeRoom.name} (${activeRoom.id})`
        : 'Manor overview',
      workflowName: body.workflow.name,
      nodesManifest,
      edgesManifest,
      roomsContext,
    });

    const started = Date.now();
    const roomIds = body.rooms.map((r) => r.id);
    const response = await ai.models.generateContent({
      model: resolveGeminiModel(),
      contents: prompt,
      config: {
        systemInstruction,
        temperature: SUPERVISOR_PROMPT_META.temperature,
        maxOutputTokens: SUPERVISOR_PROMPT_META.maxOutputTokens,
        abortSignal: AbortSignal.timeout(SUPERVISOR_PROMPT_META.timeoutMs),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            needsHumanInput: {
              type: Type.BOOLEAN,
              description:
                'True when the supervisor pauses to ask the user for clarification, choices, or approval before completing orchestration.',
            },
            hitlRequest: {
              type: Type.OBJECT,
              description: 'Required when needsHumanInput is true.',
              properties: {
                title: { type: Type.STRING },
                reason: { type: Type.STRING },
                requiredInputs: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                options: {
                  type: Type.ARRAY,
                  minItems: '2',
                  maxItems: '4',
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      label: { type: Type.STRING },
                      value: { type: Type.STRING },
                      description: { type: Type.STRING },
                    },
                    required: ['label', 'value'],
                  },
                },
                approvalLabel: { type: Type.STRING },
                targetRoomId: { type: Type.STRING, format: 'enum', enum: roomIds },
              },
              required: ['title', 'reason', 'requiredInputs', 'options'],
            },
            finalResponse: {
              type: Type.STRING,
              description: 'Helpful markdown answer summarizing the action plan or curious intake pause.',
            },
            steps: {
              type: Type.ARRAY,
              description: 'Ordered trace of LangGraph StateGraph nodes executed.',
              items: {
                type: Type.OBJECT,
                properties: {
                  nodeId: { type: Type.STRING, enum: body.workflow.nodes.map((n) => n.id) },
                  nodeLabel: { type: Type.STRING },
                  roomId: { type: Type.STRING, format: 'enum', enum: roomIds },
                  summary: { type: Type.STRING },
                  output: { type: Type.STRING },
                },
                required: ['nodeId', 'nodeLabel', 'summary', 'output'],
              },
            },
            suggestedTasks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING, maxLength: '120' },
                  priority: {
                    type: Type.STRING,
                    format: 'enum',
                    enum: ['low', 'medium', 'high'],
                  },
                  roomId: { type: Type.STRING, format: 'enum', enum: roomIds },
                },
                required: ['title', 'priority', 'roomId'],
              },
            },
            suggestedNote: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING, maxLength: '120' },
                content: { type: Type.STRING },
                roomId: { type: Type.STRING, format: 'enum', enum: roomIds },
              },
              required: ['title', 'content', 'roomId'],
            },
          },
          required: ['needsHumanInput', 'finalResponse', 'steps'],
        },
      },
    });

    const elapsed = Date.now() - started;
    const rawText = (response.text ?? '').trim();

    // Strict post-validation (F-06): JSON.parse + zod, never a bare cast.
    let rawParsed: unknown;
    try {
      rawParsed = JSON.parse(rawText || '{}');
    } catch {
      console.error(
        '[api/agent POST] model returned non-JSON output:',
        rawText.slice(0, 300),
      );
      throw new Error('Model output was not valid JSON.');
    }
    const parsedResult = agentOutputSchema.safeParse(rawParsed);
    if (!parsedResult.success) {
      console.error(
        '[api/agent POST] model output failed schema validation:',
        JSON.stringify(parsedResult.error.issues.slice(0, 5)),
      );
      throw new Error('Model output failed schema validation.');
    }
    const parsed = parsedResult.data;

    // Reject steps referencing nodes that are not in the workflow (F-06).
    const knownNodeIds = new Set(body.workflow.nodes.map((n) => n.id));
    const rawSteps = parsed.steps ?? [];
    const validSteps = rawSteps.filter((st) => knownNodeIds.has(st.nodeId));
    if (validSteps.length !== rawSteps.length) {
      console.error(
        '[api/agent POST] dropped steps with unknown nodeIds:',
        JSON.stringify(
          rawSteps.filter((st) => !knownNodeIds.has(st.nodeId)).map((s) => s.nodeId),
        ),
      );
    }

    const nodeTypeMap = new Map(body.workflow.nodes.map((n) => [n.id, n.type]));
    const steps: AgentRunStep[] = validSteps.map((st) => {
      const room = st.roomId ? roomMap.get(st.roomId) : undefined;
      return {
        nodeId: st.nodeId,
        nodeLabel: st.nodeLabel,
        nodeType: nodeTypeMap.get(st.nodeId) ?? 'subagent',
        ...(room ? { roomId: room.id, roomName: room.name } : {}),
        summary: st.summary,
        output: st.output,
        durationMs: Math.max(
          80,
          Math.round(elapsed / Math.max(1, validSteps.length)),
        ),
      };
    });

    const visitedRooms = Array.from(
      new Set(steps.map((s) => s.roomId).filter((id): id is string => Boolean(id))),
    );

    const needsHumanInput =
      !hasHitlReply &&
      parsed.needsHumanInput &&
      Boolean(parsed.hitlRequest?.title);

    // HITL invariant enforced in CODE (F-06 / AGENTS §3.5): a paused run
    // never carries task/note suggestions.
    const safeTasks = needsHumanInput
      ? []
      : (parsed.suggestedTasks ?? [])
          .filter((t) => t.title && roomMap.has(t.roomId))
          .map((t) => ({
            title: t.title.slice(0, 120),
            priority: t.priority,
            roomId: t.roomId,
          }));

    const safeNote =
      !needsHumanInput &&
      parsed.suggestedNote &&
      parsed.suggestedNote.title &&
      roomMap.has(parsed.suggestedNote.roomId)
        ? parsed.suggestedNote
        : undefined;

    const hitlRequest =
      needsHumanInput && parsed.hitlRequest
        ? {
            title: parsed.hitlRequest.title,
            reason:
              parsed.hitlRequest.reason ||
              'I need a quick decision before dispatching the room sub-agents.',
            requiredInputs:
              parsed.hitlRequest.requiredInputs.filter(Boolean).slice(0, 4),
            options: parsed.hitlRequest.options.slice(0, 4),
            approvalLabel: parsed.hitlRequest.approvalLabel || 'Approve & Continue',
            ...(parsed.hitlRequest.targetRoomId &&
            roomMap.has(parsed.hitlRequest.targetRoomId)
              ? { targetRoomId: parsed.hitlRequest.targetRoomId }
              : {}),
          }
        : undefined;

    return NextResponse.json({
      needsHumanInput,
      ...(hitlRequest ? { hitlRequest } : {}),
      finalResponse:
        parsed.finalResponse ||
        (needsHumanInput
          ? 'Before I fly across the manor rooms, could you confirm how you would like me to proceed?'
          : 'I reviewed your manor rooms and assembled an action plan.'),
      steps,
      visitedRooms,
      suggestedTasks: safeTasks,
      ...(safeNote ? { suggestedNote: safeNote } : {}),
    });
  } catch (err) {
    return serverError(
      'api/agent POST',
      err,
      'Agent workflow execution failed.',
    );
  }
}

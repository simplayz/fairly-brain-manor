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

function summarizeRoomContext(room: ManorRoom): string {
  const notesText = room.notes
    .map((n) => `- [${n.pinned ? 'PINNED ' : ''}Note] ${n.title}: ${n.content}`)
    .join('\n');
  const resText = room.resources
    .map((r) => `- [Resource/${r.kind}] ${r.title} (${r.urlOrRef}): ${r.summary}`)
    .join('\n');
  const taskText = room.tasks
    .map(
      (t) =>
        `- [${t.completed ? 'DONE' : 'OPEN'} · ${t.priority}] ${t.title}${
          t.dueDate ? ` (due ${t.dueDate})` : ''
        }`,
    )
    .join('\n');
  return `ROOM: ${room.name} (Floor ${room.floor})
Sub-Agent: ${room.subAgentName} — ${room.subAgentRole}
System Prompt: ${room.systemPrompt}
Notes:\n${notesText || '(none)'}
Resources:\n${resText || '(none)'}
Tasks:\n${taskText || '(none)'}`;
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

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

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

    const systemInstruction = `You are ${body.fairy.name}, the AI Orchestration Supervisor & LangChain DeepAgent living inside Storybook Manor.
Persona: ${body.fairy.persona}
Mode: ${mode}
Workflow has Human-in-the-Loop review node: ${hasReviewNode ? 'yes' : 'no'}

You coordinate the user's LangGraph StateGraph workflow across the manor's 3D knowledge-base rooms.

Rules:
- Execute the relevant nodes from the StateGraph in logical order (typically router -> relevant room sub-agent(s) -> review/synthesizer).
- Ground every node's findings strictly in the actual Notes, Resources, and Tasks provided for its linked room.
- Be practical, warm, crisp, and actionable for personal productivity and task management.
- Format finalResponse in clean markdown (short headings, bullet points, bold highlights).

Human-in-the-Loop (HITL) Supervisor Intake rules:
${
  hasHitlReply
    ? `- The user just responded to a Human-in-the-Loop prompt! Set needsHumanInput to FALSE, incorporate their exact choice/reply into the orchestration, run the room sub-agents fully, and return concrete suggestedTasks (1-3) and optionally suggestedNote.`
    : `- When mode is "intake" or "workflow" and NO prior HITL reply was provided, set needsHumanInput to TRUE if ANY of these apply:
  1. The user asks to check with them, ask first, review, approve, clarify, or confirm before executing.
  2. The goal is broad, open-ended, or ambiguous (e.g., "plan my week", "help me organize", "get started", "what should I focus on?") where user priorities, timeframe, or room focus should be confirmed.
  3. The workflow includes a review/approval decision that genuinely benefits from the user's preference before committing changes.
- When needsHumanInput is TRUE:
  - Keep finalResponse short and curious (1-2 friendly sentences explaining what you paused to check).
  - Populate hitlRequest with:
    - title: concise 3-7 word heading (e.g., "Confirm your weekly focus")
    - reason: 1 clear sentence explaining why you need input before dispatching room sub-agents
    - requiredInputs: 2-3 specific short bullets describing what you need from the user
    - options: 2-4 concise, distinct actionable decision choices (label, value, short description)
    - approvalLabel: short button label (e.g., "Dispatch Sub-Agents")
    - targetRoomId: optional valid roomId from the manor rooms
  - Include only the initial supervisor/router step in steps (do not fabricate completion of unapproved steps).
  - Omit suggestedTasks until after user approval.
- When the request is already specific and unambiguous (and does not ask for confirmation/review), set needsHumanInput to FALSE, execute the full workflow, and return 1-3 concrete suggestedTasks (with valid roomId) and optionally 1 suggestedNote.`
}`;

    const hitlPromptSection = body.hitlContext
      ? `\nHUMAN-IN-THE-LOOP RESPONSE RECEIVED:
Previous Prompt: ${body.hitlContext.questionTitle}
Selected Option: ${body.hitlContext.selectedOption || '(none)'}
User Reply: ${body.hitlContext.userReply || '(approved as proposed)'}\n`
      : '';

    const prompt = `USER GOAL / MESSAGE:
${goal}
${hitlPromptSection}
ACTIVE ROOM: ${activeRoom ? `${activeRoom.name} (${activeRoom.id})` : 'Manor overview'}

LANGGRAPH STATEGRAPH: "${body.workflow.name}"
Nodes:
${nodesManifest}

Edges:
${edgesManifest}

MANOR ROOM KNOWLEDGE BASES:
${roomsContext}`;

    const started = Date.now();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction,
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
                targetRoomId: { type: Type.STRING },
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
                  nodeId: { type: Type.STRING },
                  nodeLabel: { type: Type.STRING },
                  roomId: { type: Type.STRING },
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
                  title: { type: Type.STRING },
                  priority: { type: Type.STRING },
                  roomId: { type: Type.STRING },
                },
                required: ['title', 'priority', 'roomId'],
              },
            },
            suggestedNote: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                content: { type: Type.STRING },
                roomId: { type: Type.STRING },
              },
              required: ['title', 'content', 'roomId'],
            },
          },
          required: ['needsHumanInput', 'finalResponse', 'steps'],
        },
      },
    });

    const elapsed = Date.now() - started;
    const rawText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(rawText) as {
      needsHumanInput?: boolean;
      hitlRequest?: {
        title: string;
        reason: string;
        requiredInputs?: string[];
        options?: Array<{ label: string; value: string; description?: string }>;
        approvalLabel?: string;
        targetRoomId?: string;
      };
      finalResponse?: string;
      steps?: Array<{
        nodeId: string;
        nodeLabel: string;
        roomId?: string;
        summary: string;
        output: string;
      }>;
      suggestedTasks?: Array<{
        title: string;
        priority: string;
        roomId: string;
      }>;
      suggestedNote?: {
        title: string;
        content: string;
        roomId: string;
      };
    };

    const nodeTypeMap = new Map(body.workflow.nodes.map((n) => [n.id, n.type]));
    const steps: AgentRunStep[] = (parsed.steps ?? []).map((st) => {
      const room = st.roomId ? roomMap.get(st.roomId) : undefined;
      return {
        nodeId: st.nodeId,
        nodeLabel: st.nodeLabel,
        nodeType: nodeTypeMap.get(st.nodeId) ?? 'subagent',
        ...(room ? { roomId: room.id, roomName: room.name } : {}),
        summary: st.summary,
        output: st.output,
        durationMs: Math.max(80, Math.round(elapsed / Math.max(1, (parsed.steps ?? []).length))),
      };
    });

    const visitedRooms = Array.from(
      new Set(steps.map((s) => s.roomId).filter((id): id is string => Boolean(id))),
    );

    const safeTasks = (parsed.suggestedTasks ?? [])
      .filter((t) => t.title && roomMap.has(t.roomId))
      .map((t) => ({
        title: t.title,
        priority: (['low', 'medium', 'high'].includes(t.priority)
          ? t.priority
          : 'medium') as 'low' | 'medium' | 'high',
        roomId: t.roomId,
      }));

    const safeNote =
      parsed.suggestedNote &&
      parsed.suggestedNote.title &&
      roomMap.has(parsed.suggestedNote.roomId)
        ? parsed.suggestedNote
        : undefined;

    const needsHumanInput =
      !hasHitlReply &&
      Boolean(parsed.needsHumanInput) &&
      Boolean(parsed.hitlRequest?.title);

    const hitlRequest =
      needsHumanInput && parsed.hitlRequest
        ? {
            title: parsed.hitlRequest.title,
            reason:
              parsed.hitlRequest.reason ||
              'I need a quick decision before dispatching the room sub-agents.',
            requiredInputs:
              parsed.hitlRequest.requiredInputs?.filter(Boolean).slice(0, 4) ?? [
                'Choose which direction fits your goal best.',
              ],
            options: (parsed.hitlRequest.options ?? []).slice(0, 4),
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

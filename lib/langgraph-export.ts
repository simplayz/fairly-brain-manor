import { GraphNodeType, ManorRoom, StateGraphNode, StateGraphWorkflow } from './types';

/**
 * StateGraph exporters (F-05).
 *
 * Guarantees:
 * - emitted TypeScript passes `tsc --noEmit`; emitted Python passes
 *   `python3 -m py_compile` — including adversarial inputs (leading digits,
 *   ident collisions, newlines / triple quotes in labels, dangling edges)
 * - no untrusted string reaches a comment or docstring unescaped
 * - START/END resolve by `node.type`, never by hardcoded id
 * - role-specific node templates: router writes `route`, synthesizer reads
 *   `roomFindings` → `finalPlan`, review emits `interrupt()`
 * - parallel-safe reducers (`operator.or_` / merge) and `add_messages`
 * - model + API key come from env vars (single shared default)
 */

const BASE_STATE_FIELDS = new Set([
  'messages',
  'goal',
  'route',
  'roomContext',
  'room_context',
  'roomFindings',
  'room_findings',
  'finalPlan',
  'final_plan',
]);

const DEFAULT_MODEL = 'deepseek-v4.1-flash';

/** Collapse line breaks and comment terminators so text cannot escape a comment. */
function escapeComment(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Make text safe inside a Python triple-quoted docstring on ONE line. */
function escapePyDocstring(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/"""/g, '\\"\\"\\"')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

/**
 * Allocate collision-free, valid identifiers (leading digits prefixed,
 * deduplicated with a numeric suffix).
 */
function allocateIdents(nodes: StateGraphNode[]): Map<string, string> {
  const used = new Set<string>();
  const map = new Map<string, string>();
  for (const node of nodes) {
    let base = node.id
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!base) base = 'node';
    if (/^[0-9]/.test(base)) base = `n_${base}`;
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    used.add(candidate);
    map.set(node.id, candidate);
  }
  return map;
}

interface PlannedEdge {
  srcExpr: string;
  tgtExpr: string;
}

interface ConditionalGroup {
  srcExpr: string;
  /** Branch keys already deduplicated within this map. */
  entries: { key: string; tgtExpr: string }[];
  /** Key used when `state.route` is missing or unknown. */
  fallback: string;
}

interface EdgePlan {
  plain: PlannedEdge[];
  conditional: ConditionalGroup[];
  /** Outgoing conditional branch keys per source node id (router targets). */
  outgoingKeys: Map<string, string[]>;
  droppedCount: number;
}

function planEdges(workflow: StateGraphWorkflow): EdgePlan {
  const startId = workflow.nodes.find((n) => n.type === 'start')?.id;
  const endId = workflow.nodes.find((n) => n.type === 'end')?.id;
  const nodeIds = new Set(workflow.nodes.map((n) => n.id));

  const resolveSrc = (id: string): string | null =>
    id === startId ? 'START' : nodeIds.has(id) ? JSON.stringify(id) : null;
  const resolveTgt = (id: string): string | null =>
    id === endId ? 'END' : nodeIds.has(id) ? JSON.stringify(id) : null;

  const groups = new Map<string, typeof workflow.edges>();
  let droppedCount = 0;
  for (const edge of workflow.edges) {
    const srcExpr = resolveSrc(edge.source);
    const tgtExpr = resolveTgt(edge.target);
    if (srcExpr === null || tgtExpr === null || edge.source === edge.target) {
      droppedCount += 1;
      continue;
    }
    const arr = groups.get(edge.source) ?? [];
    arr.push(edge);
    groups.set(edge.source, arr);
  }

  const plain: PlannedEdge[] = [];
  const conditional: ConditionalGroup[] = [];
  const outgoingKeys = new Map<string, string[]>();

  for (const [source, edges] of groups.entries()) {
    const srcExpr = resolveSrc(source)!;
    const conditionalEdges = edges.filter((e) => e.isConditional);
    const plainEdges = edges.filter((e) => !e.isConditional);

    for (const e of plainEdges) {
      plain.push({ srcExpr, tgtExpr: resolveTgt(e.target)! });
    }

    // One conditional edge is equivalent to an unconditional edge; more than
    // one becomes a single routing map (plus any plain siblings).
    if (conditionalEdges.length > 1) {
      const usedKeys = new Set<string>();
      const entries = conditionalEdges.map((e, i) => {
        let base = (e.label || `branch_${i + 1}`)
          .toLowerCase()
          .replace(/[^a-z0-9_]+/g, '_')
          .replace(/^_+|_+$/g, '');
        if (!base) base = `branch_${i + 1}`;
        let key = base;
        let suffix = 2;
        while (usedKeys.has(key)) {
          key = `${base}_${suffix}`;
          suffix += 1;
        }
        usedKeys.add(key);
        return { key, tgtExpr: resolveTgt(e.target)! };
      });
      conditional.push({ srcExpr, entries, fallback: entries[0].key });
      outgoingKeys.set(source, entries.map((en) => en.key));
    } else {
      for (const e of conditionalEdges) {
        plain.push({ srcExpr, tgtExpr: resolveTgt(e.target)! });
      }
    }
  }

  return { plain, conditional, outgoingKeys, droppedCount };
}

function tsHeader(workflow: StateGraphWorkflow): string {
  return `// Exported from Storybook Manor — LangGraph.js StateGraph
// Workflow: ${escapeComment(workflow.name)}
// ${escapeComment(workflow.description)}
// Node tools[] are listed per node — bind real tool schemas before production use.
`;
}

function pyHeader(workflow: StateGraphWorkflow): string {
  return `# Exported from Storybook Manor — LangGraph Python StateGraph
# Workflow: ${escapeComment(workflow.name)}
# ${escapeComment(workflow.description)}
# Node tools[] are listed per node — bind real tool schemas before production use.
`;
}

function nodeComment(node: StateGraphNode, room: ManorRoom | undefined): string {
  const roomNote = room
    ? `Room Knowledge Base: ${escapeComment(room.name)} (Floor ${room.floor}) — ${escapeComment(room.subAgentName)}`
    : 'Global workflow node';
  const toolsNote = node.tools.length > 0 ? ` · Tools: ${escapeComment(node.tools.join(', '))}` : '';
  return `${escapeComment(node.label)} (${node.type}) · ${roomNote}${toolsNote}`;
}

function nodeCommentPy(node: StateGraphNode, room: ManorRoom | undefined): string {
  const roomNote = room
    ? `Room: ${escapeComment(room.name)} (${escapeComment(room.subAgentName)})`
    : 'global';
  const toolsNote = node.tools.length > 0 ? ` · Tools: ${escapeComment(node.tools.join(', '))}` : '';
  return `${escapeComment(node.label)} (${node.type}) · ${roomNote}${toolsNote}`;
}

function tsNodeFunction(
  node: StateGraphNode,
  room: ManorRoom | undefined,
  idents: Map<string, string>,
  outgoingKeys: Map<string, string[]>,
): string {
  const fnName = `${idents.get(node.id)!}Node`;
  const comment = nodeComment(node, room);
  const systemPrompt = JSON.stringify(
    node.systemPrompt || room?.systemPrompt || node.description,
  );
  const roomContextExpr = room
    ? `state.roomContext[${JSON.stringify(room.id)}] ?? ""`
    : '""';

  if (node.type === 'router') {
    const keys = outgoingKeys.get(node.id) ?? [];
    const keyList = keys.map((k) => JSON.stringify(k)).join(', ');
    const allowed = keys.length > 0 ? `new Set([${keyList}])` : 'new Set<string>()';
    const fallback = keys.length > 0 ? JSON.stringify(keys[0]) : '""';
    const routeReturn =
      keys.length > 0
        ? `  const rawRoute = String(response.content).trim().toLowerCase();
  const allowedRoutes = ${allowed};
  const route = allowedRoutes.has(rawRoute) ? rawRoute : ${fallback};
  return { route, messages: [response] };`
        : `  return { messages: [response] };`;
    return `async function ${fnName}(state: typeof ManorBrainState.State) {
  // ${comment}
  const systemPrompt = ${systemPrompt};
  const response = await model.invoke([
    { role: "system", content: systemPrompt },
    { role: "user", content: \`Goal: \${state.goal}\\n\\nReply with exactly one routing key from: ${escapeComment(keys.join(', ') || '(none)')}.\` },
  ]);
${routeReturn}
}`;
  }

  if (node.type === 'review') {
    return `async function ${fnName}(state: typeof ManorBrainState.State) {
  // ${comment}
  // Pauses the graph — a checkpointer is required to resume (see compile()).
  // Resume payload: { action: "approve" | "reject", note?: string }.
  const decision = interrupt<
    { type: "review"; title: string; plan: string; systemPrompt: string },
    { action?: string; note?: string }
  >({
    type: "review",
    title: ${JSON.stringify(escapeComment(node.label))},
    plan: state.finalPlan,
    systemPrompt: ${systemPrompt},
  });
  if (decision && decision.action === "reject") {
    return { finalPlan: "" };
  }
  if (decision && typeof decision.note === "string" && decision.note.length > 0) {
    return { finalPlan: \`\${state.finalPlan}\\n\\nReviewer note: \${decision.note}\` };
  }
  return {};
}`;
  }

  if (node.type === 'synthesizer') {
    return `async function ${fnName}(state: typeof ManorBrainState.State) {
  // ${comment}
  const systemPrompt = ${systemPrompt};
  const findings = Object.entries(state.roomFindings)
    .map(([nodeId, finding]) => \`## \${nodeId}\\n\${finding}\`)
    .join("\\n\\n");
  const response = await model.invoke([
    { role: "system", content: systemPrompt },
    { role: "user", content: \`Goal: \${state.goal}\\n\\nRoom findings:\\n\${findings || "(none)"}\` },
  ]);
  return { finalPlan: String(response.content), messages: [response] };
}`;
  }

  // subagent / tool (and any future room-scoped type)
  return `async function ${fnName}(state: typeof ManorBrainState.State) {
  // ${comment}
  const systemPrompt = ${systemPrompt};
  const roomContext = ${roomContextExpr};
  const response = await model.invoke([
    { role: "system", content: systemPrompt },
    { role: "user", content: \`Goal: \${state.goal}\\n\\nContext:\\n\${roomContext}\` },
  ]);
  return {
    roomFindings: {
      ...state.roomFindings,
      ${JSON.stringify(node.id)}: String(response.content),
    },
    messages: [response],
  };
}`;
}

export function exportStateGraphToJSON(
  workflow: StateGraphWorkflow,
  rooms: ManorRoom[],
): string {
  const payload = {
    schema: 'langgraph.stategraph/v1',
    exportedAt: new Date().toISOString(),
    workflow,
    rooms: rooms.map((r) => ({
      id: r.id,
      name: r.name,
      floor: r.floor,
      subAgentName: r.subAgentName,
      subAgentRole: r.subAgentRole,
      systemPrompt: r.systemPrompt,
      counts: {
        notes: r.notes.length,
        resources: r.resources.length,
        tasks: r.tasks.length,
      },
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function exportStateGraphToTypeScript(
  workflow: StateGraphWorkflow,
  rooms: ManorRoom[],
): string {
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const executableNodes = workflow.nodes.filter(
    (n) => n.type !== 'start' && n.type !== 'end',
  );
  const idents = allocateIdents(executableNodes);
  const plan = planEdges(workflow);

  const nodeFunctions = executableNodes
    .map((node) =>
      tsNodeFunction(
        node,
        node.roomId ? roomMap.get(node.roomId) : undefined,
        idents,
        plan.outgoingKeys,
      ),
    )
    .join('\n\n');

  const addNodeLines = executableNodes
    .map((n) => `  .addNode(${JSON.stringify(n.id)}, ${idents.get(n.id)!}Node)`)
    .join('\n');

  const edgeLines: string[] = [];
  for (const group of plan.conditional) {
    const mapping = group.entries
      .map((en) => `      ${JSON.stringify(en.key)}: ${en.tgtExpr}`)
      .join(',\n');
    const keySet = group.entries
      .map((en) => JSON.stringify(en.key))
      .join(', ');
    edgeLines.push(
      `  .addConditionalEdges(
    ${group.srcExpr},
    (state) => {
      const keys = new Set([${keySet}]);
      const route = state.route;
      return route && keys.has(route) ? route : ${JSON.stringify(group.fallback)};
    },
    {
${mapping}
    },
  )`,
    );
  }
  for (const edge of plan.plain) {
    edgeLines.push(`  .addEdge(${edge.srcExpr}, ${edge.tgtExpr})`);
  }

  const extraStateFields = workflow.stateFields
    .filter(
      (f) =>
        !BASE_STATE_FIELDS.has(f.name) &&
        /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(f.name),
    )
    .map(
      (f) =>
        `  ${f.name}: Annotation<unknown>({
    reducer: (prev: unknown, next: unknown) => next ?? prev,
    default: () => undefined,
  }),`,
    )
    .join('\n');

  const droppedNote =
    plan.droppedCount > 0
      ? `\n// ${plan.droppedCount} dangling or self-referential edge(s) omitted.`
      : '';

  return `${tsHeader(workflow)}${droppedNote}

import { Annotation, END, START, StateGraph, messagesStateReducer, interrupt } from "@langchain/langgraph";
import { ChatOpenAI } from "@langchain/openai";
import type { BaseMessage } from "@langchain/core/messages";

const ManorBrainState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),
  goal: Annotation<string>(),
  route: Annotation<string>(),
  roomContext: Annotation<Record<string, string>>({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),
  roomFindings: Annotation<Record<string, string>>({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),
  finalPlan: Annotation<string>(),
${extraStateFields ? `${extraStateFields}\n` : ''}});

const model = new ChatOpenAI({
  model: process.env.OPENCODE_MODEL ?? ${JSON.stringify(DEFAULT_MODEL)},
  apiKey: process.env.OPENCODE_API_KEY,
  temperature: 0.2,
  maxTokens: 1600,
  timeout: 30_000,
  maxRetries: 0,
  configuration: { baseURL: process.env.OPENCODE_BASE_URL ?? "https://opencode.ai/inference/go/openai/v1" },
});

${nodeFunctions}

export const manorSecondBrainGraph = new StateGraph(ManorBrainState)
${addNodeLines}
${edgeLines.join('\n')}
  .compile({
    // interrupt()/Command({ resume }) flows require a checkpointer, e.g.:
    // checkpointer: new SqliteSaver({ conn: ":memory:" }),
  });
`;
}

function pyNodeFunction(
  node: StateGraphNode,
  room: ManorRoom | undefined,
  idents: Map<string, string>,
  outgoingKeys: Map<string, string[]>,
): string {
  const fnName = `${idents.get(node.id)!}_node`;
  const doc = escapePyDocstring(nodeCommentPy(node, room));
  const systemPrompt = JSON.stringify(
    node.systemPrompt || room?.systemPrompt || node.description,
  );
  const roomKey = JSON.stringify(node.roomId || 'global');

  if (node.type === 'router') {
    const keys = outgoingKeys.get(node.id) ?? [];
    const setLiteral = `{${keys.map((k) => JSON.stringify(k)).join(', ')}}`;
    const fallback = keys.length > 0 ? JSON.stringify(keys[0]) : '""';
    const keyList = escapeComment(keys.join(', ') || '(none)');
    const routeReturn =
      keys.length > 0
        ? `    raw_route = str(result.content).strip().lower()
    allowed = ${setLiteral}
    route = raw_route if raw_route in allowed else ${fallback}
    return {"route": route, "messages": [result]}`
        : `    return {"messages": [result]}`;
    return `def ${fnName}(state: ManorBrainState) -> dict:
    """${doc}"""
    system_prompt = ${systemPrompt}
    result = llm.invoke([
        ("system", system_prompt),
        ("human", f"Goal: {state['goal']}\\n\\nReply with exactly one routing key from: ${keyList}."),
    ])
${routeReturn}`;
  }

  if (node.type === 'review') {
    return `def ${fnName}(state: ManorBrainState) -> dict:
    """${doc}"""
    # Pauses the graph — a checkpointer is required to resume (see compile()).
    decision = interrupt({
        "type": "review",
        "title": ${JSON.stringify(escapeComment(node.label))},
        "plan": state.get("final_plan", ""),
        "system_prompt": ${systemPrompt},
    })
    if isinstance(decision, dict) and decision.get("action") == "reject":
        return {"final_plan": ""}
    if isinstance(decision, dict) and decision.get("note"):
        return {"final_plan": f"{state.get('final_plan', '')}\\n\\nReviewer note: {decision['note']}"}
    return {}`;
  }

  if (node.type === 'synthesizer') {
    return `def ${fnName}(state: ManorBrainState) -> dict:
    """${doc}"""
    system_prompt = ${systemPrompt}
    findings = state.get("room_findings", {})
    rendered = "\\n\\n".join(
        f"## {node_id}\\n{finding}" for node_id, finding in findings.items()
    ) or "(none)"
    result = llm.invoke([
        ("system", system_prompt),
        ("human", f"Goal: {state['goal']}\\n\\nRoom findings:\\n{rendered}"),
    ])
    return {"final_plan": str(result.content), "messages": [result]}`;
  }

  return `def ${fnName}(state: ManorBrainState) -> dict:
    """${doc}"""
    system_prompt = ${systemPrompt}
    context = state.get("room_context", {}).get(${roomKey}, "")
    result = llm.invoke([
        ("system", system_prompt),
        ("human", f"Goal: {state['goal']}\\n\\nContext:\\n{context}"),
    ])
    findings = dict(state.get("room_findings", {}))
    findings[${JSON.stringify(node.id)}] = str(result.content)
    return {"room_findings": findings, "messages": [result]}`;
}

export function exportStateGraphToPython(
  workflow: StateGraphWorkflow,
  rooms: ManorRoom[],
): string {
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const executableNodes = workflow.nodes.filter(
    (n) => n.type !== 'start' && n.type !== 'end',
  );
  const idents = allocateIdents(executableNodes);
  const plan = planEdges(workflow);

  const nodeDefs = executableNodes
    .map((node) =>
      pyNodeFunction(
        node,
        node.roomId ? roomMap.get(node.roomId) : undefined,
        idents,
        plan.outgoingKeys,
      ),
    )
    .join('\n\n');

  const addNodes = executableNodes
    .map((n) => `builder.add_node(${JSON.stringify(n.id)}, ${idents.get(n.id)!}_node)`)
    .join('\n');

  const edgeLines: string[] = [];
  for (const group of plan.conditional) {
    const mapping = group.entries
      .map((en) => `        ${JSON.stringify(en.key)}: ${en.tgtExpr}`)
      .join(',\n');
    const setLiteral = `{${group.entries.map((en) => JSON.stringify(en.key)).join(', ')}}`;
    edgeLines.push(
      `builder.add_conditional_edges(
    ${group.srcExpr},
    lambda state: state.get("route", "") if state.get("route", "") in ${setLiteral} else ${JSON.stringify(group.fallback)},
    {
${mapping}
    },
)`,
    );
  }
  for (const edge of plan.plain) {
    edgeLines.push(`builder.add_edge(${edge.srcExpr}, ${edge.tgtExpr})`);
  }

  const extraStateFields = workflow.stateFields
    .filter((f) => !BASE_STATE_FIELDS.has(f.name) && /^[a-z_][a-z0-9_]*$/.test(f.name))
    .map((f) => `    ${f.name}: list`)
    .join('\n');

  const droppedNote =
    plan.droppedCount > 0
      ? `\n# ${plan.droppedCount} dangling or self-referential edge(s) omitted.`
      : '';

  return `${pyHeader(workflow)}${droppedNote}

import operator
import os
from typing import Annotated, Dict, List, TypedDict

from langchain_core.messages import BaseMessage
from langchain_openai import ChatOpenAI
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from langgraph.types import interrupt


class ManorBrainState(TypedDict):
    goal: str
    route: str
    room_context: Dict[str, str]
    room_findings: Annotated[Dict[str, str], operator.or_]
    messages: Annotated[List[BaseMessage], add_messages]
    final_plan: str
${extraStateFields ? `${extraStateFields}\n` : ''}

llm = ChatOpenAI(
    model=os.environ.get("OPENCODE_MODEL", ${JSON.stringify(DEFAULT_MODEL)}),
    api_key=os.environ.get("OPENCODE_API_KEY"),
    base_url=os.environ.get("OPENCODE_BASE_URL", "https://opencode.ai/inference/go/openai/v1"),
    temperature=0.2,
    max_tokens=1600,
    timeout=30,
    max_retries=0,
)


${nodeDefs}


builder = StateGraph(ManorBrainState)
${addNodes}
${edgeLines.join('\n')}

app = builder.compile()
`;
}

export function triggerTextDownload(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

import { ManorRoom, StateGraphWorkflow } from './types';

function toIdent(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'node';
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

  const nodeFunctions = executableNodes
    .map((node) => {
      const fnName = `${toIdent(node.id)}Node`;
      const room = node.roomId ? roomMap.get(node.roomId) : undefined;
      const roomNote = room
        ? `Room Knowledge Base: ${room.name} (Floor ${room.floor}) — ${room.subAgentName}`
        : 'Global workflow node';
      return `async function ${fnName}(state: typeof ManorBrainState.State) {
  // ${node.label} (${node.type}) · ${roomNote}
  const systemPrompt = ${JSON.stringify(
    node.systemPrompt || room?.systemPrompt || node.description,
  )};
  const roomContext = ${
    room
      ? `state.roomContext[${JSON.stringify(room.id)}] ?? ""`
      : '""'
  };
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
    })
    .join('\n\n');

  const addNodeLines = executableNodes
    .map((n) => `  .addNode(${JSON.stringify(n.id)}, ${toIdent(n.id)}Node)`)
    .join('\n');

  // Group edges by source
  const edgeGroups = new Map<string, typeof workflow.edges>();
  for (const edge of workflow.edges) {
    const arr = edgeGroups.get(edge.source) ?? [];
    arr.push(edge);
    edgeGroups.set(edge.source, arr);
  }

  const edgeLines: string[] = [];
  for (const [source, edges] of edgeGroups.entries()) {
    const srcExpr = source === 'start' ? 'START' : JSON.stringify(source);
    const conditionalEdges = edges.filter((e) => e.isConditional);
    if (conditionalEdges.length > 0 && edges.length > 1) {
      const mapping = edges
        .map((e, i) => {
          const key = toIdent(e.label || `branch_${i + 1}`);
          const tgt = e.target === 'end' ? 'END' : JSON.stringify(e.target);
          return `      ${JSON.stringify(key)}: ${tgt}`;
        })
        .join(',\n');
      edgeLines.push(
        `  .addConditionalEdges(
    ${srcExpr},
    (state) => state.route || ${JSON.stringify(toIdent(edges[0].label || 'next'))},
    {
${mapping}
    },
  )`,
      );
    } else {
      for (const e of edges) {
        const tgtExpr = e.target === 'end' ? 'END' : JSON.stringify(e.target);
        edgeLines.push(`  .addEdge(${srcExpr}, ${tgtExpr})`);
      }
    }
  }

  return `// Exported from Storybook Manor — LangGraph.js StateGraph
// Workflow: ${workflow.name}
// ${workflow.description}

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

const ManorBrainState = Annotation.Root({
  goal: Annotation<string>(),
  route: Annotation<string>(),
  roomContext: Annotation<Record<string, string>>(),
  roomFindings: Annotation<Record<string, string>>({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),
  messages: Annotation<Array<unknown>>({
    reducer: (prev, next) => prev.concat(next),
    default: () => [],
  }),
  finalPlan: Annotation<string>(),
});

const model = new ChatGoogleGenerativeAI({
  model: "gemini-2.5-flash",
  apiKey: process.env.GEMINI_API_KEY,
});

${nodeFunctions}

export const manorSecondBrainGraph = new StateGraph(ManorBrainState)
${addNodeLines}
${edgeLines.join('\n')}
  .compile();
`;
}

export function exportStateGraphToPython(
  workflow: StateGraphWorkflow,
  rooms: ManorRoom[],
): string {
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const executableNodes = workflow.nodes.filter(
    (n) => n.type !== 'start' && n.type !== 'end',
  );

  const nodeDefs = executableNodes
    .map((node) => {
      const fnName = `${toIdent(node.id)}_node`;
      const room = node.roomId ? roomMap.get(node.roomId) : undefined;
      const doc = room
        ? `${node.label} — Room: ${room.name} (${room.subAgentName})`
        : node.label;
      return `def ${fnName}(state: ManorBrainState) -> dict:
    """${doc}"""
    system_prompt = ${JSON.stringify(
      node.systemPrompt || room?.systemPrompt || node.description,
    )}
    context = state.get("room_context", {}).get(${JSON.stringify(
      node.roomId || 'global',
    )}, "")
    result = llm.invoke([
        ("system", system_prompt),
        ("human", f"Goal: {state['goal']}\\n\\nRoom Context:\\n{context}"),
    ])
    findings = dict(state.get("room_findings", {}))
    findings[${JSON.stringify(node.id)}] = result.content
    return {"room_findings": findings, "messages": [result]}`;
    })
    .join('\n\n');

  const addNodes = executableNodes
    .map((n) => `builder.add_node(${JSON.stringify(n.id)}, ${toIdent(n.id)}_node)`)
    .join('\n');

  const edgeGroups = new Map<string, typeof workflow.edges>();
  for (const edge of workflow.edges) {
    const arr = edgeGroups.get(edge.source) ?? [];
    arr.push(edge);
    edgeGroups.set(edge.source, arr);
  }

  const edgeLines: string[] = [];
  for (const [source, edges] of edgeGroups.entries()) {
    const srcExpr = source === 'start' ? 'START' : JSON.stringify(source);
    const hasCond = edges.some((e) => e.isConditional) && edges.length > 1;
    if (hasCond) {
      const mapStr = edges
        .map((e, i) => {
          const key = toIdent(e.label || `branch_${i + 1}`);
          const tgt = e.target === 'end' ? 'END' : JSON.stringify(e.target);
          return `        ${JSON.stringify(key)}: ${tgt}`;
        })
        .join(',\n');
      edgeLines.push(
        `builder.add_conditional_edges(
    ${srcExpr},
    lambda state: state.get("route", ${JSON.stringify(
      toIdent(edges[0].label || 'branch_1'),
    )}),
    {
${mapStr}
    },
)`,
      );
    } else {
      for (const e of edges) {
        const tgt = e.target === 'end' ? 'END' : JSON.stringify(e.target);
        edgeLines.push(`builder.add_edge(${srcExpr}, ${tgt})`);
      }
    }
  }

  return `# Exported from Storybook Manor — LangGraph Python StateGraph
# Workflow: ${workflow.name}
# ${workflow.description}

from typing import Annotated, Dict, List, TypedDict
import operator
from langgraph.graph import END, START, StateGraph
from langchain_google_genai import ChatGoogleGenerativeAI


class ManorBrainState(TypedDict):
    goal: str
    route: str
    room_context: Dict[str, str]
    room_findings: Dict[str, str]
    messages: Annotated[List[object], operator.add]
    final_plan: str


llm = ChatGoogleGenerativeAI(model="gemini-2.5-flash")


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

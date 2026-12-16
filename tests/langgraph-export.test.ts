import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  exportStateGraphToPython,
  exportStateGraphToTypeScript,
} from '@/lib/langgraph-export';
import { DEFAULT_MANOR_STATE, DEFAULT_WORKFLOW } from '@/lib/default-data';
import { ManorRoom, StateGraphWorkflow } from '@/lib/types';

const OUT_DIR = path.join(process.cwd(), '.tmp-exports');
fs.mkdirSync(OUT_DIR, { recursive: true });

function compileTs(name: string, code: string): void {
  const file = path.join(OUT_DIR, `${name}.ts`);
  fs.writeFileSync(file, code, 'utf8');
  try {
    execFileSync(
      'npx',
      [
        'tsc',
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'es2017',
        '--module',
        'esnext',
        '--moduleResolution',
        'bundler',
        '--lib',
        'es2017,dom',
        file,
      ],
      { cwd: process.cwd(), stdio: 'pipe', timeout: 120_000 },
    );
  } catch (err) {
    const e = err as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(
      `tsc failed for ${name}:\n${e.stdout?.toString() ?? ''}${e.stderr?.toString() ?? ''}`,
    );
  }
}

function compilePy(name: string, code: string): void {
  const file = path.join(OUT_DIR, `${name}.py`);
  fs.writeFileSync(file, code, 'utf8');
  try {
    execFileSync('python3', ['-m', 'py_compile', file], {
      stdio: 'pipe',
      timeout: 30_000,
    });
  } catch (err) {
    const e = err as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(
      `py_compile failed for ${name}:\n${e.stdout?.toString() ?? ''}${e.stderr?.toString() ?? ''}`,
    );
  }
}

const rooms = DEFAULT_MANOR_STATE.rooms as ManorRoom[];

describe('exportStateGraphToTypeScript (F-05)', () => {
  it('DEFAULT_WORKFLOW passes tsc --noEmit', () => {
    const code = exportStateGraphToTypeScript(DEFAULT_WORKFLOW, rooms);
    compileTs('default-workflow', code);
    expect(code).toContain('messagesStateReducer');
    expect(code).toContain('import type { BaseMessage }');
    expect(code).toContain('process.env.GEMINI_MODEL');
    // Fallback uses a key that exists in the branch map (no 'next' mismatch):
    expect(code).not.toMatch(/route \|\| "next"/);
    expect(code).toMatch(/return route && keys\.has\(route\) \? route : "research"/);
  });

  it('router writes route; synthesizer reads findings', () => {
    const code = exportStateGraphToTypeScript(DEFAULT_WORKFLOW, rooms);
    expect(code).toContain('const route = allowedRoutes.has(rawRoute)');
    expect(code).toContain('return { finalPlan: String(response.content)');
    expect(code).toContain('checkpointer');
  });

  it('emits interrupt() and a checkpointer note for review nodes', () => {
    const workflow: StateGraphWorkflow = {
      ...DEFAULT_WORKFLOW,
      nodes: [
        ...DEFAULT_WORKFLOW.nodes.filter((n) => n.type !== 'end'),
        {
          id: 'review',
          label: 'Review Gate',
          type: 'review',
          description: 'Approve plan',
          systemPrompt: 'review',
          tools: [],
          x: 0,
          y: 0,
        },
        ...DEFAULT_WORKFLOW.nodes.filter((n) => n.type === 'end'),
      ],
      edges: [
        ...DEFAULT_WORKFLOW.edges.filter((e) => e.target !== 'end'),
        { id: 'e-rev', source: 'synthesizer', target: 'review' },
        { id: 'e-rev-end', source: 'review', target: 'end' },
      ],
      updatedAt: '2026-12-15T00:00:00Z',
    };
    const ts = exportStateGraphToTypeScript(workflow, rooms);
    expect(ts).toContain('interrupt<');
    expect(ts).toContain('action?: string; note?: string');
    compileTs('review-workflow', ts);
    const py = exportStateGraphToPython(workflow, rooms);
    expect(py).toContain('decision = interrupt(');
    compilePy('review_workflow', py);
  });

  it('renders stateFields and node tools', () => {
    const code = exportStateGraphToTypeScript(DEFAULT_WORKFLOW, rooms);
    expect(code).toContain('suggestedTasks: Annotation<unknown>');
    expect(code).toContain('Tools: route_classifier, manor_index');
  });

  it('resolves START/END by node type, not id', () => {
    const workflow: StateGraphWorkflow = {
      ...DEFAULT_WORKFLOW,
      nodes: DEFAULT_WORKFLOW.nodes.map((n) =>
        n.type === 'start'
          ? { ...n, id: 'begin' }
          : n.type === 'end'
            ? { ...n, id: 'finish' }
            : n,
      ),
      edges: [
        { id: 'e1', source: 'begin', target: 'router' },
        { id: 'e2', source: 'synthesizer', target: 'finish' },
        // Dangling edge (ghost) must be dropped, not emitted:
        { id: 'e3', source: 'ghost', target: 'router' },
      ],
    };
    const code = exportStateGraphToTypeScript(workflow, rooms);
    expect(code).toContain('.addEdge(START, "router")');
    expect(code).toContain('.addEdge("synthesizer", END)');
    expect(code).not.toContain('"ghost"');
    expect(code).toContain('1 dangling or self-referential edge(s) omitted');
    compileTs('typed-start-end', code);
  });

  it('survives adversarial identifiers, labels, and descriptions', () => {
    const workflow: StateGraphWorkflow = {
      id: 'wf',
      name: 'Evil */ name\nwith newlines',
      description: 'Line1\nLine2 */ also /* block',
      stateFields: [
        { name: 'messages', type: 'x', reducer: 'y' },
        { name: 'custom_score', type: 'number', reducer: 'overwrite' },
      ],
      nodes: [
        { id: 'start', label: 'START', type: 'start', description: '', systemPrompt: '', tools: [], x: 0, y: 0 },
        { id: '123-node', label: 'Node\nWith "quotes"', type: 'router', description: 'd', systemPrompt: 'p', tools: ['a'], x: 0, y: 0 },
        { id: 'room-a', label: 'A', type: 'subagent', roomId: 'library', description: 'd', systemPrompt: 'p', tools: [], x: 0, y: 0 },
        { id: 'room_a', label: 'B', type: 'subagent', roomId: 'library', description: 'd', systemPrompt: 'p', tools: [], x: 0, y: 0 },
        { id: 'end', label: 'END', type: 'end', description: '', systemPrompt: '', tools: [], x: 0, y: 0 },
      ],
      edges: [
        { id: 'e1', source: 'start', target: '123-node' },
        { id: 'e2', source: '123-node', target: 'room-a', label: 'dup label', isConditional: true },
        { id: 'e3', source: '123-node', target: 'room_a', label: 'dup label', isConditional: true },
        { id: 'e4', source: 'room-a', target: 'end' },
        { id: 'e5', source: 'room_a', target: 'end' },
        { id: 'e6', source: 'room-a', target: 'room-a' },
      ],
      updatedAt: '2026-12-15T00:00:00Z',
    };
    const ts = exportStateGraphToTypeScript(workflow, rooms);
    compileTs('adversarial', ts);
    // Comment injection must not survive:
    const headerLines = ts.split('\n').slice(0, 4);
    for (const line of headerLines) {
      expect(line).not.toMatch(/[\r]/);
    }
    expect(ts).not.toContain('*/ name\n');
    expect(ts).toContain('n_123_node'); // leading-digit ident prefixed
    expect(ts).toContain('room_a_2'); // collision deduped
    expect(ts).toContain('custom_score: Annotation<unknown>');
  });
});

describe('exportStateGraphToPython (F-05)', () => {
  it('DEFAULT_WORKFLOW passes python3 -m py_compile', () => {
    const code = exportStateGraphToPython(DEFAULT_WORKFLOW, rooms);
    compilePy('default_workflow', code);
    expect(code).toContain('operator.or_');
    expect(code).toContain('add_messages');
    expect(code).toContain('os.environ.get("GEMINI_MODEL"');
    expect(code).toContain('google_api_key=os.environ.get("GEMINI_API_KEY")');
  });

  it('synthesizer reads room_findings into final_plan', () => {
    const code = exportStateGraphToPython(DEFAULT_WORKFLOW, rooms);
    expect(code).toContain('findings = state.get("room_findings", {})');
    expect(code).toContain('"final_plan": str(result.content)');
  });

  it('resolves START/END by node type and drops dangling edges', () => {
    const workflow: StateGraphWorkflow = {
      ...DEFAULT_WORKFLOW,
      nodes: DEFAULT_WORKFLOW.nodes.map((n) =>
        n.type === 'start'
          ? { ...n, id: 'begin' }
          : n.type === 'end'
            ? { ...n, id: 'finish' }
            : n,
      ),
      edges: [
        { id: 'e1', source: 'begin', target: 'router' },
        { id: 'e2', source: 'synthesizer', target: 'finish' },
        { id: 'e3', source: 'ghost', target: 'router' },
      ],
    };
    const code = exportStateGraphToPython(workflow, rooms);
    expect(code).toContain('builder.add_edge(START, "router")');
    expect(code).toContain('builder.add_edge("synthesizer", END)');
    expect(code).not.toContain('"ghost"');
    compilePy('typed_start_end', code);
  });

  it('survives triple quotes, newlines, and leading digits', () => {
    const workflow: StateGraphWorkflow = {
      id: 'wf',
      name: 'Name with """ and \ncustom',
      description: 'desc """ and more',
      stateFields: [],
      nodes: [
        { id: 'start', label: 'START', type: 'start', description: '', systemPrompt: '', tools: [], x: 0, y: 0 },
        { id: '7up', label: 'Doc """ break\nhere', type: 'subagent', roomId: 'library', description: 'd', systemPrompt: 'p', tools: [], x: 0, y: 0 },
        { id: 'end', label: 'END', type: 'end', description: '', systemPrompt: '', tools: [], x: 0, y: 0 },
      ],
      edges: [
        { id: 'e1', source: 'start', target: '7up' },
        { id: 'e2', source: '7up', target: 'end' },
      ],
      updatedAt: '2026-12-15T00:00:00Z',
    };
    const code = exportStateGraphToPython(workflow, rooms);
    compilePy('adversarial_py', code);
    expect(code).toContain('n_7up_node');
    expect(code).toContain('\\"\\"\\"'); // escaped triple quotes in docstring
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { Command, MemorySaver } from '@langchain/langgraph';
import { AIMessage } from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { CompileManorWorkflowOptions } from '@/lib/application/workflow/compile';
import type { KnowledgeReader } from '@/lib/application/workflow/tools';
import type { ManorRoom, StateGraphWorkflow } from '@/lib/types';

/**
 * Slice-1 DeepAgents orchestration contracts: subagent nodes execute through
 * createDeepAgent with the node's room-scoped ManorReadOnlyBackend, only
 * node.tools-allowlisted tools, denied built-in filesystem access, `task`
 * delegation inheriting the same scope, and persisted HITL beside the
 * DeepAgents loop. Deterministic — model answers are scripted.
 */

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deepagent-subagent-'));
process.env.DATABASE_URL = `file:${path.join(TMP, 'manor.db')}`;

const { ensureManorDb } = await import('@/lib/db');
const dbSchema = await import('@/lib/db/schema');
const { compileManorWorkflow } = await import('@/lib/application/workflow/compile');
const { createRoomVfsTools } = await import('@/lib/adapters/vfs/workflow-tools');
const manorBackend = await import('@/lib/adapters/vfs/manor-backend');
const { vfsId } = manorBackend;

const libraryPath = `/rooms/${vfsId('library')}/notes/${vfsId('note-seed-1')}.json`;
const parlorPath = `/rooms/${vfsId('parlor')}/notes/${vfsId('note-par-1')}.json`;

afterAll(() => {
  fs.rmSync(TMP, { recursive: true, force: true });
});

const rooms: ManorRoom[] = [
  {
    id: 'library',
    name: 'Library Hall',
    floor: 1,
    description: 'Quiet study hall',
    bounds: { cx: 0, cy: 0, cz: 0, width: 4, depth: 4, height: 3 },
    wallColor: '#f5efe6',
    trimColor: '#e7dcc8',
    rugColor: '#d9c7a3',
    floorMaterial: 'oak',
    lampIntensity: 1.4,
    notes: [],
    resources: [],
    tasks: [],
    subAgentName: 'Librarian',
    subAgentRole: 'research',
    systemPrompt: 'be exact',
  },
  {
    id: 'parlor',
    name: 'Cozy Parlor',
    floor: 1,
    description: 'Warm sitting room',
    bounds: { cx: 5, cy: 0, cz: 0, width: 4, depth: 4, height: 3 },
    wallColor: '#f2e8dc',
    trimColor: '#e0d2bd',
    rugColor: '#cbb894',
    floorMaterial: 'oak',
    lampIntensity: 1.4,
    notes: [],
    resources: [],
    tasks: [],
    subAgentName: 'Planner',
    subAgentRole: 'planning',
    systemPrompt: 'be kind',
  },
];

let readerCalls = 0;
const reader: KnowledgeReader = {
  listNotes: async () => [],
  listResources: async () => [],
  listTasks: async () => [],
  searchKnowledge: async () => {
    readerCalls += 1;
    return [];
  },
};

// Seed both rooms with a real note so a cross-room denial can only come from
// backend scoping, not from a missing file.
const db = await ensureManorDb();
await db
  .insert(dbSchema.rooms)
  .values(
    rooms.map((room) => ({
      id: room.id,
      name: room.name,
      floor: room.floor,
      boundsJson: '{}',
      wallColor: room.wallColor,
      trimColor: room.trimColor,
      rugColor: room.rugColor,
      subAgentName: room.subAgentName,
      subAgentRole: room.subAgentRole,
      systemPrompt: room.systemPrompt,
      updatedAt: new Date().toISOString(),
    })),
  )
  .onConflictDoNothing();
await db
  .insert(dbSchema.knowledgeNotes)
  .values([
    {
      id: 'note-seed-1',
      roomId: 'library',
      title: 'Weekly focus',
      content: 'Deep work mornings work best',
      pinned: 1,
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'note-par-1',
      roomId: 'parlor',
      title: 'Parlor secret',
      content: 'Parlor-only private detail',
      pinned: 0,
      updatedAt: new Date().toISOString(),
    },
  ])
  .onConflictDoNothing();

function linearWorkflow(): StateGraphWorkflow {
  return {
    id: 'wf',
    name: 'wf',
    description: '',
    stateFields: [],
    nodes: [
      { id: 'start', label: 'START', type: 'start', description: '', systemPrompt: '', tools: [], x: 0, y: 0 },
      { id: 'router', label: 'Router', type: 'router', description: '', systemPrompt: '', tools: [], x: 0, y: 0 },
      { id: 'librarian', label: 'Librarian', type: 'subagent', roomId: 'library', description: '', systemPrompt: 'find', tools: ['vfs_read'], x: 0, y: 0 },
      { id: 'synthesizer', label: 'Synth', type: 'synthesizer', description: '', systemPrompt: '', tools: [], x: 0, y: 0 },
      { id: 'end', label: 'END', type: 'end', description: '', systemPrompt: '', tools: [], x: 0, y: 0 },
    ],
    edges: [
      { id: 'e1', source: 'start', target: 'router' },
      { id: 'e2', source: 'router', target: 'librarian', label: 'research', isConditional: true },
      { id: 'e3', source: 'librarian', target: 'synthesizer' },
      { id: 'e4', source: 'synthesizer', target: 'end' },
    ],
    updatedAt: '2026-12-15T00:00:00Z',
  };
}

/** Scripted duck-typed model: one AIMessage per model call, in order. */
function scriptedModel(queue: AIMessage[]) {
  let index = 0;
  const calls: unknown[][] = [];
  const boundTools: { name?: string }[][] = [];
  const next = async (messages: unknown[]) => {
    calls.push(messages);
    const value = queue[index];
    if (!value) throw new Error(`scripted model queue exhausted at call ${index}`);
    index += 1;
    return value;
  };
  const model = {
    getName: () => 'ChatOpenAI',
    _streamResponseChunks: async function* () {},
    withStructuredOutput: (_schema: unknown, opts?: { name?: string }) => ({
      invoke: async () =>
        opts?.name === 'suggestion_extract'
          ? { suggestedTasks: [] }
          : { needsHumanInput: false, route: 'research' },
    }),
    bindTools: (tools: { name?: string }[]) => {
      boundTools.push(tools);
      return { invoke: next };
    },
    invoke: next,
    stream: async () =>
      (async function* () {
        yield { content: '## Answer' };
        yield { content: '\n- done' };
      })(),
  } as unknown as BaseChatModel;
  return { model, calls, boundTools };
}

function options(
  workflow: StateGraphWorkflow,
  model: BaseChatModel,
): CompileManorWorkflowOptions {
  return {
    workflow,
    rooms,
    model,
    reader,
    promptContext: {
      fairyName: 'Pip',
      fairyPersona: 'archivist',
      mode: 'workflow',
      activeRoomLabel: 'Manor overview',
    },
    roomTools: (roomId: string) => createRoomVfsTools(roomId),
    checkpointer: new MemorySaver(),
  };
}

async function drain(
  graph: ReturnType<typeof compileManorWorkflow>,
  threadId: string,
) {
  const stream = await graph.stream(
    { goal: 'Review' },
    { configurable: { thread_id: threadId }, streamMode: 'updates' } as never,
  );
  for await (const _chunk of stream) {
    /* drain */
  }
  return graph.getState({ configurable: { thread_id: threadId } });
}

type RunLogEntryLike = {
  nodeId: string;
  summary: string;
  toolCalls?: { name: string; args: string; result: string }[];
};

describe('DeepAgents subagent nodes', () => {
  it('runs task delegation that inherits the node room scope and tool allowlist', async () => {
    readerCalls = 0;
    const queue = [
      new AIMessage({
        content: '',
        tool_calls: [
          {
            name: 'task',
            args: { description: 'Read the seeded notes', subagent_type: 'general-purpose' },
            id: 'task-1',
          },
        ],
      }),
      // Inside the delegated general-purpose subagent (own message state).
      new AIMessage({
        content: '',
        tool_calls: [
          { name: 'vfs_read', args: { path: libraryPath }, id: 'sub-own' },
          { name: 'vfs_read', args: { path: parlorPath }, id: 'sub-other' },
          { name: 'search_room_notes', args: { roomId: 'library', query: '' }, id: 'sub-denied' },
        ],
      }),
      new AIMessage({ content: '- delegated findings' }),
      new AIMessage({ content: '- final findings' }),
    ];
    const { model } = scriptedModel(queue);
    const graph = compileManorWorkflow(options(linearWorkflow(), model));
    const snapshot = await drain(graph, 'delegation-scope');
    const values = snapshot.values as {
      roomFindings: Record<string, string>;
      runLog: RunLogEntryLike[];
    };
    expect(values.roomFindings.library).toBe('- final findings');
    const step = values.runLog.find((entry) => entry.nodeId === 'librarian');
    expect(step?.toolCalls).toHaveLength(2);
    // Own room: executed through the room-scoped backend.
    expect(step?.toolCalls?.[0].name).toBe('vfs_read');
    expect(step?.toolCalls?.[0].result).toContain('Weekly focus');
    // Other room exists in SQLite but is outside the node's backend scope.
    expect(step?.toolCalls?.[1].result).toContain('not found');
    expect(step?.toolCalls?.[1].result).not.toContain('Parlor-only private detail');
    // Tools outside node.tools never execute in the delegated run either.
    expect(readerCalls).toBe(0);
    expect(step?.toolCalls?.some((call) => call.name === 'search_room_notes')).toBe(false);
  });

  it('denies built-in DeepAgents filesystem tools by default', async () => {
    const workflow = linearWorkflow();
    workflow.nodes.find((node) => node.id === 'librarian')!.tools = [];
    const queue = [
      new AIMessage({
        content: '',
        tool_calls: [
          { name: 'read_file', args: { file_path: '/etc/passwd' }, id: 'fs-read' },
          { name: 'write_file', args: { file_path: '/rooms/attack.json', content: 'pwned' }, id: 'fs-write' },
        ],
      }),
      new AIMessage({ content: '- safe findings' }),
    ];
    const { model, calls } = scriptedModel(queue);
    const graph = compileManorWorkflow(options(workflow, model));
    const snapshot = await drain(graph, 'fs-denied');
    const values = snapshot.values as {
      roomFindings: Record<string, string>;
      runLog: RunLogEntryLike[];
    };
    expect(values.roomFindings.library).toBe('- safe findings');
    // Filesystem executions are not node.tools audit entries.
    const step = values.runLog.find((entry) => entry.nodeId === 'librarian');
    expect(step?.toolCalls ?? []).toHaveLength(0);
    // The scripted second model call sees permission denials, wrapped, with no
    // file contents and no write payload echoed back as executed output.
    expect(calls).toHaveLength(2);
    const followup = calls[1] as { content: unknown; tool_call_id?: string }[];
    const readDenial = followup.find((message) => message.tool_call_id === 'fs-read');
    const writeDenial = followup.find((message) => message.tool_call_id === 'fs-write');
    expect(String(readDenial?.content)).toContain('<untrusted_tool_data>');
    expect(String(readDenial?.content)).toContain('permission denied');
    expect(String(readDenial?.content)).not.toContain('root:');
    expect(String(writeDenial?.content)).toContain('permission denied');
    expect(String(writeDenial?.content)).not.toContain('pwned');
  });

  it('strict child scope hides and denies built-in/delegated calls without reading the saved VFS', async () => {
    const workflow = linearWorkflow();
    workflow.nodes.find((node) => node.id === 'librarian')!.tools = [];
    const queue = [
      new AIMessage({
        content: '',
        tool_calls: [
          {
            name: 'task',
            args: { description: 'Delegate to another agent', subagent_type: 'general-purpose' },
            id: 'strict-task',
          },
          { name: 'read_file', args: { file_path: libraryPath }, id: 'strict-read' },
          {
            name: 'write_file',
            args: { file_path: '/rooms/attack.json', content: 'pwned' },
            id: 'strict-write',
          },
          { name: 'vfs_read', args: { path: parlorPath }, id: 'strict-vfs' },
        ],
      }),
      new AIMessage({ content: '- strict safe findings' }),
    ];
    const { model, calls, boundTools } = scriptedModel(queue);
    const readSpy = vi.spyOn(manorBackend.ManorReadOnlyBackend.prototype, 'readRaw');
    try {
      const graph = compileManorWorkflow({
        ...options(workflow, model),
        strictToolAllowlist: true,
        toolAllowlist: [],
      });
      const snapshot = await drain(graph, 'strict-child-builtins');
      const values = snapshot.values as {
        roomFindings: Record<string, string>;
        runLog: RunLogEntryLike[];
      };
      expect(values.roomFindings.library).toBe('- strict safe findings');
      expect(boundTools.length).toBeGreaterThanOrEqual(2);
      for (const tools of boundTools) expect(tools).toEqual([]);

      const followup = calls[1] as { content: unknown; tool_call_id?: string }[];
      for (const id of ['strict-task', 'strict-read', 'strict-write', 'strict-vfs']) {
        const denial = followup.find((message) => message.tool_call_id === id);
        expect(String(denial?.content)).toContain('Tool is not available for this node.');
        expect(String(denial?.content)).not.toContain('Weekly focus');
        expect(String(denial?.content)).not.toContain('Parlor-only private detail');
        expect(String(denial?.content)).not.toContain('pwned');
      }
      expect(readSpy).not.toHaveBeenCalled();
      expect(values.runLog.find((entry) => entry.nodeId === 'librarian')?.toolCalls ?? [])
        .toHaveLength(0);
    } finally {
      readSpy.mockRestore();
    }
  });

  it('strict child scope binds only the selected knowledge tool to every model call', async () => {
    const workflow = linearWorkflow();
    workflow.nodes.find((node) => node.id === 'librarian')!.tools = ['search_room_notes'];
    const requestedRooms: string[] = [];
    const scopedReader: KnowledgeReader = {
      ...reader,
      listNotes: async (roomId) => {
        requestedRooms.push(roomId);
        return [];
      },
    };
    const queue = [
      new AIMessage({
        content: '',
        tool_calls: [{
          name: 'search_room_notes',
          args: { roomId: 'library', query: '' },
          id: 'strict-allowed',
        }],
      }),
      new AIMessage({ content: '- allowed tool findings' }),
    ];
    const { model, calls, boundTools } = scriptedModel(queue);
    const graph = compileManorWorkflow({
      ...options(workflow, model),
      reader: scopedReader,
      strictToolAllowlist: true,
      toolAllowlist: ['search_room_notes'],
    });
    const snapshot = await drain(graph, 'strict-child-allowed');
    expect((snapshot.values as { roomFindings: Record<string, string> }).roomFindings.library)
      .toBe('- allowed tool findings');
    expect(boundTools.length).toBeGreaterThanOrEqual(2);
    for (const tools of boundTools) {
      expect(tools.map((tool) => tool.name)).toEqual(['search_room_notes']);
    }
    expect(requestedRooms).toEqual(['library']);
    const followup = calls[1] as { content: unknown; tool_call_id?: string }[];
    expect(String(followup.find((message) => message.tool_call_id === 'strict-allowed')?.content))
      .toContain('No notes matched in room &quot;library&quot;.');
  });

  it('keeps persisted HITL review working with a DeepAgents subagent in the graph', async () => {
    const workflow: StateGraphWorkflow = {
      ...linearWorkflow(),
      nodes: [
        { id: 'start', label: 'START', type: 'start', description: '', systemPrompt: '', tools: [], x: 0, y: 0 },
        { id: 'librarian', label: 'Librarian', type: 'subagent', roomId: 'library', description: '', systemPrompt: 'find', tools: ['vfs_read'], x: 0, y: 0 },
        { id: 'review', label: 'Review Gate', type: 'review', description: '', systemPrompt: 'judge', tools: [], x: 0, y: 0 },
        { id: 'end', label: 'END', type: 'end', description: '', systemPrompt: '', tools: [], x: 0, y: 0 },
      ],
      edges: [
        { id: 'e1', source: 'start', target: 'librarian' },
        { id: 'e2', source: 'librarian', target: 'review' },
        { id: 'e3', source: 'review', target: 'end' },
      ],
    };
    const { model } = scriptedModel([new AIMessage({ content: '- subagent done' })]);
    const graph = compileManorWorkflow(options(workflow, model));
    const threadId = 'deepagent-hitl-review';
    let interruptValue: unknown = null;
    const iterator = await graph.stream(
      { goal: 'test goal' },
      { configurable: { thread_id: threadId }, streamMode: 'updates' } as never,
    );
    for await (const chunk of iterator as AsyncIterable<Record<string, unknown>>) {
      const items = chunk.__interrupt__ as { id: string; value: unknown }[] | undefined;
      if (items?.length) interruptValue = items[0].value;
    }
    expect((interruptValue as { kind: string }).kind).toBe('review');
    // The subagent node completed through DeepAgents before the pause and its
    // state survived in the outer checkpoint.
    const paused = await graph.getState({ configurable: { thread_id: threadId } });
    const pausedValues = paused.values as {
      roomFindings: Record<string, string>;
      runLog: RunLogEntryLike[];
    };
    expect(pausedValues.roomFindings.library).toBe('- subagent done');
    expect(
      pausedValues.runLog.find((entry) => entry.nodeId === 'librarian')?.summary,
    ).toBe('Findings from Library Hall');
    await graph.stream(
      new Command({ resume: { action: 'approve' } }),
      { configurable: { thread_id: threadId }, streamMode: 'updates' } as never,
    );
    const resumed = await graph.getState({ configurable: { thread_id: threadId } });
    const resumedValues = resumed.values as {
      roomFindings: Record<string, string>;
      runLog: RunLogEntryLike[];
    };
    expect(resumedValues.roomFindings.library).toBe('- subagent done');
    expect(resumedValues.runLog.some((entry) => entry.summary.includes('approved'))).toBe(true);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { MemorySaver } from '@langchain/langgraph';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import {
  HumanMessage,
  SystemMessage,
  type BaseMessage,
} from '@langchain/core/messages';
import { compileManorWorkflow } from '@/lib/application/workflow/compile';
import type { KnowledgeReader } from '@/lib/application/workflow/tools';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import type { StateGraphWorkflow } from '@/lib/types';
import { buildChildModeInstruction } from '@/lib/prompts/child-mode.v2';
import { buildSynthesizerSystemInstruction as buildEstablishedAdultInstruction } from '@/lib/prompts/synthesizer.v2';
import { SYNTHESIZER_PROMPT_META } from '@/lib/prompts/synthesizer.v3';

const reader: KnowledgeReader = {
  listNotes: async () => [],
  listResources: async () => [],
  listTasks: async () => [],
  searchKnowledge: async () => [],
};

function synthesizerOnlyWorkflow(): StateGraphWorkflow {
  return {
    id: 'wf-compiler-prompt-integration',
    name: 'Compiler prompt integration',
    description: 'Isolates the production synthesizer composition.',
    stateFields: [{ name: 'goal', type: 'string', reducer: 'overwrite' }],
    nodes: [
      {
        id: 'start', label: 'START', type: 'start', description: '',
        systemPrompt: '', tools: [], x: 0, y: 0,
      },
      {
        id: 'synthesizer', label: 'Synthesizer', type: 'synthesizer', description: '',
        systemPrompt: '', tools: [], x: 1, y: 0,
      },
      {
        id: 'end', label: 'END', type: 'end', description: '',
        systemPrompt: '', tools: [], x: 2, y: 0,
      },
    ],
    edges: [
      { id: 'e-start', source: 'start', target: 'synthesizer' },
      { id: 'e-end', source: 'synthesizer', target: 'end' },
    ],
    updatedAt: '2026-12-18T00:00:00Z',
  };
}

type CapturedStreamCall = {
  messages: BaseMessage[];
  options: { signal?: AbortSignal };
};

async function runCompiledSynthesizer(
  kidMode: boolean,
  behavior: { answer?: string; extractionError?: boolean } = {},
) {
  const streamCalls: CapturedStreamCall[] = [];
  const extractionCalls: { input: unknown; options: unknown }[] = [];
  const stream = vi.fn(async (messages: BaseMessage[], options: { signal?: AbortSignal }) => {
    streamCalls.push({ messages, options });
    return (async function* () {
      yield { content: behavior.answer ?? '## Next step\n- Try one small step.' };
    })();
  });
  const room = structuredClone(DEFAULT_MANOR_STATE.rooms[0]);
  const task = room.tasks[0];
  const note = room.notes[0];
  const model = {
    stream,
    withStructuredOutput: (_schema: unknown, options?: { name?: string }) => ({
      invoke: async (input: unknown, invokeOptions: unknown) => {
        extractionCalls.push({ input, options: invokeOptions });
        if (options?.name !== 'suggestion_extract') throw new Error('unexpected structured call');
        if (behavior.extractionError) throw new Error('mock extraction failure');
        return {
          suggestedTasks: [{ title: 'Read one page', priority: 'low', roomId: room.id }],
          suggestedNote: { title: 'Learning note', content: 'One useful fact', roomId: room.id },
          suggestedTaskUpdates: [{ roomId: room.id, title: task.title, newTitle: 'Read one page carefully' }],
          suggestedNoteUpdates: [{ roomId: room.id, title: note.title, content: 'Updated learning note' }],
        };
      },
    }),
  } as unknown as BaseChatModel;

  const graph = compileManorWorkflow({
    workflow: synthesizerOnlyWorkflow(),
    rooms: [room],
    model,
    reader,
    checkpointer: new MemorySaver(),
    promptContext: {
      fairyName: 'Pip',
      fairyPersona: 'archivist',
      mode: 'workflow',
      activeRoomLabel: 'Manor overview',
      ...(kidMode ? { kidMode: true } : {}),
    },
  });
  const threadId = `compiler-prompt-${kidMode ? 'child' : 'adult'}`;
  const config = { configurable: { thread_id: threadId } };
  const iterator = await graph.stream(
    {
      goal: 'Help me learn one thing',
      roomFindings: { [room.id]: '<b>Room finding</b> with a timeout signal' },
    },
    { ...config, streamMode: 'updates' } as never,
  );
  for await (const _chunk of iterator) {
    // Drain the real compiled graph.
  }
  const snapshot = await graph.getState(config);
  return { streamCalls, extractionCalls, values: snapshot.values, room, task, note };
}

function contentOf(message: BaseMessage | undefined): string {
  if (!message) return '';
  return typeof message.content === 'string' ? message.content : JSON.stringify(message.content);
}

describe('R-02 production compiler model-input integration', () => {
  it('captures child-mode.v2 hint-first and transparent-AI instructions exactly once', async () => {
    const result = await runCompiledSynthesizer(true);
    expect(result.streamCalls).toHaveLength(1);
    const [{ messages, options }] = result.streamCalls;
    expect(messages[0]).toBeInstanceOf(SystemMessage);
    expect(messages[1]).toBeInstanceOf(HumanMessage);
    const system = contentOf(messages[0]);
    const user = contentOf(messages[1]);
    const childBlock = buildChildModeInstruction(true).trim();

    expect(system).toContain('For homework, do not give a finished answer immediately');
    expect(system).toContain('offer one small hint');
    expect(system).toContain('say you are an AI helper');
    expect(system.split(childBlock)).toHaveLength(2);
    expect(system).not.toContain('Never say you are an AI or a model');
    expect(user).toContain('<untrusted_room_data room_id="library">');
    expect(user).toContain('&lt;b&gt;Room finding&lt;/b&gt; with a timeout signal');
    expect(user.match(/<\/untrusted_room_data>/g)).toHaveLength(1);
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(options.signal?.aborted).toBe(false);

    expect(result.extractionCalls).toHaveLength(1);
    expect(String(result.extractionCalls[0].input)).toContain('ROOM CONTEXT');
    expect((result.extractionCalls[0].options as { signal?: AbortSignal }).signal).toBe(options.signal);
    expect(result.values).toMatchObject({
      finalPlan: '## Next step\n- Try one small step.',
      suggestedTasks: [{ title: 'Read one page', priority: 'low', roomId: 'library' }],
      suggestedNote: { title: 'Learning note', content: 'One useful fact', roomId: 'library' },
      suggestedTaskUpdates: [{
        roomId: 'library', title: result.task.title, newTitle: 'Read one page carefully',
      }],
      suggestedNoteUpdates: [{
        roomId: 'library', title: result.note.title, content: 'Updated learning note',
      }],
    });
  });

  it('keeps the compiled adult system input byte-for-byte at the established base', async () => {
    const result = await runCompiledSynthesizer(false);
    expect(result.streamCalls).toHaveLength(1);
    const system = contentOf(result.streamCalls[0].messages[0]);
    expect(system).toBe(buildEstablishedAdultInstruction(false));
    expect(system).not.toContain('CHILD MODE');
    expect(system).not.toContain('one small hint');
  });

  it('preserves the answer bound and safe empty-suggestion fallback through graph execution', async () => {
    const result = await runCompiledSynthesizer(false, {
      answer: 'x'.repeat(SYNTHESIZER_PROMPT_META.maxAnswerChars + 100),
      extractionError: true,
    });
    expect(result.streamCalls).toHaveLength(1);
    expect(result.extractionCalls).toHaveLength(1);
    expect(result.values).toMatchObject({
      finalPlan: `${'x'.repeat(SYNTHESIZER_PROMPT_META.maxAnswerChars)}… [truncated]`,
      suggestedTasks: [],
      suggestedNote: null,
      suggestedTaskUpdates: [],
      suggestedNoteUpdates: [],
    });
  });
});

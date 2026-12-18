import { describe, expect, it } from 'vitest';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import {
  CHILD_DEFAULT_ROOM_ID,
  CHILD_ROOM_IDS,
  CHILD_SCOPE_VERSION,
} from '@/lib/application/child-scope-contract';
import {
  CHILD_TOOL_ALLOWLIST,
  ChildScopeError,
  createChildScope,
} from '@/lib/application/workflow/child-scope';
import { childAgentRequestPayloadSchema } from '@/lib/application/dto/schemas';
import { projectChildNodeStart } from '@/lib/application/child-event-projection';
import { createChildDefaultState } from '@/lib/application/child-default-state';
import type { WorkflowEvent } from '@/lib/application/workflow/state';

const validResume = {
  threadId: '123e4567-e89b-42d3-a456-426614174000',
  resume: { kind: 'supervisor', reply: 'Choose the reading activity' },
};

describe('child request DTO authority boundary', () => {
  it('accepts only a goal, an optional shipped room, and the bounded image shape for fresh chat', () => {
    for (const roomId of CHILD_ROOM_IDS) {
      expect(childAgentRequestPayloadSchema.safeParse({ goal: 'Tell me a fact', roomId }).success).toBe(true);
    }
    expect(childAgentRequestPayloadSchema.parse({ goal: 'Tell me a fact' })).toEqual({ goal: 'Tell me a fact' });
    expect(CHILD_DEFAULT_ROOM_ID).toBe('atelier');
    expect(childAgentRequestPayloadSchema.safeParse({
      goal: 'Describe this', image: null,
    }).success).toBe(true);
    expect(childAgentRequestPayloadSchema.safeParse({
      goal: 'Describe this',
      image: { dataUrl: 'data:image/png;base64,aGVsbG8=', name: 'drawing.png' },
    }).success).toBe(true);
  });

  it.each([
    ['observatory room', { goal: 'x', roomId: 'observatory' }],
    ['saved/custom room', { goal: 'x', roomId: 'annex-private' }],
    ['unknown room', { goal: 'x', roomId: 'unknown' }],
    ['null room', { goal: 'x', roomId: null }],
    ['client rooms', { goal: 'x', rooms: structuredClone(DEFAULT_MANOR_STATE.rooms) }],
    ['client workflow', { goal: 'x', workflow: structuredClone(DEFAULT_MANOR_STATE.workflow) }],
    ['client fairy', { goal: 'x', fairy: structuredClone(DEFAULT_MANOR_STATE.fairy) }],
    ['kidMode escalation', { goal: 'x', kidMode: false }],
    ['adult active room', { goal: 'x', activeRoomId: 'library' }],
    ['profile read consent', { goal: 'x', allowConfirmedProfile: true }],
    ['profile proposal consent', { goal: 'x', allowProfileProposals: true }],
    ['consent flag', { goal: 'x', consent: true }],
    ['permissions', { goal: 'x', permissions: ['profile:read'] }],
    ['history', { goal: 'x', chatHistory: [{ role: 'user', content: 'private' }] }],
    ['client fresh thread', { goal: 'x', threadId: crypto.randomUUID() }],
    ['adult mode', { goal: 'x', mode: 'workflow' }],
    ['HITL context', { goal: 'x', hitlContext: { questionTitle: 'private' } }],
    ['blank goal', { goal: '   ' }],
    ['missing goal', { roomId: 'library' }],
    ['unknown top-level key', { goal: 'x', futureAuthority: true }],
    ['unknown image key', { goal: 'x', image: { dataUrl: 'data:image/png;base64,aGVsbG8=', name: 'x.png', caption: 'private' } }],
    ['unsafe image transport', { goal: 'x', image: { dataUrl: 'https://example.test/private.png', name: 'x.png' } }],
  ])('rejects %s', (_name, payload) => {
    expect(childAgentRequestPayloadSchema.safeParse(payload).success).toBe(false);
  });

  it('accepts only same-thread supervisor resume fields and rejects permission escalation', () => {
    expect(childAgentRequestPayloadSchema.safeParse(validResume).success).toBe(true);
    expect(childAgentRequestPayloadSchema.safeParse({
      threadId: validResume.threadId,
      resume: { kind: 'supervisor', selectedOption: 'reading' },
    }).success).toBe(true);

    for (const payload of [
      { ...validResume, roomId: 'library' },
      { ...validResume, goal: 'new goal' },
      { ...validResume, rooms: [] },
      { ...validResume, workflow: {} },
      { ...validResume, kidMode: false },
      { ...validResume, allowConfirmedProfile: true },
      { ...validResume, allowProfileProposals: true },
      { ...validResume, resume: { kind: 'review', action: 'approve' } },
      { ...validResume, resume: { kind: 'supervisor', action: 'approve' } },
      { ...validResume, resume: { kind: 'supervisor', note: 'new permission' } },
      { ...validResume, resume: { kind: 'supervisor' } },
      { ...validResume, threadId: 'client-selected-thread' },
      { threadId: validResume.threadId },
    ]) {
      expect(childAgentRequestPayloadSchema.safeParse(payload).success).toBe(false);
    }
  });
});

describe('server-derived child scope', () => {
  it('uses exactly the four approved default rooms and four read/router tools', () => {
    expect(CHILD_ROOM_IDS).toEqual(['library', 'parlor', 'turret', 'atelier']);
    expect(CHILD_TOOL_ALLOWLIST).toEqual([
      'route_classifier',
      'search_room_notes',
      'read_resources',
      'list_tasks',
    ]);
    for (const roomId of CHILD_ROOM_IDS) {
      const scope = createChildScope(roomId);
      expect(scope.roomId).toBe(roomId);
      expect(scope.rooms).toHaveLength(1);
      expect(scope.rooms[0].id).toBe(roomId);
      expect(scope.rooms[0].hidden).not.toBe(true);
      expect(scope.rooms[0].isCustom).not.toBe(true);
      expect(scope.toolAllowlist).toEqual(CHILD_TOOL_ALLOWLIST);
      expect(scope.scopeVersion).toBe(CHILD_SCOPE_VERSION);
      expect(scope.fingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(scope.rooms[0]).toEqual(DEFAULT_MANOR_STATE.rooms.find((room) => room.id === roomId));
      expect(scope.rooms[0]).not.toBe(DEFAULT_MANOR_STATE.rooms.find((room) => room.id === roomId));
    }
    expect(createChildScope().roomId).toBe(CHILD_DEFAULT_ROOM_ID);
    expect(createChildScope('library').fingerprint).toBe(createChildScope('library').fingerprint);
    expect(createChildScope('library').fingerprint).not.toBe(createChildScope('parlor').fingerprint);
  });

  it.each(['observatory', 'annex-private', 'unknown', '', '../library'])(
    'rejects out-of-scope room %s',
    (roomId) => {
      expect(() => createChildScope(roomId)).toThrow(ChildScopeError);
    },
  );

  it('builds one fixed start → router → room → synthesizer → end graph without review or mutations', () => {
    const scope = createChildScope('library');
    expect(scope.workflow.nodes.map((node) => node.type)).toEqual([
      'start', 'router', 'subagent', 'synthesizer', 'end',
    ]);
    expect(scope.workflow.nodes.filter((node) => node.type === 'subagent')).toHaveLength(1);
    expect(scope.workflow.nodes.find((node) => node.type === 'subagent')?.roomId).toBe('library');
    expect(scope.workflow.nodes.some((node) => node.type === 'review' || node.type === 'tool')).toBe(false);
    expect(scope.workflow.edges.map((edge) => [edge.source, edge.target])).toEqual([
      ['start', 'router'],
      ['router', 'child-room'],
      ['child-room', 'synthesizer'],
      ['synthesizer', 'end'],
    ]);
    for (const node of scope.workflow.nodes) {
      for (const tool of node.tools) expect(CHILD_TOOL_ALLOWLIST).toContain(tool);
    }
    expect(JSON.stringify(scope.workflow)).not.toContain('observatory');
    expect(JSON.stringify(scope.workflow)).not.toContain('profile');
  });

  it('clones shipped room content and confines every reader port to the selected room', async () => {
    const scope = createChildScope('library');
    const originalTitle = scope.room.notes[0]?.title;
    const first = await scope.reader.listNotes('library');
    if (first[0]) first[0].title = 'browser-mutated title';
    const second = await scope.reader.listNotes('library');
    expect(second[0]?.title).toBe(originalTitle);
    expect(second[0]?.title).not.toBe('browser-mutated title');

    await expect(scope.reader.listNotes('parlor')).rejects.toThrow(ChildScopeError);
    await expect(scope.reader.listResources('observatory')).rejects.toThrow(ChildScopeError);
    await expect(scope.reader.listTasks('annex-private')).rejects.toThrow(ChildScopeError);
    const hits = await scope.reader.searchKnowledge('', 100);
    expect(hits.length).toBeLessThanOrEqual(6);
    expect(hits.every((hit) => hit.roomId === 'library')).toBe(true);

    scope.room.notes.length = 0;
    expect((await scope.reader.listNotes('library')).length).toBeGreaterThan(0);
    expect(DEFAULT_MANOR_STATE.rooms.find((room) => room.id === 'library')?.notes.length).toBeGreaterThan(0);
  });
});

describe('child browser and SSE projections', () => {
  it('starts with only visible default rooms/items and no saved revision, chat, or custom avatar', () => {
    const fresh = createChildDefaultState();
    expect(fresh.rooms.map((room) => room.id)).toEqual(CHILD_ROOM_IDS);
    expect(fresh.rooms.every((room) => !room.hidden && !room.isCustom)).toBe(true);
    expect(fresh.items.length).toBeGreaterThan(0);
    expect(fresh.items.every((item) => CHILD_ROOM_IDS.includes(item.roomId as typeof CHILD_ROOM_IDS[number]))).toBe(true);
    expect(JSON.stringify({ rooms: fresh.rooms, items: fresh.items })).not.toContain('observatory');
    expect(fresh.enableFloor3).toBe(false);
    expect(fresh.chatHistory).toEqual([]);
    expect(fresh.fairy.customGlbName).toBeNull();
    expect(fresh.revision).toBeUndefined();

    fresh.rooms[0].name = 'Mutated child copy';
    expect(createChildDefaultState().rooms[0].name).not.toBe('Mutated child copy');
  });

  it('projects only fixed node progress fields and rejects unknown or cross-room events', () => {
    const scope = createChildScope('library');
    const start: WorkflowEvent = {
      type: 'node_start',
      nodeId: 'child-room',
      nodeLabel: 'Internal label',
      nodeType: 'subagent',
      roomId: 'library',
      ts: 123,
    };
    expect(projectChildNodeStart(Object.assign(start, { summary: 'internal' }), scope))
      .toEqual({ nodeId: 'child-room', roomId: 'library', ts: 123 });

    const rejected: WorkflowEvent[] = [
      { ...start, nodeId: 'observatory' },
      { ...start, roomId: 'observatory' },
      { ...start, nodeType: 'router' },
      { ...start, ts: Number.NaN },
      { type: 'node_start', nodeId: 'start', nodeLabel: 'START', nodeType: 'start', roomId: 'library', ts: 123 },
      { type: 'token', text: 'partial', ts: 123 },
    ];
    for (const event of rejected) expect(projectChildNodeStart(event, scope)).toBeNull();
  });
});

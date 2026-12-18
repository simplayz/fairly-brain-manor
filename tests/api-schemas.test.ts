import { describe, expect, it } from 'vitest';
import {
  agentRequestPayloadSchema,
  manorStatePayloadSchema,
  MAX_CHAT_MESSAGES,
  MAX_ROOMS,
  resetActionSchema,
} from '@/lib/application/dto/schemas';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';

const validWorkflow = {
  ...DEFAULT_MANOR_STATE.workflow,
  id: 'wf-1',
  name: 'Test Workflow',
  description: 'd',
  stateFields: [],
  nodes: [{ ...DEFAULT_MANOR_STATE.workflow.nodes[0], id: 'n1' }],
  edges: [],
  updatedAt: '2026-12-15T00:00:00Z',
};

const validFairy = {
  ...DEFAULT_MANOR_STATE.fairy,
  name: 'Fern',
  persona: 'helper',
};
const validRoom = {
  ...DEFAULT_MANOR_STATE.rooms[0],
  id: 'library',
  name: 'Library Hall',
};

const validManorPayload = {
  version: 6,
  manorName: 'Test Manor',
  themeId: 'twilight',
  enableFloor3: false,
  rooms: [validRoom],
  items: [{
    ...DEFAULT_MANOR_STATE.items[0],
    id: 'item-1',
    roomId: 'library',
    linkedNoteId: undefined,
  }],
  fairy: validFairy,
  workflow: validWorkflow,
  chatHistory: [{
    id: 'm1',
    role: 'assistant' as const,
    content: 'hi',
    timestamp: '2026-12-15T00:00:00Z',
  }],
};

describe('manorStatePayloadSchema', () => {
  it('accepts a valid full payload', () => {
    expect(manorStatePayloadSchema.safeParse(validManorPayload).success).toBe(true);
  });

  it('rejects a payload without rooms', () => {
    const { rooms: _rooms, ...rest } = validManorPayload;
    expect(manorStatePayloadSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects malformed JSON roots (null/undefined)', () => {
    expect(manorStatePayloadSchema.safeParse(null).success).toBe(false);
    expect(manorStatePayloadSchema.safeParse(undefined).success).toBe(false);
  });

  it('rejects more rooms than the bound', () => {
    const rooms = Array.from({ length: MAX_ROOMS + 1 }, (_, i) => ({
      id: `r${i}`,
      name: `Room ${i}`,
    }));
    expect(
      manorStatePayloadSchema.safeParse({ ...validManorPayload, rooms }).success,
    ).toBe(false);
  });

  it('rejects chat entries with an invalid role', () => {
    const payload = {
      ...validManorPayload,
      chatHistory: [{ id: 'm1', role: 'system', content: 'x' }],
    };
    expect(manorStatePayloadSchema.safeParse(payload).success).toBe(false);
  });

  it('rejects more chat messages than the bound', () => {
    const chatHistory = Array.from({ length: MAX_CHAT_MESSAGES + 1 }, (_, i) => ({
      id: `m${i}`,
      role: 'user' as const,
      content: 'x',
    }));
    expect(
      manorStatePayloadSchema.safeParse({ ...validManorPayload, chatHistory })
        .success,
    ).toBe(false);
  });
});

describe('agentRequestPayloadSchema', () => {
  const validAgentPayload = {
    goal: 'Plan my week',
    fairy: validFairy,
    rooms: [validRoom],
    workflow: validWorkflow,
    mode: 'intake',
  };

  it('accepts a valid payload', () => {
    expect(agentRequestPayloadSchema.safeParse(validAgentPayload).success).toBe(
      true,
    );
  });

  it('rejects an empty goal', () => {
    expect(
      agentRequestPayloadSchema.safeParse({ ...validAgentPayload, goal: '' })
        .success,
    ).toBe(false);
  });

  it('rejects a whitespace-only goal', () => {
    expect(
      agentRequestPayloadSchema.safeParse({ ...validAgentPayload, goal: '   ' })
        .success,
    ).toBe(false);
  });

  it('rejects an unknown mode', () => {
    expect(
      agentRequestPayloadSchema.safeParse({ ...validAgentPayload, mode: 'root' })
        .success,
    ).toBe(false);
  });

  it('rejects a payload without rooms', () => {
    const { rooms: _rooms, ...rest } = validAgentPayload;
    expect(agentRequestPayloadSchema.safeParse(rest).success).toBe(false);
  });

  it('accepts a hitl_reply with hitlContext', () => {
    expect(
      agentRequestPayloadSchema.safeParse({
        ...validAgentPayload,
        mode: 'hitl_reply',
        hitlContext: { questionTitle: 'Confirm focus', userReply: 'planning' },
      }).success,
    ).toBe(true);
  });
});

describe('resetActionSchema', () => {
  it('accepts { action: reset }', () => {
    expect(resetActionSchema.safeParse({ action: 'reset' }).success).toBe(true);
  });
  it('rejects unknown actions and keys', () => {
    expect(resetActionSchema.safeParse({ action: 'wipe' }).success).toBe(false);
    expect(resetActionSchema.safeParse({ action: 'reset', futureField: true }).success).toBe(false);
  });
});

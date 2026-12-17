import { describe, expect, it } from 'vitest';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import { buildPlanningDraft, MAX_PLANNING_CHOICES, MAX_PLANNING_ITEMS, planningItems } from '@/lib/application/planning/guided-draft';

describe('guided planning draft', () => {
  it('uses only selected saved room items and creates no changes', () => {
    const rooms = structuredClone(DEFAULT_MANOR_STATE.rooms);
    const before = structuredClone(rooms);
    const room = rooms[0];
    room.notes.push({ id: 'test-note', title: 'Selected', content: 'Facts for my plan', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00Z' });
    room.notes.push({ id: 'other-note', title: 'Unselected', content: 'Secret unselected fact', tags: [], pinned: false, updatedAt: '2026-12-16T00:00:00Z' });
    const snapshot = structuredClone(rooms);
    const selected = planningItems(rooms).filter((item) => item.title === 'Selected');
    const result = buildPlanningDraft('Launch a project', 'Next month', selected)!;
    expect(result).toContain('Facts for my plan');
    expect(result).not.toContain('Secret unselected fact');
    expect(result).toContain('Separate known facts from assumptions');
    expect(result).toContain('Do not make changes without my approval');
    expect(rooms).toEqual(snapshot);
    expect(before[0].notes).not.toContainEqual(room.notes.at(-1));
  });

  it('bounds excerpts even with hostile JSON escaping and refuses invalid requests', () => {
    const item = { key: 'x', kind: 'note' as const, room: '\u0000'.repeat(10000), title: '\\'.repeat(10000), detail: '\u0000'.repeat(10000) };
    const result = buildPlanningDraft('g'.repeat(500), 't'.repeat(100), Array(MAX_PLANNING_ITEMS).fill(item))!;
    expect(result.length).toBeLessThanOrEqual(4000);
    expect(result).toContain('[truncated]');
    expect(buildPlanningDraft(' ', '', [])).toBeNull();
    expect(buildPlanningDraft('g'.repeat(501), '', [])).toBeNull();
    expect(buildPlanningDraft('goal', 't'.repeat(101), [])).toBeNull();
    expect(buildPlanningDraft('goal', '', Array(MAX_PLANNING_ITEMS + 1).fill(item))).toBeNull();
    expect(buildPlanningDraft('goal', '', [])).toContain('Timeframe: Not specified');
  });

  it('limits selectable items and distinguishes rooms and types even when IDs match', () => {
    const rooms = structuredClone(DEFAULT_MANOR_STATE.rooms);
    rooms[0].tasks = Array.from({ length: MAX_PLANNING_CHOICES + 1 }, (_, i) => ({ id: String(i), title: `task ${i}`, priority: 'low' as const, completed: false }));
    expect(planningItems(rooms)).toHaveLength(MAX_PLANNING_CHOICES);
    rooms[0].tasks = [{ id: 'same', title: 'Task', priority: 'high', completed: false }];
    rooms[0].notes = [{ id: 'same', title: 'Note', content: 'x', tags: [], pinned: false, updatedAt: '' }];
    rooms[1].tasks = [{ id: 'same', title: 'Task', priority: 'high', completed: false }];
    const keys = planningItems(rooms).filter((item) => item.key.includes('same')).map((item) => item.key);
    expect(new Set(keys).size).toBe(3);
  });
});

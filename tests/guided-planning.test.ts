import { describe, expect, it } from 'vitest';
import { DEFAULT_MANOR_STATE } from '@/lib/default-data';
import { buildPlanningDraft, buildReflectionDraft, MAX_PLANNING_CHOICES, MAX_PLANNING_DRAFT_CHARS, MAX_PLANNING_ITEMS, planningItems, planningPage, selectedPlanningItems } from '@/lib/application/planning/guided-draft';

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
    expect(result).toContain('Suggest a small next step, a way to review progress, and a follow-up question');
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

  it('keeps worst-case legitimate drafts inside the shared composer bound', () => {
    expect(MAX_PLANNING_DRAFT_CHARS).toBe(4000);
    const item = { key: 'x', kind: 'note' as const, room: 'q'.repeat(1000), title: '\\'.repeat(1000), detail: 'q'.repeat(1000) };
    const plan = buildPlanningDraft('g'.repeat(500), 't'.repeat(100), Array(MAX_PLANNING_ITEMS).fill(item));
    expect(plan).not.toBeNull();
    expect(plan!.length).toBeLessThanOrEqual(MAX_PLANNING_DRAFT_CHARS);
    const reflection = buildReflectionDraft('g'.repeat(500), 'p'.repeat(350), 'o'.repeat(350), 't'.repeat(100), Array(MAX_PLANNING_ITEMS).fill(item));
    expect(reflection).not.toBeNull();
    expect(reflection!.length).toBeLessThanOrEqual(MAX_PLANNING_DRAFT_CHARS);
  });

  it('pages all rooms, resolves selections across pages and detects missing keys', () => {
    const rooms = structuredClone(DEFAULT_MANOR_STATE.rooms);
    rooms[0].tasks = Array.from({ length: MAX_PLANNING_CHOICES }, (_, i) => ({ id: `page-${i}`, title: `task ${i}`, priority: 'low' as const, completed: false }));
    rooms[0].notes = [];
    rooms[1].notes = [{ id: 'later', title: 'Later room', content: 'selected later fact', tags: [], pinned: false, updatedAt: '' }];
    rooms[1].tasks = [];
    const first = planningPage(rooms, 0);
    const second = planningPage(rooms, 1);
    expect(first.items).toHaveLength(100);
    expect(first.hasMore).toBe(true);
    const later = second.items.find((item) => item.title === 'Later room')!;
    expect(later).toBeDefined();
    const keys = [later.key, first.items[0].key];
    expect(selectedPlanningItems(rooms, keys).map((item) => item.key)).toEqual(keys);
    const draft = buildPlanningDraft('goal', '', selectedPlanningItems(rooms, keys))!;
    expect(draft).toContain('selected later fact');
    expect(draft).toContain('task 0');
    expect(draft).not.toContain('task 1"');
    rooms[1].notes = [];
    expect(selectedPlanningItems(rooms, keys)).toHaveLength(1);
    expect(planningPage(rooms, -1)).toEqual(planningPage(rooms, 0));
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


describe('guided reflection draft', () => {
  it('uses reported progress, obstacles and selected context without scheduling', () => {
    const items = [{ key: 'selected', room: 'Library', kind: 'note' as const, title: 'Plan', detail: 'Approved excerpt' }];
    const copy = structuredClone(items);
    const draft = buildReflectionDraft('Finish project', 'Outline complete', 'Need feedback', 'Next Friday', items)!;
    expect(draft).toContain('Goal: Finish project');
    expect(draft).toContain('Reported progress: Outline complete');
    expect(draft).toContain('Reported obstacles: Need feedback');
    expect(draft).toContain('Preferred check-in timeframe: Next Friday');
    expect(draft).toContain('Approved excerpt');
    expect(draft).toContain('Summarize what I reported, suggest one manageable adjustment and a follow-up question');
    expect(draft).toContain('Do not make changes or claim to schedule a reminder');
    expect(items).toEqual(copy);
  });

  it('requires a goal and at least one report, and enforces input and output bounds', () => {
    expect(buildReflectionDraft('', 'progress', '', '', [])).toBeNull();
    expect(buildReflectionDraft('goal', ' ', '', '', [])).toBeNull();
    expect(buildReflectionDraft('g'.repeat(501), 'x', '', '', [])).toBeNull();
    expect(buildReflectionDraft('goal', 'p'.repeat(351), '', '', [])).toBeNull();
    expect(buildReflectionDraft('goal', '', 'o'.repeat(351), '', [])).toBeNull();
    expect(buildReflectionDraft('goal', 'x', '', 't'.repeat(101), [])).toBeNull();
    const item = { key: 'x', room: '\u0000'.repeat(1000), kind: 'note' as const, title: '\\'.repeat(1000), detail: '\u0000'.repeat(1000) };
    expect(buildReflectionDraft('goal', 'x', '', '', Array(7).fill(item))).toBeNull();
    const draft = buildReflectionDraft('g'.repeat(500), 'p'.repeat(350), 'o'.repeat(350), 't'.repeat(100), Array(6).fill(item))!;
    expect(draft.length).toBeLessThanOrEqual(4000);
    expect(draft).toContain('[truncated]');
    expect(buildReflectionDraft('goal', '', 'blocked', '', [])).toContain('Reported progress: Not provided.');
    expect(buildReflectionDraft('goal', 'started', '', '', [])).toContain('Reported obstacles: Not provided.');
  });
});

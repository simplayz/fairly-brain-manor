import { describe, expect, it } from 'vitest';
import {
  parseWorkflowImport,
  workflowImportSchema,
} from '@/lib/application/dto/schemas';
import { DEFAULT_WORKFLOW } from '@/lib/default-data';

/**
 * F-11 — WorkflowDrawer JSON import validation. The old handler ignored
 * parse errors and skipped validation: an unknown node.type crashed
 * `NODE_COLORS[node.type]`, and missing name/description/stateFields broke
 * SQLite NOT NULL inserts. `parseWorkflowImport` must reject every such
 * file with a human-readable inline error and never throw.
 */

const baseWorkflow = () => structuredClone(DEFAULT_WORKFLOW);

describe('F-11 workflow import validation', () => {
  it('accepts the default workflow, bare or wrapped in an export envelope', () => {
    const bare = parseWorkflowImport(JSON.stringify(baseWorkflow()));
    expect(bare.ok).toBe(true);

    const wrapped = parseWorkflowImport(
      JSON.stringify({
        schema: 'langgraph.stategraph/v1',
        exportedAt: new Date().toISOString(),
        workflow: baseWorkflow(),
        rooms: [],
      }),
    );
    expect(wrapped.ok).toBe(true);
    if (wrapped.ok) expect(wrapped.workflow.id).toBe(DEFAULT_WORKFLOW.id);
  });

  it('rejects malformed JSON with an inline error instead of throwing', () => {
    const result = parseWorkflowImport('{not json');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('not valid JSON');
  });

  it('rejects an unknown node.type (the NODE_COLORS crash) with its path', () => {
    const wf = baseWorkflow();
    (wf.nodes[1] as { type: string }).type = 'warp_drive';
    const result = parseWorkflowImport(JSON.stringify(wf));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('nodes.1.type');
      expect(result.error).toContain('Import failed');
    }
  });

  it('rejects missing name / description / stateFields (NOT NULL fields)', () => {
    for (const key of ['name', 'description', 'stateFields'] as const) {
      const wf = baseWorkflow() as unknown as Record<string, unknown>;
      delete wf[key];
      const result = parseWorkflowImport(JSON.stringify(wf));
      expect(result.ok, `missing ${key} must fail`).toBe(false);
      if (!result.ok) expect(result.error).toContain(key);
    }
  });

  it('rejects a node missing description or tools', () => {
    const wf = baseWorkflow();
    delete (wf.nodes[1] as { description?: string }).description;
    const result = parseWorkflowImport(JSON.stringify(wf));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('nodes.1.description');
  });

  it('rejects edges that point at nonexistent nodes', () => {
    const wf = baseWorkflow();
    wf.edges.push({
      id: 'edge_bogus',
      source: 'start',
      target: 'ghost_node',
    });
    const result = parseWorkflowImport(JSON.stringify(wf));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('ghost_node');
  });

  it('rejects duplicate node ids and all-end graphs', () => {
    const dup = baseWorkflow();
    dup.nodes[1].id = dup.nodes[0].id;
    const dupResult = parseWorkflowImport(JSON.stringify(dup));
    expect(dupResult.ok).toBe(false);
    if (!dupResult.ok) expect(dupResult.error).toContain('duplicate node id');

    const allEnd = baseWorkflow();
    for (const n of allEnd.nodes) n.type = 'end';
    const endResult = parseWorkflowImport(JSON.stringify(allEnd));
    expect(endResult.ok).toBe(false);
    if (!endResult.ok) expect(endResult.error).toContain('no executable');
  });

  it('locks the node type enum to GraphNodeType values', () => {
    // Guards the start/end bookends the type selector must preserve.
    const parsed = workflowImportSchema.safeParse(baseWorkflow());
    expect(parsed.success).toBe(true);
    expect(
      workflowImportSchema.safeParse({
        ...baseWorkflow(),
        nodes: [{ ...baseWorkflow().nodes[0], type: 'startish' }],
      }).success,
    ).toBe(false);
  });
});

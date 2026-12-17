import { z } from 'zod';

/** Untrusted JSON is data only. No positions, component types, styles or actions. */
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/);
const label = z.string().trim().min(1).max(120);
const graphSchema = z.strictObject({
  nodes: z.array(z.strictObject({ id, label })).min(1).max(40),
  edges: z.array(z.strictObject({ source: id, target: id, label: label.optional() })).max(80),
});
export type SafeGraph = z.infer<typeof graphSchema>;

export function parseSafeGraph(source: string): SafeGraph | null {
  if (!source || source.length > 16_000) return null;
  try {
    const parsed = graphSchema.safeParse(JSON.parse(source));
    if (!parsed.success) return null;
    const nodeIds = new Set(parsed.data.nodes.map((node) => node.id));
    if (nodeIds.size !== parsed.data.nodes.length) return null;
    if (parsed.data.edges.some((edge) => !nodeIds.has(edge.source) || !nodeIds.has(edge.target))) return null;
    return parsed.data;
  } catch { return null; }
}

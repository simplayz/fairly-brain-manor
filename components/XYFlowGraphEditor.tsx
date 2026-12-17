'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { parseSafeGraph, type SafeGraph } from '@/lib/xyflow-data';

const XYFlowCanvas = dynamic(() => import('./XYFlowCanvas'), { ssr: false, loading: () => <p>Loading graph…</p> });

const NODE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const MAX_NODES = 40;
const MAX_EDGES = 80;
const MAX_LABEL_CHARS = 120;

interface GraphDiff {
  nodesAdded: string[];
  nodesRemoved: string[];
  nodesChanged: { id: string; from: string; to: string }[];
  edgesAdded: string[];
  edgesRemoved: string[];
  edgesChanged: { key: string; from: string; to: string }[];
}

function edgePair(edge: { source: string; target: string }): string {
  return `${edge.source}→${edge.target}`;
}

/** Added/removed/changed items between the original fence and the draft. */
export function diffGraphs(original: SafeGraph, draft: SafeGraph): GraphDiff {
  const originalNodes = new Map(original.nodes.map((node) => [node.id, node.label]));
  const draftNodes = new Map(draft.nodes.map((node) => [node.id, node.label]));
  const originalEdges = new Map(original.edges.map((edge) => [edgePair(edge), edge.label ?? '']));
  const draftEdges = new Map(draft.edges.map((edge) => [edgePair(edge), edge.label ?? '']));
  return {
    nodesAdded: draft.nodes.filter((node) => !originalNodes.has(node.id)).map((node) => node.id),
    nodesRemoved: original.nodes.filter((node) => !draftNodes.has(node.id)).map((node) => node.id),
    nodesChanged: draft.nodes
      .filter((node) => originalNodes.has(node.id) && originalNodes.get(node.id) !== node.label)
      .map((node) => ({ id: node.id, from: originalNodes.get(node.id) ?? '', to: node.label })),
    edgesAdded: draft.edges.filter((edge) => !originalEdges.has(edgePair(edge))).map((edge) => `${edgePair(edge)}${edge.label ? ` [${edge.label}]` : ''}`),
    edgesRemoved: original.edges.filter((edge) => !draftEdges.has(edgePair(edge))).map((edge) => `${edgePair(edge)}${edge.label ? ` [${edge.label}]` : ''}`),
    edgesChanged: draft.edges
      .filter((edge) => originalEdges.has(edgePair(edge)) && (originalEdges.get(edgePair(edge)) ?? '') !== (edge.label ?? ''))
      .map((edge) => ({ key: edgePair(edge), from: originalEdges.get(edgePair(edge)) ?? '', to: edge.label ?? '' })),
  };
}

function diffIsEmpty(diff: GraphDiff): boolean {
  return (
    diff.nodesAdded.length === 0 &&
    diff.nodesRemoved.length === 0 &&
    diff.nodesChanged.length === 0 &&
    diff.edgesAdded.length === 0 &&
    diff.edgesRemoved.length === 0 &&
    diff.edgesChanged.length === 0
  );
}

/**
 * Local form editor for a ```xyflow draft. Nothing leaves this component
 * until the user presses "Apply to chat" with a schema-valid draft; Cancel
 * discards the draft entirely. Referential integrity is enforced live
 * (edges only between existing nodes; nodes cannot be removed while an
 * edge still references them).
 */
export function XYFlowGraphEditor({
  graph,
  isDark,
  disabled,
  onApply,
  onCancel,
}: {
  graph: SafeGraph;
  isDark: boolean;
  disabled: boolean;
  onApply: (newSource: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<SafeGraph>(() => JSON.parse(JSON.stringify(graph)) as SafeGraph);
  const [nodeIdInput, setNodeIdInput] = useState('');
  const [nodeLabelInput, setNodeLabelInput] = useState('');
  const [edgeSource, setEdgeSource] = useState(() => graph.nodes[0]?.id ?? '');
  const [edgeTarget, setEdgeTarget] = useState(() => graph.nodes[0]?.id ?? '');
  const [edgeLabelInput, setEdgeLabelInput] = useState('');
  const [showSource, setShowSource] = useState(false);

  const newSource = useMemo(() => JSON.stringify(draft, null, 2), [draft]);
  const valid = useMemo(() => parseSafeGraph(newSource) !== null, [newSource]);
  const diff = useMemo(() => diffGraphs(graph, draft), [graph, draft]);

  const referencedIds = useMemo(() => {
    const referenced = new Set<string>();
    for (const edge of draft.edges) {
      referenced.add(edge.source);
      referenced.add(edge.target);
    }
    return referenced;
  }, [draft.edges]);

  const trimmedNodeId = nodeIdInput.trim();
  const nodeIdValid = NODE_ID_PATTERN.test(trimmedNodeId);
  const nodeIdDuplicate = draft.nodes.some((node) => node.id === trimmedNodeId);
  const canAddNode =
    nodeIdValid && !nodeIdDuplicate && nodeLabelInput.trim().length > 0 && draft.nodes.length < MAX_NODES;
  const canAddEdge = draft.edges.length < MAX_EDGES && draft.nodes.length >= 1 && edgeSource.length > 0 && edgeTarget.length > 0;

  const updateNodeLabel = (index: number, label: string) =>
    setDraft((current) => ({
      ...current,
      nodes: current.nodes.map((node, i) => (i === index ? { ...node, label } : node)),
    }));
  const removeNode = (index: number) =>
    setDraft((current) => ({ ...current, nodes: current.nodes.filter((_, i) => i !== index) }));
  const updateEdgeLabel = (index: number, label: string) =>
    setDraft((current) => ({
      ...current,
      edges: current.edges.map((edge, i) => (i === index ? { ...edge, label: label === '' ? undefined : label } : edge)),
    }));
  const removeEdge = (index: number) =>
    setDraft((current) => ({ ...current, edges: current.edges.filter((_, i) => i !== index) }));
  const addNode = () => {
    if (!canAddNode) return;
    setDraft((current) => ({ ...current, nodes: [...current.nodes, { id: trimmedNodeId, label: nodeLabelInput.trim() }] }));
    setNodeIdInput('');
    setNodeLabelInput('');
  };
  const addEdge = () => {
    if (!canAddEdge) return;
    const label = edgeLabelInput.trim();
    setDraft((current) => ({
      ...current,
      edges: [...current.edges, { source: edgeSource, target: edgeTarget, ...(label ? { label } : {}) }],
    }));
    setEdgeLabelInput('');
  };

  const fieldCls = `rounded border px-2 py-1 text-[12px] ${isDark ? 'bg-[#3d4459] border-[#5b6480] text-[#eadcf6]' : 'bg-[#fffaf3] border-[#c9bba7] text-[#2a221b]'}`;
  const smallBtnCls = 'text-xs underline disabled:opacity-50 disabled:no-underline';

  return (
    <section aria-label="Graph editor" className={`rounded-lg border p-3 space-y-3 text-[13px] ${isDark ? 'border-[#5b6480]' : 'border-[#c9bba7]'}`}>
      <p className="font-semibold">Edit graph — changes are reviewed below and only applied when you confirm.</p>

      <div className="space-y-1.5">
        <p className="text-xs font-semibold">Nodes ({draft.nodes.length}/{MAX_NODES})</p>
        {draft.nodes.map((node, index) => (
          <div key={node.id} className="flex flex-wrap items-center gap-2">
            <code className="text-[12px]">{node.id}</code>
            <input
              aria-label={`Label for node ${node.id}`}
              value={node.label}
              maxLength={MAX_LABEL_CHARS}
              onChange={(event) => updateNodeLabel(index, event.target.value)}
              className={fieldCls}
            />
            <button
              type="button"
              className={smallBtnCls}
              onClick={() => removeNode(index)}
              disabled={referencedIds.has(node.id) || draft.nodes.length <= 1}
              title={referencedIds.has(node.id) ? 'Remove referencing edges first' : 'Remove node'}
            >
              Remove
            </button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="New node id"
            placeholder="node-id"
            value={nodeIdInput}
            maxLength={40}
            onChange={(event) => setNodeIdInput(event.target.value)}
            className={fieldCls}
          />
          <input
            aria-label="New node label"
            placeholder="Label"
            value={nodeLabelInput}
            maxLength={MAX_LABEL_CHARS}
            onChange={(event) => setNodeLabelInput(event.target.value)}
            className={fieldCls}
          />
          <button type="button" className={smallBtnCls} onClick={addNode} disabled={!canAddNode}>
            Add node
          </button>
        </div>
        {trimmedNodeId.length > 0 && !nodeIdValid && (
          <p className="text-xs">Node ids must start with a letter and use only letters, digits, “_” or “-” (max 40).</p>
        )}
        {nodeIdDuplicate && <p className="text-xs">That node id already exists.</p>}
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-semibold">Edges ({draft.edges.length}/{MAX_EDGES})</p>
        {draft.edges.map((edge, index) => (
          <div key={`${edge.source}-${edge.target}-${index}`} className="flex flex-wrap items-center gap-2">
            <code className="text-[12px]">{edge.source} → {edge.target}</code>
            <input
              aria-label={`Label for edge ${edge.source} to ${edge.target}`}
              placeholder="label (optional)"
              value={edge.label ?? ''}
              maxLength={MAX_LABEL_CHARS}
              onChange={(event) => updateEdgeLabel(index, event.target.value)}
              className={fieldCls}
            />
            <button type="button" className={smallBtnCls} onClick={() => removeEdge(index)}>
              Remove
            </button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Edge source" value={edgeSource} onChange={(event) => setEdgeSource(event.target.value)} className={fieldCls}>
            {draft.nodes.map((node) => <option key={node.id} value={node.id}>{node.id}</option>)}
          </select>
          <select aria-label="Edge target" value={edgeTarget} onChange={(event) => setEdgeTarget(event.target.value)} className={fieldCls}>
            {draft.nodes.map((node) => <option key={node.id} value={node.id}>{node.id}</option>)}
          </select>
          <input
            aria-label="New edge label"
            placeholder="label (optional)"
            value={edgeLabelInput}
            maxLength={MAX_LABEL_CHARS}
            onChange={(event) => setEdgeLabelInput(event.target.value)}
            className={fieldCls}
          />
          <button type="button" className={smallBtnCls} onClick={addEdge} disabled={!canAddEdge}>
            Add edge
          </button>
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-xs font-semibold">Review changes</p>
        {diffIsEmpty(diff) ? (
          <p className="text-xs">No changes yet.</p>
        ) : (
          <ul className="text-xs space-y-0.5 list-disc pl-4">
            {diff.nodesAdded.map((id) => <li key={`na-${id}`}>Add node {id}</li>)}
            {diff.nodesRemoved.map((id) => <li key={`nr-${id}`}>Remove node {id}</li>)}
            {diff.nodesChanged.map((entry) => <li key={`nc-${entry.id}`}>Rename node {entry.id}: “{entry.from}” → “{entry.to}”</li>)}
            {diff.edgesAdded.map((key) => <li key={`ea-${key}`}>Add edge {key}</li>)}
            {diff.edgesRemoved.map((key) => <li key={`er-${key}`}>Remove edge {key}</li>)}
            {diff.edgesChanged.map((entry) => <li key={`ec-${entry.key}`}>Relabel edge {entry.key}: “{entry.from}” → “{entry.to}”</li>)}
          </ul>
        )}
        <button type="button" className={`${smallBtnCls} mt-1`} onClick={() => setShowSource((value) => !value)}>
          {showSource ? 'Hide new source' : 'Show new source'}
        </button>
        {showSource && (
          <pre className={`overflow-auto rounded-lg p-2.5 font-mono text-[12px] leading-relaxed ${isDark ? 'bg-[#3d4459] text-[#eadcf6]' : 'bg-[#ebe2d3] text-[#4d3c2e]'}`}>
            <code>{newSource}</code>
          </pre>
        )}
      </div>

      <XYFlowCanvas graph={draft} />

      {!valid && <p className="text-xs">Fix invalid fields (labels cannot be empty) before applying.</p>}
      {disabled && <p className="text-xs">Edits are unavailable while the agent runs or when sync is offline/conflicted.</p>}
      <div className="flex gap-3">
        <button
          type="button"
          className="text-xs underline disabled:opacity-50 disabled:no-underline"
          disabled={!valid || disabled}
          onClick={() => onApply(newSource)}
        >
          Apply to chat
        </button>
        <button type="button" className="text-xs underline" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}

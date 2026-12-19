'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  GitBranch,
  Link2,
  Maximize2,
  Minimize2,
  Play,
  Plus,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  exportStateGraphToJSON,
  exportStateGraphToPython,
  exportStateGraphToTypeScript,
  triggerTextDownload,
} from '@/lib/langgraph-export';
import {
  ChatMessage,
  GraphNodeType,
  ManorRoom,
  StateGraphEdge,
  StateGraphNode,
  StateGraphWorkflow,
} from '@/lib/types';
import { parseWorkflowImport } from '@/lib/application/dto/schemas';
import { MarkdownText } from './MarkdownText';
import { createUUID } from '@/lib/application/uuid';
import { parseSuggestedTask, parseSuggestedNote, taskSuggestionDone, noteSuggestionDone, parseSuggestedTaskUpdate, parseSuggestedNoteUpdate } from '@/lib/application/actions/suggestions';

interface WorkflowDrawerProps {
  workflow: StateGraphWorkflow;
  rooms: ManorRoom[];
  chatHistory: ChatMessage[];
  activeNodeId: string | null;
  isRunning: boolean;
  onUpdateWorkflow: (
    updater: (prev: StateGraphWorkflow) => StateGraphWorkflow,
  ) => void;
  onRunAgent: (
    goal: string,
    opts?: { mode?: 'chat' | 'workflow' | 'intake' | 'hitl_reply' },
  ) => boolean | Promise<void>;
  onAcceptTask: (messageId: string, index: number) => void;
  onAcceptNote: (messageId: string) => void;
  onAcceptTaskUpdate: (messageId: string, index: number) => void;
  onAcceptNoteUpdate: (messageId: string, index: number) => void;
  actionsDisabled: boolean;
  onFocusRoom: (roomId: string) => void;
  onClose: () => void;
}

type DrawerTab = 'chat' | 'graph' | 'export';

const NODE_COLORS: Record<GraphNodeType, { bg: string; border: string; text: string }> = {
  start: { bg: '#dfeadc', border: '#6e8a64', text: '#2e4229' },
  router: { bg: '#f2e4cc', border: '#c4934d', text: '#573c18' },
  subagent: { bg: '#eadce4', border: '#a37589', text: '#4a2e3b' },
  tool: { bg: '#dce5eb', border: '#6b8ea3', text: '#293f4d' },
  review: { bg: '#f0dfd8', border: '#bf7c65', text: '#522f24' },
  synthesizer: { bg: '#e5e0f0', border: '#7f72a3', text: '#352d4d' },
  end: { bg: '#e4ded5', border: '#7c6e5f', text: '#332b23' },
};

export function WorkflowDrawer({
  workflow,
  rooms,
  chatHistory,
  activeNodeId,
  isRunning,
  onUpdateWorkflow,
  onRunAgent,
  onAcceptTask,
  onAcceptNote,
  onAcceptTaskUpdate,
  onAcceptNoteUpdate,
  actionsDisabled,
  onFocusRoom,
  onClose,
}: WorkflowDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>('graph');
  const [expanded, setExpanded] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('router');
  const [connectSourceId, setConnectSourceId] = useState<string | null>(null);
  const [edgeLabelDraft, setEdgeLabelDraft] = useState('');
  const [goalInput, setGoalInput] = useState('');
  const [exportFormat, setExportFormat] = useState<'ts' | 'py' | 'json'>('ts');
  const [copied, setCopied] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  // F-11: drag offsets live in local state and are committed to the root
  // workflow state once on pointerup — not on every pointer pixel.
  const [dragState, setDragState] = useState<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number }>({
    dx: 0,
    dy: 0,
  });
  /** True when the last pointer interaction was a >4px drag (suppresses click). */
  const dragMovedRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const selectedNode = workflow.nodes.find((n) => n.id === selectedNodeId) ?? null;

  const exportedCode =
    exportFormat === 'ts'
      ? exportStateGraphToTypeScript(workflow, rooms)
      : exportFormat === 'py'
        ? exportStateGraphToPython(workflow, rooms)
        : exportStateGraphToJSON(workflow, rooms);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportedCode);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable (insecure context / denied permission) — keep
      // the button in its idle state instead of throwing an unhandled
      // rejection (F-11).
      setCopied(false);
    }
  };

  const handleDownload = () => {
    const ext = exportFormat === 'ts' ? 'ts' : exportFormat === 'py' ? 'py' : 'json';
    const mime =
      exportFormat === 'json' ? 'application/json' : 'text/plain;charset=utf-8';
    triggerTextDownload(`storybook-manor-stategraph.${ext}`, exportedCode, mime);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = parseWorkflowImport(text);
      if (!parsed.ok) {
        setImportError(parsed.error);
        return;
      }
      onUpdateWorkflow(() => ({
        ...parsed.workflow,
        updatedAt: new Date().toISOString(),
      }));
      setSelectedNodeId(parsed.workflow.nodes[0]?.id ?? null);
    } catch {
      setImportError('Import failed: could not read the file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleAddNode = () => {
    const defaultRoom = rooms[0];
    const id = `node_${createUUID()}`;
    const newNode: StateGraphNode = {
      id,
      label: 'Room Sub-Agent',
      type: 'subagent',
      roomId: defaultRoom?.id,
      description: 'Reads room notes and returns focused recommendations.',
      systemPrompt: defaultRoom?.systemPrompt || 'Analyze room knowledge carefully.',
      tools: ['search_room_notes'],
      x: 340 + Math.round(Math.random() * 140),
      y: 120 + Math.round(Math.random() * 120),
    };
    onUpdateWorkflow((prev) => ({
      ...prev,
      nodes: [...prev.nodes, newNode],
      updatedAt: new Date().toISOString(),
    }));
    setSelectedNodeId(id);
  };

  const handleDeleteNode = (nodeId: string) => {
    if (nodeId === 'start' || nodeId === 'end') return;
    onUpdateWorkflow((prev) => ({
      ...prev,
      nodes: prev.nodes.filter((n) => n.id !== nodeId),
      edges: prev.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      updatedAt: new Date().toISOString(),
    }));
    setSelectedNodeId(null);
  };

  const handleNodeClick = (node: StateGraphNode) => {
    if (connectSourceId && connectSourceId !== node.id) {
      const exists = workflow.edges.some(
        (e) => e.source === connectSourceId && e.target === node.id,
      );
      if (!exists) {
        const edge: StateGraphEdge = {
          // UUIDs stay unique after deletions; length-based counters
          // collided and could overwrite an existing edge (F-11).
          id: `edge_${createUUID()}`,
          source: connectSourceId,
          target: node.id,
          ...(edgeLabelDraft.trim()
            ? { label: edgeLabelDraft.trim(), isConditional: true }
            : {}),
        };
        onUpdateWorkflow((prev) => ({
          ...prev,
          edges: [...prev.edges, edge],
          updatedAt: new Date().toISOString(),
        }));
      }
      setConnectSourceId(null);
      setEdgeLabelDraft('');
      return;
    }
    setSelectedNodeId(node.id);
    if (node.roomId) onFocusRoom(node.roomId);
  };

  const handleAutoLayout = () => {
    const startNodes = workflow.nodes.filter((n) => n.type === 'start');
    const routers = workflow.nodes.filter((n) => n.type === 'router');
    const middle = workflow.nodes.filter(
      (n) =>
        n.type === 'subagent' || n.type === 'tool' || n.type === 'review',
    );
    const synths = workflow.nodes.filter((n) => n.type === 'synthesizer');
    const ends = workflow.nodes.filter((n) => n.type === 'end');

    const laidOut = new Map<string, { x: number; y: number }>();
    const placeCol = (list: StateGraphNode[], x: number) => {
      const step = Math.max(96, 300 / Math.max(1, list.length));
      const startY = Math.max(36, 190 - ((list.length - 1) * step) / 2);
      list.forEach((n, i) => laidOut.set(n.id, { x, y: startY + i * step }));
    };
    placeCol(startNodes, 40);
    placeCol(routers, 210);
    placeCol(middle, 445);
    placeCol(synths, 690);
    placeCol(ends, 890);

    onUpdateWorkflow((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => {
        const p = laidOut.get(n.id);
        return p ? { ...n, x: p.x, y: p.y } : n;
      }),
      updatedAt: new Date().toISOString(),
    }));
  };

  const clampX = (v: number) => Math.max(12, Math.min(920, v));
  const clampY = (v: number) => Math.max(12, Math.min(350, v));

  // F-11: transient drag — only local state per pixel; the root workflow
  // state is written once in endDrag (pointerup / pointerleave).
  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragState) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    const moved = dragState.moved || Math.hypot(dx, dy) > 4;
    if (moved !== dragState.moved) {
      setDragState({ ...dragState, moved });
    }
    if (moved) dragMovedRef.current = true;
    setDragOffset({ dx, dy });
  };

  const endDrag = () => {
    if (!dragState) return;
    const { id, origX, origY, moved } = dragState;
    if (moved) {
      const x = clampX(origX + dragOffset.dx);
      const y = clampY(origY + dragOffset.dy);
      onUpdateWorkflow((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
        updatedAt: new Date().toISOString(),
      }));
      dragMovedRef.current = true;
    }
    setDragState(null);
    setDragOffset({ dx: 0, dy: 0 });
  };

  const handleRunSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = goalInput.trim();
    if (!text || isRunning) return;
    setGoalInput('');
    setTab('chat');
    // Drawer goals run the StateGraph — not the intake flow (F-11).
    await onRunAgent(text, { mode: 'workflow' });
  };

  return (
    <aside
      className={`fixed top-4 right-4 bottom-24 ${
        expanded
          ? 'w-[min(980px,calc(100vw-2rem))]'
          : 'w-[min(460px,calc(100vw-2rem))]'
      } bg-[var(--m-surface)] border border-[var(--m-border)] rounded-2xl shadow-xl flex flex-col overflow-hidden z-30 transition-all duration-200`}
    >
      {/* Header */}
      <div className="px-5 pt-4 pb-3 border-b border-[var(--m-border)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-[var(--m-text-muted)]">
            <GitBranch className="w-3.5 h-3.5" />
            <span>LangGraph StateGraph · {workflow.nodes.length} nodes · {workflow.edges.length} edges</span>
          </div>
          <h2 className="font-display text-xl font-semibold text-[var(--m-text)] truncate">
            {workflow.name}
          </h2>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Shrink panel' : 'Expand panel'}
            className="p-2 rounded-lg text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)]"
          >
            {expanded ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>
          <button
            onClick={onClose}
            aria-label="Close workflow studio"
            className="p-2 rounded-lg text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs + Quick Prompt Bar */}
      <div className="px-4 py-2.5 border-b border-[var(--m-border)] bg-[var(--m-surface-muted)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'graph', label: 'StateGraph Builder' },
              { id: 'chat', label: 'DeepAgent Run' },
              { id: 'export', label: 'Export Code' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                tab === t.id
                  ? 'bg-[var(--m-text)] text-[var(--m-surface)]'
                  : 'text-[var(--m-text-muted)] hover:bg-[var(--m-surface-muted)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleRunSubmit} className="flex items-center gap-1.5 flex-1 min-w-[220px] max-w-[440px]">
          <input
            value={goalInput}
            onChange={(e) => setGoalInput(e.target.value)}
            placeholder="Run a goal through your second brain..."
            className="flex-1 px-3 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none focus:border-[#6e8a64]"
          />
          <button
            type="submit"
            disabled={isRunning || !goalInput.trim()}
            className="px-3 py-1.5 text-xs font-medium bg-[#6e8a64] text-[#faf7f2] rounded-lg hover:bg-[#5e7855] disabled:opacity-50 flex items-center gap-1 whitespace-nowrap"
          >
            {isRunning ? (
              <span>Running...</span>
            ) : (
              <>
                <Play className="w-3 h-3" />
                Run
              </>
            )}
          </button>
        </form>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-hidden flex flex-col">
        {tab === 'graph' && (
          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
            {/* Interactive Node Canvas */}
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="px-4 py-2 border-b border-[var(--m-border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--m-surface-muted)]">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleAddNode}
                    className="px-2.5 py-1.5 text-xs font-medium bg-[#6e8a64] text-[#faf7f2] rounded-md hover:bg-[#5e7855] flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Node
                  </button>
                  <button
                    onClick={handleAutoLayout}
                    className="px-2.5 py-1.5 text-xs font-medium bg-[var(--m-surface-muted)] text-[var(--m-text)] rounded-md hover:bg-[var(--m-surface-muted)]"
                  >
                    Auto Layout
                  </button>
                  <button
                    onClick={() => importRef.current?.click()}
                    className="px-2.5 py-1.5 text-xs font-medium bg-[var(--m-surface-muted)] text-[var(--m-text)] rounded-md hover:bg-[var(--m-surface-muted)] flex items-center gap-1"
                  >
                    <Upload className="w-3 h-3" />
                    Import JSON
                  </button>
                  <input
                    ref={importRef}
                    type="file"
                    accept=".json"
                    onChange={handleImportJson}
                    className="hidden"
                  />
                </div>
                {importError && (
                  <div
                    role="alert"
                    className="w-full mt-1.5 px-2.5 py-1.5 text-[11px] leading-snug rounded-md border border-[#c98d8d] bg-[#f7e4e4] text-[#8a3232]"
                  >
                    {importError}
                  </div>
                )}
                {connectSourceId && (
                  <div className="flex items-center gap-2 text-xs text-[var(--m-text-muted)]">
                    <span>Connecting from <strong>{connectSourceId}</strong></span>
                    <input
                      value={edgeLabelDraft}
                      onChange={(e) => setEdgeLabelDraft(e.target.value)}
                      placeholder="Condition label (optional)"
                      className="px-2 py-1 text-[11px] bg-white border border-[var(--m-border)] rounded"
                    />
                    <button
                      onClick={() => setConnectSourceId(null)}
                      className="text-[#9e3e3e] hover:underline"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              <div
                className="flex-1 overflow-auto manor-scroll relative bg-[var(--m-surface-muted)]"
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerLeave={endDrag}
              >
                <div
                  className="relative min-w-[1060px] min-h-[430px]"
                  style={{
                    backgroundImage:
                      'radial-gradient(rgba(120,98,78,0.18) 1px, transparent 1px)',
                    backgroundSize: '20px 20px',
                  }}
                >
                  {/* Bezier Edges SVG */}
                  <svg className="absolute inset-0 w-full h-full pointer-events-none">
                    <defs>
                      <marker
                        id="manorArrow"
                        markerWidth="8"
                        markerHeight="8"
                        refX="7"
                        refY="4"
                        orient="auto"
                      >
                        <path d="M0,0 L8,4 L0,8 Z" fill="#8b7763" />
                      </marker>
                    </defs>
                    {workflow.edges.map((edge) => {
                      const src = workflow.nodes.find((n) => n.id === edge.source);
                      const tgt = workflow.nodes.find((n) => n.id === edge.target);
                      if (!src || !tgt) return null;
                      const x1 = src.x + 150;
                      const y1 = src.y + 32;
                      const x2 = tgt.x;
                      const y2 = tgt.y + 32;
                      const mx = (x1 + x2) / 2;
                      const isHot =
                        activeNodeId === src.id || activeNodeId === tgt.id;
                      return (
                        <g key={edge.id}>
                          <path
                            d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                            fill="none"
                            stroke={isHot ? '#6e8a64' : '#9c8a77'}
                            strokeWidth={isHot ? 2.6 : 1.7}
                            strokeDasharray={edge.isConditional ? '5 4' : undefined}
                            markerEnd="url(#manorArrow)"
                          />
                          {edge.label && (
                            <text
                              x={mx}
                              y={(y1 + y2) / 2 - 6}
                              textAnchor="middle"
                              className="fill-[var(--m-text-muted)] text-[10px] font-mono"
                            >
                              {edge.label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>

                  {/* Draggable Nodes */}
                  {workflow.nodes.map((node) => {
                    // Runtime guard: state persisted before F-11's import
                    // validation may hold an unknown type — never crash.
                    const palette =
                      NODE_COLORS[node.type] ?? NODE_COLORS.subagent;
                    const isSelected = node.id === selectedNodeId;
                    const isActive = node.id === activeNodeId;
                    const room = node.roomId ? roomMap.get(node.roomId) : undefined;

                    return (
                      <div
                        key={node.id}
                        style={{
                          left:
                            dragState?.id === node.id
                              ? clampX(node.x + dragOffset.dx)
                              : node.x,
                          top:
                            dragState?.id === node.id
                              ? clampY(node.y + dragOffset.dy)
                              : node.y,
                          width: 152,
                          backgroundColor: palette.bg,
                          borderColor: isActive
                            ? '#3e6e36'
                            : isSelected
                              ? '#2f261e'
                              : palette.border,
                        }}
                        onPointerDown={(e) => {
                          dragMovedRef.current = false;
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setDragState({
                            id: node.id,
                            startX: e.clientX,
                            startY: e.clientY,
                            origX: node.x,
                            origY: node.y,
                            moved: false,
                          });
                          setDragOffset({ dx: 0, dy: 0 });
                        }}
                        onClick={() => {
                          // A >4px drag is a move, not a selection (F-11).
                          if (dragMovedRef.current) {
                            dragMovedRef.current = false;
                            return;
                          }
                          handleNodeClick(node);
                        }}
                        className={`absolute rounded-xl border-2 px-3 py-2 cursor-move select-none transition-shadow ${
                          isActive
                            ? 'shadow-lg ring-2 ring-[#6e8a64]/60'
                            : isSelected
                              ? 'shadow-md'
                              : 'shadow-sm'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className="text-[10px] font-mono uppercase tracking-wide"
                            style={{ color: palette.text }}
                          >
                            {node.type}
                          </span>
                          {node.type !== 'end' && (
                            <button
                              type="button"
                              title="Connect edge from this node"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                setConnectSourceId(node.id);
                              }}
                              className="p-0.5 rounded hover:bg-black/10 text-[var(--m-text)]"
                            >
                              <Link2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <div className="text-xs font-semibold text-[var(--m-text)] truncate mt-0.5">
                          {node.label}
                        </div>
                        {room && (
                          <div className="text-[10px] text-[var(--m-text-muted)] truncate">
                            {room.name}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Selected Node Inspector */}
            <div className="w-full lg:w-[270px] border-t lg:border-t-0 lg:border-l border-[var(--m-border)] bg-[var(--m-surface)] overflow-y-auto manor-scroll p-4 space-y-3">
              <div className="text-xs font-semibold text-[var(--m-text)]">
                Workflow & Node Inspector
              </div>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--m-text-muted)]">Workflow Name</span>
                <input
                  value={workflow.name}
                  onChange={(e) =>
                    onUpdateWorkflow((prev) => ({ ...prev, name: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                />
              </label>

              {selectedNode && (
                <>
                  <hr className="border-[var(--m-border)]" />
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-[var(--m-text-muted)]">
                      {selectedNode.id}
                    </span>
                    {selectedNode.type !== 'start' &&
                      selectedNode.type !== 'end' && (
                        <button
                          onClick={() => handleDeleteNode(selectedNode.id)}
                          className="text-[11px] text-[#a84646] hover:underline flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
                        </button>
                      )}
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--m-text-muted)]">Label</span>
                    <input
                      value={selectedNode.label}
                      onChange={(e) =>
                        onUpdateWorkflow((prev) => ({
                          ...prev,
                          nodes: prev.nodes.map((n) =>
                            n.id === selectedNode.id
                              ? { ...n, label: e.target.value }
                              : n,
                          ),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--m-text-muted)]">Node Type</span>
                    <select
                      value={selectedNode.type}
                      disabled={
                        selectedNode.type === 'start' ||
                        selectedNode.type === 'end'
                      }
                      onChange={(e) =>
                        onUpdateWorkflow((prev) => ({
                          ...prev,
                          nodes: prev.nodes.map((n) =>
                            n.id === selectedNode.id
                              ? { ...n, type: e.target.value as GraphNodeType }
                              : n,
                          ),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {/* start/end are listed so their real type displays
                          (previously rendered as "Router") and locked so the
                          graph bookends cannot be overwritten (F-11). */}
                      <option value="start">Start (locked)</option>
                      <option value="router">Router</option>
                      <option value="subagent">Sub-Agent</option>
                      <option value="tool">Tool</option>
                      <option value="review">Human Review</option>
                      <option value="synthesizer">Synthesizer</option>
                      <option value="end">End (locked)</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--m-text-muted)]">
                      Linked 3D Room
                    </span>
                    <select
                      value={selectedNode.roomId || ''}
                      onChange={(e) =>
                        onUpdateWorkflow((prev) => ({
                          ...prev,
                          nodes: prev.nodes.map((n) =>
                            n.id === selectedNode.id
                              ? {
                                  ...n,
                                  roomId: e.target.value || undefined,
                                }
                              : n,
                          ),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                    >
                      <option value="">Global (no room)</option>
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} (Floor {r.floor})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[var(--m-text-muted)]">
                      Node Instructions
                    </span>
                    <textarea
                      rows={4}
                      value={selectedNode.systemPrompt}
                      onChange={(e) =>
                        onUpdateWorkflow((prev) => ({
                          ...prev,
                          nodes: prev.nodes.map((n) =>
                            n.id === selectedNode.id
                              ? { ...n, systemPrompt: e.target.value }
                              : n,
                          ),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
                    />
                  </label>

                  {/* Outgoing edges */}
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[11px] font-medium text-[var(--m-text-muted)]">
                      Outgoing Edges
                    </span>
                    {workflow.edges
                      .filter((e) => e.source === selectedNode.id)
                      .map((edge) => (
                        <div
                          key={edge.id}
                          className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded bg-[var(--m-surface-muted)]"
                        >
                          <span className="truncate font-mono">
                            → {edge.target}
                            {edge.label ? ` (${edge.label})` : ''}
                          </span>
                          <button
                            onClick={() =>
                              onUpdateWorkflow((prev) => ({
                                ...prev,
                                edges: prev.edges.filter((x) => x.id !== edge.id),
                              }))
                            }
                            className="text-[#a84646] hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {tab === 'chat' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto manor-scroll p-4 space-y-4">
              {chatHistory.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[90%] rounded-xl px-4 py-3 space-y-2.5 ${
                      msg.role === 'user'
                        ? 'bg-[var(--m-text)] text-[var(--m-surface)] text-xs'
                        : 'bg-[var(--m-surface-muted)] border border-[var(--m-border)]'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <p className="leading-relaxed">{msg.content}</p>
                    ) : (
                      <MarkdownText content={msg.content} />
                    )}

                    {/* Trace Steps */}
                    {msg.steps && msg.steps.length > 0 && (
                      <div className="pt-2 border-t border-[var(--m-border)] space-y-1.5">
                        <div className="text-[11px] font-medium text-[var(--m-text-muted)]">
                          Executed StateGraph Trace ({msg.steps.length} steps)
                        </div>
                        {msg.steps.map((step, i) => (
                          <div
                            key={`${step.nodeId}-${i}`}
                            className="p-2 rounded-lg bg-[var(--m-surface-muted)] border border-[var(--m-border)] space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-[var(--m-text)]">
                                {i + 1}. {step.nodeLabel}
                              </span>
                              {step.roomId && step.roomName && (
                                <button
                                  onClick={() => onFocusRoom(step.roomId!)}
                                  className="text-[#58744f] hover:underline"
                                >
                                  Fly to {step.roomName}
                                </button>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--m-text-muted)] leading-snug">
                              {step.summary}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.role === 'assistant' && actionsDisabled && (msg.suggestedTasks?.length || msg.suggestedNote || msg.suggestedTaskUpdates?.length || msg.suggestedNoteUpdates?.length) ? (
                      <p role="status" className="text-xs">Actions unavailable while the manor is offline or saving is paused.</p>
                    ) : null}
                    {/* Suggested Tasks */}
                    {msg.role === 'assistant' && msg.suggestedTasks && msg.suggestedTasks.length > 0 && (
                      <div className="pt-2 border-t border-[var(--m-border)] space-y-1.5">
                        <div className="text-[11px] font-medium text-[var(--m-text-muted)]">
                          Suggested Tasks
                        </div>
                        {msg.suggestedTasks.map((t, i) => {
                          const key = `${msg.id}-t-${i}`;
                          const parsed = parseSuggestedTask(t);
                          if (!parsed.success) return null;
                          const added = taskSuggestionDone({ rooms }, parsed.data);
                          const rm = roomMap.get(t.roomId);
                          return (
                            <div
                              key={key}
                              className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--m-surface-muted)] border border-[var(--m-border)]"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-[var(--m-text)] break-words">
                                  {parsed.data.title}
                                </p>
                                <p className="text-[10px] text-[var(--m-text-muted)]">
                                  {rm?.name || t.roomId} · {t.priority}
                                </p>
                              </div>
                              <button
                                disabled={added || !rm || actionsDisabled}
                                onClick={() => onAcceptTask(msg.id, i)}
                                className="px-2.5 py-1 text-[11px] font-medium rounded bg-[#6e8a64] text-white hover:bg-[#5e7855] disabled:bg-[#c8c0b4] shrink-0"
                              >
                                {!rm ? 'Room unavailable' : added ? 'Added' : 'Add Task'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Suggested Note */}
                    {msg.role === 'assistant' && msg.suggestedNote && (() => {
                      const parsed = parseSuggestedNote(msg.suggestedNote);
                      if (!parsed.success) return null;
                      const added = noteSuggestionDone({ rooms }, parsed.data);
                      const rm = roomMap.get(parsed.data.roomId);
                      return (
                        <div className="pt-2 border-t border-[var(--m-border)]">
                          <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--m-surface-muted)] border border-[var(--m-border)]">
                            <div className="min-w-0">
                              <p className="text-[10px] text-[var(--m-text-muted)]">
                                Save note to {rm?.name || msg.suggestedNote.roomId}
                              </p>
                              <p className="text-xs font-medium text-[var(--m-text)] break-words">
                                {parsed.data.title}
                              </p>
                              <p className="text-xs whitespace-pre-wrap break-words">{parsed.data.content}</p>
                            </div>
                            <button
                              disabled={added || !rm || actionsDisabled}
                              onClick={() => onAcceptNote(msg.id)}
                              className="px-2.5 py-1 text-[11px] font-medium rounded bg-[#6e8a64] text-white hover:bg-[#5e7855] disabled:bg-[#c8c0b4] shrink-0"
                            >
                              {!rm ? 'Room unavailable' : added ? 'Saved' : 'Save Note'}
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Suggested Task Updates */}
                    {msg.role === 'assistant' && (msg.suggestedTaskUpdates?.length ?? 0) > 0 && (
                      <div className="pt-2 border-t border-[var(--m-border)] space-y-1.5">
                        <div className="text-[11px] font-medium text-[var(--m-text-muted)]">
                          Suggested Task Updates
                        </div>
                        {msg.suggestedTaskUpdates!.map((u, i) => {
                          const parsed = parseSuggestedTaskUpdate(u);
                          if (!parsed.success) return null;
                          const update = parsed.data;
                          const rm = roomMap.get(update.roomId);
                          const targets = rm ? rm.tasks.filter((t) => t.title === update.title) : [];
                          const applied = update.accepted === true;
                          const missing = !rm || targets.length === 0;
                          const ambiguous = targets.length > 1;
                          const current = targets[0];
                          return (
                            <div
                              key={`${msg.id}-tu-${i}`}
                              className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--m-surface-muted)] border border-[var(--m-border)]"
                            >
                              <div className="min-w-0 text-[11px] text-[var(--m-text)] space-y-0.5">
                                <p className="font-medium break-words">
                                  {update.title} <span className="text-[var(--m-text-muted)]">· {rm?.name || update.roomId}</span>
                                </p>
                                {update.newTitle !== undefined && <p>Title: {update.title} → {update.newTitle}</p>}
                                {update.priority !== undefined && <p>Priority: {current ? current.priority : '?'} → {update.priority}</p>}
                              </div>
                              <button
                                disabled={applied || missing || ambiguous || actionsDisabled}
                                onClick={() => onAcceptTaskUpdate(msg.id, i)}
                                className="px-2.5 py-1 text-[11px] font-medium rounded bg-[#6e8a64] text-white hover:bg-[#5e7855] disabled:bg-[#c8c0b4] shrink-0"
                              >
                                {applied ? 'Applied' : missing ? 'Not found' : ambiguous ? 'Ambiguous' : 'Apply'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Suggested Note Updates */}
                    {msg.role === 'assistant' && (msg.suggestedNoteUpdates?.length ?? 0) > 0 && (
                      <div className="pt-2 border-t border-[var(--m-border)] space-y-1.5">
                        <div className="text-[11px] font-medium text-[var(--m-text-muted)]">
                          Suggested Note Updates
                        </div>
                        {msg.suggestedNoteUpdates!.map((u, i) => {
                          const parsed = parseSuggestedNoteUpdate(u);
                          if (!parsed.success) return null;
                          const update = parsed.data;
                          const rm = roomMap.get(update.roomId);
                          const targets = rm ? rm.notes.filter((n) => n.title === update.title) : [];
                          const applied = update.accepted === true;
                          const missing = !rm || targets.length === 0;
                          const ambiguous = targets.length > 1;
                          const current = targets[0];
                          return (
                            <div
                              key={`${msg.id}-nu-${i}`}
                              className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--m-surface-muted)] border border-[var(--m-border)]"
                            >
                              <div className="min-w-0 text-[11px] text-[var(--m-text)] space-y-0.5">
                                <p className="font-medium break-words">
                                  {update.title} <span className="text-[var(--m-text-muted)]">· {rm?.name || update.roomId}</span>
                                </p>
                                {update.newTitle !== undefined && <p>Title: {update.title} → {update.newTitle}</p>}
                                {update.content !== undefined && current && (
                                  <>
                                    <p className="opacity-75 whitespace-pre-wrap break-words max-h-16 overflow-y-auto">Current: {current.content.slice(0, 200)}</p>
                                    <p className="whitespace-pre-wrap break-words max-h-20 overflow-y-auto">New: {update.content.slice(0, 300)}</p>
                                  </>
                                )}
                              </div>
                              <button
                                disabled={applied || missing || ambiguous || actionsDisabled}
                                onClick={() => onAcceptNoteUpdate(msg.id, i)}
                                className="px-2.5 py-1 text-[11px] font-medium rounded bg-[#6e8a64] text-white hover:bg-[#5e7855] disabled:bg-[#c8c0b4] shrink-0"
                              >
                                {applied ? 'Applied' : missing ? 'Not found' : ambiguous ? 'Ambiguous' : 'Apply'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {isRunning && (
                <div className="text-xs text-[var(--m-text-muted)] italic">
                  DeepAgent is flying through your rooms and running the StateGraph...
                </div>
              )}
            </div>

            <form
              onSubmit={handleRunSubmit}
              className="p-3 border-t border-[var(--m-border)] bg-[var(--m-surface-muted)] flex gap-2"
            >
              <input
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                placeholder="Ask your second brain to plan, research, or organize..."
                className="flex-1 px-3 py-2 text-xs bg-[var(--m-surface-muted)] border border-[var(--m-border)] rounded-lg focus:outline-none"
              />
              <button
                type="submit"
                disabled={isRunning || !goalInput.trim()}
                className="px-4 py-2 text-xs font-medium bg-[var(--m-text)] text-[var(--m-surface)] rounded-lg hover:opacity-85 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </div>
        )}

        {tab === 'export' && (
          <div className="flex-1 flex flex-col overflow-hidden p-4 gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'ts', label: 'TypeScript (@langchain/langgraph)' },
                    { id: 'py', label: 'Python (langgraph)' },
                    { id: 'json', label: 'JSON Schema' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    onClick={() => setExportFormat(fmt.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      exportFormat === fmt.id
                        ? 'bg-[var(--m-text)] text-[var(--m-surface)]'
                        : 'bg-[var(--m-surface-muted)] text-[var(--m-text)] hover:bg-[var(--m-surface-muted)]'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className="px-3 py-1.5 text-xs font-medium bg-[var(--m-surface-muted)] text-[var(--m-text)] rounded-lg hover:bg-[var(--m-surface-muted)] flex items-center gap-1.5"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-[#517548]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={handleDownload}
                  className="px-3 py-1.5 text-xs font-medium bg-[#6e8a64] text-[#faf7f2] rounded-lg hover:bg-[#5e7855] flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
              </div>
            </div>
            <pre className="flex-1 overflow-auto manor-scroll p-4 rounded-xl bg-[var(--m-text)] text-[var(--m-surface)] font-mono text-[12px] leading-relaxed">
              {exportedCode}
            </pre>
          </div>
        )}
      </div>
    </aside>
  );
}

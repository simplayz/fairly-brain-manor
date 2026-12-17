'use client';

import React, { useMemo } from 'react';
import { Background, Controls, ReactFlow, type Edge, type Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { SafeGraph } from '@/lib/xyflow-data';

/** No callbacks, HTML, styling, or actions can be supplied by the graph data. */
export default function XYFlowCanvas({ graph }: { graph: SafeGraph }) {
  const nodes = useMemo<Node[]>(() => graph.nodes.map((node, index) => ({
    id: node.id,
    position: { x: (index % 3) * 220, y: Math.floor(index / 3) * 110 },
    data: { label: node.label },
    draggable: false,
    selectable: false,
    connectable: false,
  })), [graph]);
  const edges = useMemo<Edge[]>(() => graph.edges.map((edge, index) => ({
    id: `edge-${index}`,
    source: edge.source,
    target: edge.target,
    ...(edge.label ? { label: edge.label } : {}),
    selectable: false,
  })), [graph]);
  return (
    <div role="region" aria-label="Interactive graph visualization; drag to pan and use controls to zoom" className="h-72 w-full rounded-lg border border-[#756453] bg-[#fffaf3] overflow-hidden text-[#2a221b]">
      <ReactFlow nodes={nodes} edges={edges} fitView minZoom={0.15} maxZoom={2}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable={false}
        deleteKeyCode={null} panOnDrag zoomOnScroll zoomOnPinch>
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

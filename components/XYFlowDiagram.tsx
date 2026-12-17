'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { parseSafeGraph } from '@/lib/xyflow-data';
import { graphToSvg } from '@/lib/graph-svg';
import { downloadSvg, downloadSvgAsPng } from '@/lib/diagram-download';
import type { GraphEditContext } from './MarkdownText';
import { XYFlowGraphEditor } from './XYFlowGraphEditor';

const XYFlowCanvas = dynamic(() => import('./XYFlowCanvas'), { ssr: false, loading: () => <p>Loading graph…</p> });

export function XYFlowDiagram({ source, isDark, editContext }: { source: string; isDark: boolean; editContext?: GraphEditContext }) {
  const graph = useMemo(() => parseSafeGraph(source), [source]);
  const [visible, setVisible] = useState(false);
  const [editing, setEditing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);

  const exportPng = async () => {
    if (!graph || exporting) return;
    setExporting(true);
    setExportError(false);
    try {
      await downloadSvgAsPng(graphToSvg(graph));
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  return (
    <section aria-label="XYFlow graph" className="space-y-2">
      <pre className={`overflow-auto rounded-lg p-2.5 font-mono text-[12px] leading-relaxed ${isDark ? 'bg-[#3d4459] text-[#eadcf6]' : 'bg-[#ebe2d3] text-[#4d3c2e]'}`}><code>{source}</code></pre>
      <div>
        {graph && <button type="button" className="text-xs underline" onClick={() => setVisible((value) => !value)}>{visible ? 'Hide graph' : 'Show graph'}</button>}
        {graph && <button type="button" className="ml-3 text-xs underline" onClick={() => downloadSvg(graphToSvg(graph))}>Download SVG</button>}
        {graph && <button type="button" className="ml-3 text-xs underline" onClick={() => void exportPng()} disabled={exporting}>{exporting ? 'Preparing PNG…' : 'Download PNG'}</button>}
        {graph && editContext && !editing && (
          <button type="button" className="ml-3 text-xs underline disabled:opacity-50 disabled:no-underline" disabled={editContext.disabled} onClick={() => setEditing(true)}>
            Edit graph
          </button>
        )}
      </div>
      {exportError && <p role="status" className="text-xs">Could not export this graph as PNG.</p>}
      {!graph && <p className="text-xs">Graph not rendered: expected bounded nodes and edges with valid identifiers.</p>}
      {graph && visible && <XYFlowCanvas graph={graph} />}
      {graph && editing && editContext && (
        <XYFlowGraphEditor
          graph={graph}
          isDark={isDark}
          disabled={editContext.disabled}
          onApply={(newSource) => {
            editContext.onApply(editContext.messageId, source, newSource);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      )}
    </section>
  );
}

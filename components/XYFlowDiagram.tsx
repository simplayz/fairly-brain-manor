'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { parseSafeGraph } from '@/lib/xyflow-data';

const XYFlowCanvas = dynamic(() => import('./XYFlowCanvas'), { ssr: false, loading: () => <p>Loading graph…</p> });

export function XYFlowDiagram({ source, isDark }: { source: string; isDark: boolean }) {
  const graph = useMemo(() => parseSafeGraph(source), [source]);
  const [visible, setVisible] = useState(false);
  return (
    <section aria-label="XYFlow graph" className="space-y-2">
      <pre className={`overflow-auto rounded-lg p-2.5 font-mono text-[12px] leading-relaxed ${isDark ? 'bg-[#3d4459] text-[#eadcf6]' : 'bg-[#ebe2d3] text-[#4d3c2e]'}`}><code>{source}</code></pre>
      {graph ? <button type="button" className="text-xs underline" onClick={() => setVisible((value) => !value)}>{visible ? 'Hide graph' : 'Show graph'}</button>
        : <p className="text-xs">Graph not rendered: expected bounded nodes and edges with valid identifiers.</p>}
      {graph && visible && <XYFlowCanvas graph={graph} />}
    </section>
  );
}

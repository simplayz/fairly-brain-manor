'use client';

import React, { useEffect, useRef, useState } from 'react';
import { isSafeMermaidFlowchart } from '@/lib/mermaid-safe';

/** Render only after a user gesture, inside an SVG image rather than the DOM. */
export function MermaidDiagram({ source, isDark }: { source: string; isDark: boolean }) {
  const [image, setImage] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const url = useRef<string | null>(null);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; if (url.current) URL.revokeObjectURL(url.current); }, []);
  const valid = isSafeMermaidFlowchart(source);
  const render = async () => {
    if (!valid || status === 'loading') return;
    const current = ++generation.current;
    setStatus('loading');
    try {
      const [{ default: mermaid }, { default: DOMPurify }] = await Promise.all([import('mermaid'), import('dompurify')]);
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false, maxTextSize: 8000, maxEdges: 100, suppressErrorRendering: true });
      const result = await mermaid.render(`manor-diagram-${crypto.randomUUID()}`, source);
      const clean = DOMPurify.sanitize(result.svg, {
        USE_PROFILES: { svg: true },
        FORBID_TAGS: ['style', 'script', 'foreignObject', 'image', 'use', 'a', 'animate', 'animateTransform', 'set'],
        FORBID_ATTR: ['style', 'href', 'xlink:href'],
      });
      const documentSvg = new DOMParser().parseFromString(clean, 'image/svg+xml');
      if (documentSvg.documentElement.localName !== 'svg' || documentSvg.querySelector('parsererror')) throw new Error('Invalid diagram');
      const style = documentSvg.createElementNS('http://www.w3.org/2000/svg', 'style');
      style.textContent = '.node rect,.node polygon,.node circle,.node ellipse{fill:#f7f0e5;stroke:#514337;stroke-width:1.5px}.edgePath path,.flowchart-link{stroke:#514337;stroke-width:1.5px;fill:none}.marker{fill:#514337;stroke:#514337} text{fill:#2a221b;font:14px sans-serif;text-anchor:middle}';
      documentSvg.documentElement.insertBefore(style, documentSvg.documentElement.firstChild);
      const content = new XMLSerializer().serializeToString(documentSvg.documentElement);
      const blobUrl = URL.createObjectURL(new Blob([content], { type: 'image/svg+xml' }));
      if (current !== generation.current) { URL.revokeObjectURL(blobUrl); return; }
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = blobUrl;
      setImage(blobUrl);
      setStatus('idle');
    } catch {
      if (current === generation.current) setStatus('error');
    }
  };
  return (
    <section aria-label="Mermaid diagram" className="space-y-2">
      <pre className={`overflow-auto rounded-lg p-2.5 font-mono text-[12px] leading-relaxed ${isDark ? 'bg-[#3d4459] text-[#eadcf6]' : 'bg-[#ebe2d3] text-[#4d3c2e]'}`}><code>{source}</code></pre>
      {valid ? <button type="button" onClick={() => void render()} disabled={status === 'loading'} className="text-xs underline">{status === 'loading' ? 'Rendering diagram…' : image ? 'Render diagram again' : 'Render diagram'}</button> : <p className="text-xs">Diagram not rendered: only simple flowcharts without directives, links or HTML are supported.</p>}
      {status === 'error' && <p role="status" className="text-xs">Could not render this diagram; its source is shown above.</p>}
      {/* A blob-backed SVG image cannot execute active SVG content as page DOM. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image && <img src={image} alt="Rendered Mermaid flowchart" className="max-w-full rounded-lg bg-[#fffaf3] p-2" />}
    </section>
  );
}

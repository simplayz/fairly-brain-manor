'use client';

import React, { useEffect, useRef, useState } from 'react';
import { isSafeMermaidFlowchart } from '@/lib/mermaid-safe';
import { diagramExportSize } from '@/lib/diagram-export';
import { downloadSvg } from '@/lib/diagram-download';
import { createUUID } from '@/lib/application/uuid';

/** Render only after a user gesture, inside an SVG image rather than the DOM. */
export function MermaidDiagram({ source, isDark }: { source: string; isDark: boolean }) {
  const [image, setImage] = useState<string | null>(null);
  const [cleanSvg, setCleanSvg] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const exportingRef = useRef(false);
  const url = useRef<string | null>(null);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; if (url.current) URL.revokeObjectURL(url.current); }, []);
  const valid = isSafeMermaidFlowchart(source);
  const render = async () => {
    if (!valid || status === 'loading' || exportingRef.current) return;
    const current = ++generation.current;
    setStatus('loading');
    try {
      const [{ default: mermaid }, { default: DOMPurify }] = await Promise.all([import('mermaid'), import('dompurify')]);
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false, maxTextSize: 8000, maxEdges: 100, suppressErrorRendering: true });
      const result = await mermaid.render(`manor-diagram-${createUUID()}`, source);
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
      setCleanSvg(content);
      setImage(blobUrl);
      setStatus('idle');
    } catch {
      if (current === generation.current) setStatus('error');
    }
  };
  const exportPng = async () => {
    const sourceImage = imageRef.current;
    if (!sourceImage || !image || exportingRef.current || status === 'loading') return;
    exportingRef.current = true;
    setExporting(true);
    setExportError(false);
    const current = generation.current;
    try {
      await sourceImage.decode();
      if (current !== generation.current) return;
      const size = diagramExportSize(sourceImage.naturalWidth, sourceImage.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable.');
      context.fillStyle = '#fffaf3';
      context.fillRect(0, 0, size.width, size.height);
      context.drawImage(sourceImage, 0, 0, size.width, size.height);
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Export unavailable.')), 'image/png'));
      if (current !== generation.current) return;
      const downloadUrl = URL.createObjectURL(png);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = 'manor-diagram.png';
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 10_000); }
    } catch {
      if (current === generation.current) setExportError(true);
    } finally {
      exportingRef.current = false;
      if (current === generation.current) setExporting(false);
    }
  };
  return (
    <section aria-label="Mermaid diagram" className="space-y-2">
      <pre className={`overflow-auto rounded-lg p-2.5 font-mono text-[12px] leading-relaxed ${isDark ? 'bg-[#3d4459] text-[#eadcf6]' : 'bg-[#ebe2d3] text-[#4d3c2e]'}`}><code>{source}</code></pre>
      {valid ? <button type="button" onClick={() => void render()} disabled={status === 'loading' || exporting} className="text-xs underline">{status === 'loading' ? 'Rendering diagram…' : image ? 'Render diagram again' : 'Render diagram'}</button> : <p className="text-xs">Diagram not rendered: only simple flowcharts without directives, links or HTML are supported.</p>}
      {status === 'error' && <p role="status" className="text-xs">Could not render this diagram; its source is shown above.</p>}
      {image && cleanSvg && <button type="button" onClick={() => downloadSvg(cleanSvg)} className="text-xs underline">Download SVG</button>}
      {image && <button type="button" onClick={() => void exportPng()} disabled={exporting || status === 'loading'} className="ml-3 text-xs underline">{exporting ? 'Preparing PNG…' : 'Download PNG'}</button>}
      {exportError && <p role="status" className="text-xs">Could not export this diagram as PNG.</p>}
      {/* A blob-backed SVG image cannot execute active SVG content as page DOM. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {image && <img ref={imageRef} src={image} alt="Rendered Mermaid flowchart" className="max-w-full rounded-lg bg-[#fffaf3] p-2" />}
    </section>
  );
}

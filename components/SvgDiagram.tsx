'use client';

import React, { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { internalHref, validateSvgSource } from '@/lib/svg-safe';
import { downloadSvg, downloadSvgAsPng } from '@/lib/diagram-download';

const XMLNS_URI = 'http://www.w3.org/2000/svg';
const XLINK_HREF = 'http://www.w3.org/1999/xlink';

/**
 * Renders an untrusted ```svg fence through three layers: conservative
 * pre-validation (`svg-safe`), DOMPurify's SVG profile + DOMParser root
 * check, and finally an inert blob-backed `<img>` - the markup is never
 * mounted into the page, so scripts and external references cannot run or
 * load. Download exports reuse the sanitized string.
 */
export function SvgDiagram({ source, isDark }: { source: string; isDark: boolean }) {
  const [image, setImage] = useState<string | null>(null);
  const [cleanSvg, setCleanSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const url = useRef<string | null>(null);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; if (url.current) URL.revokeObjectURL(url.current); }, []);

  const validation = validateSvgSource(source);

  useEffect(() => {
    if (!validation.ok) {
      setImage(null);
      setCleanSvg(null);
      setError(null);
      return;
    }
    const current = ++generation.current;
    setError(null);
    try {
      const clean = DOMPurify.sanitize(source, {
        USE_PROFILES: { svg: true },
        FORBID_TAGS: ['script', 'foreignObject', 'iframe'],
      });
      const parsed = new DOMParser().parseFromString(clean, 'image/svg+xml');
      if (parsed.documentElement.localName !== 'svg' || parsed.querySelector('parsererror')) {
        throw new Error('Invalid SVG document');
      }
      // Drop any reference that is not a same-document fragment (defense in
      // depth; `validateSvgSource` already rejected external references).
      for (const element of [parsed.documentElement, ...Array.from(parsed.documentElement.querySelectorAll('*'))]) {
        for (const attribute of ['href', 'xlink:href']) {
          const value = element.hasAttribute(attribute)
            ? element.getAttribute(attribute)
            : element.getAttributeNS(XLINK_HREF, 'href');
          if (value !== null && internalHref(value) === null) {
            element.removeAttribute(attribute);
            element.removeAttributeNS(XLINK_HREF, 'href');
          }
        }
      }
      // `<img>` rendering requires an explicit default SVG namespace.
      if (!parsed.documentElement.lookupNamespaceURI(null)) {
        parsed.documentElement.setAttribute('xmlns', XMLNS_URI);
      }
      const content = new XMLSerializer().serializeToString(parsed.documentElement);
      const blobUrl = URL.createObjectURL(new Blob([content], { type: 'image/svg+xml' }));
      if (current !== generation.current) { URL.revokeObjectURL(blobUrl); return; }
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = blobUrl;
      setCleanSvg(content);
      setImage(blobUrl);
    } catch {
      if (current === generation.current) {
        setImage(null);
        setCleanSvg(null);
        setError('Could not render this diagram; its source is shown above.');
      }
    }
  }, [source, validation.ok]);

  const exportPng = async () => {
    if (!cleanSvg || exporting) return;
    setExporting(true);
    setExportError(false);
    try {
      await downloadSvgAsPng(cleanSvg);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };

  return (
    <section aria-label="SVG diagram" className="space-y-2">
      <pre className={`overflow-auto rounded-lg p-2.5 font-mono text-[12px] leading-relaxed ${isDark ? 'bg-[#3d4459] text-[#eadcf6]' : 'bg-[#ebe2d3] text-[#4d3c2e]'}`}><code>{source}</code></pre>
      {!validation.ok && <p className="text-xs">SVG not rendered: {validation.reason}</p>}
      {error && <p role="status" className="text-xs">{error}</p>}
      {image && cleanSvg && (
        <div className="space-y-2">
          <div>
            <button type="button" onClick={() => downloadSvg(cleanSvg)} className="text-xs underline">Download SVG</button>
            <button type="button" onClick={() => void exportPng()} disabled={exporting} className="ml-3 text-xs underline">{exporting ? 'Preparing PNG…' : 'Download PNG'}</button>
          </div>
          {exportError && <p role="status" className="text-xs">Could not export this diagram as PNG.</p>}
          {/* A blob-backed SVG image cannot execute active SVG content as page DOM. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt="Rendered SVG diagram" className="max-w-full rounded-lg bg-[#fffaf3] p-2" />
        </div>
      )}
    </section>
  );
}

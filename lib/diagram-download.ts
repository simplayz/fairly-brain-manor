/**
 * Browser-side helpers for exporting diagrams as files. PNG rasterization
 * reuses the shared bounded canvas sizing from `lib/diagram-export.ts`, so
 * SVG and Mermaid exports enforce the same dimension/pixel caps.
 */

import { diagramExportSize } from '@/lib/diagram-export';

export function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

export function downloadSvg(svg: string, filename = 'manor-diagram.svg'): void {
  triggerBlobDownload(filename, new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
}

/**
 * Rasterizes a standalone SVG document to a PNG blob at the shared bounded
 * export size. Rejects (via `diagramExportSize`) on zero/invalid dimensions
 * so an unbounded canvas can never be allocated.
 */
export async function svgToPngBlob(svg: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const size = diagramExportSize(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable.');
    context.fillStyle = '#fffaf3';
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(image, 0, 0, size.width, size.height);
    const png = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Export unavailable.'))), 'image/png'),
    );
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadSvgAsPng(svg: string, filename = 'manor-diagram.png'): Promise<void> {
  triggerBlobDownload(filename, await svgToPngBlob(svg));
}

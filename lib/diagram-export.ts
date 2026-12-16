/** Hard limits prevent a generated image from allocating an unbounded canvas. */
export const MAX_EXPORT_DIMENSION = 4096;
export const MAX_EXPORT_PIXELS = 8_388_608;

export function diagramExportSize(width: number, height: number): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('Invalid diagram dimensions.');
  }
  const scale = Math.min(2, MAX_EXPORT_DIMENSION / width, MAX_EXPORT_DIMENSION / height, Math.sqrt(MAX_EXPORT_PIXELS / width / height));
  return {
    width: Math.max(1, Math.min(MAX_EXPORT_DIMENSION, Math.floor(width * scale))),
    height: Math.max(1, Math.min(MAX_EXPORT_DIMENSION, Math.floor(height * scale))),
  };
}

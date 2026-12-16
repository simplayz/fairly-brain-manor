import { describe, expect, it } from 'vitest';
import { diagramExportSize, MAX_EXPORT_DIMENSION, MAX_EXPORT_PIXELS } from '@/lib/diagram-export';

describe('diagram PNG export sizing', () => {
  it('uses a two-times scale for small diagrams', () => {
    expect(diagramExportSize(200, 100)).toEqual({ width: 400, height: 200 });
  });
  it('bounds both dimensions and pixel area for wide, tall and square images', () => {
    for (const [width, height] of [[10000, 10000], [50000, 10], [10, 50000], [4096, 4096], [Number.MAX_VALUE, Number.MAX_VALUE]]) {
      const size = diagramExportSize(width, height);
      expect(size.width).toBeGreaterThanOrEqual(1);
      expect(size.height).toBeGreaterThanOrEqual(1);
      expect(size.width).toBeLessThanOrEqual(MAX_EXPORT_DIMENSION);
      expect(size.height).toBeLessThanOrEqual(MAX_EXPORT_DIMENSION);
      expect(size.width * size.height).toBeLessThanOrEqual(MAX_EXPORT_PIXELS);
    }
  });
  it('rejects zero, negative and non-finite input', () => {
    for (const [width, height] of [[0, 1], [1, -1], [Infinity, 1], [1, NaN]]) {
      expect(() => diagramExportSize(width, height)).toThrow('Invalid diagram dimensions.');
    }
  });
});

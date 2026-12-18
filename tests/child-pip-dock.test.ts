import { describe, expect, it } from 'vitest';

import { getChildPipDockLayout } from '../lib/application/child-pip-dock';

describe('child Pip dock layout', () => {
  it.each([
    { width: 768, height: 693 },
    { width: 1024, height: 768 },
    { width: 1540, height: 693 },
    { width: 768, height: 1000 },
  ])('keeps Pip beside the card and inside a $width×$height viewport', ({
    width,
    height,
  }) => {
    const launcherRight = 16 + Math.min(920, width - 272);
    const dock = getChildPipDockLayout(width, height, height * 0.55);

    expect(dock.sideDock).toBe(true);
    expect(dock.x - dock.hitRadius).toBeGreaterThan(launcherRight + 16);
    expect(dock.x + dock.hitRadius).toBeLessThanOrEqual(width - 48 + 0.001);
    expect(dock.y + dock.hitRadius).toBeLessThanOrEqual(height - 48 + 0.001);
    expect(dock.y).toBeGreaterThan(height * 0.75);
  });

  it.each([
    { width: 360, height: 800, launcherTop: 370 },
    { width: 320, height: 800, launcherTop: 370 },
    { width: 360, height: 600, launcherTop: 208 },
  ])('keeps Pip above the card and below the header at $width×$height', ({
    width,
    height,
    launcherTop,
  }) => {
    const dock = getChildPipDockLayout(width, height, launcherTop);
    const top = dock.y - dock.hitRadius;
    const bottom = dock.y + dock.hitRadius;

    expect(dock.sideDock).toBe(false);
    expect(dock.x + dock.hitRadius).toBeLessThanOrEqual(width - 24 + 0.001);
    expect(bottom).toBeLessThanOrEqual(launcherTop - 24 + 0.001);
    expect(top).toBeGreaterThanOrEqual(80 - 0.001);
  });

  it('caps the projected click-target size on tall screens', () => {
    const desktop = getChildPipDockLayout(1024, 1400, 700);
    const mobile = getChildPipDockLayout(360, 1400, 900);

    expect(desktop.hitRadius * 2).toBeLessThanOrEqual(180.001);
    expect(mobile.hitRadius * 2).toBeLessThanOrEqual(160.001);
  });
});

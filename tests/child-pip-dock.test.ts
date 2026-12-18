import { describe, expect, it } from 'vitest';

import {
  CHILD_CHAT_BOTTOM_DOCK_HEIGHT_PX,
  getChildChatPipDockLayout,
  getChildPetDockLayout,
  getChildPipDockLayout,
} from '../lib/application/child-pip-dock';

const wideViewports = [
  { width: 768, height: 693 },
  { width: 768, height: 1000 },
  { width: 1024, height: 768 },
  { width: 1540, height: 693 },
];

const narrowViewports = [
  { width: 320, height: 568 },
  { width: 360, height: 600 },
  { width: 360, height: 800 },
  { width: 430, height: 932 },
];

describe('child Pip and pet dock layout', () => {
  it.each(wideViewports)(
    'reserves a bottom-right companion column beside the card at $width×$height',
    ({ width, height }) => {
      const launcherRight = 16 + Math.min(920, width - 360);
      const pip = getChildPipDockLayout(width, height);
      const pet = getChildPetDockLayout(pip, height);

      expect(pip.sideDock).toBe(true);
      expect(pip.x + pip.hitRadius).toBeLessThanOrEqual(width - 48 + 0.001);
      expect(pip.y + pip.hitRadius).toBeLessThanOrEqual(height - 48 + 0.001);
      expect(pet.x - pet.hitRadius - 6).toBeGreaterThan(launcherRight + 16);
      expect(pet.x + pet.hitRadius + 6).toBeLessThan(pip.x - pip.hitRadius);
      expect(pet.x - pet.hitRadius - 6).toBeGreaterThanOrEqual(0);
    },
  );

  it.each(narrowViewports)(
    'keeps launcher Pip and the pet inside the bottom dock at $width×$height',
    ({ width, height }) => {
      const pip = getChildPipDockLayout(width, height);
      const pet = getChildPetDockLayout(pip, height);
      const dockTop = height - CHILD_CHAT_BOTTOM_DOCK_HEIGHT_PX;

      expect(pip.sideDock).toBe(false);
      expect(pip.y - pip.hitRadius).toBeGreaterThanOrEqual(dockTop - 0.001);
      expect(pip.y + pip.hitRadius).toBeLessThanOrEqual(height - 24 + 0.001);
      expect(pip.x + pip.hitRadius).toBeLessThanOrEqual(width - 24 + 0.001);
      expect(pet.y - pet.hitRadius - 8).toBeGreaterThanOrEqual(dockTop - 0.001);
      expect(pet.x - pet.hitRadius - 6).toBeGreaterThanOrEqual(0);
      expect(pet.x + pet.hitRadius + 6).toBeLessThan(pip.x - pip.hitRadius);
    },
  );

  it('uses the same reserved dock for launcher and chat on phones', () => {
    for (const { width, height } of narrowViewports) {
      expect(getChildPipDockLayout(width, height)).toEqual(
        getChildChatPipDockLayout(width, height),
      );
    }
  });

  it('caps projected click targets on tall screens', () => {
    const desktop = getChildPipDockLayout(1024, 1400);
    const mobile = getChildPipDockLayout(360, 1400);

    expect(desktop.hitRadius * 2).toBeLessThanOrEqual(180.001);
    expect(mobile.hitRadius * 2).toBeLessThanOrEqual(136.001);
  });

  it('scales large fairy preferences down instead of overflowing the dock', () => {
    const pip = getChildChatPipDockLayout(360, 800, 2.5);
    const pet = getChildPetDockLayout(pip, 800);

    expect(pip.rootScale).toBeLessThan(1);
    expect(pip.hitRadius * 2).toBeLessThanOrEqual(136.001);
    expect(pip.y + pip.hitRadius).toBeLessThanOrEqual(800 - 24 + 0.001);
    expect(pet.x - pet.hitRadius - 6).toBeGreaterThanOrEqual(0);
  });
});

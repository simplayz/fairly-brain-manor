export const CHILD_PIP_SIDE_DOCK_MIN_WIDTH = 768;
export const CHILD_PIP_HIT_CENTER_HEIGHT = 0.85;
export const CHILD_PET_HIT_RADIUS = 0.45;
export const CHILD_PET_HIT_CENTER_HEIGHT = CHILD_PET_HIT_RADIUS;

const FAIRY_HIT_RADIUS = 0.95;
const CAMERA_HALF_FOV_TANGENT = Math.tan((18 * Math.PI) / 180);
const SCREEN_MARGIN_PX = 24;
const SIDE_DOCK_MARGIN_PX = 48;
export const CHILD_CHAT_BOTTOM_DOCK_HEIGHT_PX = 200;

export interface ChildPipDockLayout {
  /** Screen-space position of the fairy's hit-target center, in CSS pixels. */
  x: number;
  y: number;
  /** Fixed camera-relative distance; scaling must not push Pip into walls. */
  distance: number;
  /** Radius of the fairy's click target after projection, in CSS pixels. */
  hitRadius: number;
  /** Additional root scale needed to fit the available space. */
  rootScale: number;
  sideDock: boolean;
}

export interface ChildPetDockLayout {
  x: number;
  y: number;
  distance: number;
  hitRadius: number;
  rootScale: number;
}

function pixelsPerWorldUnit(height: number, distance: number): number {
  return height / (2 * distance * CAMERA_HALF_FOV_TANGENT);
}

function getSidePipDockLayout(
  width: number,
  height: number,
  fairyScale: number,
): ChildPipDockLayout {
  const distance = 12;
  const unscaledHitRadius =
    FAIRY_HIT_RADIUS * fairyScale * pixelsPerWorldUnit(height, distance);
  const maxHitDiameter = Math.min(180, height * 0.3);
  const rootScale = Math.min(1, maxHitDiameter / (2 * unscaledHitRadius));
  const hitRadius = unscaledHitRadius * rootScale;
  return {
    x: width - hitRadius - SIDE_DOCK_MARGIN_PX,
    y: height - hitRadius - SIDE_DOCK_MARGIN_PX,
    distance,
    hitRadius,
    rootScale,
    sideDock: true,
  };
}

/**
 * Places Pip beside the launcher on wide screens or in the reserved bottom
 * dock on narrow screens. Pip scales down instead of moving into manor walls.
 */
export function getChildPipDockLayout(
  viewportWidth: number,
  viewportHeight: number,
  fairyScale = 1,
): ChildPipDockLayout {
  return getChildChatPipDockLayout(viewportWidth, viewportHeight, fairyScale);
}

/**
 * Chat reserves the bottom 200px on phones and a right-hand column on wide
 * screens, keeping Pip visible instead of behind the conversation surface.
 */
export function getChildChatPipDockLayout(
  viewportWidth: number,
  viewportHeight: number,
  fairyScale = 1,
): ChildPipDockLayout {
  const width = Math.max(1, viewportWidth);
  const height = Math.max(1, viewportHeight);
  const scale = Math.max(0.1, fairyScale);
  if (width >= CHILD_PIP_SIDE_DOCK_MIN_WIDTH) {
    return getSidePipDockLayout(width, height, scale);
  }

  const distance = 14;
  const unscaledHitRadius =
    FAIRY_HIT_RADIUS * scale * pixelsPerWorldUnit(height, distance);
  const maxHitDiameter = Math.min(
    136,
    height * 0.22,
    CHILD_CHAT_BOTTOM_DOCK_HEIGHT_PX - 2 * SCREEN_MARGIN_PX,
  );
  const rootScale = Math.min(1, maxHitDiameter / (2 * unscaledHitRadius));
  const hitRadius = unscaledHitRadius * rootScale;
  return {
    x: width - hitRadius - SCREEN_MARGIN_PX,
    y: height - hitRadius - SCREEN_MARGIN_PX,
    distance,
    hitRadius,
    rootScale,
    sideDock: false,
  };
}

/** Places the pet just left of Pip, leaving room for a small play bob. */
export function getChildPetDockLayout(
  pip: ChildPipDockLayout,
  viewportHeight: number,
): ChildPetDockLayout {
  const height = Math.max(1, viewportHeight);
  const hitRadius = Math.min(40, pip.hitRadius * 0.5);
  const rootScale =
    hitRadius /
    (CHILD_PET_HIT_RADIUS * pixelsPerWorldUnit(height, pip.distance));
  return {
    x: pip.x - pip.hitRadius - hitRadius - 12,
    y: pip.y,
    distance: pip.distance,
    hitRadius,
    rootScale,
  };
}

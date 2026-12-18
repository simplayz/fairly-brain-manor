export const CHILD_PIP_SIDE_DOCK_MIN_WIDTH = 768;
export const CHILD_PIP_HIT_CENTER_HEIGHT = 0.85;

const FAIRY_HIT_RADIUS = 0.95;
const CAMERA_HALF_FOV_TANGENT = Math.tan((18 * Math.PI) / 180);
const SCREEN_MARGIN_PX = 24;
const MOBILE_HEADER_CLEARANCE_PX = 80;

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

/**
 * Places Pip in free space rather than over the child launcher's controls.
 * Wide screens use a bottom-right dock beside the card. Narrow screens put
 * Pip immediately above the card, still aligned to the right of the visible
 * scene. Pip scales down when necessary instead of moving into manor walls.
 */
export function getChildPipDockLayout(
  viewportWidth: number,
  viewportHeight: number,
  launcherTop: number,
  fairyScale = 1,
): ChildPipDockLayout {
  const width = Math.max(1, viewportWidth);
  const height = Math.max(1, viewportHeight);
  const scale = Math.max(0.1, fairyScale);
  const sideDock = width >= CHILD_PIP_SIDE_DOCK_MIN_WIDTH;
  const distance = sideDock ? 12 : 14;
  const pixelsPerWorldUnit =
    height / (2 * distance * CAMERA_HALF_FOV_TANGENT);
  const unscaledHitRadius = FAIRY_HIT_RADIUS * scale * pixelsPerWorldUnit;
  const availableMobileDiameter = Math.max(
    24,
    launcherTop - MOBILE_HEADER_CLEARANCE_PX - 2 * SCREEN_MARGIN_PX,
  );
  const maxHitDiameter = sideDock
    ? Math.min(180, height * 0.3)
    : Math.min(160, height * 0.25, availableMobileDiameter);
  const rootScale = Math.min(1, maxHitDiameter / (2 * unscaledHitRadius));
  const hitRadius = unscaledHitRadius * rootScale;
  const screenMargin = sideDock ? 48 : SCREEN_MARGIN_PX;

  const x = width - hitRadius - screenMargin;
  if (sideDock) {
    return {
      x,
      y: height - hitRadius - screenMargin,
      distance,
      hitRadius,
      rootScale,
      sideDock,
    };
  }

  const maxY = height - hitRadius - SCREEN_MARGIN_PX;
  const desiredY = launcherTop - hitRadius - SCREEN_MARGIN_PX;
  const minY = MOBILE_HEADER_CLEARANCE_PX + hitRadius;
  return {
    x,
    y: Math.min(maxY, Math.max(minY, desiredY)),
    distance,
    hitRadius,
    rootScale,
    sideDock,
  };
}
